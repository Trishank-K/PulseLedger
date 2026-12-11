import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from app.schemas.category import CategoryRead


class DetectorSignalSchema(BaseModel):
    detector: str
    triggered: bool
    score: float
    weight: float
    summary: str
    metrics: dict[str, float | int | str | bool | None] = Field(default_factory=dict)


class AlertExpenseSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    merchant: str
    description: str
    amount: Decimal
    currency: str
    payment_method: str
    occurred_at: datetime
    version: int


class AlertRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    expense_id: uuid.UUID
    category_id: uuid.UUID
    severity: str
    status: str
    anomaly_score: float
    primary_detector: str
    title: str
    reason: str
    signals_json: list[DetectorSignalSchema]
    expected_amount: Decimal | None
    actual_amount: Decimal
    version: int
    created_at: datetime
    resolved_at: datetime | None
    expense: AlertExpenseSummary | None = None
    category: CategoryRead | None = None


class AlertTriageRequest(BaseModel):
    status: Literal["open", "acknowledged", "dismissed", "resolved"]
    version: int = Field(..., ge=1)


class AlertListResponse(BaseModel):
    items: list[AlertRead]
    total: int
    open_count: int
    critical_count: int
    high_count: int
