import { Check, X } from "lucide-react";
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
            <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
              <span className={`severity-badge sev-${alert.severity}`}>{alert.severity}</span>
              <span className="version-pill mono">Score {Math.round(alert.anomaly_score)}/100</span>
              <span className="detector-chip">{alert.status}</span>
            </div>
            <h2 className="panel-title">{alert.title}</h2>
            <p className="panel-subtitle">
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
          <div style={{ padding: 14, borderRadius: 12, background: "var(--accent-vermilion-soft)", border: "1px solid var(--accent-vermilion-border)" }}>
            <div style={{ fontSize: "0.71rem", fontWeight: 600, color: "var(--accent-vermilion)" }}>
              Observed Amount
            </div>
            <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--accent-vermilion)", marginTop: 4 }}>
              {formatCurrency(actual)}
            </div>
          </div>

          <div style={{ padding: 14, borderRadius: 12, background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "0.71rem", fontWeight: 600, color: "var(--text-secondary)" }}>
              Category Median
            </div>
            <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--text-primary)", marginTop: 4 }}>
              {expected ? formatCurrency(expected) : "Cold start"}
            </div>
          </div>

          <div style={{ padding: 14, borderRadius: 12, background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "0.71rem", fontWeight: 600, color: "var(--text-secondary)" }}>
              Multiple vs Median
            </div>
            <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--text-primary)", marginTop: 4 }}>
              {multiple ? `${multiple.toFixed(1)}x` : "N/A"}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: 10 }}>
            Detector Breakdown
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {alert.signals_json.map((sig) => (
              <div
                key={sig.detector}
                style={{
                  padding: 13,
                  borderRadius: 12,
                  background: sig.triggered ? "var(--accent-vermilion-soft)" : "var(--bg-subtle)",
                  border: sig.triggered
                    ? "1px solid var(--accent-vermilion-border)"
                    : "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: "0.84rem", color: "var(--text-primary)" }}>
                      {formatDetectorLabel(sig.detector)}
                    </span>
                    <span className={`detector-chip ${sig.triggered ? "triggered" : ""}`}>
                      {sig.triggered ? "Triggered" : "Normal"}
                    </span>
                  </div>
                  <span
                    className="mono"
                    style={{
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      color: sig.triggered ? "var(--accent-vermilion)" : "var(--text-secondary)",
                    }}
                  >
                    {sig.score.toFixed(1)} / 100
                  </span>
                </div>
                <div className="progress-track" style={{ marginBottom: 8 }}>
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, sig.score)}%`,
                      background: sig.triggered ? "var(--accent-vermilion)" : "var(--accent-pine)",
                    }}
                  />
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginBottom: 8 }}>
                  {sig.summary}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {Object.entries(sig.metrics).map(([k, v]) => (
                    <span key={k} className="detector-chip" style={{ fontSize: "0.67rem" }}>
                      {k}: {v === null ? "—" : String(v)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 14, borderTop: "1px solid var(--border-subtle)" }}>
          <span className="mono" style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
            Alert rev v{alert.version} · primary: {formatDetectorLabel(alert.primary_detector)}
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
              <Check size={14} />
              Acknowledge
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
