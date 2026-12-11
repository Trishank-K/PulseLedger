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

        raw_values = np.array([float(p.total_spend) for p in daily_series], dtype=float)
        n = len(raw_values)
        last_day = daily_series[-1].day

        non_zero = raw_values[raw_values > 0]
        if len(non_zero) >= 4:
            med = float(np.median(non_zero))
            mad = float(np.median(np.abs(non_zero - med)))
            cap = med + 2.5 * max(mad * 1.4826, med * 0.35, 100.0)
            values = np.minimum(raw_values, cap)
        else:
            values = raw_values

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
        weights = np.exp(np.linspace(-1.0, 0.0, n))
        slope, intercept = np.polyfit(x, values, 1, w=weights)
        slope = float(np.clip(slope, -float(np.mean(values)) * 0.04, float(np.mean(values)) * 0.04))

        alpha = 0.22
        ema = values[0]
        for v in values[1:]:
            ema = alpha * v + (1.0 - alpha) * ema

        fitted = slope * x + intercept
        residual_std = float(np.std(values - fitted))
        base_spread = max(residual_std * 0.7, float(np.median(values)) * 0.16, 25.0)

        points: list[ForecastPoint] = []
        for step in range(1, horizon + 1):
            trend_pred = max(0.0, slope * (n - 1 + step) + intercept)
            blended = 0.65 * ema + 0.35 * trend_pred
            projected = max(0.0, blended)
            horizon_spread = base_spread * (1.0 + 0.06 * step)
            points.append(
                ForecastPoint(
                    day=last_day + timedelta(days=step),
                    projected_spend=Decimal(f"{projected:.2f}"),
                    lower_bound=Decimal(f"{max(0.0, projected - horizon_spread):.2f}"),
                    upper_bound=Decimal(f"{projected + horizon_spread:.2f}"),
                )
            )
        return points
