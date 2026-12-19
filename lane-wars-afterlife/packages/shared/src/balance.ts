/**
 * Central game balance and runtime budget constants.
 * Every designer-tunable number lives here with a short rationale.
 */

/** Duration of one action/obstacle beat in milliseconds (~30% slower for fair reaction + Ghost hunting). */
export const BEAT_MS = 1080;

/** Server simulation tick frequency in Hz. */
export const TICK_HZ = 20;

/** Fixed timestep duration in milliseconds. */
export const TICK_MS = 1000 / TICK_HZ;

/** Projector broadcast frequency in Hz. */
export const PROJECTOR_HZ = 15;

/** Minimum interval between projector frame broadcasts in milliseconds. */
export const PROJECTOR_INTERVAL_MS = Math.floor(1000 / PROJECTOR_HZ);

/** Starting and maximum hearts per individual runner. */
export const HEARTS = 3;

/** Starting dash charges per runner. */
export const DASH_CHARGES_START = 2;

/** Maximum dash charges a runner can bank. */
export const DASH_CHARGES_MAX = 3;

/** Beats required to regenerate one dash charge. */
export const DASH_REGEN_BEATS = 8;

/** Act I ("Warmup") duration in seconds. */
export const ACT_I_DURATION_S = 35;

/** Act II ("Speed Ramp") duration in seconds. */
export const ACT_II_DURATION_S = 50;

/** Act III ("Sudden Death") duration in seconds. */
export const ACT_III_DURATION_S = 35;

/** Hard safety cap for total active match duration in seconds (2-minute timer). */
export const MAX_MATCH_DURATION_S = 120;

/** Maximum Spook Energy a Ghost player can store. */
export const SPOOK_MAX = 100;

/** Starting Spook Energy when becoming a Ghost. */
export const SPOOK_START = 55;

/** Spook Energy regenerated per second. */
export const SPOOK_REGEN_PER_S = 16;

/** Act III Sudden Death Spook Energy regen multiplier. */
export const SPOOK_ACT3_MULTIPLIER = 1.75;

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
  pothole: 1600,
  banana: 1200,
  fake_coin: 1800,
  dhaka: 1900,
  jhumka: 2200,
  tram: 4000,
} as const;

/** Time window inside which multiple Ghost hazards on the same lane merge into Tram Rush. */
export const COMBO_WINDOW_MS = 2000;

/** Minimum distinct Ghost contributors required to trigger a Combo Haunt. */
export const COMBO_MIN_GHOSTS = 5;

/** Base Haunt Points for dealing damage, slowdown, combo bonus, or wasted hazard. */
export const HAUNT_DAMAGE_POINTS = 35;
export const HAUNT_SLOWDOWN_POINTS = 15;
export const HAUNT_WASTE_PENALTY = 5;
export const COMBO_BONUS_POINTS = 30;

/** Comeback scoring multiplier for fallen Ghosts haunting living runners. */
export const GHOST_MULTIPLIER = 1.5;

/** Pooled Legion Haunt Points required to revive 1 fallen teammate with 1 heart. */
export const REVIVAL_COST = 240;

/** Spook Energy gained and cooldown shaved (ms) when a Ghost taps a floating Soul Orb. */
export const ORB_SPOOK_GAIN = 8;
export const ORB_COOLDOWN_SHAVE_MS = 600;
export const ORB_COOLDOWN_MS = 2500;

/** Duration (ms) of the Carnival Spin / dizzy camera effect from Jhumka traps. */
export const DIZZY_DURATION_MS = 1800;

/** Maximum haunt messages per second accepted per Ghost socket. */
export const MAX_HAUNTS_PER_S = 3;

/** Runner speed progression curve across beats. */
export const SPEED_CURVE = {
  base: 1.0,
  perBeat: 0.011,
  max: 2.15,
} as const;

/** Survival bonus awarded per beat while a player is alive. */
export const SURVIVAL_BONUS_PER_BEAT = 5;

/** Bonus points for cleanly dodging a road barrier or overhang. */
export const DODGE_BONUS = 15;

/** Bonus points for collecting a coin line on time. */
export const COIN_BONUS = 25;

/** Probability an obstacle spawns on a given lane/beat. */
export const OBSTACLE_SPAWN_RATE = 0.46;

/** Share of spawned road beats that are coin lines instead of hazards. */
export const COIN_LINE_SHARE = 0.26;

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
export const RATE_LIMIT_PER_S = 12;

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
