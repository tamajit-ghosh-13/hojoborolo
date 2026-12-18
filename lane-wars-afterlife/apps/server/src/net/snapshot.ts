import fs from 'node:fs/promises';
import type { ActiveAuditState } from '../engine/audit.js';
import type { PlayerState, RoomState } from '../engine/phases.js';

interface SerializedAuditState extends Omit<ActiveAuditState, 'votes'> {
  votes: Array<[string, string | null]>;
}

interface SerializedSnapshotFile {
  version: 1;
  savedAt: number;
  tokenSecret?: string;
  state: Omit<RoomState, 'players' | 'activeAudit'> & {
    players: Array<[string, PlayerState]>;
    activeAudit: SerializedAuditState | null;
  };
}

export interface LoadedSnapshot {
  state: RoomState;
  tokenSecret?: string;
}

export async function saveRoomSnapshot(
  filePath: string,
  state: RoomState,
  tokenSecret?: string,
): Promise<void> {
  const payload: SerializedSnapshotFile = {
    version: 1,
    savedAt: Date.now(),
    tokenSecret,
    state: {
      ...state,
      players: Array.from(state.players.entries()),
      activeAudit: state.activeAudit
        ? {
            ...state.activeAudit,
            votes: Array.from(state.activeAudit.votes.entries()),
          }
        : null,
    },
  };
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(payload), 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function loadRoomSnapshot(filePath: string): Promise<LoadedSnapshot | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as SerializedSnapshotFile;
    if (parsed.version !== 1 || !parsed.state) return null;
    const players = new Map<string, PlayerState>();
    for (const [id, player] of parsed.state.players) {
      players.set(id, { ...player, connected: false });
    }
    const rawAudit = parsed.state.activeAudit;
    const activeAudit: ActiveAuditState | null = rawAudit
      ? {
          ...rawAudit,
          votes: new Map(Array.isArray(rawAudit.votes) ? rawAudit.votes : []),
        }
      : null;

    return {
      tokenSecret: parsed.tokenSecret,
      state: {
        ...parsed.state,
        players,
        activeAudit,
      },
    };
  } catch {
    return null;
  }
}
