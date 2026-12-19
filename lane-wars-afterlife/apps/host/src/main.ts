import { TEAM_META, TEAM_ORDER, type HostCommand, type HostStateMessage } from '@lane-wars/shared';

type RosterFilter = 'all' | 'alive' | 'ghost' | 'human' | 'bot';

const phasePill = document.getElementById('phase-pill') as HTMLElement;
const beatPill = document.getElementById('beat-pill') as HTMLElement;
const connPill = document.getElementById('conn-pill') as HTMLElement;
const tickPill = document.getElementById('tick-pill') as HTMLElement;
const hostRoomCode = document.getElementById('host-room-code') as HTMLElement;
const hostQr = document.getElementById('host-qr') as HTMLImageElement;
const btnExpandQr = document.getElementById('btn-expand-qr') as HTMLButtonElement;
const btnCopyUrl = document.getElementById('btn-copy-url') as HTMLButtonElement;
const qrModal = document.getElementById('qr-modal') as HTMLElement;
const modalQr = document.getElementById('modal-qr') as HTMLImageElement;
const modalRoomCode = document.getElementById('modal-room-code') as HTMLElement;
const modalJoinUrl = document.getElementById('modal-join-url') as HTMLElement;
const btnModalClose = document.getElementById('btn-modal-close') as HTMLButtonElement;
const btnModalCopy = document.getElementById('btn-modal-copy') as HTMLButtonElement;
const btnModalNewRoom = document.getElementById('btn-modal-new-room') as HTMLButtonElement;
const lanesSummary = document.getElementById('lanes-summary') as HTMLElement;
const keyGate = document.getElementById('key-gate') as HTMLElement;
const keyForm = document.getElementById('key-form') as HTMLFormElement;
const inputKey = document.getElementById('input-key') as HTMLInputElement;
const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnSkip = document.getElementById('btn-skip') as HTMLButtonElement;
const btnEnd = document.getElementById('btn-end') as HTMLButtonElement;
const btnReset = document.getElementById('btn-reset') as HTMLButtonElement;
const btnNewRoom = document.getElementById('btn-new-room') as HTMLButtonElement;
const btnBalance = document.getElementById('btn-balance') as HTMLButtonElement;
const btnBots = document.getElementById('btn-bots') as HTMLButtonElement;
const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
const btnMotion = document.getElementById('btn-motion') as HTMLButtonElement;
const runnersGrid = document.getElementById('runners-grid') as HTMLElement;
const rosterCount = document.getElementById('roster-count') as HTMLElement;
const rosterSearch = document.getElementById('roster-search') as HTMLInputElement;
const filterButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.filter-btn'));
const rosterList = document.getElementById('roster-list') as HTMLElement;

let ws: WebSocket | null = null;
let latestState: HostStateMessage | null = null;
let activeFilter: RosterFilter = 'all';
let searchQuery = '';
let hostKey = new URLSearchParams(window.location.search).get('key') ?? '';
let lastRenderedRoomCode = '';

function openQrModal(): void {
  qrModal.classList.remove('hidden');
}

function closeQrModal(): void {
  qrModal.classList.add('hidden');
}

async function copyJoinUrlToButton(btn: HTMLButtonElement, idleLabel: string): Promise<void> {
  const url = latestState?.joinUrl;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    btn.textContent = 'Copied ✓';
    window.setTimeout(() => {
      btn.textContent = idleLabel;
    }, 1500);
  } catch {
    btn.textContent = url;
  }
}

function sendCmd(cmd: HostCommand): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(cmd));
  }
}

