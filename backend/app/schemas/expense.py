import uuid
from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field
from app.schemas.category import CategoryRead


class ExpenseCreate(BaseModel):
    category_id: uuid.UUID
    merchant: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=300)
    amount: Decimal = Field(..., gt=0, max_digits=12, decimal_places=2)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    payment_method: str = Field(default="corporate_card", min_length=2, max_length=40)
    occurred_at: datetime | None = None
    is_recurring: bool = False
    idempotency_key: str | None = Field(default=None, max_length=128)


class ExpenseUpdate(BaseModel):
    version: int = Field(..., ge=1)
    category_id: uuid.UUID | None = None
    merchant: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=300)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    payment_method: str | None = Field(default=None, min_length=2, max_length=40)
    occurred_at: datetime | None = None
    is_recurring: bool | None = None


class ExpenseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    category_id: uuid.UUID
    merchant: str
    description: str
    amount: Decimal
    currency: str
    payment_method: str
    occurred_at: datetime
    is_recurring: bool
    idempotency_key: str | None
    version: int
    created_at: datetime
    updated_at: datetime
    category: CategoryRead | None = None
    has_anomaly: bool = False
    max_anomaly_score: float | None = None
    max_severity: str | None = None


class ExpenseListResponse(BaseModel):
    items: list[ExpenseRead]
    total: int
    limit: int
    offset: int


class VersionConflictDetail(BaseModel):
    error: str = "version_conflict"
    message: str
    expected_version: int
    current_version: int
    current_record: ExpenseRead
