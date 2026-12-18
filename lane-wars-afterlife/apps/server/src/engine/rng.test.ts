import { describe, expect, it } from 'vitest';
import { createRng, hashSeed } from './rng.js';

describe('rng', () => {
  it('produces identical deterministic sequences for identical seeds', () => {
    const a = createRng(12345);
    const b = createRng(12345);

    const seqA = [a.next(), a.nextInt(10), a.pick(['x', 'y', 'z']), ...a.shuffle([1, 2, 3, 4])];
    const seqB = [b.next(), b.nextInt(10), b.pick(['x', 'y', 'z']), ...b.shuffle([1, 2, 3, 4])];

    expect(seqA).toEqual(seqB);
  });

  it('produces distinct hashes for distinct inputs', () => {
    expect(hashSeed(42, 1, 5)).not.toBe(hashSeed(42, 2, 5));
  });
});
