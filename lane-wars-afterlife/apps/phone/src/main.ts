import {
  HAUNT_COSTS,
  TEAM_META,
  type ActionType,
  type BaseHazardKind,
  type EndMessage,
  type GhostStateMessage,
  type ServerPlayMessage,
  type SnapshotMessage,
  type TeamId,
} from '@lane-wars/shared';
import { PhoneAudioManager } from './audio.js';
import { FirstPersonRunnerCanvas } from './runnerCanvas.js';
import {
  GhostSpectatorFallback2D,
  GhostSpectatorScene3D,
  type GhostSpectatorRenderer,
} from './scene3d/ghostSpectatorScene3d.js';
import { RunnerScene3D, type RunnerRenderer } from './scene3d/runnerScene3d.js';
import type { SurfGesture } from './scene3d/surfProps.js';
import { PlaySocketClient } from './wsClient.js';

const STORAGE_KEY = 'lane_wars_pack_session_v2';

interface StoredSession {
  token: string;
  roomCode: string;
  nick: string;
}

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
};

const views = {
  join: el<HTMLElement>('view-join'),
  lobby: el<HTMLElement>('view-lobby'),
  runner: el<HTMLElement>('view-runner'),
  ghost: el<HTMLElement>('view-ghost'),
  result: el<HTMLElement>('view-result'),
};

const bannerReconnect = el<HTMLElement>('reconnect-banner');
const bannerToast = el<HTMLElement>('toast-banner');
const joinForm = el<HTMLFormElement>('join-form');
const inputCode = el<HTMLInputElement>('input-code');
const inputNick = el<HTMLInputElement>('input-nick');
const joinError = el<HTMLElement>('join-error');
const lobbyTeamBadge = el<HTMLElement>('lobby-team-badge');
const lobbyName = el<HTMLElement>('lobby-name');
const lobbyCount = el<HTMLElement>('lobby-count');
const lobbyCard = el<HTMLElement>('lobby-card');
const lobbyPortrait = el<HTMLImageElement>('lobby-portrait');
const lobbyClass = el<HTMLElement>('lobby-class');
const lobbyWaveText = el<HTMLElement>('lobby-wave-text');

const TEAM_CLASS_LABEL: Record<TeamId, string> = {
  red: 'CRIMSON ACROBAT',
  blue: 'COBALT JESTER',
  green: 'EMERALD MASQUERADE',
};

function initWaveText(text: string): void {
  lobbyWaveText.replaceChildren();
  Array.from(text).forEach((ch, idx) => {
    const span = document.createElement('span');
    span.className = 'wave-char';
    span.textContent = ch === ' ' ? '\u00A0' : ch;
    span.style.animationDelay = `${(idx * 0.055).toFixed(3)}s`;
    lobbyWaveText.appendChild(span);
  });
}

function renderLobbyHero(team: TeamId): void {
  lobbyCard.classList.remove('team-red', 'team-blue', 'team-green');
  lobbyCard.classList.add(`team-${team}`);
  const desiredSrc = `/portraits/${team}.png`;
  if (!lobbyPortrait.src.endsWith(desiredSrc)) {
    lobbyPortrait.src = desiredSrc;
  }
  lobbyPortrait.alt = TEAM_CLASS_LABEL[team];
  lobbyClass.textContent = TEAM_CLASS_LABEL[team];
}

