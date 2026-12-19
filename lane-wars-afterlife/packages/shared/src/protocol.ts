import { z } from 'zod';
import { NICK_MAX_LEN, NICK_MIN_LEN, ROOM_CODE_LENGTH } from './balance.js';

export const TeamIdSchema = z.enum(['red', 'blue', 'green']);
export const ActionTypeSchema = z.enum(['jump', 'slide', 'hold', 'dash', 'collect']);
export const PhaseKindSchema = z.enum(['lobby', 'act1', 'act2', 'act3', 'epilogue']);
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

/** Client -> Server messages on /play */
export const JoinMessageSchema = z.object({
  t: z.literal('join'),
  code: z.string().trim().min(1).max(ROOM_CODE_LENGTH),
  nick: z.string().min(1).max(NICK_MAX_LEN * 2),
  token: z.string().min(1).max(512).optional(),
  isBot: z.boolean().optional(),
  preferredTeam: TeamIdSchema.optional(),
});

export const ActionMessageSchema = z.object({
  t: z.literal('action'),
  beat: z.number().int().min(0),
  action: ActionTypeSchema,
});

export const HauntMessageSchema = z.object({
  t: z.literal('haunt'),
  lane: TeamIdSchema,
  hazard: BaseHazardKindSchema,
});

export const OrbMessageSchema = z.object({
  t: z.literal('orb'),
});

export const PingMessageSchema = z.object({
  t: z.literal('ping'),
  ts: z.number().finite(),
});

export const ClientPlayMessageSchema = z.discriminatedUnion('t', [
  JoinMessageSchema,
  ActionMessageSchema,
  HauntMessageSchema,
  OrbMessageSchema,
  PingMessageSchema,
]);

export type ClientPlayMessage = z.infer<typeof ClientPlayMessageSchema>;

export const UpcomingObstacleSchema = z.object({
  beatOffset: z.number().int().min(0),
  etaMs: z.number().min(0),
  obstacle: ObstacleKindSchema,
});

export const IncomingGhostHazardSchema = z.object({
  id: z.string(),
  hazard: HazardKindSchema,
  telegraphRemainingMs: z.number().min(0),
  isCombo: z.boolean(),
});

export const LeaderboardEntrySchema = z.object({
  playerId: z.string(),
  displayName: z.string(),
  team: TeamIdSchema,
  score: z.number(),
  alive: z.boolean(),
});

export const AwardEntrySchema = z.object({
  id: z.enum([
    'last_survivor',
    'coin_magnet',
    'ghost_of_the_night',
    'dash_master',
    'iron_runner',
  ]),
  title: z.string(),
  winnerName: z.string(),
  team: TeamIdSchema,
  detail: z.string(),
});

export const LastSurvivorSummarySchema = z.object({
  playerId: z.string(),
  displayName: z.string(),
  team: TeamIdSchema,
  hearts: z.number().int().min(0),
  distance: z.number().min(0),
  survivedBeats: z.number().int().min(0),
});

export const TeamPackSummarySchema = z.object({
  team: TeamIdSchema,
  aliveCount: z.number().int().min(0),
  totalCount: z.number().int().min(0),
  ghostCount: z.number().int().min(0),
  topDistance: z.number().min(0),
  revivedOnce: z.boolean(),
});

export const PackRunnerTupleSchema = z.tuple([
  z.string(),
  z.string(),
  z.number().int().min(0).max(2),
  z.number().int().min(0),
  z.union([z.literal(0), z.literal(1)]),
  z.number().int().min(0).max(6),
  z.number().min(-1).max(1),
  z.number(),
  z.number().int().min(0).max(4),
]);

/** Server -> Client messages on /play */
export const WelcomeMessageSchema = z.object({
  t: z.literal('welcome'),
  playerId: z.string(),
  token: z.string(),
  team: TeamIdSchema,
  displayName: z.string().min(NICK_MIN_LEN).max(NICK_MAX_LEN),
  roomCode: z.string(),
});

export const SnapshotMessageSchema = z.object({
  t: z.literal('snapshot'),
  phase: PhaseKindSchema,
  beat: z.number().int().min(0),
  beatProgress: z.number().min(0).max(1),
  beatEndsAt: z.number(),
  remainingMs: z.number().min(0).optional(),
  serverTime: z.number(),
  paused: z.boolean(),
  team: TeamIdSchema,
  hearts: z.number().int().min(0),
  maxHearts: z.number().int().min(1),
  dashCharges: z.number().int().min(0),
  alive: z.boolean(),
  isGhost: z.boolean(),
  distance: z.number().min(0),
  score: z.number(),
  playerCount: z.number().int().min(0),
  aliveCount: z.number().int().min(0),
  teamAliveCounts: z.object({
    red: z.number().int().min(0),
    blue: z.number().int().min(0),
    green: z.number().int().min(0),
  }),
  myAction: ActionTypeSchema.nullable(),
  dizzyRemainingMs: z.number().min(0).optional(),
  upcomingObstacles: z.array(UpcomingObstacleSchema),
  ghostHazards: z.array(IncomingGhostHazardSchema),
});

export type SnapshotMessage = z.infer<typeof SnapshotMessageSchema>;

export const BeatResultMessageSchema = z.object({
  t: z.literal('beat_result'),
  beat: z.number().int().min(0),
  action: ActionTypeSchema,
  safeAction: ActionTypeSchema,
  damage: z.number().int().min(0),
  scoreDelta: z.number(),
  alive: z.boolean(),
});

export const NoticeMessageSchema = z.object({
  t: z.literal('notice'),
  kind: z.enum(['info', 'warn', 'chaos']),
  text: z.string(),
});

