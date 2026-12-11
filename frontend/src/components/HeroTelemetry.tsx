import { AlertTriangle, ArrowDownRight, ArrowUpRight, ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import type { AnalyticsSummary } from "../types";
import { formatCurrency } from "../utils/format";

interface HeroTelemetryProps {
  summary: AnalyticsSummary | null;
  daysWindow: number;
}

function RiskGauge({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const radius = 34;
  const circumference = Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;
  const color =
    clamped >= 70 ? "#f43f5e" : clamped >= 45 ? "#f59e0b" : "#10b981";

  return (
    <svg width="92" height="54" viewBox="0 0 92 54">
      <path
        d="M 12 46 A 34 34 0 0 1 80 46"
        fill="none"
        stroke="rgba(148,163,184,0.16)"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 12 46 A 34 34 0 0 1 80 46"
        fill="none"
        stroke={color}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        style={{
          transition: "stroke-dashoffset 0.6s cubic-bezier(0.22, 1, 0.36, 1)",
          filter: `drop-shadow(0 0 8px ${color})`,
        }}
      />
      <text
        x="46"
        y="44"
        textAnchor="middle"
        fill="#f8fafc"
        fontSize="15"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        {Math.round(clamped)}
      </text>
    </svg>
  );
}

export function HeroTelemetry({ summary, daysWindow }: HeroTelemetryProps) {
  const totalSpend = summary ? Number(summary.total_spend_30d) : 0;
  const deltaPct = summary?.spend_delta_pct ?? 0;
  const burnRate = summary ? Number(summary.daily_burn_rate) : 0;
  const riskIndex = summary?.anomaly_risk_index ?? 0;
  const openAlerts = summary?.open_alerts ?? 0;
  const criticalAlerts = summary?.critical_alerts ?? 0;
  const budgetPct = summary?.budget_utilization_pct ?? 0;
  const budgetTotal = summary ? Number(summary.monthly_budget_total) : 0;
  const projected7d = summary ? Number(summary.projected_7d_spend) : 0;

  return (
    <section className="hero-bento">
      <div className="glass-panel kpi-card kpi-card-featured">
        <div className="kpi-label">
          <span>Observed Spend ({daysWindow}D)</span>
          <span className={`delta-badge mono ${deltaPct > 0 ? "delta-up" : "delta-down"}`}>
            {deltaPct > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
            {deltaPct > 0 ? "+" : ""}
            {deltaPct.toFixed(1)}%
          </span>
        </div>
        <div className="kpi-figure-lg mono">{formatCurrency(totalSpend)}</div>
        <div className="kpi-meta">
          <span>
            Burn rate <strong className="mono" style={{ color: "#e2e8f0" }}>{formatCurrency(burnRate)}/day</strong>
          </span>
          <span className="mono">{summary?.total_expenses_30d ?? 0} txns</span>
        </div>
      </div>

      <div
        className={`glass-panel kpi-card ${
          criticalAlerts > 0 ? "glass-panel-glow-rose" : ""
        }`}
      >
        <div className="kpi-label">
          <span>Anomaly Risk Index</span>
          {openAlerts > 0 ? (
            <AlertTriangle size={15} style={{ color: "#f43f5e" }} />
          ) : (
            <ShieldCheck size={15} style={{ color: "#10b981" }} />
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div className="kpi-figure-md mono" style={{ color: openAlerts > 0 ? "#fda4af" : "#6ee7b7" }}>
              {openAlerts} Open
            </div>
            <div style={{ fontSize: "0.76rem", color: "#94a3b8", marginTop: 4 }}>
              {criticalAlerts} critical severity
            </div>
          </div>
          <RiskGauge score={riskIndex} />
        </div>
        <div className="kpi-meta">
          <span>4 active detectors</span>
          <span className="mono" style={{ color: summary?.telemetry.model_ready ? "#6ee7b7" : "#fcd34d" }}>
            {summary?.telemetry.model_ready ? "ML Active" : "Warming"}
          </span>
        </div>
      </div>

      <div className="glass-panel kpi-card">
        <div className="kpi-label">
          <span>Monthly Budget Runway</span>
          <span className="mono" style={{ color: budgetPct >= 90 ? "#fda4af" : "#67e8f9" }}>
            {budgetPct.toFixed(1)}%
          </span>
        </div>
        <div className="kpi-figure-md mono">{formatCurrency(budgetTotal, true)}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${Math.min(100, budgetPct)}%`,
                background:
                  budgetPct >= 100
                    ? "linear-gradient(90deg, #f43f5e, #fb7185)"
                    : budgetPct >= 80
                    ? "linear-gradient(90deg, #f59e0b, #fbbf24)"
                    : "linear-gradient(90deg, #10b981, #22d3ee)",
              }}
            />
          </div>
          <div className="kpi-meta">
            <span>Combined category ceilings</span>
            <span className="mono">{summary?.telemetry.outbox.processed ?? 0} events</span>
          </div>
        </div>
      </div>

      <div className="glass-panel kpi-card">
        <div className="kpi-label">
          <span>7-Day Spend Forecast</span>
          <Sparkles size={15} style={{ color: "#a78bfa" }} />
        </div>
        <div className="kpi-figure-md mono" style={{ color: "#ddd6fe" }}>
          {formatCurrency(projected7d)}
        </div>
        <div className="kpi-meta">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <TrendingUp size={13} style={{ color: "#a78bfa" }} />
            EMA + Weighted Trend
          </span>
          <span className="mono" style={{ color: "#a78bfa" }}>
            {formatCurrency(projected7d / 7)}/d
          </span>
        </div>
      </div>
    </section>
  );
}
