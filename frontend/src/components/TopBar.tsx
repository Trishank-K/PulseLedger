import { Activity, Cpu, Plus, Radio, Zap } from "lucide-react";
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
  connectedClients,
  workerMode,
  simulatingSpike,
  onLogExpense,
  onSimulateSpike,
  onOpenLab,
}: TopBarProps) {
  const statusLabel =
    wsState === "live"
      ? `LIVE · WS${wsLatencyMs ? ` ${wsLatencyMs}ms` : ""}`
      : wsState === "reconnecting"
      ? "RECONNECTING"
      : wsState === "connecting"
      ? "CONNECTING"
      : "OFFLINE";

  return (
    <header className="glass-panel topbar">
      <div className="brand-group">
        <div className="brand-mark">
          <Activity size={21} strokeWidth={2.3} />
        </div>
        <div>
          <div className="brand-title">
            <h1>PulseLedger</h1>
            <span className="serif-display" style={{ fontStyle: "italic", color: "#67e8f9", fontSize: "1.05rem" }}>
              Observatory
            </span>
          </div>
          <div className="brand-subtitle">
            Real-Time Expense Telemetry & Decoupled ML Anomaly Engine
          </div>
        </div>
      </div>

      <div className="topbar-controls">
        <div className="live-pill mono">
          <span className={`pulse-dot ${wsState}`} />
          <span style={{ color: wsState === "live" ? "#6ee7b7" : "#fcd34d", fontWeight: 600 }}>
            {statusLabel}
          </span>
          <span style={{ opacity: 0.35 }}>|</span>
          <Radio size={12} style={{ color: "#22d3ee" }} />
          <span>{connectedClients} client{connectedClients === 1 ? "" : "s"}</span>
          <span style={{ opacity: 0.35 }}>|</span>
          <span>worker:{workerMode}</span>
        </div>

        <button type="button" className="btn btn-ghost" onClick={onOpenLab}>
          <Cpu size={15} style={{ color: "#22d3ee" }} />
          Concurrency & Outbox Lab
        </button>

        <button
          type="button"
          className="btn btn-spike"
          onClick={onSimulateSpike}
          disabled={simulatingSpike}
        >
          <Zap size={15} />
          {simulatingSpike ? "Dispatching..." : "Inject Anomaly Spike"}
        </button>

        <button type="button" className="btn btn-primary" onClick={onLogExpense}>
          <Plus size={16} strokeWidth={2.6} />
          Log Expense
        </button>
      </div>
    </header>
  );
}
