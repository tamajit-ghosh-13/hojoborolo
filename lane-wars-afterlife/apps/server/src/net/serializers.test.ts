import { describe, expect, it } from 'vitest';
import { createRng } from '../engine/rng.js';
import { addPlayerToRoom, createRoomState, startMatch } from '../engine/phases.js';
import { serializeProjector, serializePhone } from './serializers.js';

describe('serializer hidden-info leak tests', () => {
  it('never leaks defector, glitched, seed, token, or other player info to crew phones', () => {
    const rng = createRng(77);
    let room = createRoomState(77, 'SAFE');
    for (let i = 0; i < 30; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Student${i}`,
        token: `secret_token_${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);

    const crewPlayers = Array.from(room.players.values()).filter((p) => p.role === 'crew');
    const defectorPlayers = Array.from(room.players.values()).filter((p) => p.role === 'defector');
    expect(defectorPlayers.length).toBeGreaterThan(0);
    expect(crewPlayers.length).toBeGreaterThan(0);

    for (const crew of crewPlayers) {
      const payload = serializePhone(room, crew.id, 1000);
      expect(payload).not.toBeNull();
      const json = JSON.stringify(payload);

      // Must fit comfortably within the 1 KB per-player payload budget.
      expect(Buffer.byteLength(json, 'utf8')).toBeLessThan(1024);

      // Never contains role, glitched status, seed, or any secret tokens.
      expect(payload!.role).toBeUndefined();
      expect(json).not.toContain('defector');
      expect(json).not.toContain('wasGlitched');
      expect(json).not.toContain('secret_token_');
      for (const defector of defectorPlayers) {
        expect(json).not.toContain(defector.displayName);
      }

      // Scout windows must never contain obstacle kind names.
      if (payload!.window.kind === 'scout') {
        expect(json).not.toContain('barrier_jump');
        expect(json).not.toContain('overhead_slide');
        expect(json).not.toContain('coin_line');
      }
    }

    // Defector receives only their own defector role flag, never other defectors' names.
    const firstDefector = defectorPlayers[0]!;
    const defPayload = serializePhone(room, firstDefector.id, 1000);
    expect(defPayload!.role).toBe('defector');
    const defJson = JSON.stringify(defPayload);
    for (const otherDef of defectorPlayers.slice(1)) {
      expect(defJson).not.toContain(otherDef.displayName);
    }
  });

  it('never leaks private roles, glitch flags, or tokens to projector', () => {
    const rng = createRng(88);
    let room = createRoomState(88, 'PROJ');
    for (let i = 0; i < 18; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player${i}`,
        token: `tok_${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);

    const frame = serializeProjector(room, 1000, 'http://localhost:3000');
    const json = JSON.stringify(frame);
    expect(json).not.toContain('defector');
    expect(json).not.toContain('wasGlitched');
    expect(json).not.toContain('tok_');
    expect(json).not.toContain('windowKind');
  });
});
