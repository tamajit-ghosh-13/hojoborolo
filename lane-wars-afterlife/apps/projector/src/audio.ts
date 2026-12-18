/**
 * Lightweight Web Audio synthesizer for projector cues (no external asset files).
 */
export class SoundEffects {
  private ctx: AudioContext | null = null;
  public muted = false;

  unlock(): void {
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  playTone(freq: number, durationMs: number, type: OscillatorType = 'triangle', gainPeak = 0.15): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000 + 0.02);
  }

  playHit(): void {
    this.playTone(110, 260, 'sawtooth', 0.22);
  }

  playChaos(): void {
    this.playTone(520, 140, 'square', 0.12);
    setTimeout(() => this.playTone(680, 160, 'square', 0.12), 90);
  }

  playBeat(): void {
    this.playTone(260, 70, 'sine', 0.06);
  }

  playReveal(): void {
    this.playTone(330, 180, 'triangle', 0.16);
    setTimeout(() => this.playTone(440, 200, 'triangle', 0.16), 140);
    setTimeout(() => this.playTone(660, 320, 'triangle', 0.18), 280);
  }

  playAuditOpen(): void {
    this.playTone(480, 120, 'sawtooth', 0.14);
    setTimeout(() => this.playTone(620, 180, 'sawtooth', 0.14), 120);
  }

  playCombo(): void {
    this.playTone(220, 150, 'sawtooth', 0.2);
    setTimeout(() => this.playTone(440, 220, 'square', 0.18), 110);
  }

  playRevival(): void {
    this.playTone(392, 160, 'triangle', 0.18);
    setTimeout(() => this.playTone(523, 240, 'triangle', 0.2), 140);
  }
}
