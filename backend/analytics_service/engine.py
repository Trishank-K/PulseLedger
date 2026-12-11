import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal
from sqlalchemy import select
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
from analytics_service.detectors.base import CategoryProfile, ExpenseSnapshot, as_utc
from app.models import AnomalyAlert, Category, Expense
from app.schemas.expense import resolve_occurrence

ALERT_THRESHOLD = 44.0
CORROBORATING_DETECTORS = frozenset({"modified_zscore", "budget_guard"})
STRONG_SIGNAL_SCORE = 70.0
UNCORROBORATED_SCORE_CAP = 78.0
LOOKBACK_DAYS = 90


@dataclass(frozen=True)
class RiskAssessment:
    signals: list[DetectionSignal]
    composite_score: float
    should_alert: bool
    primary: DetectionSignal
    severity: str

    @property
    def triggered(self) -> list[DetectionSignal]:
        return [s for s in self.signals if s.triggered]


@dataclass(frozen=True)
class AlertOutcome:
    action: Literal["created", "updated", "cleared"]
    alert: AnomalyAlert | None
    alert_id: uuid.UUID
    expense_id: uuid.UUID


def local_month_start(moment: datetime, utc_offset_minutes: int) -> datetime:
    local = as_utc(moment).astimezone(timezone(timedelta(minutes=utc_offset_minutes)))
    start_local = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start_local.astimezone(timezone.utc)


