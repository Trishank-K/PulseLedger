import random
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from analytics_service.engine import AnomalyEngine
from analytics_service.forecaster import SpendForecaster
from app.config import get_settings
from app.database import get_db
from app.models import AnomalyAlert, Category, Expense, OutboxEvent
from app.realtime import ws_manager
from app.schemas.analytics import (
    AnalyticsSummaryRead,
    DailySpendPoint,
    OutboxStatsRead,
    PipelineTelemetryRead,
)
from app.schemas.expense import ExpenseCreate, ExpenseRead
from app.services.expense_service import ExpenseService

router = APIRouter(prefix="/analytics", tags=["analytics"])


class RiskPreviewRequest(BaseModel):
    category_id: uuid.UUID
    merchant: str = Field(..., min_length=1, max_length=120)
    amount: Decimal = Field(..., gt=0, max_digits=12, decimal_places=2)
    occurred_at: datetime | None = None


SPIKE_SCENARIOS = [
    {
        "slug": "cloud-infra",
        "merchant": "AWS Bedrock Mega-Cluster",
        "description": "Unbounded inference autoscaling burst detected in us-east-1",
        "amount_range": (2450, 3950),
    },
    {
        "slug": "saas-tooling",
        "merchant": "Unverified Compute Gateway",
        "description": "Anomalous off-hours API quota exhaustion spike",
        "amount_range": (1350, 2250),
    },
    {
        "slug": "travel-mobility",
        "merchant": "NetJets Charter Standby",
        "description": "Executive last-minute charter fee outside travel policy",
        "amount_range": (1950, 3100),
    },
    {
        "slug": "growth-marketing",
        "merchant": "Programmatic Ad Exchange Surge",
        "description": "Uncapped CPM bidding loop spiked daily ad budget",
        "amount_range": (2100, 3400),
    },
]


@router.get("/summary", response_model=AnalyticsSummaryRead)
async def get_analytics_summary(
    days: int = Query(default=30, ge=7, le=90),
    db: AsyncSession = Depends(get_db),
) -> AnalyticsSummaryRead:
    now = datetime.now(timezone.utc)
    today = now.date()
    start_window = datetime.combine(today - timedelta(days=days - 1), datetime.min.time(), tzinfo=timezone.utc)
    prev_window_start = start_window - timedelta(days=days)

    expense_rows = await db.execute(
        select(Expense).where(Expense.occurred_at >= prev_window_start)
    )
    expenses = list(expense_rows.scalars().all())

    current_expenses = []
    prev_spend = Decimal("0.00")
    for exp in expenses:
        ts = exp.occurred_at.replace(tzinfo=timezone.utc) if exp.occurred_at.tzinfo is None else exp.occurred_at
        if ts >= start_window:
            current_expenses.append((exp, ts))
        else:
            prev_spend += Decimal(str(exp.amount))

    total_spend_current = sum((Decimal(str(e.amount)) for e, _ in current_expenses), Decimal("0.00"))
    if prev_spend > 0:
        spend_delta_pct = float(((total_spend_current - prev_spend) / prev_spend) * Decimal("100"))
    else:
        spend_delta_pct = 0.0

    alert_rows = await db.execute(
        select(AnomalyAlert).where(AnomalyAlert.created_at >= start_window)
    )
    recent_alerts = list(alert_rows.scalars().all())

    all_open_alerts = list(
        (await db.execute(select(AnomalyAlert).where(AnomalyAlert.status == "open"))).scalars().all()
    )
    open_count = len(all_open_alerts)
    critical_count = sum(1 for a in all_open_alerts if a.severity == "critical")

    if all_open_alerts:
        weighted = sum(a.anomaly_score * (1.25 if a.severity == "critical" else 1.0) for a in all_open_alerts)
        anomaly_risk_index = round(min(100.0, weighted / max(len(all_open_alerts), 1) * min(1.35, 0.7 + 0.12 * len(all_open_alerts))), 1)
    else:
        anomaly_risk_index = 8.0

    cat_rows = await db.execute(select(Category))
    categories = list(cat_rows.scalars().all())
    monthly_budget_total = sum((Decimal(str(c.monthly_budget)) for c in categories), Decimal("0.00"))

    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    month_spend = sum(
        (Decimal(str(e.amount)) for e, ts in current_expenses if ts >= month_start),
        Decimal("0.00"),
    )
    budget_utilization_pct = (
        round(float((month_spend / monthly_budget_total) * Decimal("100")), 1)
        if monthly_budget_total > 0
        else 0.0
    )

    daily_map: dict[date, dict] = {}
    for offset in range(days):
        d = today - timedelta(days=days - 1 - offset)
        daily_map[d] = {
            "total": Decimal("0.00"),
            "count": 0,
            "anomaly_count": 0,
            "max_score": 0.0,
        }

    expense_day_lookup: dict[uuid.UUID, date] = {}
    for exp, ts in current_expenses:
        d = ts.date()
        expense_day_lookup[exp.id] = d
        if d in daily_map:
            daily_map[d]["total"] += Decimal(str(exp.amount))
            daily_map[d]["count"] += 1

    for alert in recent_alerts:
        d = expense_day_lookup.get(alert.expense_id)
        if d is None:
            ts = alert.created_at.replace(tzinfo=timezone.utc) if alert.created_at.tzinfo is None else alert.created_at
            d = ts.date()
        if d in daily_map:
            daily_map[d]["anomaly_count"] += 1
            daily_map[d]["max_score"] = max(daily_map[d]["max_score"], float(alert.anomaly_score))

    ordered_days = sorted(daily_map.keys())
    daily_series: list[DailySpendPoint] = []
    rolling_window: list[float] = []
    for d in ordered_days:
        entry = daily_map[d]
        val = float(entry["total"])
        rolling_window.append(val)
        if len(rolling_window) > 7:
            rolling_window.pop(0)
        sorted_win = sorted(rolling_window)
        if len(sorted_win) >= 5:
            trimmed = sorted_win[:-1]
            rolling_avg = sum(trimmed) / len(trimmed)
        else:
            rolling_avg = sum(sorted_win) / len(sorted_win)
        daily_series.append(
            DailySpendPoint(
                day=d,
                total_spend=entry["total"],
                expense_count=entry["count"],
                rolling_avg=Decimal(f"{rolling_avg:.2f}"),
                anomaly_count=entry["anomaly_count"],
                max_anomaly_score=round(entry["max_score"], 1),
            )
        )

    forecaster = SpendForecaster()
    forecast_series = forecaster.forecast_next_days(daily_series, horizon=7)
    projected_7d = sum((p.projected_spend for p in forecast_series), Decimal("0.00"))
    daily_burn_rate = (total_spend_current / Decimal(str(days))).quantize(Decimal("0.01"))

    outbox_counts = await db.execute(
        select(OutboxEvent.status, func.count(OutboxEvent.id)).group_by(OutboxEvent.status)
    )
    status_map = {row[0]: int(row[1]) for row in outbox_counts.all()}
    last_proc = (
        await db.execute(select(func.max(OutboxEvent.processed_at)))
    ).scalar_one_or_none()
    total_samples = int((await db.execute(select(func.count(Expense.id)))).scalar_one() or 0)

    settings = get_settings()
    telemetry = PipelineTelemetryRead(
        worker_mode="embedded" if settings.embedded_analytics_worker else "standalone",
        outbox=OutboxStatsRead(
            pending=status_map.get("pending", 0),
            processing=status_map.get("processing", 0),
            processed=status_map.get("processed", 0),
            failed=status_map.get("failed", 0),
            last_processed_at=last_proc,
        ),
        detectors_active=[
            "modified_zscore",
            "isolation_forest",
            "velocity_burst",
            "budget_guard",
        ],
        ws_connected_clients=ws_manager.active_count,
        model_ready=total_samples >= 15,
        total_samples_analyzed=total_samples,
    )

    return AnalyticsSummaryRead(
        total_spend_30d=total_spend_current,
        total_spend_prev_30d=prev_spend,
        spend_delta_pct=round(spend_delta_pct, 1),
        daily_burn_rate=daily_burn_rate,
        monthly_budget_total=monthly_budget_total,
        budget_utilization_pct=budget_utilization_pct,
        anomaly_risk_index=anomaly_risk_index,
        open_alerts=open_count,
        critical_alerts=critical_count,
        total_expenses_30d=len(current_expenses),
        projected_7d_spend=projected_7d,
        daily_series=daily_series,
        forecast_series=forecast_series,
        telemetry=telemetry,
    )


