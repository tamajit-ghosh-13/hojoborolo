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
      ClientPlayMessageSchema.safeParse({
        t: 'join',
        code: 'AB12',
        nick: 'Riya',
        preferredTeam: 'blue',
      }).success,
    ).toBe(true);
    expect(
      ClientPlayMessageSchema.safeParse({ t: 'action', beat: 3, action: 'jump' }).success,
    ).toBe(true);
    expect(
      ClientPlayMessageSchema.safeParse({ t: 'action', beat: -1, action: 'fly' }).success,
    ).toBe(false);
  });

  it('validates individual first-person phone snapshot', () => {
    const parsed = ServerPlayMessageSchema.safeParse({
      t: 'snapshot',
      phase: 'act1',
      beat: 4,
      beatProgress: 0.25,
      beatEndsAt: 5000,
      serverTime: 4200,
      paused: false,
      team: 'red',
      hearts: 3,
      maxHearts: 3,
      dashCharges: 2,
      alive: true,
      isGhost: false,
      distance: 42.5,
      score: 120,
      playerCount: 40,
      aliveCount: 38,
      teamAliveCounts: { red: 13, blue: 12, green: 13 },
      myAction: 'jump',
      upcomingObstacles: [{ beatOffset: 1, etaMs: 900, obstacle: 'barrier_jump' }],
      ghostHazards: [],
    });
    expect(parsed.success).toBe(true);
  });

  it('validates projector pack frame and balance_lanes host command', () => {
    const emptyTeam = (team: 'red' | 'blue' | 'green') => ({
      team,
      aliveCount: 1,
      totalCount: 1,
      ghostCount: 0,
      topDistance: 0,
      revivedOnce: false,
    });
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
        playerCount: 1,
        teams: {
          red: emptyTeam('red'),
          blue: emptyTeam('blue'),
          green: emptyTeam('green'),
        },
        mute: false,
        reduceMotion: false,
        pack: [['p1', 'Riya', 0, 3, 1, 0, 0, 0, 0]],
        obstacles: [],
        hauntHazards: [],
        ticker: [],
      }).success,
    ).toBe(true);

    expect(HostCommandSchema.safeParse({ t: 'host_cmd', cmd: 'balance_lanes' }).success).toBe(true);
    expect(HostCommandSchema.safeParse({ t: 'host_cmd', cmd: 'add_bots', count: 10 }).success).toBe(
      true,
    );
  });
});
