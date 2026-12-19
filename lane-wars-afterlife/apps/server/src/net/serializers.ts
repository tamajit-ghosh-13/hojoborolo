import {
  ACTION_ORDER,
  BEAT_MS,
  MAX_MATCH_DURATION_S,
  REVIVAL_COST,
  RUNNER_STATES,
  SPOOK_MAX,
  TEAM_ORDER,
  type GhostSpectatorRunnerTuple,
  type GhostStateMessage,
  type HostStateMessage,
  type IncomingGhostHazard,
  type LaneComboStatus,
  type LeaderboardEntry,
  type PackRunnerTuple,
  type ProjectorGhostHazard,
  type ProjectorObstacle,
  type ServerProjectorMessage,
  type SnapshotMessage,
  type TeamId,
  type TeamPackSummary,
  type UpcomingObstacle,
} from '@lane-wars/shared';
import { getLaneComboStatuses, isLaneAlive, isPlayerGhost } from '../engine/ghosts.js';
import { buildLeaderboard, computeTeamSummaries, type RoomState } from '../engine/phases.js';
import { getObstacleAtBeat } from '../engine/road.js';

export type SnapshotPayload = SnapshotMessage;
export type ProjectorFramePayload = Extract<ServerProjectorMessage, { t: 'frame' }>;

const MAX_GHOST_PREVIEW_RUNNERS_PER_LANE = 8;

export interface PhoneTickCache {
  beatProgress: number;
  aliveCount: number;
  teamAliveCounts: Record<TeamId, number>;
  laneObstacles: Record<TeamId, UpcomingObstacle[]>;
  laneHazards: Record<TeamId, IncomingGhostHazard[]>;
  laneCombo: Record<TeamId, LaneComboStatus>;
  laneRunners: Record<TeamId, GhostSpectatorRunnerTuple[]>;
}

export interface SharedTickCache extends PhoneTickCache {
  teams: Record<TeamId, TeamPackSummary>;
  ticker: LeaderboardEntry[];
  pack: PackRunnerTuple[];
}

function buildLaneObstacles(state: RoomState, beatProgress: number): Record<TeamId, UpcomingObstacle[]> {
  const result: Record<TeamId, UpcomingObstacle[]> = { red: [], blue: [], green: [] };
  if (state.phase === 'lobby' || state.phase === 'epilogue') return result;

  const remainingMs = Math.max(0, Math.round((1 - beatProgress) * BEAT_MS));
  for (const team of TEAM_ORDER) {
    for (let offset = 0; offset <= 3; offset += 1) {
      const obs = getObstacleAtBeat(state.seed, team, state.beat + offset);
      if (obs !== null) {
        result[team].push({
          beatOffset: offset,
          etaMs: remainingMs + offset * BEAT_MS,
          obstacle: obs,
        });
      }
    }
  }
  return result;
}

function buildLaneHazards(state: RoomState): Record<TeamId, IncomingGhostHazard[]> {
  const result: Record<TeamId, IncomingGhostHazard[]> = { red: [], blue: [], green: [] };
  for (const h of state.ghostHazards) {
    result[h.lane].push({
      id: h.id,
      hazard: h.hazard,
      telegraphRemainingMs: Math.max(0, Math.round(h.liveAtMs - state.elapsedMs)),
      isCombo: h.isCombo,
    });
  }
  return result;
}

function buildGhostLaneRunners(state: RoomState): Record<TeamId, GhostSpectatorRunnerTuple[]> {
  const result: Record<TeamId, GhostSpectatorRunnerTuple[]> = { red: [], blue: [], green: [] };
  const buckets: Record<TeamId, Array<{ name: string; slot: number; dist: number; hearts: number; stateIdx: number }>> = {
    red: [],
    blue: [],
    green: [],
  };
  const avgDist: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };

  for (const p of state.players.values()) {
    if (!p.alive) continue;
    buckets[p.team].push({
      name: p.displayName,
      slot: Number(p.laneSlot.toFixed(2)),
      dist: p.distance,
      hearts: p.hearts,
      stateIdx: Math.max(0, RUNNER_STATES.indexOf(p.animState)),
    });
    avgDist[p.team] += p.distance;
  }

  for (const team of TEAM_ORDER) {
    const list = buckets[team];
    if (list.length === 0) continue;
    const center = avgDist[team] / list.length;
    list.sort((a, b) => b.dist - a.dist);
    result[team] = list.slice(0, MAX_GHOST_PREVIEW_RUNNERS_PER_LANE).map((r) => [
      r.name,
      r.slot,
      Math.max(-24, Math.min(24, Math.round(r.dist - center))),
      r.hearts,
      r.stateIdx,
    ]);
  }
  return result;
}

/**
 * Lightweight single-pass cache for individual phone action acks (zero leaderboard sort).
 */
