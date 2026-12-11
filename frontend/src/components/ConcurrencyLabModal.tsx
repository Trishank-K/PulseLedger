import { useEffect, useState } from "react";
import { GitCompareArrows, Play, RefreshCw, X } from "lucide-react";
import { api, ApiConflictError } from "../api/client";
import { useDialogA11y } from "../hooks/useDialogA11y";
import type { Expense, LiveStreamMessage, OutboxEventRecord } from "../types";
import { formatCurrency, formatTimestamp } from "../utils/format";

interface ConcurrencyLabModalProps {
  open: boolean;
  expenses: Expense[];
  recentEvents: LiveStreamMessage[];
  onClose: () => void;
  onRefresh: () => void;
}

interface RaceResult {
  writer: string;
  status: number;
  summary: string;
}

export function ConcurrencyLabModal({
  open,
  expenses,
  recentEvents,
  onClose,
  onRefresh,
}: ConcurrencyLabModalProps) {
  const [tab, setTab] = useState<"race" | "outbox">("race");
  const [targetId, setTargetId] = useState<string>("");
  const [runningRace, setRunningRace] = useState<boolean>(false);
  const [raceResults, setRaceResults] = useState<RaceResult[]>([]);
  const [outboxRows, setOutboxRows] = useState<OutboxEventRecord[]>([]);
  const [loadingOutbox, setLoadingOutbox] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    if (!targetId && expenses.length > 0) {
      setTargetId(expenses[0].id);
    }
  }, [open, expenses, targetId]);

  const loadOutbox = async () => {
    setLoadingOutbox(true);
    try {
      const rows = await api.getOutbox(16);
      setOutboxRows(rows);
    } finally {
      setLoadingOutbox(false);
    }
  };

  useEffect(() => {
    if (open && tab === "outbox") {
      void loadOutbox();
    }
  }, [open, tab]);

  const dialogRef = useDialogA11y<HTMLDivElement>(open, onClose);

  if (!open) return null;

  const selectedExpense = expenses.find((e) => e.id === targetId) || expenses[0];

  const runConcurrentRace = async () => {
    if (!selectedExpense) return;
    setRunningRace(true);
    setRaceResults([]);
    const baseAmount = Number(selectedExpense.amount);
    const sharedVersion = selectedExpense.version;

    const fireWriter = (label: string, delta: number) =>
      api
        .updateExpense(selectedExpense.id, {
          version: sharedVersion,
          amount: (baseAmount + delta).toFixed(2),
          description: `${label} concurrent edit at v${sharedVersion}`,
        })
        .then((res): RaceResult => ({
          writer: label,
          status: 200,
          summary: `Committed ${formatCurrency(res.amount)} · bumped lock v${sharedVersion} → v${res.version}`,
        }))
        .catch((err): RaceResult => {
          if (err instanceof ApiConflictError) {
            return {
              writer: label,
              status: 409,
              summary: `Blocked stale write (expected v${err.detail.expected_version}, server already v${err.detail.current_version})`,
            };
          }
          return {
            writer: label,
            status: 500,
            summary: err instanceof Error ? err.message : "Unexpected error",
          };
        });

    const outcomes = await Promise.all([
      fireWriter("Writer A", 11.25),
      fireWriter("Writer B", 27.5),
    ]);
    setRaceResults(outcomes);
    setRunningRace(false);
    onRefresh();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="system-lab-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
          <div>
            <h2 className="panel-title" id="system-lab-title">System Lab</h2>
            <p className="panel-subtitle">
              Test optimistic locking (HTTP 409) and inspect the decoupled outbox & WebSocket stream
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose} aria-label="Close System Lab">
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="segmented" style={{ marginBottom: 18 }}>
          <button
            type="button"
            className={tab === "race" ? "active" : ""}
            aria-pressed={tab === "race"}
            onClick={() => setTab("race")}
          >
            Concurrency Test
          </button>
          <button
            type="button"
            className={tab === "outbox" ? "active" : ""}
            aria-pressed={tab === "outbox"}
            onClick={() => setTab("outbox")}
          >
            Outbox & WebSocket
          </button>
        </div>

        {tab === "race" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ padding: 15, borderRadius: 12, background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
              <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5, marginBottom: 12 }}>
                Dispatch two parallel <code className="mono">PATCH</code> updates against the same record using the same{" "}
                <code className="mono">version</code> and <code className="mono">If-Match</code> header. Exactly one succeeds while the stale writer is rejected with{" "}
                <strong style={{ color: "var(--accent-vermilion)" }}>HTTP 409 Conflict</strong>.
              </p>

              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <select
                  className="select-field"
                  style={{ flex: 1, minWidth: 220 }}
                  value={selectedExpense?.id || ""}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  {expenses.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.merchant} · {formatCurrency(e.amount)} (v{e.version})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!selectedExpense || runningRace}
                  onClick={() => void runConcurrentRace()}
                >
                  <Play size={13} />
                  {runningRace ? "Running..." : "Fire Concurrent Writes"}
                </button>
              </div>
            </div>

            {raceResults.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                {raceResults.map((res) => (
                  <div
                    key={res.writer}
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      background: res.status === 200 ? "var(--accent-pine-soft)" : "var(--accent-vermilion-soft)",
                      border:
                        res.status === 200
                          ? "1px solid var(--accent-pine-border)"
                          : "1px solid var(--accent-vermilion-border)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: "0.83rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <GitCompareArrows size={14} />
                        {res.writer}
                      </span>
                      <span className={`severity-badge mono ${res.status === 200 ? "sev-normal" : "sev-critical"}`}>
                        HTTP {res.status}
                      </span>
                    </div>
                    <p style={{ fontSize: "0.78rem", color: "var(--text-primary)", lineHeight: 1.45 }}>{res.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>
                Transactional Outbox Queue
              </span>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => void loadOutbox()}>
                <RefreshCw size={12} />
                {loadingOutbox ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--border-subtle)", borderRadius: 10 }}>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Created</th>
                    <th>Processed</th>
                  </tr>
                </thead>
                <tbody>
                  {outboxRows.map((ev) => (
                    <tr key={ev.id}>
                      <td className="mono" style={{ fontSize: "0.74rem", fontWeight: 600 }}>
                        {ev.event_type}
                      </td>
                      <td>
                        <span className={`severity-badge ${ev.status === "processed" ? "sev-normal" : "sev-medium"}`}>
                          {ev.status}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: "0.74rem" }}>{ev.attempts}</td>
                      <td className="mono" style={{ fontSize: "0.72rem", color: "var(--text-secondary)" }}>
                        {formatTimestamp(ev.created_at)}
                      </td>
                      <td className="mono" style={{ fontSize: "0.72rem", color: "var(--text-secondary)" }}>
                        {ev.processed_at ? formatTimestamp(ev.processed_at) : "pending"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>
                Recent WebSocket Frames ({recentEvents.length})
              </div>
              <div
                style={{
                  maxHeight: 140,
                  overflowY: "auto",
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                {recentEvents.length === 0 ? (
                  <span className="mono" style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                    Connected to /ws/live — log an expense or click Simulate Spike to watch frames arrive.
                  </span>
                ) : (
                  recentEvents.map((ev, idx) => (
                    <div key={`${ev.emitted_at}-${idx}`} className="mono" style={{ fontSize: "0.73rem", color: "var(--text-secondary)" }}>
                      <span>[{formatTimestamp(ev.emitted_at)}]</span>{" "}
                      <span
                        style={{
                          color: ev.type.startsWith("alert") ? "var(--accent-vermilion)" : "var(--accent-pine)",
                          fontWeight: 700,
                        }}
                      >
                        {ev.type}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
