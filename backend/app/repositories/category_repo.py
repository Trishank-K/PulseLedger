import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from app.models import AnomalyAlert, Category, CategoryBaseline, Expense
from app.schemas.category import CategoryCreate, CategoryUpdate


def _slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower()).strip("-")
    return cleaned or f"cat-{uuid.uuid4().hex[:6]}"


class CategoryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_all(self) -> list[Category]:
        result = await self.session.execute(
            select(Category).options(selectinload(Category.baseline)).order_by(Category.name.asc())
        )
        return list(result.scalars().all())

    async def get_by_id(self, category_id: uuid.UUID) -> Category | None:
        result = await self.session.execute(
            select(Category).options(selectinload(Category.baseline)).where(Category.id == category_id)
        )
        return result.scalar_one_or_none()

    async def get_by_slug(self, slug: str) -> Category | None:
        result = await self.session.execute(select(Category).where(Category.slug == slug))
        return result.scalar_one_or_none()

    async def create(self, payload: CategoryCreate) -> Category:
        slug = payload.slug or _slugify(payload.name)
        category = Category(
            name=payload.name.strip(),
            slug=slug,
            color=payload.color,
            icon=payload.icon,
            monthly_budget=payload.monthly_budget,
            alert_sensitivity=payload.alert_sensitivity,
        )
        self.session.add(category)
        await self.session.flush()
        baseline = CategoryBaseline(category_id=category.id)
        self.session.add(baseline)
        await self.session.commit()
        await self.session.refresh(category)
        return category

    async def update(self, category: Category, payload: CategoryUpdate) -> Category:
        updates = payload.model_dump(exclude_unset=True)
        for field_name, value in updates.items():
            setattr(category, field_name, value)
        await self.session.commit()
        await self.session.refresh(category)
        return category

    async def get_category_month_stats(self, tz_offset_minutes: int = 0) -> dict[uuid.UUID, dict]:
        viewer_tz = timezone(timedelta(minutes=tz_offset_minutes))
        local_now = datetime.now(timezone.utc).astimezone(viewer_tz)
        month_start = local_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(
            timezone.utc
        )

        spend_rows = await self.session.execute(
            select(
                Expense.category_id,
                func.coalesce(func.sum(Expense.amount), 0),
                func.count(Expense.id),
            )
            .where(Expense.occurred_at >= month_start)
            .group_by(Expense.category_id)
        )
        stats: dict[uuid.UUID, dict] = {}
        for cat_id, total_spend, count in spend_rows.all():
            stats[cat_id] = {
                "current_month_spend": Decimal(str(total_spend)),
                "expense_count": int(count),
                "open_alert_count": 0,
            }

        alert_rows = await self.session.execute(
            select(AnomalyAlert.category_id, func.count(AnomalyAlert.id))
            .where(AnomalyAlert.status == "open")
            .group_by(AnomalyAlert.category_id)
        )
        for cat_id, open_count in alert_rows.all():
            if cat_id not in stats:
                stats[cat_id] = {
                    "current_month_spend": Decimal("0.00"),
                    "expense_count": 0,
                    "open_alert_count": int(open_count),
                }
            else:
                stats[cat_id]["open_alert_count"] = int(open_count)

        return stats
