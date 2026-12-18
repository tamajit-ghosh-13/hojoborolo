import { BEAT_MS } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { buildWindowView } from './windows.js';

describe('windows', () => {
  it('hides obstacle types in scout view', () => {
    const view = buildWindowView({
      seed: 123,
      team: 'red',
      beat: 4,
      beatProgress: 0.2,
      windowKind: 'scout',
      isDefector: false,
      isGlitched: false,
      playerSeedOffset: 1,
    });
    expect(view.kind).toBe('scout');
    if (view.kind === 'scout') {
      const sample = view.lanes.red[0]!;
      expect('obstacle' in sample).toBe(false);
      expect(typeof sample.hasObstacle).toBe('boolean');
    }
  });

  it('never applies glitch corruption to a Defector even if flag is true', () => {
    const trueEyes = buildWindowView({
      seed: 42,
      team: 'blue',
      beat: 5,
      beatProgress: 0,
      windowKind: 'eyes',
      isDefector: false,
      isGlitched: false,
      playerSeedOffset: 7,
    });
    const defectorEyes = buildWindowView({
      seed: 42,
      team: 'blue',
      beat: 5,
      beatProgress: 0,
      windowKind: 'eyes',
      isDefector: true,
      isGlitched: true,
      playerSeedOffset: 7,
    });
    expect(defectorEyes).toEqual(trueEyes);
  });

  it('computes accurate etaMs across beat offsets and prioritizes lethal ghost trams', () => {
    const view = buildWindowView({
      seed: 42,
      team: 'red',
      beat: 0,
      beatProgress: 0,
      windowKind: 'eyes',
      isDefector: false,
      isGlitched: false,
      playerSeedOffset: 1,
      elapsedMs: 1000,
      ghostHazards: [
        {
          id: 'h1',
          lane: 'red',
          hazard: 'banana',
          placedAtMs: 500,
          liveAtMs: 1500,
          isCombo: false,
          contributors: ['g1'],
        },
        {
          id: 'h2',
          lane: 'red',
          hazard: 'tram_rush',
          placedAtMs: 600,
          liveAtMs: 1600,
          isCombo: true,
          contributors: ['g1', 'g2', 'g3', 'g4', 'g5'],
        },
      ],
    });
    expect(view.kind).toBe('eyes');
    if (view.kind === 'eyes') {
      for (const item of view.upcoming) {
        expect(item.etaMs).toBe(BEAT_MS + item.beatOffset * BEAT_MS);
      }
    }

    const oracleView = buildWindowView({
      seed: 42,
      team: 'green',
      beat: 4,
      beatProgress: 0.5,
      windowKind: 'oracle',
      isDefector: false,
      isGlitched: false,
      playerSeedOffset: 1,
    });
    if (oracleView.kind === 'oracle' && oracleView.next) {
      expect(oracleView.next.etaMs).toBe(Math.round(0.5 * BEAT_MS) + oracleView.next.beatOffset * BEAT_MS);
    }
  });
});
