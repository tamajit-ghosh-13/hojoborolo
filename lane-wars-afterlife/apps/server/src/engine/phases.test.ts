import { BEAT_MS } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { createRng } from './rng.js';
import { addPlayerToRoom, createRoomState, startMatch, stepSimulation } from './phases.js';

describe('phases', () => {
  it('transitions lobby -> act1 -> epilogue and produces reveal bundle', () => {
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

    // Step forward until all runners die (no votes cast) or Act I ends.
    let guard = 0;
    while (room.phase === 'act1' && guard < 200) {
      const tick = stepSimulation(room, BEAT_MS, rng);
      room = tick.state;
      guard += 1;
    }

    expect(room.phase).toBe('epilogue');
    expect(room.revealCache).not.toBeNull();
    expect(room.revealCache!.leaderboard.length).toBe(12);
    expect(room.revealCache!.defectors.length).toBeGreaterThan(0);
  });
});
