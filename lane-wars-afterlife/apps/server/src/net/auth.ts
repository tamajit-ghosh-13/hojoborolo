import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * In-memory HMAC-SHA256 session token signer and verifier.
 * Tokens bind playerId + roomCode so reconnects restore the exact seat.
 */
export class TokenAuthority {
  private readonly secret: Buffer;

  constructor(secret?: string) {
    if (secret) {
      const decoded = Buffer.from(secret, 'base64url');
      this.secret = decoded.length >= 16 ? decoded : Buffer.from(secret, 'utf8');
    } else {
      this.secret = randomBytes(32);
    }
  }

  exportSecret(): string {
    return this.secret.toString('base64url');
  }

  sign(playerId: string, roomCode: string): string {
    const payload = `${playerId}.${roomCode}`;
    const sig = createHmac('sha256', this.secret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  verify(token: string, expectedRoomCode: string): { playerId: string } | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [playerId, roomCode, sig] = parts;
    if (!playerId || !roomCode || !sig || roomCode !== expectedRoomCode) {
      return null;
    }
    const expectedSig = createHmac('sha256', this.secret)
      .update(`${playerId}.${roomCode}`)
      .digest('base64url');

    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return null;
    }
    return { playerId };
  }
}

export function generateHostKey(): string {
  return randomBytes(8).toString('hex');
}
