import {
  BEAT_MS,
  REVIVAL_COST,
  SPOOK_MAX,
  TEAM_ORDER,
  type ActionType,
  type GhostStateMessage,
  type HostStateMessage,
  type LeaderboardEntry,
  type ProjectorGhostHazard,
  type ProjectorObstacle,
  type ProjectorRunner,
  type ServerProjectorMessage,
  type SnapshotMessage,
  type TeamId,
} from '@lane-wars/shared';
import { buildProjectorAuditPanel, getAuditCandidatesForTeam } from '../engine/audit.js';
import { getComboHintLane, isPlayerGhost } from '../engine/ghosts.js';
import { buildLeaderboard, type RoomState } from '../engine/phases.js';
import { getObstacleAtBeat } from '../engine/road.js';
import { buildWindowView } from '../engine/windows.js';

export type SnapshotPayload = SnapshotMessage;
export type ProjectorFramePayload = Extract<ServerProjectorMessage, { t: 'frame' }>;

export interface PhoneTickCache {
  beatProgress: number;
  teamVotes: Record<TeamId, Record<ActionType, number>>;
}

export interface SharedTickCache extends PhoneTickCache {
  ticker: LeaderboardEntry[];
  teamCounts: Record<TeamId, number>;
  ghostCounts: Record<TeamId, number>;
}

function emptyVotes(): Record<ActionType, number> {
  return { jump: 0, slide: 0, hold: 0, dash: 0, collect: 0 };
}

/**
 * Computes vote percentages for all three teams in a single O(N) pass with no leaderboard sort.
 * Used for per-vote snapshot replies so incoming votes never trigger O(N log N) sorts.
 */
export function buildPhoneTickCache(state: RoomState): PhoneTickCache {
  const beatProgress = Math.min(1, Math.max(0, state.beatElapsedMs / BEAT_MS));
  const counts: Record<TeamId, Record<ActionType, number>> = {
    red: emptyVotes(),
    blue: emptyVotes(),
    green: emptyVotes(),
  };
  const totals: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };

  for (const player of state.players.values()) {
    if (player.isFreeGhost) continue;
    if (player.currentVoteBeat === state.beat && player.currentVote !== null) {
      counts[player.team][player.currentVote] += 1;
      totals[player.team] += 1;
    }
  }

  const teamVotes: Record<TeamId, Record<ActionType, number>> = {
    red: emptyVotes(),
    blue: emptyVotes(),
    green: emptyVotes(),
  };
  for (const team of TEAM_ORDER) {
    const total = totals[team];
    if (total === 0) continue;
    const c = counts[team];
    teamVotes[team] = {
      jump: Math.round((c.jump / total) * 100),
      slide: Math.round((c.slide / total) * 100),
      hold: Math.round((c.hold / total) * 100),
      dash: Math.round((c.dash / total) * 100),
      collect: Math.round((c.collect / total) * 100),
    };
  }

  return { beatProgress, teamVotes };
}

/**
 * Pre-computes shared per-tick structures once per tick in a single player pass
 * plus one leaderboard sort for projector/broadcast ticks.
 */
export function buildSharedTickCache(state: RoomState): SharedTickCache {
  const beatProgress = Math.min(1, Math.max(0, state.beatElapsedMs / BEAT_MS));
  const counts: Record<TeamId, Record<ActionType, number>> = {
    red: emptyVotes(),
    blue: emptyVotes(),
    green: emptyVotes(),
  };
  const totals: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };
  const teamCounts: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };
  const ghostCounts: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };

  for (const player of state.players.values()) {
    teamCounts[player.team] += 1;
    if (player.isFreeGhost || !state.runners[player.team].alive) {
      ghostCounts[player.team] += 1;
    }
    if (!player.isFreeGhost && player.currentVoteBeat === state.beat && player.currentVote !== null) {
      counts[player.team][player.currentVote] += 1;
      totals[player.team] += 1;
    }
  }

  const teamVotes: Record<TeamId, Record<ActionType, number>> = {
    red: emptyVotes(),
    blue: emptyVotes(),
    green: emptyVotes(),
  };
  for (const team of TEAM_ORDER) {
    const total = totals[team];
    if (total === 0) continue;
    const c = counts[team];
    teamVotes[team] = {
      jump: Math.round((c.jump / total) * 100),
      slide: Math.round((c.slide / total) * 100),
      hold: Math.round((c.hold / total) * 100),
      dash: Math.round((c.dash / total) * 100),
      collect: Math.round((c.collect / total) * 100),
    };
  }

  const ticker = buildLeaderboard(state.players).slice(0, 5);
  return { beatProgress, teamVotes, ticker, teamCounts, ghostCounts };
}

