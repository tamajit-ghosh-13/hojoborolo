import {
  BEAT_MS,
  DIZZY_DURATION_MS,
  TEAM_ORDER,
  type ActionType,
  type ObstacleKind,
  type RunnerAnimState,
  type TeamId,
} from '@lane-wars/shared';
import {
  getSafeActionForGhostHazard,
  isImpossibleFork,
  isLethalGhostHazard,
  partitionDueHazards,
  settleHazardScore,
  tryTriggerLegionRevivals,
  type PendingGhostHazard,
} from './ghosts.js';
import type { GameEvent, PlayerState, RevivedNotice, RoomState, TeamLegionState } from './phases.js';
import { getObstacleAtBeat, getSpeedAtBeat } from './road.js';
import { scorePlayerBeat } from './scoring.js';

export interface BeatPlayerOutcome {
  playerId: string;
  action: ActionType;
  safeAction: ActionType;
  damage: number;
  scoreDelta: number;
  alive: boolean;
}

export interface BeatResolutionResult {
  state: RoomState;
  events: GameEvent[];
  playerOutcomes: BeatPlayerOutcome[];
  revivals: RevivedNotice[];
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
  dashAvailable: boolean,
): boolean {
  if (obstacle === null || obstacle === 'coin_line') return true;
  if (action === 'dash' && dashAvailable) return true;
  if (obstacle === 'barrier_jump') return action === 'jump';
  if (obstacle === 'overhead_slide') return action === 'slide';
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
  }
}

/**
 * Records an individual player's chosen action for the current beat.
 * Last action wins inside the beat window (forgiving for mobile touch/network jitter).
 */
export function recordPlayerAction(
  state: RoomState,
  playerId: string,
  beat: number,
  action: ActionType,
): RoomState {
  const active = state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3';
  if (!active || state.paused || beat !== state.beat) {
    return state;
  }

  const player = state.players.get(playerId);
  if (!player || !player.alive) return state;

  if (action === 'dash' && player.dashCharges <= 0) {
    return state;
  }

  const nextPlayers = new Map(state.players);
  nextPlayers.set(playerId, {
    ...player,
    currentAction: action,
    currentActionBeat: beat,
    lastAction: action,
    animState: actionToAnimState(action, false, true),
  });

  return {
    ...state,
    players: nextPlayers,
  };
}

/**
 * Resolves a beat independently for EVERY living player inside each team lane.
 * Players share their team's deterministic road obstacles + live Ghost hazards,
 * while hearts, dash charges, score, distance, and Ghost transitions are per-player.
 */
