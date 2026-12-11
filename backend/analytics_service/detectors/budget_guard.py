from analytics_service.detectors.base import BaseDetector, DetectionContext, DetectionSignal


class BudgetGuardDetector(BaseDetector):
    name = "budget_guard"
    weight = 0.14

    def evaluate(self, ctx: DetectionContext) -> DetectionSignal:
        budget = max(float(ctx.category.monthly_budget), 1.0)
        amount = float(ctx.expense.amount)
        month_spend = ctx.month_spend_including_current
        prior_spend = max(0.0, month_spend - amount)
        prior_utilization_pct = (prior_spend / budget) * 100.0
        utilization_pct = (month_spend / budget) * 100.0
        single_share_pct = (amount / budget) * 100.0

        crossed_ceiling = prior_utilization_pct < 100.0 <= utilization_pct and amount >= 15.0
        over_budget = crossed_ceiling or (utilization_pct >= 100.0 and amount >= 25.0 and single_share_pct >= 2.5)
        near_budget = utilization_pct >= 88.0 and single_share_pct >= 15.0
        heavy_single = single_share_pct >= 40.0

        triggered = over_budget or near_budget or heavy_single

        if over_budget:
            score = min(100.0, 68.0 + (utilization_pct - 100.0) * 1.4)
            summary = (
                f"Pushes {ctx.category.name} over its monthly budget "
                f"({utilization_pct:.0f}% used: ${month_spend:,.2f} of ${budget:,.2f})"
            )
        elif heavy_single:
            score = min(92.0, 52.0 + (single_share_pct - 40.0) * 1.2)
            summary = (
                f"This single charge uses {single_share_pct:.0f}% of the monthly {ctx.category.name} budget"
            )
        elif near_budget:
            score = min(75.0, 45.0 + (utilization_pct - 88.0) * 2.0)
            summary = f"{ctx.category.name} is nearly out of monthly budget ({utilization_pct:.0f}% used)"
        else:
            score = min(30.0, max(0.0, (utilization_pct - 50.0) * 0.6))
            summary = f"Within monthly budget ({utilization_pct:.0f}% of ${budget:,.2f} used)"

        return DetectionSignal(
            detector=self.name,
            triggered=triggered,
            score=score,
            weight=self.weight,
            summary=summary,
            metrics={
                "monthly_budget": round(budget, 2),
                "month_spend": round(month_spend, 2),
                "utilization_pct": round(utilization_pct, 1),
                "single_share_pct": round(single_share_pct, 1),
            },
        )
