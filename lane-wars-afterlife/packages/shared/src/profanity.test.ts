import { describe, expect, it } from 'vitest';
import { deduplicateNickname, sanitizeNickname } from './profanity.js';

describe('sanitizeNickname', () => {
  it('trims and strips zero-width and control characters', () => {
    const res = sanitizeNickname('  \u200BKolkata\x07Runner  ');
    expect(res).toEqual({ ok: true, displayName: 'KolkataRunner' });
  });

  it('rejects nicknames shorter than 2 characters after sanitization', () => {
    expect(sanitizeNickname('\u200Ba\u200B').ok).toBe(false);
    expect(sanitizeNickname('   ').ok).toBe(false);
  });

  it('caps nicknames at 16 characters', () => {
    const res = sanitizeNickname('VeryLongStudentNicknameHere');
    expect(res).toEqual({ ok: true, displayName: 'VeryLongStudentN' });
  });

  it('blocks profanity even with spaces or symbols inserted', () => {
    expect(sanitizeNickname('s.h.i.t').ok).toBe(false);
    expect(sanitizeNickname('bhen chod').ok).toBe(false);
  });
});

describe('deduplicateNickname', () => {
  it('appends numeric suffixes while staying within 16 characters', () => {
    const used = new Set(['arjun', 'arjun#2']);
    expect(deduplicateNickname('Arjun', used)).toBe('Arjun#3');

    const longUsed = new Set(['sixteencharslong']);
    const deduped = deduplicateNickname('SixteenCharsLong', longUsed);
    expect(deduped.length).toBeLessThanOrEqual(16);
    expect(deduped.endsWith('#2')).toBe(true);
  });
});
