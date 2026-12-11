import uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import desc, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from app.events.contracts import EventType
from app.models import AnomalyAlert, Expense, OutboxEvent
from app.schemas.expense import ExpenseCreate, ExpenseUpdate


class VersionConflictError(Exception):
    def __init__(self, expected_version: int, current_record: Expense) -> None:
        self.expected_version = expected_version
        self.current_record = current_record
        super().__init__(
            f"Version conflict: expected {expected_version}, current {current_record.version}"
        )


class ExpenseRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, expense_id: uuid.UUID) -> Expense | None:
        result = await self.session.execute(
            select(Expense)
            .options(selectinload(Expense.category), selectinload(Expense.alerts))
            .where(Expense.id == expense_id)
        )
        return result.scalar_one_or_none()

    async def get_by_idempotency_key(self, key: str) -> Expense | None:
        result = await self.session.execute(
            select(Expense)
            .options(selectinload(Expense.category), selectinload(Expense.alerts))
            .where(Expense.idempotency_key == key)
        )
        return result.scalar_one_or_none()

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
    ) -> tuple[list[Expense], int]:
        stmt = select(Expense).options(selectinload(Expense.category), selectinload(Expense.alerts))
        count_stmt = select(func.count(func.distinct(Expense.id)))

        if anomalies_only:
            stmt = stmt.join(AnomalyAlert, AnomalyAlert.expense_id == Expense.id)
            count_stmt = count_stmt.join(AnomalyAlert, AnomalyAlert.expense_id == Expense.id)

        conditions = []
        if category_id is not None:
            conditions.append(Expense.category_id == category_id)
        if search:
            pattern = f"%{search.strip()}%"
            conditions.append(
                or_(Expense.merchant.ilike(pattern), Expense.description.ilike(pattern))
            )
        if min_amount is not None:
            conditions.append(Expense.amount >= min_amount)
        if max_amount is not None:
            conditions.append(Expense.amount <= max_amount)
        if start_date is not None:
            conditions.append(Expense.occurred_at >= start_date)
        if end_date is not None:
            conditions.append(Expense.occurred_at <= end_date)

        if conditions:
            stmt = stmt.where(*conditions)
            count_stmt = count_stmt.where(*conditions)

        if anomalies_only:
            stmt = stmt.distinct()

        total_result = await self.session.execute(count_stmt)
        total = int(total_result.scalar_one() or 0)

        rows = await self.session.execute(
            stmt.order_by(desc(Expense.occurred_at), desc(Expense.created_at))
            .limit(limit)
            .offset(offset)
        )
        return list(rows.scalars().unique().all()), total

    async def create_with_outbox(self, payload: ExpenseCreate) -> tuple[Expense, OutboxEvent]:
        occurred = payload.occurred_at or datetime.now(timezone.utc)
        if occurred.tzinfo is None:
            occurred = occurred.replace(tzinfo=timezone.utc)

        expense = Expense(
            category_id=payload.category_id,
            merchant=payload.merchant.strip(),
            description=payload.description.strip(),
            amount=payload.amount,
            currency=payload.currency.upper(),
            payment_method=payload.payment_method,
            occurred_at=occurred,
            is_recurring=payload.is_recurring,
            idempotency_key=payload.idempotency_key,
            version=1,
        )
        self.session.add(expense)
        await self.session.flush()

        outbox = OutboxEvent(
            event_type=EventType.EXPENSE_CREATED.value,
            aggregate_id=expense.id,
            payload_json={
                "expense_id": str(expense.id),
                "category_id": str(expense.category_id),
                "merchant": expense.merchant,
                "amount": str(expense.amount),
                "occurred_at": expense.occurred_at.isoformat(),
                "version": expense.version,
            },
            status="pending",
        )
        self.session.add(outbox)
        await self.session.flush()
        return expense, outbox

    async def update_with_optimistic_lock(
        self,
        expense_id: uuid.UUID,
        payload: ExpenseUpdate,
    ) -> tuple[Expense, OutboxEvent] | None:
        existing = await self.get_by_id(expense_id)
        if existing is None:
            return None

        updates = payload.model_dump(exclude_unset=True, exclude={"version"})
        if "merchant" in updates and updates["merchant"] is not None:
            updates["merchant"] = updates["merchant"].strip()
        if "description" in updates and updates["description"] is not None:
            updates["description"] = updates["description"].strip()
        if "currency" in updates and updates["currency"] is not None:
            updates["currency"] = updates["currency"].upper()
        if "occurred_at" in updates and updates["occurred_at"] is not None:
            if updates["occurred_at"].tzinfo is None:
                updates["occurred_at"] = updates["occurred_at"].replace(tzinfo=timezone.utc)

        now = datetime.now(timezone.utc)
        stmt = (
            update(Expense)
            .where(Expense.id == expense_id, Expense.version == payload.version)
            .values(
                **updates,
                version=Expense.version + 1,
                updated_at=now,
            )
        )
        result = await self.session.execute(stmt)
        if result.rowcount == 0:
            self.session.expire_all()
            current = await self.get_by_id(expense_id)
            if current is None:
                return None
            raise VersionConflictError(expected_version=payload.version, current_record=current)

        self.session.expire_all()
        refreshed = await self.get_by_id(expense_id)
        assert refreshed is not None

        outbox = OutboxEvent(
            event_type=EventType.EXPENSE_UPDATED.value,
            aggregate_id=refreshed.id,
            payload_json={
                "expense_id": str(refreshed.id),
                "category_id": str(refreshed.category_id),
                "merchant": refreshed.merchant,
                "amount": str(refreshed.amount),
                "occurred_at": refreshed.occurred_at.isoformat(),
                "version": refreshed.version,
            },
            status="pending",
        )
        self.session.add(outbox)
        await self.session.flush()
        return refreshed, outbox

    async def delete_with_outbox(self, expense_id: uuid.UUID) -> tuple[Expense, OutboxEvent] | None:
        existing = await self.get_by_id(expense_id)
        if existing is None:
            return None

        outbox = OutboxEvent(
            event_type=EventType.EXPENSE_DELETED.value,
            aggregate_id=existing.id,
            payload_json={
                "expense_id": str(existing.id),
                "category_id": str(existing.category_id),
                "amount": str(existing.amount),
            },
            status="pending",
        )
        self.session.add(outbox)
        await self.session.delete(existing)
        await self.session.flush()
        return existing, outbox
