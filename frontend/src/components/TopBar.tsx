import { Activity, Cpu, Plus, Zap } from "lucide-react";
import type { ConnectionState } from "../api/websocket";

interface TopBarProps {
  wsState: ConnectionState;
  wsLatencyMs: number | null;
  connectedClients: number;
  workerMode: string;
  simulatingSpike: boolean;
  onLogExpense: () => void;
  onSimulateSpike: () => void;
  onOpenLab: () => void;
}

export function TopBar({
  wsState,
  wsLatencyMs,
  simulatingSpike,
  onLogExpense,
  onSimulateSpike,
  onOpenLab,
}: TopBarProps) {
  const statusLabel =
    wsState === "live"
      ? `Live${wsLatencyMs ? ` · ${wsLatencyMs}ms` : ""}`
      : wsState === "reconnecting"
      ? "Reconnecting"
      : wsState === "connecting"
      ? "Connecting"
      : "Offline";

  return (
    <header className="topbar">
      <div className="brand-group">
        <div className="brand-mark">
          <Activity size={18} strokeWidth={2.2} />
        </div>
        <div className="brand-title">
          <h1>PulseLedger</h1>
          <button
            type="button"
            className="live-pill mono"
            onClick={onOpenLab}
            title="Inspect WebSocket stream and outbox pipeline"
          >
            <span className={`pulse-dot ${wsState}`} />
            <span>{statusLabel}</span>
          </button>
        </div>
      </div>

      <div className="topbar-controls">
        <button type="button" className="btn btn-ghost" onClick={onOpenLab}>
          <Cpu size={14} />
          System Lab
        </button>

        <button
          type="button"
          className="btn btn-spike"
          onClick={onSimulateSpike}
          disabled={simulatingSpike}
        >
          <Zap size={14} />
          {simulatingSpike ? "Submitting..." : "Simulate Spike"}
        </button>

        <button type="button" className="btn btn-primary" onClick={onLogExpense}>
          <Plus size={15} strokeWidth={2.4} />
          Log Expense
        </button>
      </div>
    </header>
  );
}
