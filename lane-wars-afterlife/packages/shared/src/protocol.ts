import { z } from 'zod';
import { NICK_MAX_LEN, NICK_MIN_LEN, ROOM_CODE_LENGTH } from './balance.js';

export const TeamIdSchema = z.enum(['red', 'blue', 'green']);
export const ActionTypeSchema = z.enum(['jump', 'slide', 'hold', 'dash', 'collect']);
export const WindowKindSchema = z.enum(['eyes', 'scout', 'oracle', 'blind']);
export const RoleKindSchema = z.enum(['crew', 'defector']);
export const PhaseKindSchema = z.enum(['lobby', 'act1', 'the_drop', 'act2', 'act3', 'epilogue']);
export const ObstacleKindSchema = z.enum(['barrier_jump', 'overhead_slide', 'coin_line']);
export const BaseHazardKindSchema = z.enum([
  'pothole',
  'banana',
  'fake_coin',
  'dhaka',
  'jhumka',
  'tram',
]);
export const HazardKindSchema = z.enum([
  'pothole',
  'banana',
  'fake_coin',
  'dhaka',
  'jhumka',
  'tram',
  'tram_rush',
]);
export const RunnerAnimStateSchema = z.enum([
  'run',
  'jump',
  'slide',
  'dash',
  'collect',
  'stagger',
  'dead',
]);

/** Client -> Server messages on /play */
export const JoinMessageSchema = z.object({
  t: z.literal('join'),
  code: z.string().trim().min(1).max(ROOM_CODE_LENGTH),
  nick: z.string().min(1).max(NICK_MAX_LEN * 2),
  token: z.string().min(1).max(512).optional(),
  isBot: z.boolean().optional(),
});

export const VoteMessageSchema = z.object({
  t: z.literal('vote'),
  beat: z.number().int().min(0),
  action: ActionTypeSchema,
  double: z.boolean().optional(),
});

export const AuditVoteMessageSchema = z.object({
  t: z.literal('audit_vote'),
  auditId: z.number().int().min(1),
  targetId: z.string().min(1).nullable(),
});

export const HauntMessageSchema = z.object({
  t: z.literal('haunt'),
  lane: TeamIdSchema,
  hazard: BaseHazardKindSchema,
});

export const PingMessageSchema = z.object({
  t: z.literal('ping'),
  ts: z.number().finite(),
});

export const ClientPlayMessageSchema = z.discriminatedUnion('t', [
  JoinMessageSchema,
  VoteMessageSchema,
  AuditVoteMessageSchema,
  HauntMessageSchema,
  PingMessageSchema,
]);

export type ClientPlayMessage = z.infer<typeof ClientPlayMessageSchema>;

const ActionVotesSchema = z.object({
  jump: z.number().min(0).max(100),
  slide: z.number().min(0).max(100),
  hold: z.number().min(0).max(100),
  dash: z.number().min(0).max(100),
  collect: z.number().min(0).max(100),
});

const ScoutCueArraySchema = z.array(
  z.object({
    beatOffset: z.number().int().min(0),
    etaMs: z.number().min(0),
    hasObstacle: z.boolean(),
  }),
);

/** Server -> Client messages on /play */
export const WindowViewSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('eyes'),
    upcoming: z.array(
      z.object({
        beatOffset: z.number().int().min(0),
        etaMs: z.number().min(0),
        obstacle: ObstacleKindSchema,
      }),
    ),
  }),
  z.object({
    kind: z.literal('scout'),
    lanes: z.object({
      red: ScoutCueArraySchema,
      blue: ScoutCueArraySchema,
      green: ScoutCueArraySchema,
    }),
  }),
  z.object({
    kind: z.literal('oracle'),
    next: z
      .object({
        beatOffset: z.number().int().min(0),
        etaMs: z.number().min(0),
        obstacle: ObstacleKindSchema,
      })
      .nullable(),
  }),
  z.object({
    kind: z.literal('blind'),
    impactCue: z.boolean(),
  }),
]);

export const LeaderboardEntrySchema = z.object({
  playerId: z.string(),
  displayName: z.string(),
  team: TeamIdSchema,
  score: z.number(),
});

