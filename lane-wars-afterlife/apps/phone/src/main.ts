import {
  DISTRUST_VOTE_DELAY_MS,
  HAUNT_COSTS,
  TEAM_META,
  type ActionType,
  type AuditCandidate,
  type BaseHazardKind,
  type EndMessage,
  type GhostStateMessage,
  type ServerPlayMessage,
  type SnapshotMessage,
  type TeamId,
  type WindowView,
} from '@lane-wars/shared';
import { PlaySocketClient } from './wsClient.js';

const STORAGE_KEY = 'lane_wars_session_v1';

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
  audit: el<HTMLElement>('view-audit'),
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
const runnerTeamBadge = el<HTMLElement>('runner-team-badge');
const runnerHearts = el<HTMLElement>('runner-hearts');
const runnerScore = el<HTMLElement>('runner-score');
const defectorPill = el<HTMLElement>('defector-pill');
const distrustPill = el<HTMLElement>('distrust-pill');
const ghostPill = el<HTMLElement>('ghost-pill');
const shieldPill = el<HTMLElement>('shield-pill');
const windowTitle = el<HTMLElement>('window-title');
const beatTimer = el<HTMLElement>('beat-timer');
const windowBody = el<HTMLElement>('window-body');
const dashLabel = el<HTMLElement>('dash-label');
const btnDouble = el<HTMLButtonElement>('btn-double');
const doubleLabel = el<HTMLElement>('double-label');
const auditTeamBadge = el<HTMLElement>('audit-team-badge');
const auditCountdown = el<HTMLElement>('audit-countdown');
const auditCandidatesEl = el<HTMLElement>('audit-candidates');
const btnAuditSkip = el<HTMLButtonElement>('btn-audit-skip');
const resultScore = el<HTMLElement>('result-score');
const resultRank = el<HTMLElement>('result-rank');
const resultRole = el<HTMLElement>('result-role');
const resultAwards = el<HTMLElement>('result-awards');
const btnNewMatch = el<HTMLButtonElement>('btn-new-match');
const actionButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.act-btn'));
const ghostTeamBadge = el<HTMLElement>('ghost-team-badge');
const ghostModePill = el<HTMLElement>('ghost-mode-pill');
const ghostScore = el<HTMLElement>('ghost-score');
const ghostEnergyLabel = el<HTMLElement>('ghost-energy-label');
const ghostEnergyFill = el<HTMLElement>('ghost-energy-fill');
const ghostReviveRow = el<HTMLElement>('ghost-revive-row');
const ghostReviveLabel = el<HTMLElement>('ghost-revive-label');
const ghostComboHint = el<HTMLElement>('ghost-combo-hint');
const laneButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.lane-btn'));
const hazardButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.haz-btn'));

