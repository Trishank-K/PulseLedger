import uuid
from datetime import datetime
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from analytics_service.engine import AnomalyEngine
from app.database import get_db
from app.models import OutboxEvent
from app.realtime import ws_manager
from app.schemas.analytics import AnalyticsSummaryRead
from app.schemas.expense import MAX_UTC_OFFSET_MINUTES, MIN_UTC_OFFSET_MINUTES, ExpenseRead
from app.services.dashboard_summary import DashboardSummaryService
from app.services.simulation_service import NoCategoriesError, SimulationService

router = APIRouter(prefix="/analytics", tags=["analytics"])

TzOffsetQuery = Query(
    default=0,
    ge=MIN_UTC_OFFSET_MINUTES,
    le=MAX_UTC_OFFSET_MINUTES,
    description="Viewer's UTC offset in minutes (e.g. 330 for UTC+05:30)",
)


class RiskPreviewRequest(BaseModel):
    category_id: uuid.UUID
    merchant: str = Field(..., min_length=1, max_length=120)
    amount: Decimal = Field(..., gt=0, max_digits=12, decimal_places=2)
    occurred_at: datetime | None = None
    utc_offset_minutes: int | None = Field(
        default=None, ge=MIN_UTC_OFFSET_MINUTES, le=MAX_UTC_OFFSET_MINUTES
    )

    @field_validator("merchant")
    @classmethod
    def merchant_not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("merchant must not be blank")
        return cleaned


class SimulateSpikeRequest(BaseModel):
    utc_offset_minutes: int = Field(default=0, ge=MIN_UTC_OFFSET_MINUTES, le=MAX_UTC_OFFSET_MINUTES)


@router.get("/summary", response_model=AnalyticsSummaryRead)
async def get_analytics_summary(
    days: int = Query(default=30, ge=7, le=90),
    tz_offset_minutes: int = TzOffsetQuery,
    db: AsyncSession = Depends(get_db),
) -> AnalyticsSummaryRead:
    return await DashboardSummaryService(db).build(
        days=days,
        tz_offset_minutes=tz_offset_minutes,
        ws_connected_clients=ws_manager.active_count,
    )


@router.post("/preview-risk")
async def preview_expense_risk(
    payload: RiskPreviewRequest,
    db: AsyncSession = Depends(get_db),
) -> dict:
    try:
        return await AnomalyEngine().preview_risk(
            db,
            category_id=payload.category_id,
            merchant=payload.merchant,
            amount=payload.amount,
            occurred_at=payload.occurred_at,
            utc_offset_minutes=payload.utc_offset_minutes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.post("/simulate-spike", response_model=ExpenseRead, status_code=status.HTTP_201_CREATED)
async def simulate_anomaly_spike(
    payload: SimulateSpikeRequest | None = None,
    db: AsyncSession = Depends(get_db),
) -> ExpenseRead:
    offset = payload.utc_offset_minutes if payload else 0
    try:
        return await SimulationService(db).simulate_spike(utc_offset_minutes=offset)
    except NoCategoriesError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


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
            "last_error": ev.last_error,
            "created_at": ev.created_at.isoformat(),
            "processed_at": ev.processed_at.isoformat() if ev.processed_at else None,
            "payload": ev.payload_json,
        }
        for ev in events
    ]
