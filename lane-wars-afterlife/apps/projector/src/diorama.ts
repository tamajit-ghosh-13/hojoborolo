import { TEAM_META, TEAM_ORDER } from '@lane-wars/shared';
import { makeOffscreenCanvas } from './sprites.js';

export const STAGE_W = 1920;
export const STAGE_H = 1080;

export const TRACK_HORIZON_Y = 278;
export const TRACK_RUNNER_Y = 835;
export const TRACK_BOTTOM_Y = 985;
export const TRACK_HORIZON_CENTER_X = 1230;
export const TRACK_BOTTOM_CENTER_X = 1170;
export const TRACK_HORIZON_HALF_W = 138;
export const TRACK_BOTTOM_HALF_W = 545;

export interface TrackPoint {
  y: number;
  centerX: number;
  halfW: number;
  scale: number;
}

/**
 * Projects a normalized depth parameter `t` (0 = far horizon, 1 = bottom boardwalk edge)
 * onto the gently curving 2.5D perspective boardwalk.
 */
export function projectTrackDepth(t: number): TrackPoint {
  const clamped = Math.max(0, Math.min(1.15, t));
  // Perspective ease: far points compress near the horizon, near points expand fast.
  const persp = Math.pow(Math.max(0, clamped), 1.55);
  const y = TRACK_HORIZON_Y + (TRACK_BOTTOM_Y - TRACK_HORIZON_Y) * persp;
  const curve = Math.sin(clamped * Math.PI * 0.92) * 34;
  const centerX =
    TRACK_HORIZON_CENTER_X +
    (TRACK_BOTTOM_CENTER_X - TRACK_HORIZON_CENTER_X) * persp +
    curve;
  const halfW = TRACK_HORIZON_HALF_W + (TRACK_BOTTOM_HALF_W - TRACK_HORIZON_HALF_W) * persp;
  const scale = halfW / TRACK_BOTTOM_HALF_W;
  return { y, centerX, halfW, scale };
}

/**
 * Converts gameplay beat progress (0 at runner line, 3.0 at far lookahead) to track coordinates
 * and lane center X for laneIndex (0 = red, 1 = blue, 2 = green).
 */
export function projectLanePosition(
  laneIndex: number,
  beatProgressAhead: number,
): { x: number; y: number; scale: number; laneWidth: number } {
  const runnerT = (TRACK_RUNNER_Y - TRACK_HORIZON_Y) / (TRACK_BOTTOM_Y - TRACK_HORIZON_Y);
  const runnerBase = Math.pow(runnerT, 1 / 1.55);
  const t = runnerBase - beatProgressAhead * 0.27;
  const pt = projectTrackDepth(t);
  const laneWidth = (pt.halfW * 2) / 3;
  const leftEdge = pt.centerX - pt.halfW;
  const x = leftEdge + laneWidth * (laneIndex + 0.5);
  return { x, y: pt.y, scale: pt.scale, laneWidth };
}

export interface DioramaCache {
  backdrop: HTMLCanvasElement;
  ferrisWheel: HTMLCanvasElement;
}

