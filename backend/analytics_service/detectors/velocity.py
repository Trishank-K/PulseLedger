from datetime import timedelta
from analytics_service.detectors.base import BaseDetector, DetectionContext, DetectionSignal


class VelocityBurstDetector(BaseDetector):
    name = "velocity_burst"
    weight = 0.16

    def evaluate(self, ctx: DetectionContext) -> DetectionSignal:
        target_time = ctx.expense.occurred_at
        window_start = target_time - timedelta(hours=2)
        window_end = target_time + timedelta(minutes=5)

        same_cat_recent = [
            e
            for e in ctx.category_history
            if e.id != ctx.expense.id and window_start <= e.occurred_at <= window_end
        ]
        target_merchant = ctx.expense.merchant.strip().lower()
        same_merchant_recent = [
            e for e in same_cat_recent if e.merchant.strip().lower() == target_merchant
        ]

        burst_count = len(same_cat_recent) + 1
        merchant_burst_count = len(same_merchant_recent) + 1
        window_total = float(ctx.expense.amount) + sum(float(e.amount) for e in same_cat_recent)

        triggered = merchant_burst_count >= 3 or burst_count >= 4
        if merchant_burst_count >= 3:
            score = min(100.0, 58.0 + (merchant_burst_count - 2) * 18.0)
            summary = (
                f"{merchant_burst_count} back-to-back charges at "
                f"{ctx.expense.merchant} within 2 hours (${window_total:,.2f} total)"
            )
        elif burst_count >= 4:
            score = min(100.0, 48.0 + (burst_count - 3) * 15.0)
            summary = (
                f"{burst_count} {ctx.category.name} charges in just 2 hours "
                f"(${window_total:,.2f} total)"
            )
        else:
            score = min(25.0, (burst_count - 1) * 10.0)
            summary = f"Normal purchase pace ({burst_count} charge{'s' if burst_count != 1 else ''} in 2 hours)"

        return DetectionSignal(
            detector=self.name,
            triggered=triggered,
            score=score,
            weight=self.weight,
            summary=summary,
            metrics={
                "category_2h_count": burst_count,
                "merchant_2h_count": merchant_burst_count,
                "window_2h_total": round(window_total, 2),
            },
        )
