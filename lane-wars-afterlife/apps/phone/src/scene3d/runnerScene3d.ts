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
import {
  TEAM_SEA_A,
  TEAM_SEA_B,
  buildPuffyCloud,
  buildSeaBuoy,
  buildSurfboard,
  buildTropicalIsland,
  makeSunsetOceanSkyTexture,
  type SurfGesture,
} from './surfProps.js';

export interface RunnerRenderer {
  update(next: RunnerCanvasState): void;
  triggerLocalAction(action: ActionType): void;
  triggerGesture?(gesture: SurfGesture): void;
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
const Z_PER_SEC_BASE = 13.5;

const TEAM_PLANK_TINT = TEAM_SEA_A;
const TEAM_PLANK_ALT = TEAM_SEA_B;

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

  private readonly surfGroup = new THREE.Group();
  private readonly splashRing: THREE.Mesh;
  private splashPulseStartPerf = -10000;
  private surfboard: THREE.Group | null = null;
  private activeGesture: SurfGesture | null = null;
  private gestureStartPerf = 0;
  private gestureUntilPerf = 0;
  private jumpStartPerf = -10000;
  private jumpUntilPerf = -10000;
  private wasJumping = false;
  private landingSplashed = false;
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
    this.scene.background = makeSunsetOceanSkyTexture();
    this.scene.fog = new THREE.FogExp2(0x38bdf8, 0.011);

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

