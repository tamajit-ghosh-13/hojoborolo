import { BEAT_MS, HAUNT_COSTS, TEAM_ORDER, type BaseHazardKind } from '@lane-wars/shared';
import { getSafeActionForObstacle, recordPlayerAction } from '../engine/beat.js';
import { getComboHintLane, isLaneAlive, placeGhostHazard } from '../engine/ghosts.js';
import { addPlayerToRoom, createRoomState, startMatch, stepSimulation } from '../engine/phases.js';
import { getObstacleAtBeat } from '../engine/road.js';
import { createRng } from '../engine/rng.js';

const HAZARDS: readonly BaseHazardKind[] = ['banana', 'pothole', 'fake_coin', 'dhaka', 'jhumka', 'tram'];

export function simulateMatch(playerCount = 45, seed = 42) {
  const rng = createRng(seed);
  let room = createRoomState(seed, 'SIM2');

  for (let i = 0; i < playerCount; i += 1) {
    room = addPlayerToRoom(room, {
      id: `p-${i}`,
      displayName: `Runner${i + 1}`,
      token: `tok-${i}`,
      isBot: true,
      nowMs: 0,
    }).state;
  }

  room = startMatch(room);
  let combos = 0;
  let revivals = 0;
  let peakGhosts = 0;

  while (room.phase !== 'epilogue') {
    let ghostsNow = 0;
    for (const p of room.players.values()) {
      if (!p.alive) {
        ghostsNow += 1;
        const living = TEAM_ORDER.filter((t) => isLaneAlive(room.players, t));
        if (living.length > 0 && p.spookEnergy >= 12 && rng.next() < 0.72) {
          const hint = getComboHintLane(room);
          const lane = hint && isLaneAlive(room.players, hint) ? hint : rng.pick(living);
          const affordable = HAZARDS.filter(
            (h) => p.spookEnergy >= HAUNT_COSTS[h] && room.elapsedMs >= p.hazardCooldownsUntil[h],
          );
          if (affordable.length > 0) {
            const res = placeGhostHazard(room, p.id, lane, rng.pick(affordable));
            if (res.ok) {
              room = res.state;
              if (res.comboTriggered) combos += 1;
              if (res.revived) revivals += 1;
            }
          }
        }
        continue;
      }

      const obs = getObstacleAtBeat(room.seed, p.team, room.beat);
      const safe = getSafeActionForObstacle(obs);
      const action =
        rng.next() < 0.25 ? (safe === 'jump' ? 'slide' : 'hold') : safe;
      room = recordPlayerAction(room, p.id, room.beat, action);
    }

    if (ghostsNow > peakGhosts) peakGhosts = ghostsNow;
    const step = stepSimulation(room, BEAT_MS);
    room = step.state;
    revivals += step.revivals.length;
  }

  const reveal = room.revealCache!;
  console.log(
    `=== Pack Survival Sim === Seed=${seed} Players=${playerCount} Beats=${room.beat} Winner=${reveal.winningTeam ?? 'none'} Last=${reveal.lastSurvivor?.displayName ?? 'none'} PeakGhosts=${peakGhosts} Combos=${combos} Revivals=${revivals} TopScore=${reveal.leaderboard[0]?.score ?? 0}`,
  );
  return reveal;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  simulateMatch(45, 42);
}
