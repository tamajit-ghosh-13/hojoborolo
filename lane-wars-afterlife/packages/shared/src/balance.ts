/**
 * Central game balance and runtime budget constants.
 * Every designer-tunable number lives here with a short rationale.
 */

/** Duration of one voting beat in milliseconds. */
export const BEAT_MS = 1200;

/** Server simulation tick frequency in Hz. */
export const TICK_HZ = 20;

/** Fixed timestep duration in milliseconds. */
export const TICK_MS = 1000 / TICK_HZ;

/** Projector broadcast frequency in Hz. */
export const PROJECTOR_HZ = 15;

/** Minimum interval between projector frame broadcasts in milliseconds. */
export const PROJECTOR_INTERVAL_MS = Math.floor(1000 / PROJECTOR_HZ);

/** Starting and maximum hearts per team runner. */
export const HEARTS = 4;

/** Starting dash charges per team runner. */
export const DASH_CHARGES_START = 2;

/** Maximum dash charges a runner can bank. */
export const DASH_CHARGES_MAX = 3;

/** Beats required to regenerate one dash charge. */
export const DASH_REGEN_BEATS = 16;

/** Target number of hidden Defectors per team in a full room (~20/team). */
export const DEFECTORS_PER_TEAM = 3;

/** Fraction of a team assigned as Defectors when team is smaller than 20. */
export const DEFECTOR_TEAM_RATIO = 0.15;

/** Minimum players on a team before assigning a Defector. */
export const DEFECTOR_MIN_TEAM_SIZE = 3;

/** Share of Crew players secretly given a Glitched feed. */
export const GLITCH_RATE = 0.1;

/** Probability a Glitched player receives a misleading obstacle on a beat. */
export const GLITCH_BEAT_RATE = 0.2;

/** How often fog windows rotate across players, in seconds. */
export const WINDOW_ROTATE_S = 45;

/** How far ahead Eyes window sees in own lane, in milliseconds. */
export const EYES_LOOKAHEAD_MS = 1500;

/** How far ahead Scout window sees shapes across all lanes, in milliseconds. */
export const SCOUT_LOOKAHEAD_MS = 2500;

/** How many beats ahead Oracle window checks for the next obstacle. */
export const ORACLE_LOOKAHEAD_BEATS = 3;

/** Act I duration in seconds before transitioning to The Drop. */
export const ACT_I_DURATION_S = 150;

/** Total beats in Act I, derived from duration and beat interval. */
export const ACT_I_TOTAL_BEATS = Math.ceil((ACT_I_DURATION_S * 1000) / BEAT_MS);

/** Brief dramatic flash duration for "SABOTAGE DETECTED" between Act I and Act II. */
export const THE_DROP_DURATION_S = 4;

/** Act II ("The Hunt") duration in seconds. */
export const ACT_II_DURATION_S = 240;

/** Act III ("Sudden Death") duration in seconds. */
export const ACT_III_DURATION_S = 90;

/** How often Audits open during Act II / Act III, in seconds. */
export const AUDIT_EVERY_S = 75;

/** How long players have to vote during an Audit, in seconds. */
export const AUDIT_DURATION_S = 15;

/** Duration of the Distrust debuff after ejecting an innocent Crew player, in seconds. */
export const DISTRUST_DURATION_S = 15;

/** Vote cooldown / slower vote delay applied to a team under Distrust, in milliseconds. */
export const DISTRUST_VOTE_DELAY_MS = 450;

/** Bonus points awarded to each accuser who voted for an ejected Defector. */
export const AUDIT_ACCUSE_BONUS = 40;

/** Penalty subtracted from a Defector's score when caught and ejected. */
export const DEFECTOR_EJECT_PENALTY = 50;

/** Influence bonus awarded to a Defector when their team follows a misleading vote. */
export const DEFECTOR_INFLUENCE_BONUS = 10;

/** Maximum heart-shields a team runner can hold from catching Defectors. */
export const MAX_SHIELD = 2;

/** Maximum Spook Energy a Ghost player can store. */
export const SPOOK_MAX = 100;

/** Starting Spook Energy when becoming a Ghost. */
export const SPOOK_START = 40;

/** Spook Energy regenerated per second. */
export const SPOOK_REGEN_PER_S = 9;

/** Act III Sudden Death Spook Energy regen multiplier. */
export const SPOOK_ACT3_MULTIPLIER = 1.5;

/** Fair telegraph warning duration before a Ghost hazard goes live, in milliseconds. */
export const HAUNT_TELEGRAPH_MS = 800;

