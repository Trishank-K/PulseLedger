from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from app.models import Category, Expense


@dataclass
class DetectionContext:
    expense: Expense
    category: Category
    category_history: list[Expense]
    global_history: list[Expense]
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
