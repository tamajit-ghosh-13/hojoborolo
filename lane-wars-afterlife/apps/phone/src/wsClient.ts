import type { ClientPlayMessage, ServerPlayMessage } from '@lane-wars/shared';

export interface SocketHandlers {
  onMessage: (msg: ServerPlayMessage) => void;
  onStatus: (connected: boolean) => void;
}

/**
 * Auto-reconnecting WebSocket client with jittered exponential backoff (500 ms -> 4 s).
 */
export class PlaySocketClient {
  private ws: WebSocket | null = null;
  private backoffMs = 500;
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private readonly handlers: SocketHandlers;
  private onOpenPayload: (() => ClientPlayMessage | null) | null = null;

  constructor(handlers: SocketHandlers) {
    this.handlers = handlers;
  }

  connect(getJoinMessage: () => ClientPlayMessage | null): void {
    this.teardownSocket();
    this.onOpenPayload = getJoinMessage;
    this.closedManually = false;
    this.backoffMs = 500;
    this.openSocket();
  }

  send(msg: ClientPlayMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  disconnect(): void {
    this.closedManually = true;
    this.onOpenPayload = null;
    this.teardownSocket();
  }

  private teardownSocket(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    const prev = this.ws;
    this.ws = null;
    if (prev && (prev.readyState === WebSocket.OPEN || prev.readyState === WebSocket.CONNECTING)) {
      prev.close(1000, 'Replaced');
    }
  }

  private openSocket(): void {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/play`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) {
        ws.close();
        return;
      }
      this.backoffMs = 500;
      this.handlers.onStatus(true);
      const hello = this.onOpenPayload?.();
      if (hello) this.send(hello);

      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.ws === ws) this.send({ t: 'ping', ts: Date.now() });
      }, 5000);
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      try {
        const msg = JSON.parse(String(ev.data)) as ServerPlayMessage;
        this.handlers.onMessage(msg);
      } catch {
        // Ignore malformed server payloads.
      }
    });

    ws.addEventListener('close', (ev) => {
      // Ignore close events from stale/replaced sockets so they never spawn duplicate loops.
      if (this.ws !== ws) return;
      this.ws = null;
      this.handlers.onStatus(false);
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      // 4002 = host closed the room; 4000 = replaced by newer session. Do NOT auto-reconnect.
      if (ev.code === 4002 || ev.code === 4000) {
        this.closedManually = true;
        return;
      }
      if (!this.closedManually && this.onOpenPayload) {
        const jitter = Math.floor(Math.random() * 400);
        const delay = Math.min(5000, this.backoffMs) + jitter;
        this.backoffMs = Math.min(5000, this.backoffMs * 2);
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
      }
    });
  }
}