/** Spook Energy cost per Ghost hazard type. */
export const HAUNT_COSTS = {
  pothole: 16,
  banana: 12,
  fake_coin: 18,
  dhaka: 20,
  jhumka: 24,
  tram: 38,
} as const;

/** Per-hazard cooldown in milliseconds. */
export const HAUNT_COOLDOWNS_MS = {
  pothole: 2400,
  banana: 1800,
  fake_coin: 2600,
  dhaka: 2800,
  jhumka: 3200,
  tram: 6000,
} as const;

/** Time window inside which multiple Ghost hazards on the same lane merge into Tram Rush. */
export const COMBO_WINDOW_MS = 2000;

/** Minimum distinct Ghost contributors required to trigger a Combo Haunt. */
export const COMBO_MIN_GHOSTS = 5;

/** Base Haunt Points for dealing heart damage, slowdown, combo bonus, or wasted hazard. */
export const HAUNT_DAMAGE_POINTS = 35;
export const HAUNT_SLOWDOWN_POINTS = 15;
export const HAUNT_WASTE_PENALTY = 5;
export const COMBO_BONUS_POINTS = 30;

/** Comeback scoring multiplier for dead teams' Ghost Legion. */
export const GHOST_MULTIPLIER = 1.5;

/** First-90-seconds scoring multiplier for ejected Free Ghosts. */
export const FREE_GHOST_BONUS = 2.0;

/** Window duration in seconds for the Free Ghost x2 bonus. */
export const FREE_GHOST_BONUS_DURATION_S = 90;

/** Pooled Legion Haunt Points required to revive a fallen team runner with 1 heart. */
export const REVIVAL_COST = 450;

/** Maximum haunt messages per second accepted per Ghost socket. */
export const MAX_HAUNTS_PER_S = 3;

/** Stagger duration after taking a hit, in milliseconds. */
export const STAGGER_MS = 800;

/** Runner speed progression curve across beats. */
export const SPEED_CURVE = {
  base: 1.0,
  perBeat: 0.006,
  max: 2.0,
} as const;

/** Base contrarian score payout for a correct vote. */
export const PAYOUT_BASE = 10;

/** Maximum inverse-popularity multiplier for contrarian payouts. */
export const PAYOUT_CAP = 4;

/** Maximum per-beat score a single player can earn (prevents runaway luck). */
export const PAYOUT_BEAT_MAX = 80;

/** Survival bonus awarded per beat while the team runner is alive. */
export const SURVIVAL_BONUS_PER_BEAT = 2;

/** Bonus points for collecting a coin line on time. */
export const COIN_BONUS = 15;

/** Starting Nerve chips per player. */
export const CHIPS_START = 1;

/** Maximum Nerve chips a player can hold. */
export const CHIPS_MAX = 3;

/** Beats between earning +1 Nerve chip (on correct votes or steady play). */
export const CHIP_EARN_EVERY_BEATS = 5;

/** Bonus score awarded to a Defector when their team loses a heart. */
export const DEFECTOR_HEART_LOSS_BONUS = 45;

/** Bonus score awarded to a Defector when their team votes into danger. */
export const DEFECTOR_MISLEAD_BONUS = 12;

/** Probability an obstacle spawns on a given lane/beat during Act I. */
export const OBSTACLE_SPAWN_RATE = 0.34;

/** Share of spawned road beats that are coin lines instead of hazards. */
export const COIN_LINE_SHARE = 0.25;

/** Maximum players permitted in a single room. */
export const MAX_PLAYERS = 100;

/** Room join code length. */
export const ROOM_CODE_LENGTH = 4;

/** Minimum and maximum sanitized nickname length. */
export const NICK_MIN_LEN = 2;
export const NICK_MAX_LEN = 16;

/** Heartbeat interval and disconnect timeout in seconds. */
export const HEARTBEAT_S = 5;
export const DISCONNECT_S = 12;

/** Maximum inbound WebSocket messages allowed per socket per second. */
export const RATE_LIMIT_PER_S = 10;

/** Interval between crash-recovery JSON snapshot writes, in seconds. */
export const SNAPSHOT_SAVE_S = 10;

/** Maximum entries kept in the rolling event log buffer. */
export const EVENT_LOG_LIMIT = 5000;

/** Ordered team IDs and color-blind-safe visual metadata. */
export const TEAM_ORDER = ['red', 'blue', 'green'] as const;

export const TEAM_META = {
  red: { label: 'Red', shape: 'circle', color: '#ff4d5a' },
  blue: { label: 'Blue', shape: 'square', color: '#3b9eff' },
  green: { label: 'Green', shape: 'triangle', color: '#2bd47d' },
} as const;
