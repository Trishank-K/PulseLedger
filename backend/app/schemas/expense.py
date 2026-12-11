import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.schemas.category import CategoryRead

MIN_UTC_OFFSET_MINUTES = -840
MAX_UTC_OFFSET_MINUTES = 840


def _clean_merchant(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("merchant must not be blank")
    return cleaned


def resolve_occurrence(
    occurred_at: datetime | None,
    utc_offset_minutes: int | None,
    fallback_offset_minutes: int = 0,
) -> tuple[datetime, int]:
    if occurred_at is None:
        offset = utc_offset_minutes if utc_offset_minutes is not None else fallback_offset_minutes
        return datetime.now(timezone.utc), offset
    if occurred_at.tzinfo is None or occurred_at.utcoffset() is None:
        offset = utc_offset_minutes if utc_offset_minutes is not None else fallback_offset_minutes
        instant = (occurred_at - timedelta(minutes=offset)).replace(tzinfo=timezone.utc)
        return instant, offset
    embedded = int(occurred_at.utcoffset().total_seconds() // 60)
    offset = utc_offset_minutes if utc_offset_minutes is not None else embedded
    return occurred_at.astimezone(timezone.utc), offset


class ExpenseCreate(BaseModel):
    category_id: uuid.UUID
    merchant: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=300)
    amount: Decimal = Field(..., gt=0, max_digits=12, decimal_places=2)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    payment_method: str = Field(default="corporate_card", min_length=2, max_length=40)
    occurred_at: datetime | None = None
    utc_offset_minutes: int | None = Field(
        default=None, ge=MIN_UTC_OFFSET_MINUTES, le=MAX_UTC_OFFSET_MINUTES
    )
    is_recurring: bool = False
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)

    @field_validator("merchant")
    @classmethod
    def merchant_not_blank(cls, value: str) -> str:
        return _clean_merchant(value) or ""

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str) -> str:
        return value.strip()

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, value: str) -> str:
        return value.upper()


NON_NULLABLE_UPDATE_FIELDS = (
    "category_id",
    "merchant",
    "description",
    "amount",
    "currency",
    "payment_method",
    "occurred_at",
    "utc_offset_minutes",
    "is_recurring",
)


class ExpenseUpdate(BaseModel):
    version: int = Field(..., ge=1)
    category_id: uuid.UUID | None = None
    merchant: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=300)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    payment_method: str | None = Field(default=None, min_length=2, max_length=40)
    occurred_at: datetime | None = None
    utc_offset_minutes: int | None = Field(
        default=None, ge=MIN_UTC_OFFSET_MINUTES, le=MAX_UTC_OFFSET_MINUTES
    )
    is_recurring: bool | None = None

    @field_validator("merchant")
    @classmethod
    def merchant_not_blank(cls, value: str | None) -> str | None:
        return _clean_merchant(value)

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, value: str | None) -> str | None:
        return value.upper() if value is not None else None

    @model_validator(mode="after")
    def reject_explicit_nulls(self) -> "ExpenseUpdate":
        nulled = [
            name
            for name in NON_NULLABLE_UPDATE_FIELDS
            if name in self.model_fields_set and getattr(self, name) is None
        ]
        if nulled:
            raise ValueError(f"fields cannot be null: {', '.join(nulled)}")
        return self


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
    utc_offset_minutes: int = 0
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


class IdempotencyConflictDetail(BaseModel):
    error: str = "idempotency_key_reused"
    message: str
    idempotency_key: str
    existing_record: ExpenseRead
