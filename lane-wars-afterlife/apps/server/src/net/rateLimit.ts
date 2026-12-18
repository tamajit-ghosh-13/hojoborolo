import { RATE_LIMIT_PER_S } from '@lane-wars/shared';

export interface RateBucket {
  windowStartMs: number;
  count: number;
}

export function createRateBucket(nowMs: number): RateBucket {
  return { windowStartMs: nowMs, count: 0 };
}

/**
 * Allows at most `limit` inbound messages per 1-second window.
 */
export function allowMessage(bucket: RateBucket, nowMs: number, limit = RATE_LIMIT_PER_S): boolean {
  if (nowMs - bucket.windowStartMs >= 1000) {
    bucket.windowStartMs = nowMs;
    bucket.count = 1;
    return true;
  }
  if (bucket.count >= limit) {
    return false;
  }
  bucket.count += 1;
  return true;
}
