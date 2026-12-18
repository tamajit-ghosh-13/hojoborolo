import { ACT_I_DURATION_S, BEAT_MS, THE_DROP_DURATION_S } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { createRng } from './rng.js';
import {
  addPlayerToRoom,
  createRoomState,
  skipCurrentAct,
  startMatch,
  stepSimulation,
} from './phases.js';

describe('phases', () => {
  it('transitions lobby -> act1 -> the_drop -> act2 -> act3 -> epilogue', () => {
    const rng = createRng(100);
    let room = createRoomState(100, 'ABCD');
    for (let i = 0; i < 12; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Runner${i}`,
        token: `t${i}`,
        isBot: true,
        nowMs: 0,
      }).state;
    }

    room = startMatch(room, rng);
    expect(room.phase).toBe('act1');

    // Late joiners during Act I are strictly Crew, never Defector.
    const late = addPlayerToRoom(room, {
      id: 'late1',
      displayName: 'LateJoiner',
      token: 'tl1',
      isBot: false,
      nowMs: 5000,
    });
    expect(late.player.role).toBe('crew');
    expect(late.player.wasGlitched).toBe(false);
    room = late.state;

    room = skipCurrentAct(room);
    expect(room.phase).toBe('the_drop');

    // Advance past The Drop duration -> transitions into Act II and opens first Audit.
    const afterDrop = stepSimulation(room, THE_DROP_DURATION_S * 1000, rng);
    expect(afterDrop.state.phase).toBe('act2');
    expect(afterDrop.auditOpened).toBe(true);
    expect(afterDrop.state.activeAudit).not.toBeNull();

    room = skipCurrentAct(afterDrop.state);
    expect(room.phase).toBe('act3');

    room = skipCurrentAct(room);
    expect(room.phase).toBe('epilogue');
    expect(room.revealCache).not.toBeNull();
    expect(room.revealCache!.leaderboard.length).toBe(13);
    expect(room.revealCache!.defectors.length).toBeGreaterThan(0);
  });

  it('transitions act1 -> the_drop automatically after ACT_I_DURATION_S', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'AUTO');
    room = addPlayerToRoom(room, {
      id: 'p1',
      displayName: 'Solo',
      token: 't1',
      isBot: false,
      nowMs: 0,
    }).state;
    room = startMatch(room, rng);
    // Give shield/hearts high enough to survive to ACT_I_DURATION_S.
    room.runners.red.hearts = 200;
    const steps = Math.ceil((ACT_I_DURATION_S * 1000) / BEAT_MS);
    for (let i = 0; i < steps && room.phase === 'act1'; i += 1) {
      room = stepSimulation(room, BEAT_MS, rng).state;
    }
    expect(room.phase).toBe('the_drop');
  });
});
