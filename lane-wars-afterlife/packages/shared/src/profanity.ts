import { NICK_MAX_LEN, NICK_MIN_LEN } from './balance.js';

const BLOCKED_TERMS = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'cunt',
  'dick',
  'cock',
  'pussy',
  'whore',
  'slut',
  'bastard',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'chutiya',
  'madarchod',
  'behenchod',
  'bhenchod',
  'bhosdike',
  'randi',
  'harami',
  'gaandu',
  'gandu',
  'lund',
  'chut',
];

const CONTROL_AND_ZERO_WIDTH_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const MULTI_SPACE_RE = /\s+/g;

export type SanitizeNickResult =
  | { ok: true; displayName: string }
  | { ok: false; reason: string };

/**
 * Strips unsafe control/zero-width characters, collapses spaces, enforces length
 * bounds, and checks against a profanity blocklist before rendering on the projector.
 */
export function sanitizeNickname(raw: string): SanitizeNickResult {
  const cleaned = raw
    .replace(CONTROL_AND_ZERO_WIDTH_RE, '')
    .replace(MULTI_SPACE_RE, ' ')
    .trim();

  if (cleaned.length < NICK_MIN_LEN) {
    return { ok: false, reason: `Nickname must be at least ${NICK_MIN_LEN} characters.` };
  }

  const bounded = cleaned.slice(0, NICK_MAX_LEN).trim();
  if (bounded.length < NICK_MIN_LEN) {
    return { ok: false, reason: `Nickname must be at least ${NICK_MIN_LEN} characters.` };
  }

  const normalized = bounded.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const term of BLOCKED_TERMS) {
    if (normalized.includes(term)) {
      return { ok: false, reason: 'Please choose a cleaner nickname for the projector.' };
    }
  }

  return { ok: true, displayName: bounded };
}

/**
 * Ensures unique room display names by appending #2, #3, etc. if needed.
 */
export function deduplicateNickname(baseName: string, existingLowerNames: Set<string>): string {
  if (!existingLowerNames.has(baseName.toLowerCase())) {
    return baseName;
  }

  let suffix = 2;
  while (suffix < 1000) {
    const tag = `#${suffix}`;
    const trimmedBase = baseName.slice(0, Math.max(1, NICK_MAX_LEN - tag.length));
    const candidate = `${trimmedBase}${tag}`;
    if (!existingLowerNames.has(candidate.toLowerCase())) {
      return candidate;
    }
    suffix += 1;
  }
  return `Runner#${Math.floor(Math.random() * 900 + 100)}`;
}
