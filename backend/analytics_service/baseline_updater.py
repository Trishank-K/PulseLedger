import uuid
from datetime import datetime, timezone
from decimal import Decimal
import numpy as np
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models import Category, CategoryBaseline, Expense


class BaselineUpdater:
    async def recompute_category(
        self,
        session: AsyncSession,
        category_id: uuid.UUID,
    ) -> CategoryBaseline:
        now = datetime.now(timezone.utc)
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

        rows = await session.execute(
            select(Expense.amount, Expense.occurred_at).where(Expense.category_id == category_id)
        )
        records = rows.all()
        amounts = [float(r[0]) for r in records]
        month_total = sum(
            float(r[0])
            for r in records
            if (r[1].replace(tzinfo=timezone.utc) if r[1].tzinfo is None else r[1]) >= month_start
        )

        baseline_res = await session.execute(
            select(CategoryBaseline).where(CategoryBaseline.category_id == category_id)
        )
        baseline = baseline_res.scalar_one_or_none()
        if baseline is None:
            baseline = CategoryBaseline(category_id=category_id)
            session.add(baseline)

        if amounts:
            arr = np.array(amounts, dtype=float)
            median = float(np.median(arr))
            mad = float(np.median(np.abs(arr - median)))
            baseline.sample_count = len(amounts)
            baseline.mean_amount = Decimal(f"{float(np.mean(arr)):.2f}")
            baseline.median_amount = Decimal(f"{median:.2f}")
            baseline.mad_amount = Decimal(f"{mad:.2f}")
            baseline.std_amount = Decimal(f"{float(np.std(arr)):.2f}")
            baseline.p95_amount = Decimal(f"{float(np.percentile(arr, 95)):.2f}")
            baseline.monthly_spend = Decimal(f"{month_total:.2f}")
        else:
            baseline.sample_count = 0
            baseline.mean_amount = Decimal("0.00")
            baseline.median_amount = Decimal("0.00")
            baseline.mad_amount = Decimal("0.00")
            baseline.std_amount = Decimal("0.00")
            baseline.p95_amount = Decimal("0.00")
            baseline.monthly_spend = Decimal("0.00")

        baseline.updated_at = now
        await session.flush()
        return baseline

    async def recompute_all(self, session: AsyncSession) -> int:
        cat_rows = await session.execute(select(Category.id))
        cat_ids = list(cat_rows.scalars().all())
        for cat_id in cat_ids:
            await self.recompute_category(session, cat_id)
        return len(cat_ids)
