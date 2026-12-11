import numpy as np
from analytics_service.detectors.base import BaseDetector, DetectionContext, DetectionSignal


class ModifiedZScoreDetector(BaseDetector):
    name = "modified_zscore"
    weight = 0.38

    def evaluate(self, ctx: DetectionContext) -> DetectionSignal:
        amount = float(ctx.expense.amount)
        prior_amounts = [float(e.amount) for e in ctx.category_history if e.id != ctx.expense.id]

        if len(prior_amounts) < 4:
            budget = float(ctx.category.monthly_budget)
            ratio = amount / max(budget, 1.0)
            triggered = ratio >= 0.35
            score = min(100.0, max(0.0, (ratio - 0.15) * 220.0)) if triggered else min(20.0, ratio * 50.0)
            return DetectionSignal(
                detector=self.name,
                triggered=triggered,
                score=score,
                weight=self.weight,
                summary=(
                    f"${amount:,.2f} takes up {ratio * 100:.0f}% of the monthly {ctx.category.name} budget in one charge"
                    if triggered
                    else f"Within expected range for {ctx.category.name}"
                ),
                metrics={
                    "sample_count": len(prior_amounts),
                    "budget_share_pct": round(ratio * 100, 1),
                    "modified_z": None,
                    "median": None,
                },
            )

        arr = np.array(prior_amounts, dtype=float)
        median = float(np.median(arr))
        deviations = np.abs(arr - median)
        mad = float(np.median(deviations))
        p95 = float(np.percentile(arr, 95))
        std = float(np.std(arr))

        if mad > 1e-6:
            modified_z = 0.6745 * (amount - median) / mad
        elif std > 1e-6:
            modified_z = (amount - median) / std
        else:
            modified_z = (amount - median) / max(median * 0.15, 1.0)

        sensitivity = max(0.4, float(ctx.category.alert_sensitivity))
        threshold = 3.2 / sensitivity
        ratio_to_median = amount / max(median, 1.0)
        triggered = amount >= 20.0 and modified_z >= threshold and ratio_to_median >= 1.85

        if modified_z <= 1.0:
            score = 0.0
        else:
            normalized = (modified_z - 1.0) / max(threshold * 2.1, 1.0)
            score = min(100.0, max(0.0, normalized * 100.0))

        summary = (
            f"${amount:,.2f} is {ratio_to_median:.1f}x higher than a typical {ctx.category.name} expense "
            f"(usually around ${median:,.2f})"
            if triggered
            else f"Close to typical {ctx.category.name} spending (usually around ${median:,.2f})"
        )

        return DetectionSignal(
            detector=self.name,
            triggered=triggered,
            score=score,
            weight=self.weight,
            summary=summary,
            metrics={
                "sample_count": len(prior_amounts),
                "median": round(median, 2),
                "mad": round(mad, 2),
                "p95": round(p95, 2),
                "modified_z": round(modified_z, 2),
                "ratio_to_median": round(ratio_to_median, 2),
                "threshold": round(threshold, 2),
            },
        )
