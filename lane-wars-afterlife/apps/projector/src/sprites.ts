import { TEAM_META, type ObstacleKind, type TeamId } from '@lane-wars/shared';

export interface SpriteCache {
  runners: Record<TeamId, HTMLCanvasElement>;
  obstacles: Record<ObstacleKind, HTMLCanvasElement>;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  return [c, ctx];
}

/**
 * Pre-renders team runner tokens and road obstacles to offscreen canvases for 60 fps drawing.
 */
export function buildSpriteCache(): SpriteCache {
  const runners = {} as Record<TeamId, HTMLCanvasElement>;

  for (const team of ['red', 'blue', 'green'] as const) {
    const meta = TEAM_META[team];
    const [canvas, ctx] = makeCanvas(120, 120);
    ctx.fillStyle = meta.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;

    if (meta.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(60, 60, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (meta.shape === 'square') {
      ctx.fillRect(18, 18, 84, 84);
      ctx.strokeRect(18, 18, 84, 84);
    } else {
      ctx.beginPath();
      ctx.moveTo(60, 14);
      ctx.lineTo(106, 102);
      ctx.lineTo(14, 102);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    runners[team] = canvas;
  }

  const [jumpC, jumpCtx] = makeCanvas(150, 72);
  jumpCtx.fillStyle = '#ff6b35';
  jumpCtx.fillRect(6, 12, 138, 52);
  jumpCtx.strokeStyle = '#fff';
  jumpCtx.lineWidth = 4;
  jumpCtx.strokeRect(6, 12, 138, 52);
  jumpCtx.fillStyle = '#fff';
  jumpCtx.font = 'bold 26px system-ui';
  jumpCtx.textAlign = 'center';
  jumpCtx.fillText('JUMP ▲', 75, 47);

  const [slideC, slideCtx] = makeCanvas(150, 72);
  slideCtx.fillStyle = '#a855f7';
  slideCtx.fillRect(6, 8, 138, 42);
  slideCtx.strokeStyle = '#fff';
  slideCtx.lineWidth = 4;
  slideCtx.strokeRect(6, 8, 138, 42);
  slideCtx.fillStyle = '#fff';
  slideCtx.font = 'bold 26px system-ui';
  slideCtx.textAlign = 'center';
  slideCtx.fillText('SLIDE ▼', 75, 38);

  const [coinC, coinCtx] = makeCanvas(120, 72);
  coinCtx.fillStyle = '#ffd166';
  for (let i = 0; i < 3; i += 1) {
    coinCtx.beginPath();
    coinCtx.arc(28 + i * 32, 36, 13, 0, Math.PI * 2);
    coinCtx.fill();
  }

  return {
    runners,
    obstacles: {
      barrier_jump: jumpC,
      overhead_slide: slideC,
      coin_line: coinC,
    },
  };
}
