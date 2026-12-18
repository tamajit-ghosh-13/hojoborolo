import {
  ACT_I_DURATION_S,
  ACT_II_DURATION_S,
  ACT_III_DURATION_S,
  AUDIT_EVERY_S,
  BEAT_MS,
  CHIPS_START,
  DASH_CHARGES_START,
  EVENT_LOG_LIMIT,
  HEARTS,
  ROOM_CODE_LENGTH,
  SPOOK_START,
  TEAM_ORDER,
  THE_DROP_DURATION_S,
  WINDOW_ROTATE_S,
  type ActionType,
  type AwardEntry,
  type BaseHazardKind,
  type DefectorReveal,
  type LeaderboardEntry,
  type PhaseKind,
  type RoleKind,
  type RunnerAnimState,
  type TeamId,
  type WindowKind,
} from '@lane-wars/shared';
import {
  openAudit,
  resolveAudit,
  type ActiveAuditState,
  type AuditTeamOutcome,
} from './audit.js';
import { resolveBeat, type BeatPlayerOutcome } from './beat.js';
import { regenSpookEnergy, type PendingGhostHazard } from './ghosts.js';
import { assignRolesAndWindows, pickBalancedTeam, rotateWindows } from './roles.js';
import type { SeededRng } from './rng.js';
import { pickDefectorRoast } from './roasts.js';

export interface PlayerState {
  id: string;
  displayName: string;
  token: string;
  team: TeamId;
  role: RoleKind;
  wasGlitched: boolean;
  windowKind: WindowKind;
  isFreeGhost: boolean;
  ejectedAtBeat: number | null;
  ejectedAtMs: number | null;
  spookEnergy: number;
  hazardCooldownsUntil: Record<BaseHazardKind, number>;
  hauntPoints: number;
  hauntsPlaced: number;
  score: number;
  chips: number;
  connected: boolean;
  lastSeenAt: number;
  isBot: boolean;
  seedOffset: number;
  currentVote: ActionType | null;
  currentVoteBeat: number;
  currentDouble: boolean;
  lastVoteElapsedMs: number;
  correctVotes: number;
  totalVotes: number;
  contrarianPoints: number;
  glitchedWrongVotes: number;
  heartsCaused: number;
  lastScoreDelta: number;
}

export interface TeamRunnerState {
  team: TeamId;
  laneIndex: number;
  hearts: number;
  maxHearts: number;
  shield: number;
  dashCharges: number;
  alive: boolean;
  distrustUntilMs: number;
  legionHauntPoints: number;
  revivedOnce: boolean;
  state: RunnerAnimState;
  distance: number;
  lastAction: ActionType;
  lastActionBeat: number;
  diedAtBeat: number | null;
}

export type GameEvent =
  | { t: 'phase'; beat: number; from: PhaseKind; to: PhaseKind }
  | { t: 'death'; beat: number; team: TeamId; heartsLeft: number }
  | { t: 'chaos'; beat: number; team: TeamId; action: ActionType }
  | { t: 'join'; beat: number; playerId: string; team: TeamId }
  | { t: 'audit'; beat: number; team: TeamId; ejectedId: string | null; wasDefector: boolean | null }
  | { t: 'combo'; beat: number; lane: TeamId; contributors: number }
  | { t: 'revival'; beat: number; team: TeamId; hearts: number };

export interface RoomOverlay {
  kind: 'chaos' | 'phase' | 'hit' | 'audit' | 'combo' | 'revival';
  text: string;
  team?: TeamId;
  expiresAtMs: number;
}

