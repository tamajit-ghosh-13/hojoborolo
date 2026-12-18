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
});