export function buildPhoneTickCache(state: RoomState): PhoneTickCache {
  const beatProgress = Math.min(1, Math.max(0, state.beatElapsedMs / BEAT_MS));
  const teamAliveCounts: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };
  let aliveCount = 0;
  for (const p of state.players.values()) {
    if (p.alive) {
      aliveCount += 1;
      teamAliveCounts[p.team] += 1;
    }
  }
  return {
    beatProgress,
    aliveCount,
    teamAliveCounts,
    laneObstacles: buildLaneObstacles(state, beatProgress),
    laneHazards: buildLaneHazards(state),
    laneCombo: getLaneComboStatuses(state),
    laneRunners: buildGhostLaneRunners(state),
  };
}

/**
 * Full single-pass cache used for beat broadcasts and 15 Hz projector frames.
 */
export function buildSharedTickCache(state: RoomState): SharedTickCache {
  const phoneCache = buildPhoneTickCache(state);
  const teams = computeTeamSummaries(state.players, state.teams);
  const ticker = buildLeaderboard(state.players).slice(0, 5);

  const teamAvgDist: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };
  const teamAliveSeen: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };
  for (const p of state.players.values()) {
    if (p.alive) {
      teamAvgDist[p.team] += p.distance;
      teamAliveSeen[p.team] += 1;
    }
  }
  for (const team of TEAM_ORDER) {
    if (teamAliveSeen[team] > 0) teamAvgDist[team] /= teamAliveSeen[team];
  }

  const pack: PackRunnerTuple[] = [];
  for (const p of state.players.values()) {
    const teamIdx = TEAM_ORDER.indexOf(p.team);
    const stateIdx = Math.max(0, RUNNER_STATES.indexOf(p.animState));
    const actionIdx = Math.max(0, ACTION_ORDER.indexOf(p.lastAction));
    const distDelta = Math.max(-40, Math.min(40, Math.round(p.distance - teamAvgDist[p.team])));
    pack.push([
      p.id,
      p.displayName,
      teamIdx,
      p.hearts,
      p.alive ? 1 : 0,
      stateIdx,
      Number(p.laneSlot.toFixed(2)),
      distDelta,
      actionIdx,
    ]);
  }

  return {
    ...phoneCache,
    teams,
    ticker,
    pack,
  };
}

/**
 * Serializes a single player's first-person runner snapshot for /play.
 */
export function serializePhone(
  state: RoomState,
  playerId: string,
  serverTime: number,
  shared?: PhoneTickCache | SharedTickCache,
): SnapshotPayload | null {
  const player = state.players.get(playerId);
  if (!player) return null;

  const cache = shared ?? buildPhoneTickCache(state);
  const dizzyRemainingMs =
    player.dizzyUntilMs > state.elapsedMs ? Math.round(player.dizzyUntilMs - state.elapsedMs) : 0;
  const remainingMs = Math.max(0, Math.round(MAX_MATCH_DURATION_S * 1000 - state.elapsedMs));

  return {
    t: 'snapshot',
    phase: state.phase,
    beat: state.beat,
    beatProgress: cache.beatProgress,
    beatEndsAt: serverTime + Math.max(0, BEAT_MS - state.beatElapsedMs),
    remainingMs,
    serverTime,
    paused: state.paused,
    team: player.team,
    hearts: player.hearts,
    maxHearts: player.maxHearts,
    dashCharges: player.dashCharges,
    alive: player.alive,
    isGhost: isPlayerGhost(player),
    distance: Number(player.distance.toFixed(1)),
    score: player.score,
    playerCount: state.players.size,
    aliveCount: cache.aliveCount,
    teamAliveCounts: cache.teamAliveCounts,
    myAction: player.currentActionBeat === state.beat ? player.currentAction : null,
    ...(dizzyRemainingMs > 0 ? { dizzyRemainingMs } : {}),
    upcomingObstacles: cache.laneObstacles[player.team],
    ghostHazards: cache.laneHazards[player.team],
  };
}

/**
 * Serializes the Ghost Haunt panel payload for any fallen player.
 */
