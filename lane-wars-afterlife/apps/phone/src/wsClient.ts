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
    this.onOpenPayload = getJoinMessage;
    this.closedManually = false;
    this.openSocket();
  }

  send(msg: ClientPlayMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.ws?.close();
    this.ws = null;
  }

  private openSocket(): void {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/play`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.backoffMs = 500;
      this.handlers.onStatus(true);
      const hello = this.onOpenPayload?.();
      if (hello) this.send(hello);

      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        this.send({ t: 'ping', ts: Date.now() });
      }, 5000);
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerPlayMessage;
        this.handlers.onMessage(msg);
      } catch {
        // Ignore malformed server payloads.
      }
    });

    ws.addEventListener('close', () => {
      this.handlers.onStatus(false);
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      if (!this.closedManually) {
        const jitter = Math.floor(Math.random() * 250);
        const delay = Math.min(4000, this.backoffMs) + jitter;
        this.backoffMs = Math.min(4000, this.backoffMs * 2);
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
      }
    });
  }
}
