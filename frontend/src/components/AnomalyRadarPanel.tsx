import { CheckCircle2, Eye, Radar, ShieldAlert, XCircle } from "lucide-react";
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
    <div
      className={`glass-panel ${alertsData.critical_count > 0 ? "glass-panel-glow-rose" : ""}`}
      style={{ padding: "22px 20px" }}
    >
      <div className="panel-header" style={{ marginBottom: 14 }}>
        <div>
          <div className="panel-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Radar size={17} style={{ color: "#f43f5e" }} />
            Anomaly Radar
            {alertsData.open_count > 0 && (
              <span className="severity-badge sev-critical mono">{alertsData.open_count} OPEN</span>
            )}
          </div>
          <div className="panel-subtitle">
            Streamed from decoupled outbox worker · ML + MAD + Velocity
          </div>
        </div>
        <div className="segmented">
          {["open", "acknowledged", "all"].map((st) => (
            <button
              key={st}
              type="button"
              className={statusFilter === st ? "active" : ""}
              onClick={() => onStatusFilterChange(st)}
            >
              {st.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {alertsData.items.length === 0 ? (
        <div
          style={{
            padding: "44px 18px",
            textAlign: "center",
            color: "#94a3b8",
            borderRadius: 16,
            border: "1px dashed rgba(148,163,184,0.16)",
            background: "rgba(9,13,24,0.45)",
          }}
        >
          <ShieldAlert size={28} style={{ color: "#10b981", marginBottom: 10 }} />
          <div style={{ fontWeight: 700, color: "#e2e8f0", marginBottom: 4 }}>
            All Signals Nominal
          </div>
          <div style={{ fontSize: "0.8rem" }}>
            No {statusFilter === "all" ? "" : `${statusFilter} `}anomalies right now. Use{" "}
            <strong style={{ color: "#fda4af" }}>Inject Anomaly Spike</strong> to watch the pipeline live.
          </div>
        </div>
      ) : (
        <div className="alert-list">
          {alertsData.items.map((alert) => {
            const triggered = alert.signals_json.filter((s) => s.triggered);
            return (
              <div key={alert.id} className={`alert-card sev-stripe-${alert.severity}`}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 10,
                    marginBottom: 6,
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                      <span className={`severity-badge sev-${alert.severity}`}>{alert.severity}</span>
                      <span className="mono" style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                        Score {Math.round(alert.anomaly_score)}/100
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "0.88rem",
                        fontWeight: 700,
                        color: "#f8fafc",
                        marginTop: 6,
                      }}
                    >
                      {alert.expense?.merchant || alert.title}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="mono" style={{ fontSize: "0.96rem", fontWeight: 700, color: "#fda4af" }}>
                      {formatCurrency(alert.actual_amount)}
                    </div>
                    {alert.expected_amount && (
                      <div className="mono" style={{ fontSize: "0.69rem", color: "#64748b" }}>
                        med {formatCurrency(alert.expected_amount)}
                      </div>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: "0.76rem",
                    color: "#94a3b8",
                    lineHeight: 1.45,
                    marginBottom: 9,
                  }}
                >
                  {alert.reason}
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>
                  {triggered.map((sig) => (
                    <span key={sig.detector} className="detector-chip triggered">
                      {formatDetectorLabel(sig.detector)} · {Math.round(sig.score)}
                    </span>
                  ))}
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingTop: 8,
                    borderTop: "1px solid rgba(148,163,184,0.08)",
                  }}
                >
                  <span className="mono" style={{ fontSize: "0.68rem", color: "#64748b" }}>
                    {formatTimestamp(alert.created_at)}
                  </span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => onInspect(alert)}
                    >
                      <Eye size={12} />
                      Forensics
                    </button>
                    {alert.status === "open" && (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          style={{ color: "#6ee7b7", borderColor: "rgba(16,185,129,0.28)" }}
                          onClick={() => void onTriage(alert, "acknowledged")}
                        >
                          <CheckCircle2 size={12} />
                          Ack
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          style={{ color: "#94a3b8" }}
                          onClick={() => void onTriage(alert, "dismissed")}
                        >
                          <XCircle size={12} />
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
