import {
  AUDIT_DURATION_S,
  DISTRUST_DURATION_S,
  MAX_SHIELD,
  TEAM_ORDER,
  type AuditCandidate,
  type ProjectorAuditPanel,
  type TeamId,
} from '@lane-wars/shared';
import { appendEvents, type GameEvent, type PlayerState, type RoomState, type TeamRunnerState } from './phases.js';
import { applyAuditCatchBonus, applyDefectorEjectionPenalty } from './scoring.js';

export interface ActiveAuditState {
  auditId: number;
  openedAtMs: number;
  endsAtMs: number;
  /** voterId -> targetId (or null for explicit skip). */
  votes: Map<string, string | null>;
}

export interface AuditTeamOutcome {
  auditId: number;
  team: TeamId;
  ejectedId: string | null;
  ejectedName: string | null;
  wasDefector: boolean | null;
  shieldGranted: boolean;
  distrusted: boolean;
}

export function getAuditCandidatesForTeam(
  players: ReadonlyMap<string, PlayerState>,
  team: TeamId,
  excludePlayerId?: string,
): AuditCandidate[] {
  const list: AuditCandidate[] = [];
  for (const p of players.values()) {
    if (p.team === team && !p.isFreeGhost && p.id !== excludePlayerId) {
      list.push({ playerId: p.id, displayName: p.displayName });
    }
  }
  return list.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export function openAudit(state: RoomState): RoomState {
  if (state.activeAudit || (state.phase !== 'act1' && state.phase !== 'act2' && state.phase !== 'act3')) {
    return state;
  }
  const hasAliveTeam = TEAM_ORDER.some((t) => state.runners[t].alive);
  if (!hasAliveTeam) return state;

  const auditId = state.nextAuditId;
  const activeAudit: ActiveAuditState = {
    auditId,
    openedAtMs: state.elapsedMs,
    endsAtMs: state.elapsedMs + AUDIT_DURATION_S * 1000,
    votes: new Map(),
  };

  return {
    ...state,
    nextAuditId: auditId + 1,
    auditElapsedMs: 0,
    activeAudit,
    overlay: {
      kind: 'audit',
      text: 'AUDIT OPEN: FIND THE DEFECTOR',
      expiresAtMs: state.elapsedMs + 2200,
    },
  };
}

export function recordAuditVote(
  state: RoomState,
  voterId: string,
  auditId: number,
  targetId: string | null,
): RoomState {
  const audit = state.activeAudit;
  if (!audit || audit.auditId !== auditId || state.paused) {
    return state;
  }

  const voter = state.players.get(voterId);
  if (!voter || voter.isFreeGhost || !state.runners[voter.team].alive) {
    return state;
  }

  if (targetId !== null) {
    const target = state.players.get(targetId);
    if (!target || target.team !== voter.team || target.isFreeGhost || target.id === voter.id) {
      return state;
    }
  }

  const nextVotes = new Map(audit.votes);
  nextVotes.set(voterId, targetId);

  return {
    ...state,
    activeAudit: {
      ...audit,
      votes: nextVotes,
    },
  };
}

export function buildProjectorAuditPanel(state: RoomState): ProjectorAuditPanel | null {
  const audit = state.activeAudit;
  if (!audit) return null;

  const teamTallies = {} as ProjectorAuditPanel['teamTallies'];
  for (const team of TEAM_ORDER) {
    const counts = new Map<string, number>();
    let skipCount = 0;
    let votesCast = 0;

    for (const [voterId, targetId] of audit.votes) {
      const voter = state.players.get(voterId);
      if (!voter || voter.team !== team) continue;
      votesCast += 1;
      if (targetId === null) {
        skipCount += 1;
      } else {
        counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
      }
    }

    let topId: string | null = null;
    let topCount = 0;
    for (const [id, c] of counts) {
      if (c > topCount) {
        topCount = c;
        topId = id;
      }
    }

    teamTallies[team] = {
      topTargetName: topId ? (state.players.get(topId)?.displayName ?? null) : null,
      skipPct: votesCast > 0 ? Math.round((skipCount / votesCast) * 100) : 0,
      votesCast,
    };
  }

  return {
    auditId: audit.auditId,
    remainingMs: Math.max(0, audit.endsAtMs - state.elapsedMs),
    teamTallies,
  };
}

export function resolveAudit(state: RoomState): {
  state: RoomState;
  outcomes: AuditTeamOutcome[];
} {
  const audit = state.activeAudit;
  if (!audit) {
    return { state, outcomes: [] };
  }

  const nextPlayers = new Map<string, PlayerState>();
  for (const [id, p] of state.players) {
    nextPlayers.set(id, { ...p });
  }
  const nextRunners: Record<TeamId, TeamRunnerState> = {
    red: { ...state.runners.red },
    blue: { ...state.runners.blue },
    green: { ...state.runners.green },
  };

  const outcomes: AuditTeamOutcome[] = [];
  const events: GameEvent[] = [];
  let nextOverlay = state.overlay;

  for (const team of TEAM_ORDER) {
    const runner = nextRunners[team];
    if (!runner.alive) continue;

    const counts = new Map<string, number>();
    let skipCount = 0;
    const teamVoters: Array<{ voterId: string; targetId: string | null }> = [];

    for (const [voterId, targetId] of audit.votes) {
      const voter = nextPlayers.get(voterId);
      if (!voter || voter.team !== team || voter.isFreeGhost) continue;
      teamVoters.push({ voterId, targetId });
      if (targetId === null) {
        skipCount += 1;
      } else {
        counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
      }
    }

    let maxVotes = 0;
    let topCandidates: string[] = [];
    for (const [targetId, count] of counts) {
      if (count > maxVotes) {
        maxVotes = count;
        topCandidates = [targetId];
      } else if (count === maxVotes) {
        topCandidates.push(targetId);
      }
    }

    const shouldSkip =
      teamVoters.length === 0 || maxVotes === 0 || skipCount >= maxVotes || topCandidates.length !== 1;

    if (shouldSkip) {
      outcomes.push({
        auditId: audit.auditId,
        team,
        ejectedId: null,
        ejectedName: null,
        wasDefector: null,
        shieldGranted: false,
        distrusted: false,
      });
      events.push({
        t: 'audit',
        beat: state.beat,
        team,
        ejectedId: null,
        wasDefector: null,
      });
      continue;
    }

    const ejectedId = topCandidates[0]!;
    const ejected = nextPlayers.get(ejectedId);
    if (!ejected) {
      outcomes.push({
        auditId: audit.auditId,
        team,
        ejectedId: null,
        ejectedName: null,
        wasDefector: null,
        shieldGranted: false,
        distrusted: false,
      });
      events.push({
        t: 'audit',
        beat: state.beat,
        team,
        ejectedId: null,
        wasDefector: null,
      });
      continue;
    }

    ejected.isFreeGhost = true;
    ejected.ejectedAtBeat = state.beat;
    ejected.ejectedAtMs = state.elapsedMs;
    const wasDefector = ejected.role === 'defector';

    let shieldGranted = false;
    let distrusted = false;

    if (wasDefector) {
      ejected.score = applyDefectorEjectionPenalty(ejected.score);
      runner.shield = Math.min(MAX_SHIELD, runner.shield + 1);
      shieldGranted = true;
      for (const vote of teamVoters) {
        if (vote.targetId === ejectedId) {
          const accuser = nextPlayers.get(vote.voterId);
          if (accuser) accuser.score = applyAuditCatchBonus(accuser.score);
        }
      }
      nextOverlay = {
        kind: 'audit',
        text: `${ejected.displayName} WAS A DEFECTOR!`,
        team,
        expiresAtMs: state.elapsedMs + 2600,
      };
    } else {
      runner.distrustUntilMs = state.elapsedMs + DISTRUST_DURATION_S * 1000;
      distrusted = true;
      nextOverlay = {
        kind: 'audit',
        text: `${ejected.displayName} WAS INNOCENT!`,
        team,
        expiresAtMs: state.elapsedMs + 2600,
      };
    }

    outcomes.push({
      auditId: audit.auditId,
      team,
      ejectedId: ejected.id,
      ejectedName: ejected.displayName,
      wasDefector,
      shieldGranted,
      distrusted,
    });
    events.push({
      t: 'audit',
      beat: state.beat,
      team,
      ejectedId: ejected.id,
      wasDefector,
    });
  }

  return {
    state: {
      ...state,
      players: nextPlayers,
      runners: nextRunners,
      activeAudit: null,
      overlay: nextOverlay,
      eventLog: appendEvents(state.eventLog, events),
    },
    outcomes,
  };
}
