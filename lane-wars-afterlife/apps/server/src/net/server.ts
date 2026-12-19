import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  ClientPlayMessageSchema,
  DISCONNECT_S,
  HEARTBEAT_S,
  HostCommandSchema,
  MAX_HAUNTS_PER_S,
  MAX_PLAYERS,
  PROJECTOR_INTERVAL_MS,
  SNAPSHOT_SAVE_S,
  TEAM_ORDER,
  TICK_MS,
  deduplicateNickname,
  sanitizeNickname,
  type EndMessage,
  type TeamId,
} from '@lane-wars/shared';
import { WebSocket, WebSocketServer } from 'ws';
import { recordPlayerAction } from '../engine/beat.js';
import { harvestSoulOrb, isPlayerGhost, placeGhostHazard } from '../engine/ghosts.js';
import {
  addPlayerToRoom,
  computeTeamSummaries,
  createRoomState,
  endMatch,
  generateRoomCode,
  removePlayerFromRoom,
  resetRoomForNewMatch,
  skipCurrentAct,
  startMatch,
  stepSimulation,
  type RoomState,
} from '../engine/phases.js';
import { createRng, type SeededRng } from '../engine/rng.js';
import { TokenAuthority, generateHostKey } from './auth.js';
import { renderQrSvg, resolveJoinUrl } from './lan.js';
import { allowMessage, createRateBucket, type RateBucket } from './rateLimit.js';
import {
  buildSharedTickCache,
  serializeGhostState,
  serializeHost,
  serializePhone,
  serializeProjector,
} from './serializers.js';
import { loadRoomSnapshot, saveRoomSnapshot } from './snapshot.js';

const MAX_PLAY_WS_PAYLOAD_BYTES = 8192;
const MAX_HOST_WS_PAYLOAD_BYTES = 8192;
const MAX_PROJECTOR_WS_PAYLOAD_BYTES = 1024;
const MAX_WS_BUFFERED_BYTES = 65_536;
const UNJOINED_SOCKET_TIMEOUT_MS = 10_000;
const TICK_WINDOW_SAMPLES = 200;

function isLoopbackAddress(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  return (
    remoteAddress === '127.0.0.1' ||
    remoteAddress === '::1' ||
    remoteAddress === '::ffff:127.0.0.1'
  );
}

function keysMatchTimingSafe(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

interface PlayClientMeta {
  ws: WebSocket;
  playerId: string | null;
  rate: RateBucket;
  hauntRate: RateBucket;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp3': 'audio/mpeg',
};

function findWorkspaceRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../../..');
}

