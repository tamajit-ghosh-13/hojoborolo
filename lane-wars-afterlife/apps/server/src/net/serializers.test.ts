import { describe, expect, it } from 'vitest';
import { addPlayerToRoom, createRoomState, startMatch } from '../engine/phases.js';
import { serializeGhostState, serializePhone, serializeProjector } from './serializers.js';

describe('serializer payload budgets', () => {
  it('keeps 100-player projector pack frame (with usernames) under 8 KB and phone snapshot under 1 KB', () => {
    let room = createRoomState(77, 'PACK');
    for (let i = 0; i < 100; i += 1) {
      room = addPlayerToRoom(room, {
        id: `p${i}`,
        displayName: `Player_${i}`,
        token: `secret_${i}`,
        isBot: false,
        nowMs: 0,
      }).state;
    }
    room = startMatch(room);

    const phone = serializePhone(room, 'p0', 1000);
    const phoneJson = JSON.stringify(phone);
    expect(Buffer.byteLength(phoneJson, 'utf8')).toBeLessThan(1024);
    expect(phoneJson).not.toContain('secret_');

    // Simulate one fallen ghost and verify spectator state fits compactly under 2 KB
    const p0 = room.players.get('p0')!;
    const ghostRoom = {
      ...room,
      players: new Map(room.players).set('p0', { ...p0, alive: false, hearts: 0 }),
    };
    const ghost = serializeGhostState(ghostRoom, 'p0');
    expect(ghost).not.toBeNull();
    const ghostBytes = Buffer.byteLength(JSON.stringify(ghost), 'utf8');
    expect(ghostBytes).toBeLessThan(2048);
    expect(ghost!.laneAliveCounts.red + ghost!.laneAliveCounts.blue + ghost!.laneAliveCounts.green).toBe(99);
    expect(ghost!.laneCombo.red.target).toBe(5);
    expect(ghost!.laneRunners.red.length).toBeGreaterThan(0);

    const proj = serializeProjector(room, 1000, 'http://localhost:3000');
    const projJson = JSON.stringify(proj);
    expect(proj.pack.length).toBe(100);
    expect(Buffer.byteLength(projJson, 'utf8')).toBeLessThan(8192);
  });
});
