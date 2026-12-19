import type { ActionType, HazardKind, ObstacleKind, TeamId } from '@lane-wars/shared';
import * as THREE from 'three';

export interface ProjectorRunnerRig {
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  accessoryPivot: THREE.Group;
}

const PALETTES: Record<TeamId, { primary: number; dark: number; accent: number; emblem: number; eye: number }> = {
  red: { primary: 0xd93045, dark: 0x7c1523, accent: 0xf4c44e, emblem: 0xff8a96, eye: 0xffe27a },
  blue: { primary: 0x2b6fe8, dark: 0x16397d, accent: 0xf4c44e, emblem: 0x67e8f9, eye: 0x67e8f9 },
  green: { primary: 0x1fb36b, dark: 0x0f5c37, accent: 0xe6b84c, emblem: 0x6ee7b7, eye: 0xffe27a },
};

function flatMat(color: number, roughness = 0.74, metalness = 0.08): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
}

function glowMat(color: number, intensity = 1.65): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.25,
    flatShading: true,
  });
}

function makeStripeTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = colorB;
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 24, 64);
    ctx.lineTo(x + 56, 0);
    ctx.lineTo(x + 32, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeChevronTexture(dir: 'up' | 'down', color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = color;
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const oy of [-18, 22]) {
    ctx.beginPath();
    if (dir === 'up') {
      ctx.moveTo(28, 76 + oy);
      ctx.lineTo(64, 42 + oy);
      ctx.lineTo(100, 76 + oy);
    } else {
      ctx.moveTo(28, 42 + oy);
      ctx.lineTo(64, 76 + oy);
      ctx.lineTo(100, 42 + oy);
    }
    ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
}

function makeVortexTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
  grad.addColorStop(0, '#67e8f9');
  grad.addColorStop(0.35, '#a855f7');
  grad.addColorStop(0.75, '#3b1d6e');
  grad.addColorStop(1, '#110924');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)';
  ctx.lineWidth = 6;
  for (let i = 0; i < 4; i += 1) {
    const start = (Math.PI * 2 * i) / 4;
    ctx.beginPath();
    ctx.arc(128, 128, 30 + i * 22, start, start + Math.PI * 0.9);
    ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
}

/**
 * Shared geometry & material cache so 100 simultaneous Style A low-poly runners
 * render at a locked 60 fps on classroom laptops with minimal GPU memory.
 */
