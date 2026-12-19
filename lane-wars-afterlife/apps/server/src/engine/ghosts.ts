import {
  COMBO_BONUS_POINTS,
  COMBO_MIN_GHOSTS,
  COMBO_WINDOW_MS,
  GHOST_MULTIPLIER,
  HAUNT_COOLDOWNS_MS,
  HAUNT_COSTS,
  HAUNT_DAMAGE_POINTS,
  HAUNT_SLOWDOWN_POINTS,
  HAUNT_TELEGRAPH_MS,
  HAUNT_WASTE_PENALTY,
  ORB_COOLDOWN_MS,
  ORB_COOLDOWN_SHAVE_MS,
  ORB_SPOOK_GAIN,
  REVIVAL_COST,
  SPOOK_ACT3_MULTIPLIER,
  SPOOK_MAX,
  SPOOK_REGEN_PER_S,
  TEAM_ORDER,
  type ActionType,
  type BaseHazardKind,
  type HazardKind,
  type LaneComboStatus,
  type ObstacleKind,
  type TeamId,
} from '@lane-wars/shared';
import {
  appendEvents,
  type GameEvent,
  type PlayerState,
  type RevivedNotice,
  type RoomState,
  type TeamLegionState,
} from './phases.js';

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
  revived?: RevivedNotice;
}

