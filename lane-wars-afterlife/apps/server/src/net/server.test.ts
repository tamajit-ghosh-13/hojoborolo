import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ServerPlayMessage, ServerProjectorMessage } from '@lane-wars/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { openAudit, recordAuditVote } from '../engine/audit.js';
import { addPlayerToRoom, createRoomState, startMatch } from '../engine/phases.js';
import { createRng } from '../engine/rng.js';
import { TokenAuthority } from './auth.js';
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

describe('WebSocket end-to-end vertical slice', () => {
  let running: RunningGameServer | null = null;

  afterEach(async () => {
    if (running) {
      await running.close();
      running = null;
    }
  });

  it('runs a multi-client match with reconnect and clean projector/phone isolation', async () => {
    running = await startGameServer({ port: 0, seed: 123, hostKey: 'testkey' });
    const baseWs = `ws://127.0.0.1:${running.port}`;

    const hostWs = new WebSocket(`${baseWs}/host?key=testkey`);
    await waitForMessage(hostWs, (m) => (m as { t?: string }).t === 'host_state');

    const projWs = new WebSocket(`${baseWs}/projector`);
    const firstFrame = await waitForMessage<Extract<ServerProjectorMessage, { t: 'frame' }>>(
      projWs,
      (m) => (m as { t?: string }).t === 'frame',
    );
    expect(firstFrame.phase).toBe('lobby');

    const phoneSockets: WebSocket[] = [];
    let firstPhoneToken = '';
    for (let i = 0; i < 12; i += 1) {
      const ws = new WebSocket(`${baseWs}/play`);
      phoneSockets.push(ws);
      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'join', code: running!.roomCode, nick: `Student${i}` }));
      });
      const welcome = await waitForMessage<Extract<ServerPlayMessage, { t: 'welcome' }>>(
        ws,
        (m) => (m as { t?: string }).t === 'welcome',
      );
      if (i === 0) firstPhoneToken = welcome.token;
    }

    // Test token reconnect for player 0.
    phoneSockets[0]!.close();
    const reconnected = new WebSocket(`${baseWs}/play`);
    phoneSockets[0] = reconnected;
    reconnected.on('open', () => {
      reconnected.send(
        JSON.stringify({ t: 'join', code: running!.roomCode, nick: 'Ignored', token: firstPhoneToken }),
      );
    });
    const reWelcome = await waitForMessage<Extract<ServerPlayMessage, { t: 'welcome' }>>(
      reconnected,
      (m) => (m as { t?: string }).t === 'welcome',
    );
    expect(reWelcome.displayName).toBe('Student0');

    // Start match via host.
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'start' }));
    const act1Snap = await waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
      reconnected,
      (m) => (m as { t?: string; phase?: string }).t === 'snapshot' && (m as { phase?: string }).phase === 'act1',
    );
    expect(act1Snap.phase).toBe('act1');

    // Vote on beat 0 and confirm ack.
    reconnected.send(JSON.stringify({ t: 'vote', beat: act1Snap.beat, action: 'jump', double: false }));
    const votedSnap = await waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
      reconnected,
      (m) => (m as { t?: string; myVote?: string | null }).t === 'snapshot' && (m as { myVote?: string | null }).myVote === 'jump',
    );
    expect(votedSnap.myVote).toBe('jump');

    // Force an audit via host and verify audit_open + audit_vote ack.
    const auditOpenPromise = waitForMessage<Extract<ServerPlayMessage, { t: 'audit_open' }>>(
      reconnected,
      (m) => (m as { t?: string }).t === 'audit_open',
    );
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'force_audit' }));
    const auditOpen = await auditOpenPromise;
    expect(auditOpen.candidates.length).toBeGreaterThan(0);

    const auditSnapPromise = waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
      reconnected,
      (m) =>
        (m as { t?: string; activeAudit?: { myTargetId?: string | null } | null }).t === 'snapshot' &&
        (m as { activeAudit?: { myTargetId?: string | null } | null }).activeAudit?.myTargetId === 'skip',
    );
    reconnected.send(JSON.stringify({ t: 'audit_vote', auditId: auditOpen.auditId, targetId: null }));
    const auditSnap = await auditSnapPromise;
    expect(auditSnap.activeAudit?.myTargetId).toBe('skip');

    // End match via host -> phone gets end, projector gets reveal.
    const endPromise = waitForMessage<Extract<ServerPlayMessage, { t: 'end' }>>(
      reconnected,
      (m) => (m as { t?: string }).t === 'end',
    );
    const revealPromise = waitForMessage<Extract<ServerProjectorMessage, { t: 'reveal' }>>(
      projWs,
      (m) => (m as { t?: string }).t === 'reveal',
    );
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'end' }));

    const [endMsg, revealMsg] = await Promise.all([endPromise, revealPromise]);
    expect(endMsg.totalPlayers).toBe(12);
    expect(revealMsg.leaderboard.length).toBeGreaterThan(0);

    // Host reset returns all connected seats to lobby for round 2.
    const lobbyResetPromise = waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
      reconnected,
      (m) => (m as { t?: string; phase?: string }).t === 'snapshot' && (m as { phase?: string }).phase === 'lobby',
    );
    hostWs.send(JSON.stringify({ t: 'host_cmd', cmd: 'reset' }));
    const resetSnap = await lobbyResetPromise;
    expect(resetSnap.phase).toBe('lobby');
    expect(resetSnap.score).toBe(0);

    for (const s of phoneSockets) s.close();
    hostWs.close();
    projWs.close();
  });

  it('restores activeAudit.votes Map and HMAC tokens seamlessly on --resume', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-resume-'));
    const snapFile = path.join(tmpDir, 'snapshot.json');
    try {
      const auth = new TokenAuthority();
      const rng = createRng(99);
      let room = createRoomState(99, 'RSM1');
      const token0 = auth.sign('p0', 'RSM1');
      room = addPlayerToRoom(room, {
        id: 'p0',
        displayName: 'Alpha',
        token: token0,
        isBot: false,
        nowMs: 0,
      }).state;
      room = addPlayerToRoom(room, {
        id: 'p1',
        displayName: 'Beta',
        token: auth.sign('p1', 'RSM1'),
        isBot: false,
        nowMs: 0,
      }).state;
      room = addPlayerToRoom(room, {
        id: 'p2',
        displayName: 'Gamma',
        token: auth.sign('p2', 'RSM1'),
        isBot: false,
        nowMs: 0,
      }).state;
      room = addPlayerToRoom(room, {
        id: 'p3',
        displayName: 'Delta',
        token: auth.sign('p3', 'RSM1'),
        isBot: false,
        nowMs: 0,
      }).state;
      room = startMatch(room, rng);
      room = { ...room, phase: 'act2' };
      room = openAudit(room);
      const p0Team = room.players.get('p0')!.team;
      const teammate = Array.from(room.players.values()).find((p) => p.team === p0Team && p.id !== 'p0')!;
      room = recordAuditVote(room, 'p0', room.activeAudit!.auditId, teammate.id);

      await saveRoomSnapshot(snapFile, room, auth.exportSecret());

      running = await startGameServer({ port: 0, hostKey: 'testkey', resumePath: snapFile });
      expect(running.roomCode).toBe('RSM1');

      const ws = new WebSocket(`ws://127.0.0.1:${running.port}/play`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'join', code: 'RSM1', nick: 'Ignored', token: token0 }));
      });

      const snap = await waitForMessage<Extract<ServerPlayMessage, { t: 'snapshot' }>>(
        ws,
        (m) => (m as { t?: string }).t === 'snapshot',
      );
      expect(snap.activeAudit?.myTargetId).toBe(teammate.id);
      ws.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
