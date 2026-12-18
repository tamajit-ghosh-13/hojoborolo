import { BEAT_MS, TEAM_ORDER, type ActionType, type PhaseKind, type TeamId } from '@lane-wars/shared';
import { getAuditCandidatesForTeam, recordAuditVote } from '../engine/audit.js';
import { getSafeActionForObstacle, recordVote } from '../engine/beat.js';
import { addPlayerToRoom, createRoomState, startMatch, stepSimulation } from '../engine/phases.js';
import { getObstacleAtBeat } from '../engine/road.js';
import { createRng, type SeededRng } from '../engine/rng.js';
import { buildWindowView } from '../engine/windows.js';

type BotKind = 'honest' | 'glitched' | 'defector' | 'lazy';

export interface SimSummary {
  seed: number;
  beats: number;
  act1DisparityPct: number;
  defectorTotal: number;
  defectorSurvived: number;
  auditsResolved: number;
  auditsCorrect: number;
  topSharePct: number;
  zeroScoreCount: number;
  medianScore: number;
  topScore: number;
  runnerHearts: Record<TeamId, number>;
}

function pickBotAction(
  kind: BotKind,
  seed: number,
  team: TeamId,
  beat: number,
  phase: PhaseKind,
  windowKind: 'eyes' | 'scout' | 'oracle' | 'blind',
  isGlitched: boolean,
  seedOffset: number,
  rng: SeededRng,
): ActionType | null {
  if (kind === 'lazy' && rng.next() < 0.5) return null;

  const view = buildWindowView({
    seed,
    team,
    beat,
    beatProgress: 0.3,
    phase,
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

  if (rng.next() < 0.1) return rng.pick(['jump', 'slide', 'hold', 'collect']);
  return safeAction;
}

export function simulateMatch(playerCount = 60, seed = 42): SimSummary {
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

  let contestedAct1 = 0;
  let totalAct1 = 0;
  let auditsResolved = 0;
  let auditsCorrect = 0;
  let votedAuditId = -1;
  const suspicion = new Map<string, number>();

  while (room.phase !== 'epilogue') {
    if (room.phase === 'the_drop') {
      room = stepSimulation(room, BEAT_MS, rng).state;
      continue;
    }

    const beat = room.beat;
    for (const player of room.players.values()) {
      if (player.isFreeGhost || !room.runners[player.team].alive) continue;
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
        room.phase,
        player.windowKind,
        player.wasGlitched,
        player.seedOffset,
        rng,
      );
      if (action) {
        room = recordVote(room, player.id, beat, action, player.chips > 0 && rng.next() < 0.15);
      }
    }

    // Track Act I disparity before resolving beat.
    if (room.phase === 'act1') {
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
          if (topShare < 0.85) contestedAct1 += 1;
          totalAct1 += 1;
        }
      }
    }

    // Auditor & Defector bots vote whenever an Audit opens.
    if (room.activeAudit && room.activeAudit.auditId !== votedAuditId) {
      votedAuditId = room.activeAudit.auditId;
      for (const player of room.players.values()) {
        if (player.isFreeGhost || !room.runners[player.team].alive) continue;
        const candidates = getAuditCandidatesForTeam(room.players, player.team, player.id);
        if (candidates.length === 0) continue;

        if (player.role === 'defector') {
          const crewCand = candidates.filter((c) => room.players.get(c.playerId)?.role === 'crew');
          const target = crewCand.length > 0 ? rng.pick(crewCand).playerId : null;
          room = recordAuditVote(room, player.id, votedAuditId, target);
        } else {
          // Honest Auditor: skips ~20%, otherwise accuses highest-suspicion suspect.
          if (rng.next() < 0.2) {
            room = recordAuditVote(room, player.id, votedAuditId, null);
          } else {
            const ranked = [...candidates].sort(
              (a, b) => (suspicion.get(b.playerId) ?? 0) - (suspicion.get(a.playerId) ?? 0),
            );
            const pick = rng.next() < 0.75 ? ranked[0]!.playerId : rng.pick(candidates).playerId;
            room = recordAuditVote(room, player.id, votedAuditId, pick);
          }
        }
      }
    }

    const tick = stepSimulation(room, BEAT_MS, rng);
    room = tick.state;

    // Track team heart loss for Auditor suspicion heuristic.
    for (const outcome of tick.playerOutcomes) {
      if (outcome.damage > 0) {
        const p = room.players.get(outcome.playerId);
        if (p && p.role === 'defector') {
          suspicion.set(p.id, (suspicion.get(p.id) ?? 0) + 2);
        } else if (p && p.wasGlitched) {
          suspicion.set(p.id, (suspicion.get(p.id) ?? 0) + 1);
        }
      }
    }

    for (const audOut of tick.auditOutcomes) {
      if (audOut.ejectedId !== null) {
        auditsResolved += 1;
        if (audOut.wasDefector) auditsCorrect += 1;
      }
    }
  }

  const players = Array.from(room.players.values());
  const defectors = players.filter((p) => p.role === 'defector');
  const defectorSurvived = defectors.filter((p) => !p.isFreeGhost).length;
  const scores = players.map((p) => p.score).sort((a, b) => a - b);
  const totalScore = scores.reduce((acc, n) => acc + n, 0);
  const topScore = scores[scores.length - 1] ?? 0;
  const medianScore = scores[Math.floor(scores.length / 2)] ?? 0;

  return {
    seed,
    beats: room.beat,
    act1DisparityPct: totalAct1 > 0 ? (contestedAct1 / totalAct1) * 100 : 0,
    defectorTotal: defectors.length,
    defectorSurvived,
    auditsResolved,
    auditsCorrect,
    topSharePct: totalScore > 0 ? (topScore / totalScore) * 100 : 0,
    zeroScoreCount: scores.filter((s) => s === 0).length,
    medianScore,
    topScore,
    runnerHearts: {
      red: room.runners.red.hearts,
      blue: room.runners.blue.hearts,
      green: room.runners.green.hearts,
    },
  };
}

