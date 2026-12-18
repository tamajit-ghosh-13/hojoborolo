import os from 'node:os';
import QRCode from 'qrcode';

const VIRTUAL_IFACE_RE = /^(utun|tun|tap|docker|veth|br-|bridge|vmnet|vboxnet|awdl|llw|tailscale)/i;

function isPrivateLanIpv4(addr: string): boolean {
  return (
    addr.startsWith('192.168.') ||
    addr.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(addr)
  );
}

/**
 * Picks the primary non-internal IPv4 LAN address for QR code generation,
 * preferring physical Wi-Fi/Ethernet RFC1918 interfaces over VPN/virtual bridges.
 */
export function detectLanIp(): string {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ address: string; score: number }> = [];

  for (const name of Object.keys(interfaces)) {
    const entries = interfaces[name];
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      let score = 0;
      if (!VIRTUAL_IFACE_RE.test(name)) score += 100;
      if (isPrivateLanIpv4(entry.address)) score += 50;
      if (/^(en|wlan|wl|eth)/i.test(name)) score += 20;
      if (entry.address.startsWith('192.168.')) score += 10;
      candidates.push({ address: entry.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? '127.0.0.1';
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
