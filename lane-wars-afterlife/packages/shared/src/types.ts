import type { TEAM_ORDER } from './balance.js';

export type TeamId = (typeof TEAM_ORDER)[number];

export const ACTION_ORDER = ['hold', 'jump', 'slide', 'dash', 'collect'] as const;
export type ActionType = (typeof ACTION_ORDER)[number];

export const RUNNER_STATES = ['run', 'jump', 'slide', 'dash', 'collect', 'stagger', 'dead'] as const;
export type RunnerAnimState = (typeof RUNNER_STATES)[number];

export type PhaseKind = 'lobby' | 'act1' | 'act2' | 'act3' | 'epilogue';

export type ObstacleKind = 'barrier_jump' | 'overhead_slide' | 'coin_line';

export type BaseHazardKind = 'pothole' | 'banana' | 'fake_coin' | 'dhaka' | 'jhumka' | 'tram';

export type HazardKind = BaseHazardKind | 'tram_rush';

export interface UpcomingObstacle {
  beatOffset: number;
  etaMs: number;
  obstacle: ObstacleKind;
}

export interface IncomingGhostHazard {
  id: string;
  hazard: HazardKind;
  telegraphRemainingMs: number;
  isCombo: boolean;
}

export interface LeaderboardEntry {
  playerId: string;
  displayName: string;
  team: TeamId;
  score: number;
  alive: boolean;
}

export interface AwardEntry {
  id: 'last_survivor' | 'coin_magnet' | 'ghost_of_the_night' | 'dash_master' | 'iron_runner';
  title: string;
  winnerName: string;
  team: TeamId;
  detail: string;
}

export interface LastSurvivorSummary {
  playerId: string;
  displayName: string;
  team: TeamId;
  hearts: number;
  distance: number;
  survivedBeats: number;
}

export interface TeamPackSummary {
  team: TeamId;
  aliveCount: number;
  totalCount: number;
  ghostCount: number;
  topDistance: number;
  revivedOnce: boolean;
}

/**
 * Compact per-player tuple sent to /projector so 100 individual character models
 * and floating usernames stay well inside the 8 KB frame budget:
 * [id, displayName, teamIdx, hearts, alive(0|1), stateIdx, laneSlot(-1..1), distDelta, actionIdx]
 */
export type PackRunnerTuple = [
  string,
  string,
  number,
  number,
  0 | 1,
  number,
  number,
  number,
  number,
];

/**
 * Compact per-runner tuple sent to fallen Ghosts for the live 3D Ghost Spectator Camera:
 * [displayName, laneSlot(-1..1), distDelta, hearts, stateIdx]
 */
export type GhostSpectatorRunnerTuple = [string, number, number, number, number];

export interface LaneComboStatus {
  count: number;
  target: number;
  remainingMs: number;
}

export interface HauntOutcomeSummary {
  id: string;
  lane: TeamId;
  hazard: HazardKind;
  hits: number;
  slows: number;
  kills: string[];
  points: number;
  isFork: boolean;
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