function renderRoster(state: HostStateMessage): void {
  const q = searchQuery.trim().toLowerCase();
  const filtered = state.players.filter((p) => {
    if (q && !p.displayName.toLowerCase().includes(q)) return false;
    if (activeFilter === 'alive') return p.alive;
    if (activeFilter === 'ghost') return !p.alive;
    if (activeFilter === 'human') return !p.isBot;
    if (activeFilter === 'bot') return p.isBot;
    return true;
  });

  rosterCount.textContent = `${filtered.length}${filtered.length !== state.players.length ? ` / ${state.players.length}` : ''}`;
  rosterList.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'roster-empty';
    empty.textContent =
      state.players.length === 0
        ? 'No players yet — scan the QR code or click "Add 10 Bots".'
        : 'No players match this filter.';
    rosterList.appendChild(empty);
    return;
  }

  for (const p of filtered) {
    const row = document.createElement('div');
    row.className = `roster-row${p.alive ? '' : ' is-ghost'}`;

    const nameCell = document.createElement('span');
    nameCell.className = 'r-name';
    const dot = document.createElement('span');
    dot.className = `conn-dot ${p.connected ? 'on' : 'off'}`;
    dot.title = p.connected ? 'Online' : 'Offline';
    const nameText = document.createElement('span');
    nameText.textContent = p.displayName;
    nameCell.append(dot, nameText);
    if (p.isBot) {
      const botTag = document.createElement('span');
      botTag.className = 'tag-bot';
      botTag.textContent = 'BOT';
      nameCell.appendChild(botTag);
    }

    const teamEl = document.createElement('span');
    teamEl.className = `team-pill team-${p.team}`;
    const meta = TEAM_META[p.team];
    const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';
    teamEl.textContent = `${glyph} ${meta.label.toUpperCase()}`;

    const statusEl = document.createElement('span');
    statusEl.textContent = p.alive ? `${'♥'.repeat(p.hearts)}${'♡'.repeat(Math.max(0, p.maxHearts - p.hearts))}` : '👻 GHOST';
    statusEl.style.color = p.alive ? '#ff6b77' : '#93e8ff';

    const distEl = document.createElement('span');
    distEl.textContent = `${p.distance.toFixed(0)} m`;

    const scoreEl = document.createElement('span');
    scoreEl.textContent = `${p.score} pts`;
    scoreEl.style.color = '#ffd166';

    const kickBtn = document.createElement('button');
    kickBtn.type = 'button';
    kickBtn.className = 'kick-btn';
    kickBtn.textContent = 'Kick';
    kickBtn.addEventListener('click', () => {
      sendCmd({ t: 'host_cmd', cmd: 'kick', playerId: p.playerId });
    });

    row.append(nameCell, teamEl, statusEl, distEl, scoreEl, kickBtn);
    rosterList.appendChild(row);
  }
}

function renderHostState(state: HostStateMessage): void {
  latestState = state;
  hostRoomCode.textContent = state.roomCode;
  modalRoomCode.textContent = state.roomCode;
  modalJoinUrl.textContent = state.joinUrl;
  if (state.roomCode !== lastRenderedRoomCode) {
    lastRenderedRoomCode = state.roomCode;
    const qrSrc = `/api/qr.svg?code=${encodeURIComponent(state.roomCode)}`;
    hostQr.src = qrSrc;
    modalQr.src = qrSrc;
  }

  phasePill.textContent = state.paused ? `${state.phase.toUpperCase()} • PAUSED` : state.phase.toUpperCase();
  phasePill.className = `pill ${state.paused ? 'phase-paused' : `phase-${state.phase}`}`;
  const timeText =
    typeof state.remainingMs === 'number' && state.phase !== 'lobby' && state.phase !== 'epilogue'
      ? ` • ⏱ ${Math.floor(state.remainingMs / 60000)}:${String(Math.floor((state.remainingMs % 60000) / 1000)).padStart(2, '0')}`
      : '';
  beatPill.textContent = `Beat ${state.beat}${timeText}`;
  connPill.textContent = `${state.connectedCount}/${state.playerCount} online • ${state.botCount} bots`;

  tickPill.textContent = `Tick p95: ${state.tickMsP95.toFixed(1)} ms`;
  tickPill.className = `pill ${state.tickMsP95 < 10 ? 'tick-good' : state.tickMsP95 < 25 ? 'tick-warn' : 'tick-bad'}`;

  const counts = TEAM_ORDER.map((t) => state.teams[t].totalCount);
  const maxLane = Math.max(...counts);
  const minLane = Math.min(...counts);
  const needsBalance = maxLane > 0 && minLane < maxLane && state.playerCount < 100;
  const totalAlive = TEAM_ORDER.reduce((acc, t) => acc + state.teams[t].aliveCount, 0);
  lanesSummary.textContent = `${totalAlive} alive / ${state.playerCount} total`;

  btnStart.disabled = state.phase !== 'lobby';
  btnPause.disabled = state.phase === 'lobby' || state.phase === 'epilogue';
  btnPause.textContent = state.paused ? '▶ Resume' : '⏸ Pause';
  btnSkip.disabled = state.phase === 'lobby' || state.phase === 'epilogue';
  btnEnd.disabled = state.phase === 'epilogue';
  btnReset.disabled = state.phase === 'lobby';
  btnBalance.disabled = !needsBalance;
  btnBalance.textContent = needsBalance
    ? `⚖ Balance (+${counts.reduce((acc, c) => acc + (maxLane - c), 0)} bots)`
    : '⚖ Lanes Balanced';
  btnMute.textContent = `🔊 Mute: ${state.mute ? 'ON' : 'OFF'}`;
  btnMotion.textContent = `✦ Motion: ${state.reduceMotion ? 'REDUCED' : 'ON'}`;

  runnersGrid.replaceChildren();
  for (const team of TEAM_ORDER) {
    const s = state.teams[team];
    const meta = TEAM_META[team];
    const pct = s.totalCount > 0 ? Math.round((s.aliveCount / s.totalCount) * 100) : 0;
    const glyph = meta.shape === 'circle' ? '●' : meta.shape === 'square' ? '■' : '▲';

    const card = document.createElement('div');
    card.className = 'lane-card';
    card.style.borderColor = meta.color;

    const head = document.createElement('div');
    head.className = 'lc-head';
    const title = document.createElement('span');
    title.style.color = meta.color;
    title.textContent = `${glyph} ${meta.label.toUpperCase()}`;
    const gh = document.createElement('span');
    gh.textContent = s.ghostCount > 0 ? `👻 ${s.ghostCount}` : `${s.totalCount} total`;
    gh.style.fontSize = '13px';
    gh.style.color = '#cbbbe8';
    head.append(title, gh);

    const bar = document.createElement('div');
    bar.className = 'lc-bar';
    const fill = document.createElement('div');
    fill.className = 'lc-fill';
    fill.style.width = `${pct}%`;
    fill.style.background = meta.color;
    const text = document.createElement('span');
    text.className = 'lc-bar-text';
    text.textContent = `${s.aliveCount} / ${s.totalCount} Alive (${pct}%)`;
    bar.append(fill, text);

    const foot = document.createElement('div');
    foot.className = 'lc-foot';
    const lead = document.createElement('span');
    lead.textContent = `Lead: ${s.topDistance.toFixed(0)} m`;
    const st = document.createElement('span');
    st.textContent = s.revivedOnce ? 'Revival used' : s.aliveCount === 0 && s.totalCount > 0 ? 'All Ghosts' : 'Active';
    st.style.color = s.revivedOnce ? '#2bd47d' : s.aliveCount === 0 && s.totalCount > 0 ? '#93e8ff' : '#ffd166';
    foot.append(lead, st);

    card.append(head, bar, foot);
    runnersGrid.appendChild(card);
  }

  renderRoster(state);
}

