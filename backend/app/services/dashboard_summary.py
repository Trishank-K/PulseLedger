import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from analytics_service.forecaster import SpendForecaster
from app.config import get_settings
from app.models import AnomalyAlert, Category, Expense, OutboxEvent
from app.schemas.analytics import (
    AnalyticsSummaryRead,
    DailySpendPoint,
    OutboxStatsRead,
    PipelineTelemetryRead,
)

ACTIVE_DETECTORS = ["modified_zscore", "isolation_forest", "velocity_burst", "budget_guard"]
MODEL_READY_MIN_SAMPLES = 15
ZERO = Decimal("0.00")


@dataclass(frozen=True)
class ViewerClock:
    utc_offset_minutes: int
    now_utc: datetime

    @property
    def tz(self) -> timezone:
        return timezone(timedelta(minutes=self.utc_offset_minutes))

    @property
    def now_local(self) -> datetime:
        return self.now_utc.astimezone(self.tz)

    @property
    def today(self) -> date:
        return self.now_local.date()

    def local_midnight_utc(self, day: date) -> datetime:
        return datetime.combine(day, datetime.min.time(), tzinfo=self.tz).astimezone(timezone.utc)

    def local_day(self, moment: datetime) -> date:
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        return moment.astimezone(self.tz).date()

    @property
    def month_start_utc(self) -> datetime:
        return self.local_midnight_utc(self.today.replace(day=1))


def _as_decimal(value: Decimal | float | int | None) -> Decimal:
    return Decimal(str(value)) if value is not None else ZERO


def _rolling_baseline(window: list[float]) -> float:
    ordered = sorted(window)
    if len(ordered) >= 5:
        ordered = ordered[:-1]
    return sum(ordered) / len(ordered) if ordered else 0.0


