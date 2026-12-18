import {
  COMBO_BONUS_POINTS,
  FREE_GHOST_BONUS,
  GHOST_MULTIPLIER,
  HAUNT_DAMAGE_POINTS,
  HAUNT_TELEGRAPH_MS,
  HAUNT_WASTE_PENALTY,
  REVIVAL_COST,
} from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { placeGhostHazard, resolveLiveGhostHazards } from './ghosts.js';
import { addPlayerToRoom, createRoomState, startMatch, type PlayerState, type TeamRunnerState } from './phases.js';
import { createRng } from './rng.js';

describe('ghosts', () => {
  it('rejects dead lanes and enforces 0.8 s telegraph before going live', () => {
    const rng = createRng(42);
    let room = createRoomState(42, 'GHST');
    for (let i = 0; i < 6; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Ghost${i}`,
        token: `t${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    room = {
      ...room,
      phase: 'act2',
      elapsedMs: 10_000,
      runners: {
        ...room.runners,
        red: { ...room.runners.red, alive: false, hearts: 0 },
      },
    };

    const redGhost = Array.from(room.players.values()).find((p) => p.team === 'red')!;
    expect(placeGhostHazard(room, redGhost.id, 'red', 'pothole').ok).toBe(false);

    const okRes = placeGhostHazard(room, redGhost.id, 'blue', 'pothole');
    expect(okRes.ok).toBe(true);
    expect(okRes.placedHazard!.liveAtMs).toBe(10_000 + HAUNT_TELEGRAPH_MS);
  });

  it('merges 5+ ghosts within COMBO_WINDOW_MS into Tram Rush and awards Ghost multiplier', () => {
    const rng = createRng(10);
    let room = createRoomState(10, 'CMBO');
    for (let i = 0; i < 18; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `P${i}`,
        token: `t${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    room = {
      ...room,
      phase: 'act2',
      elapsedMs: 20_000,
      runners: {
        ...room.runners,
        red: { ...room.runners.red, alive: false, hearts: 0 },
      },
    };

    const redGhosts = Array.from(room.players.values()).filter((p) => p.team === 'red');
    expect(redGhosts.length).toBeGreaterThanOrEqual(5);

    let lastRes;
    for (let i = 0; i < 5; i += 1) {
      lastRes = placeGhostHazard(room, redGhosts[i]!.id, 'blue', 'banana');
      expect(lastRes.ok).toBe(true);
      room = lastRes.state;
    }

    expect(lastRes!.comboTriggered).toBeDefined();
    expect(lastRes!.comboTriggered!.contributors).toBe(5);
    expect(room.ghostHazards.some((h) => h.hazard === 'tram_rush' && h.isCombo)).toBe(true);
    expect(room.players.get(redGhosts[0]!.id)!.hauntPoints).toBe(
      Math.round(COMBO_BONUS_POINTS * GHOST_MULTIPLIER),
    );
  });

  it('applies Free Ghost x2 bonus, waste penalty, and Legion Revival at REVIVAL_COST', () => {
    const rng = createRng(99);
    let room = createRoomState(99, 'REVV');
    for (let i = 0; i < 6; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `P${i}`,
        token: `t${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    const redPlayers = Array.from(room.players.values()).filter((p) => p.team === 'red');
    const freeGhost = redPlayers[0]!;
    const legionGhost = redPlayers[1]!;

    freeGhost.isFreeGhost = true;
    freeGhost.ejectedAtMs = 5_000;
    freeGhost.spookEnergy = 100;
    legionGhost.spookEnergy = 100;

    room = {
      ...room,
      phase: 'act2',
      elapsedMs: 12_000,
      runners: {
        ...room.runners,
        red: {
          ...room.runners.red,
          alive: false,
          hearts: 0,
          legionHauntPoints: REVIVAL_COST - 10,
        },
      },
    };

    // Free Ghost hits blue lane with lethal tram -> earns 2x damage points.
    room = placeGhostHazard(room, freeGhost.id, 'blue', 'tram').state;
    // Legion Ghost places tram on blue -> hits -> pushes legionHauntPoints over REVIVAL_COST.
    room = placeGhostHazard(room, legionGhost.id, 'blue', 'tram').state;
    room = { ...room, elapsedMs: 13_000 };

    const nextPlayers = new Map<string, PlayerState>();
    for (const [id, p] of room.players) nextPlayers.set(id, { ...p });
    const nextRunners: Record<'red' | 'blue' | 'green', TeamRunnerState> = {
      red: { ...room.runners.red },
      blue: { ...room.runners.blue },
      green: { ...room.runners.green },
    };

    const resolved = resolveLiveGhostHazards(room, 'blue', 'hold', false, nextPlayers, nextRunners);
    expect(nextPlayers.get(freeGhost.id)!.hauntPoints).toBe(
      Math.round(HAUNT_DAMAGE_POINTS * FREE_GHOST_BONUS),
    );
    expect(resolved.resolution.revivedTeams).toContain('red');
    expect(nextRunners.red.alive).toBe(true);
    expect(nextRunners.red.hearts).toBe(1);

    // Waste penalty check when countered cleanly.
    room = { ...room, players: nextPlayers, runners: nextRunners, ghostHazards: resolved.remainingHazards };
    const beforePts = room.players.get(freeGhost.id)!.hauntPoints;
    const placed = placeGhostHazard(room, freeGhost.id, 'green', 'banana').state;
    const afterTime = { ...placed, elapsedMs: 14_500 };
    const np2 = new Map<string, PlayerState>();
    for (const [id, p] of afterTime.players) np2.set(id, { ...p });
    const nr2 = {
      red: { ...afterTime.runners.red },
      blue: { ...afterTime.runners.blue },
      green: { ...afterTime.runners.green },
    };
    resolveLiveGhostHazards(afterTime, 'green', 'jump', false, np2, nr2);
    expect(np2.get(freeGhost.id)!.hauntPoints).toBe(beforePts - HAUNT_WASTE_PENALTY);
  });
});
