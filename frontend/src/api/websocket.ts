import type { LiveStreamMessage } from "../types";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline";

function resolveWsUrl(): string {
  const configured = import.meta.env.VITE_WS_URL;
  if (configured) {
    return configured;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/live`;
}

export class LiveStreamClient {
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private attempts = 0;
  private closedByUser = false;
  private lastPingAt = 0;
  private onMessage: (msg: LiveStreamMessage) => void;
  private onStatus: (state: ConnectionState, latencyMs?: number) => void;

  constructor(
    onMessage: (msg: LiveStreamMessage) => void,
    onStatus: (state: ConnectionState, latencyMs?: number) => void
  ) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
  }

  connect(): void {
    this.closedByUser = false;
    this.onStatus(this.attempts === 0 ? "connecting" : "reconnecting");
    const ws = new WebSocket(resolveWsUrl());
    this.socket = ws;

    ws.onopen = () => {
      this.attempts = 0;
      this.onStatus("live");
      this.startHeartbeat();
    };

    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as LiveStreamMessage;
        if (parsed.type === "system.pong" && this.lastPingAt > 0) {
          const latency = Math.max(1, Math.round(performance.now() - this.lastPingAt));
          this.onStatus("live", latency);
        }
        this.onMessage(parsed);
      } catch {
        return;
      }
    };

    ws.onclose = () => {
      this.stopHeartbeat();
      if (this.closedByUser) {
        this.onStatus("offline");
        return;
      }
      this.attempts += 1;
      this.onStatus("reconnecting");
      const delay = Math.min(8000, 600 * Math.pow(1.6, this.attempts));
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const sendPing = () => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        this.lastPingAt = performance.now();
        this.socket.send("ping");
      }
    };
    window.setTimeout(sendPing, 400);
    this.pingTimer = window.setInterval(sendPing, 15000);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