class DashboardSummaryService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def month_to_date_spend(self, clock: ViewerClock) -> Decimal:
        total = await self.session.execute(
            select(func.coalesce(func.sum(Expense.amount), 0)).where(
                Expense.occurred_at >= clock.month_start_utc,
                Expense.occurred_at <= clock.now_utc,
            )
        )
        return _as_decimal(total.scalar_one()).quantize(Decimal("0.01"))

    async def _risk_index(self) -> tuple[float, int, int]:
        open_alerts = list(
            (
                await self.session.execute(
                    select(AnomalyAlert.anomaly_score, AnomalyAlert.severity).where(
                        AnomalyAlert.status == "open"
                    )
                )
            ).all()
        )
        open_count = len(open_alerts)
        critical_count = sum(1 for _, severity in open_alerts if severity == "critical")
        if not open_alerts:
            return 8.0, 0, 0
        weighted = sum(score * (1.25 if severity == "critical" else 1.0) for score, severity in open_alerts)
        breadth = min(1.35, 0.7 + 0.12 * open_count)
        index = round(min(100.0, weighted / open_count * breadth), 1)
        return index, open_count, critical_count

    async def _telemetry(self, ws_connected_clients: int) -> PipelineTelemetryRead:
        outbox_counts = await self.session.execute(
            select(OutboxEvent.status, func.count(OutboxEvent.id)).group_by(OutboxEvent.status)
        )
        status_map = {row[0]: int(row[1]) for row in outbox_counts.all()}
        last_processed = (
            await self.session.execute(select(func.max(OutboxEvent.processed_at)))
        ).scalar_one_or_none()
        total_samples = int(
            (await self.session.execute(select(func.count(Expense.id)))).scalar_one() or 0
        )
        settings = get_settings()
        return PipelineTelemetryRead(
            worker_mode="embedded" if settings.embedded_analytics_worker else "standalone",
            outbox=OutboxStatsRead(
                pending=status_map.get("pending", 0),
                processing=status_map.get("processing", 0),
                processed=status_map.get("processed", 0),
                failed=status_map.get("failed", 0),
                last_processed_at=last_processed,
            ),
            detectors_active=list(ACTIVE_DETECTORS),
            ws_connected_clients=ws_connected_clients,
            model_ready=total_samples >= MODEL_READY_MIN_SAMPLES,
            total_samples_analyzed=total_samples,
        )

    async def build(
        self,
        *,
        days: int,
        tz_offset_minutes: int = 0,
        ws_connected_clients: int = 0,
        now: datetime | None = None,
    ) -> AnalyticsSummaryRead:
        clock = ViewerClock(tz_offset_minutes, (now or datetime.now(timezone.utc)).astimezone(timezone.utc))
        first_day = clock.today - timedelta(days=days - 1)
        window_start = clock.local_midnight_utc(first_day)
        prev_window_start = clock.local_midnight_utc(first_day - timedelta(days=days))

        expense_rows = await self.session.execute(
            select(Expense.id, Expense.amount, Expense.occurred_at).where(
                Expense.occurred_at >= prev_window_start
            )
        )
        current: list[tuple[uuid.UUID, Decimal, date]] = []
        prev_spend = ZERO
        for expense_id, amount, occurred_at in expense_rows.all():
            moment = occurred_at if occurred_at.tzinfo else occurred_at.replace(tzinfo=timezone.utc)
            if moment >= window_start:
                current.append((expense_id, _as_decimal(amount), clock.local_day(moment)))
            else:
                prev_spend += _as_decimal(amount)

        total_current = sum((amount for _, amount, _ in current), ZERO)
        spend_delta_pct = (
            float(((total_current - prev_spend) / prev_spend) * Decimal("100")) if prev_spend > 0 else 0.0
        )

        anomaly_risk_index, open_count, critical_count = await self._risk_index()

        budgets = await self.session.execute(select(func.coalesce(func.sum(Category.monthly_budget), 0)))
        monthly_budget_total = _as_decimal(budgets.scalar_one())
        month_spend = await self.month_to_date_spend(clock)
        budget_utilization_pct = (
            round(float((month_spend / monthly_budget_total) * Decimal("100")), 1)
            if monthly_budget_total > 0
            else 0.0
        )

        daily_map: dict[date, dict] = {
            first_day + timedelta(days=i): {"total": ZERO, "count": 0, "anomaly_count": 0, "max_score": 0.0}
            for i in range(days)
        }
        expense_day_lookup: dict[uuid.UUID, date] = {}
        for expense_id, amount, day in current:
            expense_day_lookup[expense_id] = day
            if day in daily_map:
                daily_map[day]["total"] += amount
                daily_map[day]["count"] += 1

        alert_rows = await self.session.execute(
            select(AnomalyAlert.expense_id, AnomalyAlert.created_at, AnomalyAlert.anomaly_score).where(
                AnomalyAlert.created_at >= window_start
            )
        )
        for expense_id, created_at, score in alert_rows.all():
            day = expense_day_lookup.get(expense_id) or clock.local_day(created_at)
            if day in daily_map:
                daily_map[day]["anomaly_count"] += 1
                daily_map[day]["max_score"] = max(daily_map[day]["max_score"], float(score))

        daily_series: list[DailySpendPoint] = []
        rolling_window: list[float] = []
        for day in sorted(daily_map):
            entry = daily_map[day]
            rolling_window.append(float(entry["total"]))
            if len(rolling_window) > 7:
                rolling_window.pop(0)
            daily_series.append(
                DailySpendPoint(
                    day=day,
                    total_spend=entry["total"],
                    expense_count=entry["count"],
                    rolling_avg=Decimal(f"{_rolling_baseline(rolling_window):.2f}"),
                    anomaly_count=entry["anomaly_count"],
                    max_anomaly_score=round(entry["max_score"], 1),
                )
            )

        forecast_series = SpendForecaster().forecast_next_days(daily_series, horizon=7)
        projected_7d = sum((p.projected_spend for p in forecast_series), ZERO)
        daily_burn_rate = (total_current / Decimal(str(days))).quantize(Decimal("0.01"))

        return AnalyticsSummaryRead(
            total_spend_30d=total_current,
            total_spend_prev_30d=prev_spend,
            spend_delta_pct=round(spend_delta_pct, 1),
            daily_burn_rate=daily_burn_rate,
            monthly_budget_total=monthly_budget_total,
            budget_utilization_pct=budget_utilization_pct,
            anomaly_risk_index=anomaly_risk_index,
            open_alerts=open_count,
            critical_alerts=critical_count,
            total_expenses_30d=len(current),
            projected_7d_spend=projected_7d,
            daily_series=daily_series,
            forecast_series=forecast_series,
            telemetry=await self._telemetry(ws_connected_clients),
        )
