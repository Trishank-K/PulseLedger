import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from app.models import Category, Expense


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


@dataclass(frozen=True)
class ExpenseSnapshot:
    id: uuid.UUID
    category_id: uuid.UUID
    merchant: str
    amount: float
    occurred_at: datetime
    utc_offset_minutes: int = 0

    @property
    def local_time(self) -> datetime:
        return self.occurred_at.astimezone(timezone(timedelta(minutes=self.utc_offset_minutes)))

    @property
    def merchant_key(self) -> str:
        return self.merchant.strip().lower()

    @classmethod
    def from_model(cls, expense: Expense) -> "ExpenseSnapshot":
        return cls(
            id=expense.id,
            category_id=expense.category_id,
            merchant=expense.merchant,
            amount=float(expense.amount),
            occurred_at=as_utc(expense.occurred_at),
            utc_offset_minutes=int(expense.utc_offset_minutes or 0),
        )


@dataclass(frozen=True)
class CategoryProfile:
    id: uuid.UUID
    name: str
    monthly_budget: float
    alert_sensitivity: float

    @classmethod
    def from_model(cls, category: Category) -> "CategoryProfile":
        return cls(
            id=category.id,
            name=category.name,
            monthly_budget=float(category.monthly_budget),
            alert_sensitivity=float(category.alert_sensitivity),
        )


@dataclass(frozen=True)
class DetectionContext:
    expense: ExpenseSnapshot
    category: CategoryProfile
    category_history: list[ExpenseSnapshot]
    global_history: list[ExpenseSnapshot]
    month_spend_including_current: float


@dataclass
class DetectionSignal:
    detector: str
    triggered: bool
    score: float
    weight: float
    summary: str
    metrics: dict[str, float | int | str | bool | None] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "detector": self.detector,
            "triggered": self.triggered,
            "score": round(self.score, 2),
            "weight": self.weight,
            "summary": self.summary,
            "metrics": self.metrics,
        }


class BaseDetector(ABC):
    name: str
    weight: float

    @abstractmethod
    def evaluate(self, ctx: DetectionContext) -> DetectionSignal:
        raise NotImplementedError
