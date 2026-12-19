import {
  ACT_I_DURATION_S,
  ACT_II_DURATION_S,
  ACT_III_DURATION_S,
  BEAT_MS,
  DASH_CHARGES_START,
  EVENT_LOG_LIMIT,
  HEARTS,
  MAX_MATCH_DURATION_S,
  ROOM_CODE_LENGTH,
  SPOOK_START,
  TEAM_ORDER,
  type ActionType,
  type AwardEntry,
  type BaseHazardKind,
  type HauntOutcomeSummary,
  type LastSurvivorSummary,
  type LeaderboardEntry,
  type PhaseKind,
  type RunnerAnimState,
  type TeamId,
  type TeamPackSummary,
} from '@lane-wars/shared';
import { resolveBeat, type BeatPlayerOutcome } from './beat.js';
import { regenSpookEnergy, type PendingGhostHazard } from './ghosts.js';
import { assignLaneSlot, pickBalancedTeam } from './roles.js';
import type { SeededRng } from './rng.js';

export interface PlayerState {
  id: string;
  displayName: string;
  token: string;
  team: TeamId;
  laneSlot: number;
  hearts: number;
  maxHearts: number;
  dashCharges: number;
  alive: boolean;
  diedAtBeat: number | null;
  survivedBeats: number;
  distance: number;
  animState: RunnerAnimState;
  lastAction: ActionType;
  currentAction: ActionType | null;
  currentActionBeat: number;
  spookEnergy: number;
  hazardCooldownsUntil: Record<BaseHazardKind, number>;
  hauntPoints: number;
  hauntsPlaced: number;
  score: number;
  dodges: number;
  coinsCollected: number;
  dashesUsed: number;
  lastScoreDelta: number;
  dizzyUntilMs: number;
  lastOrbAtMs: number;
  lastHauntOutcome?: HauntOutcomeSummary & { expiresAtMs: number };
  connected: boolean;
  lastSeenAt: number;
  isBot: boolean;
}

export interface TeamLegionState {
  team: TeamId;
  laneIndex: number;
  legionHauntPoints: number;
  revivedOnce: boolean;
}

export type GameEvent =
  | { t: 'phase'; beat: number; from: PhaseKind; to: PhaseKind }
  | { t: 'death'; beat: number; team: TeamId; playerId: string; displayName: string }
  | { t: 'join'; beat: number; playerId: string; team: TeamId }
  | { t: 'combo'; beat: number; lane: TeamId; contributors: number }
  | { t: 'revival'; beat: number; team: TeamId; playerId: string; playerName: string; hearts: number };

export interface RoomOverlay {
  kind: 'phase' | 'hit' | 'combo' | 'revival';
  text: string;
  team?: TeamId;
  expiresAtMs: number;
}

export interface RevealBundle {
  winningTeam: TeamId | null;
  lastSurvivor: LastSurvivorSummary | null;
  awards: AwardEntry[];
  leaderboard: LeaderboardEntry[];
}

export interface RoomState {
  seed: number;
  roomCode: string;
  phase: PhaseKind;
  beat: number;
  elapsedMs: number;
  phaseElapsedMs: number;
  beatElapsedMs: number;
  nextHazardId: number;
  ghostHazards: PendingGhostHazard[];
  startingTeamCount: number;
  paused: boolean;
  mute: boolean;
  reduceMotion: boolean;
  players: Map<string, PlayerState>;
  teams: Record<TeamId, TeamLegionState>;
  eventLog: GameEvent[];
  overlay: RoomOverlay | null;
  revealCache: RevealBundle | null;
}

export function generateRoomCode(rng: SeededRng): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += alphabet[rng.nextInt(alphabet.length)]!;
  }
  return code;
}

function createTeamLegion(team: TeamId, laneIndex: number): TeamLegionState {
  return {
    team,
    laneIndex,
    legionHauntPoints: 0,
    revivedOnce: false,
  };
}