let latestSnap: SnapshotMessage | null = null;
let latestGhost: GhostStateMessage | null = null;
let selectedHauntLane: TeamId = 'red';
let myPlayerId = '';
let cachedAuditId = -1;
let cachedCandidates: AuditCandidate[] = [];
let auditEndsAtLocal = 0;
let auditClockOffsetMs = 0;
let wantDouble = false;
let pressedAction: ActionType | null = null;
let lastVoteSentAt = 0;
let toastTimer: number | null = null;
let wakeLockSentinel: WakeLockSentinel | null = null;
let activeSession: StoredSession | null = readStoredSession();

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
  for (const [key, node] of Object.entries(views)) {
    node.classList.toggle('hidden', key !== name);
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

function formatObstacle(kind: string): string {
  if (kind === 'barrier_jump') return 'BARRIER → JUMP';
  if (kind === 'overhead_slide') return 'OVERHEAD → SLIDE';
  return 'COINS → COLLECT';
}

function renderWindow(win: WindowView, ownTeam: TeamId): void {
  windowTitle.textContent = win.kind.toUpperCase();
  windowBody.replaceChildren();

  switch (win.kind) {
    case 'eyes': {
      if (win.upcoming.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'Road clear ahead — HOLD or COLLECT';
        windowBody.appendChild(p);
        return;
      }
      for (const item of win.upcoming) {
        const row = document.createElement('div');
        row.className = 'cue-row';
        const left = document.createElement('span');
        left.textContent = formatObstacle(item.obstacle);
        const right = document.createElement('span');
        right.textContent = `${(item.etaMs / 1000).toFixed(1)}s`;
        row.append(left, right);
        windowBody.appendChild(row);
      }
      return;
    }
    case 'scout': {
      const grid = document.createElement('div');
      grid.className = 'scout-grid';
      for (const team of ['red', 'blue', 'green'] as const) {
        const col = document.createElement('div');
        col.className = 'scout-col';
        const hdr = document.createElement('div');
        hdr.textContent = team === ownTeam ? `${TEAM_META[team].label} (YOU)` : TEAM_META[team].label;
        col.appendChild(hdr);
        for (const step of win.lanes[team].slice(0, 2)) {
          const mark = document.createElement('div');
          if (step.hasObstacle) {
            mark.className = 'scout-dot';
            mark.title = 'Obstacle silhouette';
          } else {
            mark.textContent = '—';
          }
          col.appendChild(mark);
        }
        grid.appendChild(col);
      }
      windowBody.appendChild(grid);
      return;
    }
    case 'oracle': {
      const box = document.createElement('div');
      box.className = 'oracle-box';
      box.textContent = win.next
        ? `NEXT: ${formatObstacle(win.next.obstacle)} (${(win.next.etaMs / 1000).toFixed(1)}s)`
        : 'NEXT: CLEAR ROAD';
      windowBody.appendChild(box);
      return;
    }
    case 'blind': {
      const box = document.createElement('div');
      box.className = win.impactCue ? 'blind-box danger' : 'blind-box';
      box.textContent = win.impactCue ? 'IMPACT IMMINENT! LISTEN TO YOUR TEAM!' : 'BLIND — LISTEN TO SHOUTS';
      windowBody.appendChild(box);
      if (win.impactCue) vibrate(60);
      return;
    }
  }
}

function renderAuditView(snap: SnapshotMessage): void {
  const audit = snap.activeAudit;
  if (!audit) return;

  showView('audit');
  renderTeamBadge(auditTeamBadge, snap.team);
  auditEndsAtLocal = audit.endsAt;
  auditClockOffsetMs = snap.serverTime - Date.now();

  if (audit.candidates && audit.candidates.length > 0) {
    cachedAuditId = audit.auditId;
    cachedCandidates = audit.candidates;
  }

  const secs = Math.max(0, Math.ceil((auditEndsAtLocal - (Date.now() + auditClockOffsetMs)) / 1000));
  auditCountdown.textContent = `${secs}s`;

  auditCandidatesEl.replaceChildren();
  const list = audit.auditId === cachedAuditId ? cachedCandidates : (audit.candidates ?? []);
  for (const cand of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `audit-btn${audit.myTargetId === cand.playerId ? ' selected' : ''}`;
    btn.textContent = cand.displayName;
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      socket.send({ t: 'audit_vote', auditId: audit.auditId, targetId: cand.playerId });
    });
    auditCandidatesEl.appendChild(btn);
  }

  btnAuditSkip.classList.toggle('selected', audit.myTargetId === 'skip');
}

