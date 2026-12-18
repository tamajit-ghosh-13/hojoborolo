import {
  TEAM_META,
  TEAM_ORDER,
  type ActionType,
  type ServerProjectorMessage,
  type TeamId,
} from '@lane-wars/shared';
import { SoundEffects } from './audio.js';
import {
  STAGE_H,
  STAGE_W,
  buildDioramaCache,
  drawBoardwalk,
  drawPlumGoldCard,
  projectLanePosition,
} from './diorama.js';
import { buildSpriteCache } from './sprites.js';

type FrameMsg = Extract<ServerProjectorMessage, { t: 'frame' }>;
type RevealMsg = Extract<ServerProjectorMessage, { t: 'reveal' }>;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const canvas = document.getElementById('road-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const qrBox = document.getElementById('qr-box') as HTMLElement;
const roomCodeEl = document.getElementById('room-code') as HTMLElement;
const playerCountEl = document.getElementById('player-count') as HTMLElement;
const tickerEl = document.getElementById('ticker') as HTMLElement;
const revealModal = document.getElementById('reveal-modal') as HTMLElement;
const revealWinner = document.getElementById('reveal-winner') as HTMLElement;
const revealGrid = document.getElementById('reveal-grid') as HTMLElement;

const sprites = buildSpriteCache();
const diorama = buildDioramaCache();
const sfx = new SoundEffects();
const particles: Particle[] = [];

const smoothVotePct: Record<TeamId, number> = { red: 0, blue: 0, green: 0 };

let prevFrame: FrameMsg | null = null;
let currFrame: FrameMsg | null = null;
let clockOffsetMs = 0;
let lastBeatSeen = -1;
let lastAuditIdSeen = -1;
let lastHearts: Record<TeamId, number> = { red: 4, blue: 4, green: 4 };
let shakeUntilPerf = 0;
let lastTickerUpdatePerf = 0;
let revealData: RevealMsg | null = null;

function spawnParticles(x: number, y: number, color: string, count: number): void {
  for (let i = 0; i < count && particles.length < 300; i += 1) {
    const angle = (Math.PI * 2 * i) / count;
    const speed = 2.5 + Math.random() * 6.5;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.2,
      life: 1,
      color,
    });
  }
}

