import { useState } from "react";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { useDialogA11y } from "../hooks/useDialogA11y";
import type { AnomalyAlert } from "../types";
import { formatCurrency, formatDetectorLabel, formatTimestamp } from "../utils/format";

interface AnomalyDetailModalProps {
  alert: AnomalyAlert | null;
  onClose: () => void;
  onTriage: (alert: AnomalyAlert, status: AnomalyAlert["status"]) => Promise<void>;
}

export function AnomalyDetailModal({ alert, onClose, onTriage }: AnomalyDetailModalProps) {
  const [showTechnical, setShowTechnical] = useState(false);
  const dialogRef = useDialogA11y<HTMLDivElement>(alert !== null, onClose);

  if (!alert) return null;

  const actual = Number(alert.actual_amount);
  const expected = alert.expected_amount ? Number(alert.expected_amount) : null;
  const multiple = expected && expected > 0 ? actual / expected : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="anomaly-detail-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14, marginBottom: 18 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
              <span className={`severity-badge sev-${alert.severity}`}>{alert.severity}</span>
              <span className="detector-chip">{formatDetectorLabel(alert.primary_detector)}</span>
              <span className="version-pill">{alert.status}</span>
            </div>
            <h2 className="panel-title" id="anomaly-detail-title">
              {alert.expense?.merchant || alert.title}
            </h2>
            <p className="panel-subtitle">
              {alert.category?.name} · {formatTimestamp(alert.expense?.occurred_at || alert.created_at)}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose} aria-label="Close alert details">
            <X size={15} aria-hidden="true" />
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
              This Charge
            </div>
            <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--accent-vermilion)", marginTop: 4 }}>
              {formatCurrency(actual)}
            </div>
          </div>

          <div style={{ padding: 14, borderRadius: 12, background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "0.71rem", fontWeight: 600, color: "var(--text-secondary)" }}>
              Typical Charge
            </div>
            <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--text-primary)", marginTop: 4 }}>
              {expected ? formatCurrency(expected) : "New category"}
            </div>
          </div>

          <div style={{ padding: 14, borderRadius: 12, background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: "0.71rem", fontWeight: 600, color: "var(--text-secondary)" }}>
              Compared to Usual
            </div>
            <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--text-primary)", marginTop: 4 }}>
              {multiple ? `${multiple.toFixed(1)}× higher` : "—"}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: 10 }}>
            Why this was flagged
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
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
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                  <span style={{ fontWeight: 700, fontSize: "0.84rem", color: "var(--text-primary)" }}>
                    {formatDetectorLabel(sig.detector)}
                  </span>
                  <span className={`severity-badge ${sig.triggered ? "sev-critical" : "sev-normal"}`}>
                    {sig.triggered ? "Flagged" : "Normal"}
                  </span>
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
                  {sig.summary}
                </div>
                {showTechnical && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--border-subtle)" }}>
                    <span className="detector-chip">model: {sig.detector}</span>
                    <span className="detector-chip">score: {sig.score.toFixed(1)}/100</span>
                    {Object.entries(sig.metrics).map(([k, v]) => (
                      <span key={k} className="detector-chip" style={{ fontSize: "0.67rem" }}>
                        {k}: {v === null ? "—" : String(v)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 14, borderTop: "1px solid var(--border-subtle)", flexWrap: "wrap", gap: 10 }}>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            style={{ color: "var(--text-secondary)" }}
            onClick={() => setShowTechnical((prev) => !prev)}
          >
            {showTechnical ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            {showTechnical ? "Hide technical details" : "Show technical details"}
          </button>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                await onTriage(alert, "dismissed");
                onClose();
              }}
            >
              Looks Fine (Dismiss)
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
