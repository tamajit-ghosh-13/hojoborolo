import { RATE_LIMIT_PER_S } from '@lane-wars/shared';

export interface RateBucket {
  windowStartMs: number;
  count: number;
}

export function createRateBucket(nowMs: number): RateBucket {
  return { windowStartMs: nowMs, count: 0 };
}

/**
 * Allows at most RATE_LIMIT_PER_S inbound messages per 1-second window.
 */
export function allowMessage(bucket: RateBucket, nowMs: number): boolean {
  if (nowMs - bucket.windowStartMs >= 1000) {
    bucket.windowStartMs = nowMs;
    bucket.count = 1;
    return true;
  }
  if (bucket.count >= RATE_LIMIT_PER_S) {
    return false;
  }
  bucket.count += 1;
  return true;
}
