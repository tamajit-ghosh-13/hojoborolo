import type { ActionType, ServerPlayMessage, TeamId } from '@lane-wars/shared';
import { WebSocket } from 'ws';

const BOT_NAMES = [
  'Babu', 'Mishti', 'Fuchka', 'Tram9', 'Roshogolla',
  'Chai', 'Howrah', 'Pujo', 'Kathi', 'Metro',
  'Dada', 'Shonar', 'Adda', 'Biryani', 'Luchi',
  'Sondesh', 'Tolly', 'Ganga', 'Maidan', 'Rikshaw',
];

function chooseAction(snap: Extract<ServerPlayMessage, { t: 'snapshot' }>): ActionType {
  // Slight imperfection so bots gradually die and populate the Ghost Legion during demos.
  if (Math.random() < 0.24) {
    return Math.random() < 0.5 ? 'hold' : 'jump';
  }
  const currentObs = snap.upcomingObstacles.find((o) => o.beatOffset === 0);
  if (currentObs?.obstacle === 'barrier_jump') return 'jump';
  if (currentObs?.obstacle === 'overhead_slide') return 'slide';
  if (currentObs?.obstacle === 'coin_line') return 'collect';

  const lethalGhost = snap.ghostHazards.find((h) => h.hazard === 'tram' || h.hazard === 'tram_rush');
  if (lethalGhost) return snap.dashCharges > 0 && Math.random() < 0.35 ? 'dash' : 'jump';

  return 'hold';
}

export class LocalBotManager {
  private readonly sockets = new Set<WebSocket>();
  private counter = 0;

  spawn(count: number, port: number, roomCode: string, preferredTeam?: TeamId): void {
    for (let i = 0; i < count; i += 1) {
      this.counter += 1;
      const botIndex = this.counter;
      const nick = `${BOT_NAMES[botIndex % BOT_NAMES.length]}_${botIndex}`;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/play`);
      this.sockets.add(ws);

      ws.on('close', () => {
        this.sockets.delete(ws);
      });

      let lastActedBeat = -1;

      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            t: 'join',
            code: roomCode,
            nick,
            isBot: true,
            preferredTeam,
          }),
        );
      });

      ws.on('message', (raw) => {
        let msg: ServerPlayMessage;
        try {
          msg = JSON.parse(raw.toString('utf8')) as ServerPlayMessage;
        } catch {
          return;
        }

        if (msg.t === 'ghost_state') {
          const living = (['red', 'blue', 'green'] as const).filter((t) => msg.livingLanes[t]);
          if (living.length > 0 && msg.energy >= 20 && Math.random() < 0.72) {
            const target =
              msg.comboHint && msg.livingLanes[msg.comboHint]
                ? msg.comboHint
                : living[Math.floor(Math.random() * living.length)]!;
            const hazards = ['banana', 'pothole', 'fake_coin', 'dhaka', 'jhumka', 'tram'] as const;
            const pick = hazards[Math.floor(Math.random() * hazards.length)]!;
            setTimeout(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ t: 'haunt', lane: target, hazard: pick }));
              }
            }, 220 + Math.floor(Math.random() * 520));
          }
          return;
        }

        if (msg.t === 'snapshot') {
          const running = msg.phase === 'act1' || msg.phase === 'act2' || msg.phase === 'act3';
          if (running && !msg.paused && msg.alive && msg.beat !== lastActedBeat) {
            lastActedBeat = msg.beat;
            const action = chooseAction(msg);
            const delay = 100 + Math.floor(Math.random() * 480);
            setTimeout(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ t: 'action', beat: msg.beat, action }));
              }
            }, delay);
          }
        }
      });

      ws.on('error', () => {
        // Ignore transient close errors during teardown.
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
