import { TEAM_META, type HostCommand, type HostStateMessage } from '@lane-wars/shared';

const hostMeta = document.getElementById('host-meta') as HTMLElement;
const hostStats = document.getElementById('host-stats') as HTMLElement;
const keyGate = document.getElementById('key-gate') as HTMLElement;
const keyForm = document.getElementById('key-form') as HTMLFormElement;
const inputKey = document.getElementById('input-key') as HTMLInputElement;
const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnSkip = document.getElementById('btn-skip') as HTMLButtonElement;
const btnAudit = document.getElementById('btn-audit') as HTMLButtonElement;
const btnEnd = document.getElementById('btn-end') as HTMLButtonElement;
const btnReset = document.getElementById('btn-reset') as HTMLButtonElement;
const btnBots = document.getElementById('btn-bots') as HTMLButtonElement;
const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
const btnMotion = document.getElementById('btn-motion') as HTMLButtonElement;
const runnersGrid = document.getElementById('runners-grid') as HTMLElement;
const rosterCount = document.getElementById('roster-count') as HTMLElement;
const rosterList = document.getElementById('roster-list') as HTMLElement;

let ws: WebSocket | null = null;
let latestState: HostStateMessage | null = null;
let hostKey = new URLSearchParams(window.location.search).get('key') ?? '';

function sendCmd(cmd: HostCommand): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(cmd));
  }
}

function renderHostState(state: HostStateMessage): void {
  latestState = state;
  hostMeta.textContent = `Room ${state.roomCode} • Phase: ${state.phase.toUpperCase()} • Beat ${state.beat} • Join URL: ${state.joinUrl}`;
  hostStats.textContent = `Connected: ${state.connectedCount}/${state.playerCount} (${state.botCount} bots) • Tick p95: ${state.tickMsP95} ms`;

  btnStart.disabled = state.phase !== 'lobby';
  btnPause.disabled = state.phase === 'lobby' || state.phase === 'epilogue';
  btnPause.textContent = state.paused ? 'Resume' : 'Pause';
  btnSkip.disabled = state.phase === 'lobby' || state.phase === 'epilogue';
  btnAudit.disabled = state.phase !== 'act1' && state.phase !== 'act2' && state.phase !== 'act3';
  btnEnd.disabled = state.phase === 'epilogue';
  btnReset.disabled = state.phase === 'lobby';
  btnMute.textContent = `Mute: ${state.mute ? 'ON' : 'OFF'}`;
  btnMotion.textContent = `Reduce Motion: ${state.reduceMotion ? 'ON' : 'OFF'}`;

  runnersGrid.replaceChildren();
  for (const runner of state.runners) {
    const card = document.createElement('div');
    card.className = 'runner-card';
    card.style.borderLeft = `4px solid ${TEAM_META[runner.team].color}`;
    card.textContent = `${TEAM_META[runner.team].label}: ${runner.hearts}/${runner.maxHearts} ♥ | Dash ${runner.dashCharges} | ${runner.alive ? runner.state : 'DEAD'}`;
    runnersGrid.appendChild(card);
  }

  rosterCount.textContent = String(state.players.length);
  rosterList.replaceChildren();
  for (const p of state.players) {
    const row = document.createElement('div');
    row.className = 'roster-row';

    const nameEl = document.createElement('span');
    nameEl.textContent = `${p.displayName}${p.isBot ? ' [BOT]' : ''}${p.connected ? '' : ' (offline)'}`;
    const teamEl = document.createElement('span');
    teamEl.textContent = TEAM_META[p.team].label;
    const roleEl = document.createElement('span');
    roleEl.textContent = `${p.role}${p.wasGlitched ? ' (glitched)' : ''}`;
    const winEl = document.createElement('span');
    winEl.textContent = p.windowKind;
    const scoreEl = document.createElement('span');
    scoreEl.textContent = `${p.score} pts`;

    const kickBtn = document.createElement('button');
    kickBtn.type = 'button';
    kickBtn.textContent = 'Kick';
    kickBtn.addEventListener('click', () => {
      sendCmd({ t: 'host_cmd', cmd: 'kick', playerId: p.playerId });
    });

    row.append(nameEl, teamEl, roleEl, winEl, scoreEl, kickBtn);
    rosterList.appendChild(row);
  }
}

function connectHost(key: string): void {
  if (!key) {
    keyGate.classList.remove('hidden');
    hostMeta.textContent = 'Enter host key to connect';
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
    hostMeta.textContent = 'Disconnected — check host key or server status';
    keyGate.classList.remove('hidden');
  });
}

keyForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  hostKey = inputKey.value.trim();
  connectHost(hostKey);
});

btnStart.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'start' }));
btnPause.addEventListener('click', () => {
  sendCmd({ t: 'host_cmd', cmd: latestState?.paused ? 'resume' : 'pause' });
});
btnSkip.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'skip_act' }));
btnAudit.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'force_audit' }));
btnEnd.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'end' }));
btnReset.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'reset' }));
btnBots.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'add_bots', count: 10 }));
btnMute.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'mute' }));
btnMotion.addEventListener('click', () => sendCmd({ t: 'host_cmd', cmd: 'reduce_motion' }));

connectHost(hostKey);
