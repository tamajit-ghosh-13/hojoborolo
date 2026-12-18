/**
 * Seeded deterministic PRNG utilities using mulberry32.
 * Pure functions and self-contained generator state for replayability.
 */

export interface SeededRng {
  /** Returns a float in [0, 1). */
  next: () => number;
  /** Returns an integer in [0, max). */
  nextInt: (max: number) => number;
  /** Returns a random element from a non-empty readonly array. */
  pick: <T>(items: readonly T[]) => T;
  /** Returns a new Fisher-Yates shuffled copy of the input array. */
  shuffle: <T>(items: readonly T[]) => T[];
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed: number): SeededRng {
  const rand = mulberry32(seed);
  return {
    next: rand,
    nextInt: (max: number): number => {
      if (max <= 0) return 0;
      return Math.floor(rand() * max);
    },
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) {
        throw new Error('Cannot pick from an empty array');
      }
      const idx = Math.floor(rand() * items.length);
      return items[idx] as T;
    },
    shuffle: <T>(items: readonly T[]): T[] => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = copy[i] as T;
        copy[i] = copy[j] as T;
        copy[j] = tmp;
      }
      return copy;
    },
  };
}

/**
 * Mixes integer inputs into a deterministic 32-bit seed for stateless beat lookups.
 */
export function hashSeed(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const part of parts) {
    h ^= part >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