export const AwardEntrySchema = z.object({
  id: z.enum([
    'most_trusted',
    'biggest_betrayer',
    'ghost_of_the_night',
    'contrarian_genius',
    'cursed_eyes',
    'last_runner',
  ]),
  title: z.string(),
  winnerName: z.string(),
  team: TeamIdSchema,
  detail: z.string(),
});

export const WelcomeMessageSchema = z.object({
  t: z.literal('welcome'),
  playerId: z.string(),
  token: z.string(),
  team: TeamIdSchema,
  displayName: z.string().min(NICK_MIN_LEN).max(NICK_MAX_LEN),
  roomCode: z.string(),
});

export const AuditCandidateSchema = z.object({
  playerId: z.string(),
  displayName: z.string(),
});

export const ActiveAuditViewSchema = z.object({
  auditId: z.number().int().min(1),
  endsAt: z.number(),
  myTargetId: z.string().nullable(),
  candidates: z.array(AuditCandidateSchema).optional(),
});

export const SnapshotMessageSchema = z.object({
  t: z.literal('snapshot'),
  phase: PhaseKindSchema,
  beat: z.number().int().min(0),
  beatEndsAt: z.number(),
  serverTime: z.number(),
  paused: z.boolean(),
  team: TeamIdSchema,
  hearts: z.number().int().min(0),
  maxHearts: z.number().int().min(1),
  shield: z.number().int().min(0),
  dashCharges: z.number().int().min(0),
  alive: z.boolean(),
  distrustRemainingMs: z.number().min(0),
  isFreeGhost: z.boolean(),
  playerCount: z.number().int().min(0),
  teamVotes: ActionVotesSchema,
  myVote: ActionTypeSchema.nullable(),
  myDouble: z.boolean(),
  window: WindowViewSchema,
  chips: z.number().int().min(0),
  score: z.number(),
  role: z.literal('defector').optional(),
  activeAudit: ActiveAuditViewSchema.nullable(),
});

export type SnapshotMessage = z.infer<typeof SnapshotMessageSchema>;

export const BeatResultMessageSchema = z.object({
  t: z.literal('beat_result'),
  beat: z.number().int().min(0),
  action: ActionTypeSchema,
  safeAction: ActionTypeSchema,
  damage: z.number().int().min(0),
  scoreDelta: z.number(),
  chaos: z.boolean().optional(),
});

export const NoticeMessageSchema = z.object({
  t: z.literal('notice'),
  kind: z.enum(['info', 'warn', 'chaos']),
  text: z.string(),
});

export const EndMessageSchema = z.object({
  t: z.literal('end'),
  score: z.number(),
  role: RoleKindSchema,
  wasGlitched: z.boolean(),
  rank: z.number().int().min(1),
  totalPlayers: z.number().int().min(1),
  winningTeam: TeamIdSchema.nullable(),
  awards: z.array(AwardEntrySchema),
  leaderboard: z.array(LeaderboardEntrySchema),
});

export type EndMessage = z.infer<typeof EndMessageSchema>;

export const PongMessageSchema = z.object({
  t: z.literal('pong'),
  ts: z.number(),
  serverTime: z.number(),
});

export const ErrorMessageSchema = z.object({
  t: z.literal('error'),
  code: z.string(),
  msg: z.string(),
});

export const AuditOpenMessageSchema = z.object({
  t: z.literal('audit_open'),
  auditId: z.number().int().min(1),
  endsAt: z.number(),
  serverTime: z.number(),
  candidates: z.array(AuditCandidateSchema),
});

export const AuditResultMessageSchema = z.object({
  t: z.literal('audit_result'),
  auditId: z.number().int().min(1),
  team: TeamIdSchema,
  ejectedId: z.string().nullable(),
  ejectedName: z.string().nullable(),
  wasDefector: z.boolean().nullable(),
  shieldGranted: z.boolean(),
  distrusted: z.boolean(),
});

