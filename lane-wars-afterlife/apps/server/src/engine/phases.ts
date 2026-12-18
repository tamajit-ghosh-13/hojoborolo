import {
  ACT_I_TOTAL_BEATS,
  BEAT_MS,
  CHIPS_START,
  DASH_CHARGES_START,
  EVENT_LOG_LIMIT,
  HEARTS,
  ROOM_CODE_LENGTH,
  TEAM_ORDER,
  WINDOW_ROTATE_S,
  type ActionType,
  type AwardEntry,
  type DefectorReveal,
  type LeaderboardEntry,
  type PhaseKind,
  type RoleKind,
  type RunnerAnimState,
  type TeamId,
  type WindowKind,
} from '@lane-wars/shared';
import { assignRolesAndWindows, pickBalancedTeam, rotateWindows } from './roles.js';
import { resolveBeat, type BeatPlayerOutcome } from './beat.js';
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
  score: number;
  chips: number;
  connected: boolean;
  lastSeenAt: number;
  isBot: boolean;
  seedOffset: number;
  currentVote: ActionType | null;
  currentVoteBeat: number;
  currentDouble: boolean;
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
  dashCharges: number;
  alive: boolean;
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
  | { t: 'join'; beat: number; playerId: string; team: TeamId };

export interface RoomOverlay {
  kind: 'chaos' | 'phase' | 'hit';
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
  beatElapsedMs: number;
  windowRotateElapsedMs: number;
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
    dashCharges: DASH_CHARGES_START,
    alive: true,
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
    beatElapsedMs: 0,
    windowRotateElapsedMs: 0,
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
  // Keep critical phase and death events when pruning older rolling entries.
  const critical = merged.filter((e) => e.t === 'phase' || e.t === 'death');
  const recent = merged.slice(-(EVENT_LOG_LIMIT - Math.min(critical.length, 500)));
  const combined = [...critical.slice(0, 500), ...recent];
  return combined.slice(-EVENT_LOG_LIMIT);
}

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
    score: 0,
    chips: CHIPS_START,
    connected: true,
    lastSeenAt: input.nowMs,
    isBot: input.isBot,
    seedOffset: state.players.size + 1,
    currentVote: null,
    currentVoteBeat: -1,
    currentDouble: false,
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
  return {
    ...state,
    players: nextPlayers,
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
    beatElapsedMs: 0,
    windowRotateElapsedMs: 0,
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

  const topBetrayer = defectors[0];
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

  return {
    winningTeam,
    defectors,
    awards,
    leaderboard,
  };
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
      text: 'THE REVEAL',
      expiresAtMs: state.elapsedMs + 3000,
    },
    eventLog: appendEvents(state.eventLog, [
      { t: 'phase', beat: state.beat, from: state.phase, to: 'epilogue' },
    ]),
  };
}

export interface TickResult {
  state: RoomState;
  beatResolved: boolean;
  playerOutcomes: BeatPlayerOutcome[];
  matchEnded: boolean;
}

/**
 * Advances simulation by deltaMs using pure state updates.
 * Resolves beats at BEAT_MS boundaries, rotates windows every WINDOW_ROTATE_S,
 * and ends Act I when all runners die or ACT_I_TOTAL_BEATS is reached.
 */
export function stepSimulation(state: RoomState, deltaMs: number, rng: SeededRng): TickResult {
  if (state.phase !== 'act1' || state.paused) {
    return { state, beatResolved: false, playerOutcomes: [], matchEnded: false };
  }

  const nextElapsed = state.elapsedMs + deltaMs;
  const nextBeatElapsed = state.beatElapsedMs + deltaMs;
  const nextRotateElapsed = state.windowRotateElapsedMs + deltaMs;

  let nextState: RoomState = {
    ...state,
    elapsedMs: nextElapsed,
    beatElapsedMs: nextBeatElapsed,
    windowRotateElapsedMs: nextRotateElapsed,
    overlay: state.overlay && nextElapsed < state.overlay.expiresAtMs ? state.overlay : null,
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

  if (nextState.beatElapsedMs < BEAT_MS) {
    return { state: nextState, beatResolved: false, playerOutcomes: [], matchEnded: false };
  }

  const carryMs = nextState.beatElapsedMs - BEAT_MS;
  const resolved = resolveBeat(nextState, rng);
  nextState = {
    ...resolved.state,
    beatElapsedMs: carryMs,
    eventLog: appendEvents(resolved.state.eventLog, resolved.events),
  };

  const anyAlive = TEAM_ORDER.some((t) => nextState.runners[t].alive);
  if (!anyAlive || nextState.beat >= ACT_I_TOTAL_BEATS) {
    nextState = endMatch(nextState);
    return {
      state: nextState,
      beatResolved: true,
      playerOutcomes: resolved.playerOutcomes,
      matchEnded: true,
    };
  }

  return {
    state: nextState,
    beatResolved: true,
    playerOutcomes: resolved.playerOutcomes,
    matchEnded: false,
  };
}
