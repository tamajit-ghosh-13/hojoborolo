import {
  DEFECTORS_PER_TEAM,
  DEFECTOR_MIN_TEAM_SIZE,
  DEFECTOR_TEAM_RATIO,
  GLITCH_RATE,
  TEAM_ORDER,
  type RoleKind,
  type TeamId,
  type WindowKind,
} from '@lane-wars/shared';
import type { SeededRng } from './rng.js';

export const WINDOW_KINDS: readonly WindowKind[] = ['eyes', 'scout', 'oracle', 'blind'];

export interface RoleAssignPlayer {
  id: string;
  team: TeamId;
  role: RoleKind;
  wasGlitched: boolean;
  windowKind: WindowKind;
}

/**
 * Picks the team with the fewest players (breaking ties deterministically by TEAM_ORDER)
 * so team sizes stay balanced within ±1 player.
 */
export function pickBalancedTeam(players: ReadonlyArray<{ team: TeamId }>): TeamId {
  const counts: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };
  for (const p of players) {
    counts[p.team] += 1;
  }
  let bestTeam: TeamId = TEAM_ORDER[0];
  let bestCount = counts[bestTeam];
  for (const team of TEAM_ORDER) {
    if (counts[team] < bestCount) {
      bestTeam = team;
      bestCount = counts[team];
    }
  }
  return bestTeam;
}

/**
 * Assigns hidden Defectors (~3 per full team), Glitched feeds (~10% of Crew),
 * and balanced initial fog windows across each team.
 */
export function assignRolesAndWindows<T extends RoleAssignPlayer>(
  players: readonly T[],
  rng: SeededRng,
): T[] {
  const next = players.map((p) => ({ ...p }));

  for (const team of TEAM_ORDER) {
    const teamPlayers = rng.shuffle(next.filter((p) => p.team === team));
    const teamSize = teamPlayers.length;
    if (teamSize === 0) continue;

    const defectorCount =
      teamSize < DEFECTOR_MIN_TEAM_SIZE
        ? 0
        : Math.min(DEFECTORS_PER_TEAM, Math.max(1, Math.round(teamSize * DEFECTOR_TEAM_RATIO)));

    for (let i = 0; i < teamPlayers.length; i += 1) {
      const player = teamPlayers[i]!;
      if (i < defectorCount) {
        player.role = 'defector';
        player.wasGlitched = false;
        // Defectors see true own-lane details so they can sabotage intentionally.
        player.windowKind = i % 2 === 0 ? 'eyes' : 'oracle';
      } else {
        player.role = 'crew';
        player.wasGlitched = false;
        player.windowKind = WINDOW_KINDS[i % WINDOW_KINDS.length]!;
      }
    }

    const crewPlayers = teamPlayers.filter((p) => p.role === 'crew');
    const glitchCount = Math.round(crewPlayers.length * GLITCH_RATE);
    for (let i = 0; i < glitchCount && i < crewPlayers.length; i += 1) {
      crewPlayers[i]!.wasGlitched = true;
    }
  }

  return next;
}

/**
 * Rotates fog windows across living Crew players so nobody is stuck Blind permanently.
 * Defectors keep clear windows (`eyes` or `oracle`) so they always see the true road.
 */
export function rotateWindows<T extends RoleAssignPlayer>(
  players: readonly T[],
  rng: SeededRng,
): T[] {
  return players.map((player) => {
    if (player.role === 'defector') {
      return {
        ...player,
        windowKind: player.windowKind === 'eyes' ? 'oracle' : 'eyes',
      };
    }
    const idx = WINDOW_KINDS.indexOf(player.windowKind);
    const offset = 1 + rng.nextInt(WINDOW_KINDS.length - 1);
    const nextWindow = WINDOW_KINDS[(idx + offset) % WINDOW_KINDS.length]!;
    return {
      ...player,
      windowKind: nextWindow,
    };
  });
}