export function createRoomState(seed: number, roomCode: string): RoomState {
  return {
    seed,
    roomCode,
    phase: 'lobby',
    beat: 0,
    elapsedMs: 0,
    phaseElapsedMs: 0,
    beatElapsedMs: 0,
    nextHazardId: 1,
    ghostHazards: [],
    startingTeamCount: 0,
    paused: false,
    mute: false,
    reduceMotion: false,
    players: new Map(),
    teams: {
      red: createTeamLegion('red', 0),
      blue: createTeamLegion('blue', 1),
      green: createTeamLegion('green', 2),
    },
    eventLog: [],
    overlay: null,
    revealCache: null,
  };
}

export function appendEvents(log: readonly GameEvent[], incoming: readonly GameEvent[]): GameEvent[] {
  if (incoming.length === 0) return [...log];
  const merged = [...log, ...incoming];
  if (merged.length <= EVENT_LOG_LIMIT) {
    return merged;
  }
  const critical = merged.filter((e) => e.t === 'phase' || e.t === 'death' || e.t === 'revival');
  const recent = merged.slice(-(EVENT_LOG_LIMIT - Math.min(critical.length, 500)));
  return [...critical.slice(0, 500), ...recent].slice(-EVENT_LOG_LIMIT);
}

export function computeTeamSummaries(
  players: ReadonlyMap<string, PlayerState>,
  teams: Record<TeamId, TeamLegionState>,
): Record<TeamId, TeamPackSummary> {
  const summaries: Record<TeamId, TeamPackSummary> = {
    red: {
      team: 'red',
      aliveCount: 0,
      totalCount: 0,
      ghostCount: 0,
      topDistance: 0,
      revivedOnce: teams.red.revivedOnce,
    },
    blue: {
      team: 'blue',
      aliveCount: 0,
      totalCount: 0,
      ghostCount: 0,
      topDistance: 0,
      revivedOnce: teams.blue.revivedOnce,
    },
    green: {
      team: 'green',
      aliveCount: 0,
      totalCount: 0,
      ghostCount: 0,
      topDistance: 0,
      revivedOnce: teams.green.revivedOnce,
    },
  };

  for (const p of players.values()) {
    const s = summaries[p.team];
    s.totalCount += 1;
    if (p.alive) s.aliveCount += 1;
    else s.ghostCount += 1;
    if (p.distance > s.topDistance) s.topDistance = Number(p.distance.toFixed(1));
  }

  return summaries;
}

/**
 * Adds a player to the room, auto-balancing team unless a loopback-verified
 * `preferredTeam` is provided (used by Host `balance_lanes` bot spawning).
 */
export function addPlayerToRoom(
  state: RoomState,
  input: {
    id: string;
    displayName: string;
    token: string;
    isBot: boolean;
    nowMs: number;
    preferredTeam?: TeamId;
  },
): { state: RoomState; player: PlayerState } {
  const existingPlayers = Array.from(state.players.values());
  const team = input.preferredTeam ?? pickBalancedTeam(existingPlayers);
  const teamSizeBefore = existingPlayers.filter((p) => p.team === team).length;
  const player: PlayerState = {
    id: input.id,
    displayName: input.displayName,
    token: input.token,
    team,
    laneSlot: assignLaneSlot(teamSizeBefore),
    hearts: HEARTS,
    maxHearts: HEARTS,
    dashCharges: DASH_CHARGES_START,
    alive: true,
    diedAtBeat: null,
    survivedBeats: 0,
    distance: 0,
    animState: 'run',
    lastAction: 'hold',
    currentAction: null,
    currentActionBeat: -1,
    spookEnergy: SPOOK_START,
    hazardCooldownsUntil: {
      pothole: 0,
      banana: 0,
      fake_coin: 0,
      dhaka: 0,
      jhumka: 0,
      tram: 0,
    },
    hauntPoints: 0,
    hauntsPlaced: 0,
    score: 0,
    dodges: 0,
    coinsCollected: 0,
    dashesUsed: 0,
    lastScoreDelta: 0,
    dizzyUntilMs: 0,
    lastOrbAtMs: -10_000,
    connected: true,
    lastSeenAt: input.nowMs,
    isBot: input.isBot,
  };

  const nextPlayers = new Map(state.players);
  nextPlayers.set(player.id, player);

  return {
    player,
    state: {
      ...state,
      players: nextPlayers,
      eventLog: appendEvents(state.eventLog, [
        { t: 'join', beat: state.beat, playerId: player.id, team },
      ]),
    },
  };
}

