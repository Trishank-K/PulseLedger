import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { AnalyticsSummary } from "../types";
import { formatCurrency } from "../utils/format";

interface HeroTelemetryProps {
  summary: AnalyticsSummary | null;
  daysWindow: number;
}

export function HeroTelemetry({ summary, daysWindow }: HeroTelemetryProps) {
  const totalSpend = summary ? Number(summary.total_spend_30d) : 0;
  const deltaPct = summary?.spend_delta_pct ?? 0;
  const burnRate = summary ? Number(summary.daily_burn_rate) : 0;
  const openAlerts = summary?.open_alerts ?? 0;
  const criticalAlerts = summary?.critical_alerts ?? 0;
  const budgetPct = summary?.budget_utilization_pct ?? 0;
  const budgetTotal = summary ? Number(summary.monthly_budget_total) : 0;
  const projected7d = summary ? Number(summary.projected_7d_spend) : 0;

  return (
    <section className="card kpi-strip">
      <div className="kpi-cell">
        <div className="kpi-label">
          <span>Spend ({daysWindow} days)</span>
          <span className={`delta-badge mono ${deltaPct > 0 ? "delta-up" : "delta-down"}`}>
            {deltaPct > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {deltaPct > 0 ? "+" : ""}
            {deltaPct.toFixed(1)}%
          </span>
        </div>
        <div className="kpi-value mono">{formatCurrency(totalSpend)}</div>
        <div className="kpi-foot">
          <span>Avg {formatCurrency(burnRate)}/day</span>
          <span className="mono">{summary?.total_expenses_30d ?? 0} entries</span>
        </div>
      </div>

      <div className="kpi-cell">
        <div className="kpi-label">
          <span>Open Anomalies</span>
          <span
            className={`severity-badge ${openAlerts > 0 ? "sev-critical" : "sev-normal"}`}
          >
            {openAlerts > 0 ? `${criticalAlerts} critical` : "Clear"}
          </span>
        </div>
        <div
          className="kpi-value mono"
          style={{ color: openAlerts > 0 ? "var(--accent-vermilion)" : "var(--accent-pine)" }}
        >
          {openAlerts}
        </div>
        <div className="kpi-foot">
          <span>Risk index {Math.round(summary?.anomaly_risk_index ?? 0)}/100</span>
          <span>{summary?.telemetry.model_ready ? "ML active" : "Warming up"}</span>
        </div>
      </div>

      <div className="kpi-cell">
        <div className="kpi-label">
          <span>Monthly Budget</span>
          <span
            className="mono"
            style={{
              fontWeight: 700,
              color: budgetPct >= 95 ? "var(--accent-vermilion)" : "var(--text-primary)",
            }}
          >
            {budgetPct.toFixed(1)}%
          </span>
        </div>
        <div className="kpi-value mono">{formatCurrency(budgetTotal, true)}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${Math.min(100, budgetPct)}%`,
                background:
                  budgetPct >= 100
                    ? "var(--accent-vermilion)"
                    : budgetPct >= 80
                    ? "#d97706"
                    : "var(--accent-pine)",
              }}
            />
          </div>
          <div className="kpi-foot">
            <span>Across all categories</span>
            <span>{summary?.telemetry.outbox.processed ?? 0} analyzed</span>
          </div>
        </div>
      </div>

      <div className="kpi-cell">
        <div className="kpi-label">
          <span>7-Day Projection</span>
          <span style={{ fontSize: "0.71rem", color: "var(--accent-indigo)", fontWeight: 600 }}>
            Baseline trend
          </span>
        </div>
        <div className="kpi-value mono">{formatCurrency(projected7d)}</div>
        <div className="kpi-foot">
          <span>Est. {formatCurrency(projected7d / 7)}/day</span>
          <span>Outlier-adjusted</span>
        </div>
      </div>
    </section>
  );
}
