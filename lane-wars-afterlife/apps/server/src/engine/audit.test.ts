import { AUDIT_ACCUSE_BONUS, DEFECTOR_EJECT_PENALTY } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { openAudit, recordAuditVote, resolveAudit } from './audit.js';
import { addPlayerToRoom, createRoomState, removePlayerFromRoom, startMatch } from './phases.js';
import { createRng } from './rng.js';

describe('audit', () => {
  it('ejects a defector, grants +1 shield, penalizes defector, and rewards accusers', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'AUD1');
    for (let i = 0; i < 12; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player${i}`,
        token: `tok${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    room = { ...room, phase: 'act2' };
    room = openAudit(room);

    const redDefector = Array.from(room.players.values()).find(
      (p) => p.team === 'red' && p.role === 'defector',
    )!;
    const redCrew = Array.from(room.players.values()).filter(
      (p) => p.team === 'red' && p.role === 'crew',
    );
    redDefector.score = 100;

    for (const accuser of redCrew) {
      room = recordAuditVote(room, accuser.id, room.activeAudit!.auditId, redDefector.id);
    }

    const res = resolveAudit(room);
    const redOut = res.outcomes.find((o) => o.team === 'red')!;
    expect(redOut.ejectedId).toBe(redDefector.id);
    expect(redOut.wasDefector).toBe(true);
    expect(redOut.shieldGranted).toBe(true);
    expect(res.state.runners.red.shield).toBe(1);
    expect(res.state.players.get(redDefector.id)!.isFreeGhost).toBe(true);
    expect(res.state.players.get(redDefector.id)!.score).toBe(100 - DEFECTOR_EJECT_PENALTY);
    expect(res.state.players.get(redCrew[0]!.id)!.score).toBe(AUDIT_ACCUSE_BONUS);
  });

  it('applies Distrust debuff and Free Ghost marker when ejecting an innocent player', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'AUD2');
    for (let i = 0; i < 12; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player${i}`,
        token: `tok${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    room = { ...room, phase: 'act2', elapsedMs: 10_000 };
    room = openAudit(room);

    const blueCrew = Array.from(room.players.values()).filter(
      (p) => p.team === 'blue' && p.role === 'crew',
    );
    const innocentTarget = blueCrew[0]!;
    for (const voter of blueCrew.slice(1)) {
      room = recordAuditVote(room, voter.id, room.activeAudit!.auditId, innocentTarget.id);
    }

    const res = resolveAudit(room);
    const blueOut = res.outcomes.find((o) => o.team === 'blue')!;
    expect(blueOut.wasDefector).toBe(false);
    expect(blueOut.distrusted).toBe(true);
    expect(res.state.runners.blue.distrustUntilMs).toBeGreaterThan(10_000);
    expect(res.state.players.get(innocentTarget.id)!.isFreeGhost).toBe(true);
  });

  it('skips ejection when skip votes tie or beat accusations', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'AUD3');
    for (let i = 0; i < 9; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player${i}`,
        token: `tok${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    room = { ...room, phase: 'act2' };
    room = openAudit(room);

    const greenPlayers = Array.from(room.players.values()).filter((p) => p.team === 'green');
    room = recordAuditVote(room, greenPlayers[0]!.id, room.activeAudit!.auditId, greenPlayers[1]!.id);
    room = recordAuditVote(room, greenPlayers[1]!.id, room.activeAudit!.auditId, null);
    room = recordAuditVote(room, greenPlayers[2]!.id, room.activeAudit!.auditId, null);

    const res = resolveAudit(room);
    const greenOut = res.outcomes.find((o) => o.team === 'green')!;
    expect(greenOut.ejectedId).toBeNull();
  });

  it('purges kicked candidate votes cleanly and still emits team outcome', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'AUD4');
    for (let i = 0; i < 9; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player${i}`,
        token: `tok${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    room = { ...room, phase: 'act2' };
    room = openAudit(room);

    const redPlayers = Array.from(room.players.values()).filter((p) => p.team === 'red');
    room = recordAuditVote(room, redPlayers[0]!.id, room.activeAudit!.auditId, redPlayers[1]!.id);
    room = removePlayerFromRoom(room, redPlayers[1]!.id);

    const res = resolveAudit(room);
    const redOut = res.outcomes.find((o) => o.team === 'red');
    expect(redOut).toBeDefined();
    expect(redOut!.ejectedId).toBeNull();
  });
});
