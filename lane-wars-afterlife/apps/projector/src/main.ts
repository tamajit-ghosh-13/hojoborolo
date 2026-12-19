import {
  ACTION_ORDER,
  RUNNER_STATES,
  TEAM_META,
  TEAM_ORDER,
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
import { ProjectorScene3D } from './scene3d/projectorScene3d.js';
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

interface RisingGhost {
  x: number;
  y: number;
  life: number;
  name: string;
}

const initialCanvas = document.getElementById('road-canvas') as HTMLCanvasElement;
const labelLayer = document.getElementById('label-layer') as HTMLElement;
const qrBox = document.getElementById('qr-box') as HTMLElement;
const qrImgEl = qrBox.querySelector('img') as HTMLImageElement | null;
const roomCodeEl = document.getElementById('room-code') as HTMLElement;
let lastProjectorRoomCode = '';
const playerCountEl = document.getElementById('player-count') as HTMLElement;
const phaseBar = document.getElementById('phase-bar') as HTMLElement;
const phaseTitleEl = document.getElementById('phase-title') as HTMLElement;
const beatFillEl = document.getElementById('beat-fill') as HTMLElement;
const ghostBadgeEl = document.getElementById('ghost-badge') as HTMLElement;
const ghostBadgeCountEl = document.getElementById('ghost-badge-count') as HTMLElement;
const ghostBadgeSubEl = document.getElementById('ghost-badge-sub') as HTMLElement;
const teamRailEl = document.getElementById('team-rail') as HTMLElement;
const eventBannerEl = document.getElementById('event-banner') as HTMLElement;
const tickerEl = document.getElementById('ticker') as HTMLElement;
const revealModal = document.getElementById('reveal-modal') as HTMLElement;
const revealWinner = document.getElementById('reveal-winner') as HTMLElement;
const revealGrid = document.getElementById('reveal-grid') as HTMLElement;

let scene3d: ProjectorScene3D | null = null;
let canvas: HTMLCanvasElement = initialCanvas;
let ctx!: CanvasRenderingContext2D;
let sprites!: ReturnType<typeof buildSpriteCache>;
let diorama!: ReturnType<typeof buildDioramaCache>;

try {
  scene3d = new ProjectorScene3D(initialCanvas, labelLayer);
  scene3d.start();
  phaseBar.classList.remove('hidden');
  ghostBadgeEl.classList.remove('hidden');
  teamRailEl.classList.remove('hidden');
} catch (err) {
  console.warn('[projector] WebGL unavailable, falling back to 2.5D diorama:', err);
  const fallback = document.createElement('canvas');
  fallback.id = initialCanvas.id;
  fallback.width = STAGE_W;
  fallback.height = STAGE_H;
  initialCanvas.replaceWith(fallback);
  canvas = fallback;
  ctx = canvas.getContext('2d')!;
  sprites = buildSpriteCache();
  diorama = buildDioramaCache();
}

const sfx = new SoundEffects();
const particles: Particle[] = [];
const risingGhosts: RisingGhost[] = [];

const smoothAlivePct: Record<TeamId, number> = { red: 100, blue: 100, green: 100 };
const prevAliveMap = new Map<string, boolean>();
const lastPosMap = new Map<string, { x: number; y: number }>();

let prevFrame: FrameMsg | null = null;
let currFrame: FrameMsg | null = null;
let clockOffsetMs = 0;
let lastBeatSeen = -1;
let shakeUntilPerf = 0;
let lastTickerUpdatePerf = 0;
let revealData: RevealMsg | null = null;

function spawnParticles(x: number, y: number, color: string, count: number): void {
  for (let i = 0; i < count && particles.length < 300; i += 1) {
    const angle = (Math.PI * 2 * i) / count;
    const speed = 2.5 + Math.random() * 6;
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

function updateBroadcastHud(frame: FrameMsg): void {
  const phaseLabel =
    frame.phase === 'lobby'
      ? 'LOBBY — SCAN QR TO JOIN'
      : frame.phase === 'act1'
        ? `ACT I: WARMUP • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
        : frame.phase === 'act2'
          ? `ACT II: SPEED RAMP • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
          : frame.phase === 'act3'
            ? `ACT III: SUDDEN DEATH • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
            : 'MATCH OVER';
  const timeText =
    typeof frame.remainingMs === 'number' && frame.phase !== 'lobby' && frame.phase !== 'epilogue'
      ? ` • ⏱ ${Math.floor(frame.remainingMs / 60000)}:${String(Math.floor((frame.remainingMs % 60000) / 1000)).padStart(2, '0')}`
      : '';
  phaseTitleEl.textContent = `${phaseLabel}${timeText}`;
  beatFillEl.style.width = `${Math.round(frame.beatProgress * 100)}%`;

  const totalGhosts =
    frame.teams.red.ghostCount + frame.teams.blue.ghostCount + frame.teams.green.ghostCount;
  ghostBadgeEl.classList.toggle('active', totalGhosts > 0);
  ghostBadgeCountEl.textContent = `👻 GHOSTS: ${totalGhosts}`;
  ghostBadgeSubEl.textContent =
    frame.hauntHazards.length > 0 ? `${frame.hauntHazards.length} HAUNTS LIVE` : 'HAUNT READY';

  teamRailEl.replaceChildren();
  for (const team of TEAM_ORDER) {
    const summary = frame.teams[team];
    const meta = TEAM_META[team];
    const pct = summary.totalCount > 0 ? Math.round((summary.aliveCount / summary.totalCount) * 100) : 0;
    const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';

    const card = document.createElement('div');
    card.className = 'team-card';
    card.style.borderColor = meta.color;

    const top = document.createElement('div');
    top.className = 'tc-top';
    const title = document.createElement('span');
    title.style.color = meta.color;
    title.textContent = `${glyph} ${meta.label.toUpperCase()}`;
    const gh = document.createElement('span');
    gh.className = 'tc-ghost';
    gh.textContent = summary.ghostCount > 0 ? `👻 ${summary.ghostCount}` : `${summary.totalCount} total`;
    top.append(title, gh);

    const bar = document.createElement('div');
    bar.className = 'tc-bar';
    const fill = document.createElement('div');
    fill.className = 'tc-fill';
    fill.style.width = `${pct}%`;
    fill.style.background = meta.color;
    const aliveTxt = document.createElement('span');
    aliveTxt.className = 'tc-alive-text';
    aliveTxt.textContent = `ALIVE: ${summary.aliveCount} / ${summary.totalCount}`;
    bar.append(fill, aliveTxt);

    const foot = document.createElement('div');
    foot.className = 'tc-meta';
    const lead = document.createElement('span');
    lead.textContent = `LEAD: ${summary.topDistance.toFixed(0)} m`;
    const status = document.createElement('span');
    status.style.color = summary.revivedOnce ? '#2bd47d' : summary.aliveCount === 0 && summary.totalCount > 0 ? '#93e8ff' : '#cbbbe8';
    status.textContent =
      summary.totalCount > 0 && summary.aliveCount === 0
        ? 'HAUNTING'
        : summary.revivedOnce
          ? 'REVIVED'
          : 'LAST WINS';
    foot.append(lead, status);

    card.append(top, bar, foot);
    teamRailEl.appendChild(card);
  }

  if (frame.overlay) {
    eventBannerEl.textContent = frame.overlay.text;
    eventBannerEl.classList.remove('hidden');
  } else {
    eventBannerEl.classList.add('hidden');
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
      if (msg.roomCode !== lastProjectorRoomCode) {
        lastProjectorRoomCode = msg.roomCode;
        if (qrImgEl) qrImgEl.src = `/api/qr.svg?code=${encodeURIComponent(msg.roomCode)}`;
      }
      playerCountEl.textContent = `${msg.playerCount} players`;
      qrBox.classList.toggle('compact', msg.phase !== 'lobby');

      if (scene3d) {
        scene3d.setFrame(msg);
        updateBroadcastHud(msg);
        if (performance.now() - lastTickerUpdatePerf >= 450) {
          lastTickerUpdatePerf = performance.now();
          updateTickerDom(msg);
        }
      }

      if (msg.phase === 'lobby') {
        prevAliveMap.clear();
        lastPosMap.clear();
        risingGhosts.length = 0;
      }

      if (
        (msg.phase === 'act1' || msg.phase === 'act2' || msg.phase === 'act3') &&
        msg.beat !== lastBeatSeen
      ) {
        lastBeatSeen = msg.beat;
        sfx.playBeat();
      }

      // Detect individual eliminations to pop particles + rising lantern ghosts!
      let someoneDied = false;
      for (const tuple of msg.pack) {
        const [id, name, teamIdx, , aliveBit] = tuple;
        const alive = aliveBit === 1;
        const wasAlive = prevAliveMap.get(id);
        if (wasAlive === true && !alive && msg.phase !== 'lobby') {
          someoneDied = true;
          if (scene3d) {
            scene3d.triggerElimination(id, name, teamIdx);
          } else {
            const pos = lastPosMap.get(id) ?? projectLanePosition(teamIdx, 0);
            spawnParticles(pos.x, pos.y - 24, TEAM_META[TEAM_ORDER[teamIdx]!].color, 20);
            if (risingGhosts.length < 18) {
              risingGhosts.push({ x: pos.x, y: pos.y - 40, life: 1, name });
            }
          }
        }
        prevAliveMap.set(id, alive);
      }

      if (someoneDied) {
        sfx.playHit();
        if (!msg.reduceMotion) shakeUntilPerf = performance.now() + 260;
      }

      if (msg.phase !== 'epilogue') {
        revealModal.classList.add('hidden');
      }
    } else if (msg.t === 'combo') {
      sfx.playCombo();
      if (scene3d) {
        scene3d.triggerBurstOnLane(msg.lane, '#ffd166', 28);
      } else {
        const laneIdx = TEAM_ORDER.indexOf(msg.lane);
        const pos = projectLanePosition(laneIdx >= 0 ? laneIdx : 1, 0.7);
        spawnParticles(pos.x, pos.y, '#ffd166', 36);
      }
    } else if (msg.t === 'revival') {
      sfx.playRevival();
      if (scene3d) {
        scene3d.triggerBurstOnLane(msg.team, TEAM_META[msg.team].color, 26);
      } else {
        const laneIdx = TEAM_ORDER.indexOf(msg.team);
        const pos = projectLanePosition(laneIdx >= 0 ? laneIdx : 1, 0);
        spawnParticles(pos.x, pos.y - 40, TEAM_META[msg.team].color, 32);
      }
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

const AWARD_ICONS: Record<RevealMsg['awards'][number]['id'], string> = {
  last_survivor: '👑',
  coin_magnet: '🪙',
  ghost_of_the_night: '👻',
  dash_master: '⚡',
  iron_runner: '🛡️',
};

function renderReveal(reveal: RevealMsg): void {
  revealModal.classList.remove('hidden');
  const winColor = reveal.winningTeam ? TEAM_META[reveal.winningTeam].color : '#ffd166';
  revealModal.style.setProperty('--win-color', winColor);

  if (reveal.winningTeam) {
    const meta = TEAM_META[reveal.winningTeam];
    const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';
    revealWinner.textContent = `🏆 ${glyph} ${meta.label.toUpperCase()} LANE WINS!`;
    revealWinner.style.color = meta.color;
  } else {
    revealWinner.textContent = '👻 EVERYONE FELL — GHOSTS WIN!';
    revealWinner.style.color = '#93e8ff';
  }

  revealGrid.replaceChildren();

  // Column 1: Last Survivor Hero Spotlight + Top-3 Podium
  const colHero = document.createElement('div');
  colHero.className = 'reveal-col reveal-col-hero';
  const hHero = document.createElement('h2');
  hHero.textContent = '🏆 CHAMPION PODIUM';
  colHero.appendChild(hHero);

  const heroCard = document.createElement('div');
  heroCard.className = 'reveal-hero-card';
  if (reveal.lastSurvivor) {
    const s = reveal.lastSurvivor;
    const smeta = TEAM_META[s.team];
    heroCard.style.borderColor = smeta.color;
    heroCard.style.boxShadow = `0 0 36px ${smeta.color}44`;

    const badge = document.createElement('div');
    badge.className = 'hero-crown';
    badge.textContent = '👑 LAST SURVIVOR';
    badge.style.color = smeta.color;

    const title = document.createElement('div');
    title.className = 'hero-name';
    title.style.color = '#fff8e7';
    title.textContent = s.displayName;

    const laneTag = document.createElement('div');
    laneTag.className = 'hero-lane-tag';
    laneTag.style.background = `${smeta.color}33`;
    laneTag.style.borderColor = smeta.color;
    laneTag.style.color = smeta.color;
    laneTag.textContent = `${smeta.shape === 'circle' ? '●' : smeta.shape === 'square' ? '■' : '▲'} ${smeta.label.toUpperCase()} LANE`;

    const stats = document.createElement('div');
    stats.className = 'hero-stats';
    for (const [val, lbl] of [
      [`${s.hearts} ♥`, 'HEARTS'],
      [`${s.survivedBeats}`, 'BEATS'],
      [`${s.distance.toFixed(0)} m`, 'DISTANCE'],
    ] as const) {
      const box = document.createElement('div');
      box.className = 'hero-stat';
      const v = document.createElement('div');
      v.className = 'hs-val';
      v.textContent = val;
      const l = document.createElement('div');
      l.className = 'hs-lbl';
      l.textContent = lbl;
      box.append(v, l);
      stats.appendChild(box);
    }

    heroCard.append(badge, title, laneTag, stats);
  } else {
    const none = document.createElement('div');
    none.className = 'hero-name';
    none.textContent = 'No survivors left!';
    heroCard.appendChild(none);
  }
  colHero.appendChild(heroCard);

  // Mini podium bars for #1-#3 leaderboard finishers
  const podium = document.createElement('div');
  podium.className = 'podium-row';
  const medals = ['🥇', '🥈', '🥉'];
  for (const [idx, entry] of reveal.leaderboard.slice(0, 3).entries()) {
    const pc = document.createElement('div');
    pc.className = `podium-chip rank-${idx + 1}`;
    pc.style.borderColor = TEAM_META[entry.team].color;
    const m = document.createElement('div');
    m.className = 'pc-medal';
    m.textContent = medals[idx] ?? `#${idx + 1}`;
    const n = document.createElement('div');
    n.className = 'pc-name';
    n.textContent = entry.displayName;
    const sc = document.createElement('div');
    sc.className = 'pc-score';
    sc.textContent = `${entry.score} pts`;
    pc.append(m, n, sc);
    podium.appendChild(pc);
  }
  colHero.appendChild(podium);

  // Column 2: Awards Showcase
  const colAwards = document.createElement('div');
  colAwards.className = 'reveal-col';
  const hAw = document.createElement('h2');
  hAw.textContent = '✦ MATCH AWARDS';
  colAwards.appendChild(hAw);
  for (const aw of reveal.awards) {
    const card = document.createElement('div');
    card.className = 'award-card';
    card.style.borderLeftColor = TEAM_META[aw.team].color;

    const icon = document.createElement('div');
    icon.className = 'aw-icon';
    icon.textContent = AWARD_ICONS[aw.id] ?? '🏅';

    const body = document.createElement('div');
    body.className = 'aw-body';
    const title = document.createElement('div');
    title.className = 'aw-title';
    title.textContent = aw.title.toUpperCase();
    const winner = document.createElement('div');
    winner.className = 'aw-winner';
    winner.style.color = TEAM_META[aw.team].color;
    winner.textContent = aw.winnerName;
    const detail = document.createElement('div');
    detail.className = 'aw-detail';
    detail.textContent = aw.detail;
    body.append(title, winner, detail);

    card.append(icon, body);
    colAwards.appendChild(card);
  }

  // Column 3: Top Leaderboard
  const colBoard = document.createElement('div');
  colBoard.className = 'reveal-col';
  const hBd = document.createElement('h2');
  hBd.textContent = '★ LEADERBOARD';
  colBoard.appendChild(hBd);
  for (const [idx, entry] of reveal.leaderboard.slice(0, 8).entries()) {
    const row = document.createElement('div');
    row.className = `lb-row${idx < 3 ? ' lb-top' : ''}`;
    row.style.borderLeftColor = TEAM_META[entry.team].color;

    const rank = document.createElement('span');
    rank.className = 'lb-rank';
    rank.textContent = idx < 3 ? medals[idx]! : `#${idx + 1}`;

    const nm = document.createElement('span');
    nm.className = 'lb-name';
    nm.textContent = `${entry.alive ? '♥' : '👻'} ${entry.displayName}`;

    const sc = document.createElement('span');
    sc.className = 'lb-score';
    sc.textContent = `${entry.score}`;

    row.append(rank, nm, sc);
    colBoard.appendChild(row);
  }

  revealGrid.append(colHero, colAwards, colBoard);
}

function updateTickerDom(frame: FrameMsg): void {
  tickerEl.replaceChildren();
  if (frame.ticker.length === 0) {
    const span = document.createElement('span');
    span.textContent = 'Scan QR on your phone to spawn your character on the boardwalk!';
    tickerEl.appendChild(span);
    return;
  }
  frame.ticker.forEach((entry, idx) => {
    const item = document.createElement('div');
    item.className = 'ticker-item';
    item.style.color = TEAM_META[entry.team].color;
    const glyph =
      TEAM_META[entry.team].shape === 'circle' ? '●' : TEAM_META[entry.team].shape === 'square' ? '■' : '▲';
    const icon = entry.alive ? glyph : '👻';
    item.textContent = `${icon} #${idx + 1} ${entry.displayName}: ${entry.score}`;
    tickerEl.appendChild(item);
  });
}

function drawGhostHazardVisual(
  hazard: FrameMsg['hauntHazards'][number],
  nowPerf: number,
  reduceMotion: boolean,
): void {
  const laneIdx = TEAM_ORDER.indexOf(hazard.lane);
  if (laneIdx < 0) return;

  const progress = hazard.telegraphRemainingMs > 0 ? 1.65 : 1.05;
  const pos = projectLanePosition(laneIdx, progress);
  const pulse = reduceMotion ? 1 : 0.9 + Math.sin(nowPerf * 0.015) * 0.14;
  const r = Math.max(22, 48 * pos.scale * pulse);

  ctx.save();
  ctx.fillStyle = hazard.isCombo ? 'rgba(239, 68, 68, 0.34)' : 'rgba(168, 85, 247, 0.28)';
  ctx.strokeStyle = hazard.isCombo ? '#ffd166' : '#67e8f9';
  ctx.lineWidth = Math.max(2, 4 * pos.scale);
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y, r * 1.2, r * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (hazard.hazard === 'tram' || hazard.hazard === 'tram_rush') {
    const w = 148 * pos.scale;
    const h = 96 * pos.scale;
    ctx.fillStyle = hazard.isCombo ? '#f59e0b' : '#eab308';
    ctx.strokeStyle = '#fff8e7';
    ctx.lineWidth = Math.max(2, 3 * pos.scale);
    ctx.beginPath();
    ctx.roundRect(pos.x - w / 2, pos.y - h, w, h * 0.9, 10 * pos.scale);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(pos.x - w * 0.25, pos.y - h * 0.35, 8 * pos.scale, 0, Math.PI * 2);
    ctx.arc(pos.x + w * 0.25, pos.y - h * 0.35, 8 * pos.scale, 0, Math.PI * 2);
    ctx.fill();
  }

  const icon = sprites.hazardIcons[hazard.hazard];
  const iconSize = Math.max(36, 54 * pos.scale);
  ctx.drawImage(icon, pos.x - iconSize / 2, pos.y - iconSize - 24 * pos.scale, iconSize, iconSize);

  const label = hazard.isCombo ? 'TRAM RUSH!' : hazard.hazard.replace('_', ' ').toUpperCase();
  ctx.font = '900 28px system-ui';
  ctx.textAlign = 'center';
  const tw = Math.max(170, ctx.measureText(label).width + 26);
  drawPlumGoldCard(ctx, pos.x - tw / 2, pos.y + 10, tw, 42, hazard.isCombo ? '#ff4d5a' : '#ffd166', 10);
  ctx.fillStyle = '#fff8e7';
  ctx.fillText(label, pos.x, pos.y + 40);
  ctx.restore();
}

function drawSidelineGhosts(frame: FrameMsg, nowPerf: number): void {
  const totalGhosts =
    frame.teams.red.ghostCount + frame.teams.blue.ghostCount + frame.teams.green.ghostCount;
  const slots = [
    { x: 560, y: 545, side: -1 },
    { x: 645, y: 405, side: -1 },
    { x: 1755, y: 515, side: 1 },
    { x: 1685, y: 390, side: 1 },
  ];

  const activeCount = Math.min(slots.length, Math.max(totalGhosts > 0 ? 1 : 0, Math.ceil(totalGhosts / 3)));
  for (let i = 0; i < activeCount; i += 1) {
    const slot = slots[i]!;
    const bob = frame.reduceMotion ? 0 : Math.sin(nowPerf * 0.003 + i * 1.7) * 12;
    ctx.drawImage(sprites.ghostSprite, slot.x - 56, slot.y + bob - 60);
    const haz = frame.hauntHazards[i];
    if (haz) {
      const bx = slot.x + (slot.side < 0 ? 52 : -92);
      const by = slot.y + bob - 58;
      ctx.drawImage(sprites.hazardIcons[haz.hazard], bx, by, 54, 54);
    }
  }
}

interface DrawableRunner {
  id: string;
  name: string;
  team: TeamId;
  hearts: number;
  state: (typeof RUNNER_STATES)[number];
  action: (typeof ACTION_ORDER)[number];
  x: number;
  y: number;
  scale: number;
  headY: number;
  labelStagger: number;
}

function drawIndividualPack(frame: FrameMsg, nowPerf: number): void {
  const livingByTeam: Record<TeamId, FrameMsg['pack']> = { red: [], blue: [], green: [] };
  for (const tuple of frame.pack) {
    if (tuple[4] === 1) {
      livingByTeam[TEAM_ORDER[tuple[2]]!].push(tuple);
    }
  }

  const drawables: DrawableRunner[] = [];
  for (const team of TEAM_ORDER) {
    const list = livingByTeam[team];
    const teamIdx = TEAM_ORDER.indexOf(team);
    const count = list.length;
    const baseSize = count <= 3 ? 0.82 : count <= 9 ? 0.62 : count <= 18 ? 0.48 : 0.36;

    list.forEach((tuple, idx) => {
      const [id, name, , hearts, , stateIdx, laneSlot, distDelta, actionIdx] = tuple;
      const state = RUNNER_STATES[stateIdx] ?? 'run';
      const action = ACTION_ORDER[actionIdx] ?? 'hold';

      // Spread players into readable staggered depth rows inside the lane
      const row = Math.floor(idx / 3);
      const depthFromRow = Math.min(1.65, row * 0.34);
      const depthFromDist = -distDelta * 0.012;
      const ahead = Math.max(-0.32, Math.min(1.72, depthFromRow + depthFromDist));
      const pos = projectLanePosition(teamIdx, ahead);
      const xSpread = laneSlot * (pos.laneWidth * 0.42);
      const x = pos.x + xSpread;
      const y = pos.y;
      const scale = Math.max(0.26, baseSize * pos.scale * 1.15);

      lastPosMap.set(id, { x, y });

      let jumpOffset = 0;
      if (state === 'jump') jumpOffset = -44 * scale;
      else if (state === 'slide') jumpOffset = 14 * scale;
      else if (state === 'dash') jumpOffset = -18 * scale;
      else if (!frame.reduceMotion && (frame.phase === 'act1' || frame.phase === 'act2' || frame.phase === 'act3')) {
        jumpOffset = -Math.abs(Math.sin(nowPerf * 0.012 + idx * 1.3)) * 6 * scale;
      }

      drawables.push({
        id,
        name,
        team,
        hearts,
        state,
        action,
        x,
        y: y + jumpOffset,
        scale,
        headY: y + jumpOffset - 166 * scale,
        labelStagger: (idx % 3) * (count > 12 ? 12 : 8),
      });
    });
  }

  // Painter's sort: draw back runners first, front runners on top.
  drawables.sort((a, b) => a.y - b.y);

  for (const r of drawables) {
    const sprite = sprites.runners[r.team];
    const scaleX = r.state === 'slide' ? 1.18 : 1;
    const scaleY = r.state === 'slide' ? 0.72 : 1;
    const drawW = sprite.width * r.scale * scaleX;
    const drawH = sprite.height * r.scale * scaleY;

    ctx.save();
    // Ground shadow
    ctx.fillStyle = 'rgba(11, 6, 24, 0.5)';
    ctx.beginPath();
    ctx.ellipse(r.x, r.y + 8 * r.scale, drawW * 0.32, Math.max(3, 10 * r.scale), 0, 0, Math.PI * 2);
    ctx.fill();

    if (r.state === 'dash') {
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(r.x - 10 * r.scale, r.y - 30 * r.scale);
      ctx.lineTo(r.x - 10 * r.scale, r.y + 20 * r.scale);
      ctx.moveTo(r.x + 10 * r.scale, r.y - 30 * r.scale);
      ctx.lineTo(r.x + 10 * r.scale, r.y + 20 * r.scale);
      ctx.stroke();
    }
    if (r.state === 'stagger') ctx.globalAlpha = 0.72;
    ctx.drawImage(sprite, r.x - drawW / 2, r.y - drawH + 10 * r.scale, drawW, drawH);
    ctx.restore();
  }

  // Pass 2: Crisp non-overlapping floating username pill above EVERY living player's head
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const placedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  const labelOrder = [...drawables].sort((a, b) => b.headY - a.headY);
  for (const r of labelOrder) {
    const fontSize = Math.max(12, Math.min(20, Math.round(24 * r.scale + 4)));
    ctx.font = `800 ${fontSize}px system-ui`;
    const label = r.name;
    const tw = ctx.measureText(label).width;
    const pw = tw + 12;
    const ph = fontSize + 8;
    const lx = r.x;
    let ly = r.headY - ph / 2 - 4 - r.labelStagger;

    // Resolve overlaps vertically so usernames remain readable in dense packs
    for (let attempt = 0; attempt < 6; attempt += 1) {
      let collided = false;
      for (const box of placedBoxes) {
        if (Math.abs(lx - box.x) < (pw + box.w) / 2 + 2 && Math.abs(ly - box.y) < (ph + box.h) / 2 + 6) {
          ly = box.y - (ph + box.h) / 2 - 8;
          collided = true;
          break;
        }
      }
      if (!collided) break;
    }
    placedBoxes.push({ x: lx, y: ly, w: pw, h: ph });

    ctx.fillStyle = 'rgba(20, 12, 38, 0.9)';
    ctx.strokeStyle = TEAM_META[r.team].color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(lx - pw / 2, ly - ph / 2, pw, ph, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff8e7';
    ctx.fillText(label, lx, ly + 0.5);

    // Compact heart dots under the floating name pill
    if (r.hearts > 0 && r.hearts <= 3) {
      const dotGap = 7;
      const startX = lx - ((r.hearts - 1) * dotGap) / 2;
      ctx.fillStyle = '#ff6b77';
      for (let h = 0; h < r.hearts; h += 1) {
        ctx.beginPath();
        ctx.arc(startX + h * dotGap, ly + ph / 2 + 4, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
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
    const mag = 10 * ((shakeUntilPerf - nowPerf) / 260);
    ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
  }

  // 1. Twilight diorama backdrop + rotating Ferris wheel
  ctx.drawImage(diorama.backdrop, 0, 0);
  ctx.save();
  ctx.translate(1645, 248);
  ctx.rotate(frame.reduceMotion ? 0.2 : (nowPerf * 0.00018) % (Math.PI * 2));
  ctx.drawImage(diorama.ferrisWheel, -170, -170);
  ctx.restore();

  // 2. Curved 2.5D boardwalk
  const scrollCycles = frame.phase === 'lobby' ? 0 : (frame.beat + frame.beatProgress) * 1.4;
  drawBoardwalk(ctx, scrollCycles, nowPerf, frame.reduceMotion);

  // 3. Approaching road obstacles (painter sorted far -> near)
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
    const scale = Math.max(0.28, pos.scale * 1.05);
    const w = sprite.width * scale;
    const h = sprite.height * scale;

    ctx.save();
    ctx.fillStyle = 'rgba(11, 6, 24, 0.42)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 4, w * 0.4, Math.max(4, 11 * scale), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(sprite, pos.x - w / 2, pos.y - h - (obs.kind === 'overhead_slide' ? 22 * scale : 0), w, h);
    ctx.restore();
  }

  // 4. Ghost hazards & sideline Ghost Legion
  for (const gh of frame.hauntHazards) {
    drawGhostHazardVisual(gh, nowPerf, frame.reduceMotion);
  }
  drawSidelineGhosts(frame, nowPerf);

  // 5. ALL individual player character models + floating usernames above heads!
  drawIndividualPack(frame, nowPerf);

  // 6. Rising ghosts from recent eliminations
  for (let i = risingGhosts.length - 1; i >= 0; i -= 1) {
    const rg = risingGhosts[i]!;
    rg.y -= 1.8;
    rg.life -= 0.015;
    if (rg.life <= 0) {
      risingGhosts.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = rg.life;
    ctx.drawImage(sprites.ghostSprite, rg.x - 36, rg.y - 40, 72, 78);
    ctx.font = '800 18px system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#93e8ff';
    ctx.fillText(rg.name, rg.x, rg.y - 46);
    ctx.restore();
  }

  // 7. Left rail: 3 Team Survival Cards
  TEAM_ORDER.forEach((team, idx) => {
    const summary = frame.teams[team];
    const y = 215 + idx * 253;
    const meta = TEAM_META[team];
    drawPlumGoldCard(ctx, 24, y, 408, 236, meta.color, 18);

    const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';
    ctx.fillStyle = meta.color;
    ctx.font = '900 32px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(`${glyph} ${meta.label.toUpperCase()}`, 46, y + 48);

    ctx.fillStyle = '#cbbbe8';
    ctx.font = 'bold 28px system-ui';
    ctx.textAlign = 'right';
    ctx.fillText(
      summary.ghostCount > 0 ? `👻 ${summary.ghostCount}` : `${summary.totalCount} total`,
      410,
      y + 48,
    );

    // Alive ratio bar
    const targetPct = summary.totalCount > 0 ? (summary.aliveCount / summary.totalCount) * 100 : 0;
    smoothAlivePct[team] += (targetPct - smoothAlivePct[team]) * 0.2;
    const barW = 360;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.roundRect(46, y + 84, barW, 48, 12);
    ctx.fill();
    if (smoothAlivePct[team] > 0) {
      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.roundRect(46, y + 84, Math.max(16, (barW * smoothAlivePct[team]) / 100), 48, 12);
      ctx.fill();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff8e7';
    ctx.font = '900 30px system-ui';
    ctx.fillText(`ALIVE: ${summary.aliveCount} / ${summary.totalCount}`, 62, y + 118);

    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 28px system-ui';
    ctx.fillText(`LEAD: ${summary.topDistance.toFixed(0)} m`, 46, y + 174);

    ctx.font = 'bold 26px system-ui';
    if (summary.totalCount > 0 && summary.aliveCount === 0) {
      ctx.fillStyle = '#93e8ff';
      ctx.fillText('ALL GHOSTS — HAUNTING!', 46, y + 214);
    } else if (summary.revivedOnce) {
      ctx.fillStyle = '#2bd47d';
      ctx.fillText('REVIVAL USED', 46, y + 214);
    } else {
      ctx.fillStyle = '#cbbbe8';
      ctx.fillText('LAST LANE STANDING WINS', 46, y + 214);
    }
  });

  // 8. Top-center Phase & Beat header
  drawPlumGoldCard(ctx, 475, 20, 970, 98, '#e8b84b', 18);
  ctx.fillStyle = '#fff8e7';
  ctx.font = '900 34px system-ui';
  ctx.textAlign = 'center';
  const phaseLabel =
    frame.phase === 'lobby'
      ? 'LOBBY — SCAN QR TO JOIN'
      : frame.phase === 'act1'
        ? `ACT I: WARMUP • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
        : frame.phase === 'act2'
          ? `ACT II: SPEED RAMP • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
          : frame.phase === 'act3'
            ? `ACT III: SUDDEN DEATH • BEAT ${frame.beat}${frame.paused ? ' (PAUSED)' : ''}`
            : 'MATCH OVER';
  ctx.fillText(phaseLabel, 960, 68);

  const beatTrackW = 760;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.roundRect(960 - beatTrackW / 2, 86, beatTrackW, 12, 6);
  ctx.fill();
  ctx.fillStyle = frame.paused ? '#f59e0b' : '#ffd166';
  ctx.beginPath();
  ctx.roundRect(960 - beatTrackW / 2, 86, Math.max(12, beatTrackW * frame.beatProgress), 12, 6);
  ctx.fill();

  // 9. Top-right Active Ghosts badge
  const totalGhosts =
    frame.teams.red.ghostCount + frame.teams.blue.ghostCount + frame.teams.green.ghostCount;
  drawPlumGoldCard(ctx, 1480, 20, 412, 98, totalGhosts > 0 ? '#67e8f9' : '#e8b84b', 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = totalGhosts > 0 ? '#93e8ff' : '#cbbbe8';
  ctx.font = '900 32px system-ui';
  ctx.fillText(`👻 GHOSTS: ${totalGhosts}`, 1686, 65);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 28px system-ui';
  ctx.fillText(
    frame.hauntHazards.length > 0 ? `${frame.hauntHazards.length} HAUNTS LIVE` : 'HAUNT READY',
    1686,
    102,
  );

  // 10. Particles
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

  // 11. Event overlay banner
  if (frame.overlay) {
    drawPlumGoldCard(ctx, 580, 350, 760, 136, '#ffd166', 20);
    ctx.fillStyle = '#ffd166';
    ctx.font = '900 46px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(frame.overlay.text, 960, 434);
  }

  ctx.restore();
}

window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
window.addEventListener('keydown', () => sfx.unlock(), { once: true });

if (revealData) renderReveal(revealData);
connectProjector();
if (!scene3d) {
  requestAnimationFrame(drawFrame);
}
