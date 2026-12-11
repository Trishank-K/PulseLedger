import { CheckCircle2, ShieldAlert, X, XCircle } from "lucide-react";
import type { AnomalyAlert } from "../types";
import { formatCurrency, formatDetectorLabel, formatTimestamp } from "../utils/format";

interface AnomalyDetailModalProps {
  alert: AnomalyAlert | null;
  onClose: () => void;
  onTriage: (alert: AnomalyAlert, status: AnomalyAlert["status"]) => Promise<void>;
}

export function AnomalyDetailModal({ alert, onClose, onTriage }: AnomalyDetailModalProps) {
  if (!alert) return null;

  const actual = Number(alert.actual_amount);
  const expected = alert.expected_amount ? Number(alert.expected_amount) : null;
  const multiple = expected && expected > 0 ? actual / expected : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14, marginBottom: 18 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <span className={`severity-badge sev-${alert.severity}`}>
                <ShieldAlert size={11} />
                {alert.severity}
              </span>
              <span className="version-pill mono">Score {Math.round(alert.anomaly_score)}/100</span>
              <span className="detector-chip">{alert.status.toUpperCase()}</span>
            </div>
            <h2 style={{ fontSize: "1.25rem", fontWeight: 800, color: "#f8fafc" }}>{alert.title}</h2>
            <p style={{ fontSize: "0.8rem", color: "#94a3b8", marginTop: 4 }}>
              {alert.expense?.merchant} · {formatTimestamp(alert.expense?.occurred_at || alert.created_at)}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: 12,
            marginBottom: 18,
          }}
        >
          <div style={{ padding: 14, borderRadius: 14, background: "rgba(244,63,94,0.09)", border: "1px solid rgba(244,63,94,0.28)" }}>
            <div style={{ fontSize: "0.7rem", textTransform: "uppercase", color: "#fda4af", letterSpacing: "0.06em" }}>
              Observed Amount
            </div>
            <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700, color: "#fff1f2", marginTop: 4 }}>
              {formatCurrency(actual)}
            </div>
          </div>

          <div style={{ padding: 14, borderRadius: 14, background: "rgba(15,23,42,0.7)", border: "1px solid rgba(148,163,184,0.14)" }}>
            <div style={{ fontSize: "0.7rem", textTransform: "uppercase", color: "#94a3b8", letterSpacing: "0.06em" }}>
              Category Median
            </div>
            <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700, color: "#e2e8f0", marginTop: 4 }}>
              {expected ? formatCurrency(expected) : "Cold start"}
            </div>
          </div>

          <div style={{ padding: 14, borderRadius: 14, background: "rgba(15,23,42,0.7)", border: "1px solid rgba(148,163,184,0.14)" }}>
            <div style={{ fontSize: "0.7rem", textTransform: "uppercase", color: "#94a3b8", letterSpacing: "0.06em" }}>
              Deviation Multiple
            </div>
            <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700, color: "#67e8f9", marginTop: 4 }}>
              {multiple ? `${multiple.toFixed(1)}x` : "N/A"}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#94a3b8", marginBottom: 10 }}>
            Multi-Detector Signal Breakdown
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {alert.signals_json.map((sig) => (
              <div
                key={sig.detector}
                style={{
                  padding: 14,
                  borderRadius: 14,
                  background: sig.triggered ? "rgba(244,63,94,0.07)" : "rgba(15,23,42,0.62)",
                  border: sig.triggered
                    ? "1px solid rgba(244,63,94,0.34)"
                    : "1px solid rgba(148,163,184,0.12)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: "0.86rem", color: "#f8fafc" }}>
                      {formatDetectorLabel(sig.detector)}
                    </span>
                    <span className={`detector-chip ${sig.triggered ? "triggered" : ""}`}>
                      {sig.triggered ? "TRIGGERED" : "NOMINAL"}
                    </span>
                  </div>
                  <span className="mono" style={{ fontSize: "0.82rem", fontWeight: 700, color: sig.triggered ? "#fda4af" : "#94a3b8" }}>
                    {sig.score.toFixed(1)} / 100
                  </span>
                </div>
                <div className="progress-track" style={{ marginBottom: 8 }}>
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, sig.score)}%`,
                      background: sig.triggered
                        ? "linear-gradient(90deg, #f97316, #f43f5e)"
                        : "linear-gradient(90deg, #10b981, #22d3ee)",
                    }}
                  />
                </div>
                <div style={{ fontSize: "0.78rem", color: "#cbd5e1", marginBottom: 8 }}>
                  {sig.summary}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {Object.entries(sig.metrics).map(([k, v]) => (
                    <span key={k} className="detector-chip" style={{ fontSize: "0.66rem" }}>
                      {k}: {v === null ? "—" : String(v)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 14, borderTop: "1px solid rgba(148,163,184,0.12)" }}>
          <span className="mono" style={{ fontSize: "0.72rem", color: "#64748b" }}>
            Alert lock v{alert.version} · Primary: {formatDetectorLabel(alert.primary_detector)}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                await onTriage(alert, "dismissed");
                onClose();
              }}
            >
              <XCircle size={15} />
              Dismiss
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                await onTriage(alert, "acknowledged");
                onClose();
              }}
            >
              <CheckCircle2 size={15} />
              Acknowledge Alert
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