function renderGhostView(snap: SnapshotMessage, ghost: GhostStateMessage): void {
  showView('ghost');
  renderTeamBadge(ghostTeamBadge, snap.team);
  ghostModePill.textContent = snap.isFreeGhost ? 'FREE GHOST (×2)' : 'GHOST LEGION (×1.5)';
  ghostScore.textContent = `${snap.score} pts`;
  ghostEnergyLabel.textContent = `${ghost.energy} / ${ghost.maxEnergy}`;
  ghostEnergyFill.style.width = `${Math.min(100, Math.round((ghost.energy / ghost.maxEnergy) * 100))}%`;

  ghostReviveRow.classList.toggle('hidden', !ghost.canRevive);
  if (ghost.canRevive) {
    ghostReviveLabel.textContent = `Legion Revival: ${ghost.legionPoints} / ${ghost.revivalCost}`;
  }

  ghostComboHint.classList.toggle('hidden', !ghost.comboHint);
  if (ghost.comboHint) {
    ghostComboHint.textContent = `COMBO BUILDING ON ${TEAM_META[ghost.comboHint].label.toUpperCase()}!`;
  }

  if (!ghost.livingLanes[selectedHauntLane]) {
    const firstLiving = (['red', 'blue', 'green'] as const).find((t) => ghost.livingLanes[t]);
    if (firstLiving) selectedHauntLane = firstLiving;
  }

  for (const btn of laneButtons) {
    const lane = btn.dataset.lane as TeamId;
    const alive = ghost.livingLanes[lane];
    btn.disabled = !alive;
    btn.classList.toggle('selected', selectedHauntLane === lane && alive);
    btn.classList.toggle('combo-hot', ghost.comboHint === lane && alive);
  }

  const anyLiving = ghost.livingLanes.red || ghost.livingLanes.blue || ghost.livingLanes.green;
  for (const btn of hazardButtons) {
    const haz = btn.dataset.hazard as BaseHazardKind;
    const cost = HAUNT_COSTS[haz];
    const cdMs = ghost.cooldowns[haz];
    btn.disabled = !anyLiving || snap.paused || ghost.energy < cost || cdMs > 0;
    const costSpan = btn.querySelector('span');
    if (costSpan) {
      costSpan.textContent = cdMs > 0 ? `${(cdMs / 1000).toFixed(1)}s` : String(cost);
    }
  }
}

function renderSnapshot(snap: SnapshotMessage): void {
  latestSnap = snap;
  if (snap.phase === 'lobby') {
    latestGhost = null;
    pressedAction = null;
    showView('lobby');
    renderTeamBadge(lobbyTeamBadge, snap.team);
    lobbyCount.textContent = `${snap.playerCount} players in room — watch the projector`;
    return;
  }

  if (snap.phase === 'epilogue') {
    return;
  }

  if (snap.activeAudit && snap.alive && !snap.isFreeGhost) {
    renderAuditView(snap);
    return;
  }

  if ((!snap.alive || snap.isFreeGhost) && latestGhost && snap.phase !== 'the_drop') {
    renderGhostView(snap, latestGhost);
    return;
  }

  showView('runner');
  renderTeamBadge(runnerTeamBadge, snap.team);
  runnerHearts.textContent = '♥'.repeat(snap.hearts) + '♡'.repeat(Math.max(0, snap.maxHearts - snap.hearts));
  runnerScore.textContent = `${snap.score} pts`;
  beatTimer.textContent =
    snap.phase === 'the_drop'
      ? 'SABOTAGE!'
      : snap.paused
        ? 'PAUSED'
        : `Beat ${snap.beat}`;
  dashLabel.textContent = `Dash charges: ${snap.dashCharges}`;
  defectorPill.classList.toggle('hidden', snap.role !== 'defector');
  distrustPill.classList.toggle('hidden', snap.distrustRemainingMs <= 0);
  ghostPill.classList.toggle('hidden', !snap.isFreeGhost);
  shieldPill.classList.toggle('hidden', snap.shield <= 0);
  if (snap.shield > 0) shieldPill.textContent = `🛡 ${snap.shield}`;

  if (snap.phase === 'the_drop') {
    windowTitle.textContent = 'ALERT';
    windowBody.replaceChildren();
    const dropMsg = document.createElement('div');
    dropMsg.className = 'oracle-box';
    dropMsg.textContent = 'SABOTAGE DETECTED — AUDITS UNLOCKING!';
    windowBody.appendChild(dropMsg);
  } else if (snap.isFreeGhost) {
    windowTitle.textContent = 'FREE GHOST';
    windowBody.replaceChildren();
    const gMsg = document.createElement('p');
    gMsg.className = 'muted';
    gMsg.textContent = 'You were ejected! Watch the projector or wait for Ghost powers.';
    windowBody.appendChild(gMsg);
  } else if (!snap.alive) {
    windowTitle.textContent = 'RUNNER DOWN';
    windowBody.replaceChildren();
    const dead = document.createElement('p');
    dead.className = 'muted';
    dead.textContent = 'Your runner fell! Wait for the reveal.';
    windowBody.appendChild(dead);
  } else {
    renderWindow(snap.window, snap.team);
  }

  wantDouble = snap.myDouble;
  btnDouble.disabled = snap.chips === 0 && !wantDouble;
  btnDouble.classList.toggle('active', wantDouble);
  doubleLabel.textContent = `2× Nerve (${snap.chips})`;

  const votingDisabled =
    !snap.alive || snap.paused || snap.isFreeGhost || snap.phase === 'the_drop';
  const chosen = snap.myVote ?? pressedAction;
  for (const btn of actionButtons) {
    const act = btn.dataset.action as ActionType;
    btn.disabled = votingDisabled || (act === 'dash' && snap.dashCharges <= 0);
    btn.classList.toggle('selected', chosen === act);
    btn.classList.toggle('pressed', pressedAction === act);
    const pctEl = btn.querySelector<HTMLElement>(`[data-pct="${act}"]`);
    if (pctEl) pctEl.textContent = `${snap.teamVotes[act] ?? 0}%`;
  }
}

