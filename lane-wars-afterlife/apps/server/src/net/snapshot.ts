import fs from 'node:fs/promises';
import type { PlayerState, RoomState } from '../engine/phases.js';

interface SerializedSnapshotFile {
  version: 2;
  savedAt: number;
  tokenSecret?: string;
  state: Omit<RoomState, 'players'> & {
    players: Array<[string, PlayerState]>;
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
    version: 2,
    savedAt: Date.now(),
    tokenSecret,
    state: {
      ...state,
      players: Array.from(state.players.entries()),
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
    if (parsed.version !== 2 || !parsed.state) return null;
    const players = new Map<string, PlayerState>();
    for (const [id, player] of parsed.state.players) {
      players.set(id, { ...player, connected: false });
    }
    return {
      tokenSecret: parsed.tokenSecret,
      state: {
        ...parsed.state,
        players,
      },
    };
  } catch {
    return null;
  }
}