const HazardCooldownsSchema = z.object({
  pothole: z.number().min(0),
  banana: z.number().min(0),
  fake_coin: z.number().min(0),
  dhaka: z.number().min(0),
  jhumka: z.number().min(0),
  tram: z.number().min(0),
});

export const GhostStateMessageSchema = z.object({
  t: z.literal('ghost_state'),
  energy: z.number().min(0),
  maxEnergy: z.number().min(1),
  cooldowns: HazardCooldownsSchema,
  livingLanes: z.object({
    red: z.boolean(),
    blue: z.boolean(),
    green: z.boolean(),
  }),
  hauntPoints: z.number().min(0),
  legionPoints: z.number().min(0),
  revivalCost: z.number().min(1),
  canRevive: z.boolean(),
  comboHint: TeamIdSchema.nullable(),
});

export type GhostStateMessage = z.infer<typeof GhostStateMessageSchema>;

export const HauntAckMessageSchema = z.object({
  t: z.literal('haunt_ack'),
  ok: z.boolean(),
  lane: TeamIdSchema,
  hazard: HazardKindSchema,
  energy: z.number().min(0),
  reason: z.string().optional(),
});

export const PhoneComboMessageSchema = z.object({
  t: z.literal('combo'),
  lane: TeamIdSchema,
  contributors: z.number().int().min(1),
  bonusPoints: z.number().min(0),
});

export const PhoneRevivalMessageSchema = z.object({
  t: z.literal('revival'),
  team: TeamIdSchema,
  hearts: z.number().int().min(1),
});

export const ServerPlayMessageSchema = z.discriminatedUnion('t', [
  WelcomeMessageSchema,
  SnapshotMessageSchema,
  BeatResultMessageSchema,
  AuditOpenMessageSchema,
  AuditResultMessageSchema,
  GhostStateMessageSchema,
  HauntAckMessageSchema,
  PhoneComboMessageSchema,
  PhoneRevivalMessageSchema,
  NoticeMessageSchema,
  EndMessageSchema,
  PongMessageSchema,
  ErrorMessageSchema,
]);

export type ServerPlayMessage = z.infer<typeof ServerPlayMessageSchema>;

/** Server -> Projector messages on /projector */
export const ProjectorRunnerSchema = z.object({
  team: TeamIdSchema,
  laneIndex: z.number().int().min(0).max(2),
  hearts: z.number().int().min(0),
  maxHearts: z.number().int().min(1),
  shield: z.number().int().min(0),
  dashCharges: z.number().int().min(0),
  alive: z.boolean(),
  distrusted: z.boolean(),
  state: RunnerAnimStateSchema,
  distance: z.number().min(0),
  lastAction: ActionTypeSchema,
});

export const ProjectorObstacleSchema = z.object({
  id: z.string(),
  team: TeamIdSchema,
  beat: z.number().int().min(0),
  kind: ObstacleKindSchema,
  progress: z.number(),
});

const ProjectorAuditTeamTallySchema = z.object({
  topTargetName: z.string().nullable(),
  skipPct: z.number().min(0).max(100),
  votesCast: z.number().int().min(0),
});

export const ProjectorAuditPanelSchema = z.object({
  auditId: z.number().int().min(1),
  remainingMs: z.number().min(0),
  teamTallies: z.object({
    red: ProjectorAuditTeamTallySchema,
    blue: ProjectorAuditTeamTallySchema,
    green: ProjectorAuditTeamTallySchema,
  }),
});

export const ProjectorGhostHazardSchema = z.object({
  id: z.string(),
  lane: TeamIdSchema,
  hazard: HazardKindSchema,
  telegraphRemainingMs: z.number().min(0),
  isCombo: z.boolean(),
});

