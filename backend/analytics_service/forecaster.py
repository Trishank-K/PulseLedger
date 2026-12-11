from datetime import date, timedelta
from decimal import Decimal
import numpy as np
from app.schemas.analytics import DailySpendPoint, ForecastPoint


class SpendForecaster:
    def forecast_next_days(
        self,
        daily_series: list[DailySpendPoint],
        horizon: int = 7,
    ) -> list[ForecastPoint]:
        if not daily_series:
            start = date.today() + timedelta(days=1)
            return [
                ForecastPoint(
                    day=start + timedelta(days=i),
                    projected_spend=Decimal("0.00"),
                    lower_bound=Decimal("0.00"),
                    upper_bound=Decimal("0.00"),
                )
                for i in range(horizon)
            ]

        values = np.array([float(p.total_spend) for p in daily_series], dtype=float)
        n = len(values)
        last_day = daily_series[-1].day

        if n < 3:
            avg = float(np.mean(values))
            spread = max(avg * 0.25, 25.0)
            return [
                ForecastPoint(
                    day=last_day + timedelta(days=step),
                    projected_spend=Decimal(f"{max(0.0, avg):.2f}"),
                    lower_bound=Decimal(f"{max(0.0, avg - spread):.2f}"),
                    upper_bound=Decimal(f"{max(0.0, avg + spread):.2f}"),
                )
                for step in range(1, horizon + 1)
            ]

        x = np.arange(n, dtype=float)
        weights = np.exp(np.linspace(-1.2, 0.0, n))
        slope, intercept = np.polyfit(x, values, 1, w=weights)

        alpha = 0.28
        ema = values[0]
        for v in values[1:]:
            ema = alpha * v + (1.0 - alpha) * ema

        fitted = slope * x + intercept
        residual_std = float(np.std(values - fitted))
        base_spread = max(residual_std * 0.85, float(np.median(values)) * 0.18, 25.0)

        points: list[ForecastPoint] = []
        for step in range(1, horizon + 1):
            trend_pred = slope * (n - 1 + step) + intercept
            blended = 0.55 * ema + 0.45 * trend_pred
            projected = max(0.0, blended)
            horizon_spread = base_spread * (1.0 + 0.08 * step)
            points.append(
                ForecastPoint(
                    day=last_day + timedelta(days=step),
                    projected_spend=Decimal(f"{projected:.2f}"),
                    lower_bound=Decimal(f"{max(0.0, projected - horizon_spread):.2f}"),
                    upper_bound=Decimal(f"{projected + horizon_spread:.2f}"),
                )
            )
        return points
