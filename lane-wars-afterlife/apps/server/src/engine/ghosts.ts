import {
  COMBO_BONUS_POINTS,
  COMBO_MIN_GHOSTS,
  COMBO_WINDOW_MS,
  FREE_GHOST_BONUS,
  FREE_GHOST_BONUS_DURATION_S,
  GHOST_MULTIPLIER,
  HAUNT_COOLDOWNS_MS,
  HAUNT_COSTS,
  HAUNT_DAMAGE_POINTS,
  HAUNT_SLOWDOWN_POINTS,
  HAUNT_TELEGRAPH_MS,
  HAUNT_WASTE_PENALTY,
  REVIVAL_COST,
  SPOOK_ACT3_MULTIPLIER,
  SPOOK_MAX,
  SPOOK_REGEN_PER_S,
  TEAM_ORDER,
  type ActionType,
  type BaseHazardKind,
  type HazardKind,
  type ObstacleKind,
  type TeamId,
} from '@lane-wars/shared';
import { appendEvents, type GameEvent, type PlayerState, type RoomState, type TeamRunnerState } from './phases.js';

export interface PendingGhostHazard {
  id: string;
  lane: TeamId;
  hazard: HazardKind;
  placedAtMs: number;
  liveAtMs: number;
  isCombo: boolean;
  contributors: string[];
}

export interface PlaceHauntResult {
  ok: boolean;
  reason?: string;
  state: RoomState;
  placedHazard?: PendingGhostHazard;
  comboTriggered?: { lane: TeamId; contributors: number; bonusPoints: number };
  revivedTeam?: TeamId;
}

export interface GhostHazardResolution {
  damageDealt: number;
  slowdownApplied: boolean;
  revivedTeams: TeamId[];
  events: GameEvent[];
}

export function isPlayerGhost(player: PlayerState, state: RoomState): boolean {
  return player.isFreeGhost || !state.runners[player.team].alive;
}

export function getGhostScoreMultiplier(player: PlayerState, state: RoomState): number {
  if (player.isFreeGhost) {
    if (
      player.ejectedAtMs !== null &&
      state.elapsedMs - player.ejectedAtMs <= FREE_GHOST_BONUS_DURATION_S * 1000
    ) {
      return FREE_GHOST_BONUS;
    }
    return 1;
  }
  if (!state.runners[player.team].alive) {
    return GHOST_MULTIPLIER;
  }
  return 1;
}

export function getSafeActionForGhostHazard(hazard: HazardKind): ActionType {
  switch (hazard) {
    case 'pothole':
    case 'banana':
    case 'tram':
    case 'tram_rush':
      return 'jump';
    case 'dhaka':
    case 'jhumka':
      return 'slide';
    case 'fake_coin':
      return 'hold';
    default: {
      const _exhaustive: never = hazard;
      return _exhaustive;
    }
  }
}

export function hazardToWindowObstacle(hazard: HazardKind): ObstacleKind {
  switch (hazard) {
    case 'pothole':
    case 'banana':
    case 'tram':
    case 'tram_rush':
      return 'barrier_jump';
    case 'dhaka':
    case 'jhumka':
      return 'overhead_slide';
    case 'fake_coin':
      return 'coin_line';
    default: {
      const _exhaustive: never = hazard;
      return _exhaustive;
    }
  }
}

function isLethalHazard(hazard: HazardKind): boolean {
  return hazard === 'tram' || hazard === 'tram_rush';
}

function awardGhostPoints(
  players: Map<string, PlayerState>,
  runners: Record<TeamId, TeamRunnerState>,
  state: RoomState,
  playerId: string,
  rawDelta: number,
): void {
  const player = players.get(playerId);
  if (!player) return;

  if (rawDelta < 0) {
    const penalty = Math.min(player.hauntPoints, Math.abs(rawDelta));
    player.hauntPoints -= penalty;
    player.score = Math.max(0, player.score - penalty);
    return;
  }

  const mult = getGhostScoreMultiplier(player, state);
  const earned = Math.round(rawDelta * mult);
  player.hauntPoints += earned;
  player.score += earned;
  player.lastScoreDelta += earned;

  if (!player.isFreeGhost && !runners[player.team].alive) {
    runners[player.team].legionHauntPoints += earned;
  }
}

export function tryTriggerLegionRevivals(
  runners: Record<TeamId, TeamRunnerState>,
  players: Map<string, PlayerState>,
  elapsedMs: number,
  beat: number,
): { revivedTeams: TeamId[]; events: GameEvent[] } {
  const revivedTeams: TeamId[] = [];
  const events: GameEvent[] = [];

  for (const team of TEAM_ORDER) {
    const runner = runners[team];
    if (!runner.alive && !runner.revivedOnce && runner.legionHauntPoints >= REVIVAL_COST) {
      runner.legionHauntPoints -= REVIVAL_COST;
      runner.alive = true;
      runner.hearts = 1;
      runner.revivedOnce = true;
      runner.state = 'run';
      revivedTeams.push(team);
      events.push({ t: 'revival', beat, team, hearts: 1 });
      // Reset any non-ejected team ghost's temporary state cleanly; they resume runner voting.
      for (const p of players.values()) {
        if (p.team === team && !p.isFreeGhost) {
          p.currentVote = null;
          p.currentDouble = false;
        }
      }
    }
  }

  void elapsedMs;
  return { revivedTeams, events };
}