initWaveText('initialising battlefield ...');
const runnerTeamBadge = el<HTMLElement>('runner-team-badge');
const runnerHearts = el<HTMLElement>('runner-hearts');
const runnerScore = el<HTMLElement>('runner-score');
const runnerAlivePill = el<HTMLElement>('runner-alive-pill');
const dashLabel = el<HTMLElement>('dash-label');
const runnerStage = el<HTMLElement>('runner-stage');
const runnerCanvasEl = el<HTMLCanvasElement>('runner-canvas');
const surfQuipBubble = el<HTMLElement>('surf-quip-bubble');
const gestureButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.gesture-btn'));
const actionButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.act-btn'));
const ghostTeamBadge = el<HTMLElement>('ghost-team-badge');
const ghostScore = el<HTMLElement>('ghost-score');
const ghostEnergyLabel = el<HTMLElement>('ghost-energy-label');
const ghostEnergyFill = el<HTMLElement>('ghost-energy-fill');
const ghostReviveRow = el<HTMLElement>('ghost-revive-row');
const ghostReviveLabel = el<HTMLElement>('ghost-revive-label');
const ghostReviveFill = el<HTMLElement>('ghost-revive-fill');
const ghostOutcomeBanner = el<HTMLElement>('ghost-outcome-banner');
const ghostSoulOrb = el<HTMLButtonElement>('ghost-soul-orb');
const btnJoinRush = el<HTMLButtonElement>('btn-join-rush');
const ghostComboHint = el<HTMLElement>('ghost-combo-hint');
const ghostWatchPill = el<HTMLElement>('ghost-watch-pill');
const ghostCanvasEl = el<HTMLCanvasElement>('ghost-canvas');
const ghostLabelsEl = el<HTMLElement>('ghost-labels');
const ghostComboMeter = el<HTMLElement>('ghost-combo-meter');
const ghostComboLabel = el<HTMLElement>('ghost-combo-label');
const ghostComboTimer = el<HTMLElement>('ghost-combo-timer');
const ghostComboFill = el<HTMLElement>('ghost-combo-fill');
const laneButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.lane-btn'));
const hazardButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.haz-btn'));
const resultScore = el<HTMLElement>('result-score');
const resultRank = el<HTMLElement>('result-rank');
const resultStats = el<HTMLElement>('result-stats');
const resultAwards = el<HTMLElement>('result-awards');
const btnNewMatch = el<HTMLButtonElement>('btn-new-match');

function createRunnerRenderer(canvas: HTMLCanvasElement): RunnerRenderer {
  try {
    return new RunnerScene3D(canvas);
  } catch (err) {
    console.warn('[runner] WebGL unavailable, falling back to 2D canvas:', err);
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.id = canvas.id;
    fallbackCanvas.className = canvas.className;
    canvas.replaceWith(fallbackCanvas);
    return new FirstPersonRunnerCanvas(fallbackCanvas);
  }
}

const runnerCanvas = createRunnerRenderer(runnerCanvasEl);
let ghostSpectator: GhostSpectatorRenderer | null = null;
let lastOutcomeId = '';
let outcomeBannerTimer: number | null = null;
let nextOrbSpawnPerf = 0;
let orbHideAtPerf = 0;
let joinRushLane: TeamId | null = null;
let joinRushHazard: BaseHazardKind | null = null;

function ensureGhostSpectator(): GhostSpectatorRenderer {
  if (ghostSpectator) return ghostSpectator;
  try {
    ghostSpectator = new GhostSpectatorScene3D(ghostCanvasEl, ghostLabelsEl);
  } catch (err) {
    console.warn('[ghost] WebGL unavailable, falling back to 2D spectator canvas:', err);
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.id = ghostCanvasEl.id;
    fallbackCanvas.className = ghostCanvasEl.className;
    ghostCanvasEl.replaceWith(fallbackCanvas);
    ghostSpectator = new GhostSpectatorFallback2D(fallbackCanvas);
  }
  return ghostSpectator;
}

const hazardBanner = document.createElement('div');
hazardBanner.className = 'hazard-banner hidden';
runnerStage.appendChild(hazardBanner);

let latestSnap: SnapshotMessage | null = null;
let latestGhost: GhostStateMessage | null = null;
let selectedHauntLane: TeamId = 'red';
let pressedAction: ActionType | null = null;
let toastTimer: number | null = null;
let wakeLockSentinel: WakeLockSentinel | null = null;
let activeSession: StoredSession | null = readStoredSession();
const phoneAudio = new PhoneAudioManager();
let wasAliveBeforeSnap: boolean | null = null;
let hasPlayedEndAudio = false;
let swipeStartX = 0;
let swipeStartY = 0;

function readStoredSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    return null;
  }
}

function saveStoredSession(session: StoredSession | null): void {
  activeSession = session;
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable in private mode.
  }
}

function showView(name: keyof typeof views): void {
  document.body.dataset.view = name;
  for (const [key, node] of Object.entries(views)) {
    node.classList.toggle('hidden', key !== name);
  }
  if (name === 'runner') {
    ghostSpectator?.stop();
    runnerCanvas.start();
  } else if (name === 'ghost') {
    runnerCanvas.stop();
    ensureGhostSpectator().start();
  } else {
    runnerCanvas.stop();
    ghostSpectator?.stop();
  }
}

function showToast(text: string): void {
  bannerToast.textContent = text;
  bannerToast.classList.remove('hidden');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => bannerToast.classList.add('hidden'), 1800);
}

function vibrate(pattern: number | number[]): void {
  if ('vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore blocked vibration.
    }
  }
}

async function requestWakeLock(): Promise<void> {
  if (!('wakeLock' in navigator)) return;
  try {
    wakeLockSentinel = await navigator.wakeLock.request('screen');
  } catch {
    // Ignore wake lock rejection.
  }
}

function renderTeamBadge(target: HTMLElement, team: TeamId): void {
  const meta = TEAM_META[team];
  const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';
  target.textContent = `${glyph} ${meta.label.toUpperCase()}`;
  target.className = `team-badge team-${team}`;
}

let quipTimer: number | null = null;
const GESTURE_QUIPS: Record<SurfGesture, string[]> = {
  shaka: ['🤙 HANG TEN, BRO!', '🤙 NO WAVES, JUST VIBES!', '🤙 SURF’S UP, UNCLE!'],
  quack: ['🦆 QUACK ATTACK!', '🦆 AM DUCK NOW!', '🦆 HONK IF U SURF!'],
  salsa: ['💃 CHA-CHA-WAVE!', '💃 TIDE SALSA!', '💃 TOO SMOOTH!'],
  derp: ['🤡 NO HANDS MOM!', '🤡 LOST MY FLIP-FLOP!', '🤡 IS THAT A SHARK?!'],
};

function showQuip(text: string): void {
  surfQuipBubble.textContent = text;
  surfQuipBubble.classList.remove('hidden');
  if (quipTimer !== null) window.clearTimeout(quipTimer);
  quipTimer = window.setTimeout(() => {
    surfQuipBubble.classList.add('hidden');
  }, 1150);
}

for (const btn of gestureButtons) {
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const g = (btn.dataset.gesture as SurfGesture) ?? 'shaka';
    runnerCanvas.triggerGesture?.(g);
    vibrate(18);
    const list = GESTURE_QUIPS[g];
    showQuip(list[Math.floor(Math.random() * list.length)]!);
  });
}

function sendRunnerAction(action: ActionType): void {
  if (
    !latestSnap ||
    (latestSnap.phase !== 'act1' && latestSnap.phase !== 'act2' && latestSnap.phase !== 'act3') ||
    latestSnap.paused ||
    !latestSnap.alive
  ) {
    return;
  }
  if (action === 'dash' && latestSnap.dashCharges <= 0) {
    showToast('No Dash charges left!');
    return;
  }

  pressedAction = action;
  runnerCanvas.triggerLocalAction(action);
  vibrate(action === 'dash' ? 35 : 15);
  for (const b of actionButtons) {
    b.classList.toggle('pressed', b.dataset.action === action);
  }
  socket.send({ t: 'action', beat: latestSnap.beat, action });
}