export interface RevealBundle {
  winningTeam: TeamId | null;
  defectors: DefectorReveal[];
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
  windowRotateElapsedMs: number;
  auditElapsedMs: number;
  nextAuditId: number;
  activeAudit: ActiveAuditState | null;
  nextHazardId: number;
  ghostHazards: PendingGhostHazard[];
  paused: boolean;
  mute: boolean;
  reduceMotion: boolean;
  players: Map<string, PlayerState>;
  runners: Record<TeamId, TeamRunnerState>;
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

function createInitialRunner(team: TeamId, laneIndex: number): TeamRunnerState {
  return {
    team,
    laneIndex,
    hearts: HEARTS,
    maxHearts: HEARTS,
    shield: 0,
    dashCharges: DASH_CHARGES_START,
    alive: true,
    distrustUntilMs: 0,
    legionHauntPoints: 0,
    revivedOnce: false,
    state: 'run',
    distance: 0,
    lastAction: 'hold',
    lastActionBeat: -1,
    diedAtBeat: null,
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
    windowRotateElapsedMs: 0,
    auditElapsedMs: 0,
    nextAuditId: 1,
    activeAudit: null,
    nextHazardId: 1,
    ghostHazards: [],
    paused: false,
    mute: false,
    reduceMotion: false,
    players: new Map(),
    runners: {
      red: createInitialRunner('red', 0),
      blue: createInitialRunner('blue', 1),
      green: createInitialRunner('green', 2),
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
  const critical = merged.filter((e) => e.t === 'phase' || e.t === 'death' || e.t === 'audit');
  const recent = merged.slice(-(EVENT_LOG_LIMIT - Math.min(critical.length, 500)));
  const combined = [...critical.slice(0, 500), ...recent];
  return combined.slice(-EVENT_LOG_LIMIT);
}

/**
 * Adds a player (or late joiner during Act I/II/III). Late joiners are always Crew
 * and never Defector or Glitched.
 */
export function addPlayerToRoom(
  state: RoomState,
  input: { id: string; displayName: string; token: string; isBot: boolean; nowMs: number },
): { state: RoomState; player: PlayerState } {
  const existingPlayers = Array.from(state.players.values());
  const team = pickBalancedTeam(existingPlayers);
  const player: PlayerState = {
    id: input.id,
    displayName: input.displayName,
    token: input.token,
    team,
    role: 'crew',
    wasGlitched: false,
    windowKind: 'eyes',
    isFreeGhost: false,
    ejectedAtBeat: null,
    ejectedAtMs: null,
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
    chips: CHIPS_START,
    connected: true,
    lastSeenAt: input.nowMs,
    isBot: input.isBot,
    seedOffset: state.players.size + 1,
    currentVote: null,
    currentVoteBeat: -1,
    currentDouble: false,
    lastVoteElapsedMs: -10_000,
    correctVotes: 0,
    totalVotes: 0,
    contrarianPoints: 0,
    glitchedWrongVotes: 0,
    heartsCaused: 0,
    lastScoreDelta: 0,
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

  let nextAudit = state.activeAudit;
  if (nextAudit) {
    const nextVotes = new Map<string, string | null>();
    for (const [voterId, targetId] of nextAudit.votes) {
      if (voterId === playerId || targetId === playerId) continue;
      nextVotes.set(voterId, targetId);
    }
    nextAudit = { ...nextAudit, votes: nextVotes };
  }

  return {
    ...state,
    players: nextPlayers,
    activeAudit: nextAudit,
  };
}

export function startMatch(state: RoomState, rng: SeededRng): RoomState {
  if (state.phase !== 'lobby') return state;
  const assigned = assignRolesAndWindows(Array.from(state.players.values()), rng);
  const nextPlayers = new Map<string, PlayerState>();
  for (const p of assigned) {
    nextPlayers.set(p.id, p);
  }

  return {
    ...state,
    phase: 'act1',
    beat: 0,
    elapsedMs: 0,
    phaseElapsedMs: 0,
    beatElapsedMs: 0,
    windowRotateElapsedMs: 0,
    auditElapsedMs: 0,
    paused: false,
    players: nextPlayers,
    overlay: {
      kind: 'phase',
      text: 'ACT I: TRUST YOUR EYES',
      expiresAtMs: 2200,
    },
    eventLog: appendEvents(state.eventLog, [
      { t: 'phase', beat: 0, from: 'lobby', to: 'act1' },
    ]),
  };
}

export function buildLeaderboard(players: ReadonlyMap<string, PlayerState>): LeaderboardEntry[] {
  return Array.from(players.values())
    .sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName))
    .map((p) => ({
      playerId: p.id,
      displayName: p.displayName,
      team: p.team,
      score: p.score,
    }));
}

export function computeRevealBundle(state: RoomState): RevealBundle {
  const leaderboard = buildLeaderboard(state.players);
  const playersArr = Array.from(state.players.values());

  const runnersSorted = TEAM_ORDER.map((t) => state.runners[t]).sort(
    (a, b) =>
      Number(b.alive) - Number(a.alive) ||
      b.hearts - a.hearts ||
      b.distance - a.distance,
  );
  const winningTeam = runnersSorted[0]?.team ?? null;

  const defectors: DefectorReveal[] = playersArr
    .filter((p) => p.role === 'defector')
    .sort((a, b) => b.heartsCaused - a.heartsCaused || b.score - a.score)
    .map((p, idx) => ({
      playerId: p.id,
      displayName: p.displayName,
      team: p.team,
      heartsCaused: p.heartsCaused,
      score: p.score,
      roast: pickDefectorRoast(idx),
    }));

  const awards: AwardEntry[] = [];

  const topTrusted = [...playersArr]
    .filter((p) => p.role === 'crew')
    .sort((a, b) => b.correctVotes - a.correctVotes)[0];
  if (topTrusted) {
    awards.push({
      id: 'most_trusted',
      title: 'Most Trusted',
      winnerName: topTrusted.displayName,
      team: topTrusted.team,
      detail: `${topTrusted.correctVotes} safe calls`,
    });
  }

  const topBetrayer = defectors.find((d) => {
    const p = state.players.get(d.playerId);
    return p && !p.isFreeGhost;
  }) ?? defectors[0];
  if (topBetrayer) {
    awards.push({
      id: 'biggest_betrayer',
      title: 'Biggest Betrayer',
      winnerName: topBetrayer.displayName,
      team: topBetrayer.team,
      detail: `${topBetrayer.heartsCaused} hearts drained`,
    });
  }

  const topContrarian = [...playersArr].sort((a, b) => b.contrarianPoints - a.contrarianPoints)[0];
  if (topContrarian && topContrarian.contrarianPoints > 0) {
    awards.push({
      id: 'contrarian_genius',
      title: 'Contrarian Genius',
      winnerName: topContrarian.displayName,
      team: topContrarian.team,
      detail: `${topContrarian.contrarianPoints} pts against the crowd`,
    });
  }

  const topCursed = [...playersArr]
    .filter((p) => p.wasGlitched)
    .sort((a, b) => b.glitchedWrongVotes - a.glitchedWrongVotes)[0];
  if (topCursed) {
    awards.push({
      id: 'cursed_eyes',
      title: 'Cursed Eyes',
      winnerName: topCursed.displayName,
      team: topCursed.team,
      detail: `${topCursed.glitchedWrongVotes} glitched misleads`,
    });
  }

  const topGhost = [...playersArr]
    .filter((p) => p.hauntPoints > 0)
    .sort((a, b) => b.hauntPoints - a.hauntPoints)[0];
  if (topGhost) {
    awards.push({
      id: 'ghost_of_the_night',
      title: 'Ghost of the Night',
      winnerName: topGhost.displayName,
      team: topGhost.team,
      detail: `${topGhost.hauntPoints} haunt pts`,
    });
  }

  return {
    winningTeam,
    defectors,
    awards,
    leaderboard,
  };
}

export function transitionPhase(state: RoomState, to: PhaseKind): RoomState {
  if (state.phase === to) return state;
  if (to === 'epilogue') {
    return endMatch(state);
  }

  const overlayText =
    to === 'the_drop'
      ? 'SABOTAGE DETECTED!'
      : to === 'act2'
        ? 'ACT II: THE HUNT'
        : to === 'act3'
          ? 'ACT III: SUDDEN DEATH'
          : 'ACT I: TRUST YOUR EYES';

  return {
    ...state,
    phase: to,
    phaseElapsedMs: 0,
    beatElapsedMs: 0,
    auditElapsedMs: 0,
    overlay: {
      kind: 'phase',
      text: overlayText,
      expiresAtMs: state.elapsedMs + (to === 'the_drop' ? THE_DROP_DURATION_S * 1000 : 2400),
    },
    eventLog: appendEvents(state.eventLog, [
      { t: 'phase', beat: state.beat, from: state.phase, to },
    ]),
  };
}

export function skipCurrentAct(state: RoomState): RoomState {
  switch (state.phase) {
    case 'act1':
      return transitionPhase(state, 'the_drop');
    case 'the_drop':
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
    activeAudit: null,
    paused: false,
    revealCache,
    overlay: {
      kind: 'phase',
      text: 'THE REVEAL',
      expiresAtMs: state.elapsedMs + 3000,
    },
    eventLog: appendEvents(state.eventLog, [
      { t: 'phase', beat: state.beat, from: state.phase, to: 'epilogue' },
    ]),
  };
}

/**
 * Resets a finished or active room back to the Lobby with a fresh seed while
 * preserving existing players' seats, connections, and re-balanced teams.
 */
export function resetRoomForNewMatch(state: RoomState, newSeed: number): RoomState {
  const nextPlayers = new Map<string, PlayerState>();
  for (const [id, p] of state.players) {
    nextPlayers.set(id, {
      ...p,
      role: 'crew',
      wasGlitched: false,
      windowKind: 'eyes',
      isFreeGhost: false,
      ejectedAtBeat: null,
      ejectedAtMs: null,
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
      chips: CHIPS_START,
      currentVote: null,
      currentVoteBeat: -1,
      currentDouble: false,
      lastVoteElapsedMs: -10_000,
      correctVotes: 0,
      totalVotes: 0,
      contrarianPoints: 0,
      glitchedWrongVotes: 0,
      heartsCaused: 0,
      lastScoreDelta: 0,
    });
  }

  return {
    ...createRoomState(newSeed, state.roomCode),
    mute: state.mute,
    reduceMotion: state.reduceMotion,
    players: nextPlayers,
  };
}

export interface TickResult {
  state: RoomState;
  beatResolved: boolean;
  playerOutcomes: BeatPlayerOutcome[];
  auditOpened: boolean;
  auditOutcomes: AuditTeamOutcome[];
  revivedTeams: TeamId[];
  phaseChangedTo: PhaseKind | null;
  matchEnded: boolean;
}

/**
 * Advances simulation by deltaMs using pure state updates.
 * Drives Act I -> The Drop -> Act II -> Act III -> Epilogue, 75 s Audit cycles,
 * 45 s window rotation, and 1.2 s beat resolution.
 */
export function stepSimulation(state: RoomState, deltaMs: number, rng: SeededRng): TickResult {
  if (state.phase === 'lobby' || state.phase === 'epilogue' || state.paused) {
    return {
      state,
      beatResolved: false,
      playerOutcomes: [],
      auditOpened: false,
      auditOutcomes: [],
      revivedTeams: [],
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
      overlay: state.overlay && nextElapsed < state.overlay.expiresAtMs ? state.overlay : null,
    },
    deltaMs,
  );

  let phaseChangedTo: PhaseKind | null = null;
  let auditOpened = false;
  let auditOutcomes: AuditTeamOutcome[] = [];
  let revivedTeams: TeamId[] = [];

  if (nextState.phase === 'the_drop') {
    if (nextPhaseElapsed >= THE_DROP_DURATION_S * 1000) {
      nextState = transitionPhase(nextState, 'act2');
      nextState = openAudit(nextState);
      auditOpened = Boolean(nextState.activeAudit);
      phaseChangedTo = 'act2';
    }
    return {
      state: nextState,
      beatResolved: false,
      playerOutcomes: [],
      auditOpened,
      auditOutcomes,
      revivedTeams,
      phaseChangedTo,
      matchEnded: false,
    };
  }

  const nextBeatElapsed = nextState.beatElapsedMs + deltaMs;
  const nextRotateElapsed = nextState.windowRotateElapsedMs + deltaMs;
  const nextAuditElapsed = nextState.auditElapsedMs + deltaMs;

  nextState = {
    ...nextState,
    beatElapsedMs: nextBeatElapsed,
    windowRotateElapsedMs: nextRotateElapsed,
    auditElapsedMs: nextAuditElapsed,
  };

  if (nextRotateElapsed >= WINDOW_ROTATE_S * 1000) {
    const rotated = rotateWindows(Array.from(nextState.players.values()), rng);
    const rotatedMap = new Map<string, PlayerState>();
    for (const p of rotated) {
      rotatedMap.set(p.id, p);
    }
    nextState = {
      ...nextState,
      windowRotateElapsedMs: nextRotateElapsed - WINDOW_ROTATE_S * 1000,
      players: rotatedMap,
    };
  }

  // Handle active audit expiry or periodic audit opening in Act II / Act III.
  if (nextState.activeAudit && nextElapsed >= nextState.activeAudit.endsAtMs) {
    const resolvedAudit = resolveAudit(nextState);
    nextState = resolvedAudit.state;
    auditOutcomes = resolvedAudit.outcomes;
  } else if (
    !nextState.activeAudit &&
    (nextState.phase === 'act2' || nextState.phase === 'act3') &&
    nextAuditElapsed >= AUDIT_EVERY_S * 1000
  ) {
    nextState = openAudit(nextState);
    auditOpened = Boolean(nextState.activeAudit);
  }

  let beatResolved = false;
  let playerOutcomes: BeatPlayerOutcome[] = [];

  if (nextState.beatElapsedMs >= BEAT_MS) {
    const carryMs = nextState.beatElapsedMs - BEAT_MS;
    const resolved = resolveBeat(nextState, rng);
    nextState = {
      ...resolved.state,
      beatElapsedMs: carryMs,
      eventLog: appendEvents(resolved.state.eventLog, resolved.events),
    };
    beatResolved = true;
    playerOutcomes = resolved.playerOutcomes;
    revivedTeams = resolved.revivedTeams;
  }

  const anyAlive = TEAM_ORDER.some((t) => nextState.runners[t].alive);
  if (!anyAlive) {
    nextState = endMatch(nextState);
    return {
      state: nextState,
      beatResolved,
      playerOutcomes,
      auditOpened,
      auditOutcomes,
      revivedTeams,
      phaseChangedTo: 'epilogue',
      matchEnded: true,
    };
  }

  if (nextState.phase === 'act1' && nextState.phaseElapsedMs >= ACT_I_DURATION_S * 1000) {
    nextState = transitionPhase(nextState, 'the_drop');
    phaseChangedTo = 'the_drop';
  } else if (nextState.phase === 'act2' && nextState.phaseElapsedMs >= ACT_II_DURATION_S * 1000) {
    nextState = transitionPhase(nextState, 'act3');
    phaseChangedTo = 'act3';
  } else if (nextState.phase === 'act3' && nextState.phaseElapsedMs >= ACT_III_DURATION_S * 1000) {
    nextState = endMatch(nextState);
    return {
      state: nextState,
      beatResolved,
      playerOutcomes,
      auditOpened,
      auditOutcomes,
      revivedTeams,
      phaseChangedTo: 'epilogue',
      matchEnded: true,
    };
  }

  return {
    state: nextState,
    beatResolved,
    playerOutcomes,
    auditOpened,
    auditOutcomes,
    revivedTeams,
    phaseChangedTo,
    matchEnded: false,
  };
}
