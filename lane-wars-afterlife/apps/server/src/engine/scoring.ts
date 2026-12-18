import {
  COIN_BONUS,
  DASH_CHARGES_MAX,
  DASH_REGEN_BEATS,
  DODGE_BONUS,
  SURVIVAL_BONUS_PER_BEAT,
  type ActionType,
  type ObstacleKind,
} from '@lane-wars/shared';

export interface PlayerBeatScoreInput {
  aliveAfterBeat: boolean;
  actedThisBeat: boolean;
  action: ActionType;
  safe: boolean;
  obstacle: ObstacleKind | null;
  currentDodges: number;
  currentCoins: number;
  currentDashCharges: number;
  beat: number;
}

export interface PlayerBeatScoreOutput {
  scoreDelta: number;
  dodgedDelta: number;
  coinsDelta: number;
  nextDashCharges: number;
}

/**
 * Computes an individual runner's per-beat score, dodges, coins, and dash regeneration.
 */
export function scorePlayerBeat(input: PlayerBeatScoreInput): PlayerBeatScoreOutput {
  if (!input.aliveAfterBeat) {
    return {
      scoreDelta: 0,
      dodgedDelta: 0,
      coinsDelta: 0,
      nextDashCharges: input.currentDashCharges,
    };
  }

  let scoreDelta = SURVIVAL_BONUS_PER_BEAT;
  let dodgedDelta = 0;
  let coinsDelta = 0;
  let nextDashCharges = input.currentDashCharges;

  if (input.obstacle === 'coin_line' && input.actedThisBeat && input.action === 'collect') {
    scoreDelta += COIN_BONUS;
    coinsDelta = 1;
  } else if (
    (input.obstacle === 'barrier_jump' || input.obstacle === 'overhead_slide') &&
    input.safe
  ) {
    scoreDelta += DODGE_BONUS;
    dodgedDelta = 1;
  }

  if (
    input.action !== 'dash' &&
    (input.beat + 1) % DASH_REGEN_BEATS === 0 &&
    nextDashCharges < DASH_CHARGES_MAX
  ) {
    nextDashCharges += 1;
  }

  return { scoreDelta, dodgedDelta, coinsDelta, nextDashCharges };
}
