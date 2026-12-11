from datetime import date, datetime
from decimal import Decimal
from pydantic import BaseModel


class DailySpendPoint(BaseModel):
    day: date
    total_spend: Decimal
    expense_count: int
    rolling_avg: Decimal
    anomaly_count: int
    max_anomaly_score: float


class ForecastPoint(BaseModel):
    day: date
    projected_spend: Decimal
    lower_bound: Decimal
    upper_bound: Decimal


class OutboxStatsRead(BaseModel):
    pending: int
    processing: int
    processed: int
    failed: int
    last_processed_at: datetime | None


class PipelineTelemetryRead(BaseModel):
    worker_mode: str
    outbox: OutboxStatsRead
    detectors_active: list[str]
    ws_connected_clients: int
    model_ready: bool
    total_samples_analyzed: int


class AnalyticsSummaryRead(BaseModel):
    total_spend_30d: Decimal
    total_spend_prev_30d: Decimal
    spend_delta_pct: float
    daily_burn_rate: Decimal
    monthly_budget_total: Decimal
    budget_utilization_pct: float
    anomaly_risk_index: float
    open_alerts: int
    critical_alerts: int
    total_expenses_30d: int
    projected_7d_spend: Decimal
    daily_series: list[DailySpendPoint]
    forecast_series: list[ForecastPoint]
    telemetry: PipelineTelemetryRead