export class ProjectorAssetFactory {
  // Shared runner geometries
  private readonly torsoGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.86, 6);
  private readonly beltGeo = new THREE.CylinderGeometry(0.38, 0.39, 0.12, 6);
  private readonly headGeo = new THREE.IcosahedronGeometry(0.33, 0);
  private readonly hoodGeo = new THREE.DodecahedronGeometry(0.39, 0);
  private readonly armGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.56, 5);
  private readonly shoulderGeo = new THREE.DodecahedronGeometry(0.15, 0);
  private readonly legGeo = new THREE.CylinderGeometry(0.12, 0.13, 0.54, 5);
  private readonly bootGeo = new THREE.BoxGeometry(0.24, 0.22, 0.36);
  private readonly capeGeo = new THREE.BoxGeometry(0.76, 1.0, 0.06);
  private readonly capeHemGeo = new THREE.BoxGeometry(0.78, 0.09, 0.08);
  private readonly spikeGeo = new THREE.ConeGeometry(0.1, 0.28, 4);
  private readonly hornAGeo = new THREE.ConeGeometry(0.18, 0.54, 5);
  private readonly hornTipGeo = new THREE.ConeGeometry(0.12, 0.4, 5);
  private readonly bellGeo = new THREE.OctahedronGeometry(0.1, 0);
  private readonly sashGeo = new THREE.BoxGeometry(0.24, 0.62, 0.07);
  private readonly featherGeo = new THREE.ConeGeometry(0.09, 0.45, 4);
  private readonly collarGeo = new THREE.TorusGeometry(0.32, 0.08, 5, 8);
  private readonly scarfGeo = new THREE.BoxGeometry(0.26, 0.84, 0.06);
  private readonly redEmblemGeo = new THREE.TorusGeometry(0.18, 0.045, 6, 14);
  private readonly blueEmblemGeo = new THREE.RingGeometry(0.13, 0.2, 4);
  private readonly greenEmblemGeo = new THREE.RingGeometry(0.13, 0.21, 3);
  private readonly shadowGeo = new THREE.CircleGeometry(0.62, 10);

  // Shared runner materials
  private readonly leatherMat = flatMat(0x4b2f21, 0.85, 0.05);
  private readonly skinMat = flatMat(0xf0c9a8, 0.75, 0.0);
  private readonly shadowMat = new THREE.MeshBasicMaterial({
    color: 0x070412,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  private readonly teamMats: Record<
    TeamId,
    { primary: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; gold: THREE.MeshStandardMaterial; emblem: THREE.MeshStandardMaterial }
  >;

  // Shared hazard materials
  private readonly woodMat = flatMat(0x5c3624, 0.85, 0.0);
  private readonly darkWoodMat = flatMat(0x3b2116, 0.88, 0.0);
  private readonly ironMat = flatMat(0x2c2838, 0.45, 0.75);
  private readonly brassMat = flatMat(0xd9a441, 0.32, 0.82);
  private readonly cyanGlow = glowMat(0x67e8f9, 1.75);
  private readonly amberGlow = glowMat(0xfde68a, 1.9);
  private readonly purpleGoldBar = new THREE.MeshStandardMaterial({
    map: makeStripeTexture('#7e22ce', '#f4c44e'),
    emissive: 0x581c87,
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });
  private readonly dhakaStripeMat = new THREE.MeshStandardMaterial({
    map: makeStripeTexture('#dc2626', '#f8fafc'),
    roughness: 0.65,
  });
  private readonly upChevronMat = new THREE.MeshBasicMaterial({
    map: makeChevronTexture('up', '#67e8f9'),
    transparent: true,
    side: THREE.DoubleSide,
  });
  private readonly downChevronMat = new THREE.MeshBasicMaterial({
    map: makeChevronTexture('down', '#67e8f9'),
    transparent: true,
    side: THREE.DoubleSide,
  });
  private readonly vortexMat = new THREE.MeshBasicMaterial({
    map: makeVortexTexture(),
    side: THREE.DoubleSide,
  });
  private readonly coinMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xb45309,
    emissiveIntensity: 0.55,
    roughness: 0.22,
    metalness: 0.9,
    flatShading: true,
  });
  private readonly ghostBodyMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.95,
    transparent: true,
    opacity: 0.78,
    flatShading: true,
  });
  private readonly violetAuraMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  private readonly mistMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
  });

  constructor() {
    this.teamMats = {
      red: {
        primary: flatMat(PALETTES.red.primary, 0.68, 0.08),
        dark: flatMat(PALETTES.red.dark, 0.78, 0.05),
        gold: flatMat(PALETTES.red.accent, 0.32, 0.78),
        emblem: glowMat(PALETTES.red.emblem, 1.55),
      },
      blue: {
        primary: flatMat(PALETTES.blue.primary, 0.68, 0.08),
        dark: flatMat(PALETTES.blue.dark, 0.78, 0.05),
        gold: flatMat(PALETTES.blue.accent, 0.32, 0.78),
        emblem: glowMat(PALETTES.blue.emblem, 1.55),
      },
      green: {
        primary: flatMat(PALETTES.green.primary, 0.68, 0.08),
        dark: flatMat(PALETTES.green.dark, 0.78, 0.05),
        gold: flatMat(PALETTES.green.accent, 0.32, 0.78),
        emblem: glowMat(PALETTES.green.emblem, 1.55),
      },
    };
  }

  buildShadow(): THREE.Mesh {
    const m = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.04;
    return m;
  }

  buildRunner(team: TeamId): ProjectorRunnerRig {
    const mats = this.teamMats[team];
    const root = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = 1.0;
    root.add(body);

    const torso = new THREE.Mesh(this.torsoGeo, mats.primary);
    torso.position.y = 0.22;
    body.add(torso);

    const belt = new THREE.Mesh(this.beltGeo, this.leatherMat);
    belt.position.y = -0.05;
    body.add(belt);

    const head = new THREE.Group();
    head.position.set(0, 0.94, 0);
    body.add(head);

    head.add(new THREE.Mesh(this.headGeo, this.skinMat));
    const hood = new THREE.Mesh(this.hoodGeo, mats.primary);
    hood.position.set(0, 0.05, 0.06);
    hood.scale.set(1.04, 1.06, 1.08);
    head.add(hood);

    const accessoryPivot = new THREE.Group();
    body.add(accessoryPivot);

    if (team === 'red') {
      for (let i = 0; i < 6; i += 1) {
        const a = (Math.PI * 2 * i) / 6;
        const spike = new THREE.Mesh(this.spikeGeo, i % 2 === 0 ? mats.primary : mats.gold);
        spike.position.set(Math.sin(a) * 0.28, 0.42, Math.cos(a) * 0.24 + 0.04);
        spike.rotation.z = -Math.sin(a) * 0.35;
        spike.rotation.x = Math.cos(a) * 0.25;
        head.add(spike);
      }

      // Billowing cape (negative rotation.x swings outward toward +Z!)
      accessoryPivot.position.set(0, 0.62, 0.36);
      const cape = new THREE.Mesh(this.capeGeo, mats.dark);
      cape.position.set(0, -0.48, 0.14);
      cape.rotation.x = -0.18;
      accessoryPivot.add(cape);

      const hem = new THREE.Mesh(this.capeHemGeo, mats.gold);
      hem.position.set(0, -0.5, 0);
      cape.add(hem);

      const emblem = new THREE.Mesh(this.redEmblemGeo, mats.emblem);
      emblem.position.set(0, 0.05, 0.06);
      cape.add(emblem);
    } else if (team === 'blue') {
      for (const side of [-1, 1] as const) {
        const h1 = new THREE.Mesh(this.hornAGeo, mats.primary);
        h1.position.set(side * 0.34, 0.36, 0.05);
        h1.rotation.z = -side * 0.68;
        h1.rotation.x = 0.2;
        head.add(h1);
        const tip = new THREE.Mesh(this.hornTipGeo, mats.dark);
        tip.position.set(side * 0.62, 0.24, 0.12);
        tip.rotation.z = -side * 1.48;
        head.add(tip);
        const bell = new THREE.Mesh(this.bellGeo, mats.gold);
        bell.position.set(side * 0.78, 0.06, 0.12);
        head.add(bell);
      }

      const backEmblem = new THREE.Mesh(this.blueEmblemGeo, mats.emblem);
      backEmblem.position.set(0, 0.28, 0.39);
      backEmblem.rotation.z = Math.PI / 4;
      body.add(backEmblem);

      accessoryPivot.position.set(0, -0.02, 0.42);
      const sash = new THREE.Mesh(this.sashGeo, mats.gold);
      sash.position.set(0.16, -0.28, 0.1);
      sash.rotation.x = -0.22;
      sash.rotation.z = 0.18;
      accessoryPivot.add(sash);
    } else {
      for (const side of [-1, 1] as const) {
        const f = new THREE.Mesh(this.featherGeo, mats.primary);
        f.position.set(side * 0.34, 0.34, 0.06);
        f.rotation.z = -side * 0.48;
        f.rotation.x = 0.28;
        head.add(f);
      }
      const collar = new THREE.Mesh(this.collarGeo, mats.gold);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.64, 0);
      body.add(collar);

      const backEmblem = new THREE.Mesh(this.greenEmblemGeo, mats.emblem);
      backEmblem.position.set(0, 0.28, 0.39);
      backEmblem.rotation.z = Math.PI / 2;
      body.add(backEmblem);

      accessoryPivot.position.set(0, 0.6, 0.4);
      const scarf = new THREE.Mesh(this.scarfGeo, mats.gold);
      scarf.position.set(0.08, -0.38, 0.2);
      scarf.rotation.x = -0.32;
      scarf.rotation.z = 0.12;
      accessoryPivot.add(scarf);
    }

    const makeArm = (side: -1 | 1): THREE.Group => {
      const p = new THREE.Group();
      p.position.set(side * 0.44, 0.52, 0);
      p.add(new THREE.Mesh(this.shoulderGeo, team === 'blue' ? mats.dark : mats.gold));
      const a = new THREE.Mesh(this.armGeo, mats.primary);
      a.position.y = -0.27;
      p.add(a);
      return p;
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);
    body.add(leftArm, rightArm);

    const makeLeg = (side: -1 | 1): THREE.Group => {
      const p = new THREE.Group();
      p.position.set(side * 0.2, -0.2, 0);
      const l = new THREE.Mesh(this.legGeo, mats.dark);
      l.position.y = -0.27;
      p.add(l);
      const b = new THREE.Mesh(this.bootGeo, team === 'red' ? mats.gold : this.leatherMat);
      b.position.set(0, -0.62, -0.07);
      p.add(b);
      return p;
    };
    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);
    body.add(leftLeg, rightLeg);

    return { root, body, leftArm, rightArm, leftLeg, rightLeg, accessoryPivot };
  }

  buildSpectralGhost(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.2, 7), this.ghostBodyMat);
    body.position.y = 1.1;
    g.add(body);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 0), this.ghostBodyMat);
    head.position.y = 1.95;
    g.add(head);
    for (const sx of [-0.26, 0.26]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.14), this.amberGlow);
      eye.position.set(sx, 2.02, 0.62);
      g.add(eye);
    }
    return g;
  }

  buildObstacle(kind: ObstacleKind): THREE.Group {
    if (kind === 'barrier_jump') {
      const g = new THREE.Group();
      for (const sx of [-1.85, 1.85]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.5, 0.32), this.woodMat);
        post.position.set(sx, 0.78, 0);
        g.add(post);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 3.85, 10), this.purpleGoldBar);
      bar.rotation.z = Math.PI / 2;
      bar.position.y = 1.15;
      g.add(bar);
      const chev = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), this.upChevronMat);
      chev.position.set(0, 0.56, 0.36);
      g.add(chev);
      return g;
    }

    if (kind === 'overhead_slide') {
      const g = new THREE.Group();
      for (const sx of [-2.15, 2.15]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.1, 0.42), this.woodMat);
        pillar.position.set(sx, 2.05, 0);
        g.add(pillar);
        const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), this.amberGlow);
        lamp.position.set(sx - Math.sign(sx) * 0.48, 3.1, 0);
        g.add(lamp);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.2, 6, 14, Math.PI), this.woodMat);
      arch.position.y = 3.25;
      arch.scale.y = 0.65;
      g.add(arch);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.44, 0.24), this.cyanGlow);
      bar.position.y = 2.05;
      g.add(bar);
      const chev = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), this.downChevronMat);
      chev.position.set(0, 1.22, 0.26);
      g.add(chev);
      return g;
    }

    const g = new THREE.Group();
    g.userData.spin = true;
    for (const [idx, ox] of [-1.2, 0, 1.2].entries()) {
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10), this.coinMat);
      coin.rotation.x = Math.PI / 2;
      coin.position.set(ox, 1.15 + (idx === 1 ? 0.35 : 0), 0);
      g.add(coin);
    }
    return g;
  }

  buildHazard(kind: HazardKind): THREE.Group {
    const g = new THREE.Group();
    if (kind === 'tram' || kind === 'tram_rush') {
      const isRush = kind === 'tram_rush';
      const bodyMat = flatMat(isRush ? 0xf59e0b : 0xeab308, 0.48, 0.15);
      const creamMat = flatMat(0xfef3c7, 0.6, 0.0);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.2, 5.2), bodyMat);
      lower.position.y = 1.05;
      g.add(lower);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 5.0), creamMat);
      upper.position.y = 2.15;
      g.add(upper);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.32, 4.8), this.ironMat);
      roof.position.y = 2.8;
      g.add(roof);
      const light = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 10), this.amberGlow);
      light.rotation.x = Math.PI / 2;
      light.position.set(0, 1.15, 2.66);
      g.add(light);
      const mist = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.7, 16), isRush ? this.violetAuraMat : this.mistMat);
      mist.rotation.x = -Math.PI / 2;
      mist.position.y = 0.12;
      g.add(mist);
      if (isRush) g.scale.setScalar(1.22);
      return g;
    }

    if (kind === 'pothole') {
      const vortex = new THREE.Mesh(new THREE.CircleGeometry(1.55, 18), this.vortexMat);
      vortex.rotation.x = -Math.PI / 2;
      vortex.position.y = 0.06;
      vortex.userData.spinZ = true;
      g.add(vortex);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.2, 5, 10), this.woodMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.12;
      g.add(rim);
      return g;
    }

    if (kind === 'banana') {
      const ym = flatMat(0xfacc15, 0.3, 0.05);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.7, 6), ym);
      stem.position.y = 0.85;
      g.add(stem);
      for (let i = 0; i < 3; i += 1) {
        const a = (Math.PI * 2 * i) / 3;
        const peel = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.2, 5), ym);
        peel.position.set(Math.cos(a) * 0.5, 0.36, Math.sin(a) * 0.5);
        peel.rotation.z = Math.cos(a) * 1.1;
        peel.rotation.x = -Math.sin(a) * 1.1;
        g.add(peel);
      }
      const aura = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.5, 14), this.violetAuraMat);
      aura.rotation.x = -Math.PI / 2;
      aura.position.y = 0.08;
      g.add(aura);
      return g;
    }

    if (kind === 'dhaka') {
      for (const sx of [-1.45, 1.45]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.8, 0.24), this.woodMat);
        leg.position.set(sx, 0.85, 0);
        g.add(leg);
      }
      for (const sy of [0.6, 1.3]) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.34, 0.16), this.dhakaStripeMat);
        plank.position.set(0, sy, 0.15);
        g.add(plank);
      }
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.65, 0.08), glowMat(0xd946ef, 0.8));
      cloth.position.set(0, 1.15, 0.28);
      g.add(cloth);
      return g;
    }

    if (kind === 'jhumka') {
      const mask = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85, 0), this.brassMat);
      mask.position.y = 1.8;
      mask.scale.set(1.05, 1.18, 0.55);
      g.add(mask);
      for (const sx of [-1, 1] as const) {
        const eye = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.14), this.cyanGlow);
        eye.position.set(sx * 0.3, 1.85, 0.42);
        g.add(eye);
      }
      const bell = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), this.cyanGlow);
      bell.position.set(0, 0.72, 0);
      g.add(bell);
      return g;
    }

    // fake_coin
    g.userData.spin = true;
    const fakeMat = glowMat(0xc084fc, 0.9);
    for (const ox of [-1.0, 0, 1.0]) {
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.14, 10), fakeMat);
      coin.rotation.x = Math.PI / 2;
      coin.position.set(ox, 1.25, 0);
      g.add(coin);
    }
    return g;
  }

  getDarkWoodMat(): THREE.MeshStandardMaterial {
    return this.darkWoodMat;
  }
}

