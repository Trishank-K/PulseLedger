import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.events import DomainEvent, EventType, event_bus
from app.models import Expense
from app.repositories.category_repo import CategoryRepository
from app.repositories.expense_repo import ExpenseRepository
from app.schemas.category import CategoryRead
from app.schemas.expense import (
    ExpenseCreate,
    ExpenseListResponse,
    ExpenseRead,
    ExpenseUpdate,
    resolve_occurrence,
)

SEVERITY_RANK = {"low": 1, "medium": 2, "high": 3, "critical": 4}


class IdempotencyConflictError(Exception):
    def __init__(self, idempotency_key: str, existing: Expense) -> None:
        self.idempotency_key = idempotency_key
        self.existing = existing
        super().__init__(
            "Idempotency-Key was already used for a request with a different payload"
        )


def _payload_matches(existing: Expense, payload: ExpenseCreate) -> bool:
    if (
        existing.category_id != payload.category_id
        or existing.merchant != payload.merchant
        or existing.description != payload.description
        or Decimal(existing.amount) != payload.amount
        or existing.currency != payload.currency
        or existing.payment_method != payload.payment_method
        or existing.is_recurring != payload.is_recurring
    ):
        return False
    if payload.occurred_at is not None:
        occurred, offset = resolve_occurrence(payload.occurred_at, payload.utc_offset_minutes)
        if occurred != existing.occurred_at_utc or offset != existing.utc_offset_minutes:
            return False
    elif payload.utc_offset_minutes is not None:
        if payload.utc_offset_minutes != existing.utc_offset_minutes:
            return False
    return True


def serialize_expense(expense: Expense) -> ExpenseRead:
    alerts = list(expense.alerts or [])
    has_anomaly = len(alerts) > 0
    max_score = max((a.anomaly_score for a in alerts), default=None)
    max_sev = None
    if alerts:
        max_sev = max(alerts, key=lambda a: SEVERITY_RANK.get(a.severity, 0)).severity

    return ExpenseRead(
        id=expense.id,
        category_id=expense.category_id,
        merchant=expense.merchant,
        description=expense.description,
        amount=expense.amount,
        currency=expense.currency,
        payment_method=expense.payment_method,
        occurred_at=expense.occurred_at_utc,
        utc_offset_minutes=expense.utc_offset_minutes or 0,
        is_recurring=expense.is_recurring,
        idempotency_key=expense.idempotency_key,
        version=expense.version,
        created_at=expense.created_at,
        updated_at=expense.updated_at,
        category=CategoryRead.model_validate(expense.category) if expense.category else None,
        has_anomaly=has_anomaly,
        max_anomaly_score=round(max_score, 1) if max_score is not None else None,
        max_severity=max_sev,
    )


class ExpenseService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = ExpenseRepository(session)
        self.category_repo = CategoryRepository(session)

    async def list_expenses(
        self,
        *,
        category_id: uuid.UUID | None = None,
        search: str | None = None,
        anomalies_only: bool = False,
        min_amount: Decimal | None = None,
        max_amount: Decimal | None = None,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> ExpenseListResponse:
        rows, total = await self.repo.list_expenses(
            category_id=category_id,
            search=search,
            anomalies_only=anomalies_only,
            min_amount=min_amount,
            max_amount=max_amount,
            start_date=start_date,
            end_date=end_date,
            limit=limit,
            offset=offset,
        )
        return ExpenseListResponse(
            items=[serialize_expense(e) for e in rows],
            total=total,
            limit=limit,
            offset=offset,
        )

    async def get_expense(self, expense_id: uuid.UUID) -> ExpenseRead | None:
        expense = await self.repo.get_by_id(expense_id)
        if expense is None:
            return None
        return serialize_expense(expense)

    def _replay(self, existing: Expense, payload: ExpenseCreate) -> tuple[ExpenseRead, bool]:
        if not _payload_matches(existing, payload):
            raise IdempotencyConflictError(payload.idempotency_key or "", existing)
        return serialize_expense(existing), False

    async def create_expense(self, payload: ExpenseCreate) -> tuple[ExpenseRead, bool]:
        if payload.idempotency_key:
            existing = await self.repo.get_by_idempotency_key(payload.idempotency_key)
            if existing is not None:
                return self._replay(existing, payload)

        category = await self.category_repo.get_by_id(payload.category_id)
        if category is None:
            raise ValueError("Category not found")

        try:
            async with self.session.begin_nested():
                expense, _ = await self.repo.create_with_outbox(payload)
        except IntegrityError:
            if not payload.idempotency_key:
                raise
            self.session.expire_all()
            existing = await self.repo.get_by_idempotency_key(payload.idempotency_key)
            if existing is None:
                raise
            await self.session.commit()
            return self._replay(existing, payload)

        full_expense = await self.repo.get_by_id(expense.id)
        assert full_expense is not None
        serialized = serialize_expense(full_expense)

        domain_event = DomainEvent(
            event_type=EventType.EXPENSE_CREATED.value,
            payload=serialized.model_dump(mode="json"),
        )
        await event_bus.emit_pg_notify(self.session, domain_event)
        await self.session.commit()
        await event_bus.publish_local(domain_event)
        return serialized, True

    async def update_expense(self, expense_id: uuid.UUID, payload: ExpenseUpdate) -> ExpenseRead | None:
        if payload.category_id is not None:
            category = await self.category_repo.get_by_id(payload.category_id)
            if category is None:
                raise ValueError("Category not found")

        result = await self.repo.update_with_optimistic_lock(expense_id, payload)
        if result is None:
            return None

        updated_expense, _ = result
        serialized = serialize_expense(updated_expense)
        domain_event = DomainEvent(
            event_type=EventType.EXPENSE_UPDATED.value,
            payload=serialized.model_dump(mode="json"),
        )
        await event_bus.emit_pg_notify(self.session, domain_event)
        await self.session.commit()
        await event_bus.publish_local(domain_event)
        return serialized

    async def delete_expense(self, expense_id: uuid.UUID) -> bool:
        result = await self.repo.delete_with_outbox(expense_id)
        if result is None:
            return False

        deleted_expense, _ = result
        domain_event = DomainEvent(
            event_type=EventType.EXPENSE_DELETED.value,
            payload={
                "id": str(deleted_expense.id),
                "category_id": str(deleted_expense.category_id),
            },
        )
        await event_bus.emit_pg_notify(self.session, domain_event)
        await self.session.commit()
        await event_bus.publish_local(domain_event)
        return True