export function serializeGhostState(
  state: RoomState,
  playerId: string,
  shared?: PhoneTickCache | SharedTickCache,
): GhostStateMessage | null {
  const player = state.players.get(playerId);
  if (!player || !isPlayerGhost(player)) return null;

  const cache = shared ?? buildPhoneTickCache(state);
  const legion = state.teams[player.team];
  const cd = player.hazardCooldownsUntil;
  const rem = (until: number) => Math.max(0, Math.round(until - state.elapsedMs));

  let comboHint: TeamId | null = null;
  let bestCount = 1;
  for (const lane of TEAM_ORDER) {
    if (cache.laneCombo[lane].count > bestCount) {
      bestCount = cache.laneCombo[lane].count;
      comboHint = lane;
    }
  }

  return {
    t: 'ghost_state',
    beat: state.beat,
    beatProgress: cache.beatProgress,
    paused: state.paused,
    energy: Math.floor(player.spookEnergy),
    maxEnergy: SPOOK_MAX,
    cooldowns: {
      pothole: rem(cd.pothole),
      banana: rem(cd.banana),
      fake_coin: rem(cd.fake_coin),
      dhaka: rem(cd.dhaka),
      jhumka: rem(cd.jhumka),
      tram: rem(cd.tram),
    },
    livingLanes: {
      red: isLaneAlive(state.players, 'red'),
      blue: isLaneAlive(state.players, 'blue'),
      green: isLaneAlive(state.players, 'green'),
    },
    laneAliveCounts: cache.teamAliveCounts,
    laneCombo: cache.laneCombo,
    laneObstacles: cache.laneObstacles,
    laneHazards: cache.laneHazards,
    laneRunners: cache.laneRunners,
    hauntPoints: player.hauntPoints,
    legionPoints: legion.legionHauntPoints,
    revivalCost: REVIVAL_COST,
    canRevive: !legion.revivedOnce,
    comboHint,
    ...(player.lastHauntOutcome && player.lastHauntOutcome.expiresAtMs > state.elapsedMs
      ? {
          lastOutcome: {
            id: player.lastHauntOutcome.id,
            lane: player.lastHauntOutcome.lane,
            hazard: player.lastHauntOutcome.hazard,
            hits: player.lastHauntOutcome.hits,
            slows: player.lastHauntOutcome.slows,
            kills: player.lastHauntOutcome.kills,
            points: player.lastHauntOutcome.points,
            isFork: player.lastHauntOutcome.isFork,
          },
        }
      : {}),
  };
}

/**
 * Serializes the public spectator pack frame for /projector.
 * Uses compact tuples so 100 individual character models + floating usernames stay < 8 KB.
 */
export function serializeProjector(
  state: RoomState,
  serverTime: number,
  joinUrl: string,
  shared?: SharedTickCache,
): ProjectorFramePayload {
  const cache = shared ?? buildSharedTickCache(state);

  const obstacles: ProjectorObstacle[] = [];
  if (state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3') {
    for (const team of TEAM_ORDER) {
      if (cache.teamAliveCounts[team] <= 0) continue;
      for (let offset = 0; offset <= 3; offset += 1) {
        const targetBeat = state.beat + offset;
        const obs = getObstacleAtBeat(state.seed, team, targetBeat);
        if (obs !== null) {
          obstacles.push({
            id: `${team}-${targetBeat}`,
            team,
            beat: targetBeat,
            kind: obs,
            progress: offset - cache.beatProgress,
          });
        }
      }
    }
  }

  const hauntHazards: ProjectorGhostHazard[] = state.ghostHazards.map((h) => ({
    id: h.id,
    lane: h.lane,
    hazard: h.hazard,
    telegraphRemainingMs: Math.max(0, Math.round(h.liveAtMs - state.elapsedMs)),
    isCombo: h.isCombo,
  }));

  return {
    t: 'frame',
    serverTime,
    phase: state.phase,
    beat: state.beat,
    beatProgress: cache.beatProgress,
    elapsedMs: state.elapsedMs,
    remainingMs: Math.max(0, Math.round(MAX_MATCH_DURATION_S * 1000 - state.elapsedMs)),
    paused: state.paused,
    roomCode: state.roomCode,
    joinUrl,
    playerCount: state.players.size,
    teams: cache.teams,
    mute: state.mute,
    reduceMotion: state.reduceMotion,
    pack: cache.pack,
    obstacles,
    hauntHazards,
    ticker: cache.ticker,
    overlay: state.overlay
      ? {
          kind: state.overlay.kind,
          text: state.overlay.text,
          team: state.overlay.team,
        }
      : undefined,
  };
}

/**
 * Serializes the admin view for /host.
 */
export function serializeHost(
  state: RoomState,
  joinUrl: string,
  tickMsP95: number,
): HostStateMessage {
  const teams = computeTeamSummaries(state.players, state.teams);
  const players = Array.from(state.players.values())
    .sort(
      (a, b) =>
        Number(b.alive) - Number(a.alive) ||
        b.score - a.score ||
        a.displayName.localeCompare(b.displayName),
    )
    .map((p) => ({
      playerId: p.id,
      displayName: p.displayName,
      team: p.team,
      connected: p.connected,
      isBot: p.isBot,
      alive: p.alive,
      hearts: p.hearts,
      maxHearts: p.maxHearts,
      distance: Number(p.distance.toFixed(1)),
      score: p.score,
    }));

  return {
    t: 'host_state',
    phase: state.phase,
    beat: state.beat,
    remainingMs: Math.max(0, Math.round(MAX_MATCH_DURATION_S * 1000 - state.elapsedMs)),
    paused: state.paused,
    roomCode: state.roomCode,
    joinUrl,
    mute: state.mute,
    reduceMotion: state.reduceMotion,
    playerCount: state.players.size,
    connectedCount: players.filter((p) => p.connected).length,
    botCount: players.filter((p) => p.isBot).length,
    tickMsP95,
    teams,
    players,
  };
}