export function removePlayerFromRoom(state: RoomState, playerId: string): RoomState {
  if (!state.players.has(playerId)) return state;
  const nextPlayers = new Map(state.players);
  nextPlayers.delete(playerId);
  return {
    ...state,
    players: nextPlayers,
  };
}

export function startMatch(state: RoomState): RoomState {
  if (state.phase !== 'lobby') return state;
  const teamPresence = new Set<TeamId>();
  for (const p of state.players.values()) teamPresence.add(p.team);

  return {
    ...state,
    phase: 'act1',
    beat: 0,
    elapsedMs: 0,
    phaseElapsedMs: 0,
    beatElapsedMs: 0,
    startingTeamCount: teamPresence.size,
    paused: false,
    overlay: {
      kind: 'phase',
      text: 'RUN! LAST LANE WINS!',
      expiresAtMs: 2200,
    },
    eventLog: appendEvents(state.eventLog, [
      { t: 'phase', beat: 0, from: 'lobby', to: 'act1' },
    ]),
  };
}

export function buildLeaderboard(players: ReadonlyMap<string, PlayerState>): LeaderboardEntry[] {
  return Array.from(players.values())
    .sort(
      (a, b) =>
        Number(b.alive) - Number(a.alive) ||
        b.score - a.score ||
        b.distance - a.distance ||
        a.displayName.localeCompare(b.displayName),
    )
    .map((p) => ({
      playerId: p.id,
      displayName: p.displayName,
      team: p.team,
      score: p.score,
      alive: p.alive,
    }));
}

export function computeRevealBundle(state: RoomState): RevealBundle {
  const leaderboard = buildLeaderboard(state.players);
  const playersArr = Array.from(state.players.values());
  const summaries = computeTeamSummaries(state.players, state.teams);

  const sortedTeams = TEAM_ORDER.map((t) => summaries[t])
    .filter((s) => s.totalCount > 0)
    .sort((a, b) => {
      if (b.aliveCount !== a.aliveCount) return b.aliveCount - a.aliveCount;
      const heartsA = playersArr
        .filter((p) => p.team === a.team && p.alive)
        .reduce((acc, p) => acc + p.hearts, 0);
      const heartsB = playersArr
        .filter((p) => p.team === b.team && p.alive)
        .reduce((acc, p) => acc + p.hearts, 0);
      if (heartsB !== heartsA) return heartsB - heartsA;
      return b.topDistance - a.topDistance;
    });

  const survivorCandidate = [...playersArr].sort(
    (a, b) =>
      Number(b.alive) - Number(a.alive) ||
      b.score - a.score ||
      b.hearts - a.hearts ||
      b.distance - a.distance ||
      b.survivedBeats - a.survivedBeats,
  )[0];

  // Surviving player with the highest points wins (also sets winningTeam when timer expires!).
  const winningTeam = survivorCandidate?.team ?? sortedTeams[0]?.team ?? null;

  const lastSurvivor: LastSurvivorSummary | null = survivorCandidate
    ? {
        playerId: survivorCandidate.id,
        displayName: survivorCandidate.displayName,
        team: survivorCandidate.team,
        hearts: survivorCandidate.hearts,
        distance: Number(survivorCandidate.distance.toFixed(1)),
        survivedBeats: survivorCandidate.survivedBeats,
      }
    : null;

  const awards: AwardEntry[] = [];
  if (lastSurvivor) {
    awards.push({
      id: 'last_survivor',
      title: 'Last Survivor',
      winnerName: lastSurvivor.displayName,
      team: lastSurvivor.team,
      detail: lastSurvivor.hearts > 0 ? `${lastSurvivor.hearts} ♥ left` : `${lastSurvivor.survivedBeats} beats`,
    });
  }

  const topCoins = [...playersArr].sort((a, b) => b.coinsCollected - a.coinsCollected)[0];
  if (topCoins && topCoins.coinsCollected > 0) {
    awards.push({
      id: 'coin_magnet',
      title: 'Coin Magnet',
      winnerName: topCoins.displayName,
      team: topCoins.team,
      detail: `${topCoins.coinsCollected} coin streaks`,
    });
  }

  const topGhost = [...playersArr].sort((a, b) => b.hauntPoints - a.hauntPoints)[0];
  if (topGhost && topGhost.hauntPoints > 0) {
    awards.push({
      id: 'ghost_of_the_night',
      title: 'Ghost of the Night',
      winnerName: topGhost.displayName,
      team: topGhost.team,
      detail: `${topGhost.hauntPoints} haunt pts`,
    });
  }

  const topDash = [...playersArr].sort((a, b) => b.dashesUsed - a.dashesUsed)[0];
  if (topDash && topDash.dashesUsed > 0) {
    awards.push({
      id: 'dash_master',
      title: 'Dash Master',
      winnerName: topDash.displayName,
      team: topDash.team,
      detail: `${topDash.dashesUsed} dashes`,
    });
  }

  const topDodger = [...playersArr].sort((a, b) => b.dodges - a.dodges)[0];
  if (topDodger && topDodger.dodges > 0) {
    awards.push({
      id: 'iron_runner',
      title: 'Iron Runner',
      winnerName: topDodger.displayName,
      team: topDodger.team,
      detail: `${topDodger.dodges} clean dodges`,
    });
  }

  return {
    winningTeam,
    lastSurvivor,
    awards,
    leaderboard,
  };
}