/**
 * Builds the strictly isolated per-player snapshot for /play.
 * Never includes other players' roles, windows, votes, seeds, or hidden lanes.
 */
export function serializePhone(
  state: RoomState,
  playerId: string,
  serverTime: number,
  shared?: PhoneTickCache | SharedTickCache,
  includeAuditCandidates = false,
): SnapshotPayload | null {
  const player = state.players.get(playerId);
  if (!player) return null;

  const cache = shared ?? buildPhoneTickCache(state);
  const runner = state.runners[player.team];
  const windowView = buildWindowView({
    seed: state.seed,
    team: player.team,
    beat: state.beat,
    beatProgress: cache.beatProgress,
    phase: state.phase,
    windowKind: player.windowKind,
    isDefector: player.role === 'defector',
    isGlitched: player.wasGlitched,
    playerSeedOffset: player.seedOffset,
    ghostHazards: state.ghostHazards,
    elapsedMs: state.elapsedMs,
  });

  let activeAudit: SnapshotPayload['activeAudit'] = null;
  if (state.activeAudit && runner.alive && !player.isFreeGhost) {
    const hasVoted = state.activeAudit.votes.has(playerId);
    const rawTarget = state.activeAudit.votes.get(playerId);
    activeAudit = {
      auditId: state.activeAudit.auditId,
      endsAt: serverTime + Math.max(0, state.activeAudit.endsAtMs - state.elapsedMs),
      myTargetId: hasVoted ? (rawTarget ?? 'skip') : null,
      candidates: includeAuditCandidates
        ? getAuditCandidatesForTeam(state.players, player.team, playerId)
        : undefined,
    };
  }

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
    shield: runner.shield,
    dashCharges: runner.dashCharges,
    alive: runner.alive,
    distrustRemainingMs: Math.max(0, runner.distrustUntilMs - state.elapsedMs),
    isFreeGhost: player.isFreeGhost,
    playerCount: state.players.size,
    teamVotes: cache.teamVotes[player.team],
    myVote: player.currentVoteBeat === state.beat ? player.currentVote : null,
    myDouble: player.currentVoteBeat === state.beat ? player.currentDouble : false,
    window: windowView,
    chips: player.chips,
    score: player.score,
    activeAudit,
  };

  if (player.role === 'defector') {
    payload.role = 'defector';
  }

  return payload;
}

/**
 * Builds the Ghost Haunt panel payload for dead teams and ejected Free Ghosts.
 */
export function serializeGhostState(state: RoomState, playerId: string): GhostStateMessage | null {
  const player = state.players.get(playerId);
  if (!player || !isPlayerGhost(player, state)) return null;

  const teamRunner = state.runners[player.team];
  const cd = player.hazardCooldownsUntil;
  const rem = (until: number) => Math.max(0, Math.round(until - state.elapsedMs));

  return {
    t: 'ghost_state',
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
      red: state.runners.red.alive,
      blue: state.runners.blue.alive,
      green: state.runners.green.alive,
    },
    hauntPoints: player.hauntPoints,
    legionPoints: player.isFreeGhost ? 0 : teamRunner.legionHauntPoints,
    revivalCost: REVIVAL_COST,
    canRevive: !player.isFreeGhost && !teamRunner.alive && !teamRunner.revivedOnce,
    comboHint: getComboHintLane(state),
  };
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
      shield: r.shield,
      dashCharges: r.dashCharges,
      alive: r.alive,
      distrusted: state.elapsedMs < r.distrustUntilMs,
      state: r.state,
      distance: r.distance,
      lastAction: r.lastAction,
    };
  });

  const obstacles: ProjectorObstacle[] = [];
  if (state.phase === 'act1' || state.phase === 'act2' || state.phase === 'act3') {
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
    paused: state.paused,
    roomCode: state.roomCode,
    joinUrl,
    playerCount: state.players.size,
    teamCounts: cache.teamCounts,
    ghostCounts: cache.ghostCounts,
    mute: state.mute,
    reduceMotion: state.reduceMotion,
    runners,
    obstacles,
    hauntHazards,
    votes: cache.teamVotes,
    ticker: cache.ticker,
    auditPanel: buildProjectorAuditPanel(state),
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
      shield: r.shield,
      dashCharges: r.dashCharges,
      alive: r.alive,
      distrusted: state.elapsedMs < r.distrustUntilMs,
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
