import type { HazardKind, ObstacleKind } from '@lane-wars/shared';
import * as THREE from 'three';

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

export class HazardMeshFactory {
  private readonly woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3624, roughness: 0.85, flatShading: true });
  private readonly darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x3b2116, roughness: 0.88, flatShading: true });
  private readonly ironMat = new THREE.MeshStandardMaterial({ color: 0x2c2838, roughness: 0.45, metalness: 0.75, flatShading: true });
  private readonly brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.32, metalness: 0.82, flatShading: true });
  private readonly cyanGlow = new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x38bdf8, emissiveIntensity: 1.8, flatShading: true });
  private readonly amberGlow = new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xff9f43, emissiveIntensity: 2.0, flatShading: true });
  private readonly purpleGoldBar = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#7e22ce', '#f4c44e'), emissive: 0x581c87, emissiveIntensity: 0.5, roughness: 0.4 });
  private readonly dhakaStripeMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#dc2626', '#f8fafc'), roughness: 0.65 });
  private readonly upChevronMat = new THREE.MeshBasicMaterial({ map: makeChevronTexture('up', '#67e8f9'), transparent: true, side: THREE.DoubleSide });
  private readonly downChevronMat = new THREE.MeshBasicMaterial({ map: makeChevronTexture('down', '#67e8f9'), transparent: true, side: THREE.DoubleSide });
  private readonly vortexMat = new THREE.MeshBasicMaterial({ map: makeVortexTexture(), side: THREE.DoubleSide });
  private readonly coinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xb45309, emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.9, flatShading: true });
  private readonly mistMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.38, side: THREE.DoubleSide });
  private readonly violetAuraMat = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.42, side: THREE.DoubleSide });

  buildObstacle(kind: ObstacleKind): THREE.Group {
    if (kind === 'barrier_jump') return this.buildJumpBarrier();
    if (kind === 'overhead_slide') return this.buildSlideArchway();
    return this.buildCoinLine();
  }

  buildHazard(kind: HazardKind): THREE.Group {
    switch (kind) {
      case 'tram':
      case 'tram_rush':
        return this.buildYellowTram(kind === 'tram_rush');
      case 'pothole':
        return this.buildPothole();
      case 'banana':
        return this.buildBanana();
      case 'dhaka':
        return this.buildDhakaBarricade();
      case 'jhumka':
        return this.buildJhumkaTotem();
      case 'fake_coin':
        return this.buildFakeCoin();
    }
  }

  /** Dark carved wood hurdle + brass brackets + purple/gold striped bar + cyan ^^ chevrons */
  private buildJumpBarrier(): THREE.Group {
    const g = new THREE.Group();

    for (const sx of [-1.75, 1.75]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 1.05), this.woodMat);
      foot.position.set(sx, 0.12, 0);
      foot.castShadow = true;
      g.add(foot);

      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.48, 0.32), this.woodMat);
      post.position.set(sx, 0.84, 0);
      post.castShadow = true;
      g.add(post);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.4), this.brassMat);
      cap.position.set(sx, 1.56, 0);
      g.add(cap);
    }

    // Purple-and-gold striped hurdle crossbar
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 3.6, 10), this.purpleGoldBar);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.15;
    bar.castShadow = true;
    g.add(bar);

    // Top carved plank
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 0.26), this.darkWoodMat);
    topBeam.position.y = 1.52;
    g.add(topBeam);

    // Glowing cyan upward chevron hologram
    const chev = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), this.upChevronMat);
    chev.position.set(0, 0.52, 0.35);
    g.add(chev);

    return g;
  }

  /** Tall arched wrought-iron & wood carnival gate + twin warm lanterns + cyan slide-under bar */
  private buildSlideArchway(): THREE.Group {
    const g = new THREE.Group();

    for (const sx of [-2.05, 2.05]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.62), this.ironMat);
      base.position.set(sx, 0.25, 0);
      g.add(base);

      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.1, 0.42), this.woodMat);
      pillar.position.set(sx, 2.3, 0);
      pillar.castShadow = true;
      g.add(pillar);

      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.55, 5), this.ironMat);
      finial.position.set(sx, 4.65, 0);
      g.add(finial);

      // Hanging amber lantern on inner bracket
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.08), this.ironMat);
      arm.position.set(sx - Math.sign(sx) * 0.35, 3.35, 0);
      g.add(arm);

      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), this.amberGlow);
      lantern.position.set(sx - Math.sign(sx) * 0.52, 3.05, 0);
      g.add(lantern);
    }

    // Ornate wooden top arch
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.2, 6, 14, Math.PI), this.woodMat);
    arch.position.y = 3.25;
    arch.scale.y = 0.68;
    g.add(arch);

    // Suspended neon-cyan barrier crossbar positioned at head height (clear slide gap below!)
    const slideBar = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.42, 0.22), this.cyanGlow);
    slideBar.position.y = 2.05;
    g.add(slideBar);

    const chev = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), this.downChevronMat);
    chev.position.set(0, 1.25, 0.24);
    g.add(chev);

    return g;
  }

  /** Arc of 3 beveled golden carnival star tokens */
  private buildCoinLine(): THREE.Group {
    const g = new THREE.Group();
    g.userData.spin = true;
    const offsets = [-1.15, 0, 1.15];
    offsets.forEach((ox, idx) => {
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12), this.coinMat);
      coin.rotation.x = Math.PI / 2;
      coin.position.set(ox, 1.15 + (idx === 1 ? 0.35 : 0), 0);
      coin.castShadow = true;
      g.add(coin);
    });
    return g;
  }

  /** Stylized vintage Kolkata yellow streetcar tram wrapped in teal ghost mist */
  private buildYellowTram(isRush: boolean): THREE.Group {
    const g = new THREE.Group();
    const scale = isRush ? 1.18 : 1.0;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: isRush ? 0xf59e0b : 0xeab308,
      roughness: 0.48,
      metalness: 0.15,
      flatShading: true,
    });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.6, flatShading: true });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x164e63, emissiveIntensity: 0.65, roughness: 0.2 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.42, 5.2), this.ironMat);
    chassis.position.y = 0.45;
    g.add(chassis);

    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.15, 5.4), bodyMat);
    lowerBody.position.y = 1.2;
    lowerBody.castShadow = true;
    g.add(lowerBody);

    const upperBody = new THREE.Mesh(new THREE.BoxGeometry(2.56, 1.05, 5.25), creamMat);
    upperBody.position.y = 2.25;
    g.add(upperBody);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.32, 4.9), this.ironMat);
    roof.position.y = 2.92;
    g.add(roof);

    // Roof pantograph diamond frame
    for (const sx of [-0.6, 0.6]) {
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.08), this.ironMat);
      p1.position.set(sx, 3.4, -0.4);
      p1.rotation.x = 0.45;
      g.add(p1);
    }

    // Front glowing window & central tram headlight facing the player (+Z)
    const frontWin = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.72, 0.08), winMat);
    frontWin.position.set(0, 2.25, 2.64);
    g.add(frontWin);

    const mainLight = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.14, 10), this.amberGlow);
    mainLight.rotation.x = Math.PI / 2;
    mainLight.position.set(0, 1.18, 2.74);
    g.add(mainLight);

    // Spectral teal mist rings swirling around wheels
    const mist = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.6, 16),
      isRush ? this.violetAuraMat : this.mistMat,
    );
    mist.rotation.x = -Math.PI / 2;
    mist.position.y = 0.12;
    g.add(mist);

    g.scale.setScalar(scale);
    return g;
  }

  /** Broken wooden plank ring + swirling purple-cyan vortex */
  private buildPothole(): THREE.Group {
    const g = new THREE.Group();
    const vortex = new THREE.Mesh(new THREE.CircleGeometry(1.45, 20), this.vortexMat);
    vortex.rotation.x = -Math.PI / 2;
    vortex.position.y = 0.06;
    vortex.userData.spinZ = true;
    g.add(vortex);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.18, 5, 10), this.woodMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.12;
    g.add(rim);

    // Tiny floating ghost wisps rising from vortex
    for (let i = 0; i < 3; i += 1) {
      const a = (Math.PI * 2 * i) / 3;
      const wisp = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), this.cyanGlow);
      wisp.position.set(Math.cos(a) * 0.65, 0.6 + i * 0.25, Math.sin(a) * 0.65);
      g.add(wisp);
    }
    return g;
  }

  /** Glossy cartoon banana peel with violet spectral aura */
  private buildBanana(): THREE.Group {
    const g = new THREE.Group();
    const yellowMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0x713f12,
      emissiveIntensity: 0.25,
      roughness: 0.28,
      flatShading: true,
    });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 0.65, 6), yellowMat);
    stem.position.y = 0.85;
    g.add(stem);

    for (let i = 0; i < 3; i += 1) {
      const a = (Math.PI * 2 * i) / 3;
      const peel = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.15, 5), yellowMat);
      peel.position.set(Math.cos(a) * 0.48, 0.36, Math.sin(a) * 0.48);
      peel.rotation.z = Math.cos(a) * 1.12;
      peel.rotation.x = -Math.sin(a) * 1.12;
      g.add(peel);
    }

    const aura = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.4, 16), this.violetAuraMat);
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.08;
    g.add(aura);
    return g;
  }

  /** Red-and-white striped wooden festival barrier draped in neon magenta-cyan cloth */
  private buildDhakaBarricade(): THREE.Group {
    const g = new THREE.Group();
    for (const sx of [-1.45, 1.45]) {
      const legA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.75, 0.22), this.woodMat);
      legA.position.set(sx, 0.8, 0.26);
      legA.rotation.x = -0.26;
      g.add(legA);

      const legB = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.75, 0.22), this.woodMat);
      legB.position.set(sx, 0.8, -0.26);
      legB.rotation.x = 0.26;
      g.add(legB);
    }

    for (const sy of [0.55, 1.25]) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.34, 0.16), this.dhakaStripeMat);
      plank.position.set(0, sy, 0.18);
      plank.castShadow = true;
      g.add(plank);
    }

    const clothMat = new THREE.MeshStandardMaterial({
      color: 0xd946ef,
      emissive: 0x86198f,
      emissiveIntensity: 0.7,
      flatShading: true,
    });
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.62, 0.08), clothMat);
    cloth.position.set(0, 1.12, 0.3);
    g.add(cloth);
    return g;
  }

  /** Floating ornate brass mask with crescent horns and cyan teardrop bells */
  private buildJhumkaTotem(): THREE.Group {
    const g = new THREE.Group();
    const mask = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), this.brassMat);
    mask.position.y = 1.65;
    mask.scale.set(1.05, 1.18, 0.55);
    g.add(mask);

    for (const sx of [-1, 1] as const) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.65, 5), this.brassMat);
      horn.position.set(sx * 0.58, 2.38, 0);
      horn.rotation.z = -sx * 0.45;
      g.add(horn);

      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.12), this.cyanGlow);
      eye.position.set(sx * 0.28, 1.72, 0.38);
      g.add(eye);

      const bell = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), this.cyanGlow);
      bell.position.set(sx * 0.78, 1.05, 0);
      g.add(bell);
    }

    const centerBell = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), this.cyanGlow);
    centerBell.position.set(0, 0.62, 0);
    g.add(centerBell);
    return g;
  }

  /** Cursed flickering violet coin trap */
  private buildFakeCoin(): THREE.Group {
    const g = new THREE.Group();
    g.userData.spin = true;
    const fakeMat = new THREE.MeshStandardMaterial({
      color: 0xc084fc,
      emissive: 0x7e22ce,
      emissiveIntensity: 1.0,
      metalness: 0.75,
      roughness: 0.25,
      flatShading: true,
    });
    for (const ox of [-0.95, 0, 0.95]) {
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.14, 10), fakeMat);
      coin.rotation.x = Math.PI / 2;
      coin.position.set(ox, 1.25, 0);
      g.add(coin);
    }
    return g;
  }
}
