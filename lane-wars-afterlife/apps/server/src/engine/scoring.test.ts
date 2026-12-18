import {
  AUDIT_ACCUSE_BONUS,
  DEFECTOR_EJECT_PENALTY,
  DEFECTOR_HEART_LOSS_BONUS,
  DEFECTOR_INFLUENCE_BONUS,
  DEFECTOR_MISLEAD_BONUS,
  SURVIVAL_BONUS_PER_BEAT,
} from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import {
  applyAuditCatchBonus,
  applyDefectorEjectionPenalty,
  scoreCrewBeat,
  scoreDefectorBeat,
} from './scoring.js';

describe('scoring', () => {
  it('rewards contrarian crew votes and caps payout', () => {
    const res = scoreCrewBeat({
      runnerAlive: true,
      votedThisBeat: true,
      playerAction: 'jump',
      playerSafe: true,
      obstacle: 'barrier_jump',
      doubleDown: true,
      contrarianMult: 4,
      safeShare: 0.2,
      wasGlitched: false,
      currentCorrectVotes: 4,
      currentChips: 1,
    });
    expect(res.isCorrectVote).toBe(true);
    expect(res.scoreDelta).toBe(80 + SURVIVAL_BONUS_PER_BEAT);
    expect(res.contrarianBonus).toBe(80);
    expect(res.nextChips).toBe(2);
  });

  it('rewards defector influence and heart loss, and penalizes ejection with floor 0', () => {
    const mislead = scoreDefectorBeat({
      runnerAlive: true,
      votedThisBeat: true,
      playerAction: 'slide',
      safeAction: 'jump',
      teamChosenAction: 'slide',
      teamDamageTaken: 0,
      playerHarmfulVote: true,
    });
    expect(mislead.scoreDelta).toBe(
      SURVIVAL_BONUS_PER_BEAT + DEFECTOR_MISLEAD_BONUS + DEFECTOR_INFLUENCE_BONUS,
    );

    const heartHit = scoreDefectorBeat({
      runnerAlive: true,
      votedThisBeat: true,
      playerAction: 'slide',
      safeAction: 'jump',
      teamChosenAction: 'slide',
      teamDamageTaken: 1,
      playerHarmfulVote: true,
    });
    expect(heartHit.heartsCausedDelta).toBe(1);
    expect(heartHit.scoreDelta).toBe(SURVIVAL_BONUS_PER_BEAT + DEFECTOR_HEART_LOSS_BONUS);

    expect(applyAuditCatchBonus(100)).toBe(100 + AUDIT_ACCUSE_BONUS);
    expect(applyDefectorEjectionPenalty(30)).toBe(0);
    expect(applyDefectorEjectionPenalty(120)).toBe(120 - DEFECTOR_EJECT_PENALTY);
  });
});