export function animateProjectorRunner(
  rig: ProjectorRunnerRig,
  action: ActionType,
  timeSec: number,
  paused: boolean,
): void {
  const t = paused ? 0 : timeSec;
  const stride = Math.sin(t * 11.2);
  const flutter = Math.sin(t * 8.0);

  if (action === 'jump') {
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 2.35, 0.25);
    rig.body.rotation.x = -0.22;
    rig.body.scale.set(0.95, 1.06, 0.95);
    rig.leftLeg.rotation.x = 0.6;
    rig.rightLeg.rotation.x = -0.8;
    rig.leftArm.rotation.x = -1.0;
    rig.rightArm.rotation.x = -0.6;
    rig.accessoryPivot.rotation.x = -0.38 - flutter * 0.14;
  } else if (action === 'slide') {
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 0.56, 0.28);
    rig.body.rotation.x = -0.95;
    rig.body.scale.set(1.08, 0.72, 1.08);
    rig.leftLeg.rotation.x = 0.2;
    rig.rightLeg.rotation.x = 0.1;
    rig.leftArm.rotation.x = 0.85;
    rig.rightArm.rotation.x = 0.85;
    rig.accessoryPivot.rotation.x = -0.45;
  } else if (action === 'dash') {
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 1.32, 0.24);
    rig.body.rotation.x = 0.44;
    rig.body.scale.set(0.96, 1.04, 1.1);
    rig.leftArm.rotation.x = 1.1;
    rig.rightArm.rotation.x = 1.1;
    rig.leftLeg.rotation.x = stride * 0.92;
    rig.rightLeg.rotation.x = -stride * 0.92;
    rig.accessoryPivot.rotation.x = -0.68 - flutter * 0.15;
  } else {
    const bounce = paused ? 0 : Math.abs(Math.cos(t * 11.2)) * 0.14;
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 1.0 + bounce, 0.25);
    rig.body.rotation.x = 0.12;
    rig.body.scale.set(1, 1, 1);
    rig.leftLeg.rotation.x = stride * 0.85;
    rig.rightLeg.rotation.x = -stride * 0.85;
    rig.leftArm.rotation.x = -stride * 0.7;
    rig.rightArm.rotation.x = stride * 0.7;
    rig.accessoryPivot.rotation.x = -0.22 - flutter * 0.12;
  }
}