function connectProjector(): void {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/projector`);

  ws.addEventListener('message', (ev) => {
    let msg: ServerProjectorMessage;
    try {
      msg = JSON.parse(String(ev.data)) as ServerProjectorMessage;
    } catch {
      return;
    }

    if (msg.t === 'frame') {
      prevFrame = currFrame;
      currFrame = msg;
      clockOffsetMs = msg.serverTime - Date.now();
      sfx.muted = msg.mute;
      roomCodeEl.textContent = msg.roomCode;
      playerCountEl.textContent = `${msg.playerCount} players`;
      qrBox.classList.toggle('compact', msg.phase !== 'lobby');

      if (
        (msg.phase === 'act1' || msg.phase === 'act2' || msg.phase === 'act3') &&
        msg.beat !== lastBeatSeen
      ) {
        lastBeatSeen = msg.beat;
        sfx.playBeat();
      }
      if (msg.auditPanel && msg.auditPanel.auditId !== lastAuditIdSeen) {
        lastAuditIdSeen = msg.auditPanel.auditId;
        sfx.playAuditOpen();
      }
      if (msg.overlay?.kind === 'chaos') {
        sfx.playChaos();
      }

      for (const runner of msg.runners) {
        if (runner.hearts < lastHearts[runner.team]) {
          sfx.playHit();
          if (!msg.reduceMotion) {
            shakeUntilPerf = performance.now() + 300;
          }
          const pos = projectLanePosition(runner.laneIndex, 0);
          spawnParticles(pos.x, pos.y - 30, TEAM_META[runner.team].color, 28);
        }
        lastHearts[runner.team] = runner.hearts;
      }

      if (msg.phase !== 'epilogue') {
        revealModal.classList.add('hidden');
      }
    } else if (msg.t === 'combo') {
      sfx.playCombo();
      const laneIdx = TEAM_ORDER.indexOf(msg.lane);
      const pos = projectLanePosition(laneIdx >= 0 ? laneIdx : 1, 0.7);
      spawnParticles(pos.x, pos.y, '#ffd166', 36);
    } else if (msg.t === 'revival') {
      sfx.playRevival();
      const laneIdx = TEAM_ORDER.indexOf(msg.team);
      const pos = projectLanePosition(laneIdx >= 0 ? laneIdx : 1, 0);
      spawnParticles(pos.x, pos.y - 40, TEAM_META[msg.team].color, 32);
    } else if (msg.t === 'reveal') {
      revealData = msg;
      renderReveal(msg);
      sfx.playReveal();
    }
  });

  ws.addEventListener('close', () => {
    setTimeout(connectProjector, 1200);
  });
}

function renderReveal(reveal: RevealMsg): void {
  revealModal.classList.remove('hidden');
  revealWinner.textContent = reveal.winningTeam
    ? `BEST LANE: ${TEAM_META[reveal.winningTeam].label.toUpperCase()}`
    : 'EVERYONE CRASHED!';

  revealGrid.replaceChildren();

  const colDef = document.createElement('div');
  colDef.className = 'reveal-col';
  const hDef = document.createElement('h2');
  hDef.textContent = 'THE DEFECTORS';
  colDef.appendChild(hDef);
  if (reveal.defectors.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'reveal-card';
    empty.textContent = 'No Defectors assigned in this small lobby.';
    colDef.appendChild(empty);
  } else {
    const defList = document.createElement('div');
    defList.className = 'reveal-defectors-grid';
    for (const def of reveal.defectors) {
      const card = document.createElement('div');
      card.className = 'reveal-card';
      const title = document.createElement('div');
      title.textContent = `${def.displayName} (${TEAM_META[def.team].label}) • ${def.heartsCaused} ♥ drained`;
      const roast = document.createElement('div');
      roast.className = 'reveal-roast';
      roast.textContent = def.roast;
      card.append(title, roast);
      defList.appendChild(card);
    }
    colDef.appendChild(defList);
  }

  const colAwards = document.createElement('div');
  colAwards.className = 'reveal-col';
  const hAw = document.createElement('h2');
  hAw.textContent = 'AWARDS';
  colAwards.appendChild(hAw);
  for (const aw of reveal.awards) {
    const card = document.createElement('div');
    card.className = 'reveal-card';
    card.textContent = `${aw.title}: ${aw.winnerName} (${aw.detail})`;
    colAwards.appendChild(card);
  }

  const colBoard = document.createElement('div');
  colBoard.className = 'reveal-col';
  const hBd = document.createElement('h2');
  hBd.textContent = 'TOP SCORE';
  colBoard.appendChild(hBd);
  for (const [idx, entry] of reveal.leaderboard.slice(0, 6).entries()) {
    const card = document.createElement('div');
    card.className = 'reveal-card';
    card.textContent = `#${idx + 1} ${entry.displayName} — ${entry.score} pts`;
    colBoard.appendChild(card);
  }

  revealGrid.append(colDef, colAwards, colBoard);
}

function updateTickerDom(frame: FrameMsg): void {
  tickerEl.replaceChildren();
  if (frame.ticker.length === 0) {
    const span = document.createElement('span');
    span.textContent = 'Scan QR or enter room code on your phone to join the Haunted Carnival!';
    tickerEl.appendChild(span);
    return;
  }
  frame.ticker.forEach((entry, idx) => {
    const item = document.createElement('div');
    item.className = 'ticker-item';
    item.style.color = TEAM_META[entry.team].color;
    const glyph =
      TEAM_META[entry.team].shape === 'circle' ? '●' : TEAM_META[entry.team].shape === 'square' ? '■' : '▲';
    item.textContent = `${glyph} #${idx + 1} ${entry.displayName}: ${entry.score}`;
    tickerEl.appendChild(item);
  });
}

function getTopVote(votes: Record<ActionType, number>): { action: string; pct: number } {
  let bestAct: ActionType = 'hold';
  let bestPct = 0;
  for (const act of ['jump', 'slide', 'hold', 'dash', 'collect'] as const) {
    if (votes[act] > bestPct) {
      bestPct = votes[act];
      bestAct = act;
    }
  }
  if (bestPct <= 0) return { action: 'NO VOTES', pct: 0 };
  return { action: bestAct === 'collect' ? 'COINS' : bestAct.toUpperCase(), pct: bestPct };
}