/**
 * Places a Ghost hazard onto a living lane with 0.8 s telegraph.
 * Detects 5+ ghost combos within COMBO_WINDOW_MS and merges them into Tram Rush.
 */
export function placeGhostHazard(
  state: RoomState,
  playerId: string,
  lane: TeamId,
  hazard: BaseHazardKind,
): PlaceHauntResult {
  const activePhase = state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3';
  if (!activePhase || state.paused) {
    return { ok: false, reason: 'Match is not active.', state };
  }

  const player = state.players.get(playerId);
  if (!player || !isPlayerGhost(player, state)) {
    return { ok: false, reason: 'Only Ghosts can haunt.', state };
  }

  if (!state.runners[lane].alive) {
    return { ok: false, reason: 'Cannot haunt a dead lane.', state };
  }

  const cost = HAUNT_COSTS[hazard];
  if (player.spookEnergy < cost) {
    return { ok: false, reason: 'Not enough Spook Energy.', state };
  }

  const readyAt = player.hazardCooldownsUntil[hazard];
  if (state.elapsedMs < readyAt) {
    return { ok: false, reason: 'Hazard is on cooldown.', state };
  }

  const nextPlayers = new Map(state.players);
  const nextRunners: Record<TeamId, TeamRunnerState> = {
    red: { ...state.runners.red },
    blue: { ...state.runners.blue },
    green: { ...state.runners.green },
  };

  const actor = {
    ...player,
    hazardCooldownsUntil: { ...player.hazardCooldownsUntil },
  };
  nextPlayers.set(playerId, actor);
  actor.spookEnergy = Math.max(0, actor.spookEnergy - cost);
  actor.hazardCooldownsUntil[hazard] = state.elapsedMs + HAUNT_COOLDOWNS_MS[hazard];
  actor.hauntsPlaced += 1;

  const newHazard: PendingGhostHazard = {
    id: `h-${state.nextHazardId}`,
    lane,
    hazard,
    placedAtMs: state.elapsedMs,
    liveAtMs: state.elapsedMs + HAUNT_TELEGRAPH_MS,
    isCombo: false,
    contributors: [playerId],
  };

  const windowStart = state.elapsedMs - COMBO_WINDOW_MS;
  const matching = state.ghostHazards.filter(
    (h) => h.lane === lane && !h.isCombo && h.placedAtMs >= windowStart,
  );
  const allContributors = new Set<string>([playerId]);
  for (const h of matching) {
    for (const c of h.contributors) allContributors.add(c);
  }

  let nextHazards: PendingGhostHazard[];
  let comboTriggered: PlaceHauntResult['comboTriggered'];
  let placedHazard: PendingGhostHazard = newHazard;
  let nextOverlay = state.overlay;
  const newEvents: GameEvent[] = [];

  if (allContributors.size >= COMBO_MIN_GHOSTS) {
    const mergedIds = new Set(matching.map((m) => m.id));
    const contributors = Array.from(allContributors);
    const tramRush: PendingGhostHazard = {
      id: `h-${state.nextHazardId}`,
      lane,
      hazard: 'tram_rush',
      placedAtMs: state.elapsedMs,
      liveAtMs: state.elapsedMs + HAUNT_TELEGRAPH_MS,
      isCombo: true,
      contributors,
    };
    nextHazards = [
      ...state.ghostHazards.filter((h) => !mergedIds.has(h.id)),
      tramRush,
    ];
    placedHazard = tramRush;

    for (const cId of contributors) {
      const prev = nextPlayers.get(cId);
      if (prev && prev !== actor) nextPlayers.set(cId, { ...prev });
      awardGhostPoints(nextPlayers, nextRunners, state, cId, COMBO_BONUS_POINTS);
    }

    comboTriggered = {
      lane,
      contributors: contributors.length,
      bonusPoints: COMBO_BONUS_POINTS,
    };
    nextOverlay = {
      kind: 'combo',
      text: `TRAM RUSH ON ${lane.toUpperCase()}!`,
      team: lane,
      expiresAtMs: state.elapsedMs + 2200,
    };
    newEvents.push({ t: 'combo', beat: state.beat, lane, contributors: contributors.length });
  } else {
    nextHazards = [...state.ghostHazards, newHazard];
  }

  const revivalCheck = tryTriggerLegionRevivals(nextRunners, nextPlayers, state.elapsedMs, state.beat);
  if (revivalCheck.revivedTeams.length > 0) {
    const rTeam = revivalCheck.revivedTeams[0]!;
    nextOverlay = {
      kind: 'revival',
      text: `${rTeam.toUpperCase()} LEGION REVIVED!`,
      team: rTeam,
      expiresAtMs: state.elapsedMs + 2400,
    };
    newEvents.push(...revivalCheck.events);
  }

  return {
    ok: true,
    placedHazard,
    comboTriggered,
    revivedTeam: revivalCheck.revivedTeams[0],
    state: {
      ...state,
      nextHazardId: state.nextHazardId + 1,
      players: nextPlayers,
      runners: nextRunners,
      ghostHazards: nextHazards,
      overlay: nextOverlay,
      eventLog: appendEvents(state.eventLog, newEvents),
    },
  };
}

