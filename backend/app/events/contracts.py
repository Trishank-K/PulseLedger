from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any


class EventType(str, Enum):
    EXPENSE_CREATED = "expense.created"
    EXPENSE_UPDATED = "expense.updated"
    EXPENSE_DELETED = "expense.deleted"
    ALERT_CREATED = "alert.created"
    ALERT_UPDATED = "alert.updated"
    ALERT_CLEARED = "alert.cleared"
    BASELINE_UPDATED = "baseline.updated"
    OUTBOX_WAKE = "outbox.wake"


@dataclass
class DomainEvent:
    event_type: str
    payload: dict[str, Any]
    emitted_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def to_dict(self) -> dict[str, Any]:
        return {
            "type": self.event_type,
            "payload": self.payload,
            "emitted_at": self.emitted_at,
        }
