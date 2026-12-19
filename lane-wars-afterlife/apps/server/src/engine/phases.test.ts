import { MAX_MATCH_DURATION_S } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { addPlayerToRoom, createRoomState, resetRoomForNewMatch, startMatch, stepSimulation } from './phases.js';

describe('phases & last-lane-standing', () => {
  it('ends the match and crowns the last lane with a living player standing', () => {
    let room = createRoomState(42, 'LAST');
    room = addPlayerToRoom(room, {
      id: 'r1',
      displayName: 'RedHero',
      token: 'tr',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = addPlayerToRoom(room, {
      id: 'b1',
      displayName: 'BlueDown',
      token: 'tb',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'blue',
    }).state;
    room = startMatch(room);
    room.players.get('b1')!.alive = false;
    room.players.get('b1')!.hearts = 0;

    const tick = stepSimulation(room, 50);
    expect(tick.matchEnded).toBe(true);
    expect(tick.state.phase).toBe('epilogue');
    expect(tick.state.revealCache?.winningTeam).toBe('red');
    expect(tick.state.revealCache?.lastSurvivor?.displayName).toBe('RedHero');

    const reset = resetRoomForNewMatch(tick.state, 999);
    expect(reset.phase).toBe('lobby');
    expect(reset.players.get('b1')!.alive).toBe(true);
    expect(reset.players.get('r1')!.score).toBe(0);
  });

  it('ends the match at 120 seconds and crowns the surviving player with the highest points', () => {
    let room = createRoomState(77, 'TIME');
    room = addPlayerToRoom(room, {
      id: 'dead-high',
      displayName: 'DeadGhost',
      token: 't1',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'green',
    }).state;
    room = addPlayerToRoom(room, {
      id: 'red-low',
      displayName: 'RedLow',
      token: 't2',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = addPlayerToRoom(room, {
      id: 'blue-high',
      displayName: 'BlueChamp',
      token: 't3',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'blue',
    }).state;
    room = startMatch(room);

    room.players.get('dead-high')!.alive = false;
    room.players.get('dead-high')!.hearts = 0;
    room.players.get('dead-high')!.score = 9999;
    room.players.get('red-low')!.score = 220;
    room.players.get('blue-high')!.score = 540;
    room = { ...room, elapsedMs: MAX_MATCH_DURATION_S * 1000 - 10 };

    const tick = stepSimulation(room, 20);
    expect(tick.matchEnded).toBe(true);
    expect(tick.state.phase).toBe('epilogue');
    expect(tick.state.revealCache?.lastSurvivor?.displayName).toBe('BlueChamp');
    expect(tick.state.revealCache?.winningTeam).toBe('blue');
    expect(tick.state.revealCache?.leaderboard[0]?.displayName).toBe('BlueChamp');
  });
});