export const ProjectorFrameMessageSchema = z.object({
  t: z.literal('frame'),
  serverTime: z.number(),
  phase: PhaseKindSchema,
  beat: z.number().int().min(0),
  beatProgress: z.number().min(0).max(1),
  elapsedMs: z.number().min(0),
  paused: z.boolean(),
  roomCode: z.string(),
  joinUrl: z.string(),
  playerCount: z.number().int().min(0),
  teamCounts: z.object({
    red: z.number().int().min(0),
    blue: z.number().int().min(0),
    green: z.number().int().min(0),
  }),
  ghostCounts: z.object({
    red: z.number().int().min(0),
    blue: z.number().int().min(0),
    green: z.number().int().min(0),
  }),
  mute: z.boolean(),
  reduceMotion: z.boolean(),
  runners: z.array(ProjectorRunnerSchema),
  obstacles: z.array(ProjectorObstacleSchema),
  hauntHazards: z.array(ProjectorGhostHazardSchema),
  votes: z.object({
    red: ActionVotesSchema,
    blue: ActionVotesSchema,
    green: ActionVotesSchema,
  }),
  ticker: z.array(LeaderboardEntrySchema),
  auditPanel: ProjectorAuditPanelSchema.nullable(),
  overlay: z
    .object({
      kind: z.enum(['chaos', 'phase', 'hit', 'audit', 'combo', 'revival']),
      text: z.string(),
      team: TeamIdSchema.optional(),
    })
    .optional(),
});

export const ProjectorHazardSpawnedMessageSchema = z.object({
  t: z.literal('hazard_spawned'),
  id: z.string(),
  lane: TeamIdSchema,
  hazard: HazardKindSchema,
  telegraphMs: z.number().min(0),
  isCombo: z.boolean(),
});

export const ProjectorComboMessageSchema = z.object({
  t: z.literal('combo'),
  lane: TeamIdSchema,
  contributors: z.number().int().min(1),
});

export const ProjectorRevivalMessageSchema = z.object({
  t: z.literal('revival'),
  team: TeamIdSchema,
  hearts: z.number().int().min(1),
});

export const DefectorRevealSchema = z.object({
  playerId: z.string(),
  displayName: z.string(),
  team: TeamIdSchema,
  heartsCaused: z.number().int().min(0),
  score: z.number(),
  roast: z.string(),
});

export const ProjectorRevealMessageSchema = z.object({
  t: z.literal('reveal'),
  winningTeam: TeamIdSchema.nullable(),
  defectors: z.array(DefectorRevealSchema),
  awards: z.array(AwardEntrySchema),
  leaderboard: z.array(LeaderboardEntrySchema),
});

export const ServerProjectorMessageSchema = z.discriminatedUnion('t', [
  ProjectorFrameMessageSchema,
  ProjectorHazardSpawnedMessageSchema,
  ProjectorComboMessageSchema,
  ProjectorRevivalMessageSchema,
  ProjectorRevealMessageSchema,
]);

export type ServerProjectorMessage = z.infer<typeof ServerProjectorMessageSchema>;

/** Host -> Server and Server -> Host messages on /host */
export const HostCommandSchema = z.object({
  t: z.literal('host_cmd'),
  cmd: z.enum([
    'start',
    'pause',
    'resume',
    'skip_act',
    'force_audit',
    'end',
    'reset',
    'add_bots',
    'kick',
    'mute',
    'reduce_motion',
  ]),
  count: z.number().int().min(1).max(60).optional(),
  playerId: z.string().min(1).optional(),
});

export type HostCommand = z.infer<typeof HostCommandSchema>;

export const HostStateMessageSchema = z.object({
  t: z.literal('host_state'),
  phase: PhaseKindSchema,
  beat: z.number().int().min(0),
  paused: z.boolean(),
  roomCode: z.string(),
  joinUrl: z.string(),
  mute: z.boolean(),
  reduceMotion: z.boolean(),
  playerCount: z.number().int().min(0),
  connectedCount: z.number().int().min(0),
  botCount: z.number().int().min(0),
  tickMsP95: z.number().min(0),
  runners: z.array(ProjectorRunnerSchema),
  players: z.array(
    z.object({
      playerId: z.string(),
      displayName: z.string(),
      team: TeamIdSchema,
      connected: z.boolean(),
      isBot: z.boolean(),
      score: z.number(),
      role: RoleKindSchema,
      wasGlitched: z.boolean(),
      windowKind: WindowKindSchema,
    }),
  ),
});

export type HostStateMessage = z.infer<typeof HostStateMessageSchema>;