function drawCarnivalTent(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  w: number,
  h: number,
  alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#311a57';
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, baseY);
  ctx.lineTo(cx - w * 0.42, baseY - h * 0.42);
  ctx.lineTo(cx, baseY - h);
  ctx.lineTo(cx + w * 0.42, baseY - h * 0.42);
  ctx.lineTo(cx + w / 2, baseY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#6d285c';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.14, baseY);
  ctx.lineTo(cx, baseY - h);
  ctx.lineTo(cx + w * 0.14, baseY);
  ctx.closePath();
  ctx.fill();

  // Tent pennant flag
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, baseY - h);
  ctx.lineTo(cx, baseY - h - 18);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(cx, baseY - h - 18);
  ctx.lineTo(cx + 16, baseY - h - 12);
  ctx.lineTo(cx, baseY - h - 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function buildFerrisWheelCache(): HTMLCanvasElement {
  const [c, ctx] = makeOffscreenCanvas(340, 340);
  const cx = 170;
  const cy = 170;
  const r = 138;

  ctx.save();
  ctx.strokeStyle = 'rgba(216, 180, 254, 0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  const spokes = 12;
  for (let i = 0; i < spokes; i += 1) {
    const angle = (Math.PI * 2 * i) / spokes;
    const gx = cx + Math.cos(angle) * r;
    const gy = cy + Math.sin(angle) * r;

    ctx.strokeStyle = 'rgba(192, 132, 252, 0.32)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(gx, gy);
    ctx.stroke();

    // Glowing gondola pod
    ctx.fillStyle = i % 2 === 0 ? '#ffd166' : '#67e8f9';
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(gx, gy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return c;
}

/**
 * Pre-renders the twilight Haunted Carnival diorama background once at startup.
 */
export function buildDioramaCache(): DioramaCache {
  const [c, ctx] = makeOffscreenCanvas(STAGE_W, STAGE_H);

  // Twilight plum-to-indigo gradient sky
  const sky = ctx.createLinearGradient(0, 0, 0, STAGE_H);
  sky.addColorStop(0, '#0f0a21');
  sky.addColorStop(0.32, '#211345');
  sky.addColorStop(0.65, '#3b1d5e');
  sky.addColorStop(1, '#190f2e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Subtle stars
  ctx.fillStyle = 'rgba(255, 248, 225, 0.72)';
  for (let i = 0; i < 65; i += 1) {
    const sx = ((i * 293 + 97) % 1880) + 20;
    const sy = ((i * 157 + 41) % 310) + 18;
    const sr = i % 5 === 0 ? 2.2 : 1.3;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crescent moon top-right sky
  ctx.save();
  ctx.shadowColor = '#fde68a';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(1710, 128, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#150d2d';
  ctx.beginPath();
  ctx.arc(1724, 120, 31, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Distant roller-coaster hill silhouette
  ctx.fillStyle = '#1a1036';
  ctx.beginPath();
  ctx.moveTo(0, 420);
  ctx.quadraticCurveTo(320, 340, 620, 370);
  ctx.quadraticCurveTo(960, 305, 1340, 355);
  ctx.quadraticCurveTo(1640, 310, 1920, 370);
  ctx.lineTo(1920, STAGE_H);
  ctx.lineTo(0, STAGE_H);
  ctx.closePath();
  ctx.fill();

  // Coaster track silhouette across skyline
  ctx.strokeStyle = 'rgba(192, 132, 252, 0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(470, 320);
  ctx.bezierCurveTo(640, 210, 760, 210, 910, 305);
  ctx.bezierCurveTo(1060, 370, 1180, 250, 1350, 290);
  ctx.stroke();

  // Carnival tents along the distant ridge
  drawCarnivalTent(ctx, 635, 358, 150, 108, 0.85);
  drawCarnivalTent(ctx, 815, 338, 125, 92, 0.8);
  drawCarnivalTent(ctx, 1485, 348, 145, 104, 0.85);
  drawCarnivalTent(ctx, 1815, 368, 175, 122, 0.9);

  // Ferris wheel support A-frame behind wheel center (1645, 248)
  ctx.strokeStyle = 'rgba(192, 132, 252, 0.35)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(1575, 370);
  ctx.lineTo(1645, 248);
  ctx.lineTo(1715, 370);
  ctx.stroke();

  // Glowing violet & magenta mist banks flanking the canyon below the boardwalk
  const mistLeft = ctx.createRadialGradient(540, 720, 40, 540, 720, 420);
  mistLeft.addColorStop(0, 'rgba(168, 85, 247, 0.38)');
  mistLeft.addColorStop(0.55, 'rgba(91, 33, 182, 0.22)');
  mistLeft.addColorStop(1, 'rgba(25, 15, 46, 0)');
  ctx.fillStyle = mistLeft;
  ctx.fillRect(140, 300, 820, 740);

  const mistRight = ctx.createRadialGradient(1740, 690, 40, 1740, 690, 440);
  mistRight.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
  mistRight.addColorStop(0.5, 'rgba(139, 92, 246, 0.24)');
  mistRight.addColorStop(1, 'rgba(25, 15, 46, 0)');
  ctx.fillStyle = mistRight;
  ctx.fillRect(1280, 260, 640, 780);

  return {
    backdrop: c,
    ferrisWheel: buildFerrisWheelCache(),
  };
}

/**
 * Draws the 2.5D curved boardwalk, scrolling planks, team-colored lanes, tram rails,
 * and glowing amber string lanterns along both railings.
 */
export function drawBoardwalk(
  ctx: CanvasRenderingContext2D,
  scrollCycles: number,
  nowPerf: number,
  reduceMotion: boolean,
): void {
  const steps = 26;
  const leftPts: Array<{ x: number; y: number }> = [];
  const rightPts: Array<{ x: number; y: number }> = [];
  const div1Pts: Array<{ x: number; y: number }> = [];
  const div2Pts: Array<{ x: number; y: number }> = [];

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const pt = projectTrackDepth(t);
    leftPts.push({ x: pt.centerX - pt.halfW, y: pt.y });
    rightPts.push({ x: pt.centerX + pt.halfW, y: pt.y });
    div1Pts.push({ x: pt.centerX - pt.halfW / 3, y: pt.y });
    div2Pts.push({ x: pt.centerX + pt.halfW / 3, y: pt.y });
  }

  // Drop shadow / trestle under boardwalk
  ctx.save();
  ctx.fillStyle = 'rgba(11, 6, 24, 0.72)';
  ctx.beginPath();
  ctx.moveTo(leftPts[0]!.x - 16, leftPts[0]!.y + 12);
  for (let i = 1; i <= steps; i += 1) ctx.lineTo(leftPts[i]!.x - 28, leftPts[i]!.y + 28);
  for (let i = steps; i >= 0; i -= 1) ctx.lineTo(rightPts[i]!.x + 28, rightPts[i]!.y + 28);
  ctx.closePath();
  ctx.fill();

  // Fill 3 lane wooden boardwalk bands
  const laneBounds = [leftPts, div1Pts, div2Pts, rightPts];
  const laneBaseColors = ['#3b1b32', '#1c284d', '#173832'];
  for (let laneIdx = 0; laneIdx < 3; laneIdx += 1) {
    const lArr = laneBounds[laneIdx]!;
    const rArr = laneBounds[laneIdx + 1]!;
    ctx.fillStyle = laneBaseColors[laneIdx]!;
    ctx.beginPath();
    ctx.moveTo(lArr[0]!.x, lArr[0]!.y);
    for (let i = 1; i <= steps; i += 1) ctx.lineTo(lArr[i]!.x, lArr[i]!.y);
    for (let i = steps; i >= 0; i -= 1) ctx.lineTo(rArr[i]!.x, rArr[i]!.y);
    ctx.closePath();
    ctx.fill();
  }

  // Scrolling boardwalk planks + team shape decals on boards
  const plankCount = 16;
  const phaseFrac = scrollCycles % 1;
  for (let k = 0; k < plankCount; k += 1) {
    const t = (k + phaseFrac) / plankCount;
    if (t <= 0.02 || t >= 1) continue;
    const pt = projectTrackDepth(t);
    ctx.strokeStyle = `rgba(255, 224, 178, ${0.08 + t * 0.14})`;
    ctx.lineWidth = Math.max(1, 3.2 * pt.scale);
    ctx.beginPath();
    ctx.moveTo(pt.centerX - pt.halfW, pt.y);
    ctx.lineTo(pt.centerX + pt.halfW, pt.y);
    ctx.stroke();

    // Every 4th plank stamps subtle glowing team shape markers along the road
    if (k % 4 === 0 && t > 0.14) {
      const laneW = (pt.halfW * 2) / 3;
      const r = 20 * pt.scale;
      for (let laneIdx = 0; laneIdx < 3; laneIdx += 1) {
        const team = TEAM_ORDER[laneIdx]!;
        const cx = pt.centerX - pt.halfW + laneW * (laneIdx + 0.5);
        ctx.strokeStyle = TEAM_META[team].color;
        ctx.globalAlpha = 0.25 + t * 0.4;
        ctx.lineWidth = Math.max(1.5, 3.5 * pt.scale);
        if (team === 'red') {
          ctx.beginPath();
          ctx.ellipse(cx, pt.y, r * 1.15, r * 0.55, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (team === 'blue') {
          ctx.strokeRect(cx - r, pt.y - r * 0.45, r * 2, r * 0.9);
        } else {
          ctx.beginPath();
          ctx.moveTo(cx, pt.y - r * 0.55);
          ctx.lineTo(cx + r * 1.1, pt.y + r * 0.45);
          ctx.lineTo(cx - r * 1.1, pt.y + r * 0.45);
          ctx.closePath();
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  // Tram rails (two metallic rails inside each lane)
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.34)';
  for (let laneIdx = 0; laneIdx < 3; laneIdx += 1) {
    for (const railOff of [-0.24, 0.24]) {
      ctx.beginPath();
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const pt = projectTrackDepth(t);
        const laneW = (pt.halfW * 2) / 3;
        const rx = pt.centerX - pt.halfW + laneW * (laneIdx + 0.5 + railOff);
        if (i === 0) ctx.moveTo(rx, pt.y);
        else ctx.lineTo(rx, pt.y);
      }
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }

  // Lane dividers + glowing neon borders
  const borderStyles = [
    { pts: leftPts, color: TEAM_META.red.color, width: 6 },
    { pts: div1Pts, color: '#e8b84b', width: 4 },
    { pts: div2Pts, color: '#e8b84b', width: 4 },
    { pts: rightPts, color: TEAM_META.green.color, width: 6 },
  ];
  for (const b of borderStyles) {
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.width;
    ctx.beginPath();
    ctx.moveTo(b.pts[0]!.x, b.pts[0]!.y);
    for (let i = 1; i <= steps; i += 1) ctx.lineTo(b.pts[i]!.x, b.pts[i]!.y);
    ctx.stroke();
  }

  // Lantern posts along both boardwalk edges
  const postDepths = [0.18, 0.42, 0.72, 0.96];
  const sway = reduceMotion ? 0 : Math.sin(nowPerf * 0.0025) * 3;
  for (const side of [-1, 1] as const) {
    const tops: Array<{ x: number; y: number }> = [];
    for (const t of postDepths) {
      const pt = projectTrackDepth(t);
      const px = pt.centerX + side * (pt.halfW + 18 * pt.scale);
      const py = pt.y;
      const postH = 128 * pt.scale;
      const topY = py - postH;
      tops.push({ x: px, y: topY });

      // Dark wood post
      ctx.strokeStyle = '#3c2544';
      ctx.lineWidth = Math.max(3, 8 * pt.scale);
      ctx.beginPath();
      ctx.moveTo(px, py + 4);
      ctx.lineTo(px, topY);
      ctx.stroke();

      // Hanging glowing lantern
      const lx = px - side * 14 * pt.scale + sway * pt.scale;
      const ly = topY + 18 * pt.scale;
      const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 30 * pt.scale);
      glow.addColorStop(0, '#fff7cc');
      glow.addColorStop(0.4, 'rgba(255, 196, 82, 0.85)');
      glow.addColorStop(1, 'rgba(255, 159, 67, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, ly, 30 * pt.scale, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(lx, ly, 7 * pt.scale, 10 * pt.scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Festoon string connecting lanterns
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tops[0]!.x, tops[0]!.y + 4);
    for (let i = 1; i < tops.length; i += 1) {
      const prev = tops[i - 1]!;
      const curr = tops[i]!;
      ctx.quadraticCurveTo((prev.x + curr.x) / 2, (prev.y + curr.y) / 2 + 16, curr.x, curr.y + 4);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws an ornate Haunted Carnival plum-and-gold double-bordered card.
 */
export function drawPlumGoldCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accentColor = '#e8b84b',
  radius = 16,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(24, 15, 44, 0.92)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 209, 102, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x + 5, y + 5, w - 10, h - 10, Math.max(8, radius - 4));
  ctx.stroke();
  ctx.restore();
}
