import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { HostStateMessage, ServerPlayMessage, ServerProjectorMessage } from '@lane-wars/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { addPlayerToRoom, createRoomState, startMatch } from '../engine/phases.js';
import { TokenAuthority } from './auth.js';
import { LocalBotManager } from './botSpawner.js';
import { startGameServer, type RunningGameServer } from './server.js';
import { saveRoomSnapshot } from './snapshot.js';

function waitForMessage<T>(ws: WebSocket, predicate: (msg: unknown) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), 4000);
    const handler = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(raw.toString('utf8')) as unknown;
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(parsed as T);
      }
    };
    ws.on('message', handler);
  });
}

describe('WebSocket end-to-end pack survival', () => {
  let running: RunningGameServer | null = null;
  let botManager: LocalBotManager | null = null;

  afterEach(async () => {
    botManager?.closeAll();
    botManager = null;
    if (running) {
      await running.close();
      running = null;
    }
  });

  it('supports individual actions, lane-balancing bots, reveal, and reset', async () => {
    botManager = new LocalBotManager();
    running = await startGameServer({
      port: 0,
      seed: 123,
      hostKey: 'testkey',
      spawnBotSwarm: (count, port, roomCode, preferredTeam) =>
        botManager!.spawn(count, port, roomCode, preferredTeam),
    });
    const baseWs = `ws://127.0.0.1:${running.port}`;

    const hostWs = new WebSocket(`${baseWs}/host?key=testkey`);
    await waitForMessage(hostWs, (m) => (m as { t?: string }).t === 'host_state');

    const projWs = new WebSocket(`${baseWs}/projector`);
    const lobbyFrame = await waitForMessage<Extract<ServerProjectorMessage, { t: 'frame' }>>(
      projWs,
      (m) => (m as { t?: string }).t === 'frame',
    );
    expect(lobbyFrame.phase).toBe('lobby');

    // Join 2 players directly onto Red (loopback bot flag) to test balance_lanes.
    const ws1 = new WebSocket(`${baseWs}/play`);
    await new Promise<void>((res) => ws1.once('open', () => res()));
    ws1.send(
      JSON.stringify({ t: 'join', code: running.roomCode, nick: 'RedOne', isBot: true, preferredTeam: 'red' }),
    );
    await waitForMessage(ws1, (m) => (m as { t?: string }).t === 'welcome');

    const ws2 = new WebSocket(`${baseWs}/play`);
    await new Promise<void>((res) => ws2.once('open', () => res()));
    ws2.send(
      JSON.stringify({ t: 'join', code: running.roomCode, nick: 'RedTwo', isBot: true, preferredTeam: 'red' }),
    );
    await waitForMessage(ws2, (m) => (m as { t?: string }).t === 'welcome');

    const balancedPromise = waitForMessage<HostStateMessage>(hostWs, (m) => {
      const h = m as HostStateMessage;
      return (
        h.t === 'host_state' &&
        h.teams.red.totalCount === 2 &&
        h.teams.blue.totalCount === 2 &&
        h.teams.green.totalCount === 2
      );
    });
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'balance_lanes' }));
    const balanced = await balancedPromise;
    expect(balanced.playerCount).toBe(6);

    // Start match and confirm individual action ack.
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'start' }));
    const startSnap = await waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
      ws1,
      (m) => (m as { t?: string; phase?: string }).t === 'snapshot' && (m as { phase?: string }).phase === 'act1',
    );
    ws1.send(JSON.stringify({ t: 'action', beat: startSnap.beat, action: 'jump' }));
    const actionSnap = await waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
      ws1,
      (m) => (m as { t?: string; myAction?: string | null }).t === 'snapshot' && (m as { myAction?: string | null }).myAction === 'jump',
    );
    expect(actionSnap.myAction).toBe('jump');

    // End -> reveal, then Reset -> lobby.
    const revealPromise = waitForMessage<Extract<ServerProjectorMessage, { t: 'reveal' }>>(
      projWs,
      (m) => (m as { t?: string }).t === 'reveal',
    );
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'end' }));
    const reveal = await revealPromise;
    expect(reveal.leaderboard.length).toBe(6);

    const resetPromise = waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
      ws1,
      (m) => (m as { t?: string; phase?: string }).t === 'snapshot' && (m as { phase?: string }).phase === 'lobby',
    );
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'reset' }));
    const resetSnap = await resetPromise;
    expect(resetSnap.phase).toBe('lobby');
    expect(resetSnap.score).toBe(0);

    ws1.close();
    ws2.close();
    hostWs.close();
    projWs.close();
  });

  it('restores player state and HMAC tokens on --resume', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-pack-resume-'));
    const snapFile = path.join(tmpDir, 'snapshot.json');
    try {
      const auth = new TokenAuthority();
      let room = createRoomState(99, 'RSM2');
      const token0 = auth.sign('p0', 'RSM2');
      room = addPlayerToRoom(room, {
        id: 'p0',
        displayName: 'Alpha',
        token: token0,
        isBot: false,
        nowMs: 0,
      }).state;
      room = startMatch(room);
      room.players.get('p0')!.score = 123;
      await saveRoomSnapshot(snapFile, room, auth.exportSecret());

      running = await startGameServer({ port: 0, hostKey: 'testkey', resumePath: snapFile });
      const ws = new WebSocket(`ws://127.0.0.1:${running.port}/play`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'join', code: 'RSM2', nick: 'Ignored', token: token0 }));
      });
      const snap = await waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
        ws,
        (m) => (m as { t?: string }).t === 'snapshot',
      );
      expect(snap.score).toBe(123);
      ws.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