function renderEnd(end: EndMessage): void {
  showView('result');
  resultScore.textContent = `${end.score} pts`;
  resultRank.textContent = `Rank #${end.rank} of ${end.totalPlayers}${end.winningTeam ? ` • Best lane: ${TEAM_META[end.winningTeam].label}` : ''}`;
  const glitchNote = end.wasGlitched ? ' (Your feed was GLITCHED!)' : '';
  resultRole.textContent = `Your role: ${end.role.toUpperCase()}${glitchNote}`;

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
    bannerReconnect.classList.toggle('hidden', connected || views.join.classList.contains('hidden') === false);
  },
  onMessage: (msg: ServerPlayMessage) => {
    switch (msg.t) {
      case 'welcome': {
        joinError.classList.add('hidden');
        myPlayerId = msg.playerId;
        lobbyName.textContent = msg.displayName;
        saveStoredSession({
          token: msg.token,
          roomCode: msg.roomCode,
          nick: msg.displayName,
        });
        void requestWakeLock();
        return;
      }
      case 'audit_open': {
        cachedAuditId = msg.auditId;
        cachedCandidates = msg.candidates;
        auditEndsAtLocal = msg.endsAt;
        auditClockOffsetMs = msg.serverTime - Date.now();
        vibrate([60, 40, 60]);
        if (latestSnap) {
          renderSnapshot({
            ...latestSnap,
            activeAudit: {
              auditId: msg.auditId,
              endsAt: msg.endsAt,
              myTargetId: null,
              candidates: msg.candidates,
            },
          });
        }
        return;
      }
      case 'audit_result': {
        if (msg.ejectedId === myPlayerId) {
          vibrate(350);
          showToast('You were ejected! Now a Free Ghost.');
        } else if (msg.ejectedName) {
          showToast(
            msg.wasDefector
              ? `${msg.ejectedName} WAS a Defector! +1 Shield`
              : `${msg.ejectedName} was innocent! Distrust!`,
          );
        } else {
          showToast('Audit skipped — no one ejected.');
        }
        return;
      }
      case 'ghost_state': {
        latestGhost = msg;
        if (latestSnap && (!latestSnap.alive || latestSnap.isFreeGhost) && latestSnap.phase !== 'epilogue') {
          renderGhostView(latestSnap, msg);
        }
        return;
      }
      case 'haunt_ack': {
        if (!msg.ok && msg.reason) {
          showToast(msg.reason);
        } else if (msg.ok) {
          vibrate(35);
          showToast(`Haunted ${TEAM_META[msg.lane].label} (${msg.hazard})`);
        }
        return;
      }
      case 'combo': {
        vibrate([60, 30, 60]);
        showToast(`TRAM RUSH COMBO on ${TEAM_META[msg.lane].label}! +${msg.bonusPoints}`);
        return;
      }
      case 'revival': {
        vibrate([80, 40, 80]);
        showToast(`${TEAM_META[msg.team].label} Legion REVIVED!`);
        return;
      }
      case 'snapshot': {
        pressedAction = null;
        renderSnapshot(msg);
        return;
      }
      case 'beat_result': {
        if (msg.damage > 0) {
          vibrate(200);
          showToast(`OUCH! Team took -1 heart (${msg.action.toUpperCase()})`);
        } else if (msg.chaos) {
          vibrate([40, 30, 40]);
          showToast(`CHAOS TIE-BREAK: ${msg.action.toUpperCase()}`);
        } else if (msg.scoreDelta >= 10) {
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
        if (msg.code === 'BAD_CODE' || msg.code === 'BAD_NICK' || msg.code === 'ROOM_FULL') {
          saveStoredSession(null);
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

joinForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const code = inputCode.value.trim().toUpperCase();
  const nick = inputNick.value.trim();
  joinError.classList.add('hidden');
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
    if (
      !latestSnap ||
      (latestSnap.phase !== 'act1' && latestSnap.phase !== 'act2' && latestSnap.phase !== 'act3') ||
      latestSnap.paused ||
      !latestSnap.alive ||
      latestSnap.isFreeGhost
    ) {
      return;
    }
    const now = performance.now();
    if (latestSnap.distrustRemainingMs > 0 && now - lastVoteSentAt < DISTRUST_VOTE_DELAY_MS) {
      showToast('Distrust active — voting slowed!');
      return;
    }
    const action = btn.dataset.action as ActionType;
    if (action === 'dash' && latestSnap.dashCharges <= 0) return;

    lastVoteSentAt = now;
    pressedAction = action;
    for (const b of actionButtons) {
      b.classList.toggle('pressed', b === btn);
    }
    socket.send({
      t: 'vote',
      beat: latestSnap.beat,
      action,
      double: wantDouble,
    });
  });
}

btnAuditSkip.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  if (!latestSnap?.activeAudit) return;
  socket.send({ t: 'audit_vote', auditId: latestSnap.activeAudit.auditId, targetId: null });
});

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
    const hazard = btn.dataset.hazard as BaseHazardKind;
    socket.send({ t: 'haunt', lane: selectedHauntLane, hazard });
  });
}

window.setInterval(() => {
  if (!views.audit.classList.contains('hidden') && auditEndsAtLocal > 0) {
    const secs = Math.max(0, Math.ceil((auditEndsAtLocal - (Date.now() + auditClockOffsetMs)) / 1000));
    auditCountdown.textContent = `${secs}s`;
  }
}, 250);

btnDouble.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  if (!latestSnap || (latestSnap.chips === 0 && !wantDouble)) return;
  wantDouble = !wantDouble;
  btnDouble.classList.toggle('active', wantDouble);
  if (latestSnap.myVote) {
    socket.send({
      t: 'vote',
      beat: latestSnap.beat,
      action: latestSnap.myVote,
      double: wantDouble,
    });
  }
});

btnNewMatch.addEventListener('click', () => {
  saveStoredSession(null);
  socket.disconnect();
  showView('join');
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && activeSession) {
    void requestWakeLock();
  }
});