@router.post("/preview-risk")
async def preview_expense_risk(
    payload: RiskPreviewRequest,
    db: AsyncSession = Depends(get_db),
) -> dict:
    engine = AnomalyEngine()
    try:
        return await engine.preview_risk(
            db,
            category_id=payload.category_id,
            merchant=payload.merchant,
            amount=payload.amount,
            occurred_at=payload.occurred_at,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.post("/simulate-spike", response_model=ExpenseRead, status_code=status.HTTP_201_CREATED)
async def simulate_anomaly_spike(db: AsyncSession = Depends(get_db)) -> ExpenseRead:
    cat_rows = await db.execute(select(Category))
    categories = list(cat_rows.scalars().all())
    if not categories:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No categories available")

    by_slug = {c.slug: c for c in categories}
    scenario = random.choice(SPIKE_SCENARIOS)
    category = by_slug.get(scenario["slug"], categories[0])
    low, high = scenario["amount_range"]
    amount = Decimal(f"{random.uniform(low, high):.2f}")

    now = datetime.now(timezone.utc)
    occurred = now.replace(hour=2, minute=random.randint(5, 55), second=0, microsecond=0)
    if occurred > now:
        occurred = now

    service = ExpenseService(db)
    created, _ = await service.create_expense(
        ExpenseCreate(
            category_id=category.id,
            merchant=scenario["merchant"],
            description=scenario["description"],
            amount=amount,
            currency="USD",
            payment_method="virtual_card",
            occurred_at=occurred,
            is_recurring=False,
        )
    )
    return created


@router.get("/outbox")
async def list_recent_outbox(
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = await db.execute(
        select(OutboxEvent).order_by(desc(OutboxEvent.created_at)).limit(limit)
    )
    events = list(rows.scalars().all())
    return [
        {
            "id": str(ev.id),
            "event_type": ev.event_type,
            "aggregate_id": str(ev.aggregate_id),
            "status": ev.status,
            "attempts": ev.attempts,
            "created_at": ev.created_at.isoformat(),
            "processed_at": ev.processed_at.isoformat() if ev.processed_at else None,
            "payload": ev.payload_json,
        }
        for ev in events
    ]
