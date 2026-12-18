import path from 'node:path';
import { LocalBotManager } from './net/botSpawner.js';
import { printTerminalQr } from './net/lan.js';
import { startGameServer } from './net/server.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const useLan = args.includes('--lan');
  const resume = args.includes('--resume');
  const botManager = new LocalBotManager();

  const running = await startGameServer({
    useLan,
    resumePath: resume ? path.resolve(process.cwd(), 'snapshot.json') : undefined,
    spawnBotSwarm: (count, port, roomCode, preferredTeam) =>
      botManager.spawn(count, port, roomCode, preferredTeam),
  });

  const baseUrl = running.joinUrl.split('/?')[0] ?? `http://localhost:${running.port}`;
  console.log('\n=== LANE WARS: AFTERLIFE SERVER ===');
  console.log(`Room Code : ${running.roomCode}`);
  console.log(`Phone URL : ${running.joinUrl}`);
  console.log(`Projector : ${baseUrl}/projector`);
  console.log(`Host Panel: ${baseUrl}/host?key=${running.hostKey}`);
  await printTerminalQr(running.joinUrl);

  const shutdown = async () => {
    botManager.closeAll();
    await running.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

void main();
