import { describe, expect, it } from 'vitest';
import { createRng } from './rng.js';
import {
  assignRolesAndWindows,
  pickBalancedTeam,
  rotateWindows,
  type RoleAssignPlayer,
} from './roles.js';

describe('roles', () => {
  it('balances teams within +/- 1 player', () => {
    const players: Array<{ team: 'red' | 'blue' | 'green' }> = [];
    for (let i = 0; i < 19; i += 1) {
      players.push({ team: pickBalancedTeam(players) });
    }
    const counts = { red: 0, blue: 0, green: 0 };
    for (const p of players) counts[p.team] += 1;
    expect(Math.max(...Object.values(counts)) - Math.min(...Object.values(counts))).toBeLessThanOrEqual(
      1,
    );
  });

  it('assigns defectors, glitched crew, and never leaves a defector blind or glitched', () => {
    const rng = createRng(42);
    const players: RoleAssignPlayer[] = Array.from({ length: 60 }, (_, idx) => ({
      id: `p${idx}`,
      team: (['red', 'blue', 'green'] as const)[idx % 3]!,
      role: 'crew',
      wasGlitched: false,
      windowKind: 'eyes',
    }));

    const assigned = assignRolesAndWindows(players, rng);
    const defectors = assigned.filter((p) => p.role === 'defector');
    const glitched = assigned.filter((p) => p.wasGlitched);

    expect(defectors.length).toBe(9);
    expect(glitched.length).toBeGreaterThan(0);
    for (const d of defectors) {
      expect(d.wasGlitched).toBe(false);
      expect(d.windowKind === 'eyes' || d.windowKind === 'oracle').toBe(true);
    }
  });

  it('rotates crew windows to a different kind', () => {
    const rng = createRng(10);
    const rotated = rotateWindows(
      [
        { id: 'c1', team: 'red', role: 'crew', wasGlitched: false, windowKind: 'blind' },
        { id: 'd1', team: 'red', role: 'defector', wasGlitched: false, windowKind: 'eyes' },
      ],
      rng,
    );
    expect(rotated[0]!.windowKind).not.toBe('blind');
    expect(rotated[1]!.windowKind).toBe('oracle');
  });
});
