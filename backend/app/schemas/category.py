import uuid
from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field


class CategoryBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    color: str = Field(..., min_length=4, max_length=16)
    icon: str = Field(..., min_length=2, max_length=40)
    monthly_budget: Decimal = Field(..., gt=0, max_digits=12, decimal_places=2)
    alert_sensitivity: float = Field(default=1.0, ge=0.4, le=2.5)


class CategoryCreate(CategoryBase):
    slug: str | None = Field(default=None, min_length=2, max_length=80)


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    color: str | None = Field(default=None, min_length=4, max_length=16)
    icon: str | None = Field(default=None, min_length=2, max_length=40)
    monthly_budget: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    alert_sensitivity: float | None = Field(default=None, ge=0.4, le=2.5)


class CategoryRead(CategoryBase):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    created_at: datetime


class CategoryBaselineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    sample_count: int
    mean_amount: Decimal
    median_amount: Decimal
    mad_amount: Decimal
    std_amount: Decimal
    p95_amount: Decimal
    monthly_spend: Decimal
    updated_at: datetime | None = None


class CategoryWithStats(CategoryRead):
    current_month_spend: Decimal = Decimal("0.00")
    utilization_pct: float = 0.0
    open_alert_count: int = 0
    expense_count: int = 0
    baseline: CategoryBaselineRead | None = None