export function resolveBeat(state: RoomState): BeatResolutionResult {
  const active = state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3';
  if (!active) {
    return { state, events: [], playerOutcomes: [], revivals: [] };
  }

  const nextPlayers = new Map<string, PlayerState>();
  for (const [id, p] of state.players) {
    nextPlayers.set(id, { ...p });
  }
  const nextTeams: Record<TeamId, TeamLegionState> = {
    red: { ...state.teams.red },
    blue: { ...state.teams.blue },
    green: { ...state.teams.green },
  };

  const events: GameEvent[] = [];
  const playerOutcomes: BeatPlayerOutcome[] = [];
  let remainingHazards: PendingGhostHazard[] = [...state.ghostHazards];
  let nextOverlay = state.overlay;

  const speedBoost = state.phase === 'act3' ? 1.25 : state.phase === 'act2' ? 1.12 : 1.0;
  const beatDistance = getSpeedAtBeat(state.beat) * speedBoost * (BEAT_MS / 1000) * 10;

  for (const team of TEAM_ORDER) {
    const obstacle = getObstacleAtBeat(state.seed, team, state.beat);
    const safeAction = getSafeActionForObstacle(obstacle);
    const { due, keep } = partitionDueHazards(remainingHazards, team, state.elapsedMs);
    remainingHazards = keep;

    const hazardStats = due.map((h) => ({
      hazard: h,
      hits: 0,
      slows: 0,
      kills: [] as string[],
      bountyHits: 0,
      isFork: isImpossibleFork(obstacle, h.hazard),
    }));

    for (const player of nextPlayers.values()) {
      if (player.team !== team) continue;

      if (!player.alive) {
        player.lastScoreDelta = 0;
        player.currentAction = null;
        continue;
      }

      const actedThisBeat = player.currentActionBeat === state.beat && player.currentAction !== null;
      const action: ActionType = actedThisBeat ? player.currentAction! : 'hold';
      const dashAvailable = player.dashCharges > 0;
      const wasBounty = player.hearts === 1;

      if (action === 'dash' && dashAvailable) {
        player.dashCharges -= 1;
        player.dashesUsed += 1;
      }

      const roadSafe = isActionSafeForObstacle(action, obstacle, dashAvailable);
      let damage = roadSafe ? 0 : 1;
      let slowed = false;
      const damagingEntries: typeof hazardStats = [];

      // Evaluate every live Ghost hazard in this lane against this individual player.
      for (const entry of hazardStats) {
        const kind = entry.hazard.hazard;
        const hazSafeAction = getSafeActionForGhostHazard(kind);
        const countered = action === hazSafeAction || (action === 'dash' && dashAvailable);
        if (countered) continue;

        const baitedFakeCoin = kind === 'fake_coin' && action === 'collect';
        const dealsHeart = isLethalGhostHazard(kind) || baitedFakeCoin || entry.isFork;

        if (kind === 'pothole' && player.dashCharges > 0) {
          player.dashCharges = Math.max(0, player.dashCharges - 1);
        }
        if (kind === 'jhumka') {
          player.dizzyUntilMs = state.elapsedMs + DIZZY_DURATION_MS;
        }

        if (dealsHeart) {
          entry.hits += 1;
          if (wasBounty) entry.bountyHits += 1;
          damagingEntries.push(entry);
          if (damage === 0) damage = 1; // Cap at 1 heart loss per player per beat.
        } else {
          entry.slows += 1;
          if (wasBounty) entry.bountyHits += 1;
          slowed = true;
        }
      }

      if (damage > 0) {
        player.hearts = Math.max(0, player.hearts - damage);
        if (player.hearts === 0) {
          player.alive = false;
          player.diedAtBeat = state.beat;
          player.animState = 'dead';
          for (const entry of damagingEntries) {
            entry.kills.push(player.displayName);
          }
          events.push({
            t: 'death',
            beat: state.beat,
            team,
            playerId: player.id,
            displayName: player.displayName,
          });
        }
      }

      if (player.alive) {
        player.survivedBeats += 1;
        const speedBonus = action === 'dash' && dashAvailable ? 1.3 : 1.0;
        const distMult = damage > 0 ? 0.45 : slowed ? 0.6 : speedBonus;
        player.distance += beatDistance * distMult;
      }

      const scored = scorePlayerBeat({
        aliveAfterBeat: player.alive,
        actedThisBeat,
        action,
        safe: roadSafe && damage === 0,
        obstacle,
        currentDodges: player.dodges,
        currentCoins: player.coinsCollected,
        currentDashCharges: player.dashCharges,
        beat: state.beat,
      });

      player.score += scored.scoreDelta;
      player.lastScoreDelta = scored.scoreDelta;
      player.dodges += scored.dodgedDelta;
      player.coinsCollected += scored.coinsDelta;
      player.dashCharges = scored.nextDashCharges;
      player.lastAction = action;
      player.currentAction = null;
      player.animState = actionToAnimState(action, damage > 0, player.alive);

      playerOutcomes.push({
        playerId: player.id,
        action,
        safeAction,
        damage,
        scoreDelta: scored.scoreDelta,
        alive: player.alive,
      });
    }

    for (const entry of hazardStats) {
      settleHazardScore(
        entry.hazard,
        entry.hits,
        entry.slows,
        entry.kills,
        entry.bountyHits,
        entry.isFork,
        state.elapsedMs,
        nextPlayers,
        nextTeams,
      );
    }
  }

  const revCheck = tryTriggerLegionRevivals(nextTeams, nextPlayers, state.beat);
  events.push(...revCheck.events);
  if (revCheck.revivals.length > 0) {
    const first = revCheck.revivals[0]!;
    nextOverlay = {
      kind: 'revival',
      text: `${first.playerName.toUpperCase()} REVIVED!`,
      team: first.team,
      expiresAtMs: state.elapsedMs + 2400,
    };
  }

  return {
    state: {
      ...state,
      beat: state.beat + 1,
      beatElapsedMs: 0,
      players: nextPlayers,
      teams: nextTeams,
      ghostHazards: remainingHazards,
      overlay: nextOverlay,
    },
    events,
    playerOutcomes,
    revivals: revCheck.revivals,
  };
}
