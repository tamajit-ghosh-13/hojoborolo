import {
  COMBO_BONUS_POINTS,
  GHOST_MULTIPLIER,
  HAUNT_TELEGRAPH_MS,
  ORB_COOLDOWN_SHAVE_MS,
  ORB_SPOOK_GAIN,
  REVIVAL_COST,
} from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import {
  harvestSoulOrb,
  isImpossibleFork,
  placeGhostHazard,
  tryTriggerLegionRevivals,
} from './ghosts.js';
import { addPlayerToRoom, createRoomState, startMatch } from './phases.js';

describe('ghosts', () => {
  it('enforces 0.8 s telegraph and triggers 5+ ghost Tram Rush combos', () => {
    let room = createRoomState(10, 'CMBO');
    for (let i = 0; i < 6; i += 1) {
      room = addPlayerToRoom(room, {
        id: `g${i}`,
        displayName: `Ghost${i}`,
        token: `tg${i}`,
        isBot: false,
        nowMs: 0,
        preferredTeam: 'red',
      }).state;
    }
    room = addPlayerToRoom(room, {
      id: 'runner',
      displayName: 'BlueRun',
      token: 'tr',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'blue',
    }).state;
    room = startMatch(room);
    room = { ...room, phase: 'act2', elapsedMs: 10_000 };

    for (let i = 0; i < 5; i += 1) {
      const p = room.players.get(`g${i}`)!;
      p.alive = false;
      p.hearts = 0;
      p.diedAtBeat = i;
      p.spookEnergy = 100;
    }

    let lastRes;
    for (let i = 0; i < 5; i += 1) {
      lastRes = placeGhostHazard(room, `g${i}`, 'blue', 'banana');
      expect(lastRes.ok).toBe(true);
      expect(lastRes.placedHazard!.liveAtMs).toBe(10_000 + HAUNT_TELEGRAPH_MS);
      room = lastRes.state;
    }

    expect(lastRes!.comboTriggered?.contributors).toBe(5);
    expect(room.ghostHazards.some((h) => h.hazard === 'tram_rush' && h.isCombo)).toBe(true);
    expect(room.players.get('g0')!.hauntPoints).toBe(
      Math.round(COMBO_BONUS_POINTS * GHOST_MULTIPLIER),
    );
  });

  it('revives the earliest fallen teammate once Legion points reach REVIVAL_COST', () => {
    let room = createRoomState(99, 'REVV');
    room = addPlayerToRoom(room, {
      id: 'a',
      displayName: 'FirstDown',
      token: 't1',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = addPlayerToRoom(room, {
      id: 'b',
      displayName: 'SecondDown',
      token: 't2',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = startMatch(room);

    room.players.get('a')!.alive = false;
    room.players.get('a')!.hearts = 0;
    room.players.get('a')!.diedAtBeat = 3;
    room.players.get('b')!.alive = false;
    room.players.get('b')!.hearts = 0;
    room.players.get('b')!.diedAtBeat = 7;
    room.teams.red.legionHauntPoints = REVIVAL_COST;

    const rev = tryTriggerLegionRevivals(room.teams, room.players, 10);
    expect(rev.revivals.length).toBe(1);
    expect(rev.revivals[0]!.playerId).toBe('a');
    expect(room.players.get('a')!.alive).toBe(true);
    expect(room.players.get('a')!.hearts).toBe(1);
    expect(room.players.get('b')!.alive).toBe(false);
    expect(room.teams.red.revivedOnce).toBe(true);
  });

  it('revives the top-haunting Ghost when hauntPoints differ and supports Soul Orb harvest + Impossible Forks', () => {
    let room = createRoomState(101, 'FORK');
    room = addPlayerToRoom(room, {
      id: 'a',
      displayName: 'PassiveGhost',
      token: 't1',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = addPlayerToRoom(room, {
      id: 'b',
      displayName: 'TopHaunter',
      token: 't2',
      isBot: false,
      nowMs: 0,
      preferredTeam: 'red',
    }).state;
    room = startMatch(room);
    room = { ...room, phase: 'act2', elapsedMs: 6000 };

    room.players.get('a')!.alive = false;
    room.players.get('a')!.diedAtBeat = 2;
    room.players.get('a')!.hauntPoints = 10;
    room.players.get('b')!.alive = false;
    room.players.get('b')!.diedAtBeat = 8;
    room.players.get('b')!.hauntPoints = 140;
    room.players.get('b')!.spookEnergy = 30;
    room.players.get('b')!.hazardCooldownsUntil.tram = 9000;

    const orb1 = harvestSoulOrb(room, 'b');
    expect(orb1.ok).toBe(true);
    expect(orb1.state.players.get('b')!.spookEnergy).toBe(30 + ORB_SPOOK_GAIN);
    expect(orb1.state.players.get('b')!.hazardCooldownsUntil.tram).toBe(9000 - ORB_COOLDOWN_SHAVE_MS);
    // Cooldown blocks immediate second orb tap
    expect(harvestSoulOrb(orb1.state, 'b').ok).toBe(false);

    room.teams.red.legionHauntPoints = REVIVAL_COST;
    const rev = tryTriggerLegionRevivals(room.teams, room.players, 12);
    expect(rev.revivals[0]!.playerId).toBe('b');

    expect(isImpossibleFork('barrier_jump', 'dhaka')).toBe(true);
    expect(isImpossibleFork('overhead_slide', 'pothole')).toBe(true);
    expect(isImpossibleFork('barrier_jump', 'pothole')).toBe(false);
  });
});