const args = process.argv.slice(2);
const playersIdx = args.indexOf('--players');
const seedIdx = args.indexOf('--seed');
const seedsIdx = args.indexOf('--seeds');
const players = playersIdx >= 0 ? Number(args[playersIdx + 1]) || 60 : 60;
const startSeed = seedIdx >= 0 ? Number(args[seedIdx + 1]) || 42 : 42;
const numSeeds = seedsIdx >= 0 ? Number(args[seedsIdx + 1]) || 20 : 1;

const results: SimSummary[] = [];
for (let i = 0; i < numSeeds; i += 1) {
  results.push(simulateMatch(players, startSeed + i));
}

if (results.length === 1) {
  const r = results[0]!;
  console.log('=== Lane Wars Headless Sim Report ===');
  console.log(`Seed: ${r.seed} | Players: ${players} | Beats: ${r.beats}`);
  console.log(
    `Runners: red=${r.runnerHearts.red}h, blue=${r.runnerHearts.blue}h, green=${r.runnerHearts.green}h`,
  );
  console.log(`Act I Disparity (<85% top vote): ${r.act1DisparityPct.toFixed(1)}% (target >= 40%)`);
  console.log(
    `Defectors survived: ${r.defectorSurvived}/${r.defectorTotal} (${r.defectorTotal > 0 ? ((r.defectorSurvived / r.defectorTotal) * 100).toFixed(1) : '0'}%) | Audits: ${r.auditsCorrect}/${r.auditsResolved} caught`,
  );
  console.log(
    `Scores: median=${r.medianScore}, top=${r.topScore}, topShare=${r.topSharePct.toFixed(2)}% (target < 4%), zero=${r.zeroScoreCount}`,
  );
} else {
  const avg = (fn: (s: SimSummary) => number) =>
    results.reduce((acc, s) => acc + fn(s), 0) / results.length;
  const totalDef = results.reduce((acc, s) => acc + s.defectorTotal, 0);
  const totalSurv = results.reduce((acc, s) => acc + s.defectorSurvived, 0);
  const totalAud = results.reduce((acc, s) => acc + s.auditsResolved, 0);
  const totalCaught = results.reduce((acc, s) => acc + s.auditsCorrect, 0);
  console.log(`=== Lane Wars ${results.length}-Seed Balance Report (${players} players) ===`);
  console.log(`Avg beats: ${avg((s) => s.beats).toFixed(1)}`);
  console.log(`Avg Act I Disparity: ${avg((s) => s.act1DisparityPct).toFixed(1)}% (target >= 40%)`);
  console.log(
    `Defector survival: ${totalSurv}/${totalDef} (${((totalSurv / totalDef) * 100).toFixed(1)}%, target 50-80%)`,
  );
  console.log(
    `Audit accuracy: ${totalCaught}/${totalAud} (${totalAud > 0 ? ((totalCaught / totalAud) * 100).toFixed(1) : '0.0'}%)`,
  );
  console.log(
    `Avg topShare: ${avg((s) => s.topSharePct).toFixed(2)}% (target < 4%) | Max zeros: ${Math.max(...results.map((s) => s.zeroScoreCount))}`,
  );
}
