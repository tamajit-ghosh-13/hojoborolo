import type { ActionType, ServerPlayMessage } from '@lane-wars/shared';
import { WebSocket } from 'ws';

const BOT_NAMES = [
  'Babu', 'Mishti', 'Fuchka', 'Tram9', 'Roshogolla',
  'Chai', 'Howrah', 'Pujo', 'Kathi', 'Metro',
  'Dada', 'Shonar', 'Adda', 'Biryani', 'Luchi',
  'Sondesh', 'Tolly', 'Ganga', 'Maidan', 'Rikshaw',
];

function chooseActionFromSnapshot(snap: Extract<ServerPlayMessage, { t: 'snapshot' }>, idx: number): ActionType | null {
  if (idx % 5 === 0 && Math.random() < 0.45) {
    return null;
  }
  const win = snap.window;
  let safe: ActionType = 'hold';

  if (win.kind === 'eyes') {
    const first = win.upcoming.find((u) => u.beatOffset === 0);
    if (first?.obstacle === 'barrier_jump') safe = 'jump';
    else if (first?.obstacle === 'overhead_slide') safe = 'slide';
    else if (first?.obstacle === 'coin_line') safe = 'collect';
  } else if (win.kind === 'oracle') {
    const next = win.next;
    if (next && next.beatOffset === 0) {
      if (next.obstacle === 'barrier_jump') safe = 'jump';
      else if (next.obstacle === 'overhead_slide') safe = 'slide';
      else if (next.obstacle === 'coin_line') safe = 'collect';
    }
  } else if (win.kind === 'scout') {
    const cur = win.lanes[snap.team]?.[0];
    if (cur?.hasObstacle) safe = Math.random() < 0.5 ? 'jump' : 'slide';
  } else if (win.impactCue) {
    safe = 'dash';
  }

  if (snap.role === 'defector' && Math.random() < 0.6) {
    return safe === 'jump' ? 'slide' : 'jump';
  }
  if (Math.random() < 0.1) {
    return Math.random() < 0.5 ? 'jump' : 'slide';
  }
  return safe;
}

export class LocalBotManager {
  private readonly sockets = new Set<WebSocket>();
  private counter = 0;

  spawn(count: number, port: number, roomCode: string): void {
    for (let i = 0; i < count; i += 1) {
      this.counter += 1;
      const botIndex = this.counter;
      const nick = `${BOT_NAMES[botIndex % BOT_NAMES.length]}_${botIndex}`;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/play`);
      this.sockets.add(ws);
      ws.on('close', () => {
        this.sockets.delete(ws);
      });

      let lastVotedBeat = -1;
      let lastAuditId = -1;
      let isDefector = false;

      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'join', code: roomCode, nick, isBot: true }));
      });

      ws.on('message', (raw) => {
        let msg: ServerPlayMessage;
        try {
          msg = JSON.parse(raw.toString('utf8')) as ServerPlayMessage;
        } catch {
          return;
        }
        if (msg.t === 'audit_open' && msg.auditId !== lastAuditId && msg.candidates.length > 0) {
          lastAuditId = msg.auditId;
          const pick =
            Math.random() < 0.35
              ? null
              : msg.candidates[Math.floor(Math.random() * msg.candidates.length)]!.playerId;
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ t: 'audit_vote', auditId: msg.auditId, targetId: pick }));
            }
          }, 800 + Math.floor(Math.random() * 4000));
        }
        if (msg.t === 'ghost_state') {
          const living = (['red', 'blue', 'green'] as const).filter((t) => msg.livingLanes[t]);
          if (living.length > 0 && msg.energy >= 20 && Math.random() < 0.75) {
            const target = msg.comboHint && msg.livingLanes[msg.comboHint]
              ? msg.comboHint
              : living[Math.floor(Math.random() * living.length)]!;
            const hazards = ['banana', 'pothole', 'fake_coin', 'dhaka', 'jhumka', 'tram'] as const;
            const pick = hazards[Math.floor(Math.random() * hazards.length)]!;
            setTimeout(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ t: 'haunt', lane: target, hazard: pick }));
              }
            }, 250 + Math.floor(Math.random() * 500));
          }
        }
        if (msg.t === 'snapshot') {
          if (msg.role === 'defector') isDefector = true;
          const running = msg.phase === 'act1' || msg.phase === 'act2' || msg.phase === 'act3';
          if (running && !msg.paused && msg.alive && !msg.isFreeGhost && msg.beat !== lastVotedBeat) {
            lastVotedBeat = msg.beat;
            const action = chooseActionFromSnapshot(msg, isDefector ? botIndex + 1 : botIndex);
            if (action) {
              const delay = 120 + Math.floor(Math.random() * 450);
              setTimeout(() => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      t: 'vote',
                      beat: msg.beat,
                      action,
                      double: msg.chips > 0 && Math.random() < 0.15,
                    }),
                  );
                }
              }, delay);
            }
          }
        }
      });

      ws.on('error', () => {
        // Ignore transient bot socket close errors during teardown.
      });
    }
  }

  closeAll(): void {
    for (const ws of this.sockets) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
    this.sockets.clear();
  }
}
