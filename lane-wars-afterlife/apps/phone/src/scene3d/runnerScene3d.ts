import {
  TEAM_META,
  type ActionType,
  type HazardKind,
  type ObstacleKind,
  type TeamId,
} from '@lane-wars/shared';
import * as THREE from 'three';
import type { RunnerCanvasState } from '../runnerCanvas.js';
import { animateRunnerRig, buildRunnerModel, type RunnerRig } from './characters.js';
import {
  animateGltfRunner,
  cloneHazardGltf,
  cloneObstacleGltf,
  cloneRunnerGltf,
  hasRunnerGltf,
  startPreloadGltfAssets,
} from './gltfAssets.js';
import { HazardMeshFactory } from './hazards.js';

export interface RunnerRenderer {
  update(next: RunnerCanvasState): void;
  triggerLocalAction(action: ActionType): void;
  triggerHitFlash(): void;
  start(): void;
  stop(): void;
  dispose?(): void;
}

const DECK_WIDTH = 5.4;
const PLANK_SPACING = 1.25;
const PLANK_COUNT = 52;
const TRACK_MIN_Z = -56;
const TRACK_MAX_Z = 9;
const TRACK_SPAN = TRACK_MAX_Z - TRACK_MIN_Z;
const LANTERN_SPACING = 9.5;
const LANTERN_PAIRS = 7;
const TENT_SPACING = 14;
const TENT_PAIRS = 5;
const Z_PER_SEC_BASE = 18.5;

const TEAM_PLANK_TINT: Record<TeamId, number> = {
  red: 0x5c2f3b,
  blue: 0x2d3a61,
  green: 0x264c41,
};

const TEAM_PLANK_ALT: Record<TeamId, number> = {
  red: 0x48222e,
  blue: 0x222c4c,
  green: 0x1b3a32,
};

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry.dispose();
      const mat = child.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat.dispose();
      }
    }
  });
}

function makeRadialGlowTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  grad.addColorStop(0.0, innerRgba);
  grad.addColorStop(0.45, midRgba);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSkyGradientTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#0a0618');
  grad.addColorStop(0.32, '#1f1042');
  grad.addColorStop(0.62, '#3d1d6b');
  grad.addColorStop(0.84, '#241245');
  grad.addColorStop(1.0, '#120826');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Option A "Low-Poly Haunted Carnival" real-time 3D runner view powered by Three.js.
 * Renders the unique Red/Blue/Green runner facing -Z away from the phone camera,
 * scrolling boardwalk, distant rotating Ferris wheel, tents, lanterns, road hurdles,
 * and Ghost Legion hazards.
 */
