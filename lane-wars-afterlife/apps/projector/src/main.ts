import {
  TEAM_META,
  TEAM_ORDER,
  type ActionType,
  type ServerProjectorMessage,
  type TeamId,
} from '@lane-wars/shared';
import { SoundEffects } from './audio.js';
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
const sfx = new SoundEffects();
const particles: Particle[] = [];

let prevFrame: FrameMsg | null = null;
let currFrame: FrameMsg | null = null;
let clockOffsetMs = 0;
let lastBeatSeen = -1;
let lastAuditIdSeen = -1;
let lastHearts: Record<TeamId, number> = { red: 3, blue: 3, green: 3 };
let shakeUntilPerf = 0;
let lastTickerUpdatePerf = 0;
let revealData: RevealMsg | null = null;

function spawnParticles(x: number, y: number, color: string, count: number): void {
  for (let i = 0; i < count && particles.length < 300; i += 1) {
    const angle = (Math.PI * 2 * i) / count;
    const speed = 2 + Math.random() * 6;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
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
          const laneX = 690 + runner.laneIndex * 270;
          spawnParticles(laneX, 820, TEAM_META[runner.team].color, 28);
        }
        lastHearts[runner.team] = runner.hearts;
      }

      if (msg.phase !== 'epilogue') {
        revealModal.classList.add('hidden');
      }
    } else if (msg.t === 'combo') {
      sfx.playCombo();
    } else if (msg.t === 'revival') {
      sfx.playRevival();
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
    for (const def of reveal.defectors) {
      const card = document.createElement('div');
      card.className = 'reveal-card';
      const title = document.createElement('div');
      title.textContent = `${def.displayName} (${TEAM_META[def.team].label}) • ${def.heartsCaused} ♥ drained`;
      const roast = document.createElement('div');
      roast.className = 'reveal-roast';
      roast.textContent = def.roast;
      card.append(title, roast);
      colDef.appendChild(card);
    }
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
    span.textContent = 'Scan QR or enter room code on your phone to join!';
    tickerEl.appendChild(span);
    return;
  }
  frame.ticker.forEach((entry, idx) => {
    const item = document.createElement('div');
    item.className = 'ticker-item';
    item.style.color = TEAM_META[entry.team].color;
    item.textContent = `#${idx + 1} ${entry.displayName}: ${entry.score}`;
    tickerEl.appendChild(item);
  });
}

function getTopVoteSummary(votes: Record<ActionType, number>): string {
  let bestAct: ActionType = 'hold';
  let bestPct = 0;
  for (const act of ['jump', 'slide', 'hold', 'dash', 'collect'] as const) {
    if (votes[act] > bestPct) {
      bestPct = votes[act];
      bestAct = act;
    }
  }
  return bestPct > 0 ? `${bestAct.toUpperCase()} ${bestPct}%` : 'NO VOTES';
}