function connectHost(key: string): void {
  if (!key) {
    keyGate.classList.remove('hidden');
    connPill.textContent = 'Key required';
    return;
  }

  keyGate.classList.add('hidden');
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${window.location.host}/host?key=${encodeURIComponent(key)}`);

  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as HostStateMessage;
      if (msg.t === 'host_state') renderHostState(msg);
    } catch {
      // Ignore malformed payload.
    }
  });

  ws.addEventListener('close', () => {
    connPill.textContent = 'Disconnected';
    keyGate.classList.remove('hidden');
  });
}

keyForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  hostKey = inputKey.value.trim();
  connectHost(hostKey);
});

btnCopyUrl.addEventListener('click', () => {
  void copyJoinUrlToButton(btnCopyUrl, 'Copy Join URL');
});
btnModalCopy.addEventListener('click', () => {
  void copyJoinUrlToButton(btnModalCopy, 'Copy Join URL');
});
btnExpandQr.addEventListener('click', openQrModal);
hostQr.addEventListener('click', openQrModal);
btnModalClose.addEventListener('click', closeQrModal);
qrModal.addEventListener('click', (ev) => {
  if (ev.target === qrModal) closeQrModal();
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !qrModal.classList.contains('hidden')) {
    closeQrModal();
  }
});

rosterSearch.addEventListener('input', () => {
  searchQuery = rosterSearch.value;
  if (latestState) renderRoster(latestState);
});

for (const btn of filterButtons) {
  btn.addEventListener('click', () => {
    activeFilter = (btn.dataset.filter as RosterFilter) ?? 'all';
    for (const b of filterButtons) b.classList.toggle('active', b === btn);
    if (latestState) renderRoster(latestState);
  });
}

btnStart.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'start' }));
btnPause.addEventListener('click', () => {
  sendCmd({ t: 'host_cmd', cmd: latestState?.paused ? 'resume' : 'pause' });
});
btnSkip.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'skip_act' }));
btnEnd.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'end' }));
btnReset.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'reset' }));
btnNewRoom.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'new_room' }));
btnModalNewRoom.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'new_room' }));
btnBalance.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'balance_lanes' }));
btnBots.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'add_bots', count: 10 }));
btnMute.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'mute' }));
btnMotion.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'reduce_motion' }));

connectHost(hostKey);
