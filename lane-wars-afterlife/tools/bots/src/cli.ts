import type { ActionType, BaseHazardKind, ServerPlayMessage } from '@lane-wars/shared';
import { WebSocket } from 'ws';

const HAZARDS: readonly BaseHazardKind[] = ['banana', 'pothole', 'fake_coin', 'dhaka', 'jhumka', 'tram'];

function pickBotAction(snap: Extract<ServerPlayMessage, { t: 'snapshot' }>): ActionType {
  if (Math.random() < 0.22) {
    return Math.random() < 0.5 ? 'hold' : 'jump';
  }
  const cur = snap.upcomingObstacles.find((o) => o.beatOffset === 0);
  if (cur?.obstacle === 'barrier_jump') return 'jump';
  if (cur?.obstacle === 'overhead_slide') return 'slide';
  if (cur?.obstacle === 'coin_line') return 'collect';
  const lethal = snap.ghostHazards.find((h) => h.hazard === 'tram' || h.hazard === 'tram_rush');
  if (lethal) return snap.dashCharges > 0 && Math.random() < 0.35 ? 'dash' : 'jump';
  return 'hold';
}

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

function parseDurationMs(raw: string): number {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return 0;
  if (trimmed.endsWith('ms')) return Math.max(0, Number(trimmed.slice(0, -2)) || 0);
  if (trimmed.endsWith('s')) return Math.max(0, (Number(trimmed.slice(0, -1)) || 0) * 1000);
  return Math.max(0, Number(trimmed) || 0);
}

async function runSwarm(): Promise<void> {
  const mode = process.argv[2] ?? 'join';
  const url = getArg('--url', 'ws://127.0.0.1:3000/play');
  const code = getArg('--code', '');
  const count = Number(getArg('--clients', getArg('--join', mode === 'load' ? '100' : '45')));
  const rampMs = parseDurationMs(getArg('--ramp', mode === 'load' ? '8s' : '2s'));
  const durationMs = parseDurationMs(getArg('--duration', '0'));
  const hostKey = getArg('--host-key', process.env.HOST_KEY ?? '');

  if (!code) {
    const healthUrl = url.replace(/^ws/, 'http').replace(/\/play$/, '/api/health');
    const res = await fetch(healthUrl);
    const data = (await res.json()) as { roomCode: string };
    await spawnBots(url, data.roomCode, count, rampMs, durationMs, mode === 'load', hostKey);
    return;
  }

  await spawnBots(url, code, count, rampMs, durationMs, mode === 'load', hostKey);
}

