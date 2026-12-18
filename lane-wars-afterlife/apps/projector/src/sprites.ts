import { TEAM_META, type HazardKind, type ObstacleKind, type TeamId } from '@lane-wars/shared';

export interface SpriteCache {
  runners: Record<TeamId, HTMLCanvasElement>;
  obstacles: Record<ObstacleKind, HTMLCanvasElement>;
  ghostSprite: HTMLCanvasElement;
  hazardIcons: Record<HazardKind, HTMLCanvasElement>;
}

export function makeOffscreenCanvas(
  w: number,
  h: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  return [c, ctx];
}

function drawTeamCrest(
  ctx: CanvasRenderingContext2D,
  team: TeamId,
  cx: number,
  cy: number,
  r: number,
): void {
  const meta = TEAM_META[team];
  ctx.save();
  ctx.fillStyle = '#fff8e7';
  ctx.strokeStyle = meta.color;
  ctx.lineWidth = 3;
  if (meta.shape === 'circle') {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (meta.shape === 'square') {
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.strokeRect(cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 1.1);
    ctx.lineTo(cx + r * 1.05, cy + r * 0.9);
    ctx.lineTo(cx - r * 1.05, cy + r * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function buildRunnerSprite(team: TeamId): HTMLCanvasElement {
  const [c, ctx] = makeOffscreenCanvas(156, 176);
  const meta = TEAM_META[team];
  const main = meta.color;
  const dark = team === 'red' ? '#9e1c2b' : team === 'blue' ? '#1c4d9c' : '#136b41';
  const gold = '#ffd166';

  ctx.save();
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(56, 72);
  ctx.quadraticCurveTo(22, 86, 16, 120);
  ctx.quadraticCurveTo(46, 118, 66, 102);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.lineCap = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = dark;
  ctx.beginPath();
  ctx.moveTo(68, 114);
  ctx.lineTo(44, 148);
  ctx.lineTo(34, 158);
  ctx.stroke();

  ctx.strokeStyle = main;
  ctx.beginPath();
  ctx.moveTo(86, 114);
  ctx.lineTo(108, 144);
  ctx.lineTo(118, 156);
  ctx.stroke();

  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.ellipse(34, 160, 12, 6, -0.2, 0, Math.PI * 2);
  ctx.ellipse(120, 158, 12, 6, 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = main;
  ctx.strokeStyle = '#fff5d6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(56, 66, 44, 52, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = gold;
  ctx.fillRect(57, 102, 42, 7);

  drawTeamCrest(ctx, team, 78, 86, 11);

  ctx.strokeStyle = main;
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(58, 76);
  ctx.lineTo(36, 98);
  ctx.moveTo(98, 76);
  ctx.lineTo(122, 62);
  ctx.stroke();

  ctx.fillStyle = '#fff5d6';
  ctx.beginPath();
  ctx.arc(36, 98, 6.5, 0, Math.PI * 2);
  ctx.arc(122, 62, 6.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1f1638';
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(78, 44, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (team === 'red') {
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.moveTo(60, 28);
    ctx.lineTo(66, 8);
    ctx.lineTo(76, 22);
    ctx.lineTo(84, 6);
    ctx.lineTo(92, 23);
    ctx.lineTo(100, 14);
    ctx.lineTo(96, 32);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff6e8';
    ctx.beginPath();
    ctx.arc(80, 46, 15, 0, Math.PI * 2);
    ctx.fill();
  } else if (team === 'blue') {
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.moveTo(58, 36);
    ctx.quadraticCurveTo(44, 12, 34, 22);
    ctx.quadraticCurveTo(50, 28, 68, 28);
    ctx.lineTo(78, 12);
    ctx.lineTo(88, 28);
    ctx.quadraticCurveTo(108, 10, 118, 24);
    ctx.quadraticCurveTo(102, 30, 96, 38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(34, 22, 5, 0, Math.PI * 2);
    ctx.arc(118, 24, 5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.moveTo(78, 22);
    ctx.quadraticCurveTo(96, 4, 104, 16);
    ctx.quadraticCurveTo(92, 26, 82, 26);
    ctx.fill();

    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.roundRect(62, 35, 34, 17, 8);
    ctx.fill();
  }

  ctx.fillStyle = team === 'red' ? '#1f1638' : '#fef08a';
  ctx.beginPath();
  ctx.ellipse(73, 44, 3.8, 4.5, 0, 0, Math.PI * 2);
  ctx.ellipse(87, 44, 3.8, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return c;
}

function buildGhostSprite(): HTMLCanvasElement {
  const [c, ctx] = makeOffscreenCanvas(112, 120);
  ctx.save();

  const glow = ctx.createRadialGradient(56, 62, 10, 56, 62, 52);
  glow.addColorStop(0, 'rgba(110, 231, 255, 0.55)');
  glow.addColorStop(0.6, 'rgba(168, 85, 247, 0.25)');
  glow.addColorStop(1, 'rgba(168, 85, 247, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 112, 120);

  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(56, 22, 8, Math.PI, 0);
  ctx.stroke();

  const bodyGrad = ctx.createLinearGradient(56, 22, 56, 102);
  bodyGrad.addColorStop(0, 'rgba(235, 252, 255, 0.96)');
  bodyGrad.addColorStop(0.65, 'rgba(147, 232, 255, 0.85)');
  bodyGrad.addColorStop(1, 'rgba(124, 156, 255, 0.45)');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(28, 58);
  ctx.bezierCurveTo(28, 22, 84, 22, 84, 58);
  ctx.lineTo(86, 94);
  ctx.quadraticCurveTo(76, 86, 68, 96);
  ctx.quadraticCurveTo(56, 86, 46, 97);
  ctx.quadraticCurveTo(36, 86, 26, 94);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#1b1136';
  ctx.beginPath();
  ctx.ellipse(46, 54, 4.5, 5.5, 0, 0, Math.PI * 2);
  ctx.ellipse(66, 54, 4.5, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(56, 65, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return c;
}

function buildHazardIcon(hazard: HazardKind): HTMLCanvasElement {
  const [c, ctx] = makeOffscreenCanvas(68, 68);
  ctx.save();
  ctx.fillStyle = 'rgba(28, 19, 51, 0.92)';
  ctx.strokeStyle = hazard === 'tram_rush' ? '#ff6b6b' : '#ffd166';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(34, 34, 29, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.font = '32px system-ui, Apple Color Emoji, Segoe UI Emoji';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyph =
    hazard === 'banana'
      ? '🍌'
      : hazard === 'pothole'
        ? '🕳️'
        : hazard === 'fake_coin'
          ? '🪙'
          : hazard === 'dhaka'
            ? '🚧'
            : hazard === 'jhumka'
              ? '🎭'
              : '🚋';
  ctx.fillText(glyph, 34, 36);
  ctx.restore();
  return c;
}

/**
 * Pre-renders Haunted Carnival team runners, obstacles, ghosts, and hazard badges once at startup.
 */
export function buildSpriteCache(): SpriteCache {
  const runners = {
    red: buildRunnerSprite('red'),
    blue: buildRunnerSprite('blue'),
    green: buildRunnerSprite('green'),
  };

  const [jumpC, jumpCtx] = makeOffscreenCanvas(190, 96);
  jumpCtx.save();
  jumpCtx.shadowColor = '#c084fc';
  jumpCtx.shadowBlur = 14;
  jumpCtx.fillStyle = '#4c1d95';
  jumpCtx.strokeStyle = '#e879f9';
  jumpCtx.lineWidth = 4;
  jumpCtx.beginPath();
  jumpCtx.roundRect(14, 16, 162, 54, 10);
  jumpCtx.fill();
  jumpCtx.stroke();
  jumpCtx.shadowBlur = 0;
  jumpCtx.fillStyle = 'rgba(255, 209, 102, 0.25)';
  for (let x = 24; x < 156; x += 28) {
    jumpCtx.fillRect(x, 20, 12, 46);
  }
  jumpCtx.fillStyle = '#78350f';
  jumpCtx.fillRect(18, 66, 14, 24);
  jumpCtx.fillRect(158, 66, 14, 24);
  jumpCtx.fillStyle = '#fff8e7';
  jumpCtx.font = '900 26px system-ui';
  jumpCtx.textAlign = 'center';
  jumpCtx.fillText('JUMP ▲', 95, 52);
  jumpCtx.restore();

  const [slideC, slideCtx] = makeOffscreenCanvas(196, 110);
  slideCtx.save();
  slideCtx.fillStyle = '#6d28d9';
  slideCtx.fillRect(10, 16, 12, 86);
  slideCtx.fillRect(174, 16, 12, 86);
  slideCtx.shadowColor = '#38bdf8';
  slideCtx.shadowBlur = 14;
  slideCtx.fillStyle = '#1e1b4b';
  slideCtx.strokeStyle = '#38bdf8';
  slideCtx.lineWidth = 4;
  slideCtx.beginPath();
  slideCtx.roundRect(8, 10, 180, 48, 10);
  slideCtx.fill();
  slideCtx.stroke();
  slideCtx.shadowBlur = 0;
  slideCtx.fillStyle = '#f8fafc';
  slideCtx.font = '900 26px system-ui';
  slideCtx.textAlign = 'center';
  slideCtx.fillText('SLIDE ▼', 98, 43);
  slideCtx.restore();

  const [coinC, coinCtx] = makeOffscreenCanvas(150, 76);
  coinCtx.save();
  for (let i = 0; i < 3; i += 1) {
    const cx = 36 + i * 39;
    const cy = 38;
    coinCtx.shadowColor = '#ffd166';
    coinCtx.shadowBlur = 12;
    coinCtx.fillStyle = '#fbbf24';
    coinCtx.beginPath();
    coinCtx.arc(cx, cy, 16, 0, Math.PI * 2);
    coinCtx.fill();
    coinCtx.shadowBlur = 0;
    coinCtx.strokeStyle = '#fffbeb';
    coinCtx.lineWidth = 2.5;
    coinCtx.stroke();
    coinCtx.fillStyle = '#92400e';
    coinCtx.font = '900 16px system-ui';
    coinCtx.textAlign = 'center';
    coinCtx.fillText('★', cx, cy + 5.5);
  }
  coinCtx.restore();

  const hazardIcons: Record<HazardKind, HTMLCanvasElement> = {
    banana: buildHazardIcon('banana'),
    pothole: buildHazardIcon('pothole'),
    fake_coin: buildHazardIcon('fake_coin'),
    dhaka: buildHazardIcon('dhaka'),
    jhumka: buildHazardIcon('jhumka'),
    tram: buildHazardIcon('tram'),
    tram_rush: buildHazardIcon('tram_rush'),
  };

  return {
    runners,
    obstacles: {
      barrier_jump: jumpC,
      overhead_slide: slideC,
      coin_line: coinC,
    },
    ghostSprite: buildGhostSprite(),
    hazardIcons,
  };
}
