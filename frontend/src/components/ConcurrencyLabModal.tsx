import { useEffect, useState } from "react";
import { Cpu, GitCompareArrows, Play, Radio, RefreshCw, X } from "lucide-react";
import { api, ApiConflictError } from "../api/client";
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
  version: number | null;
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

  if (!open) return null;

  const selectedExpense = expenses.find((e) => e.id === targetId) || expenses[0];

  const runConcurrentRace = async () => {
    if (!selectedExpense) return;
    setRunningRace(true);
    setRaceResults([]);
    const baseAmount = Number(selectedExpense.amount);
    const sharedVersion = selectedExpense.version;

    const writerA = api
      .updateExpense(selectedExpense.id, {
        version: sharedVersion,
        amount: (baseAmount + 11.25).toFixed(2),
        description: `Writer A concurrent edit at v${sharedVersion}`,
      })
      .then((res): RaceResult => ({
        writer: "Writer A (PATCH)",
        status: 200,
        summary: `Committed ${formatCurrency(res.amount)} · bumped lock v${sharedVersion} → v${res.version}`,
        version: res.version,
      }))
      .catch((err): RaceResult => {
        if (err instanceof ApiConflictError) {
          return {
            writer: "Writer A (PATCH)",
            status: 409,
            summary: `Rejected stale write (expected v${err.detail.expected_version}, server already v${err.detail.current_version})`,
            version: err.detail.current_version,
          };
        }
        return {
          writer: "Writer A (PATCH)",
          status: 500,
          summary: err instanceof Error ? err.message : "Error",
          version: null,
        };
      });

    const writerB = api
      .updateExpense(selectedExpense.id, {
        version: sharedVersion,
        amount: (baseAmount + 27.5).toFixed(2),
        description: `Writer B concurrent edit at v${sharedVersion}`,
      })
      .then((res): RaceResult => ({
        writer: "Writer B (PATCH)",
        status: 200,
        summary: `Committed ${formatCurrency(res.amount)} · bumped lock v${sharedVersion} → v${res.version}`,
        version: res.version,
      }))
      .catch((err): RaceResult => {
        if (err instanceof ApiConflictError) {
          return {
            writer: "Writer B (PATCH)",
            status: 409,
            summary: `Rejected stale write (expected v${err.detail.expected_version}, server already v${err.detail.current_version})`,
            version: err.detail.current_version,
          };
        }
        return {
          writer: "Writer B (PATCH)",
          status: 500,
          summary: err instanceof Error ? err.message : "Error",
          version: null,
        };
      });

    const outcomes = await Promise.all([writerA, writerB]);
    setRaceResults(outcomes);
    setRunningRace(false);
    onRefresh();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: "1.2rem", fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
              <Cpu size={18} style={{ color: "#22d3ee" }} />
              Concurrency & Event Pipeline Lab
            </h2>
            <p style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: 3 }}>
              Inspect optimistic locking (409 Conflict) and the transactional outbox decoupling CRUD from ML detection
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="segmented" style={{ marginBottom: 18 }}>
          <button type="button" className={tab === "race" ? "active" : ""} onClick={() => setTab("race")}>
            OPTIMISTIC LOCKING LAB
          </button>
          <button type="button" className={tab === "outbox" ? "active" : ""} onClick={() => setTab("outbox")}>
            OUTBOX & WS STREAM
          </button>
        </div>

        {tab === "race" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ padding: 15, borderRadius: 14, background: "rgba(15,23,42,0.7)", border: "1px solid rgba(148,163,184,0.14)" }}>
              <div style={{ fontSize: "0.78rem", color: "#cbd5e1", lineHeight: 1.5, marginBottom: 12 }}>
                Select any expense below and dispatch two parallel <code className="mono">PATCH</code> requests carrying the exact same{" "}
                <code className="mono">version</code> and <code className="mono">If-Match</code> header. PostgreSQL atomically commits one writer and blocks the lost update with HTTP <strong style={{ color: "#fda4af" }}>409 Conflict</strong>.
              </div>

              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <select
                  className="select-field"
                  style={{ flex: 1, minWidth: 220 }}
                  value={selectedExpense?.id || ""}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  {expenses.slice(0, 20).map((e) => (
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
                  <Play size={14} />
                  {runningRace ? "Racing..." : "Fire Concurrent Writes"}
                </button>
              </div>
            </div>

            {raceResults.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                {raceResults.map((res) => (
                  <div
                    key={res.writer}
                    style={{
                      padding: 15,
                      borderRadius: 14,
                      background: res.status === 200 ? "rgba(16,185,129,0.1)" : "rgba(244,63,94,0.1)",
                      border:
                        res.status === 200
                          ? "1px solid rgba(16,185,129,0.4)"
                          : "1px solid rgba(244,63,94,0.42)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                      <span style={{ fontWeight: 700, fontSize: "0.84rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <GitCompareArrows size={14} />
                        {res.writer}
                      </span>
                      <span className={`severity-badge mono ${res.status === 200 ? "sev-normal" : "sev-critical"}`}>
                        HTTP {res.status}
                      </span>
                    </div>
                    <p style={{ fontSize: "0.78rem", color: "#e2e8f0", lineHeight: 1.45 }}>{res.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "#cbd5e1" }}>
                Transactional Outbox Queue (Latest 16)
              </span>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => void loadOutbox()}>
                <RefreshCw size={12} />
                {loadingOutbox ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            <div style={{ maxHeight: 230, overflowY: "auto", border: "1px solid rgba(148,163,184,0.12)", borderRadius: 12 }}>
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
                      <td className="mono" style={{ fontSize: "0.75rem", color: "#67e8f9" }}>
                        {ev.event_type}
                      </td>
                      <td>
                        <span className={`severity-badge ${ev.status === "processed" ? "sev-normal" : "sev-medium"}`}>
                          {ev.status}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: "0.75rem" }}>{ev.attempts}</td>
                      <td className="mono" style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                        {formatTimestamp(ev.created_at)}
                      </td>
                      <td className="mono" style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                        {ev.processed_at ? formatTimestamp(ev.processed_at) : "pending"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#cbd5e1", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                <Radio size={14} style={{ color: "#10b981" }} />
                Recent WebSocket Broadcast Frames ({recentEvents.length})
              </div>
              <div
                style={{
                  maxHeight: 150,
                  overflowY: "auto",
                  padding: 12,
                  borderRadius: 12,
                  background: "rgba(6,8,15,0.85)",
                  border: "1px solid rgba(148,163,184,0.12)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                {recentEvents.length === 0 ? (
                  <span className="mono" style={{ fontSize: "0.74rem", color: "#64748b" }}>
                    Listening for live frames on /ws/live — log an expense or inject a spike to watch events arrive.
                  </span>
                ) : (
                  recentEvents.map((ev, idx) => (
                    <div key={`${ev.emitted_at}-${idx}`} className="mono" style={{ fontSize: "0.72rem", color: "#cbd5e1" }}>
                      <span style={{ color: "#64748b" }}>[{formatTimestamp(ev.emitted_at)}]</span>{" "}
                      <span style={{ color: ev.type.startsWith("alert") ? "#fda4af" : "#67e8f9", fontWeight: 700 }}>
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
