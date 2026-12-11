import math
from collections import Counter
import numpy as np
from sklearn.ensemble import IsolationForest
from analytics_service.detectors.base import BaseDetector, DetectionContext, DetectionSignal
from app.models import Expense


class IsolationForestDetector(BaseDetector):
    name = "isolation_forest"
    weight = 0.32
    min_samples = 15

    def _build_features(
        self,
        expense: Expense,
        category_medians: dict,
        merchant_counts: Counter,
        total_records: int,
    ) -> list[float]:
        amount = max(float(expense.amount), 0.01)
        cat_median = max(float(category_medians.get(expense.category_id, amount)), 1.0)
        ratio = amount / cat_median
        hour = expense.occurred_at.hour + (expense.occurred_at.minute / 60.0)
        angle = 2.0 * math.pi * (hour / 24.0)
        day_of_week = expense.occurred_at.weekday() / 6.0
        is_off_hours = 1.0 if (hour < 6.5 or hour >= 21.5) else 0.0
        merchant_key = expense.merchant.strip().lower()
        merchant_freq = merchant_counts.get(merchant_key, 0) / max(total_records, 1)
        merchant_rarity = 1.0 - min(1.0, merchant_freq * 8.0)

        return [
            math.log1p(amount),
            min(ratio, 20.0),
            math.sin(angle),
            math.cos(angle),
            day_of_week,
            is_off_hours,
            merchant_rarity,
        ]

    def evaluate(self, ctx: DetectionContext) -> DetectionSignal:
        training_rows = [e for e in ctx.global_history if e.id != ctx.expense.id]
        if len(training_rows) < self.min_samples:
            return DetectionSignal(
                detector=self.name,
                triggered=False,
                score=0.0,
                weight=self.weight,
                summary=f"ML model warming up ({len(training_rows)}/{self.min_samples} baseline samples)",
                metrics={
                    "model_ready": False,
                    "sample_count": len(training_rows),
                    "decision_score": None,
                },
            )

        amounts_by_cat: dict = {}
        merchant_counts: Counter = Counter()
        for row in training_rows:
            amounts_by_cat.setdefault(row.category_id, []).append(float(row.amount))
            merchant_counts[row.merchant.strip().lower()] += 1

        category_medians = {
            cat_id: float(np.median(vals)) for cat_id, vals in amounts_by_cat.items()
        }

        train_matrix = np.array(
            [
                self._build_features(row, category_medians, merchant_counts, len(training_rows))
                for row in training_rows
            ],
            dtype=float,
        )
        target_vector = np.array(
            [
                self._build_features(
                    ctx.expense, category_medians, merchant_counts, len(training_rows)
                )
            ],
            dtype=float,
        )

        combined_matrix = np.vstack([train_matrix, target_vector])
        model = IsolationForest(
            n_estimators=100,
            contamination=0.05,
            random_state=42,
        )
        model.fit(combined_matrix)

        raw_decision = float(model.decision_function(target_vector)[0])
        prediction = int(model.predict(target_vector)[0])
        train_scores = model.score_samples(train_matrix)
        target_sample_score = float(model.score_samples(target_vector)[0])
        train_median = float(np.median(train_scores))
        train_std = max(float(np.std(train_scores)), 0.025)
        isolation_z = max(0.0, (train_median - target_sample_score) / train_std)

        hour = ctx.expense.occurred_at.hour
        merchant_seen = merchant_counts.get(ctx.expense.merchant.strip().lower(), 0)
        cat_median = category_medians.get(ctx.expense.category_id, float(ctx.expense.amount))
        ratio_to_median = float(ctx.expense.amount) / max(cat_median, 1.0)
        is_off_hours = hour < 6 or hour >= 22

        behavioral_anomaly = ratio_to_median >= 1.65 or is_off_hours or merchant_seen == 0
        raw_risk = min(100.0, max(0.0, isolation_z * 26.0 + (22.0 if prediction == -1 else 0.0)))
        risk_score = raw_risk if behavioral_anomaly else min(42.0, raw_risk * 0.55)

        sensitivity = max(0.4, float(ctx.category.alert_sensitivity))
        cutoff = 55.0 / sensitivity
        triggered = behavioral_anomaly and (
            (prediction == -1 and risk_score >= cutoff) or isolation_z >= 2.6
        )

        factors: list[str] = []
        if ratio_to_median > 1.8:
            factors.append("elevated spend magnitude")
        if is_off_hours:
            factors.append(f"off-hours timestamp ({hour:02d}:00 UTC)")
        if merchant_seen == 0:
            factors.append("unseen merchant profile")

        factor_text = ", ".join(factors) if factors else "multi-feature behavioral isolation"
        summary = (
            f"IsolationForest flagged outlier ({factor_text}; ML risk {risk_score:.0f}/100)"
            if triggered
            else f"Behavior aligns with learned spend manifold (ML risk {risk_score:.0f}/100)"
        )

        return DetectionSignal(
            detector=self.name,
            triggered=triggered,
            score=risk_score,
            weight=self.weight,
            summary=summary,
            metrics={
                "model_ready": True,
                "sample_count": len(training_rows),
                "decision_score": round(raw_decision, 4),
                "outlier_prediction": prediction == -1,
                "merchant_prior_count": merchant_seen,
                "hour_utc": hour,
            },
        )
