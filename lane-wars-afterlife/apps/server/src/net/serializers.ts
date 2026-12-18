import {
  BEAT_MS,
  TEAM_ORDER,
  type ActionType,
  type HostStateMessage,
  type LeaderboardEntry,
  type ProjectorObstacle,
  type ProjectorRunner,
  type ServerProjectorMessage,
  type SnapshotMessage,
  type TeamId,
} from '@lane-wars/shared';
import { computeTeamVotePercentages } from '../engine/beat.js';
import { buildLeaderboard, type RoomState } from '../engine/phases.js';
import { getObstacleAtBeat } from '../engine/road.js';
import { buildWindowView } from '../engine/windows.js';

export type SnapshotPayload = SnapshotMessage;
export type ProjectorFramePayload = Extract<ServerProjectorMessage, { t: 'frame' }>;

export interface SharedTickCache {
  beatProgress: number;
  teamVotes: Record<TeamId, Record<ActionType, number>>;
  ticker: LeaderboardEntry[];
  teamCounts: Record<TeamId, number>;
}

/**
 * Pre-computes shared per-tick structures once per tick so serializing 100 phones
 * never repeats team tallying or leaderboard sorting.
 */
export function buildSharedTickCache(state: RoomState): SharedTickCache {
  const beatProgress = Math.min(1, Math.max(0, state.beatElapsedMs / BEAT_MS));
  const teamVotes: Record<TeamId, Record<ActionType, number>> = {
    red: computeTeamVotePercentages(state.players, 'red', state.beat),
    blue: computeTeamVotePercentages(state.players, 'blue', state.beat),
    green: computeTeamVotePercentages(state.players, 'green', state.beat),
  };
  const teamCounts: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };
  for (const player of state.players.values()) {
    teamCounts[player.team] += 1;
  }
  const ticker = buildLeaderboard(state.players).slice(0, 5);
  return { beatProgress, teamVotes, ticker, teamCounts };
}

/**
 * Builds the strictly isolated per-player snapshot for /play.
 * Never includes other players' roles, windows, votes, seeds, or hidden lanes.
 */
export function serializePhone(
  state: RoomState,
  playerId: string,
  serverTime: number,
  shared?: SharedTickCache,
): SnapshotPayload | null {
  const player = state.players.get(playerId);
  if (!player) return null;

  const cache = shared ?? buildSharedTickCache(state);
  const runner = state.runners[player.team];
  const windowView = buildWindowView({
    seed: state.seed,
    team: player.team,
    beat: state.beat,
    beatProgress: cache.beatProgress,
    windowKind: player.windowKind,
    isDefector: player.role === 'defector',
    isGlitched: player.wasGlitched,
    playerSeedOffset: player.seedOffset,
  });

  const payload: SnapshotPayload = {
    t: 'snapshot',
    phase: state.phase,
    beat: state.beat,
    beatEndsAt: serverTime + Math.max(0, BEAT_MS - state.beatElapsedMs),
    serverTime,
    paused: state.paused,
    team: player.team,
    hearts: runner.hearts,
    maxHearts: runner.maxHearts,
    dashCharges: runner.dashCharges,
    alive: runner.alive,
    playerCount: state.players.size,
    teamVotes: cache.teamVotes[player.team],
    myVote: player.currentVoteBeat === state.beat ? player.currentVote : null,
    myDouble: player.currentVoteBeat === state.beat ? player.currentDouble : false,
    window: windowView,
    chips: player.chips,
    score: player.score,
  };

  if (player.role === 'defector') {
    payload.role = 'defector';
  }

  return payload;
}

/**
 * Builds the public spectator frame for /projector.
 * Contains zero private role, glitch, window, or individual-vote data.
 */
export function serializeProjector(
  state: RoomState,
  serverTime: number,
  joinUrl: string,
  shared?: SharedTickCache,
): ProjectorFramePayload {
  const cache = shared ?? buildSharedTickCache(state);
  const runners: ProjectorRunner[] = TEAM_ORDER.map((t) => {
    const r = state.runners[t];
    return {
      team: r.team,
      laneIndex: r.laneIndex,
      hearts: r.hearts,
      maxHearts: r.maxHearts,
      dashCharges: r.dashCharges,
      alive: r.alive,
      state: r.state,
      distance: r.distance,
      lastAction: r.lastAction,
    };
  });

  const obstacles: ProjectorObstacle[] = [];
  if (state.phase === 'act1') {
    for (const team of TEAM_ORDER) {
      if (!state.runners[team].alive) continue;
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

  return {
    t: 'frame',
    serverTime,
    phase: state.phase,
    beat: state.beat,
    beatProgress: cache.beatProgress,
    elapsedMs: state.elapsedMs,
    paused: state.paused,
    roomCode: state.roomCode,
    joinUrl,
    playerCount: state.players.size,
    teamCounts: cache.teamCounts,
    mute: state.mute,
    reduceMotion: state.reduceMotion,
    runners,
    obstacles,
    votes: cache.teamVotes,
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
 * Builds the admin view for /host.
 */
export function serializeHost(
  state: RoomState,
  joinUrl: string,
  tickMsP95: number,
): HostStateMessage {
  const players = Array.from(state.players.values())
    .sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName))
    .map((p) => ({
      playerId: p.id,
      displayName: p.displayName,
      team: p.team,
      connected: p.connected,
      isBot: p.isBot,
      score: p.score,
      role: p.role,
      wasGlitched: p.wasGlitched,
      windowKind: p.windowKind,
    }));

  const runners: ProjectorRunner[] = TEAM_ORDER.map((t) => {
    const r = state.runners[t];
    return {
      team: r.team,
      laneIndex: r.laneIndex,
      hearts: r.hearts,
      maxHearts: r.maxHearts,
      dashCharges: r.dashCharges,
      alive: r.alive,
      state: r.state,
      distance: r.distance,
      lastAction: r.lastAction,
    };
  });

  return {
    t: 'host_state',
    phase: state.phase,
    beat: state.beat,
    paused: state.paused,
    roomCode: state.roomCode,
    joinUrl,
    mute: state.mute,
    reduceMotion: state.reduceMotion,
    playerCount: state.players.size,
    connectedCount: players.filter((p) => p.connected).length,
    botCount: players.filter((p) => p.isBot).length,
    tickMsP95,
    runners,
    players,
  };
}
