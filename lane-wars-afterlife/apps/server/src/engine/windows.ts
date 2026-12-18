import {
  BEAT_MS,
  EYES_LOOKAHEAD_MS,
  GLITCH_BEAT_RATE,
  ORACLE_LOOKAHEAD_BEATS,
  SCOUT_LOOKAHEAD_MS,
  TEAM_ORDER,
  type ObstacleKind,
  type PhaseKind,
  type TeamId,
  type WindowKind,
  type WindowView,
} from '@lane-wars/shared';
import { getObstacleAtBeat } from './road.js';
import { hazardToWindowObstacle, type PendingGhostHazard } from './ghosts.js';
import { hashSeed, mulberry32 } from './rng.js';

function corruptObstacle(
  actual: ObstacleKind | null,
  rand: () => number,
): ObstacleKind | null {
  if (actual === 'barrier_jump') return 'overhead_slide';
  if (actual === 'overhead_slide') return 'barrier_jump';
  if (actual === 'coin_line') return 'barrier_jump';
  return rand() < 0.5 ? 'barrier_jump' : 'overhead_slide';
}

function getEffectiveObstacle(
  seed: number,
  team: TeamId,
  beat: number,
  playerSeedOffset: number,
  isGlitched: boolean,
  ghostHazards?: readonly PendingGhostHazard[],
  elapsedMs = 0,
  beatOffset = 0,
): ObstacleKind | null {
  let actual = getObstacleAtBeat(seed, team, beat);
  if (actual === null && ghostHazards && beatOffset === 0) {
    let incomingGhost: PendingGhostHazard | undefined;
    for (const h of ghostHazards) {
      if (h.lane !== team || h.liveAtMs > elapsedMs + BEAT_MS) continue;
      if (!incomingGhost || h.hazard === 'tram_rush' || (h.hazard === 'tram' && incomingGhost.hazard !== 'tram_rush')) {
        incomingGhost = h;
      }
    }
    if (incomingGhost) {
      actual = hazardToWindowObstacle(incomingGhost.hazard);
    }
  }
  if (!isGlitched) {
    return actual;
  }
  const rand = mulberry32(hashSeed(seed, beat, playerSeedOffset, 991));
  if (rand() >= GLITCH_BEAT_RATE) {
    return actual;
  }
  return corruptObstacle(actual, rand);
}

/**
 * Builds the fog-window payload for a single player at the current beat.
 * Never reveals other lanes' obstacle types or hidden future beats outside the window.
 */
export function buildWindowView(params: {
  seed: number;
  team: TeamId;
  beat: number;
  beatProgress: number;
  phase?: PhaseKind;
  windowKind: WindowKind;
  isDefector: boolean;
  isGlitched: boolean;
  playerSeedOffset: number;
  ghostHazards?: readonly PendingGhostHazard[];
  elapsedMs?: number;
}): WindowView {
  const {
    seed,
    team,
    beat,
    beatProgress,
    phase = 'act1',
    windowKind,
    isDefector,
    isGlitched,
    playerSeedOffset,
    ghostHazards,
    elapsedMs = 0,
  } = params;

  const glitchedFeed = isDefector ? false : isGlitched;
  const remainingThisBeatMs = Math.max(0, Math.round((1 - beatProgress) * BEAT_MS));
  const suddenDeath = phase === 'act3';

  switch (windowKind) {
    case 'eyes': {
      const maxOffset = suddenDeath ? 0 : Math.max(1, Math.floor(EYES_LOOKAHEAD_MS / BEAT_MS));
      const upcoming: Array<{ beatOffset: number; etaMs: number; obstacle: ObstacleKind }> = [];
      for (let offset = 0; offset <= maxOffset; offset += 1) {
        const obs = getEffectiveObstacle(
          seed,
          team,
          beat + offset,
          playerSeedOffset,
          glitchedFeed,
          ghostHazards,
          elapsedMs,
          offset,
        );
        if (obs !== null) {
          upcoming.push({
            beatOffset: offset,
            etaMs: remainingThisBeatMs + offset * BEAT_MS,
            obstacle: obs,
          });
        }
      }
      return { kind: 'eyes', upcoming };
    }

    case 'scout': {
      const maxOffset = suddenDeath ? 1 : Math.max(1, Math.floor(SCOUT_LOOKAHEAD_MS / BEAT_MS));
      const lanes: Record<TeamId, Array<{ beatOffset: number; etaMs: number; hasObstacle: boolean }>> =
        {
          red: [],
          blue: [],
          green: [],
        };

      for (const laneTeam of TEAM_ORDER) {
        for (let offset = 0; offset <= maxOffset; offset += 1) {
          const obs = getEffectiveObstacle(
            seed,
            laneTeam,
            beat + offset,
            playerSeedOffset,
            glitchedFeed && laneTeam === team,
            ghostHazards,
            elapsedMs,
            offset,
          );
          lanes[laneTeam].push({
            beatOffset: offset,
            etaMs: remainingThisBeatMs + offset * BEAT_MS,
            hasObstacle: obs !== null,
          });
        }
      }
      return { kind: 'scout', lanes };
    }

    case 'oracle': {
      for (let offset = 0; offset <= ORACLE_LOOKAHEAD_BEATS; offset += 1) {
        const obs = getEffectiveObstacle(
          seed,
          team,
          beat + offset,
          playerSeedOffset,
          glitchedFeed,
          ghostHazards,
          elapsedMs,
          offset,
        );
        if (obs !== null) {
          return {
            kind: 'oracle',
            next: {
              beatOffset: offset,
              etaMs: remainingThisBeatMs + offset * BEAT_MS,
              obstacle: obs,
            },
          };
        }
      }
      return { kind: 'oracle', next: null };
    }

    case 'blind': {
      const currentObs = getEffectiveObstacle(
        seed,
        team,
        beat,
        playerSeedOffset,
        glitchedFeed,
        ghostHazards,
        elapsedMs,
        0,
      );
      const impactCue =
        currentObs !== null && currentObs !== 'coin_line' && beatProgress >= 0.45;
      return { kind: 'blind', impactCue };
    }

    default: {
      const _exhaustive: never = windowKind;
      return _exhaustive;
    }
  }
}
