import { SPEED_CURVE } from '@lane-wars/shared';
import { describe, expect, it } from 'vitest';
import { getObstacleAtBeat, getSpeedAtBeat } from './road.js';

describe('road', () => {
  it('keeps initial beats 0 and 1 safe across all lanes', () => {
    for (const team of ['red', 'blue', 'green'] as const) {
      expect(getObstacleAtBeat(777, team, 0)).toBeNull();
      expect(getObstacleAtBeat(777, team, 1)).toBeNull();
    }
  });

  it('generates deterministic obstacles per seed, team, and beat', () => {
    const first = Array.from({ length: 30 }, (_, i) => getObstacleAtBeat(99, 'red', i));
    const second = Array.from({ length: 30 }, (_, i) => getObstacleAtBeat(99, 'red', i));
    expect(first).toEqual(second);
    expect(first.some((o) => o !== null)).toBe(true);
  });

  it('caps speed progression at SPEED_CURVE.max', () => {
    expect(getSpeedAtBeat(0)).toBe(SPEED_CURVE.base);
    expect(getSpeedAtBeat(1000)).toBe(SPEED_CURVE.max);
  });
});
