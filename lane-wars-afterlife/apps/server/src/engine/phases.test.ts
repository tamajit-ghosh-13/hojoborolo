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
});
