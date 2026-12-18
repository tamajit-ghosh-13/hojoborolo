import { TEAM_ORDER, type TeamId } from '@lane-wars/shared';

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
 * Computes evenly spread horizontal slot offsets in [-0.78, 0.78] so individual
 * player models inside a team lane form a readable staggered pack on the projector.
 */
export function assignLaneSlot(teamMemberIndex: number): number {
  const pattern = [0, -0.52, 0.52, -0.26, 0.26, -0.78, 0.78, -0.39, 0.39, -0.65, 0.65, -0.13, 0.13];
  return pattern[teamMemberIndex % pattern.length]!;
}
