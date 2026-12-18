import { HEARTS } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { getSafeActionForObstacle, recordPlayerAction, resolveBeat } from './beat.js';
import { addPlayerToRoom, createRoomState, startMatch } from './phases.js';
import { getObstacleAtBeat } from './road.js';

describe('individual beat resolution', () => {
  it('judges each player independently within the same team lane', () => {
    let room = createRoomState(42, 'PACK');
    room = addPlayerToRoom(room, {
      id: 'p1',
      displayName: 'Alpha',
      token: 't1',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = addPlayerToRoom(room, {
      id: 'p2',
      displayName: 'Beta',
      token: 't2',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = startMatch(room);

    let hazardBeat = 2;
    while (hazardBeat < 30) {
      const obs = getObstacleAtBeat(room.seed, 'red', hazardBeat);
      if (obs === 'barrier_jump' || obs === 'overhead_slide') break;
      hazardBeat += 1;
    }
    const safeAction = getSafeActionForObstacle(getObstacleAtBeat(room.seed, 'red', hazardBeat));
    const wrongAction = safeAction === 'jump' ? 'slide' : 'jump';

    room = { ...room, beat: hazardBeat };
    room = recordPlayerAction(room, 'p1', hazardBeat, safeAction);
    room = recordPlayerAction(room, 'p2', hazardBeat, wrongAction);

    const res = resolveBeat(room);
    const p1 = res.state.players.get('p1')!;
    const p2 = res.state.players.get('p2')!;
    expect(p1.hearts).toBe(HEARTS);
    expect(p1.score).toBeGreaterThan(p2.score);
    expect(p2.hearts).toBe(HEARTS - 1);
  });

  it('caps heart loss at 1 per player when road obstacle and ghost tram hit on same beat', () => {
    let room = createRoomState(42, 'CAP1');
    room = addPlayerToRoom(room, {
      id: 'p1',
      displayName: 'Alpha',
      token: 't1',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = startMatch(room);

    let hazardBeat = 2;
    while (hazardBeat < 30) {
      const obs = getObstacleAtBeat(room.seed, 'red', hazardBeat);
      if (obs === 'barrier_jump' || obs === 'overhead_slide') break;
      hazardBeat += 1;
    }
    const safeAction = getSafeActionForObstacle(getObstacleAtBeat(room.seed, 'red', hazardBeat));
    const wrongAction = safeAction === 'jump' ? 'slide' : 'jump';

    const p1 = room.players.get('p1')!;
    p1.hearts = 2;
    room = {
      ...room,
      beat: hazardBeat,
      elapsedMs: 10_000,
      ghostHazards: [
        {
          id: 'h-tram',
          lane: 'red',
          hazard: 'tram',
          placedAtMs: 9000,
          liveAtMs: 9800,
          isCombo: false,
          contributors: ['g1'],
        },
      ],
    };
    room = recordPlayerAction(room, 'p1', hazardBeat, wrongAction);

    const res = resolveBeat(room);
    expect(res.state.players.get('p1')!.hearts).toBe(1);
    expect(res.state.players.get('p1')!.alive).toBe(true);
    expect(res.events.some((e) => e.t === 'death')).toBe(false);
  });
});
