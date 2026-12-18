import type { TEAM_ORDER } from './balance.js';

export type TeamId = (typeof TEAM_ORDER)[number];

export type ActionType = 'jump' | 'slide' | 'hold' | 'dash' | 'collect';

export type WindowKind = 'eyes' | 'scout' | 'oracle' | 'blind';

export type RoleKind = 'crew' | 'defector';

export type PhaseKind = 'lobby' | 'act1' | 'the_drop' | 'act2' | 'act3' | 'epilogue';

export type ObstacleKind = 'barrier_jump' | 'overhead_slide' | 'coin_line';

export type BaseHazardKind = 'pothole' | 'banana' | 'fake_coin' | 'dhaka' | 'jhumka' | 'tram';

export type HazardKind = BaseHazardKind | 'tram_rush';

export type RunnerAnimState = 'run' | 'jump' | 'slide' | 'dash' | 'collect' | 'stagger' | 'dead';

export interface WindowObstacleCue {
  beatOffset: number;
  etaMs: number;
  kind?: ObstacleKind;
}

export type WindowView =
  | {
      kind: 'eyes';
      upcoming: Array<{ beatOffset: number; etaMs: number; obstacle: ObstacleKind }>;
    }
  | {
      kind: 'scout';
      lanes: Record<TeamId, Array<{ beatOffset: number; etaMs: number; hasObstacle: boolean }>>;
    }
  | {
      kind: 'oracle';
      next: { beatOffset: number; etaMs: number; obstacle: ObstacleKind } | null;
    }
  | {
      kind: 'blind';
      impactCue: boolean;
    };

export interface LeaderboardEntry {
  playerId: string;
  displayName: string;
  team: TeamId;
  score: number;
}

export interface AwardEntry {
  id:
    | 'most_trusted'
    | 'biggest_betrayer'
    | 'ghost_of_the_night'
    | 'contrarian_genius'
    | 'cursed_eyes'
    | 'last_runner';
  title: string;
  winnerName: string;
  team: TeamId;
  detail: string;
}

export interface DefectorReveal {
  playerId: string;
  displayName: string;
  team: TeamId;
  heartsCaused: number;
  score: number;
  roast: string;
}

export interface AuditCandidate {
  playerId: string;
  displayName: string;
}

export interface ActiveAuditView {
  auditId: number;
  endsAt: number;
  myTargetId: string | 'skip' | null;
  candidates?: AuditCandidate[];
}

export interface ProjectorAuditTeamTally {
  topTargetName: string | null;
  skipPct: number;
  votesCast: number;
}

export interface ProjectorAuditPanel {
  auditId: number;
  remainingMs: number;
  teamTallies: Record<TeamId, ProjectorAuditTeamTally>;
}

export interface ProjectorRunner {
  team: TeamId;
  laneIndex: number;
  hearts: number;
  maxHearts: number;
  shield: number;
  dashCharges: number;
  alive: boolean;
  distrusted: boolean;
  state: RunnerAnimState;
  distance: number;
  lastAction: ActionType;
}

export interface ProjectorObstacle {
  id: string;
  team: TeamId;
  beat: number;
  kind: ObstacleKind;
  progress: number;
}

export interface ProjectorGhostHazard {
  id: string;
  lane: TeamId;
  hazard: HazardKind;
  telegraphRemainingMs: number;
  isCombo: boolean;
}

export interface HostPlayerSummary {
  playerId: string;
  displayName: string;
  team: TeamId;
  connected: boolean;
  isBot: boolean;
  score: number;
  role: RoleKind;
  wasGlitched: boolean;
  windowKind: WindowKind;
}