export const EndMessageSchema = z.object({
  t: z.literal('end'),
  score: z.number(),
  rank: z.number().int().min(1),
  totalPlayers: z.number().int().min(1),
  alive: z.boolean(),
  distance: z.number().min(0),
  survivedBeats: z.number().int().min(0),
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

const HazardCooldownsSchema = z.object({
  pothole: z.number().min(0),
  banana: z.number().min(0),
  fake_coin: z.number().min(0),
  dhaka: z.number().min(0),
  jhumka: z.number().min(0),
  tram: z.number().min(0),
});

export const GhostSpectatorRunnerTupleSchema = z.tuple([
  z.string(),
  z.number().min(-1).max(1),
  z.number(),
  z.number().int().min(0),
  z.number().int().min(0).max(6),
]);

export const LaneComboStatusSchema = z.object({
  count: z.number().int().min(0),
  target: z.number().int().min(1),
  remainingMs: z.number().min(0),
});

export const GhostStateMessageSchema = z.object({
  t: z.literal('ghost_state'),
  beat: z.number().int().min(0),
  beatProgress: z.number().min(0).max(1),
  paused: z.boolean(),
  energy: z.number().min(0),
  maxEnergy: z.number().min(1),
  cooldowns: HazardCooldownsSchema,
  livingLanes: z.object({
    red: z.boolean(),
    blue: z.boolean(),
    green: z.boolean(),
  }),
  laneAliveCounts: z.object({
    red: z.number().int().min(0),
    blue: z.number().int().min(0),
    green: z.number().int().min(0),
  }),
  laneCombo: z.object({
    red: LaneComboStatusSchema,
    blue: LaneComboStatusSchema,
    green: LaneComboStatusSchema,
  }),
  laneObstacles: z.object({
    red: z.array(UpcomingObstacleSchema),
    blue: z.array(UpcomingObstacleSchema),
    green: z.array(UpcomingObstacleSchema),
  }),
  laneHazards: z.object({
    red: z.array(IncomingGhostHazardSchema),
    blue: z.array(IncomingGhostHazardSchema),
    green: z.array(IncomingGhostHazardSchema),
  }),
  laneRunners: z.object({
    red: z.array(GhostSpectatorRunnerTupleSchema),
    blue: z.array(GhostSpectatorRunnerTupleSchema),
    green: z.array(GhostSpectatorRunnerTupleSchema),
  }),
  hauntPoints: z.number().min(0),
  legionPoints: z.number().min(0),
  revivalCost: z.number().min(1),
  canRevive: z.boolean(),
  comboHint: TeamIdSchema.nullable(),
  lastOutcome: z
    .object({
      id: z.string(),
      lane: TeamIdSchema,
      hazard: HazardKindSchema,
      hits: z.number().int().min(0),
      slows: z.number().int().min(0),
      kills: z.array(z.string()),
      points: z.number(),
      isFork: z.boolean(),
    })
    .optional(),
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
  playerName: z.string(),
  hearts: z.number().int().min(1),
});

export const ServerPlayMessageSchema = z.discriminatedUnion('t', [
  WelcomeMessageSchema,
  SnapshotMessageSchema,
  BeatResultMessageSchema,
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
export const ProjectorObstacleSchema = z.object({
  id: z.string(),
  team: TeamIdSchema,
  beat: z.number().int().min(0),
  kind: ObstacleKindSchema,
  progress: z.number(),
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
  remainingMs: z.number().min(0).optional(),
  paused: z.boolean(),
  roomCode: z.string(),
  joinUrl: z.string(),
  playerCount: z.number().int().min(0),
  teams: z.object({
    red: TeamPackSummarySchema,
    blue: TeamPackSummarySchema,
    green: TeamPackSummarySchema,
  }),
  mute: z.boolean(),
  reduceMotion: z.boolean(),
  pack: z.array(PackRunnerTupleSchema),
  obstacles: z.array(ProjectorObstacleSchema),
  hauntHazards: z.array(ProjectorGhostHazardSchema),
  ticker: z.array(LeaderboardEntrySchema),
  overlay: z
    .object({
      kind: z.enum(['phase', 'hit', 'combo', 'revival']),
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
  playerName: z.string(),
  hearts: z.number().int().min(1),
});

export const ProjectorRevealMessageSchema = z.object({
  t: z.literal('reveal'),
  winningTeam: TeamIdSchema.nullable(),
  lastSurvivor: LastSurvivorSummarySchema.nullable(),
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
    'end',
    'reset',
    'new_room',
    'add_bots',
    'balance_lanes',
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
  remainingMs: z.number().min(0).optional(),
  paused: z.boolean(),
  roomCode: z.string(),
  joinUrl: z.string(),
  mute: z.boolean(),
  reduceMotion: z.boolean(),
  playerCount: z.number().int().min(0),
  connectedCount: z.number().int().min(0),
  botCount: z.number().int().min(0),
  tickMsP95: z.number().min(0),
  teams: z.object({
    red: TeamPackSummarySchema,
    blue: TeamPackSummarySchema,
    green: TeamPackSummarySchema,
  }),
  players: z.array(
    z.object({
      playerId: z.string(),
      displayName: z.string(),
      team: TeamIdSchema,
      connected: z.boolean(),
      isBot: z.boolean(),
      alive: z.boolean(),
      hearts: z.number().int().min(0),
      maxHearts: z.number().int().min(1),
      distance: z.number().min(0),
      score: z.number(),
    }),
  ),
});

export type HostStateMessage = z.infer<typeof HostStateMessageSchema>;