function renderGhostView(snap: SnapshotMessage, ghost: GhostStateMessage): void {
  showView('ghost');
  renderTeamBadge(ghostTeamBadge, snap.team);
  ghostScore.textContent = `${snap.score} pts`;
  ghostEnergyLabel.textContent = `${ghost.energy} / ${ghost.maxEnergy}`;
  ghostEnergyFill.style.width = `${Math.min(100, Math.round((ghost.energy / ghost.maxEnergy) * 100))}%`;

  ghostReviveRow.classList.remove('hidden');
  if (ghost.canRevive) {
    const revPct = Math.min(100, Math.round((ghost.legionPoints / ghost.revivalCost) * 100));
    ghostReviveLabel.textContent = `⚡ Revival (Top Ghost): ${ghost.legionPoints} / ${ghost.revivalCost}`;
    ghostReviveFill.style.width = `${revPct}%`;
  } else {
    ghostReviveLabel.textContent = '✓ Comeback Hero Revived!';
    ghostReviveFill.style.width = '100%';
  }

  if (ghost.lastOutcome && ghost.lastOutcome.id !== lastOutcomeId) {
    lastOutcomeId = ghost.lastOutcome.id;
    const out = ghost.lastOutcome;
    const hasKill = out.kills.length > 0;
    let text = '';
    if (hasKill) {
      text = `💀 ELIMINATED ${out.kills.join(', ')}! +${out.points}`;
    } else if (out.hits > 0) {
      text = `${out.isFork ? '⚡ FORK ' : '🎯 '}HIT ${out.hits}! +${out.points}`;
    } else if (out.slows > 0) {
      text = `😵 SLOWED ${out.slows}! +${out.points}`;
    } else {
      text = `💨 MISSED (-5 pts)`;
    }
    ghostOutcomeBanner.textContent = text;
    ghostOutcomeBanner.classList.toggle('is-kill', hasKill);
    ghostOutcomeBanner.classList.remove('hidden');
    if (outcomeBannerTimer !== null) window.clearTimeout(outcomeBannerTimer);
    outcomeBannerTimer = window.setTimeout(() => {
      ghostOutcomeBanner.classList.add('hidden');
    }, 2400);

    if (hasKill || out.hits > 0) {
      vibrate(hasKill ? [45, 30, 65] : [30, 20, 35]);
      ensureGhostSpectator().triggerHitShockwave(hasKill);
    }
  }

  // Periodic Soul Orb spawner in Ghost Spectator sky
  const nowPerf = performance.now();
  if (!snap.paused && !ghost.paused) {
    if (nextOrbSpawnPerf === 0) {
      nextOrbSpawnPerf = nowPerf + 2600;
    } else if (orbHideAtPerf > 0 && nowPerf >= orbHideAtPerf) {
      ghostSoulOrb.classList.add('hidden');
      orbHideAtPerf = 0;
      nextOrbSpawnPerf = nowPerf + 4200;
    } else if (orbHideAtPerf === 0 && nowPerf >= nextOrbSpawnPerf) {
      ghostSoulOrb.style.left = `${22 + Math.round(Math.random() * 58)}%`;
      ghostSoulOrb.style.top = `${16 + Math.round(Math.random() * 26)}%`;
      ghostSoulOrb.classList.remove('hidden');
      orbHideAtPerf = nowPerf + 3400;
    }
  } else {
    ghostSoulOrb.classList.add('hidden');
  }

  ghostComboHint.classList.toggle('hidden', !ghost.comboHint);
  if (ghost.comboHint) {
    ghostComboHint.textContent = `COMBO BUILDING ON ${TEAM_META[ghost.comboHint].label.toUpperCase()}!`;
  }

  if (!ghost.livingLanes[selectedHauntLane]) {
    const firstLiving = (['red', 'blue', 'green'] as const).find((t) => ghost.livingLanes[t]);
    if (firstLiving) selectedHauntLane = firstLiving;
  }

  const watchedMeta = TEAM_META[selectedHauntLane];
  const watchedGlyph =
    watchedMeta.shape === 'circle' ? '●' : watchedMeta.shape === 'square' ? '■' : '▲';
  ghostWatchPill.textContent = `WATCHING ${watchedGlyph} ${watchedMeta.label.toUpperCase()} (${ghost.laneAliveCounts[selectedHauntLane]})`;

  const watchedCombo = ghost.laneCombo[selectedHauntLane];
  const comboPct = Math.min(100, Math.round((watchedCombo.count / watchedCombo.target) * 100));
  ghostComboFill.style.width = `${comboPct}%`;
  ghostComboMeter.classList.toggle('hot', watchedCombo.count > 0);
  ghostComboLabel.textContent =
    watchedCombo.count > 0
      ? `🌊 TSUNAMI RUSH: ${watchedCombo.count} / ${watchedCombo.target} PRANKSTERS`
      : `TSUNAMI RUSH COMBO: 0 / ${watchedCombo.target}`;
  ghostComboTimer.textContent =
    watchedCombo.count > 0 && watchedCombo.remainingMs > 0
      ? `${(watchedCombo.remainingMs / 1000).toFixed(1)}s left!`
      : 'Stack traps together!';

  ensureGhostSpectator().update({
    lane: selectedHauntLane,
    beat: ghost.beat,
    beatProgress: ghost.beatProgress,
    paused: ghost.paused || snap.paused,
    obstacles: ghost.laneObstacles[selectedHauntLane],
    hazards: ghost.laneHazards[selectedHauntLane],
    runners: ghost.laneRunners[selectedHauntLane],
  });

  for (const btn of laneButtons) {
    const lane = btn.dataset.lane as TeamId;
    const alive = ghost.livingLanes[lane];
    const aliveNum = ghost.laneAliveCounts[lane];
    const laneCombo = ghost.laneCombo[lane];
    const meta = TEAM_META[lane];
    const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';
    const fire = laneCombo.count >= 2 ? ' 🔥' : '';
    btn.textContent = `${glyph} ${meta.label.toUpperCase()} (${aliveNum})${fire}`;
    btn.disabled = !alive;
    btn.classList.toggle('selected', selectedHauntLane === lane && alive);
    btn.classList.toggle('combo-hot', (ghost.comboHint === lane || laneCombo.count >= 2) && alive);
  }

  const anyLiving = ghost.livingLanes.red || ghost.livingLanes.blue || ghost.livingLanes.green;
  const HAZARD_TAG: Record<BaseHazardKind, string> = {
    banana: 'Setup',
    pothole: '-1 Dash',
    fake_coin: 'Bait',
    dhaka: 'Slide',
    jhumka: 'Dizzy',
    tram: 'Lethal',
  };
  for (const btn of hazardButtons) {
    const haz = btn.dataset.hazard as BaseHazardKind;
    const cost = HAUNT_COSTS[haz];
    const cdMs = ghost.cooldowns[haz];
    btn.disabled = !anyLiving || snap.paused || ghost.energy < cost || cdMs > 0;
    const costSpan = btn.querySelector('span');
    if (costSpan) {
      costSpan.textContent =
        cdMs > 0 ? `${Math.max(0.1, cdMs / 1000).toFixed(1)}s` : `${cost} • ${HAZARD_TAG[haz]}`;
    }
  }

  // One-tap "JOIN RUSH!" quick-combo button when any living lane is at 2..4 / 5
  joinRushLane = null;
  joinRushHazard = null;
  let bestRushCount = 1;
  for (const lane of ['red', 'blue', 'green'] as const) {
    const c = ghost.laneCombo[lane];
    if (ghost.livingLanes[lane] && c.count > bestRushCount && c.count < c.target) {
      bestRushCount = c.count;
      joinRushLane = lane;
    }
  }
  if (joinRushLane && !snap.paused) {
    const affordable = (['banana', 'pothole', 'fake_coin', 'dhaka', 'jhumka', 'tram'] as const).find(
      (h) => ghost.energy >= HAUNT_COSTS[h] && ghost.cooldowns[h] <= 0,
    );
    joinRushHazard = affordable ?? null;
  }
  if (joinRushLane && joinRushHazard) {
    const c = ghost.laneCombo[joinRushLane];
    btnJoinRush.textContent = `⚡ JOIN RUSH ON ${TEAM_META[joinRushLane].label.toUpperCase()} (${c.count}/${c.target})!`;
    btnJoinRush.classList.remove('hidden');
  } else {
    btnJoinRush.classList.add('hidden');
  }
}

