import {
  COIN_LINE_SHARE,
  OBSTACLE_SPAWN_RATE,
  SPEED_CURVE,
  TEAM_ORDER,
  type ObstacleKind,
  type TeamId,
} from '@lane-wars/shared';
import { hashSeed, mulberry32 } from './rng.js';

/**
 * Computes runner speed multiplier at a given beat.
 */
export function getSpeedAtBeat(beat: number): number {
  return Math.min(SPEED_CURVE.max, SPEED_CURVE.base + Math.max(0, beat) * SPEED_CURVE.perBeat);
}

/**
 * Deterministically returns the obstacle (or null for clear road) for a given team lane and beat.
 * Beats 0..1 are always clear so players orient themselves when Act I starts.
 */
export function getObstacleAtBeat(seed: number, team: TeamId, beat: number): ObstacleKind | null {
  if (beat < 2) {
    return null;
  }

  const teamIdx = TEAM_ORDER.indexOf(team);
  const rand = mulberry32(hashSeed(seed, teamIdx + 1, beat));
  const spawnRoll = rand();

  // Ramp density moderately across the 3 acts so Ghost hunting has room to breathe.
  const ramp = Math.min(0.12, beat * 0.0014);
  if (spawnRoll >= OBSTACLE_SPAWN_RATE + ramp) {
    return null;
  }

  const kindRoll = rand();
  if (kindRoll < COIN_LINE_SHARE) {
    return 'coin_line';
  }
  return rand() < 0.5 ? 'barrier_jump' : 'overhead_slide';
}