export function isPlayerGhost(player: PlayerState): boolean {
  return !player.alive;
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

export function isLethalGhostHazard(hazard: HazardKind): boolean {
  return hazard === 'tram' || hazard === 'tram_rush';
}

export function isImpossibleFork(obstacle: ObstacleKind | null, hazard: HazardKind): boolean {
  if (obstacle === 'barrier_jump') {
    return hazard === 'dhaka' || hazard === 'jhumka';
  }
  if (obstacle === 'overhead_slide') {
    return hazard === 'pothole' || hazard === 'banana' || hazard === 'tram' || hazard === 'tram_rush';
  }
  return false;
}

export function isLaneAlive(players: ReadonlyMap<string, PlayerState>, team: TeamId): boolean {
  for (const p of players.values()) {
    if (p.team === team && p.alive) return true;
  }
  return false;
}

function awardGhostPoints(
  players: Map<string, PlayerState>,
  teams: Record<TeamId, TeamLegionState>,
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

  const earned = Math.round(rawDelta * GHOST_MULTIPLIER);
  player.hauntPoints += earned;
  player.score += earned;
  player.lastScoreDelta += earned;
  teams[player.team].legionHauntPoints += earned;
}

/**
 * When a team's pooled Ghost Legion points hit REVIVAL_COST, revives the top-haunting
 * fallen teammate on that lane with 1 heart (once per team).
 */
export function tryTriggerLegionRevivals(
  teams: Record<TeamId, TeamLegionState>,
  players: Map<string, PlayerState>,
  beat: number,
): { revivals: RevivedNotice[]; events: GameEvent[] } {
  const revivals: RevivedNotice[] = [];
  const events: GameEvent[] = [];

  for (const team of TEAM_ORDER) {
    const legion = teams[team];
    if (legion.revivedOnce || legion.legionHauntPoints < REVIVAL_COST) continue;

    let candidate: PlayerState | null = null;
    for (const p of players.values()) {
      if (p.team !== team || p.alive) continue;
      if (!candidate) {
        candidate = p;
        continue;
      }
      if (p.hauntPoints !== candidate.hauntPoints) {
        if (p.hauntPoints > candidate.hauntPoints) candidate = p;
        continue;
      }
      const pBeat = p.diedAtBeat ?? Number.MAX_SAFE_INTEGER;
      const cBeat = candidate.diedAtBeat ?? Number.MAX_SAFE_INTEGER;
      if (pBeat < cBeat || (pBeat === cBeat && p.id < candidate.id)) {
        candidate = p;
      }
    }

    if (!candidate) continue;

    legion.legionHauntPoints -= REVIVAL_COST;
    legion.revivedOnce = true;
    const revived: PlayerState = {
      ...candidate,
      alive: true,
      hearts: 1,
      animState: 'run',
      currentAction: null,
      currentActionBeat: -1,
    };
    players.set(revived.id, revived);

    revivals.push({ team, playerId: revived.id, playerName: revived.displayName });
    events.push({
      t: 'revival',
      beat,
      team,
      playerId: revived.id,
      playerName: revived.displayName,
      hearts: 1,
    });
  }

  return { revivals, events };
}

/**
 * Places a Ghost hazard onto a lane with living runners using a 0.8 s fair telegraph.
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
  if (!player || !isPlayerGhost(player)) {
    return { ok: false, reason: 'Only fallen Ghosts can haunt.', state };
  }

  if (!isLaneAlive(state.players, lane)) {
    return { ok: false, reason: 'No living runners left in that lane.', state };
  }

  const cost = HAUNT_COSTS[hazard];
  if (player.spookEnergy < cost) {
    return { ok: false, reason: 'Not enough Spook Energy.', state };
  }

  if (state.elapsedMs < player.hazardCooldownsUntil[hazard]) {
    return { ok: false, reason: 'Hazard is on cooldown.', state };
  }

  const nextPlayers = new Map(state.players);
  const nextTeams: Record<TeamId, TeamLegionState> = {
    red: { ...state.teams.red },
    blue: { ...state.teams.blue },
    green: { ...state.teams.green },
  };

  const actor: PlayerState = {
    ...player,
    spookEnergy: Math.max(0, player.spookEnergy - cost),
    hauntsPlaced: player.hauntsPlaced + 1,
    hazardCooldownsUntil: {
      ...player.hazardCooldownsUntil,
      [hazard]: state.elapsedMs + HAUNT_COOLDOWNS_MS[hazard],
    },
  };
  nextPlayers.set(playerId, actor);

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
  let placedHazard = newHazard;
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
    nextHazards = [...state.ghostHazards.filter((h) => !mergedIds.has(h.id)), tramRush];
    placedHazard = tramRush;

    for (const cId of contributors) {
      const prev = nextPlayers.get(cId);
      if (prev && prev !== actor) nextPlayers.set(cId, { ...prev });
      awardGhostPoints(nextPlayers, nextTeams, cId, COMBO_BONUS_POINTS);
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

  const revCheck = tryTriggerLegionRevivals(nextTeams, nextPlayers, state.beat);
  if (revCheck.revivals.length > 0) {
    const first = revCheck.revivals[0]!;
    nextOverlay = {
      kind: 'revival',
      text: `${first.playerName.toUpperCase()} REVIVED!`,
      team: first.team,
      expiresAtMs: state.elapsedMs + 2400,
    };
    newEvents.push(...revCheck.events);
  }

  return {
    ok: true,
    placedHazard,
    comboTriggered,
    revived: revCheck.revivals[0],
    state: {
      ...state,
      nextHazardId: state.nextHazardId + 1,
      players: nextPlayers,
      teams: nextTeams,
      ghostHazards: nextHazards,
      overlay: nextOverlay,
      eventLog: appendEvents(state.eventLog, newEvents),
    },
  };
}

/**
 * Regenerates Spook Energy for all fallen Ghost players on each simulation tick.
 */
export function regenSpookEnergy(state: RoomState, deltaMs: number): RoomState {
  const rate =
    SPOOK_REGEN_PER_S * (state.phase === 'act3' ? SPOOK_ACT3_MULTIPLIER : 1) * (deltaMs / 1000);
  if (rate <= 0) return state;

  let nextPlayers: Map<string, PlayerState> | null = null;
  for (const [id, p] of state.players) {
    if (!p.alive && p.spookEnergy < SPOOK_MAX) {
      if (!nextPlayers) nextPlayers = new Map(state.players);
      nextPlayers.set(id, { ...p, spookEnergy: Math.min(SPOOK_MAX, p.spookEnergy + rate) });
    }
  }

  return nextPlayers ? { ...state, players: nextPlayers } : state;
}

/**
 * Lets an active Ghost tap a floating Soul Orb to gain Spook Energy and shave cooldowns.
 */
export function harvestSoulOrb(
  state: RoomState,
  playerId: string,
): { ok: boolean; state: RoomState; energy?: number } {
  const activePhase = state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3';
  if (!activePhase || state.paused) {
    return { ok: false, state };
  }
  const player = state.players.get(playerId);
  if (!player || player.alive) {
    return { ok: false, state };
  }
  if (state.elapsedMs - player.lastOrbAtMs < ORB_COOLDOWN_MS) {
    return { ok: false, state };
  }

  const nextEnergy = Math.min(SPOOK_MAX, player.spookEnergy + ORB_SPOOK_GAIN);
  const nextCooldowns = { ...player.hazardCooldownsUntil };
  for (const key of Object.keys(nextCooldowns) as BaseHazardKind[]) {
    nextCooldowns[key] = Math.max(0, nextCooldowns[key] - ORB_COOLDOWN_SHAVE_MS);
  }

  const nextPlayers = new Map(state.players);
  nextPlayers.set(playerId, {
    ...player,
    spookEnergy: nextEnergy,
    lastOrbAtMs: state.elapsedMs,
    hazardCooldownsUntil: nextCooldowns,
  });

  return {
    ok: true,
    energy: nextEnergy,
    state: {
      ...state,
      players: nextPlayers,
    },
  };
}

/**
 * Splits pending Ghost hazards into live hazards for a lane at the beat boundary.
 */
export function partitionDueHazards(
  hazards: readonly PendingGhostHazard[],
  lane: TeamId,
  elapsedMs: number,
): { due: PendingGhostHazard[]; keep: PendingGhostHazard[] } {
  const due: PendingGhostHazard[] = [];
  const keep: PendingGhostHazard[] = [];
  for (const h of hazards) {
    if (h.lane === lane && h.liveAtMs <= elapsedMs) due.push(h);
    else keep.push(h);
  }
  return { due, keep };
}

/**
 * Awards Ghost points after evaluating a due hazard against all living runners in a lane,
 * and records immediate hit/kill/fork feedback for contributing Ghosts.
 */
export function settleHazardScore(
  hazard: PendingGhostHazard,
  hitCount: number,
  slowCount: number,
  kills: string[],
  bountyHits: number,
  isFork: boolean,
  elapsedMs: number,
  nextPlayers: Map<string, PlayerState>,
  nextTeams: Record<TeamId, TeamLegionState>,
): void {
  let rawPts = -HAUNT_WASTE_PENALTY;
  if (hitCount > 0) {
    rawPts =
      HAUNT_DAMAGE_POINTS +
      Math.min(40, (hitCount - 1) * 8) +
      kills.length * 25 +
      bountyHits * 15 +
      (isFork ? 15 : 0);
  } else if (slowCount > 0) {
    rawPts = HAUNT_SLOWDOWN_POINTS + Math.min(25, (slowCount - 1) * 4) + bountyHits * 8;
  }

  for (const cId of hazard.contributors) {
    awardGhostPoints(nextPlayers, nextTeams, cId, rawPts);
    const contributor = nextPlayers.get(cId);
    if (contributor) {
      contributor.lastHauntOutcome = {
        id: hazard.id,
        lane: hazard.lane,
        hazard: hazard.hazard,
        hits: hitCount,
        slows: slowCount,
        kills: kills.slice(0, 3),
        points: rawPts > 0 ? Math.round(rawPts * GHOST_MULTIPLIER) : rawPts,
        isFork,
        expiresAtMs: elapsedMs + 2800,
      };
    }
  }
}

export function getLaneComboStatuses(state: RoomState): Record<TeamId, LaneComboStatus> {
  const windowStart = state.elapsedMs - COMBO_WINDOW_MS;
  const result: Record<TeamId, LaneComboStatus> = {
    red: { count: 0, target: COMBO_MIN_GHOSTS, remainingMs: 0 },
    blue: { count: 0, target: COMBO_MIN_GHOSTS, remainingMs: 0 },
    green: { count: 0, target: COMBO_MIN_GHOSTS, remainingMs: 0 },
  };

  for (const lane of TEAM_ORDER) {
    if (!isLaneAlive(state.players, lane)) continue;
    const contributors = new Set<string>();
    let latestPlacedMs = -1;
    for (const h of state.ghostHazards) {
      if (h.lane === lane && !h.isCombo && h.placedAtMs >= windowStart) {
        for (const c of h.contributors) contributors.add(c);
        if (h.placedAtMs > latestPlacedMs) latestPlacedMs = h.placedAtMs;
      }
    }
    if (contributors.size > 0 && latestPlacedMs >= 0) {
      result[lane] = {
        count: contributors.size,
        target: COMBO_MIN_GHOSTS,
        remainingMs: Math.max(0, Math.round(latestPlacedMs + COMBO_WINDOW_MS - state.elapsedMs)),
      };
    }
  }
  return result;
}

export function getComboHintLane(state: RoomState): TeamId | null {
  const statuses = getLaneComboStatuses(state);
  let bestLane: TeamId | null = null;
  let bestCount = 1;

  for (const lane of TEAM_ORDER) {
    const s = statuses[lane];
    if (s.count > bestCount) {
      bestCount = s.count;
      bestLane = lane;
    }
  }
  return bestLane;
}