    // Bright sunny tropical ocean lighting rig
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0284c7, 1.35);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.65);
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
    this.scene.add(this.surfGroup);

    // Expanding sea-foam splash ring on Ollie takeoff & splashdown
    this.splashRing = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 1.35, 18),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.splashRing.rotation.x = -Math.PI / 2;
    this.splashRing.position.set(0, 0.06, 0.1);
    this.scene.add(this.splashRing);

    this.scene.add(this.obstacleLayer);
    this.scene.add(this.hazardLayer);

    // Default red runner before first snapshot arrives so canvas is immediately rich
    this.ensureRunnerTeam('red');
    startPreloadGltfAssets(() => this.onGltfLoaded());
    this.resizeIfNeeded();
  }

  private buildSkyAndStars(): void {
    // Big cheerful golden tropical sun
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(6.2, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, fog: false }),
    );
    sun.position.set(14, 14, -70);
    this.scene.add(sun);

    const sunHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 28),
      new THREE.MeshBasicMaterial({
        map: makeRadialGlowTexture('rgba(253, 224, 71, 0.52)', 'rgba(251, 146, 60, 0.16)'),
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    sunHalo.position.set(14, 14, -71);
    this.scene.add(sunHalo);

    // Puffy low-poly tropical clouds
    const cloudCoords: Array<[number, number, number, number]> = [
      [-15, 18, -56, 1.3],
      [2, 22, -62, 1.55],
      [20, 21, -54, 1.1],
      [-24, 13, -48, 0.95],
    ];
    for (const [cx, cy, cz, cs] of cloudCoords) {
      const c = buildPuffyCloud(cs);
      c.position.set(cx, cy, cz);
      this.scene.add(c);
    }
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
    // Endless bright turquoise ocean floor extending to horizon
    const oceanBase = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 150),
      new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.25, metalness: 0.12 }),
    );
    oceanBase.rotation.x = -Math.PI / 2;
    oceanBase.position.set(0, -0.18, -28);
    this.scene.add(oceanBase);

    // Scrolling surf lane wave crests (zero railway planks!)
    const waveGeo = new THREE.BoxGeometry(DECK_WIDTH + 0.4, 0.16, PLANK_SPACING - 0.18);
    const foamStripeGeo = new THREE.BoxGeometry(DECK_WIDTH * 0.52, 0.19, 0.14);
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.65 });
    for (let i = 0; i < PLANK_COUNT; i += 1) {
      const wave = new THREE.Mesh(waveGeo, i % 2 === 0 ? this.plankMatA : this.plankMatB);
      wave.position.set(0, -0.06, TRACK_MAX_Z - i * PLANK_SPACING);
      wave.receiveShadow = true;
      if (i % 3 === 0) {
        const crest = new THREE.Mesh(foamStripeGeo, foamMat);
        crest.position.set(i % 6 === 0 ? -0.55 : 0.55, 0.02, -0.2);
        wave.add(crest);
      }
      this.scene.add(wave);
      this.planks.push(wave);
    }

    // Floating team-colored surf lane divider ropes (no steel tram rails!)
    const ropeGeo = new THREE.BoxGeometry(0.26, 0.18, TRACK_SPAN + 6);
    for (const cx of [-DECK_WIDTH / 2 - 0.12, DECK_WIDTH / 2 + 0.12]) {
      const rope = new THREE.Mesh(ropeGeo, this.borderRailMat);
      rope.position.set(cx, 0.06, (TRACK_MIN_Z + TRACK_MAX_Z) / 2);
      this.scene.add(rope);
    }
  }

  private buildLanterns(): void {
    for (let i = 0; i < LANTERN_PAIRS; i += 1) {
      for (const side of [-1, 1] as const) {
        const buoy = buildSeaBuoy(side);
        buoy.position.set(side * 3.45, 0, TRACK_MAX_Z - 4 - i * LANTERN_SPACING);
        this.scene.add(buoy);
        this.lanternPosts.push(buoy);
      }
    }
  }

  private buildTents(): void {
    for (let i = 0; i < TENT_PAIRS; i += 1) {
      for (const side of [-1, 1] as const) {
        const island = buildTropicalIsland(i + (side > 0 ? 1 : 0), side);
        island.position.set(side * 8.6, -0.2, TRACK_MAX_Z - 8 - i * TENT_SPACING);
        this.scene.add(island);
        this.tents.push(island);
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
      this.surfGroup.remove(this.runnerRig.root);
      disposeObjectTree(this.runnerRig.root);
      this.runnerRig = null;
    }
    if (this.runnerGltf) {
      this.surfGroup.remove(this.runnerGltf);
      this.runnerGltf = null;
    }
    if (this.surfboard) {
      this.surfGroup.remove(this.surfboard);
      disposeObjectTree(this.surfboard);
      this.surfboard = null;
    }

    this.surfboard = buildSurfboard(team);
    this.surfGroup.add(this.surfboard);

    const gltf = cloneRunnerGltf(team);
    if (gltf) {
      this.runnerGltf = gltf;
      this.runnerGltf.userData.surfLocked = true;
      this.runnerGltf.position.set(0, 0.14, 0);
      this.runnerGltf.rotation.y = 0.28;
      this.surfGroup.add(this.runnerGltf);
    } else {
      this.runnerRig = buildRunnerModel(team);
      this.runnerRig.root.position.set(0, 0.14, 0);
      this.runnerRig.root.rotation.y = 0.28;
      this.surfGroup.add(this.runnerRig.root);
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
    this.state.actionUntilPerf = performance.now() + 780;
    if (action === 'jump') {
      const now = performance.now();
      this.jumpStartPerf = now;
      this.jumpUntilPerf = now + 760;
      this.landingSplashed = false;
      this.splashPulseStartPerf = now;
    }
  }

  triggerGesture(gesture: SurfGesture): void {
    this.activeGesture = gesture;
    this.gestureStartPerf = performance.now();
    this.gestureUntilPerf = this.gestureStartPerf + 1100;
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
    return Z_PER_SEC_BASE + Math.min(7.5, beat * 0.09);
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
      this.lanternPosts[i]!.position.y = Math.sin(this.animTimeSec * 3.1 + i * 1.4) * 0.12;
      this.lanternPosts[i]!.rotation.z = Math.sin(this.animTimeSec * 2.4 + i) * 0.11;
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

    // Runner animation (feet glued to surfboard deck via surfLocked = true!)
    if (this.runnerGltf) {
      animateGltfRunner(this.runnerGltf, act, dtSec, paused);
    } else if (this.runnerRig) {
      animateRunnerRig(this.runnerRig, act, this.animTimeSec, paused);
      // Keep procedural rig feet grounded on the board during Jump too
      if (act === 'jump') {
        this.runnerRig.root.position.y = 0.14;
      }
    }

    // Trigger Ollie curve if server snapshot reports jump without prior local tap
    if (act === 'jump' && !this.wasJumping && nowPerf >= this.jumpUntilPerf) {
      this.jumpStartPerf = nowPerf;
      this.jumpUntilPerf = nowPerf + 760;
      this.landingSplashed = false;
      this.splashPulseStartPerf = nowPerf;
    }
    this.wasJumping = act === 'jump';

    // 5-phase Surf Ollie Biomechanics (board + rider launch & land together!)
    const waveBob = paused ? 0 : Math.sin(this.animTimeSec * 4.6) * 0.08;
    const carveRoll = paused ? 0 : Math.sin(this.animTimeSec * 2.8) * 0.09;
    let jumpAirY = 0;
    let jumpPitchX = 0;
    let jumpRollZ = 0;
    let jumpYawY = 0;

    if (nowPerf < this.jumpUntilPerf && !paused) {
      const t = Math.min(1, Math.max(0, (nowPerf - this.jumpStartPerf) / 760));
      if (t < 0.13) {
        // Phase 1: Pre-load crouch pressing tail into wave
        const k = t / 0.13;
        jumpAirY = -0.09 * Math.sin(k * Math.PI * 0.5);
        jumpPitchX = 0.12 * k;
      } else if (t < 0.88) {
        // Phase 2-4: Crisp parabolic Ollie arc (snap nose up -> level/bank -> nose-down entry!)
        const u = (t - 0.13) / 0.75;
        jumpAirY = 4 * 1.72 * u * (1 - u);
        if (u < 0.28) {
          const k = u / 0.28;
          jumpPitchX = 0.12 + 0.34 * Math.sin(k * Math.PI * 0.5); // tail snap nose-up ~26 deg!
        } else if (u < 0.65) {
          const k = (u - 0.28) / 0.37;
          jumpPitchX = THREE.MathUtils.lerp(0.46, -0.04, k); // level out mid-air
          jumpRollZ = 0.22 * Math.sin(k * Math.PI); // stylish heel-carve bank
          jumpYawY = 0.16 * Math.sin(k * Math.PI); // subtle surf tweak
        } else {
          const k = (u - 0.65) / 0.35;
          jumpPitchX = THREE.MathUtils.lerp(-0.04, -0.24, k); // nose down for smooth wave entry
        }
      } else {
        // Phase 5: Splash absorption knee-bend dip
        if (!this.landingSplashed) {
          this.landingSplashed = true;
          this.splashPulseStartPerf = nowPerf;
        }
        const k = (t - 0.88) / 0.12;
        jumpAirY = -0.14 * Math.sin(k * Math.PI);
        jumpPitchX = -0.12 * (1 - k);
      }
    }

    const lift = Math.max(0, jumpAirY);
    let gSpinY = 0;
    let gRollZ = 0;
    let gPitchX = act === 'slide' ? -0.16 : 0.04;
    let gBounceY = 0;
    if (this.activeGesture && nowPerf < this.gestureUntilPerf) {
      const p = (nowPerf - this.gestureStartPerf) / 1100;
      const ease = Math.sin(p * Math.PI);
      if (this.activeGesture === 'shaka') {
        gSpinY = p * Math.PI * 2;
        gRollZ = ease * 0.35;
        gBounceY = ease * 0.55;
      } else if (this.activeGesture === 'quack') {
        gBounceY = Math.abs(Math.sin(p * Math.PI * 6)) * 0.65;
        gRollZ = Math.sin(p * Math.PI * 8) * 0.26;
      } else if (this.activeGesture === 'salsa') {
        gSpinY = Math.sin(p * Math.PI * 5) * 0.58;
        gRollZ = Math.sin(p * Math.PI * 5) * 0.3;
      } else if (this.activeGesture === 'derp') {
        gPitchX = Math.sin(p * Math.PI * 6) * 0.45;
        gRollZ = Math.cos(p * Math.PI * 7) * 0.52;
        gBounceY = ease * 0.32;
      }
    } else {
      this.activeGesture = null;
    }

    const totalAirY = lift + gBounceY;
    this.surfGroup.position.set(
      Math.sin(this.animTimeSec * 2.2) * (paused ? 0 : 0.14),
      waveBob + jumpAirY + gBounceY,
      0,
    );
    this.surfGroup.rotation.set(
      gPitchX + jumpPitchX,
      gSpinY + jumpYawY,
      carveRoll + gRollZ + jumpRollZ,
    );

    if (this.surfboard) {
      const wake = this.surfboard.getObjectByName('surfWake');
      if (wake) {
        // Hide water wake cleanly while airborne; flare white spray on landing & dash!
        wake.visible = totalAirY < 0.28;
        const flare = nowPerf - this.splashPulseStartPerf < 280 ? 1.55 : 1.0;
        const ws = (0.9 + Math.sin(this.animTimeSec * 14) * 0.14) * flare;
        wake.scale.set(ws, 1, (act === 'dash' ? 1.45 : 1.0) * flare);
      }
    }

    // Animate sea-foam splash ring on Ollie takeoff & landing
    const splashAge = (nowPerf - this.splashPulseStartPerf) / 420;
    const splashMat = this.splashRing.material as THREE.MeshBasicMaterial;
    if (splashAge >= 0 && splashAge < 1) {
      const s = 0.75 + splashAge * 2.25;
      this.splashRing.scale.set(s, s, 1);
      splashMat.opacity = (1 - splashAge) * 0.78;
    } else {
      splashMat.opacity = 0;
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