function serveStaticDir(
  dirPath: string,
  reqPath: string,
  res: http.ServerResponse,
  devHintPort: number,
): void {
  const cleanRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(dirPath, cleanRel);
  if (!resolved.startsWith(path.resolve(dirPath))) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  const targetFile =
    fs.existsSync(resolved) && fs.statSync(resolved).isFile()
      ? resolved
      : path.join(dirPath, 'index.html');

  if (!fs.existsSync(targetFile)) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Client not built yet. Run pnpm build or open Vite dev server on :${devHintPort}.`);
    return;
  }

  const ext = path.extname(targetFile);
  const isImmutableAsset = reqPath.startsWith('/assets/') && ext !== '.html';
  const isModelAsset = reqPath.startsWith('/models/') && (ext === '.glb' || ext === '.gltf');
  const isAudioAsset = reqPath.startsWith('/audio/') && ext === '.mp3';
  const stat = fs.statSync(targetFile);
  res.writeHead(200, {
    'content-type': MIME_TYPES[ext] ?? 'application/octet-stream',
    'content-length': stat.size,
    ...(isAudioAsset ? { 'accept-ranges': 'bytes' } : {}),
    'cache-control': isImmutableAsset
      ? 'public, max-age=31536000, immutable'
      : isModelAsset
        ? 'public, max-age=300, must-revalidate'
        : isAudioAsset
          ? 'public, max-age=3600'
          : 'no-store',
  });
  fs.createReadStream(targetFile).pipe(res);
}

export interface GameServerOptions {
  port?: number;
  seed?: number;
  hostKey?: string;
  useLan?: boolean;
  resumePath?: string;
  spawnBotSwarm?: (count: number, port: number, roomCode: string, preferredTeam?: TeamId) => void;
}

export interface RunningGameServer {
  port: number;
  hostKey: string;
  roomCode: string;
  joinUrl: string;
  getState: () => RoomState;
  close: () => Promise<void>;
}

export async function startGameServer(options: GameServerOptions = {}): Promise<RunningGameServer> {
  const port = options.port ?? Number(process.env.PORT ?? 3000);
  const initialSeed = options.seed ?? Math.floor(Math.random() * 1_000_000);
  const hostKey = options.hostKey ?? process.env.HOST_KEY ?? generateHostKey();
  const useLan = options.useLan ?? false;
  const snapshotPath = options.resumePath ?? path.resolve(process.cwd(), 'snapshot.json');

  const restored = options.resumePath ? await loadRoomSnapshot(snapshotPath) : null;
  let rng: SeededRng = createRng(restored?.state.seed ?? initialSeed);
  let room: RoomState = restored?.state ?? createRoomState(initialSeed, generateRoomCode(rng));
  const auth = new TokenAuthority(process.env.TOKEN_SECRET ?? restored?.tokenSecret);
  const rootDir = findWorkspaceRoot();
  const phoneDist = path.join(rootDir, 'apps/phone/dist');
  const projectorDist = path.join(rootDir, 'apps/projector/dist');
  const hostDist = path.join(rootDir, 'apps/host/dist');

  const playClients = new Map<WebSocket, PlayClientMeta>();
  const playerSockets = new Map<string, WebSocket>();
  const projectorClients = new Set<WebSocket>();
  const hostClients = new Set<WebSocket>();
  const hostAuthFailures = new Map<string, RateBucket>();
  const tickDurations = new Float64Array(TICK_WINDOW_SAMPLES);
  let tickSampleCount = 0;
  let tickWriteIdx = 0;
  let invalidMessages = 0;
  let lastProjectorBytes = 0;
  let maxProjectorBytes = 0;
  let joinBroadcastPending = false;
  let joinBroadcastTimer: NodeJS.Timeout | null = null;

  function scheduleJoinBroadcast(): void {
    if (joinBroadcastPending) return;
    joinBroadcastPending = true;
    joinBroadcastTimer = setTimeout(() => {
      joinBroadcastPending = false;
      joinBroadcastTimer = null;
      broadcastHost();
      broadcastProjector();
    }, 100);
  }

  const wssPlay = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_PLAY_WS_PAYLOAD_BYTES,
  });
  const wssProjector = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_PROJECTOR_WS_PAYLOAD_BYTES,
  });
  const wssHost = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_HOST_WS_PAYLOAD_BYTES,
  });

  let actualPort = port;
  const getJoinUrl = (): string => resolveJoinUrl(actualPort, room.roomCode, useLan);

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = reqUrl.pathname;

    if (pathname === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          phase: room.phase,
          players: room.players.size,
          roomCode: room.roomCode,
        }),
      );
      return;
    }

    if (pathname === '/api/metrics') {
      const providedKey = reqUrl.searchParams.get('key');
      if (!isLoopbackAddress(req.socket.remoteAddress) && !keysMatchTimingSafe(providedKey, hostKey)) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden' }));
        return;
      }
      let ghosts = 0;
      for (const p of room.players.values()) {
        if (isPlayerGhost(p)) ghosts += 1;
      }
      const rssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          players: room.players.size,
          ghosts,
          phase: room.phase,
          beat: room.beat,
          tickMsP95: computeTickP95(),
          rssMb,
          invalidMessages,
          lastProjectorBytes,
          maxProjectorBytes,
        }),
      );
      return;
    }

    if (pathname === '/api/qr.svg') {
      try {
        const svg = await renderQrSvg(getJoinUrl());
        res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
        res.end(svg);
      } catch {
        res.writeHead(500).end('QR error');
      }
      return;
    }

    if (pathname === '/projector' || pathname.startsWith('/projector/')) {
      const subPath = pathname.slice('/projector'.length) || '/';
      serveStaticDir(projectorDist, subPath, res, 5174);
      return;
    }

    if (pathname === '/host' || pathname.startsWith('/host/')) {
      const subPath = pathname.slice('/host'.length) || '/';
      serveStaticDir(hostDist, subPath, res, 5175);
      return;
    }

    serveStaticDir(phoneDist, pathname, res, 5173);
  });

  function sendJson(ws: WebSocket, payload: unknown, skipIfBackpressured = false): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (skipIfBackpressured && ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) return;
    ws.send(JSON.stringify(payload));
  }

  function recordTickDuration(ms: number): void {
    tickDurations[tickWriteIdx] = ms;
    tickWriteIdx = (tickWriteIdx + 1) % TICK_WINDOW_SAMPLES;
    if (tickSampleCount < TICK_WINDOW_SAMPLES) tickSampleCount += 1;
  }

  function computeTickP95(): number {
    if (tickSampleCount === 0) return 0;
    const sorted = Array.from(tickDurations.subarray(0, tickSampleCount)).sort((a, b) => a - b);
    return Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!.toFixed(2));
  }

  function broadcastProjector(): void {
    if (projectorClients.size === 0) return;
    const frame = serializeProjector(room, Date.now(), getJoinUrl());
    const raw = JSON.stringify(frame);
    const bytes = Buffer.byteLength(raw, 'utf8');
    lastProjectorBytes = bytes;
    if (bytes > maxProjectorBytes) maxProjectorBytes = bytes;
    for (const ws of projectorClients) {
      if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount <= MAX_WS_BUFFERED_BYTES) {
        ws.send(raw);
      }
    }
  }

  function broadcastHost(): void {
    if (hostClients.size === 0) return;
    const raw = JSON.stringify(serializeHost(room, getJoinUrl(), computeTickP95()));
    for (const ws of hostClients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(raw);
    }
  }

  function broadcastAllPhonesSnapshot(): void {
    const now = Date.now();
    const shared = buildSharedTickCache(room);
    for (const [playerId, ws] of playerSockets) {
      const snap = serializePhone(room, playerId, now, shared);
      if (snap) sendJson(ws, snap, true);
      const ghost = serializeGhostState(room, playerId, shared);
      if (ghost) sendJson(ws, ghost, true);
    }
  }

  function broadcastToProjector(payload: unknown): void {
    if (projectorClients.size === 0) return;
    const raw = JSON.stringify(payload);
    for (const ws of projectorClients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(raw);
    }
  }

  function broadcastEndAndReveal(): void {
    const reveal = room.revealCache;
    if (!reveal) return;

    const totalPlayers = reveal.leaderboard.length;
    const rankMap = new Map<string, number>();
    reveal.leaderboard.forEach((entry, idx) => rankMap.set(entry.playerId, idx + 1));

    for (const [playerId, ws] of playerSockets) {
      const player = room.players.get(playerId);
      if (!player) continue;
      const endMsg: EndMessage = {
        t: 'end',
        score: player.score,
        rank: rankMap.get(playerId) ?? totalPlayers,
        totalPlayers: Math.max(1, totalPlayers),
        alive: player.alive,
        distance: Number(player.distance.toFixed(1)),
        survivedBeats: player.survivedBeats,
        winningTeam: reveal.winningTeam,
        awards: reveal.awards,
        leaderboard: reveal.leaderboard.slice(0, 15),
      };
      sendJson(ws, endMsg);
    }

    const revealRaw = JSON.stringify({
      t: 'reveal',
      winningTeam: reveal.winningTeam,
      lastSurvivor: reveal.lastSurvivor,
      awards: reveal.awards,
      leaderboard: reveal.leaderboard.slice(0, 10),
    });
    for (const ws of projectorClients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(revealRaw);
    }
  }

  wssPlay.on('connection', (ws, req) => {
    const nowInit = Date.now();
    const remoteIp = req.socket.remoteAddress;
    const meta: PlayClientMeta = {
      ws,
      playerId: null,
      rate: createRateBucket(nowInit),
      hauntRate: createRateBucket(nowInit),
    };
    playClients.set(ws, meta);

    const joinTimeout = setTimeout(() => {
      if (!meta.playerId && ws.readyState === WebSocket.OPEN) {
        sendJson(ws, { t: 'error', code: 'JOIN_TIMEOUT', msg: 'Did not join room in time.' });
        ws.close(4001, 'Join timeout');
      }
    }, UNJOINED_SOCKET_TIMEOUT_MS);

    ws.on('message', (data) => {
      const now = Date.now();
      if (!allowMessage(meta.rate, now)) {
        sendJson(ws, { t: 'error', code: 'RATE_LIMIT', msg: 'Too many messages; slow down.' });
        return;
      }

      let rawJson: unknown;
      try {
        rawJson = JSON.parse(data.toString('utf8'));
      } catch {
        invalidMessages += 1;
        return;
      }

      const parsed = ClientPlayMessageSchema.safeParse(rawJson);
      if (!parsed.success) {
        invalidMessages += 1;
        sendJson(ws, { t: 'error', code: 'BAD_MESSAGE', msg: 'Invalid message shape.' });
        return;
      }

      const msg = parsed.data;
      switch (msg.t) {
        case 'join': {
          if (msg.code.trim().toUpperCase() !== room.roomCode) {
            sendJson(ws, { t: 'error', code: 'BAD_CODE', msg: `Invalid room code. Room is ${room.roomCode}.` });
            return;
          }

          if (msg.token) {
            const verified = auth.verify(msg.token, room.roomCode);
            if (verified && room.players.has(verified.playerId)) {
              const existing = room.players.get(verified.playerId)!;
              const prevSock = playerSockets.get(existing.id);
              if (prevSock && prevSock !== ws && prevSock.readyState === WebSocket.OPEN) {
                prevSock.close(4000, 'Replaced by newer session');
              }
              existing.connected = true;
              existing.lastSeenAt = now;
              meta.playerId = existing.id;
              playerSockets.set(existing.id, ws);
              sendJson(ws, {
                t: 'welcome',
                playerId: existing.id,
                token: existing.token,
                team: existing.team,
                displayName: existing.displayName,
                roomCode: room.roomCode,
              });
              if (room.phase === 'epilogue' && room.revealCache) {
                const rank = room.revealCache.leaderboard.findIndex((e) => e.playerId === existing.id) + 1;
                sendJson(ws, {
                  t: 'end',
                  score: existing.score,
                  rank: rank > 0 ? rank : room.players.size,
                  totalPlayers: Math.max(1, room.players.size),
                  alive: existing.alive,
                  distance: Number(existing.distance.toFixed(1)),
                  survivedBeats: existing.survivedBeats,
                  winningTeam: room.revealCache.winningTeam,
                  awards: room.revealCache.awards,
                  leaderboard: room.revealCache.leaderboard.slice(0, 15),
                });
              } else {
                const snap = serializePhone(room, existing.id, now);
                if (snap) sendJson(ws, snap);
                const ghost = serializeGhostState(room, existing.id);
                if (ghost) sendJson(ws, ghost);
              }
              broadcastHost();
              return;
            }
          }

          if (room.players.size >= MAX_PLAYERS) {
            sendJson(ws, { t: 'error', code: 'ROOM_FULL', msg: 'Room is full (100 players).' });
            return;
          }
          if (room.phase === 'epilogue') {
            sendJson(ws, { t: 'error', code: 'MATCH_ENDED', msg: 'This match already finished.' });
            return;
          }

          const nickRes = sanitizeNickname(msg.nick);
          if (!nickRes.ok) {
            sendJson(ws, { t: 'error', code: 'BAD_NICK', msg: nickRes.reason });
            return;
          }

          const usedNames = new Set(Array.from(room.players.values(), (p) => p.displayName.toLowerCase()));
          const displayName = deduplicateNickname(nickRes.displayName, usedNames);
          const playerId = randomBytes(4).toString('hex');
          const token = auth.sign(playerId, room.roomCode);
          const isLocal = isLoopbackAddress(remoteIp);

          const added = addPlayerToRoom(room, {
            id: playerId,
            displayName,
            token,
            isBot: Boolean(msg.isBot) && isLocal,
            nowMs: now,
            preferredTeam: isLocal && msg.isBot ? msg.preferredTeam : undefined,
          });
          room = added.state;
          meta.playerId = playerId;
          playerSockets.set(playerId, ws);

          sendJson(ws, {
            t: 'welcome',
            playerId,
            token,
            team: added.player.team,
            displayName: added.player.displayName,
            roomCode: room.roomCode,
          });
          const snap = serializePhone(room, playerId, now);
          if (snap) sendJson(ws, snap);
          scheduleJoinBroadcast();
          return;
        }

        case 'action': {
          if (!meta.playerId) return;
          const p = room.players.get(meta.playerId);
          if (p) p.lastSeenAt = now;
          room = recordPlayerAction(room, meta.playerId, msg.beat, msg.action);
          const snap = serializePhone(room, meta.playerId, now);
          if (snap) sendJson(ws, snap);
          return;
        }

        case 'haunt': {
          if (!meta.playerId) return;
          const p = room.players.get(meta.playerId);
          if (p) p.lastSeenAt = now;
          if (!allowMessage(meta.hauntRate, now, MAX_HAUNTS_PER_S)) {
            sendJson(ws, {
              t: 'haunt_ack',
              ok: false,
              lane: msg.lane,
              hazard: msg.hazard,
              energy: Math.floor(p?.spookEnergy ?? 0),
              reason: 'Too many haunts per second.',
            });
            return;
          }
          const res = placeGhostHazard(room, meta.playerId, msg.lane, msg.hazard);
          room = res.state;
          const updatedPlayer = room.players.get(meta.playerId);
          sendJson(ws, {
            t: 'haunt_ack',
            ok: res.ok,
            lane: msg.lane,
            hazard: res.placedHazard?.hazard ?? msg.hazard,
            energy: Math.floor(updatedPlayer?.spookEnergy ?? 0),
            reason: res.reason,
          });
          if (res.ok && res.placedHazard) {
            const ghost = serializeGhostState(room, meta.playerId);
            if (ghost) sendJson(ws, ghost);
            broadcastToProjector({
              t: 'hazard_spawned',
              id: res.placedHazard.id,
              lane: res.placedHazard.lane,
              hazard: res.placedHazard.hazard,
              telegraphMs: Math.max(0, Math.round(res.placedHazard.liveAtMs - room.elapsedMs)),
              isCombo: res.placedHazard.isCombo,
            });
            if (res.comboTriggered) {
              broadcastToProjector({
                t: 'combo',
                lane: res.comboTriggered.lane,
                contributors: res.comboTriggered.contributors,
              });
              for (const [pId, sock] of playerSockets) {
                const pl = room.players.get(pId);
                if (pl && isPlayerGhost(pl)) {
                  sendJson(sock, {
                    t: 'combo',
                    lane: res.comboTriggered.lane,
                    contributors: res.comboTriggered.contributors,
                    bonusPoints: res.comboTriggered.bonusPoints,
                  });
                }
              }
            }
            if (res.revived) {
              broadcastToProjector({
                t: 'revival',
                team: res.revived.team,
                playerName: res.revived.playerName,
                hearts: 1,
              });
              for (const sock of playerSockets.values()) {
                sendJson(sock, {
                  t: 'revival',
                  team: res.revived.team,
                  playerName: res.revived.playerName,
                  hearts: 1,
                });
              }
              broadcastAllPhonesSnapshot();
            }
            broadcastProjector();
          }
          return;
        }

        case 'orb': {
          const playerId = meta.playerId;
          if (!playerId) return;
          const orbRes = harvestSoulOrb(room, playerId);
          if (orbRes.ok) {
            room = orbRes.state;
            const ghost = serializeGhostState(room, playerId);
            if (ghost) sendJson(ws, ghost);
          }
          return;
        }

        case 'ping': {
          if (meta.playerId) {
            const p = room.players.get(meta.playerId);
            if (p) {
              p.connected = true;
              p.lastSeenAt = now;
            }
          }
          sendJson(ws, { t: 'pong', ts: msg.ts, serverTime: now });
          return;
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(joinTimeout);
      playClients.delete(ws);
      if (meta.playerId && playerSockets.get(meta.playerId) === ws) {
        playerSockets.delete(meta.playerId);
        const player = room.players.get(meta.playerId);
        if (player) player.connected = false;
        broadcastHost();
      }
    });
  });

  wssProjector.on('connection', (ws) => {
    projectorClients.add(ws);
    sendJson(ws, serializeProjector(room, Date.now(), getJoinUrl()));
    if (room.phase === 'epilogue' && room.revealCache) {
      sendJson(ws, {
        t: 'reveal',
        winningTeam: room.revealCache.winningTeam,
        lastSurvivor: room.revealCache.lastSurvivor,
        awards: room.revealCache.awards,
        leaderboard: room.revealCache.leaderboard.slice(0, 10),
      });
    }
    ws.on('close', () => {
      projectorClients.delete(ws);
    });
  });

  wssHost.on('connection', (ws) => {
    hostClients.add(ws);
    sendJson(ws, serializeHost(room, getJoinUrl(), computeTickP95()));

    ws.on('message', (data) => {
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }
      const parsed = HostCommandSchema.safeParse(rawJson);
      if (!parsed.success) return;
      const cmd = parsed.data;

      switch (cmd.cmd) {
        case 'start':
          room = startMatch(room);
          broadcastAllPhonesSnapshot();
          broadcastProjector();
          broadcastHost();
          return;
        case 'pause':
          room = { ...room, paused: true };
          broadcastAllPhonesSnapshot();
          broadcastProjector();
          broadcastHost();
          return;
        case 'resume':
          room = { ...room, paused: false };
          broadcastAllPhonesSnapshot();
          broadcastProjector();
          broadcastHost();
          return;
        case 'skip_act':
          room = skipCurrentAct(room);
          if (room.phase === 'epilogue') broadcastEndAndReveal();
          else broadcastAllPhonesSnapshot();
          broadcastProjector();
          broadcastHost();
          return;
        case 'end':
          room = endMatch(room);
          broadcastEndAndReveal();
          broadcastProjector();
          broadcastHost();
          return;
        case 'reset': {
          const nextSeed = Math.floor(Math.random() * 1_000_000);
          rng = createRng(nextSeed);
          room = resetRoomForNewMatch(room, nextSeed);
          broadcastAllPhonesSnapshot();
          broadcastProjector();
          broadcastHost();
          return;
        }
        case 'new_room': {
          const nextSeed = Math.floor(Math.random() * 1_000_000);
          rng = createRng(nextSeed);
          let nextCode = generateRoomCode(rng);
          while (nextCode === room.roomCode) {
            nextCode = generateRoomCode(rng);
          }
          for (const sock of playerSockets.values()) {
            sendJson(sock, {
              t: 'error',
              code: 'ROOM_CLOSED',
              msg: 'Host created a new room. Scan the new QR code to join!',
            });
            sock.close(4002, 'New room created');
          }
          playerSockets.clear();
          room = createRoomState(nextSeed, nextCode);
          console.log(`[host] New room created: ${room.roomCode} (${getJoinUrl()})`);
          broadcastProjector();
          broadcastHost();
          return;
        }
        case 'add_bots': {
          const remaining = Math.max(0, MAX_PLAYERS - room.players.size);
          const count = Math.min(cmd.count ?? 10, remaining);
          if (options.spawnBotSwarm && count > 0) {
            options.spawnBotSwarm(count, actualPort, room.roomCode);
          }
          return;
        }
        case 'balance_lanes': {
          if (!options.spawnBotSwarm) return;
          const summaries = computeTeamSummaries(room.players, room.teams);
          const maxCount = Math.max(
            summaries.red.totalCount,
            summaries.blue.totalCount,
            summaries.green.totalCount,
          );
          if (maxCount === 0) return;
          let budget = Math.max(0, MAX_PLAYERS - room.players.size);
          for (const team of TEAM_ORDER) {
            const need = Math.min(budget, maxCount - summaries[team].totalCount);
            if (need > 0) {
              options.spawnBotSwarm(need, actualPort, room.roomCode, team);
              budget -= need;
            }
          }
          return;
        }
        case 'kick':
          if (cmd.playerId) {
            const sock = playerSockets.get(cmd.playerId);
            if (sock) {
              sendJson(sock, { t: 'error', code: 'KICKED', msg: 'Removed by host.' });
              sock.close();
              playerSockets.delete(cmd.playerId);
            }
            room = removePlayerFromRoom(room, cmd.playerId);
            broadcastHost();
            broadcastProjector();
          }
          return;
        case 'mute':
          room = { ...room, mute: !room.mute };
          broadcastProjector();
          broadcastHost();
          return;
        case 'reduce_motion':
          room = { ...room, reduceMotion: !room.reduceMotion };
          broadcastProjector();
          broadcastHost();
          return;
      }
    });

    ws.on('close', () => {
      hostClients.delete(ws);
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (reqUrl.pathname === '/play') {
      if (wssPlay.clients.size >= MAX_PLAYERS + 25) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }
      wssPlay.handleUpgrade(req, socket, head, (ws) => wssPlay.emit('connection', ws, req));
    } else if (reqUrl.pathname === '/projector') {
      wssProjector.handleUpgrade(req, socket, head, (ws) => wssProjector.emit('connection', ws, req));
    } else if (reqUrl.pathname === '/host') {
      const ip = req.socket.remoteAddress ?? 'unknown';
      const now = Date.now();
      let bucket = hostAuthFailures.get(ip);
      if (!bucket) {
        bucket = createRateBucket(now);
        hostAuthFailures.set(ip, bucket);
      }
      const providedKey = reqUrl.searchParams.get('key');
      if (!keysMatchTimingSafe(providedKey, hostKey)) {
        if (!allowMessage(bucket, now, 5)) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
          socket.destroy();
          return;
        }
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      wssHost.handleUpgrade(req, socket, head, (ws) => wssHost.emit('connection', ws, req));
    } else {
      socket.destroy();
    }
  });

  let lastPerfMs = performance.now();
  let lastProjectorPerfMs = lastPerfMs;

  const tickTimer = setInterval(() => {
    const t0 = performance.now();
    const deltaMs = Math.min(250, Math.max(0, t0 - lastPerfMs));
    lastPerfMs = t0;

    const tick = stepSimulation(room, deltaMs);
    room = tick.state;

    if (tick.phaseChangedTo && !tick.matchEnded) {
      broadcastAllPhonesSnapshot();
      broadcastHost();
    }

    if (tick.revivals.length > 0) {
      for (const rev of tick.revivals) {
        broadcastToProjector({
          t: 'revival',
          team: rev.team,
          playerName: rev.playerName,
          hearts: 1,
        });
        for (const sock of playerSockets.values()) {
          sendJson(sock, {
            t: 'revival',
            team: rev.team,
            playerName: rev.playerName,
            hearts: 1,
          });
        }
      }
    }

    if (tick.beatResolved) {
      for (const outcome of tick.playerOutcomes) {
        const ws = playerSockets.get(outcome.playerId);
        if (ws) {
          sendJson(ws, {
            t: 'beat_result',
            beat: Math.max(0, room.beat - 1),
            action: outcome.action,
            safeAction: outcome.safeAction,
            damage: outcome.damage,
            scoreDelta: outcome.scoreDelta,
            alive: outcome.alive,
          });
        }
      }

      if (tick.matchEnded) {
        broadcastEndAndReveal();
      } else {
        broadcastAllPhonesSnapshot();
      }
      broadcastHost();
    }

    if (t0 - lastProjectorPerfMs >= PROJECTOR_INTERVAL_MS) {
      lastProjectorPerfMs = t0;
      broadcastProjector();
    }

    recordTickDuration(performance.now() - t0);
  }, TICK_MS);

  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const player of room.players.values()) {
      if (player.connected && now - player.lastSeenAt > DISCONNECT_S * 1000) {
        player.connected = false;
        changed = true;
      }
    }
    if (changed) broadcastHost();
  }, HEARTBEAT_S * 1000);

  const snapshotTimer = setInterval(() => {
    if (room.players.size === 0 && room.phase === 'lobby') return;
    void saveRoomSnapshot(snapshotPath, room, auth.exportSecret()).catch(() => undefined);
  }, SNAPSHOT_SAVE_S * 1000);

  await new Promise<void>((resolve) => {
    server.listen(port, '0.0.0.0', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        actualPort = addr.port;
      }
      resolve();
    });
  });

  return {
    port: actualPort,
    hostKey,
    roomCode: room.roomCode,
    joinUrl: getJoinUrl(),
    getState: () => room,
    close: async () => {
      if (joinBroadcastTimer) clearTimeout(joinBroadcastTimer);
      clearInterval(tickTimer);
      clearInterval(heartbeatTimer);
      clearInterval(snapshotTimer);
      for (const ws of wssPlay.clients) ws.close();
      for (const ws of wssProjector.clients) ws.close();
      for (const ws of wssHost.clients) ws.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