/**
 * Regenerates Spook Energy for all active Ghosts on each simulation tick.
 */
export function regenSpookEnergy(state: RoomState, deltaMs: number): RoomState {
  const rate =
    SPOOK_REGEN_PER_S * (state.phase === 'act3' ? SPOOK_ACT3_MULTIPLIER : 1) * (deltaMs / 1000);
  if (rate <= 0) return state;

  let nextPlayers: Map<string, PlayerState> | null = null;
  for (const [id, p] of state.players) {
    if (isPlayerGhost(p, state) && p.spookEnergy < SPOOK_MAX) {
      if (!nextPlayers) {
        nextPlayers = new Map(state.players);
      }
      nextPlayers.set(id, { ...p, spookEnergy: Math.min(SPOOK_MAX, p.spookEnergy + rate) });
    }
  }

  return nextPlayers ? { ...state, players: nextPlayers } : state;
}

/**
 * Resolves telegraphed Ghost hazards whose telegraph window elapsed on the beat.
 * Enforces `maxDamageThisBeat` so road + multi-tram collisions cannot double-kill in one beat.
 */
export function resolveLiveGhostHazards(
  state: RoomState,
  team: TeamId,
  teamAction: ActionType,
  dashAvailableBeforeBeat: boolean,
  nextPlayers: Map<string, PlayerState>,
  nextRunners: Record<TeamId, TeamRunnerState>,
  maxDamageThisBeat = 1,
): { remainingHazards: PendingGhostHazard[]; resolution: GhostHazardResolution } {
  const runner = nextRunners[team];
  const due: PendingGhostHazard[] = [];
  const keep: PendingGhostHazard[] = [];

  for (const h of state.ghostHazards) {
    if (h.lane === team && h.liveAtMs <= state.elapsedMs) {
      due.push(h);
    } else {
      keep.push(h);
    }
  }

  let damageDealt = 0;
  let slowdownApplied = false;
  const events: GameEvent[] = [];

  for (const hazard of due) {
    if (!runner.alive) {
      for (const cId of hazard.contributors) {
        awardGhostPoints(nextPlayers, nextRunners, state, cId, -HAUNT_WASTE_PENALTY);
      }
      continue;
    }

    const safeAction = getSafeActionForGhostHazard(hazard.hazard);
    const countered =
      teamAction === safeAction || (teamAction === 'dash' && dashAvailableBeforeBeat);

    if (countered) {
      for (const cId of hazard.contributors) {
        awardGhostPoints(nextPlayers, nextRunners, state, cId, -HAUNT_WASTE_PENALTY);
      }
      continue;
    }

    if (isLethalHazard(hazard.hazard)) {
      if (runner.shield > 0) {
        runner.shield -= 1;
      } else if (damageDealt < maxDamageThisBeat) {
        runner.hearts = Math.max(0, runner.hearts - 1);
        damageDealt += 1;
        if (runner.hearts === 0) {
          runner.alive = false;
          runner.diedAtBeat = state.beat;
          runner.state = 'dead';
          events.push({ t: 'death', beat: state.beat, team, heartsLeft: 0 });
        } else {
          runner.state = 'stagger';
        }
      }
      for (const cId of hazard.contributors) {
        awardGhostPoints(nextPlayers, nextRunners, state, cId, HAUNT_DAMAGE_POINTS);
      }
    } else {
      slowdownApplied = true;
      runner.distance = Math.max(0, runner.distance - 6);
      for (const cId of hazard.contributors) {
        awardGhostPoints(nextPlayers, nextRunners, state, cId, HAUNT_SLOWDOWN_POINTS);
      }
    }
  }

  const revivalCheck = tryTriggerLegionRevivals(nextRunners, nextPlayers, state.elapsedMs, state.beat);
  events.push(...revivalCheck.events);

  return {
    remainingHazards: keep,
    resolution: {
      damageDealt,
      slowdownApplied,
      revivedTeams: revivalCheck.revivedTeams,
      events,
    },
  };
}

export function getComboHintLane(state: RoomState): TeamId | null {
  const windowStart = state.elapsedMs - COMBO_WINDOW_MS;
  let bestLane: TeamId | null = null;
  let bestCount = 1;

  for (const lane of TEAM_ORDER) {
    if (!state.runners[lane].alive) continue;
    const contributors = new Set<string>();
    for (const h of state.ghostHazards) {
      if (h.lane === lane && !h.isCombo && h.placedAtMs >= windowStart) {
        for (const c of h.contributors) contributors.add(c);
      }
    }
    if (contributors.size > bestCount) {
      bestCount = contributors.size;
      bestLane = lane;
    }
  }
  return bestLane;
}
