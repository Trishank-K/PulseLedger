export interface CategoryBaseline {
  sample_count: number;
  mean_amount: string;
  median_amount: string;
  mad_amount: string;
  std_amount: string;
  p95_amount: string;
  monthly_spend: string;
  updated_at: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  color: string;
  icon: string;
  monthly_budget: string;
  alert_sensitivity: number;
  created_at: string;
  current_month_spend?: string;
  utilization_pct?: number;
  open_alert_count?: number;
  expense_count?: number;
  baseline?: CategoryBaseline | null;
}

export interface Expense {
  id: string;
  category_id: string;
  merchant: string;
  description: string;
  amount: string;
  currency: string;
  payment_method: string;
  occurred_at: string;
  utc_offset_minutes: number;
  is_recurring: boolean;
  idempotency_key: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  category?: Category | null;
  has_anomaly: boolean;
  max_anomaly_score: number | null;
  max_severity: "low" | "medium" | "high" | "critical" | null;
}

export interface ExpenseListResponse {
  items: Expense[];
  total: number;
  limit: number;
  offset: number;
}

export interface ExpenseCreatePayload {
  category_id: string;
  merchant: string;
  description: string;
  amount: string;
  currency?: string;
  payment_method: string;
  occurred_at?: string;
  utc_offset_minutes?: number;
  is_recurring: boolean;
  idempotency_key?: string;
}

export interface ExpenseUpdatePayload {
  version: number;
  category_id?: string;
  merchant?: string;
  description?: string;
  amount?: string;
  payment_method?: string;
  occurred_at?: string;
  utc_offset_minutes?: number;
  is_recurring?: boolean;
}

export interface VersionConflictErrorData {
  error: "version_conflict";
  message: string;
  expected_version: number;
  current_version: number;
  current_record: Expense;
}

export interface DetectorSignal {
  detector: string;
  triggered: boolean;
  score: number;
  weight: number;
  summary: string;
  metrics: Record<string, number | string | boolean | null>;
}

export interface AlertExpenseSummary {
  id: string;
  merchant: string;
  description: string;
  amount: string;
  currency: string;
  payment_method: string;
  occurred_at: string;
  version: number;
}

export interface AnomalyAlert {
  id: string;
  expense_id: string;
  category_id: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "acknowledged" | "dismissed" | "resolved";
  anomaly_score: number;
  primary_detector: string;
  title: string;
  reason: string;
  signals_json: DetectorSignal[];
  expected_amount: string | null;
  actual_amount: string;
  version: number;
  created_at: string;
  resolved_at: string | null;
  expense?: AlertExpenseSummary | null;
  category?: Category | null;
}

export interface AlertListResponse {
  items: AnomalyAlert[];
  total: number;
  open_count: number;
  critical_count: number;
  high_count: number;
}

export interface DailySpendPoint {
  day: string;
  total_spend: string;
  expense_count: number;
  rolling_avg: string;
  anomaly_count: number;
  max_anomaly_score: number;
}

export interface ForecastPoint {
  day: string;
  projected_spend: string;
  lower_bound: string;
  upper_bound: string;
}

export interface OutboxStats {
  pending: number;
  processing: number;
  processed: number;
  failed: number;
  last_processed_at: string | null;
}

export interface PipelineTelemetry {
  worker_mode: string;
  outbox: OutboxStats;
  detectors_active: string[];
  ws_connected_clients: number;
  model_ready: boolean;
  total_samples_analyzed: number;
}

export interface AnalyticsSummary {
  total_spend_30d: string;
  total_spend_prev_30d: string;
  spend_delta_pct: number;
  daily_burn_rate: string;
  monthly_budget_total: string;
  budget_utilization_pct: number;
  anomaly_risk_index: number;
  open_alerts: number;
  critical_alerts: number;
  total_expenses_30d: number;
  projected_7d_spend: string;
  daily_series: DailySpendPoint[];
  forecast_series: ForecastPoint[];
  telemetry: PipelineTelemetry;
}

export interface RiskPreviewResult {
  will_trigger_alert: boolean;
  anomaly_score: number;
  severity: string;
  primary_detector: string | null;
  signals: DetectorSignal[];
}

export interface OutboxEventRecord {
  id: string;
  event_type: string;
  aggregate_id: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  processed_at: string | null;
  payload: Record<string, unknown>;
}

export interface LiveStreamMessage {
  type: string;
  payload: Record<string, unknown>;
  emitted_at: string;
}
