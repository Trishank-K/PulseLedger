import type { LiveStreamMessage } from "../types";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline";

const HEARTBEAT_INTERVAL_MS = 15000;
const FIRST_PING_DELAY_MS = 400;
const PONG_TIMEOUT_MS = 10000;
const MAX_BACKOFF_MS = 8000;

function resolveWsUrl(): string {
  const configured = import.meta.env.VITE_WS_URL;
  if (configured) {
    return configured;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/live`;
}

export interface LiveStreamHandlers {
  onMessage: (msg: LiveStreamMessage) => void;
  onStatus: (state: ConnectionState, latencyMs?: number) => void;
  onResync?: () => void;
}

export class LiveStreamClient {
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private firstPingTimer: number | null = null;
  private pongDeadline: number | null = null;
  private attempts = 0;
  private hasConnectedBefore = false;
  private closedByUser = false;
  private lastPingAt = 0;
  private handlers: LiveStreamHandlers;

  constructor(handlers: LiveStreamHandlers) {
    this.handlers = handlers;
  }

  connect(): void {
    this.closedByUser = false;
    this.clearReconnectTimer();
    this.handlers.onStatus(this.attempts === 0 && !this.hasConnectedBefore ? "connecting" : "reconnecting");
    const ws = new WebSocket(resolveWsUrl());
    this.socket = ws;

    ws.onopen = () => {
      if (this.socket !== ws) return;
      const isReconnect = this.hasConnectedBefore;
      this.hasConnectedBefore = true;
      this.attempts = 0;
      this.handlers.onStatus("live");
      this.startHeartbeat(ws);
      if (isReconnect) {
        this.handlers.onResync?.();
      }
    };

    ws.onmessage = (event) => {
      if (this.socket !== ws) return;
      let parsed: LiveStreamMessage;
      try {
        parsed = JSON.parse(event.data) as LiveStreamMessage;
      } catch {
        return;
      }
      if (parsed.type === "system.pong") {
        this.clearPongDeadline();
        if (this.lastPingAt > 0) {
          const latency = Math.max(1, Math.round(performance.now() - this.lastPingAt));
          this.handlers.onStatus("live", latency);
        }
      }
      if (parsed.type === "system.resync") {
        this.handlers.onResync?.();
      }
      this.handlers.onMessage(parsed);
    };

    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.stopHeartbeat();
      if (this.closedByUser) {
        this.handlers.onStatus("offline");
        return;
      }
      this.attempts += 1;
      this.handlers.onStatus("reconnecting");
      const delay = Math.min(MAX_BACKOFF_MS, 600 * Math.pow(1.6, this.attempts));
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
    };

    ws.onerror = () => {
      if (this.socket !== ws) return;
      ws.close();
    };
  }

  private startHeartbeat(ws: WebSocket): void {
    this.stopHeartbeat();
    const sendPing = () => {
      if (this.socket !== ws || ws.readyState !== WebSocket.OPEN) return;
      this.lastPingAt = performance.now();
      ws.send("ping");
      if (this.pongDeadline === null) {
        this.pongDeadline = window.setTimeout(() => {
          this.pongDeadline = null;
          if (this.socket === ws) {
            ws.close();
          }
        }, PONG_TIMEOUT_MS);
      }
    };
    this.firstPingTimer = window.setTimeout(sendPing, FIRST_PING_DELAY_MS);
    this.pingTimer = window.setInterval(sendPing, HEARTBEAT_INTERVAL_MS);
  }

  private clearPongDeadline(): void {
    if (this.pongDeadline !== null) {
      window.clearTimeout(this.pongDeadline);
      this.pongDeadline = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.firstPingTimer !== null) {
      window.clearTimeout(this.firstPingTimer);
      this.firstPingTimer = null;
    }
    this.clearPongDeadline();
  }

  disconnect(): void {
    this.closedByUser = true;
    this.stopHeartbeat();
    this.clearReconnectTimer();
    const ws = this.socket;
    this.socket = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.close();
    }
    this.handlers.onStatus("offline");
  }
}