function drawGhostHazardVisual(
  hazard: FrameMsg['hauntHazards'][number],
  nowPerf: number,
  reduceMotion: boolean,
): void {
  const laneIdx = TEAM_ORDER.indexOf(hazard.lane);
  if (laneIdx < 0) return;

  const progress = hazard.telegraphRemainingMs > 0 ? 0.58 : 0.16;
  const pos = projectLanePosition(laneIdx, progress);
  const pulse = reduceMotion ? 1 : 0.9 + Math.sin(nowPerf * 0.015) * 0.14;
  const r = Math.max(22, 48 * pos.scale * pulse);

  ctx.save();
  // Spectral crater / warning ring on boardwalk
  ctx.fillStyle = hazard.isCombo ? 'rgba(239, 68, 68, 0.32)' : 'rgba(168, 85, 247, 0.28)';
  ctx.strokeStyle = hazard.isCombo ? '#ffd166' : '#67e8f9';
  ctx.lineWidth = Math.max(2, 4 * pos.scale);
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y, r * 1.15, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (hazard.hazard === 'tram' || hazard.hazard === 'tram_rush') {
    // Draw glowing yellow carnival tram box approaching along the rails
    const w = 135 * pos.scale;
    const h = 92 * pos.scale;
    ctx.fillStyle = hazard.isCombo ? '#f59e0b' : '#eab308';
    ctx.strokeStyle = '#fff8e7';
    ctx.lineWidth = Math.max(2, 3 * pos.scale);
    ctx.beginPath();
    ctx.roundRect(pos.x - w / 2, pos.y - h, w, h * 0.9, 10 * pos.scale);
    ctx.fill();
    ctx.stroke();

    // Glowing tram headlights
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(pos.x - w * 0.25, pos.y - h * 0.35, 8 * pos.scale, 0, Math.PI * 2);
    ctx.arc(pos.x + w * 0.25, pos.y - h * 0.35, 8 * pos.scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hazard icon & bold 28px callout tag
  const icon = sprites.hazardIcons[hazard.hazard];
  const iconSize = Math.max(36, 56 * pos.scale);
  ctx.drawImage(icon, pos.x - iconSize / 2, pos.y - iconSize - 26 * pos.scale, iconSize, iconSize);

  const label = hazard.isCombo ? 'TRAM RUSH!' : hazard.hazard.replace('_', ' ').toUpperCase();
  ctx.font = '900 28px system-ui';
  ctx.textAlign = 'center';
  const tw = Math.max(170, ctx.measureText(label).width + 28);
  drawPlumGoldCard(ctx, pos.x - tw / 2, pos.y + 12, tw, 42, hazard.isCombo ? '#ff4d5a' : '#ffd166', 10);
  ctx.fillStyle = '#fff8e7';
  ctx.fillText(label, pos.x, pos.y + 42);
  ctx.restore();
}

function drawSidelineGhosts(frame: FrameMsg, nowPerf: number): void {
  const totalGhosts = frame.ghostCounts.red + frame.ghostCounts.blue + frame.ghostCounts.green;
  const slots = [
    { x: 560, y: 545, side: -1 },
    { x: 645, y: 405, side: -1 },
    { x: 1755, y: 515, side: 1 },
    { x: 1685, y: 390, side: 1 },
  ];

  const activeCount = Math.min(slots.length, Math.max(totalGhosts > 0 ? 2 : 0, Math.ceil(totalGhosts / 3)));
  for (let i = 0; i < activeCount; i += 1) {
    const slot = slots[i]!;
    const bob = frame.reduceMotion ? 0 : Math.sin(nowPerf * 0.003 + i * 1.7) * 12;
    const gx = slot.x;
    const gy = slot.y + bob;
    ctx.drawImage(sprites.ghostSprite, gx - 56, gy - 60);

    const haz = frame.hauntHazards[i];
    if (haz) {
      const bx = gx + (slot.side < 0 ? 52 : -92);
      const by = gy - 58;
      ctx.drawImage(sprites.hazardIcons[haz.hazard], bx, by, 54, 54);
    }
  }
}

function drawFrame(nowPerf: number): void {
  requestAnimationFrame(drawFrame);
  ctx.clearRect(0, 0, STAGE_W, STAGE_H);
  ctx.fillStyle = '#110924';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  if (!currFrame) {
    ctx.drawImage(diorama.backdrop, 0, 0);
    ctx.fillStyle = '#fff8e7';
    ctx.font = '900 42px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('Connecting to Haunted Carnival server…', 960, 540);
    return;
  }

  const frame = currFrame;

  if (nowPerf - lastTickerUpdatePerf >= 500) {
    lastTickerUpdatePerf = nowPerf;
    updateTickerDom(frame);
  }

  let alpha = 1;
  if (prevFrame && currFrame.serverTime > prevFrame.serverTime) {
    const renderServerTime = Date.now() + clockOffsetMs - 100;
    alpha = Math.min(
      1,
      Math.max(0, (renderServerTime - prevFrame.serverTime) / (currFrame.serverTime - prevFrame.serverTime)),
    );
  }

  ctx.save();
  if (nowPerf < shakeUntilPerf && !frame.reduceMotion) {
    const mag = 12 * ((shakeUntilPerf - nowPerf) / 300);
    ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
  }

  // 1. Pre-rendered twilight Haunted Carnival backdrop
  ctx.drawImage(diorama.backdrop, 0, 0);

  // 2. Rotating Ferris wheel on the right ridge
  ctx.save();
  ctx.translate(1645, 248);
  const wheelAngle = frame.reduceMotion ? 0.2 : (nowPerf * 0.00018) % (Math.PI * 2);
  ctx.rotate(wheelAngle);
  ctx.drawImage(diorama.ferrisWheel, -170, -170);
  ctx.restore();

  // 3. Drifting ambient embers over the mist
  if (!frame.reduceMotion) {
    ctx.fillStyle = 'rgba(255, 209, 102, 0.48)';
    for (let i = 0; i < 14; i += 1) {
      const ex = 490 + ((i * 197 + Math.sin(nowPerf * 0.0008 + i) * 35) % 1360);
      const ey = 740 - ((nowPerf * 0.025 + i * 79) % 420);
      ctx.beginPath();
      ctx.arc(ex, ey, i % 3 === 0 ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Curved 2.5D wooden boardwalk, tram rails, and glowing amber lanterns
  const scrollCycles = (frame.beat + frame.beatProgress) * 1.4;
  drawBoardwalk(ctx, scrollCycles, nowPerf, frame.reduceMotion);

  // 5. Upcoming road obstacles (far -> near painter's sort)
  const visibleObstacles = frame.obstacles
    .map((obs) => {
      const prevObs = prevFrame?.obstacles.find((o) => o.id === obs.id);
      const interpProg = prevObs ? prevObs.progress + (obs.progress - prevObs.progress) * alpha : obs.progress;
      return { obs, interpProg };
    })
    .filter(({ interpProg }) => interpProg >= -0.15 && interpProg <= 3.1)
    .sort((a, b) => b.interpProg - a.interpProg);

  for (const { obs, interpProg } of visibleObstacles) {
    const laneIdx = TEAM_ORDER.indexOf(obs.team);
    if (laneIdx < 0) continue;
    const pos = projectLanePosition(laneIdx, interpProg);
    const sprite = sprites.obstacles[obs.kind];
    const scale = Math.max(0.28, pos.scale * 1.08);
    const w = sprite.width * scale;
    const h = sprite.height * scale;

    ctx.save();
    ctx.fillStyle = 'rgba(11, 6, 24, 0.45)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 4, w * 0.42, Math.max(4, 12 * scale), 0, 0, Math.PI * 2);
    ctx.fill();

    const liftY = obs.kind === 'overhead_slide' ? 24 * scale : 0;
    ctx.drawImage(sprite, pos.x - w / 2, pos.y - h - liftY, w, h);
    ctx.restore();
  }

  // 6. Active Ghost Legion hazard telegraphs + sideline lantern ghosts
  for (const gh of frame.hauntHazards) {
    drawGhostHazardVisual(gh, nowPerf, frame.reduceMotion);
  }
  drawSidelineGhosts(frame, nowPerf);

  // 7. Three stylized Carnival team runners
  for (const runner of frame.runners) {
    const pos = projectLanePosition(runner.laneIndex, 0);
    let jumpOffset = 0;
    let shadowScale = 1;
    let scaleX = 1;
    let scaleY = 1;

    if (runner.state === 'jump') {
      jumpOffset = -56;
      shadowScale = 0.64;
    } else if (runner.state === 'slide') {
      jumpOffset = 18;
      scaleX = 1.18;
      scaleY = 0.72;
    } else if (runner.state === 'dash') {
      jumpOffset = -20;
    } else if (runner.alive && !frame.reduceMotion && (frame.phase === 'act1' || frame.phase === 'act2' || frame.phase === 'act3')) {
      jumpOffset = Math.abs(Math.sin(nowPerf * 0.011 + runner.laneIndex)) * -8;
    }

    ctx.save();
    // Runner shadow on boardwalk
    ctx.fillStyle = 'rgba(11, 6, 24, 0.55)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 12, 46 * shadowScale, 15 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    if (runner.state === 'dash' && runner.alive) {
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(pos.x - 16, pos.y - 45);
      ctx.lineTo(pos.x - 16, pos.y + 40);
      ctx.moveTo(pos.x + 16, pos.y - 45);
      ctx.lineTo(pos.x + 16, pos.y + 40);
      ctx.stroke();
    }

    if (!runner.alive) {
      ctx.globalAlpha = 0.42;
      const ghostBob = frame.reduceMotion ? 0 : Math.sin(nowPerf * 0.004 + runner.laneIndex) * 10;
      ctx.drawImage(sprites.ghostSprite, pos.x - 56, pos.y - 120 + ghostBob);
    } else {
      if (runner.state === 'stagger') ctx.globalAlpha = 0.75;
      const sprite = sprites.runners[runner.team];
      const drawW = sprite.width * scaleX;
      const drawH = sprite.height * scaleY;
      ctx.drawImage(sprite, pos.x - drawW / 2, pos.y - drawH + 14 + jumpOffset, drawW, drawH);
    }
    ctx.restore();

    const actionText = runner.alive
      ? runner.lastAction === 'collect'
        ? 'COINS'
        : runner.lastAction.toUpperCase()
      : 'GHOST';
    ctx.font = '900 28px system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#110924';
    ctx.fillText(actionText, pos.x + 2, pos.y + 58);
    ctx.fillStyle = runner.alive ? '#fff8e7' : '#93e8ff';
    ctx.fillText(actionText, pos.x, pos.y + 56);
  }

  // 8. Left rail: 3 ornate Plum-and-Gold team cards (positioned cleanly below QR & above ticker)
  TEAM_ORDER.forEach((team, idx) => {
    const runner = frame.runners.find((r) => r.team === team);
    const y = 215 + idx * 253;
    const meta = TEAM_META[team];
    drawPlumGoldCard(ctx, 24, y, 408, 236, meta.color, 18);

    const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';
    ctx.fillStyle = meta.color;
    ctx.font = '900 32px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(`${glyph} ${meta.label.toUpperCase()}`, 46, y + 48);

    const ghosts = frame.ghostCounts[team];
    ctx.fillStyle = '#cbbbe8';
    ctx.font = 'bold 28px system-ui';
    ctx.textAlign = 'right';
    ctx.fillText(ghosts > 0 ? `${frame.teamCounts[team]} • 👻${ghosts}` : `${frame.teamCounts[team]}`, 410, y + 48);

    // Hearts, shields, and dash charges
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff8e7';
    ctx.font = 'bold 34px system-ui';
    const heartsStr = runner
      ? '♥'.repeat(runner.hearts) + '♡'.repeat(Math.max(0, runner.maxHearts - runner.hearts))
      : '♥♥♥♥';
    const shieldStr = runner && runner.shield > 0 ? ` 🛡${runner.shield}` : '';
    const dashStr = runner && runner.alive && runner.dashCharges > 0 ? ` ⚡${runner.dashCharges}` : '';
    ctx.fillText(`${heartsStr}${shieldStr}${dashStr}`, 46, y + 98);

    // Animated vote meter bar
    const topVote = getTopVote(frame.votes[team]);
    smoothVotePct[team] += (topVote.pct - smoothVotePct[team]) * 0.25;
    const barW = 360;
    const fillW = Math.round((barW * Math.min(100, Math.max(0, smoothVotePct[team]))) / 100);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.roundRect(46, y + 124, barW, 44, 10);
    ctx.fill();

    if (fillW > 0) {
      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.roundRect(46, y + 124, Math.max(16, fillW), 44, 10);
      ctx.fill();
    }

    ctx.fillStyle = '#fff8e7';
    ctx.font = '900 28px system-ui';
    ctx.fillText(topVote.pct > 0 ? `${topVote.action} ${topVote.pct}%` : 'NO VOTES', 60, y + 156);

    // Status footer line
    ctx.font = 'bold 28px system-ui';
    if (runner?.distrusted) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillText('DISTRUST (SLOWED)', 46, y + 208);
    } else if (runner && !runner.alive) {
      ctx.fillStyle = '#93e8ff';
      ctx.fillText('GHOST LEGION (×1.5)', 46, y + 208);
    } else {
      ctx.fillStyle = '#ffd166';
      ctx.fillText('ACTIVE RUNNER', 46, y + 208);
    }
  });

  // 9. Top-center ornate Phase & Beat banner
  drawPlumGoldCard(ctx, 475, 20, 970, 98, '#e8b84b', 18);
  ctx.fillStyle = '#fff8e7';
  ctx.font = '900 34px system-ui';
  ctx.textAlign = 'center';
  const phaseLabel =
    frame.phase === 'lobby'
      ? 'LOBBY — SCAN QR TO JOIN'
      : frame.phase === 'act1'
        ? `ACT I • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
        : frame.phase === 'the_drop'
          ? 'THE DROP — SABOTAGE DETECTED'
          : frame.phase === 'act2'
            ? `ACT II: THE HUNT • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
            : frame.phase === 'act3'
              ? `ACT III: SUDDEN DEATH • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
              : 'THE REVEAL';
  ctx.fillText(phaseLabel, 960, 68);

  // Beat progress meter bar inside header
  const beatTrackW = 760;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.roundRect(960 - beatTrackW / 2, 86, beatTrackW, 12, 6);
  ctx.fill();
  ctx.fillStyle = frame.paused ? '#f59e0b' : '#ffd166';
  ctx.beginPath();
  ctx.roundRect(960 - beatTrackW / 2, 86, Math.max(12, beatTrackW * frame.beatProgress), 12, 6);
  ctx.fill();

  // 10. Top-right Ghost Swarm counter badge
  const activeGhosts = frame.ghostCounts.red + frame.ghostCounts.blue + frame.ghostCounts.green;
  drawPlumGoldCard(ctx, 1480, 20, 412, 98, activeGhosts > 0 ? '#67e8f9' : '#e8b84b', 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = activeGhosts > 0 ? '#93e8ff' : '#cbbbe8';
  ctx.font = '900 32px system-ui';
  ctx.fillText(`👻 GHOSTS: ${activeGhosts}`, 1686, 65);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 28px system-ui';
  ctx.fillText(frame.hauntHazards.length > 0 ? `${frame.hauntHazards.length} HAUNTS LIVE` : 'HAUNT READY', 1686, 102);

  // 11. Particles (capped at 300)
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i]!;
    p.x += p.vx;
    p.y += p.vy;
    p.life -= 0.04;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, 10, 10);
  }
  ctx.globalAlpha = 1;

  // 12. Emergency Audit overlay
  if (frame.auditPanel) {
    const secs = Math.ceil(frame.auditPanel.remainingMs / 1000);
    drawPlumGoldCard(ctx, 520, 155, 880, 330, '#ffd166', 22);

    ctx.fillStyle = '#ffd166';
    ctx.font = '900 40px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(`EMERGENCY AUDIT • ${secs}s`, 960, 218);

    TEAM_ORDER.forEach((team, idx) => {
      const tally = frame.auditPanel!.teamTallies[team];
      const boxX = 552 + idx * 280;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.beginPath();
      ctx.roundRect(boxX, 250, 256, 200, 14);
      ctx.fill();
      ctx.strokeStyle = TEAM_META[team].color;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = TEAM_META[team].color;
      ctx.font = '900 30px system-ui';
      ctx.fillText(TEAM_META[team].label.toUpperCase(), boxX + 128, 294);
      ctx.fillStyle = '#fff8e7';
      ctx.font = 'bold 28px system-ui';
      ctx.fillText(tally.topTargetName ?? 'No lead yet', boxX + 128, 350);
      ctx.fillStyle = '#cbbbe8';
      ctx.font = 'bold 28px system-ui';
      ctx.fillText(`${tally.votesCast} votes`, boxX + 128, 408);
    });
  }

  // 13. Big legible center banner (<= 6 words, >= 28px); suppress redundant audit-open banner over audit modal
  if (frame.overlay && !(frame.auditPanel && frame.overlay.kind === 'audit')) {
    const overlayY = frame.auditPanel ? 512 : 350;
    drawPlumGoldCard(ctx, 580, overlayY, 760, 136, '#ffd166', 20);
    ctx.fillStyle = '#ffd166';
    ctx.font = '900 46px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(frame.overlay.text, 960, overlayY + 84);
  }

  ctx.restore();
}

window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
window.addEventListener('keydown', () => sfx.unlock(), { once: true });

if (revealData) renderReveal(revealData);
connectProjector();
requestAnimationFrame(drawFrame);
