import {
  TEAM_META,
  type ActionType,
  type IncomingGhostHazard,
  type TeamId,
  type UpcomingObstacle,
} from '@lane-wars/shared';

export interface RunnerCanvasState {
  team: TeamId;
  beat: number;
  beatProgress: number;
  serverTime: number;
  paused: boolean;
  alive: boolean;
  obstacles: UpcomingObstacle[];
  ghostHazards: IncomingGhostHazard[];
  optimisticAction: ActionType;
  actionUntilPerf: number;
  hitFlashUntilPerf: number;
  dizzyUntilPerf?: number;
}

/**
 * Renders a smooth 60 fps 2.5D behind-the-runner Haunted Carnival track on the phone.
 * Deterministic road positions match the server seed; local taps/swipes animate instantly.
 */
export class FirstPersonRunnerCanvas {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private rafId: number | null = null;
  private state: RunnerCanvasState | null = null;
  private lastServerUpdatePerf = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable');
    this.ctx = ctx;
  }

  update(next: RunnerCanvasState): void {
    const prevHit = this.state?.hitFlashUntilPerf ?? 0;
    const prevActionUntil = this.state?.actionUntilPerf ?? 0;
    const prevAction = this.state?.optimisticAction ?? next.optimisticAction;
    const keepOptimistic = performance.now() < prevActionUntil;
    this.state = {
      ...next,
      optimisticAction: keepOptimistic ? prevAction : next.optimisticAction,
      actionUntilPerf: keepOptimistic ? prevActionUntil : next.actionUntilPerf,
      hitFlashUntilPerf: Math.max(prevHit, next.hitFlashUntilPerf),
    };
    this.lastServerUpdatePerf = performance.now();
  }

  triggerLocalAction(action: ActionType): void {
    if (!this.state) return;
    this.state.optimisticAction = action;
    this.state.actionUntilPerf = performance.now() + 750;
  }

  triggerHitFlash(): void {
    if (!this.state) return;
    this.state.hitFlashUntilPerf = performance.now() + 340;
  }

  start(): void {
    if (this.rafId !== null) return;
    const loop = (now: number) => {
      this.draw(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private project(t: number, w: number, h: number): { y: number; halfW: number; scale: number } {
    const clamped = Math.max(0, Math.min(1.1, t));
    const horizonY = h * 0.24;
    const bottomY = h * 0.98;
    const persp = Math.pow(clamped, 1.5);
    const y = horizonY + (bottomY - horizonY) * persp;
    const minHalf = w * 0.14;
    const maxHalf = w * 0.46;
    const halfW = minHalf + (maxHalf - minHalf) * persp;
    return { y, halfW, scale: halfW / maxHalf };
  }

  private draw(nowPerf: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(200, Math.floor(rect.width));
    const cssH = Math.max(180, Math.floor(rect.height));
    if (this.canvas.width !== Math.floor(cssW * dpr) || this.canvas.height !== Math.floor(cssH * dpr)) {
      this.canvas.width = Math.floor(cssW * dpr);
      this.canvas.height = Math.floor(cssH * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Hit shake
    if (this.state && nowPerf < this.state.hitFlashUntilPerf) {
      const mag = 8 * ((this.state.hitFlashUntilPerf - nowPerf) / 340);
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // Twilight carnival sky
    const sky = ctx.createLinearGradient(0, 0, 0, cssH);
    sky.addColorStop(0, '#0f0a21');
    sky.addColorStop(0.28, '#2b1652');
    sky.addColorStop(0.65, '#1e133b');
    sky.addColorStop(1, '#110924');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, cssW, cssH);

    // Glowing moon & horizon mist
    ctx.fillStyle = 'rgba(254, 243, 199, 0.85)';
    ctx.beginPath();
    ctx.arc(cssW * 0.78, cssH * 0.13, Math.min(26, cssW * 0.06), 0, Math.PI * 2);
    ctx.fill();

    const mist = ctx.createRadialGradient(cssW / 2, cssH * 0.25, 10, cssW / 2, cssH * 0.25, cssW * 0.55);
    mist.addColorStop(0, 'rgba(168, 85, 247, 0.45)');
    mist.addColorStop(1, 'rgba(17, 9, 36, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, cssW, cssH * 0.55);

    const state = this.state;
    const teamColor = state ? TEAM_META[state.team].color : '#ffd166';
    const cx = cssW / 2;
    const dtSec = state && !state.paused ? Math.min(1.1, (nowPerf - this.lastServerUpdatePerf) / 1000) : 0;
    const beatFrac = state ? (state.beatProgress + (dtSec * 1000) / 1200) : 0;
    const runnerT = 0.83;

    // 2.5D Boardwalk fill
    const topP = this.project(0, cssW, cssH);
    const botP = this.project(1, cssW, cssH);
    ctx.fillStyle =
      state?.team === 'red' ? '#3a1a32' : state?.team === 'blue' ? '#1c2a52' : '#173a32';
    ctx.beginPath();
    ctx.moveTo(cx - topP.halfW, topP.y);
    ctx.lineTo(cx + topP.halfW, topP.y);
    ctx.lineTo(cx + botP.halfW, botP.y);
    ctx.lineTo(cx - botP.halfW, botP.y);
    ctx.closePath();
    ctx.fill();

    // Scrolling wooden planks
    const scrollPhase = ((state?.beat ?? 0) + beatFrac) * 1.4;
    const frac = scrollPhase % 1;
    for (let k = 0; k < 12; k += 1) {
      const t = (k + frac) / 12;
      const p = this.project(t, cssW, cssH);
      ctx.strokeStyle = `rgba(255, 224, 178, ${0.1 + t * 0.16})`;
      ctx.lineWidth = Math.max(1, 2.5 * p.scale);
      ctx.beginPath();
      ctx.moveTo(cx - p.halfW, p.y);
      ctx.lineTo(cx + p.halfW, p.y);
      ctx.stroke();
    }

    // Metallic rails & team-colored outer borders
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 2;
    for (const off of [-0.42, 0.42]) {
      ctx.beginPath();
      ctx.moveTo(cx + topP.halfW * off, topP.y);
      ctx.lineTo(cx + botP.halfW * off, botP.y);
      ctx.stroke();
    }

    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - topP.halfW, topP.y);
    ctx.lineTo(cx - botP.halfW, botP.y);
    ctx.moveTo(cx + topP.halfW, topP.y);
    ctx.lineTo(cx + botP.halfW, botP.y);
    ctx.stroke();

    // Approaching road obstacles (painter sorted far -> near)
    if (state) {
      const items = [...state.obstacles]
        .map((o) => ({ o, ahead: o.beatOffset - (beatFrac - state.beatProgress) }))
        .filter((x) => x.ahead >= -0.15 && x.ahead <= 3.1)
        .sort((a, b) => b.ahead - a.ahead);

      for (const { o, ahead } of items) {
        const t = runnerT - ahead * 0.26;
        if (t <= 0.02) continue;
        const p = this.project(t, cssW, cssH);
        const w = p.halfW * 1.48;

        if (o.obstacle === 'barrier_jump') {
          const h = Math.max(18, 42 * p.scale);
          ctx.fillStyle = '#4c1d95';
          ctx.strokeStyle = '#e879f9';
          ctx.lineWidth = Math.max(2, 3 * p.scale);
          ctx.beginPath();
          ctx.roundRect(cx - w / 2, p.y - h, w, h, 8);
          ctx.fill();
          ctx.stroke();
          if (p.scale > 0.35) {
            ctx.fillStyle = '#fff8e7';
            ctx.font = `900 ${Math.round(18 * p.scale)}px system-ui`;
            ctx.textAlign = 'center';
            ctx.fillText('JUMP ▲', cx, p.y - h * 0.32);
          }
        } else if (o.obstacle === 'overhead_slide') {
          const barH = Math.max(16, 36 * p.scale);
          const lift = Math.max(16, 32 * p.scale);
          ctx.fillStyle = '#6d28d9';
          ctx.fillRect(cx - w / 2, p.y - lift - barH, Math.max(4, 10 * p.scale), lift + barH);
          ctx.fillRect(cx + w / 2 - Math.max(4, 10 * p.scale), p.y - lift - barH, Math.max(4, 10 * p.scale), lift + barH);
          ctx.fillStyle = '#1e1b4b';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = Math.max(2, 3 * p.scale);
          ctx.beginPath();
          ctx.roundRect(cx - w / 2, p.y - lift - barH, w, barH, 8);
          ctx.fill();
          ctx.stroke();
          if (p.scale > 0.35) {
            ctx.fillStyle = '#f8fafc';
            ctx.font = `900 ${Math.round(18 * p.scale)}px system-ui`;
            ctx.textAlign = 'center';
            ctx.fillText('SLIDE ▼', cx, p.y - lift - barH * 0.28);
          }
        } else {
          // Coin line
          const r = Math.max(7, 15 * p.scale);
          for (const ox of [-r * 2.2, 0, r * 2.2]) {
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.arc(cx + ox, p.y - r * 1.4, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#fffbeb';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
      }

      // Incoming Ghost hazard telegraph warning strip
      for (let i = 0; i < Math.min(2, state.ghostHazards.length); i += 1) {
        const haz = state.ghostHazards[i]!;
        const p = this.project(0.45 + i * 0.14, cssW, cssH);
        ctx.fillStyle = haz.isCombo ? 'rgba(239, 68, 68, 0.85)' : 'rgba(168, 85, 247, 0.82)';
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2.5;
        const bw = Math.min(cssW * 0.72, 220);
        ctx.beginPath();
        ctx.roundRect(cx - bw / 2, p.y - 24, bw, 36, 10);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff8e7';
        ctx.font = '900 15px system-ui';
        ctx.textAlign = 'center';
        const label = haz.isCombo ? '⚠ TRAM RUSH! JUMP!' : `👻 ${haz.hazard.replace('_', ' ').toUpperCase()}!`;
        ctx.fillText(label, cx, p.y);
      }

      // Player avatar seen from behind (first-person arcade view)
      const rp = this.project(runnerT, cssW, cssH);
      const act = nowPerf < state.actionUntilPerf ? state.optimisticAction : 'hold';
      const jumpLift = act === 'jump' ? 42 : act === 'dash' ? 14 : 0;
      const slideSquash = act === 'slide' ? 0.62 : 1;
      const bob = !state.paused && act === 'hold' ? Math.abs(Math.sin(nowPerf * 0.014)) * 6 : 0;

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.ellipse(cx, rp.y + 4, jumpLift > 10 ? 22 : 30, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Speed streaks on dash
      if (act === 'dash') {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - 26, rp.y - 50);
        ctx.lineTo(cx - 38, rp.y + 12);
        ctx.moveTo(cx + 26, rp.y - 50);
        ctx.lineTo(cx + 38, rp.y + 12);
        ctx.stroke();
      }

      // Character silhouette
      const bodyW = act === 'slide' ? 58 : 44;
      const bodyH = 54 * slideSquash;
      const bodyY = rp.y - bodyH - jumpLift - bob;
      ctx.fillStyle = teamColor;
      ctx.strokeStyle = '#fff8e7';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(cx - bodyW / 2, bodyY, bodyW, bodyH, 14);
      ctx.fill();
      ctx.stroke();

      // Head / carnival crest
      ctx.fillStyle = '#1f1638';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, bodyY - 12, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Red flash overlay on hit
      if (nowPerf < state.hitFlashUntilPerf) {
        const a = Math.max(0, (state.hitFlashUntilPerf - nowPerf) / 340) * 0.42;
        ctx.fillStyle = `rgba(255, 77, 90, ${a})`;
        ctx.fillRect(0, 0, cssW, cssH);
      }
    }

    ctx.restore();
  }
}
