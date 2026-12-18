import os from 'node:os';
import QRCode from 'qrcode';

/**
 * Picks the primary non-internal IPv4 LAN address for QR code generation.
 */
export function detectLanIp(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const entries = interfaces[name];
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        return entry.address;
      }
    }
  }
  return '127.0.0.1';
}

export function resolveJoinUrl(port: number, roomCode: string, useLan: boolean): string {
  const publicUrl = process.env.PUBLIC_URL?.trim();
  const base = publicUrl
    ? publicUrl.replace(/\/+$/, '')
    : `http://${useLan ? detectLanIp() : 'localhost'}:${port}`;
  return `${base}/?code=${encodeURIComponent(roomCode)}`;
}

export async function renderQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: 'svg', margin: 1, width: 220 });
}

export async function printTerminalQr(url: string): Promise<void> {
  const art = await QRCode.toString(url, { type: 'terminal', small: true });
  console.log(art);
}