function drawFrame(nowPerf: number): void {
  requestAnimationFrame(drawFrame);
  ctx.clearRect(0, 0, 1920, 1080);
  ctx.fillStyle = '#080a10';
  ctx.fillRect(0, 0, 1920, 1080);

  if (!currFrame) {
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 42px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('Connecting to Lane Wars server…', 960, 540);
    return;
  }

  const frame = currFrame;

  if (nowPerf - lastTickerUpdatePerf >= 500) {
    lastTickerUpdatePerf = nowPerf;
    updateTickerDom(frame);
  }

  // Interpolation factor between prevFrame and currFrame at renderTime = serverTime - 100 ms.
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

  // Center 60% road area (x: 490..1430)
  const roadX = 500;
  const roadW = 920;
  ctx.fillStyle = '#141926';
  ctx.fillRect(roadX, 40, roadW, 930);

  const laneW = roadW / 3;
  const scrollOffset = ((frame.beat + frame.beatProgress) * 140) % 120;

  // Lane dividers & scrolling road stripes
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 4;
  for (let i = 1; i < 3; i += 1) {
    const x = roadX + i * laneW;
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x, 970);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let lane = 0; lane < 3; lane += 1) {
    const cx = roadX + lane * laneW + laneW / 2;
    for (let y = -120 + scrollOffset; y < 960; y += 120) {
      ctx.fillRect(cx - 6, Math.max(40, y), 12, 46);
    }
  }

  // Obstacles approaching down the 3 lanes
  for (const obs of frame.obstacles) {
    const laneIdx = TEAM_ORDER.indexOf(obs.team);
    const cx = roadX + laneIdx * laneW + laneW / 2;
    const prevObs = prevFrame?.obstacles.find((o) => o.id === obs.id);
    const interpProg = prevObs ? prevObs.progress + (obs.progress - prevObs.progress) * alpha : obs.progress;
    if (interpProg < -0.15) continue;
    const y = 820 - interpProg * 210;
    if (y < 60 || y > 860) continue;
    const sprite = sprites.obstacles[obs.kind];
    ctx.drawImage(sprite, cx - sprite.width / 2, y - sprite.height / 2);
  }

  // Telegraphed Ghost hazards on living lanes
  for (const gh of frame.hauntHazards) {
    const laneIdx = TEAM_ORDER.indexOf(gh.lane);
    const cx = roadX + laneIdx * laneW + laneW / 2;
    const y = gh.telegraphRemainingMs > 0 ? 540 : 720;
    ctx.save();
    ctx.fillStyle = gh.isCombo ? '#a855f7' : 'rgba(168, 85, 247, 0.88)';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = gh.isCombo ? 5 : 3;
    ctx.fillRect(cx - 110, y - 34, 220, 68);
    ctx.strokeRect(cx - 110, y - 34, 220, 68);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui';
    ctx.textAlign = 'center';
    const label = gh.isCombo ? 'TRAM RUSH!' : gh.hazard.replace('_', ' ').toUpperCase();
    ctx.fillText(label, cx, y + 10);
    ctx.restore();
  }

  // Team runners
  for (const runner of frame.runners) {
    const cx = roadX + runner.laneIndex * laneW + laneW / 2;
    let y = 820;
    if (runner.state === 'jump') y -= 42;
    if (runner.state === 'slide') y += 22;
    if (runner.state === 'dash') y -= 24;

    ctx.save();
    if (!runner.alive) ctx.globalAlpha = 0.25;
    if (runner.state === 'slide') ctx.scale(1.15, 0.72);
    const sprite = sprites.runners[runner.team];
    const drawY = runner.state === 'slide' ? y / 0.72 : y;
    const drawX = runner.state === 'slide' ? cx / 1.15 : cx;
    ctx.drawImage(sprite, drawX - 60, drawY - 60);
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(runner.alive ? runner.lastAction.toUpperCase() : 'DOWN', cx, 925);
  }

  // Left rail: Team hearts + live beat vote bar
  TEAM_ORDER.forEach((team, idx) => {
    const runner = frame.runners.find((r) => r.team === team);
    const y = 40 + idx * 290;
    ctx.fillStyle = 'rgba(20, 24, 36, 0.92)';
    ctx.fillRect(28, y, 430, 260);
    ctx.strokeStyle = TEAM_META[team].color;
    ctx.lineWidth = 4;
    ctx.strokeRect(28, y, 430, 260);

    const glyph =
      TEAM_META[team].shape === 'circle' ? '●' : TEAM_META[team].shape === 'square' ? '■' : '▲';
    ctx.fillStyle = TEAM_META[team].color;
    ctx.font = 'bold 34px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(`${glyph} ${TEAM_META[team].label.toUpperCase()}`, 52, y + 54);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px system-ui';
    const heartsStr = runner
      ? '♥'.repeat(runner.hearts) + '♡'.repeat(Math.max(0, runner.maxHearts - runner.hearts))
      : '♥♥♥';
    const shieldStr = runner && runner.shield > 0 ? `  🛡${runner.shield}` : '';
    ctx.fillText(`${heartsStr}${shieldStr}`, 52, y + 106);

    ctx.fillStyle = runner?.distrusted ? '#f59e0b' : '#94a3b8';
    ctx.font = 'bold 28px system-ui';
    const ghosts = frame.ghostCounts[team];
    const infoLine = runner?.distrusted
      ? 'DISTRUST! (SLOW VOTES)'
      : ghosts > 0
        ? `${frame.teamCounts[team]} players • 👻 ${ghosts}`
        : `${frame.teamCounts[team]} players`;
    ctx.fillText(infoLine, 52, y + 152);

    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 30px system-ui';
    ctx.fillText(getTopVoteSummary(frame.votes[team]), 52, y + 206);
  });

  // Top-left / right status header
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px system-ui';
  ctx.textAlign = 'left';
  const phaseLabel =
    frame.phase === 'lobby'
      ? 'LOBBY — SCAN TO JOIN'
      : frame.phase === 'act1'
        ? `ACT I • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
        : frame.phase === 'the_drop'
          ? 'THE DROP — SABOTAGE DETECTED'
          : frame.phase === 'act2'
            ? `ACT II: THE HUNT • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
            : frame.phase === 'act3'
              ? `ACT III: SUDDEN DEATH • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
              : 'THE REVEAL';
  ctx.fillText(phaseLabel, 500, 96);

  // Particles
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

  // Live Audit panel overlay
  if (frame.auditPanel) {
    const secs = Math.ceil(frame.auditPanel.remainingMs / 1000);
    ctx.fillStyle = '#0a0d14';
    ctx.fillRect(520, 150, 880, 320);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 5;
    ctx.strokeRect(520, 150, 880, 320);

    ctx.fillStyle = '#ffd166';
    ctx.font = '900 40px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(`AUDIT IN PROGRESS • ${secs}s`, 960, 212);

    TEAM_ORDER.forEach((team, idx) => {
      const tally = frame.auditPanel!.teamTallies[team];
      const boxX = 552 + idx * 280;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(boxX, 245, 256, 195);
      ctx.fillStyle = TEAM_META[team].color;
      ctx.font = 'bold 30px system-ui';
      ctx.fillText(TEAM_META[team].label.toUpperCase(), boxX + 128, 288);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 28px system-ui';
      ctx.fillText(tally.topTargetName ?? 'No lead yet', boxX + 128, 342);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 28px system-ui';
      ctx.fillText(`${tally.votesCast} votes`, boxX + 128, 396);
    });
  }

  // Big legible overlay (<= 6 words, >= 28px)
  if (frame.overlay) {
    ctx.fillStyle = 'rgba(10, 13, 20, 0.88)';
    ctx.fillRect(580, 360, 760, 140);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 5;
    ctx.strokeRect(580, 360, 760, 140);
    ctx.fillStyle = '#ffd166';
    ctx.font = '900 48px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(frame.overlay.text, 960, 446);
  }

  ctx.restore();
}

window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
window.addEventListener('keydown', () => sfx.unlock(), { once: true });

if (revealData) renderReveal(revealData);
connectProjector();
requestAnimationFrame(drawFrame);