function renderSnapshot(snap: SnapshotMessage): void {
  latestSnap = snap;
  phoneAudio.updatePhase(snap.phase, snap.paused);

  if (snap.phase === 'lobby') {
    latestGhost = null;
    pressedAction = null;
    wasAliveBeforeSnap = null;
    hasPlayedEndAudio = false;
    showView('lobby');
    renderTeamBadge(lobbyTeamBadge, snap.team);
    renderLobbyHero(snap.team);
    lobbyCount.textContent = `${snap.playerCount} players in room — look for your name on the projector!`;
    return;
  }

  if (snap.phase === 'epilogue') {
    wasAliveBeforeSnap = snap.alive;
    return;
  }

  // Trigger "FAAAH!" once the exact instant the player dies and transitions to Ghost phase!
  if (wasAliveBeforeSnap === true && !snap.alive) {
    phoneAudio.playDeathFaah();
  }
  wasAliveBeforeSnap = snap.alive;

  if (!snap.alive && latestGhost) {
    renderGhostView(snap, latestGhost);
    return;
  }

  showView('runner');
  renderTeamBadge(runnerTeamBadge, snap.team);
  runnerHearts.textContent = '♥'.repeat(snap.hearts) + '♡'.repeat(Math.max(0, snap.maxHearts - snap.hearts));
  runnerScore.textContent = `${snap.score} pts`;
  const timeText =
    typeof snap.remainingMs === 'number'
      ? ` • ⏱ ${Math.floor(snap.remainingMs / 60000)}:${String(Math.floor((snap.remainingMs % 60000) / 1000)).padStart(2, '0')}`
      : '';
  runnerAlivePill.textContent = snap.paused
    ? `PAUSED${timeText}`
    : `Alive: ${snap.aliveCount}/${snap.playerCount}${timeText}`;
  dashLabel.textContent = `Dash: ${snap.dashCharges}`;

  const activeHaz = snap.ghostHazards[0];
  if (activeHaz) {
    const label = activeHaz.isCombo
      ? '⚠ TRAM RUSH! JUMP!'
      : `👻 ${activeHaz.hazard.replace('_', ' ').toUpperCase()}!`;
    hazardBanner.textContent = label;
    hazardBanner.classList.toggle('combo', activeHaz.isCombo);
    hazardBanner.classList.remove('hidden');
  } else {
    hazardBanner.classList.add('hidden');
  }

  runnerCanvas.update({
    team: snap.team,
    beat: snap.beat,
    beatProgress: snap.beatProgress,
    serverTime: snap.serverTime,
    paused: snap.paused,
    alive: snap.alive,
    obstacles: snap.upcomingObstacles,
    ghostHazards: snap.ghostHazards,
    optimisticAction: pressedAction ?? snap.myAction ?? 'hold',
    actionUntilPerf: performance.now() + 650,
    hitFlashUntilPerf: 0,
    dizzyUntilPerf: snap.dizzyRemainingMs ? performance.now() + snap.dizzyRemainingMs : 0,
  });

  const chosen = snap.myAction ?? pressedAction;
  for (const btn of actionButtons) {
    const act = btn.dataset.action as ActionType;
    btn.disabled = !snap.alive || snap.paused || (act === 'dash' && snap.dashCharges <= 0);
    btn.classList.toggle('selected', chosen === act);
    btn.classList.toggle('pressed', pressedAction === act);
  }
}

