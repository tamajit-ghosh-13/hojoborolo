import {
  BEAT_MS,
  DASH_CHARGES_MAX,
  DASH_REGEN_BEATS,
  DISTRUST_VOTE_DELAY_MS,
  HEARTS,
  PAYOUT_CAP,
  TEAM_ORDER,
  type ActionType,
  type ObstacleKind,
  type RunnerAnimState,
  type TeamId,
} from '@lane-wars/shared';
import { getObstacleAtBeat, getSpeedAtBeat } from './road.js';
import type { SeededRng } from './rng.js';
import type { GameEvent, PlayerState, RoomState, TeamRunnerState } from './phases.js';
import { resolveLiveGhostHazards, type PendingGhostHazard } from './ghosts.js';
import { scoreCrewBeat, scoreDefectorBeat } from './scoring.js';

export const ACTIONS: readonly ActionType[] = ['jump', 'slide', 'hold', 'dash', 'collect'];

export interface BeatPlayerOutcome {
  playerId: string;
  scoreDelta: number;
  action: ActionType;
  safeAction: ActionType;
  damage: number;
  chaos: boolean;
}

export interface BeatResolutionResult {
  state: RoomState;
  events: GameEvent[];
  playerOutcomes: BeatPlayerOutcome[];
  revivedTeams: TeamId[];
}

export function getSafeActionForObstacle(obstacle: ObstacleKind | null): ActionType {
  switch (obstacle) {
    case 'barrier_jump':
      return 'jump';
    case 'overhead_slide':
      return 'slide';
    case 'coin_line':
      return 'collect';
    case null:
      return 'hold';
    default: {
      const _exhaustive: never = obstacle;
      return _exhaustive;
    }
  }
}

export function isActionSafeForObstacle(
  action: ActionType,
  obstacle: ObstacleKind | null,
  dashCharges: number,
): boolean {
  if (obstacle === null || obstacle === 'coin_line') {
    return true;
  }
  if (action === 'dash' && dashCharges > 0) {
    return true;
  }
  if (obstacle === 'barrier_jump') {
    return action === 'jump';
  }
  if (obstacle === 'overhead_slide') {
    return action === 'slide';
  }
  return false;
}

