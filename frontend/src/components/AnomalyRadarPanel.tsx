import { Check, Eye, ShieldCheck, X } from "lucide-react";
import type { AlertListResponse, AnomalyAlert } from "../types";
import { formatCurrency, formatDetectorLabel, formatTimestamp } from "../utils/format";

interface AnomalyRadarPanelProps {
  alertsData: AlertListResponse;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  onInspect: (alert: AnomalyAlert) => void;
  onTriage: (alert: AnomalyAlert, status: AnomalyAlert["status"]) => Promise<void>;
}

export function AnomalyRadarPanel({
  alertsData,
  statusFilter,
  onStatusFilterChange,
  onInspect,
  onTriage,
}: AnomalyRadarPanelProps) {
  return (
    <aside className="card anomaly-panel">
      <div className="panel-header">
        <div>
          <div className="panel-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            Unusual Spending
            {alertsData.open_count > 0 && (
              <span className="severity-badge sev-critical mono">{alertsData.open_count}</span>
            )}
          </div>
          <div className="panel-subtitle">
            Charges that stand out from your normal spending habits
          </div>
        </div>
        <div className="segmented">
          {["open", "acknowledged", "all"].map((st) => (
            <button
              key={st}
              type="button"
              className={statusFilter === st ? "active" : ""}
              aria-pressed={statusFilter === st}
              onClick={() => onStatusFilterChange(st)}
            >
              {st === "acknowledged" ? "Ack" : st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {alertsData.items.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            padding: 24,
            color: "var(--text-secondary)",
            background: "var(--bg-subtle)",
            borderRadius: 12,
            border: "1px dashed var(--border-strong)",
          }}
        >
          <ShieldCheck size={24} style={{ color: "var(--accent-pine)", marginBottom: 8 }} />
          <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: "0.88rem" }}>
            No {statusFilter === "all" ? "" : `${statusFilter} `}anomalies
          </div>
          <div style={{ fontSize: "0.78rem", marginTop: 4, maxWidth: 240 }}>
            All monitored transactions fall inside expected category behavior.
          </div>
        </div>
      ) : (
        <div className="alert-list">
          {alertsData.items.map((alert) => (
            <article key={alert.id} className={`alert-card sev-stripe-${alert.severity}`}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: "0.86rem",
                      fontWeight: 700,
                      color: "var(--text-primary)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {alert.expense?.merchant || alert.title}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>
                    {alert.category?.name} · {formatTimestamp(alert.expense?.occurred_at || alert.created_at)}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div className="mono" style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--accent-vermilion)" }}>
                    {formatCurrency(alert.actual_amount)}
                  </div>
                  {alert.expected_amount && (
                    <div className="mono" style={{ fontSize: "0.69rem", color: "var(--text-muted)" }}>
                      med {formatCurrency(alert.expected_amount)}
                    </div>
                  )}
                </div>
              </div>

              <p className="alert-reason">{alert.reason}</p>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingTop: 6,
                  borderTop: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span className={`severity-badge sev-${alert.severity}`}>{alert.severity}</span>
                  <span className="detector-chip">{formatDetectorLabel(alert.primary_detector)}</span>
                </div>

                <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => onInspect(alert)}
                    title="Inspect all detector signals"
                  >
                    <Eye size={12} />
                    Inspect
                  </button>
                  {alert.status === "open" && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        style={{ color: "var(--accent-pine)" }}
                        onClick={() => void onTriage(alert, "acknowledged")}
                        title="Acknowledge alert"
                        aria-label={`Acknowledge alert for ${alert.expense?.merchant || alert.title}`}
                      >
                        <Check size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        style={{ color: "var(--text-muted)" }}
                        onClick={() => void onTriage(alert, "dismissed")}
                        title="Dismiss alert"
                        aria-label={`Dismiss alert for ${alert.expense?.merchant || alert.title}`}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </aside>
  );
}