export class RunnerScene3D implements RunnerRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hazardFactory: HazardMeshFactory;

  private readonly planks: THREE.Mesh[] = [];
  private readonly plankMatA: THREE.MeshStandardMaterial;
  private readonly plankMatB: THREE.MeshStandardMaterial;
  private readonly borderRailMat: THREE.MeshStandardMaterial;
  private readonly lanternPosts: THREE.Group[] = [];
  private readonly tents: THREE.Group[] = [];
  private readonly ferrisWheel: THREE.Group;
  private readonly rimLight: THREE.PointLight;
  private readonly contactShadow: THREE.Mesh;
  private readonly dashStreaks: THREE.Group;
  private readonly hitFlashMat: THREE.MeshBasicMaterial;
  private readonly obstaclePool = new Map<string, { group: THREE.Group; kind: ObstacleKind }>();
  private readonly hazardPool = new Map<
    string,
    { group: THREE.Group; kind: HazardKind; disguised?: boolean }
  >();
  private readonly obstacleLayer = new THREE.Group();
  private readonly hazardLayer = new THREE.Group();

  private runnerRig: RunnerRig | null = null;
  private runnerGltf: THREE.Group | null = null;
  private currentTeam: TeamId | null = null;
  private state: RunnerCanvasState | null = null;
  private lastServerUpdatePerf = 0;
  private lastFramePerf = 0;
  private scrollDistance = 0;
  private animTimeSec = 0;
  private lastCssW = 0;
  private lastCssH = 0;
  private rafId: number | null = null;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = makeSkyGradientTexture();
    this.scene.fog = new THREE.FogExp2(0x1b0e36, 0.0175);

    this.camera = new THREE.PerspectiveCamera(58, 0.72, 0.1, 140);
    this.camera.position.set(0, 4.45, 7.1);
    this.camera.lookAt(0, 1.55, -13);

    // Camera-attached hit flash overlay plane (zero extra DOM needed)
    this.hitFlashMat = new THREE.MeshBasicMaterial({
      color: 0xff4d5a,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });
    const flashPlane = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), this.hitFlashMat);
    flashPlane.position.set(0, 0, -0.5);
    flashPlane.renderOrder = 999;
    this.camera.add(flashPlane);
    this.scene.add(this.camera);

    // Lighting rig: twilight hemisphere + warm carnival key + cyan rim + team trail light
    const hemi = new THREE.HemisphereLight(0xb8a3ff, 0x2c174d, 1.05);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe4b5, 1.55);
    keyLight.position.set(7.5, 14, 9.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -7;
    keyLight.shadow.camera.right = 7;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -8;
    keyLight.shadow.bias = -0.001;
    this.scene.add(keyLight);

    const backRim = new THREE.DirectionalLight(0x67e8f9, 0.65);
    backRim.position.set(-6, 7, -14);
    this.scene.add(backRim);

    this.rimLight = new THREE.PointLight(0xff4d5a, 4.2, 16, 1.4);
    this.rimLight.position.set(0, 3.0, 2.8);
    this.scene.add(this.rimLight);

    this.hazardFactory = new HazardMeshFactory();

    // Environment materials
    this.plankMatA = new THREE.MeshStandardMaterial({
      color: TEAM_PLANK_TINT.red,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    });
    this.plankMatB = new THREE.MeshStandardMaterial({
      color: TEAM_PLANK_ALT.red,
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
    });
    this.borderRailMat = new THREE.MeshStandardMaterial({
      color: 0xff4d5a,
      emissive: 0xff4d5a,
      emissiveIntensity: 1.35,
      roughness: 0.3,
      flatShading: true,
    });

    this.buildSkyAndStars();
    this.ferrisWheel = this.buildFerrisWheel();
    this.scene.add(this.ferrisWheel);
    this.buildTrack();
    this.buildLanterns();
    this.buildTents();

    // Grounded contact shadow beneath runner
    this.contactShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.72, 16),
      new THREE.MeshBasicMaterial({
        color: 0x090414,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0, 0.04, 0);
    this.scene.add(this.contactShadow);

    // Dash speed streak lines around runner
    this.dashStreaks = this.buildDashStreaks();
    this.scene.add(this.dashStreaks);

    this.scene.add(this.obstacleLayer);
    this.scene.add(this.hazardLayer);

    // Default red runner before first snapshot arrives so canvas is immediately rich
    this.ensureRunnerTeam('red');
    startPreloadGltfAssets(() => this.onGltfLoaded());
    this.resizeIfNeeded();
  }

  private buildSkyAndStars(): void {
    // Glowing moon in upper right sky
    const moon = new THREE.Mesh(
      new THREE.CircleGeometry(4.4, 24),
      new THREE.MeshBasicMaterial({ color: 0xfef3c7, fog: false }),
    );
    moon.position.set(16, 20, -68);
    this.scene.add(moon);

    const moonHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 20),
      new THREE.MeshBasicMaterial({
        map: makeRadialGlowTexture('rgba(253, 230, 138, 0.42)', 'rgba(253, 230, 138, 0.10)'),
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    moonHalo.position.set(16, 20, -69);
    this.scene.add(moonHalo);

    // Soft radial horizon violet glow (no hard circle edge)
    const mistGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 38),
      new THREE.MeshBasicMaterial({
        map: makeRadialGlowTexture('rgba(168, 85, 247, 0.36)', 'rgba(126, 34, 206, 0.14)'),
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    mistGlow.position.set(0, 6.5, -62);
    this.scene.add(mistGlow);

    // Subtle low-poly stars
    const starPositions: number[] = [];
    for (let i = 0; i < 64; i += 1) {
      const x = (Math.sin(i * 78.233) * 0.5) * 90;
      const y = 10 + Math.abs(Math.cos(i * 45.164)) * 30;
      const z = -55 - (i % 12) * 2.5;
      starPositions.push(x, y, z);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xfef3c7, size: 0.45, fog: false }),
    );
    this.scene.add(stars);
  }

  private buildFerrisWheel(): THREE.Group {
    const root = new THREE.Group();
    root.position.set(-10.5, 11.5, -56);

    const frameMat = new THREE.MeshBasicMaterial({ color: 0x3b1f63, fog: true });
    const glowRimMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, fog: true });

    const wheel = new THREE.Group();
    wheel.name = 'wheelRotor';
    const outer = new THREE.Mesh(new THREE.TorusGeometry(9.2, 0.28, 6, 20), glowRimMat);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.18, 6, 16), frameMat);
    wheel.add(outer, inner);

    for (let i = 0; i < 12; i += 1) {
      const a = (Math.PI * 2 * i) / 12;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.16, 18.2, 0.16), frameMat);
      spoke.rotation.z = a;
      wheel.add(spoke);

      const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), glowRimMat);
      pod.position.set(Math.cos(a) * 9.2, Math.sin(a) * 9.2, 0.2);
      wheel.add(pod);
    }
    root.add(wheel);

    // Support A-frame legs
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 15, 0.55), frameMat);
      leg.position.set(s * 3.8, -6.5, -0.4);
      leg.rotation.z = s * 0.28;
      root.add(leg);
    }
    return root;
  }

  private buildTrack(): void {
    // Ground abyss beneath boardwalk
    const abyss = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 120),
      new THREE.MeshBasicMaterial({ color: 0x0e071f }),
    );
    abyss.rotation.x = -Math.PI / 2;
    abyss.position.set(0, -0.55, -24);
    this.scene.add(abyss);

    // Sub-deck dark wooden stringers
    const deckBase = new THREE.Mesh(
      new THREE.BoxGeometry(DECK_WIDTH + 0.3, 0.4, TRACK_SPAN + 6),
      new THREE.MeshStandardMaterial({ color: 0x1a0e30, roughness: 0.95 }),
    );
    deckBase.position.set(0, -0.28, (TRACK_MIN_Z + TRACK_MAX_Z) / 2);
    deckBase.receiveShadow = true;
    this.scene.add(deckBase);

    // Scrolling wooden boardwalk planks
    const plankGeo = new THREE.BoxGeometry(DECK_WIDTH, 0.14, PLANK_SPACING - 0.12);
    for (let i = 0; i < PLANK_COUNT; i += 1) {
      const plank = new THREE.Mesh(plankGeo, i % 2 === 0 ? this.plankMatA : this.plankMatB);
      plank.position.set(0, -0.07, TRACK_MAX_Z - i * PLANK_SPACING);
      plank.receiveShadow = true;
      this.scene.add(plank);
      this.planks.push(plank);
    }

    // Metallic tram rails inside the boardwalk
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.85,
      roughness: 0.3,
      flatShading: true,
    });
    const railGeo = new THREE.BoxGeometry(0.14, 0.1, TRACK_SPAN + 6);
    for (const rx of [-1.25, 1.25]) {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(rx, 0.04, (TRACK_MIN_Z + TRACK_MAX_Z) / 2);
      this.scene.add(rail);
    }

    // Glowing outer team-colored curb rails
    const curbGeo = new THREE.BoxGeometry(0.24, 0.22, TRACK_SPAN + 6);
    for (const cx of [-DECK_WIDTH / 2 - 0.06, DECK_WIDTH / 2 + 0.06]) {
      const curb = new THREE.Mesh(curbGeo, this.borderRailMat);
      curb.position.set(cx, 0.08, (TRACK_MIN_Z + TRACK_MAX_Z) / 2);
      this.scene.add(curb);
    }
  }

  private buildLanterns(): void {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x261f33, metalness: 0.6, roughness: 0.5, flatShading: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc864 });

    for (let i = 0; i < LANTERN_PAIRS; i += 1) {
      for (const side of [-1, 1] as const) {
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 3.8, 5), postMat);
        pole.position.y = 1.9;
        g.add(pole);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.08), postMat);
        arm.position.set(-side * 0.26, 3.65, 0);
        g.add(arm);

        const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), glowMat);
        lamp.position.set(-side * 0.52, 3.4, 0);
        g.add(lamp);

        g.position.set(side * 3.3, 0, TRACK_MAX_Z - 4 - i * LANTERN_SPACING);
        this.scene.add(g);
        this.lanternPosts.push(g);
      }
    }
  }

  private buildTents(): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x261342, roughness: 0.85, flatShading: true });
    const roofA = new THREE.MeshStandardMaterial({ color: 0x5b21b6, roughness: 0.72, flatShading: true });
    const roofB = new THREE.MeshStandardMaterial({ color: 0x991b3b, roughness: 0.72, flatShading: true });
    const trimMat = new THREE.MeshBasicMaterial({ color: 0xf4c44e });

    for (let i = 0; i < TENT_PAIRS; i += 1) {
      for (const side of [-1, 1] as const) {
        const g = new THREE.Group();
        const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 3.2, 7), bodyMat);
        base.position.y = 1.6;
        g.add(base);

        const roof = new THREE.Mesh(new THREE.ConeGeometry(3.1, 3.8, 7), (i + (side > 0 ? 1 : 0)) % 2 === 0 ? roofA : roofB);
        roof.position.y = 5.0;
        g.add(roof);

        const flag = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), trimMat);
        flag.position.y = 7.05;
        g.add(flag);

        g.position.set(side * 7.8, -0.4, TRACK_MAX_Z - 8 - i * TENT_SPACING);
        this.scene.add(g);
        this.tents.push(g);
      }
    }
  }

  private buildDashStreaks(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.75,
    });
    const positions = [
      [-1.05, 1.5, 0.2],
      [1.05, 1.7, 0.4],
      [-0.75, 0.8, 0.7],
      [0.85, 0.9, -0.2],
      [0, 2.35, 0.5],
    ];
    for (const [x, y, z] of positions) {
      const streak = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 2.2), mat);
      streak.position.set(x!, y!, z!);
      g.add(streak);
    }
    g.visible = false;
    return g;
  }

  private onGltfLoaded(): void {
    if (this.disposed) return;
    if (this.currentTeam && !this.runnerGltf && hasRunnerGltf(this.currentTeam)) {
      const team = this.currentTeam;
      this.currentTeam = null;
      this.ensureRunnerTeam(team);
    }
    // Clear any procedural pooled meshes so they upgrade to Blender GLBs on next frame
    for (const [k, entry] of this.obstaclePool.entries()) {
      if (!entry.group.userData.isGltf) {
        this.obstacleLayer.remove(entry.group);
        this.obstaclePool.delete(k);
      }
    }
    for (const [k, entry] of this.hazardPool.entries()) {
      if (!entry.group.userData.isGltf) {
        this.hazardLayer.remove(entry.group);
        this.hazardPool.delete(k);
      }
    }
  }

  private ensureRunnerTeam(team: TeamId): void {
    if (this.currentTeam === team && (this.runnerRig || this.runnerGltf)) return;
    this.currentTeam = team;

    if (this.runnerRig) {
      this.scene.remove(this.runnerRig.root);
      disposeObjectTree(this.runnerRig.root);
      this.runnerRig = null;
    }
    if (this.runnerGltf) {
      this.scene.remove(this.runnerGltf);
      this.runnerGltf = null;
    }

    const gltf = cloneRunnerGltf(team);
    if (gltf) {
      this.runnerGltf = gltf;
      this.runnerGltf.position.set(0, 0, 0);
      this.scene.add(this.runnerGltf);
    } else {
      this.runnerRig = buildRunnerModel(team);
      this.runnerRig.root.position.set(0, 0, 0);
      this.scene.add(this.runnerRig.root);
    }

    const teamHex = new THREE.Color(TEAM_META[team].color);
    this.borderRailMat.color.copy(teamHex);
    this.borderRailMat.emissive.copy(teamHex);
    this.rimLight.color.copy(teamHex);
    this.plankMatA.color.setHex(TEAM_PLANK_TINT[team]);
    this.plankMatB.color.setHex(TEAM_PLANK_ALT[team]);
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
    this.ensureRunnerTeam(next.team);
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
    if (this.rafId !== null || this.disposed) return;
    this.lastFramePerf = performance.now();
    const loop = (now: number) => {
      if (this.disposed) return;
      this.renderFrame(now);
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

  dispose(): void {
    this.disposed = true;
    this.stop();
    for (const entry of this.obstaclePool.values()) {
      this.obstacleLayer.remove(entry.group);
    }
    this.obstaclePool.clear();
    for (const entry of this.hazardPool.values()) {
      this.hazardLayer.remove(entry.group);
    }
    this.hazardPool.clear();
    if (this.runnerRig) {
      disposeObjectTree(this.runnerRig.root);
      this.runnerRig = null;
    }
    this.renderer.dispose();
  }

  private resizeIfNeeded(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(200, Math.floor(rect.width));
    const cssH = Math.max(180, Math.floor(rect.height));
    if (cssW === this.lastCssW && cssH === this.lastCssH) return;
    this.lastCssW = cssW;
    this.lastCssH = cssH;
    this.renderer.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / cssH;
    this.camera.updateProjectionMatrix();
  }

  private getZPerSec(): number {
    const beat = this.state?.beat ?? 0;
    return Z_PER_SEC_BASE + Math.min(11.5, beat * 0.14);
  }

  private syncObstacles(elapsedSinceSnapMs: number, spinPhase: number): void {
    const state = this.state;
    const seen = new Set<string>();
    const zPerSec = this.getZPerSec();

    if (state) {
      for (const obs of state.obstacles) {
        const key = `${state.team}:${state.beat + obs.beatOffset}:${obs.obstacle}`;
        seen.add(key);

        let entry = this.obstaclePool.get(key);
        if (!entry || entry.kind !== obs.obstacle) {
          if (entry) this.obstacleLayer.remove(entry.group);
          const group = cloneObstacleGltf(obs.obstacle) ?? this.hazardFactory.buildObstacle(obs.obstacle);
          entry = { group, kind: obs.obstacle };
          this.obstaclePool.set(key, entry);
          this.obstacleLayer.add(group);
        }

        const etaNowMs = obs.etaMs - elapsedSinceSnapMs;
        const z = -(etaNowMs / 1000) * zPerSec;
        entry.group.visible = z >= TRACK_MIN_Z + 2 && z <= 4.2;
        entry.group.position.set(0, 0, z);

        if (entry.group.userData.spin) {
          let coinIdx = 0;
          entry.group.traverse((child) => {
            if (child.name.includes('Coin_') || (!entry!.group.userData.isGltf && child.parent === entry!.group)) {
              child.rotation.y = entry!.group.userData.isGltf ? spinPhase * 2.6 + coinIdx * 0.7 : 0;
              if (!entry!.group.userData.isGltf) child.rotation.z = spinPhase * 2.6 + coinIdx * 0.7;
              coinIdx += 1;
            }
          });
        }
      }
    }

    for (const [key, entry] of this.obstaclePool.entries()) {
      if (!seen.has(key)) {
        this.obstacleLayer.remove(entry.group);
        this.obstaclePool.delete(key);
      }
    }
  }

  private syncHazards(elapsedSinceSnapMs: number, spinPhase: number): void {
    const state = this.state;
    const seen = new Set<string>();
    const zPerSec = this.getZPerSec();

    if (state) {
      const count = state.ghostHazards.length;
      state.ghostHazards.forEach((haz, index) => {
        seen.add(haz.id);
        const remMs = Math.max(-280, haz.telegraphRemainingMs - elapsedSinceSnapMs);
        const disguised = haz.hazard === 'fake_coin' && remMs > 380;
        let entry = this.hazardPool.get(haz.id);
        if (!entry || entry.kind !== haz.hazard || Boolean(entry.disguised) !== disguised) {
          if (entry) this.hazardLayer.remove(entry.group);
          const group = disguised
            ? (cloneObstacleGltf('coin_line') ?? this.hazardFactory.buildObstacle('coin_line'))
            : (cloneHazardGltf(haz.hazard) ?? this.hazardFactory.buildHazard(haz.hazard));
          entry = { group, kind: haz.hazard, disguised };
          this.hazardPool.set(haz.id, entry);
          this.hazardLayer.add(group);
        }

        const z = Math.max(TRACK_MIN_Z + 4, -(remMs / 1000) * (zPerSec * 0.92) - (haz.isCombo ? 1.4 : 0));
        const laneSpread = count === 1 ? 0 : (index - (count - 1) / 2) * 1.45;
        entry.group.visible = true;
        entry.group.position.set(laneSpread, 0, z);

        if (haz.hazard === 'jhumka') {
          entry.group.position.y = Math.sin(spinPhase * 4.2 + index) * 0.16;
          entry.group.rotation.z = Math.sin(spinPhase * 2.8) * 0.08;
        }
        if (entry.group.userData.spin) {
          entry.group.children.forEach((child, idx) => {
            child.rotation.z = -spinPhase * 3.1 + idx * 0.8;
          });
        }
        entry.group.traverse((child) => {
          if (child.userData.spinZ) {
            child.rotation.z = spinPhase * 3.4;
          }
        });
      });
    }

    for (const [id, entry] of this.hazardPool.entries()) {
      if (!seen.has(id)) {
        this.hazardLayer.remove(entry.group);
        this.hazardPool.delete(id);
      }
    }
  }

  private renderFrame(nowPerf: number): void {
    this.resizeIfNeeded();

    const dtSec = Math.min(0.05, Math.max(0.001, (nowPerf - this.lastFramePerf) / 1000));
    this.lastFramePerf = nowPerf;

    const state = this.state;
    const paused = state?.paused ?? false;
    const act: ActionType = state && nowPerf < state.actionUntilPerf ? state.optimisticAction : 'hold';
    const speedMult = paused ? 0 : act === 'dash' ? 1.65 : 1.0;

    if (!paused) {
      this.animTimeSec += dtSec * speedMult;
      this.scrollDistance += dtSec * this.getZPerSec() * speedMult;
    }

    // Wrap boardwalk planks seamlessly toward +Z
    const plankWrapSpan = PLANK_COUNT * PLANK_SPACING;
    const plankOffset = this.scrollDistance % plankWrapSpan;
    for (let i = 0; i < this.planks.length; i += 1) {
      let z = TRACK_MAX_Z - i * PLANK_SPACING + plankOffset;
      while (z > TRACK_MAX_Z) z -= plankWrapSpan;
      this.planks[i]!.position.z = z;
    }

    // Wrap lantern posts
    const lanternSpan = LANTERN_PAIRS * LANTERN_SPACING;
    const lanternOff = this.scrollDistance % lanternSpan;
    for (let i = 0; i < this.lanternPosts.length; i += 1) {
      const pairIdx = Math.floor(i / 2);
      let z = TRACK_MAX_Z - 4 - pairIdx * LANTERN_SPACING + lanternOff;
      while (z > TRACK_MAX_Z + 1) z -= lanternSpan;
      this.lanternPosts[i]!.position.z = z;
    }

    // Wrap flanking carnival tents slowly for deep parallax
    const tentSpan = TENT_PAIRS * TENT_SPACING;
    const tentOff = (this.scrollDistance * 0.65) % tentSpan;
    for (let i = 0; i < this.tents.length; i += 1) {
      const pairIdx = Math.floor(i / 2);
      let z = TRACK_MAX_Z - 8 - pairIdx * TENT_SPACING + tentOff;
      while (z > TRACK_MAX_Z + 4) z -= tentSpan;
      this.tents[i]!.position.z = z;
    }

    // Distant rotating Ferris wheel
    const rotor = this.ferrisWheel.getObjectByName('wheelRotor');
    if (rotor) {
      rotor.rotation.z = this.animTimeSec * 0.14;
    }

    // Runner animation & grounded shadow scaling (real wall dtSec so Dash never hyper-accelerates!)
    let lift = 0;
    if (this.runnerGltf) {
      animateGltfRunner(this.runnerGltf, act, dtSec, paused);
      lift = Math.max(0, Number(this.runnerGltf.userData.animLift ?? 0));
    } else if (this.runnerRig) {
      animateRunnerRig(this.runnerRig, act, this.animTimeSec, paused);
      lift = Math.max(0, this.runnerRig.body.position.y - 1.02);
    }
    const shadowScale = Math.max(0.45, 1 - lift * 0.25);
    this.contactShadow.scale.set(shadowScale, shadowScale, 1);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.18, 0.52 - lift * 0.14);

    this.dashStreaks.visible = act === 'dash' && !paused;
    if (this.dashStreaks.visible) {
      this.dashStreaks.children.forEach((streak, idx) => {
        streak.position.z = ((this.animTimeSec * 22 + idx * 0.9) % 3.4) - 1.2;
      });
    }

    const elapsedSinceSnapMs =
      state && !paused ? Math.min(1200, Math.max(0, nowPerf - this.lastServerUpdatePerf)) : 0;
    this.syncObstacles(elapsedSinceSnapMs, this.animTimeSec);
    this.syncHazards(elapsedSinceSnapMs, this.animTimeSec);

    // Dynamic behind-the-runner camera feel (elevated sightline for approaching hurdles)
    const targetFov = act === 'dash' ? 64 : act === 'jump' ? 60 : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 0.16);
      this.camera.updateProjectionMatrix();
    }

    const targetCamY = act === 'jump' ? 4.85 : act === 'slide' ? 3.8 : 4.45;
    const runBob = paused ? 0 : Math.sin(this.animTimeSec * 11.5) * 0.05;
    let shakeX = 0;
    let shakeY = 0;
    if (state && nowPerf < state.hitFlashUntilPerf) {
      const ratio = (state.hitFlashUntilPerf - nowPerf) / 340;
      shakeX = (Math.random() - 0.5) * 0.42 * ratio;
      shakeY = (Math.random() - 0.5) * 0.34 * ratio;
      this.hitFlashMat.opacity = ratio * 0.42;
    } else {
      this.hitFlashMat.opacity = 0;
    }

    this.camera.position.x = shakeX;
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetCamY, 0.14) + runBob + shakeY;
    this.camera.position.z = 7.1;
    this.camera.lookAt(0, act === 'jump' ? 2.15 : 1.55, -13);
    if (state?.dizzyUntilPerf && nowPerf < state.dizzyUntilPerf) {
      const fade = Math.min(1, (state.dizzyUntilPerf - nowPerf) / 500);
      this.camera.rotation.z = Math.sin(this.animTimeSec * 9.5) * 0.085 * fade;
    }

    this.renderer.render(this.scene, this.camera);
  }
}
