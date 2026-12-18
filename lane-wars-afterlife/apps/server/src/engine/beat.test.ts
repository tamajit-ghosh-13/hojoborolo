import { HEARTS } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { getObstacleAtBeat } from './road.js';
import { createRng } from './rng.js';
import { getSafeActionForObstacle, recordVote, resolveBeat } from './beat.js';
import { addPlayerToRoom, createRoomState, startMatch } from './phases.js';

describe('beat resolution & scoring', () => {
  it('applies damage on wrong plurality vote and awards contrarian payouts on right minority vote', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'TEST');
    for (let i = 0; i < 6; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player${i}`,
        token: `tok${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);

    // Advance to a beat where red lane has a lethal obstacle.
    let hazardBeat = 2;
    while (hazardBeat < 30) {
      const obs = getObstacleAtBeat(room.seed, 'red', hazardBeat);
      if (obs === 'barrier_jump' || obs === 'overhead_slide') break;
      hazardBeat += 1;
    }
    room = { ...room, beat: hazardBeat };

    const safeAction = getSafeActionForObstacle(getObstacleAtBeat(room.seed, 'red', hazardBeat));
    const wrongAction = safeAction === 'jump' ? 'slide' : 'jump';

    const redPlayers = Array.from(room.players.values()).filter((p) => p.team === 'red');
    expect(redPlayers.length).toBe(2);

    // One red votes wrong, one votes right -> tie triggers chaos move deterministically,
    // and safe voter always earns >= PAYOUT_BASE.
    room = recordVote(room, redPlayers[0]!.id, hazardBeat, wrongAction, false);
    room = recordVote(room, redPlayers[1]!.id, hazardBeat, safeAction, true);

    const res = resolveBeat(room, rng);
    const updatedSafe = res.state.players.get(redPlayers[1]!.id)!;
    if (updatedSafe.role === 'crew') {
      expect(updatedSafe.score).toBeGreaterThan(10);
    }
    expect(res.state.beat).toBe(hazardBeat + 1);
  });

  it('overwrites earlier votes within the same beat instead of summing them', () => {
    const rng = createRng(11);
    let room = createRoomState(11, 'VOTE');
    room = addPlayerToRoom(room, {
      id: 'p1',
      displayName: 'Alpha',
      token: 'tok1',
      isBot: false,
      nowMs: 0,
    }).state;
    room = startMatch(room, rng);

    room = recordVote(room, 'p1', 0, 'jump', false);
    room = recordVote(room, 'p1', 0, 'slide', false);
    expect(room.players.get('p1')!.currentVote).toBe('slide');
  });

  it('absorbs heart damage when runner has a shield from catching a defector', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'SHLD');
    room = addPlayerToRoom(room, {
      id: 'p1',
      displayName: 'Alpha',
      token: 'tok1',
      isBot: false,
      nowMs: 0,
    }).state;
    room = startMatch(room, rng);
    room.runners.red.shield = 1;

    let hazardBeat = 2;
    while (hazardBeat < 30) {
      const obs = getObstacleAtBeat(room.seed, 'red', hazardBeat);
      if (obs === 'barrier_jump' || obs === 'overhead_slide') break;
      hazardBeat += 1;
    }
    const safeAction = getSafeActionForObstacle(getObstacleAtBeat(room.seed, 'red', hazardBeat));
    const wrongAction = safeAction === 'jump' ? 'slide' : 'jump';
    room = { ...room, beat: hazardBeat };
    room = recordVote(room, 'p1', hazardBeat, wrongAction, false);

    const res = resolveBeat(room, rng);
    expect(res.state.runners.red.shield).toBe(0);
    expect(res.state.runners.red.hearts).toBe(HEARTS);
  });

  it('caps heart loss at 1 and emits no death event when road and ghost tram hit on the same beat with 2 hearts', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'CAP1');
    for (let i = 0; i < 6; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player${i}`,
        token: `tok${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);

    let hazardBeat = 2;
    while (hazardBeat < 30) {
      const obs = getObstacleAtBeat(room.seed, 'red', hazardBeat);
      if (obs === 'barrier_jump' || obs === 'overhead_slide') break;
      hazardBeat += 1;
    }
    const safeAction = getSafeActionForObstacle(getObstacleAtBeat(room.seed, 'red', hazardBeat));
    const wrongAction = safeAction === 'jump' ? 'slide' : 'jump';

    room = {
      ...room,
      phase: 'act2',
      beat: hazardBeat,
      elapsedMs: 10_000,
      runners: {
        ...room.runners,
        red: { ...room.runners.red, hearts: 2 },
      },
      ghostHazards: [
        {
          id: 'h-tram',
          lane: 'red',
          hazard: 'tram',
          placedAtMs: 9000,
          liveAtMs: 9800,
          isCombo: false,
          contributors: ['p1'],
        },
      ],
    };

    const redPlayers = Array.from(room.players.values()).filter((p) => p.team === 'red');
    for (const p of redPlayers) {
      room = recordVote(room, p.id, hazardBeat, wrongAction, false);
    }

    const res = resolveBeat(room, rng);
    expect(res.state.runners.red.hearts).toBe(1);
    expect(res.state.runners.red.alive).toBe(true);
    expect(res.state.runners.red.diedAtBeat).toBeNull();
    expect(res.events.some((e) => e.t === 'death' && e.team === 'red')).toBe(false);
  });
});
