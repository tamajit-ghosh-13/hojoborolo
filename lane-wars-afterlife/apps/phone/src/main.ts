import {
  TEAM_META,
  type ActionType,
  type EndMessage,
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
const windowTitle = el<HTMLElement>('window-title');
const beatTimer = el<HTMLElement>('beat-timer');
const windowBody = el<HTMLElement>('window-body');
const dashLabel = el<HTMLElement>('dash-label');
const btnDouble = el<HTMLButtonElement>('btn-double');
const doubleLabel = el<HTMLElement>('double-label');
const resultScore = el<HTMLElement>('result-score');
const resultRank = el<HTMLElement>('result-rank');
const resultRole = el<HTMLElement>('result-role');
const resultAwards = el<HTMLElement>('result-awards');
const btnNewMatch = el<HTMLButtonElement>('btn-new-match');
const actionButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.act-btn'));

let latestSnap: SnapshotMessage | null = null;
let wantDouble = false;
let pressedAction: ActionType | null = null;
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

function renderSnapshot(snap: SnapshotMessage): void {
  latestSnap = snap;
  if (snap.phase === 'lobby') {
    showView('lobby');
    renderTeamBadge(lobbyTeamBadge, snap.team);
    lobbyCount.textContent = `${snap.playerCount} players in room — watch the projector`;
    return;
  }

  if (snap.phase === 'epilogue') {
    return;
  }

  showView('runner');
  renderTeamBadge(runnerTeamBadge, snap.team);
  runnerHearts.textContent = '♥'.repeat(snap.hearts) + '♡'.repeat(Math.max(0, snap.maxHearts - snap.hearts));
  runnerScore.textContent = `${snap.score} pts`;
  beatTimer.textContent = snap.paused ? 'PAUSED' : `Beat ${snap.beat}`;
  dashLabel.textContent = `Dash charges: ${snap.dashCharges}`;
  defectorPill.classList.toggle('hidden', snap.role !== 'defector');

  if (!snap.alive) {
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

  const chosen = snap.myVote ?? pressedAction;
  for (const btn of actionButtons) {
    const act = btn.dataset.action as ActionType;
    btn.disabled = !snap.alive || snap.paused || (act === 'dash' && snap.dashCharges <= 0);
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
        lobbyName.textContent = msg.displayName;
        saveStoredSession({
          token: msg.token,
          roomCode: msg.roomCode,
          nick: msg.displayName,
        });
        void requestWakeLock();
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
        } else if (msg.scoreDelta > 0) {
          showToast(`+${msg.scoreDelta} pts`);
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
    if (!latestSnap || latestSnap.phase !== 'act1' || latestSnap.paused || !latestSnap.alive) return;
    const action = btn.dataset.action as ActionType;
    if (action === 'dash' && latestSnap.dashCharges <= 0) return;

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
