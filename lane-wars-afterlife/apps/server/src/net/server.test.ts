import type { ServerPlayMessage, ServerProjectorMessage } from '@lane-wars/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { startGameServer, type RunningGameServer } from './server.js';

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

    for (const s of phoneSockets) s.close();
    hostWs.close();
    projWs.close();
  });
});