function actionToAnimState(action: ActionType, damaged: boolean, alive: boolean): RunnerAnimState {
  if (!alive) return 'dead';
  if (damaged) return 'stagger';
  switch (action) {
    case 'jump':
      return 'jump';
    case 'slide':
      return 'slide';
    case 'dash':
      return 'dash';
    case 'collect':
      return 'collect';
    case 'hold':
      return 'run';
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

/**
 * Computes normalized integer vote percentages (0..100) for a team in the current beat.
 */
export function computeTeamVotePercentages(
  players: ReadonlyMap<string, PlayerState>,
  team: TeamId,
  beat: number,
): Record<ActionType, number> {
  const counts: Record<ActionType, number> = {
    jump: 0,
    slide: 0,
    hold: 0,
    dash: 0,
    collect: 0,
  };
  let total = 0;

  for (const player of players.values()) {
    if (player.team !== team || player.isFreeGhost) continue;
    if (player.currentVoteBeat === beat && player.currentVote !== null) {
      counts[player.currentVote] += 1;
      total += 1;
    }
  }

  if (total === 0) {
    return counts;
  }

  return {
    jump: Math.round((counts.jump / total) * 100),
    slide: Math.round((counts.slide / total) * 100),
    hold: Math.round((counts.hold / total) * 100),
    dash: Math.round((counts.dash / total) * 100),
    collect: Math.round((counts.collect / total) * 100),
  };
}

/**
 * Records or overwrites a player's vote for the current beat.
 * Enforces living non-ejected voter checks, Distrust cooldown, and Nerve chip double-down.
 */
export function recordVote(
  state: RoomState,
  playerId: string,
  beat: number,
  action: ActionType,
  wantDouble: boolean,
): RoomState {
  const activeRunningPhase = state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3';
  if (!activeRunningPhase || state.paused || beat !== state.beat) {
    return state;
  }

  const existing = state.players.get(playerId);
  if (!existing || existing.isFreeGhost) return state;

  const runner = state.runners[existing.team];
  if (!runner.alive) return state;

  const isDistrusted = state.elapsedMs < runner.distrustUntilMs;
  if (
    isDistrusted &&
    existing.lastVoteElapsedMs >= 0 &&
    state.elapsedMs - existing.lastVoteElapsedMs < DISTRUST_VOTE_DELAY_MS
  ) {
    return state;
  }

  const isAlreadyDoubleThisBeat = existing.currentVoteBeat === beat && existing.currentDouble;
  let nextChips = existing.chips;
  let nextDouble = isAlreadyDoubleThisBeat;

  if (wantDouble && !isAlreadyDoubleThisBeat && nextChips > 0) {
    nextChips -= 1;
    nextDouble = true;
  } else if (!wantDouble && isAlreadyDoubleThisBeat) {
    nextChips += 1;
    nextDouble = false;
  }

  const nextPlayers = new Map(state.players);
  nextPlayers.set(playerId, {
    ...existing,
    chips: nextChips,
    currentVote: action,
    currentVoteBeat: beat,
    currentDouble: nextDouble,
    lastVoteElapsedMs: state.elapsedMs,
  });

  return {
    ...state,
    players: nextPlayers,
  };
}

/**
 * Resolves the current beat across all living teams: tallies pluralities,
 * breaks ties with the seeded PRNG, applies shields/damage, and updates scores.
 */
export function resolveBeat(state: RoomState, rng: SeededRng): BeatResolutionResult {
  const activeRunningPhase = state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3';
  if (!activeRunningPhase) {
    return { state, events: [], playerOutcomes: [], revivedTeams: [] };
  }

  const nextRunners: Record<TeamId, TeamRunnerState> = {
    red: { ...state.runners.red },
    blue: { ...state.runners.blue },
    green: { ...state.runners.green },
  };
  const nextPlayers = new Map<string, PlayerState>();
  for (const [id, p] of state.players) {
    nextPlayers.set(id, { ...p, hazardCooldownsUntil: { ...p.hazardCooldownsUntil } });
  }

  const events: GameEvent[] = [];
  const playerOutcomes: BeatPlayerOutcome[] = [];
  const revivedTeams: TeamId[] = [];
  let remainingGhostHazards: PendingGhostHazard[] = [...state.ghostHazards];
  const speedBoost = state.phase === 'act3' ? 1.25 : 1.0;
  const speed = getSpeedAtBeat(state.beat) * speedBoost;
  const beatDistance = speed * (BEAT_MS / 1000) * 10;
  let nextOverlay = state.overlay;

  for (const team of TEAM_ORDER) {
    const runner = nextRunners[team];
    if (!runner.alive) {
      continue;
    }

    const obstacle = getObstacleAtBeat(state.seed, team, state.beat);
    const safeAction = getSafeActionForObstacle(obstacle);

    const teamPlayers: PlayerState[] = [];
    const voteCounts: Record<ActionType, number> = {
      jump: 0,
      slide: 0,
      hold: 0,
      dash: 0,
      collect: 0,
    };
    let totalVotes = 0;

    for (const p of nextPlayers.values()) {
      if (p.team !== team) continue;
      teamPlayers.push(p);
      if (!p.isFreeGhost && p.currentVoteBeat === state.beat && p.currentVote !== null) {
        voteCounts[p.currentVote] += 1;
        totalVotes += 1;
      }
    }

    let chosenAction: ActionType = 'hold';
    let chaos = false;

    if (totalVotes > 0) {
      let maxVotes = -1;
      let tied: ActionType[] = [];
      for (const act of ACTIONS) {
        const count = voteCounts[act];
        if (count > maxVotes) {
          maxVotes = count;
          tied = [act];
        } else if (count === maxVotes) {
          tied.push(act);
        }
      }
      if (tied.length > 1) {
        chosenAction = rng.pick(tied);
        chaos = true;
      } else {
        chosenAction = tied[0] ?? 'hold';
      }
    }

    const safe = isActionSafeForObstacle(chosenAction, obstacle, runner.dashCharges);
    let damage = safe ? 0 : 1;
    let shieldBlocked = false;
    const dashAvailableBeforeBeat = runner.dashCharges > 0;

    if (chosenAction === 'dash' && runner.dashCharges > 0) {
      runner.dashCharges -= 1;
    } else if ((state.beat + 1) % DASH_REGEN_BEATS === 0 && runner.dashCharges < DASH_CHARGES_MAX) {
      runner.dashCharges += 1;
    }

    if (damage > 0 && runner.shield > 0) {
      runner.shield -= 1;
      damage = 0;
      shieldBlocked = true;
      nextOverlay = {
        kind: 'hit',
        text: `${team.toUpperCase()} SHIELD BLOCKED!`,
        team,
        expiresAtMs: state.elapsedMs + 1400,
      };
    } else if (damage > 0) {
      runner.hearts = Math.max(0, runner.hearts - damage);
      if (runner.hearts === 0) {
        runner.alive = false;
        runner.diedAtBeat = state.beat;
        events.push({
          t: 'death',
          beat: state.beat,
          team,
          heartsLeft: 0,
        });
      }
      nextOverlay = {
        kind: 'hit',
        text: `${team.toUpperCase()} HIT!`,
        team,
        expiresAtMs: state.elapsedMs + 1400,
      };
    } else if (chaos) {
      nextOverlay = {
        kind: 'chaos',
        text: `CHAOS MOVE: ${chosenAction.toUpperCase()}`,
        team,
        expiresAtMs: state.elapsedMs + 1400,
      };
      events.push({
        t: 'chaos',
        beat: state.beat,
        team,
        action: chosenAction,
      });
    }

    const ghostRes = resolveLiveGhostHazards(
      { ...state, ghostHazards: remainingGhostHazards },
      team,
      chosenAction,
      dashAvailableBeforeBeat,
      nextPlayers,
      nextRunners,
    );
    remainingGhostHazards = ghostRes.remainingHazards;
    // Cap total heart loss per beat at 1 so road + ghost hazards never double-hit on one vote.
    if (damage === 0) {
      damage += ghostRes.resolution.damageDealt;
    } else if (ghostRes.resolution.damageDealt > 0 && runner.hearts < HEARTS) {
      runner.hearts = Math.min(HEARTS, runner.hearts + ghostRes.resolution.damageDealt);
      runner.alive = runner.hearts > 0;
    }
    events.push(...ghostRes.resolution.events);
    for (const revTeam of ghostRes.resolution.revivedTeams) {
      revivedTeams.push(revTeam);
      nextOverlay = {
        kind: 'revival',
        text: `${revTeam.toUpperCase()} LEGION REVIVED!`,
        team: revTeam,
        expiresAtMs: state.elapsedMs + 2400,
      };
    }

    const distGain = ghostRes.resolution.slowdownApplied ? beatDistance * 0.55 : beatDistance;
    runner.distance += damage > 0 ? distGain * 0.45 : distGain;
    runner.lastAction = chosenAction;
    runner.lastActionBeat = state.beat;
    runner.state = actionToAnimState(chosenAction, damage > 0 || shieldBlocked, runner.alive);

    const safeVoteCount =
      voteCounts[safeAction] +
      (obstacle === 'barrier_jump' || obstacle === 'overhead_slide' ? voteCounts.dash : 0);
    const safeShare = totalVotes > 0 ? Math.max(0.05, safeVoteCount / totalVotes) : 1;
    const contrarianMult = Math.min(PAYOUT_CAP, Math.max(1, 1 / safeShare));

    for (const player of teamPlayers) {
      if (player.isFreeGhost) {
        player.lastScoreDelta = 0;
        player.currentVote = null;
        player.currentDouble = false;
        playerOutcomes.push({
          playerId: player.id,
          scoreDelta: 0,
          action: chosenAction,
          safeAction,
          damage,
          chaos,
        });
        continue;
      }

      const votedThisBeat = player.currentVoteBeat === state.beat && player.currentVote !== null;
      const playerAction = votedThisBeat ? player.currentVote! : 'hold';
      const playerSafe = votedThisBeat
        ? isActionSafeForObstacle(
            playerAction,
            obstacle,
            runner.dashCharges + (chosenAction === 'dash' ? 1 : 0),
          )
        : false;

      let scoreDelta = 0;
      if (player.role === 'crew') {
        if (votedThisBeat) player.totalVotes += 1;
        const crewOut = scoreCrewBeat({
          runnerAlive: runner.alive,
          votedThisBeat,
          playerAction,
          playerSafe,
          obstacle,
          doubleDown: player.currentDouble,
          contrarianMult,
          safeShare,
          wasGlitched: player.wasGlitched,
          currentCorrectVotes: player.correctVotes,
          currentChips: player.chips,
        });
        scoreDelta = crewOut.scoreDelta;
        if (crewOut.isCorrectVote) player.correctVotes += 1;
        player.contrarianPoints += crewOut.contrarianBonus;
        if (crewOut.glitchedMiss) player.glitchedWrongVotes += 1;
        player.chips = crewOut.nextChips;
      } else {
        if (votedThisBeat) player.totalVotes += 1;
        const defOut = scoreDefectorBeat({
          runnerAlive: runner.alive,
          votedThisBeat,
          playerAction,
          safeAction,
          teamChosenAction: chosenAction,
          teamDamageTaken: damage,
          playerHarmfulVote: !isActionSafeForObstacle(playerAction, obstacle, runner.dashCharges),
        });
        scoreDelta = defOut.scoreDelta;
        player.heartsCaused += defOut.heartsCausedDelta;
      }

      player.score += scoreDelta;
      player.lastScoreDelta = scoreDelta;
      player.currentVote = null;
      player.currentDouble = false;

      playerOutcomes.push({
        playerId: player.id,
        scoreDelta,
        action: chosenAction,
        safeAction,
        damage,
        chaos,
      });
    }
  }

  return {
    state: {
      ...state,
      beat: state.beat + 1,
      beatElapsedMs: 0,
      runners: nextRunners,
      players: nextPlayers,
      ghostHazards: remainingGhostHazards,
      overlay: nextOverlay,
    },
    events,
    playerOutcomes,
    revivedTeams,
  };
}
