import { describe, expect, it } from 'vitest';
import {
  ClientPlayMessageSchema,
  HostCommandSchema,
  ServerPlayMessageSchema,
  ServerProjectorMessageSchema,
} from './protocol.js';

describe('protocol schemas', () => {
  it('validates client /play messages', () => {
    expect(
      ClientPlayMessageSchema.safeParse({ t: 'join', code: 'AB12', nick: 'Riya' }).success,
    ).toBe(true);
    expect(
      ClientPlayMessageSchema.safeParse({ t: 'vote', beat: 3, action: 'jump', double: true }).success,
    ).toBe(true);
    expect(
      ClientPlayMessageSchema.safeParse({ t: 'vote', beat: -1, action: 'fly' }).success,
    ).toBe(false);
  });

  it('validates server /play snapshot with typed window union', () => {
    const parsed = ServerPlayMessageSchema.safeParse({
      t: 'snapshot',
      phase: 'act1',
      beat: 4,
      beatEndsAt: 5000,
      serverTime: 4200,
      paused: false,
      team: 'red',
      hearts: 3,
      maxHearts: 3,
      shield: 0,
      dashCharges: 2,
      alive: true,
      distrustRemainingMs: 0,
      isFreeGhost: false,
      playerCount: 12,
      teamVotes: { jump: 60, slide: 20, hold: 20, dash: 0, collect: 0 },
      myVote: 'jump',
      myDouble: false,
      window: {
        kind: 'eyes',
        upcoming: [{ beatOffset: 1, etaMs: 800, obstacle: 'barrier_jump' }],
      },
      chips: 1,
      score: 40,
      activeAudit: null,
    });
    expect(parsed.success).toBe(true);
    expect(
      ClientPlayMessageSchema.safeParse({ t: 'audit_vote', auditId: 1, targetId: 'p2' }).success,
    ).toBe(true);
  });

  it('validates projector frame and host commands', () => {
    expect(
      ServerProjectorMessageSchema.safeParse({
        t: 'frame',
        serverTime: 1000,
        phase: 'lobby',
        beat: 0,
        beatProgress: 0,
        elapsedMs: 0,
        paused: false,
        roomCode: 'LANE',
        joinUrl: 'http://localhost:3000',
        playerCount: 0,
        teamCounts: { red: 0, blue: 0, green: 0 },
        ghostCounts: { red: 0, blue: 0, green: 0 },
        mute: false,
        reduceMotion: false,
        runners: [],
        obstacles: [],
        hauntHazards: [],
        votes: {
          red: { jump: 0, slide: 0, hold: 0, dash: 0, collect: 0 },
          blue: { jump: 0, slide: 0, hold: 0, dash: 0, collect: 0 },
          green: { jump: 0, slide: 0, hold: 0, dash: 0, collect: 0 },
        },
        ticker: [],
        auditPanel: null,
      }).success,
    ).toBe(true);

    expect(HostCommandSchema.safeParse({ t: 'host_cmd', cmd: 'add_bots', count: 10 }).success).toBe(
      true,
    );
  });
});