async function spawnBots(
  url: string,
  roomCode: string,
  count: number,
  rampMs: number,
  durationMs: number,
  measureLatency: boolean,
  hostKey: string,
): Promise<void> {
  const latencies: number[] = [];
  const hauntLatencies: number[] = [];
  const sockets: WebSocket[] = [];
  const interval = count > 1 ? Math.floor(rampMs / count) : 0;
  let dropped = 0;
  let maxSnapshotBytes = 0;
  let maxProjectorFrameBytes = 0;
  let projectorFrames = 0;
  let peakTickP95 = 0;
  let lastTickP95 = 0;
  let peakRssMb = 0;
  let serverGhosts = 0;
  let invalidMessages = 0;

  console.log(`Connecting ${count} bots to ${url} (room ${roomCode}) over ${rampMs}ms...`);

  const projWs = measureLatency ? new WebSocket(url.replace(/\/play$/, '/projector')) : null;
  projWs?.on('message', (raw) => {
    const bytes = Buffer.byteLength(raw.toString('utf8'), 'utf8');
    projectorFrames += 1;
    if (bytes > maxProjectorFrameBytes) maxProjectorFrameBytes = bytes;
  });

  const hostWs =
    measureLatency && hostKey
      ? new WebSocket(url.replace(/\/play$/, `/host?key=${encodeURIComponent(hostKey)}`))
      : null;

  if (hostWs) {
    hostWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as { t?: string; tickMsP95?: number };
        if (msg.t === 'host_state' && typeof msg.tickMsP95 === 'number') {
          lastTickP95 = msg.tickMsP95;
          if (msg.tickMsP95 > peakTickP95) peakTickP95 = msg.tickMsP95;
        }
      } catch {
        // Ignore parse error.
      }
    });
    setTimeout(() => {
      if (hostWs.readyState === WebSocket.OPEN) {
        hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'start' }));
      }
    }, rampMs + 400);
  }

  for (let i = 0; i < count; i += 1) {
    const ws = new WebSocket(url);
    sockets.push(ws);
    let lastBeat = -1;
    let pendingActionAt = 0;
    let pendingHauntAt = 0;

    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'join', code: roomCode, nick: `Bot_${i + 1}`, isBot: true }));
    });
    ws.on('close', () => {
      dropped += 1;
    });
    ws.on('message', (raw) => {
      const text = raw.toString('utf8');
      const bytes = Buffer.byteLength(text, 'utf8');
      let msg: ServerPlayMessage;
      try {
        msg = JSON.parse(text) as ServerPlayMessage;
      } catch {
        return;
      }
      if (msg.t === 'snapshot' && bytes > maxSnapshotBytes) maxSnapshotBytes = bytes;

      if (msg.t === 'haunt_ack' && pendingHauntAt > 0) {
        hauntLatencies.push(performance.now() - pendingHauntAt);
        pendingHauntAt = 0;
      }

      if (msg.t === 'ghost_state') {
        const living = (['red', 'blue', 'green'] as const).filter((t) => msg.livingLanes[t]);
        if (living.length > 0 && msg.energy >= 20 && Math.random() < 0.72) {
          const lane =
            msg.comboHint && msg.livingLanes[msg.comboHint]
              ? msg.comboHint
              : living[Math.floor(Math.random() * living.length)]!;
          const haz = HAZARDS[Math.floor(Math.random() * HAZARDS.length)]!;
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) {
              pendingHauntAt = performance.now();
              ws.send(JSON.stringify({ t: 'haunt', lane, hazard: haz }));
            }
          }, 200 + Math.floor(Math.random() * 450));
        }
        return;
      }

      if (msg.t === 'snapshot') {
        if (pendingActionAt > 0 && msg.myAction !== null) {
          latencies.push(performance.now() - pendingActionAt);
          pendingActionAt = 0;
        }
        const running = msg.phase === 'act1' || msg.phase === 'act2' || msg.phase === 'act3';
        if (running && !msg.paused && msg.alive && msg.beat !== lastBeat) {
          lastBeat = msg.beat;
          const action = pickBotAction(msg);
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) {
              pendingActionAt = performance.now();
              ws.send(JSON.stringify({ t: 'action', beat: msg.beat, action }));
            }
          }, 120 + Math.floor(Math.random() * 420));
        }
      }
    });

    if (interval > 0) await new Promise((r) => setTimeout(r, interval));
  }

  const metricsUrl = url.replace(/^ws/, 'http').replace(/\/play$/, '/api/metrics');
  const pollMetrics = async () => {
    try {
      const res = await fetch(metricsUrl);
      const m = (await res.json()) as {
        rssMb: number;
        tickMsP95: number;
        ghosts: number;
        invalidMessages: number;
        maxProjectorBytes: number;
      };
      if (m.rssMb > peakRssMb) peakRssMb = m.rssMb;
      lastTickP95 = m.tickMsP95;
      if (m.tickMsP95 > peakTickP95) peakTickP95 = m.tickMsP95;
      serverGhosts = m.ghosts;
      invalidMessages = m.invalidMessages;
      if (m.maxProjectorBytes > maxProjectorFrameBytes) maxProjectorFrameBytes = m.maxProjectorBytes;
    } catch {
      // Ignore transient error.
    }
  };

  const printReport = (label: string) => {
    const sorted = [...latencies].sort((a, b) => a - b);
    const p = (q: number) =>
      sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!.toFixed(1) : 'n/a';
    const hSorted = [...hauntLatencies].sort((a, b) => a - b);
    const hp95 = hSorted.length > 0 ? hSorted[Math.floor(hSorted.length * 0.95)]!.toFixed(1) : 'n/a';
    console.log(
      `${label} acks=${sorted.length} p50=${p(0.5)}ms p95=${p(0.95)}ms p99=${p(0.99)}ms | haunt_acks=${hSorted.length} haunt_p95=${hp95}ms | ghosts=${serverGhosts} | tick_p95=${lastTickP95}ms (peak ${peakTickP95}ms) | rss_peak=${peakRssMb}MB | snap_max=${maxSnapshotBytes}B | proj_max=${maxProjectorFrameBytes}B (${projectorFrames} frames) | dropped=${dropped} invalid=${invalidMessages}`,
    );
  };

  let timer: NodeJS.Timeout | null = null;
  if (measureLatency) {
    timer = setInterval(async () => {
      await pollMetrics();
      printReport('[load]');
    }, 5000);
  }

  const cleanup = async () => {
    if (timer) clearInterval(timer);
    await pollMetrics();
    printReport('[FINAL]');
    for (const s of sockets) s.close();
    hostWs?.close();
    projWs?.close();
    process.exit(0);
  };

  if (durationMs > 0) setTimeout(() => void cleanup(), durationMs);
  process.on('SIGINT', () => void cleanup());
}

void runSwarm();