function renderEnd(end: EndMessage): void {
  showView('result');
  if (!hasPlayedEndAudio) {
    hasPlayedEndAudio = true;
    phoneAudio.playEndResult(end);
  }
  resultScore.textContent = `${end.score} pts`;
  const tierTag =
    end.rank >= 1 && end.rank <= 3
      ? '🏆 JACKPOT!'
      : end.rank <= end.leaderboard.length
        ? 'Leaderboard Finish'
        : 'Outside Leaderboard 😂';
  resultRank.textContent = `${tierTag} • Rank #${end.rank} of ${end.totalPlayers}${end.winningTeam ? ` • Best lane: ${TEAM_META[end.winningTeam].label}` : ''}`;
  resultStats.textContent = `${end.alive ? 'SURVIVED!' : `Eliminated after ${end.survivedBeats} beats`} • ${end.distance.toFixed(0)} m`;

  resultAwards.replaceChildren();
  for (const award of end.awards) {
    const item = document.createElement('div');
    item.className = 'award-item';
    item.textContent = `${award.title}: ${award.winnerName} (${award.detail})`;
    resultAwards.appendChild(item);
  }
}

const socket = new PlaySocketClient({
  onStatus: (connected) => {
    bannerReconnect.classList.toggle('hidden', connected || !views.join.classList.contains('hidden'));
  },
  onMessage: (msg: ServerPlayMessage) => {
    switch (msg.t) {
      case 'welcome': {
        if (joinUnlockTimer !== null) {
          window.clearTimeout(joinUnlockTimer);
          joinUnlockTimer = null;
        }
        if (joinSubmitBtn) joinSubmitBtn.disabled = false;
        joinError.classList.add('hidden');
        lobbyName.textContent = msg.displayName;
        renderTeamBadge(lobbyTeamBadge, msg.team);
        renderLobbyHero(msg.team);
        showView('lobby');
        saveStoredSession({ token: msg.token, roomCode: msg.roomCode, nick: msg.displayName });
        void requestWakeLock();
        return;
      }
      case 'ghost_state': {
        latestGhost = msg;
        if (latestSnap && !latestSnap.alive && latestSnap.phase !== 'epilogue') {
          renderGhostView(latestSnap, msg);
        }
        return;
      }
      case 'haunt_ack': {
        if (!msg.ok && msg.reason) showToast(msg.reason);
        else if (msg.ok) {
          vibrate(35);
          ghostSpectator?.pulseDrop();
          showToast(`Haunted ${TEAM_META[msg.lane].label} (${msg.hazard})`);
        }
        return;
      }
      case 'combo': {
        vibrate([60, 30, 60]);
        showToast(`TRAM RUSH on ${TEAM_META[msg.lane].label}! +${msg.bonusPoints}`);
        return;
      }
      case 'revival': {
        vibrate([80, 40, 80]);
        showToast(`${msg.playerName} REVIVED on ${TEAM_META[msg.team].label}!`);
        return;
      }
      case 'snapshot': {
        if (latestSnap && msg.beat !== latestSnap.beat) {
          pressedAction = null;
        }
        renderSnapshot(msg);
        return;
      }
      case 'beat_result': {
        if (msg.damage > 0) {
          vibrate(220);
          runnerCanvas.triggerHitFlash();
          showToast(msg.alive ? 'OUCH! -1 heart!' : 'ELIMINATED! You are now a GHOST!');
        } else if (msg.scoreDelta >= 20) {
          showToast(`+${msg.scoreDelta} pts!`);
        }
        return;
      }
      case 'notice': {
        showToast(msg.text);
        return;
      }
      case 'end': {
        renderEnd(msg);
        return;
      }
      case 'error': {
        const fatalJoinCodes = new Set([
          'BAD_CODE',
          'BAD_NICK',
          'ROOM_FULL',
          'ROOM_CLOSED',
          'MATCH_ENDED',
          'JOIN_TIMEOUT',
        ]);
        if (fatalJoinCodes.has(msg.code)) {
          // CRITICAL: stop auto-reconnect loop immediately so phones don't hammer the server/tunnel.
          if (joinUnlockTimer !== null) {
            window.clearTimeout(joinUnlockTimer);
            joinUnlockTimer = null;
          }
          if (joinSubmitBtn) joinSubmitBtn.disabled = false;
          socket.disconnect();
          saveStoredSession(null);
          phoneAudio.stopAll();
          wasAliveBeforeSnap = null;
          hasPlayedEndAudio = false;
          showView('join');
          joinError.textContent = msg.msg;
          joinError.classList.remove('hidden');
        } else {
          showToast(msg.msg);
        }
        return;
      }
      case 'pong':
        return;
    }
  },
});

