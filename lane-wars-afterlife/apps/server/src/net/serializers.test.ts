import { describe, expect, it } from 'vitest';
import { openAudit, recordAuditVote } from '../engine/audit.js';
import { addPlayerToRoom, createRoomState, startMatch } from '../engine/phases.js';
import { createRng } from '../engine/rng.js';
import { serializePhone, serializeProjector } from './serializers.js';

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

      expect(Buffer.byteLength(json, 'utf8')).toBeLessThan(1024);
      expect(payload!.role).toBeUndefined();
      expect(json).not.toContain('defector');
      expect(json).not.toContain('wasGlitched');
      expect(json).not.toContain('secret_token_');
      for (const defector of defectorPlayers) {
        expect(json).not.toContain(defector.displayName);
      }

      if (payload!.window.kind === 'scout') {
        expect(json).not.toContain('barrier_jump');
        expect(json).not.toContain('overhead_slide');
        expect(json).not.toContain('coin_line');
      }
    }

    const firstDefector = defectorPlayers[0]!;
    const defPayload = serializePhone(room, firstDefector.id, 1000);
    expect(defPayload!.role).toBe('defector');
    const defJson = JSON.stringify(defPayload);
    for (const otherDef of defectorPlayers.slice(1)) {
      expect(defJson).not.toContain(otherDef.displayName);
    }
  });

  it('never leaks roles or other players audit votes during Act II active audits', () => {
    const rng = createRng(55);
    let room = createRoomState(55, 'AUDL');
    for (let i = 0; i < 60; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Student${i}`,
        token: `tok_${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room, rng);
    room = { ...room, phase: 'act2' };
    room = openAudit(room);

    const redCrew = Array.from(room.players.values()).filter(
      (p) => p.team === 'red' && p.role === 'crew',
    );
    const redDef = Array.from(room.players.values()).find(
      (p) => p.team === 'red' && p.role === 'defector',
    )!;
    room = recordAuditVote(room, redDef.id, room.activeAudit!.auditId, redCrew[0]!.id);
    room = recordAuditVote(room, redCrew[1]!.id, room.activeAudit!.auditId, redDef.id);

    const crewView = serializePhone(room, redCrew[0]!.id, 5000);
    const crewJson = JSON.stringify(crewView);
    expect(Buffer.byteLength(crewJson, 'utf8')).toBeLessThan(1024);
    expect(crewJson).not.toContain('defector');
    expect(crewJson).not.toContain(redDef.id);
    expect(crewView!.activeAudit?.myTargetId).toBeNull();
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
