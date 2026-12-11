import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from analytics_service.detectors import (
    BaseDetector,
    BudgetGuardDetector,
    DetectionContext,
    DetectionSignal,
    IsolationForestDetector,
    ModifiedZScoreDetector,
    VelocityBurstDetector,
)
from app.models import AnomalyAlert, Category, Expense


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


class AnomalyEngine:
    def __init__(self, detectors: list[BaseDetector] | None = None) -> None:
        self.detectors: list[BaseDetector] = detectors or [
            ModifiedZScoreDetector(),
            IsolationForestDetector(),
            VelocityBurstDetector(),
            BudgetGuardDetector(),
        ]

    def _classify_severity(self, score: float, triggered_count: int) -> str:
        if score >= 82.0 or (score >= 72.0 and triggered_count >= 2):
            return "critical"
        if score >= 65.0:
            return "high"
        if score >= 48.0:
            return "medium"
        return "low"

    def _compute_composite(self, signals: list[DetectionSignal]) -> tuple[float, bool, DetectionSignal]:
        triggered = [s for s in signals if s.triggered]
        weighted_sum = sum(s.score * s.weight for s in signals)
        peak_signal = max(signals, key=lambda s: s.score)

        if not triggered:
            return round(weighted_sum, 1), False, peak_signal

        top_triggered = max(triggered, key=lambda s: s.score)
        consensus_bonus = min(18.0, (len(triggered) - 1) * 9.5)
        composite = min(100.0, max(weighted_sum * 1.15, top_triggered.score * 0.88) + consensus_bonus)
        return round(composite, 1), composite >= 44.0, top_triggered

    def _build_title(self, primary: DetectionSignal, category_name: str) -> str:
        titles = {
            "modified_zscore": f"Statistical Spend Spike in {category_name}",
            "isolation_forest": f"ML Behavioral Outlier in {category_name}",
            "velocity_burst": f"Rapid Transaction Velocity in {category_name}",
            "budget_guard": f"Budget Ceiling Breach in {category_name}",
        }
        return titles.get(primary.detector, f"Unusual Activity in {category_name}")

    async def _build_context(
        self,
        session: AsyncSession,
        expense: Expense,
        category: Category,
    ) -> DetectionContext:
        lookback_start = _ensure_utc(expense.occurred_at) - timedelta(days=90)
        global_rows = await session.execute(
            select(Expense)
            .where(Expense.occurred_at >= lookback_start)
            .order_by(Expense.occurred_at.asc())
        )
        global_history = list(global_rows.scalars().all())
        for row in global_history:
            row.occurred_at = _ensure_utc(row.occurred_at)
        expense.occurred_at = _ensure_utc(expense.occurred_at)

        category_history = [e for e in global_history if e.category_id == expense.category_id]

        month_start = expense.occurred_at.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        month_spend = sum(
            float(e.amount)
            for e in category_history
            if e.id != expense.id and e.occurred_at >= month_start
        ) + float(expense.amount)

        return DetectionContext(
            expense=expense,
            category=category,
            category_history=category_history,
            global_history=global_history,
            month_spend_including_current=month_spend,
        )

    async def evaluate_expense(
        self,
        session: AsyncSession,
        expense_id: uuid.UUID,
        replace_existing_open: bool = True,
    ) -> AnomalyAlert | None:
        exp_res = await session.execute(
            select(Expense).options(selectinload(Expense.category)).where(Expense.id == expense_id)
        )
        expense = exp_res.scalar_one_or_none()
        if expense is None or expense.category is None:
            return None

        if replace_existing_open:
            await session.execute(
                delete(AnomalyAlert).where(
                    AnomalyAlert.expense_id == expense.id,
                    AnomalyAlert.status == "open",
                )
            )

        ctx = await self._build_context(session, expense, expense.category)
        signals = [detector.evaluate(ctx) for detector in self.detectors]
        composite_score, should_alert, primary = self._compute_composite(signals)

        if not should_alert:
            return None

        triggered_signals = [s for s in signals if s.triggered]
        severity = self._classify_severity(composite_score, len(triggered_signals))

        stat_signal = next((s for s in signals if s.detector == "modified_zscore"), None)
        expected_val = None
        if stat_signal and stat_signal.metrics.get("median") is not None:
            expected_val = Decimal(f"{float(stat_signal.metrics['median']):.2f}")

        reasons = [s.summary for s in triggered_signals]
        alert = AnomalyAlert(
            expense_id=expense.id,
            category_id=expense.category_id,
            severity=severity,
            status="open",
            anomaly_score=composite_score,
            primary_detector=primary.detector,
            title=self._build_title(primary, expense.category.name),
            reason=" • ".join(reasons),
            signals_json=[s.to_dict() for s in signals],
            expected_amount=expected_val,
            actual_amount=expense.amount,
            version=1,
        )
        session.add(alert)
        await session.flush()

        loaded = await session.execute(
            select(AnomalyAlert)
            .options(selectinload(AnomalyAlert.expense), selectinload(AnomalyAlert.category))
            .where(AnomalyAlert.id == alert.id)
        )
        return loaded.scalar_one()

    async def preview_risk(
        self,
        session: AsyncSession,
        *,
        category_id: uuid.UUID,
        merchant: str,
        amount: Decimal,
        occurred_at: datetime | None = None,
    ) -> dict:
        cat_res = await session.execute(select(Category).where(Category.id == category_id))
        category = cat_res.scalar_one_or_none()
        if category is None:
            raise ValueError("Category not found")

        ts = _ensure_utc(occurred_at or datetime.now(timezone.utc))
        synthetic = Expense(
            id=uuid.uuid4(),
            category_id=category.id,
            merchant=merchant.strip() or "Preview Merchant",
            description="",
            amount=amount,
            currency="USD",
            payment_method="corporate_card",
            occurred_at=ts,
            is_recurring=False,
            version=1,
        )
        ctx = await self._build_context(session, synthetic, category)
        signals = [detector.evaluate(ctx) for detector in self.detectors]
        composite_score, should_alert, primary = self._compute_composite(signals)
        triggered_count = sum(1 for s in signals if s.triggered)
        severity = self._classify_severity(composite_score, triggered_count) if should_alert else "normal"
        return {
            "will_trigger_alert": should_alert,
            "anomaly_score": composite_score,
            "severity": severity,
            "primary_detector": primary.detector if should_alert else None,
            "signals": [s.to_dict() for s in signals],
        }