const urlCode = new URLSearchParams(window.location.search).get('code');
if (urlCode) {
  inputCode.value = urlCode.toUpperCase().slice(0, 4);
}

if (activeSession && (!urlCode || urlCode.toUpperCase() === activeSession.roomCode)) {
  inputCode.value = activeSession.roomCode;
  inputNick.value = activeSession.nick;
  socket.connect(() =>
    activeSession
      ? { t: 'join', code: activeSession.roomCode, nick: activeSession.nick, token: activeSession.token }
      : null,
  );
}

const joinSubmitBtn = joinForm.querySelector<HTMLButtonElement>('button[type="submit"]');
let joinUnlockTimer: number | null = null;

joinForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const code = inputCode.value.trim().toUpperCase();
  const nick = inputNick.value.trim();
  joinError.classList.add('hidden');
  if (joinSubmitBtn) joinSubmitBtn.disabled = true;
  if (joinUnlockTimer !== null) window.clearTimeout(joinUnlockTimer);
  joinUnlockTimer = window.setTimeout(() => {
    if (joinSubmitBtn) joinSubmitBtn.disabled = false;
  }, 4000);
  socket.connect(() => ({
    t: 'join',
    code,
    nick,
    token: activeSession?.roomCode === code ? activeSession.token : undefined,
  }));
});