export function transitionPhase(state: RoomState, to: PhaseKind): RoomState {
  if (state.phase === to) return state;
  if (to === 'epilogue') return endMatch(state);

  const overlayText =
    to === 'act2'
      ? 'SPEED RAMP! GHOSTS RISE!'
      : to === 'act3'
        ? 'SUDDEN DEATH!'
        : 'RUN! LAST LANE WINS!';

  return {
    ...state,
    phase: to,
    phaseElapsedMs: 0,
    beatElapsedMs: 0,
    overlay: {
      kind: 'phase',
      text: overlayText,
      expiresAtMs: state.elapsedMs + 2200,
    },
    eventLog: appendEvents(state.eventLog, [
      { t: 'phase', beat: state.beat, from: state.phase, to },
    ]),
  };
}

export function skipCurrentAct(state: RoomState): RoomState {
  switch (state.phase) {
    case 'act1':
      return transitionPhase(state, 'act2');
    case 'act2':
      return transitionPhase(state, 'act3');
    case 'act3':
      return endMatch(state);
    case 'lobby':
    case 'epilogue':
      return state;
  }
}

export function endMatch(state: RoomState): RoomState {
  if (state.phase === 'epilogue') return state;
  const revealCache = computeRevealBundle(state);
  return {
    ...state,
    phase: 'epilogue',
    paused: false,
    revealCache,
    overlay: {
      kind: 'phase',
      text: 'MATCH OVER!',
      expiresAtMs: state.elapsedMs + 3000,
    },
    eventLog: appendEvents(state.eventLog, [
      { t: 'phase', beat: state.beat, from: state.phase, to: 'epilogue' },
    ]),
  };
}

/**
 * Resets a room back to Lobby with a fresh seed while keeping connected seats and roomCode.
 */
export function resetRoomForNewMatch(state: RoomState, newSeed: number): RoomState {
  const nextPlayers = new Map<string, PlayerState>();
  const teamCounters: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };

  for (const [id, p] of state.players) {
    const slot = assignLaneSlot(teamCounters[p.team]);
    teamCounters[p.team] += 1;
    nextPlayers.set(id, {
      ...p,
      laneSlot: slot,
      hearts: HEARTS,
      maxHearts: HEARTS,
      dashCharges: DASH_CHARGES_START,
      alive: true,
      diedAtBeat: null,
      survivedBeats: 0,
      distance: 0,
      animState: 'run',
      lastAction: 'hold',
      currentAction: null,
      currentActionBeat: -1,
      spookEnergy: SPOOK_START,
      hazardCooldownsUntil: {
        pothole: 0,
        banana: 0,
        fake_coin: 0,
        dhaka: 0,
        jhumka: 0,
        tram: 0,
      },
      hauntPoints: 0,
      hauntsPlaced: 0,
      score: 0,
      dodges: 0,
      coinsCollected: 0,
      dashesUsed: 0,
      lastScoreDelta: 0,
      dizzyUntilMs: 0,
      lastOrbAtMs: -10_000,
      lastHauntOutcome: undefined,
    });
  }

  return {
    ...createRoomState(newSeed, state.roomCode),
    mute: state.mute,
    reduceMotion: state.reduceMotion,
    players: nextPlayers,
  };
}

