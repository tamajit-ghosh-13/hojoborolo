import {
  AUDIT_ACCUSE_BONUS,
  CHIP_EARN_EVERY_BEATS,
  CHIPS_MAX,
  COIN_BONUS,
  DEFECTOR_EJECT_PENALTY,
  DEFECTOR_HEART_LOSS_BONUS,
  DEFECTOR_INFLUENCE_BONUS,
  DEFECTOR_MISLEAD_BONUS,
  PAYOUT_BASE,
  PAYOUT_BEAT_MAX,
  PAYOUT_CAP,
  SURVIVAL_BONUS_PER_BEAT,
  type ActionType,
  type ObstacleKind,
} from '@lane-wars/shared';

export interface CrewBeatScoreInput {
  runnerAlive: boolean;
  votedThisBeat: boolean;
  playerAction: ActionType;
  playerSafe: boolean;
  obstacle: ObstacleKind | null;
  doubleDown: boolean;
  contrarianMult: number;
  safeShare: number;
  wasGlitched: boolean;
  currentCorrectVotes: number;
  currentChips: number;
}

export interface CrewBeatScoreOutput {
  scoreDelta: number;
  isCorrectVote: boolean;
  contrarianBonus: number;
  glitchedMiss: boolean;
  nextChips: number;
}

/**
 * Computes a Crew player's per-beat score using inverse-popularity contrarian payout.
 */
export function scoreCrewBeat(input: CrewBeatScoreInput): CrewBeatScoreOutput {
  let scoreDelta = input.runnerAlive ? SURVIVAL_BONUS_PER_BEAT : 0;
  let isCorrectVote = false;
  let contrarianBonus = 0;
  let glitchedMiss = false;
  let nextChips = input.currentChips;

  if (!input.votedThisBeat) {
    return { scoreDelta, isCorrectVote, contrarianBonus, glitchedMiss, nextChips };
  }

  const optimalForCoin = input.obstacle !== 'coin_line' || input.playerAction === 'collect';
  if (input.playerSafe && optimalForCoin) {
    isCorrectVote = true;
    const mult = input.doubleDown ? 2 : 1;
    const baseGain = Math.round(PAYOUT_BASE * input.contrarianMult) * mult;
    const coinExtra =
      input.obstacle === 'coin_line' && input.playerAction === 'collect' ? COIN_BONUS : 0;
    const earned = Math.min(PAYOUT_BEAT_MAX, baseGain + coinExtra);
    scoreDelta += earned;
    if (input.safeShare < 0.5) {
      contrarianBonus = earned;
    }
    const nextCorrect = input.currentCorrectVotes + 1;
    if (nextCorrect % CHIP_EARN_EVERY_BEATS === 0 && nextChips < CHIPS_MAX) {
      nextChips += 1;
    }
  } else if (input.wasGlitched) {
    glitchedMiss = true;
  }

  return { scoreDelta, isCorrectVote, contrarianBonus, glitchedMiss, nextChips };
}

export interface DefectorBeatScoreInput {
  runnerAlive: boolean;
  votedThisBeat: boolean;
  playerAction: ActionType;
  safeAction: ActionType;
  teamChosenAction: ActionType;
  teamDamageTaken: number;
  playerHarmfulVote: boolean;
}

export interface DefectorBeatScoreOutput {
  scoreDelta: number;
  heartsCausedDelta: number;
}

/**
 * Computes a Defector's per-beat score from hearts drained and influence when the team
 * follows a harmful action.
 */
export function scoreDefectorBeat(input: DefectorBeatScoreInput): DefectorBeatScoreOutput {
  let scoreDelta = input.runnerAlive ? SURVIVAL_BONUS_PER_BEAT : 0;
  let heartsCausedDelta = 0;

  if (input.teamDamageTaken > 0) {
    scoreDelta += DEFECTOR_HEART_LOSS_BONUS;
    heartsCausedDelta = 1;
  } else if (input.votedThisBeat && input.playerHarmfulVote && input.teamChosenAction !== input.safeAction) {
    scoreDelta += DEFECTOR_MISLEAD_BONUS;
    if (input.playerAction === input.teamChosenAction) {
      scoreDelta += DEFECTOR_INFLUENCE_BONUS;
    }
  }

  return { scoreDelta, heartsCausedDelta };
}

export function applyAuditCatchBonus(currentScore: number): number {
  return currentScore + AUDIT_ACCUSE_BONUS;
}

export function applyDefectorEjectionPenalty(currentScore: number): number {
  return Math.max(0, currentScore - DEFECTOR_EJECT_PENALTY);
}