for (const btn of actionButtons) {
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    sendRunnerAction(btn.dataset.action as ActionType);
  });
}

// First-person touch swipe controls on the live canvas stage
runnerStage.addEventListener('touchstart', (ev) => {
  const t = ev.touches[0];
  if (!t) return;
  swipeStartX = t.clientX;
  swipeStartY = t.clientY;
}, { passive: true });

runnerStage.addEventListener('touchend', (ev) => {
  const t = ev.changedTouches[0];
  if (!t) return;
  const dx = t.clientX - swipeStartX;
  const dy = t.clientY - swipeStartY;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.max(absX, absY) < 26) {
    sendRunnerAction('collect');
    return;
  }
  if (absY >= absX) {
    sendRunnerAction(dy < 0 ? 'jump' : 'slide');
  } else {
    sendRunnerAction(dx > 0 ? 'dash' : 'collect');
  }
}, { passive: true });

for (const btn of laneButtons) {
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const lane = btn.dataset.lane as TeamId;
    if (latestGhost && !latestGhost.livingLanes[lane]) return;
    selectedHauntLane = lane;
    if (latestSnap && latestGhost) renderGhostView(latestSnap, latestGhost);
  });
}

for (const btn of hazardButtons) {
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (!latestGhost || !latestSnap || latestSnap.paused) return;
    socket.send({ t: 'haunt', lane: selectedHauntLane, hazard: btn.dataset.hazard as BaseHazardKind });
  });
}

btnJoinRush.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  if (!latestGhost || !latestSnap || latestSnap.paused || !joinRushLane || !joinRushHazard) return;
  selectedHauntLane = joinRushLane;
  vibrate(25);
  socket.send({ t: 'haunt', lane: joinRushLane, hazard: joinRushHazard });
  if (latestSnap && latestGhost) renderGhostView(latestSnap, latestGhost);
});

ghostSoulOrb.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  ghostSoulOrb.classList.add('hidden');
  orbHideAtPerf = 0;
  nextOrbSpawnPerf = performance.now() + 4200;
  vibrate(20);
  socket.send({ t: 'orb' });
  showToast('✨ +8 Spook Energy!');
});

btnNewMatch.addEventListener('click', () => {
  phoneAudio.stopAll();
  wasAliveBeforeSnap = null;
  hasPlayedEndAudio = false;
  saveStoredSession(null);
  socket.disconnect();
  showView('join');
});

document.addEventListener(
  'pointerdown',
  () => {
    phoneAudio.unlock();
    phoneAudio.retryActiveEnd();
  },
  { passive: true },
);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && activeSession) {
    void requestWakeLock();
  }
});

void wakeLockSentinel;
