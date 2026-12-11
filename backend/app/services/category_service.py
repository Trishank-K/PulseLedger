import uuid
from decimal import Decimal
from sqlalchemy.ext.asyncio import AsyncSession
from app.repositories.category_repo import CategoryRepository
from app.schemas.category import CategoryBaselineRead, CategoryCreate, CategoryRead, CategoryUpdate, CategoryWithStats


class CategoryService:
    def __init__(self, session: AsyncSession) -> None:
        self.repo = CategoryRepository(session)

    async def list_with_stats(self, tz_offset_minutes: int = 0) -> list[CategoryWithStats]:
        categories = await self.repo.list_all()
        stats_map = await self.repo.get_category_month_stats(tz_offset_minutes)
        results: list[CategoryWithStats] = []
        for cat in categories:
            stat = stats_map.get(
                cat.id,
                {
                    "current_month_spend": Decimal("0.00"),
                    "expense_count": 0,
                    "open_alert_count": 0,
                },
            )
            spend = stat["current_month_spend"]
            budget = Decimal(str(cat.monthly_budget))
            utilization = float((spend / budget) * Decimal("100")) if budget > 0 else 0.0
            baseline_read = (
                CategoryBaselineRead.model_validate(cat.baseline) if cat.baseline is not None else None
            )
            results.append(
                CategoryWithStats(
                    id=cat.id,
                    name=cat.name,
                    slug=cat.slug,
                    color=cat.color,
                    icon=cat.icon,
                    monthly_budget=cat.monthly_budget,
                    alert_sensitivity=cat.alert_sensitivity,
                    created_at=cat.created_at,
                    current_month_spend=spend,
                    utilization_pct=round(utilization, 1),
                    open_alert_count=stat["open_alert_count"],
                    expense_count=stat["expense_count"],
                    baseline=baseline_read,
                )
            )
        return results

    async def create(self, payload: CategoryCreate) -> CategoryRead:
        category = await self.repo.create(payload)
        return CategoryRead.model_validate(category)

    async def update(self, category_id: uuid.UUID, payload: CategoryUpdate) -> CategoryRead | None:
        category = await self.repo.get_by_id(category_id)
        if category is None:
            return None
        updated = await self.repo.update(category, payload)
        return CategoryRead.model_validate(updated)
