import { BEAT_MS, TEAM_ORDER, type ActionType } from '@lane-wars/shared';
import { getSafeActionForObstacle, recordVote } from '../engine/beat.js';
import { addPlayerToRoom, createRoomState, startMatch, stepSimulation } from '../engine/phases.js';
import { getObstacleAtBeat } from '../engine/road.js';
import { createRng, type SeededRng } from '../engine/rng.js';
import { buildWindowView } from '../engine/windows.js';

type BotKind = 'honest' | 'glitched' | 'defector' | 'lazy';

function pickBotAction(
  kind: BotKind,
  seed: number,
  team: 'red' | 'blue' | 'green',
  beat: number,
  windowKind: 'eyes' | 'scout' | 'oracle' | 'blind',
  isGlitched: boolean,
  seedOffset: number,
  rng: SeededRng,
): ActionType | null {
  if (kind === 'lazy' && rng.next() < 0.5) {
    return null;
  }

  const view = buildWindowView({
    seed,
    team,
    beat,
    beatProgress: 0.3,
    windowKind,
    isDefector: kind === 'defector',
    isGlitched,
    playerSeedOffset: seedOffset,
  });

  let safeAction: ActionType = 'hold';
  if (view.kind === 'eyes') {
    const first = view.upcoming.find((u) => u.beatOffset === 0);
    safeAction = getSafeActionForObstacle(first?.obstacle ?? null);
  } else if (view.kind === 'oracle') {
    safeAction =
      view.next && view.next.beatOffset === 0
        ? getSafeActionForObstacle(view.next.obstacle)
        : 'hold';
  } else if (view.kind === 'scout') {
    const laneObs = view.lanes[team][0]?.hasObstacle ?? false;
    safeAction = laneObs ? (rng.next() < 0.5 ? 'jump' : 'slide') : 'hold';
  } else {
    safeAction = view.impactCue ? 'dash' : rng.pick(['hold', 'jump', 'slide']);
  }

  if (kind === 'defector') {
    if (rng.next() < 0.6) {
      const trueObs = getObstacleAtBeat(seed, team, beat);
      const trueSafe = getSafeActionForObstacle(trueObs);
      return trueSafe === 'jump' ? 'slide' : 'jump';
    }
    return safeAction;
  }

  if (rng.next() < 0.1) {
    return rng.pick(['jump', 'slide', 'hold', 'collect']);
  }
  return safeAction;
}

export function runHeadlessSim(playerCount = 60, seed = 42): void {
  const rng = createRng(seed);
  let room = createRoomState(seed, 'SIM1');

  for (let i = 0; i < playerCount; i += 1) {
    room = addPlayerToRoom(room, {
      id: `bot-${i}`,
      displayName: `Bot${i + 1}`,
      token: `bot-tok-${i}`,
      isBot: true,
      nowMs: 0,
    }).state;
  }

  room = startMatch(room, rng);

  let contestedBeats = 0;
  let totalBeats = 0;

  while (room.phase === 'act1') {
    const beat = room.beat;
    for (const player of room.players.values()) {
      const kind: BotKind =
        player.role === 'defector'
          ? 'defector'
          : player.wasGlitched
            ? 'glitched'
            : player.seedOffset % 5 === 0
              ? 'lazy'
              : 'honest';

      const action = pickBotAction(
        kind,
        room.seed,
        player.team,
        beat,
        player.windowKind,
        player.wasGlitched,
        player.seedOffset,
        rng,
      );
      if (action) {
        room = recordVote(room, player.id, beat, action, player.chips > 0 && rng.next() < 0.15);
      }
    }

    // Check Act I disparity (<85% top action share) before resolving.
    for (const team of TEAM_ORDER) {
      if (!room.runners[team].alive) continue;
      const counts: Record<ActionType, number> = { jump: 0, slide: 0, hold: 0, dash: 0, collect: 0 };
      let total = 0;
      for (const p of room.players.values()) {
        if (p.team === team && p.currentVoteBeat === beat && p.currentVote) {
          counts[p.currentVote] += 1;
          total += 1;
        }
      }
      if (total > 0) {
        const topShare = Math.max(...Object.values(counts)) / total;
        if (topShare < 0.85) contestedBeats += 1;
        totalBeats += 1;
      }
    }

    room = stepSimulation(room, BEAT_MS, rng).state;
  }

  const scores = Array.from(room.players.values(), (p) => p.score).sort((a, b) => a - b);
  const totalScore = scores.reduce((acc, n) => acc + n, 0);
  const topScore = scores[scores.length - 1] ?? 0;
  const medianScore = scores[Math.floor(scores.length / 2)] ?? 0;
  const zeroCount = scores.filter((s) => s === 0).length;
  const contestedPct = totalBeats > 0 ? ((contestedBeats / totalBeats) * 100).toFixed(1) : '0.0';

  console.log('=== Lane Wars Headless Sim Report ===');
  console.log(`Seed: ${seed} | Players: ${playerCount} | Beats: ${room.beat}`);
  console.log(
    `Runners: ${TEAM_ORDER.map((t) => `${t}=${room.runners[t].hearts}h`).join(', ')}`,
  );
  console.log(`Disparity (<85% top vote): ${contestedPct}% (target >= 40%)`);
  console.log(
    `Scores: median=${medianScore}, top=${topScore}, topShare=${totalScore > 0 ? ((topScore / totalScore) * 100).toFixed(2) : '0'}% (target < 4%), zero=${zeroCount}`,
  );
}

const args = process.argv.slice(2);
const playersArgIdx = args.indexOf('--players');
const seedArgIdx = args.indexOf('--seed');
const players = playersArgIdx >= 0 ? Number(args[playersArgIdx + 1]) || 60 : 60;
const seed = seedArgIdx >= 0 ? Number(args[seedArgIdx + 1]) || 42 : 42;
runHeadlessSim(players, seed);
