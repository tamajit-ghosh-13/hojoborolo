import type { EndMessage, PhaseKind } from '@lane-wars/shared';

type EndTrack = 'jackpot' | 'ki_kore' | 'funny_laugh';

/**
 * Phone-only meme audio manager:
 * 1. `huss_huss.mp3` loops as background music while the match is active (never on projector).
 * 2. `faah.mp3` blasts once the moment the player dies and becomes a Ghost.
 * 3. `funny_laugh.mp3` plays after the game ends for players NOT on the leaderboard.
 * 4. `ki_kore.mp3` plays after the game ends for players ranked 4..rest on the leaderboard.
 * 5. `jackpot.mp3` plays after the game ends for podium winners ranked 1..3.
 */
export class PhoneAudioManager {
  private readonly bgm: HTMLAudioElement;
  private readonly faah: HTMLAudioElement;
  private readonly endTracks: Record<EndTrack, HTMLAudioElement>;

  private unlocked = false;
  private muted = false;
  private bgmWanted = false;
  private bgmPaused = false;
  private activeEndTrack: EndTrack | null = null;
  private duckTimer: number | null = null;

  constructor() {
    this.bgm = this.makeTrack('/audio/huss_huss.mp3', true, 0.42);
    this.faah = this.makeTrack('/audio/faah.mp3', false, 0.96);
    this.endTracks = {
      funny_laugh: this.makeTrack('/audio/funny_laugh.mp3', false, 0.9),
      ki_kore: this.makeTrack('/audio/ki_kore.mp3', false, 0.92),
      jackpot: this.makeTrack('/audio/jackpot.mp3', false, 0.92),
    };
  }

  private makeTrack(src: string, loop: boolean, volume: number): HTMLAudioElement {
    const a = new Audio(src);
    a.loop = loop;
    a.preload = 'auto';
    a.volume = volume;
    return a;
  }

  /**
   * Must be called inside a user gesture (e.g. Join tap / pointerdown) so iOS/Android
   * permit subsequent server-triggered audio playback (match start, death, end).
   */
  unlock(): void {
    if (this.unlocked) {
      // Retry BGM in case a match was already active when the user tapped.
      this.syncBgm();
      return;
    }
    this.unlocked = true;

    const all = [this.bgm, this.faah, ...Object.values(this.endTracks)];
    for (const audio of all) {
      const prevMuted = audio.muted;
      audio.muted = true;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = this.muted ? true : prevMuted;
          if (audio === this.bgm) this.syncBgm();
        }).catch(() => {
          audio.muted = this.muted ? true : prevMuted;
        });
      } else {
        audio.muted = this.muted ? true : prevMuted;
      }
    }
    this.syncBgm();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    const all = [this.bgm, this.faah, ...Object.values(this.endTracks)];
    for (const a of all) a.muted = next;
    if (next) {
      this.bgm.pause();
    } else {
      this.syncBgm();
    }
  }

  updatePhase(phase: PhaseKind, paused: boolean): void {
    const isActive = phase === 'act1' || phase === 'act2' || phase === 'act3';
    this.bgmWanted = isActive;
    this.bgmPaused = paused;

    if (phase === 'lobby') {
      this.stopEndTracks();
      this.bgm.pause();
      this.bgm.currentTime = 0;
      return;
    }

    if (isActive) {
      this.stopEndTracks();
    }

    this.syncBgm();
  }

  private syncBgm(): void {
    if (!this.bgmWanted || this.bgmPaused || this.muted) {
      this.bgm.pause();
      return;
    }
    if (this.bgm.paused) {
      this.bgm.muted = false;
      const p = this.bgm.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Will start automatically on the next user tap via unlock().
        });
      }
    }
  }

  playDeathFaah(): void {
    if (this.muted) return;

    // Briefly duck BGM so "FAAAH!" hits hard, then bring Huss Huss back up!
    if (this.duckTimer !== null) window.clearTimeout(this.duckTimer);
    this.bgm.volume = 0.14;
    this.faah.muted = false;
    this.faah.currentTime = 0;
    const p = this.faah.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Ignore if autoplay blocked until next interaction.
      });
    }
    this.duckTimer = window.setTimeout(() => {
      this.bgm.volume = 0.42;
      this.duckTimer = null;
    }, 1500);
  }

  playEndResult(end: EndMessage): void {
    this.bgmWanted = false;
    if (this.duckTimer !== null) {
      window.clearTimeout(this.duckTimer);
      this.duckTimer = null;
    }
    this.bgm.pause();
    this.bgm.currentTime = 0;
    this.bgm.volume = 0.42;

    this.stopEndTracks();

    let track: EndTrack;
    if (end.rank >= 1 && end.rank <= 3) {
      track = 'jackpot';
    } else if (end.rank <= end.leaderboard.length) {
      track = 'ki_kore';
    } else {
      track = 'funny_laugh';
    }

    this.activeEndTrack = track;
    if (this.muted) return;

    const audio = this.endTracks[track];
    audio.muted = false;
    audio.currentTime = 0;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Ignore autoplay rejection; next user tap retries.
      });
    }
  }

  private stopEndTracks(): void {
    for (const a of Object.values(this.endTracks)) {
      a.pause();
      a.currentTime = 0;
    }
    this.activeEndTrack = null;
  }

  retryActiveEnd(): void {
    if (!this.activeEndTrack || this.muted) return;
    const audio = this.endTracks[this.activeEndTrack];
    if (audio.paused && audio.currentTime < 0.2) {
      audio.play().catch(() => {});
    }
  }

  stopAll(): void {
    this.bgmWanted = false;
    if (this.duckTimer !== null) {
      window.clearTimeout(this.duckTimer);
      this.duckTimer = null;
    }
    this.bgm.pause();
    this.bgm.currentTime = 0;
    this.faah.pause();
    this.faah.currentTime = 0;
    this.stopEndTracks();
  }
}
