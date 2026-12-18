import type { ActionType, ServerPlayMessage } from '@lane-wars/shared';
import { WebSocket } from 'ws';

type Archetype = 'honest' | 'glitched' | 'defector' | 'lazy';

function pickBotVote(
  snap: Extract<ServerPlayMessage, { t: 'snapshot' }>,
  archetype: Archetype,
): ActionType | null {
  if (archetype === 'lazy' && Math.random() < 0.5) return null;

  let safe: ActionType = 'hold';
  const win = snap.window;
  if (win.kind === 'eyes') {
    const cur = win.upcoming.find((u) => u.beatOffset === 0);
    if (cur?.obstacle === 'barrier_jump') safe = 'jump';
    else if (cur?.obstacle === 'overhead_slide') safe = 'slide';
    else if (cur?.obstacle === 'coin_line') safe = 'collect';
  } else if (win.kind === 'oracle') {
    const next = win.next;
    if (next && next.beatOffset === 0) {
      if (next.obstacle === 'barrier_jump') safe = 'jump';
      else if (next.obstacle === 'overhead_slide') safe = 'slide';
      else if (next.obstacle === 'coin_line') safe = 'collect';
    }
  } else if (win.kind === 'scout') {
    if (win.lanes[snap.team][0]?.hasObstacle) {
      safe = Math.random() < 0.5 ? 'jump' : 'slide';
    }
  } else if (win.impactCue) {
    safe = 'dash';
  }

  if (snap.role === 'defector' || archetype === 'defector') {
    if (Math.random() < 0.6) return safe === 'jump' ? 'slide' : 'jump';
  }
  if (Math.random() < 0.1) {
    return Math.random() < 0.5 ? 'jump' : 'slide';
  }
  return safe;
}

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

function parseDurationMs(raw: string): number {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.endsWith('ms')) return Math.max(0, Number(trimmed.slice(0, -2)) || 0);
  if (trimmed.endsWith('s')) return Math.max(0, (Number(trimmed.slice(0, -1)) || 0) * 1000);
  return Math.max(0, Number(trimmed) || 0);
}

async function runSwarm(): Promise<void> {
  const mode = process.argv[2] ?? 'join';
  const url = getArg('--url', 'ws://127.0.0.1:3000/play');
  const code = getArg('--code', '');
  const count = Number(getArg('--clients', getArg('--join', mode === 'load' ? '100' : '55')));
  const rampMs = parseDurationMs(getArg('--ramp', mode === 'load' ? '10s' : '2s'));

  if (!code) {
    const healthUrl = url.replace(/^ws/, 'http').replace(/\/play$/, '/api/health');
    const res = await fetch(healthUrl);
    const data = (await res.json()) as { roomCode: string };
    await spawnBots(url, data.roomCode, count, rampMs, mode === 'load');
    return;
  }

  await spawnBots(url, code, count, rampMs, mode === 'load');
}

async function spawnBots(
  url: string,
  roomCode: string,
  count: number,
  rampMs: number,
  measureLatency: boolean,
): Promise<void> {
  const archetypes: Archetype[] = ['honest', 'honest', 'honest', 'glitched', 'lazy'];
  const latencies: number[] = [];
  const sockets: WebSocket[] = [];
  const interval = count > 1 ? Math.floor(rampMs / count) : 0;

  console.log(`Connecting ${count} bots to ${url} (room ${roomCode}) over ${rampMs}ms...`);

  for (let i = 0; i < count; i += 1) {
    const botIndex = i + 1;
    const archetype = archetypes[i % archetypes.length]!;

    setTimeout(() => {
      const ws = new WebSocket(url);
      sockets.push(ws);
      let lastVotedBeat = -1;
      let lastAuditId = -1;
      let pendingVoteSentAt = 0;

      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'join', code: roomCode, nick: `Bot_${botIndex}`, isBot: true }));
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
          const targetId =
            Math.random() < 0.4
              ? null
              : msg.candidates[Math.floor(Math.random() * msg.candidates.length)]!.playerId;
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ t: 'audit_vote', auditId: msg.auditId, targetId }));
            }
          }, 700 + Math.floor(Math.random() * 4000));
        }
        if (msg.t === 'snapshot') {
          if (pendingVoteSentAt > 0) {
            latencies.push(performance.now() - pendingVoteSentAt);
            pendingVoteSentAt = 0;
          }
          const running = msg.phase === 'act1' || msg.phase === 'act2' || msg.phase === 'act3';
          if (running && !msg.paused && msg.alive && !msg.isFreeGhost && msg.beat !== lastVotedBeat) {
            lastVotedBeat = msg.beat;
            const action = pickBotVote(msg, archetype);
            if (action) {
              setTimeout(() => {
                if (ws.readyState === WebSocket.OPEN) {
                  pendingVoteSentAt = performance.now();
                  ws.send(JSON.stringify({ t: 'vote', beat: msg.beat, action }));
                }
              }, 80 + Math.floor(Math.random() * 350));
            }
          }
        }
      });

      ws.on('error', () => {
        // Ignore transient close errors on exit.
      });
    }, i * interval);
  }

  if (measureLatency) {
    setInterval(() => {
      if (latencies.length === 0) return;
      const sorted = [...latencies].sort((a, b) => a - b);
      const p = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!.toFixed(1);
      console.log(
        `[load] acks=${sorted.length} p50=${p(0.5)}ms p95=${p(0.95)}ms p99=${p(0.99)}ms`,
      );
    }, 5000);
  }

  process.on('SIGINT', () => {
    for (const s of sockets) s.close();
    process.exit(0);
  });
}

void runSwarm();