export interface RevivedNotice {
  team: TeamId;
  playerId: string;
  playerName: string;
}

export interface TickResult {
  state: RoomState;
  beatResolved: boolean;
  playerOutcomes: BeatPlayerOutcome[];
  revivals: RevivedNotice[];
  phaseChangedTo: PhaseKind | null;
  matchEnded: boolean;
}

export function stepSimulation(state: RoomState, deltaMs: number): TickResult {
  if (state.phase === 'lobby' || state.phase === 'epilogue' || state.paused) {
    return {
      state,
      beatResolved: false,
      playerOutcomes: [],
      revivals: [],
      phaseChangedTo: null,
      matchEnded: false,
    };
  }

  const nextElapsed = state.elapsedMs + deltaMs;
  const nextPhaseElapsed = state.phaseElapsedMs + deltaMs;
  let nextState: RoomState = regenSpookEnergy(
    {
      ...state,
      elapsedMs: nextElapsed,
      phaseElapsedMs: nextPhaseElapsed,
      beatElapsedMs: state.beatElapsedMs + deltaMs,
      overlay: state.overlay && nextElapsed < state.overlay.expiresAtMs ? state.overlay : null,
    },
    deltaMs,
  );

  let phaseChangedTo: PhaseKind | null = null;
  let beatResolved = false;
  let playerOutcomes: BeatPlayerOutcome[] = [];
  let revivals: RevivedNotice[] = [];

  if (nextState.beatElapsedMs >= BEAT_MS) {
    const carryMs = nextState.beatElapsedMs - BEAT_MS;
    const resolved = resolveBeat(nextState);
    nextState = {
      ...resolved.state,
      beatElapsedMs: carryMs,
      eventLog: appendEvents(resolved.state.eventLog, resolved.events),
    };
    beatResolved = true;
    playerOutcomes = resolved.playerOutcomes;
    revivals = resolved.revivals;
  }

  // Last-lane-standing victory check (solo tests stay alive until 0 living players).
  const livingTeams = new Set<TeamId>();
  for (const p of nextState.players.values()) {
    if (p.alive) livingTeams.add(p.team);
  }
  const doneByElimination =
    livingTeams.size === 0 || (nextState.startingTeamCount >= 2 && livingTeams.size <= 1);

  if (nextState.players.size > 0 && doneByElimination) {
    nextState = endMatch(nextState);
    return {
      state: nextState,
      beatResolved,
      playerOutcomes,
      revivals,
      phaseChangedTo: 'epilogue',
      matchEnded: true,
    };
  }

  if (
    nextState.elapsedMs >= MAX_MATCH_DURATION_S * 1000 ||
    (nextState.phase === 'act3' && nextState.phaseElapsedMs >= ACT_III_DURATION_S * 1000)
  ) {
    nextState = endMatch(nextState);
    return {
      state: nextState,
      beatResolved,
      playerOutcomes,
      revivals,
      phaseChangedTo: 'epilogue',
      matchEnded: true,
    };
  }

  if (nextState.phase === 'act1' && nextState.phaseElapsedMs >= ACT_I_DURATION_S * 1000) {
    nextState = transitionPhase(nextState, 'act2');
    phaseChangedTo = 'act2';
  } else if (nextState.phase === 'act2' && nextState.phaseElapsedMs >= ACT_II_DURATION_S * 1000) {
    nextState = transitionPhase(nextState, 'act3');
    phaseChangedTo = 'act3';
  }

  return {
    state: nextState,
    beatResolved,
    playerOutcomes,
    revivals,
    phaseChangedTo,
    matchEnded: false,
  };
}