class AnomalyEngine:
    def __init__(self, detectors: list[BaseDetector] | None = None) -> None:
        self.detectors: list[BaseDetector] = detectors or [
            ModifiedZScoreDetector(),
            IsolationForestDetector(),
            VelocityBurstDetector(),
            BudgetGuardDetector(),
        ]

    @staticmethod
    def _is_corroborated(triggered: list[DetectionSignal]) -> bool:
        if len(triggered) >= 2:
            return True
        return any(
            s.detector in CORROBORATING_DETECTORS and s.score >= STRONG_SIGNAL_SCORE
            for s in triggered
        )

    def _classify_severity(self, score: float, triggered: list[DetectionSignal]) -> str:
        corroborated = self._is_corroborated(triggered)
        if corroborated and (score >= 82.0 or (score >= 72.0 and len(triggered) >= 2)):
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
        if not self._is_corroborated(triggered):
            composite = min(composite, UNCORROBORATED_SCORE_CAP)
        return round(composite, 1), composite >= ALERT_THRESHOLD, top_triggered

    def _score(self, ctx: DetectionContext) -> RiskAssessment:
        signals = [detector.evaluate(ctx) for detector in self.detectors]
        composite_score, should_alert, primary = self._compute_composite(signals)
        triggered = [s for s in signals if s.triggered]
        severity = self._classify_severity(composite_score, triggered) if should_alert else "normal"
        return RiskAssessment(
            signals=signals,
            composite_score=composite_score,
            should_alert=should_alert,
            primary=primary,
            severity=severity,
        )

    def _build_title(self, primary: DetectionSignal, category_name: str) -> str:
        titles = {
            "modified_zscore": f"Unusually large charge in {category_name}",
            "isolation_forest": f"Unusual spending pattern in {category_name}",
            "velocity_burst": f"Repeated charges in {category_name}",
            "budget_guard": f"Monthly budget exceeded in {category_name}",
        }
        return titles.get(primary.detector, f"Unusual charge in {category_name}")

    async def _build_context(
        self,
        session: AsyncSession,
        target: ExpenseSnapshot,
        category: CategoryProfile,
    ) -> DetectionContext:
        lookback_start = target.occurred_at - timedelta(days=LOOKBACK_DAYS)
        rows = await session.execute(
            select(
                Expense.id,
                Expense.category_id,
                Expense.merchant,
                Expense.amount,
                Expense.occurred_at,
                Expense.utc_offset_minutes,
            )
            .where(Expense.occurred_at >= lookback_start)
            .order_by(Expense.occurred_at.asc())
        )
        global_history = [
            ExpenseSnapshot(
                id=row.id,
                category_id=row.category_id,
                merchant=row.merchant,
                amount=float(row.amount),
                occurred_at=as_utc(row.occurred_at),
                utc_offset_minutes=int(row.utc_offset_minutes or 0),
            )
            for row in rows
        ]
        category_history = [e for e in global_history if e.category_id == target.category_id]

        month_start = local_month_start(target.occurred_at, target.utc_offset_minutes)
        month_spend = sum(
            e.amount
            for e in category_history
            if e.id != target.id and month_start <= e.occurred_at <= target.occurred_at
        ) + target.amount

        return DetectionContext(
            expense=target,
            category=category,
            category_history=category_history,
            global_history=global_history,
            month_spend_including_current=month_spend,
        )

    async def assess(
        self,
        session: AsyncSession,
        target: ExpenseSnapshot,
        category: CategoryProfile,
    ) -> RiskAssessment:
        ctx = await self._build_context(session, target, category)
        return await asyncio.to_thread(self._score, ctx)

    async def evaluate_expense(
        self,
        session: AsyncSession,
        expense_id: uuid.UUID,
    ) -> AlertOutcome | None:
        exp_res = await session.execute(
            select(Expense).options(selectinload(Expense.category)).where(Expense.id == expense_id)
        )
        expense = exp_res.scalar_one_or_none()
        if expense is None or expense.category is None:
            return None

        existing_res = await session.execute(
            select(AnomalyAlert).where(AnomalyAlert.expense_id == expense.id)
        )
        existing = existing_res.scalar_one_or_none()

        assessment = await self.assess(
            session,
            ExpenseSnapshot.from_model(expense),
            CategoryProfile.from_model(expense.category),
        )

        if not assessment.should_alert:
            if existing is not None and existing.status == "open":
                alert_id = existing.id
                await session.delete(existing)
                await session.flush()
                return AlertOutcome("cleared", None, alert_id, expense.id)
            return None

        stat_signal = next((s for s in assessment.signals if s.detector == "modified_zscore"), None)
        expected_val = None
        if stat_signal and stat_signal.metrics.get("median") is not None:
            expected_val = Decimal(f"{float(stat_signal.metrics['median']):.2f}")

        fields = {
            "category_id": expense.category_id,
            "severity": assessment.severity,
            "anomaly_score": assessment.composite_score,
            "primary_detector": assessment.primary.detector,
            "title": self._build_title(assessment.primary, expense.category.name),
            "reason": " • ".join(s.summary for s in assessment.triggered),
            "signals_json": [s.to_dict() for s in assessment.signals],
            "expected_amount": expected_val,
            "actual_amount": expense.amount,
        }

        if existing is not None:
            for key, value in fields.items():
                setattr(existing, key, value)
            existing.version = existing.version + 1
            alert = existing
            action: Literal["created", "updated"] = "updated"
        else:
            alert = AnomalyAlert(expense_id=expense.id, status="open", version=1, **fields)
            session.add(alert)
            action = "created"
        await session.flush()

        loaded = await session.execute(
            select(AnomalyAlert)
            .options(selectinload(AnomalyAlert.expense), selectinload(AnomalyAlert.category))
            .where(AnomalyAlert.id == alert.id)
            .execution_options(populate_existing=True)
        )
        refreshed = loaded.scalar_one()
        return AlertOutcome(action, refreshed, refreshed.id, expense.id)

    async def preview_risk(
        self,
        session: AsyncSession,
        *,
        category_id: uuid.UUID,
        merchant: str,
        amount: Decimal,
        occurred_at: datetime | None = None,
        utc_offset_minutes: int | None = None,
    ) -> dict:
        cat_res = await session.execute(select(Category).where(Category.id == category_id))
        category = cat_res.scalar_one_or_none()
        if category is None:
            raise ValueError("Category not found")

        moment, offset = resolve_occurrence(occurred_at, utc_offset_minutes)
        synthetic = ExpenseSnapshot(
            id=uuid.uuid4(),
            category_id=category.id,
            merchant=merchant.strip() or "Preview Merchant",
            amount=float(amount),
            occurred_at=moment,
            utc_offset_minutes=offset,
        )
        assessment = await self.assess(session, synthetic, CategoryProfile.from_model(category))
        return {
            "will_trigger_alert": assessment.should_alert,
            "anomaly_score": assessment.composite_score,
            "severity": assessment.severity,
            "primary_detector": assessment.primary.detector if assessment.should_alert else None,
            "signals": [s.to_dict() for s in assessment.signals],
        }
