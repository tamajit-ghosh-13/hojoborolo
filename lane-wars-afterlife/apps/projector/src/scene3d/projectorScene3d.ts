import {
  BEAT_MS,
  RUNNER_STATES,
  TEAM_META,
  TEAM_ORDER,
  type ActionType,
  type HazardKind,
  type ObstacleKind,
  type ServerProjectorMessage,
  type TeamId,
} from '@lane-wars/shared';
import * as THREE from 'three';
import { animateProjectorRunner, ProjectorAssetFactory, type ProjectorRunnerRig } from './assets3d.js';
import {
  animateGltfRunner,
  cloneHazardGltf,
  cloneObstacleGltf,
  cloneRunnerGltf,
  hasRunnerGltf,
  startPreloadGltfAssets,
} from './gltfAssets.js';

export type ProjectorFrameMsg = Extract<ServerProjectorMessage, { t: 'frame' }>;

const LANE_X: Record<TeamId, number> = {
  red: -7.8,
  blue: 0,
  green: 7.8,
};
const LANE_WIDTH = 5.6;
const PLANK_SPACING = 1.4;
const PLANK_COUNT = 46;
const TRACK_MIN_Z = -52;
const TRACK_MAX_Z = 12;
const TRACK_SPAN = TRACK_MAX_Z - TRACK_MIN_Z;
const Z_PER_BEAT = 11.5;

const TEAM_PLANK_A: Record<TeamId, number> = {
  red: 0x0e9bb0,
  blue: 0x0284c7,
  green: 0x0d9488,
};
const TEAM_PLANK_B: Record<TeamId, number> = {
  red: 0x0b7f96,
  blue: 0x0369a1,
  green: 0x0f766e,
};

function makeProjSurfboard(team: TeamId): THREE.Group {
  const g = new THREE.Group();
  const deckMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(TEAM_META[team].color),
    roughness: 0.25,
    flatShading: true,
  });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xfff8dc, roughness: 0.3, flatShading: true });
  const foamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.11, 2.35), deckMat);
  deck.position.set(0, 0.08, 0.02);
  g.add(deck);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.95, 4), deckMat);
  nose.rotation.set(-Math.PI / 2 - 0.18, Math.PI / 4, 0);
  nose.scale.set(1.25, 1.0, 0.22);
  nose.position.set(0, 0.15, -1.35);
  g.add(nose);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.125, 2.2), stripeMat);
  stripe.position.set(0, 0.085, -0.02);
  g.add(stripe);
  for (const s of [-1, 1] as const) {
    const wake = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 1.85), foamMat);
    wake.position.set(s * 0.56, 0.04, 1.5);
    wake.rotation.y = s * -0.24;
    g.add(wake);
  }
  return g;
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

function makeSkyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#0c4a6e');
  grad.addColorStop(0.28, '#0284c7');
  grad.addColorStop(0.55, '#38bdf8');
  grad.addColorStop(0.76, '#fde68a');
  grad.addColorStop(0.89, '#fb923c');
  grad.addColorStop(1.0, '#0e7490');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function runnerStateToAction(stateIdx: number): ActionType {
  const s = RUNNER_STATES[stateIdx] ?? 'run';
  if (s === 'jump') return 'jump';
  if (s === 'slide') return 'slide';
  if (s === 'dash') return 'dash';
  if (s === 'collect') return 'collect';
  return 'hold';
}

interface RunnerPoolEntry {
  rig: ProjectorRunnerRig | null;
  gltf: THREE.Group | null;
  rootObj: THREE.Group;
  shadow: THREE.Mesh;
  team: TeamId;
  labelEl: HTMLDivElement;
  nameEl: HTMLSpanElement;
  heartsEl: HTMLSpanElement;
}

interface RisingGhostEntry {
  mesh: THREE.Group;
  life: number;
  labelEl: HTMLDivElement;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

/**
 * Full-bleed Three.js 3D Haunted Carnival stadium scene for /projector.
 * Renders all 3 team boardwalks side by side, up to 100 individual Style A 3D runners
 * with non-overlapping floating username pills, live road hurdles, Ghost Legion traps,
 * sideline spectral ghosts, Ferris wheel, moon, lanterns, and elimination bursts.
 */
export class ProjectorScene3D {
  private readonly canvas: HTMLCanvasElement;
  private readonly labelsLayer: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly assets: ProjectorAssetFactory;

  private readonly planks: THREE.Mesh[] = [];
  private readonly lanternPosts: THREE.Group[] = [];
  private readonly sidelineGhosts: THREE.Group[] = [];
  private readonly ferrisWheel: THREE.Group;
  private readonly runnerLayer = new THREE.Group();
  private readonly obstacleLayer = new THREE.Group();
  private readonly hazardLayer = new THREE.Group();
  private readonly fxLayer = new THREE.Group();

  private readonly runnerPool = new Map<string, RunnerPoolEntry>();
  private readonly obstaclePool = new Map<string, { group: THREE.Group; kind: ObstacleKind }>();
  private readonly hazardPool = new Map<string, { group: THREE.Group; kind: HazardKind }>();
  private readonly risingGhosts: RisingGhostEntry[] = [];
  private readonly particles: BurstParticle[] = [];
  private readonly particleGeo = new THREE.OctahedronGeometry(0.22, 0);
  private readonly projVec = new THREE.Vector3();

  private prevFrame: ProjectorFrameMsg | null = null;
  private currFrame: ProjectorFrameMsg | null = null;
  private lastFramePerf = 0;
  private scrollDistance = 0;
  private animTimeSec = 0;
  private shakeUntilPerf = 0;
  private lastCssW = 0;
  private lastCssH = 0;
  private rafId: number | null = null;

  constructor(canvas: HTMLCanvasElement, labelsLayer: HTMLElement) {
    this.canvas = canvas;
    this.labelsLayer = labelsLayer;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = makeSkyTexture();
    this.scene.fog = new THREE.FogExp2(0x38bdf8, 0.0085);

    // Slight left offset shifts the 3 lanes cleanly right of the left-rail survival cards
    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.5, 160);
    this.camera.position.set(-2.6, 10.6, 22.8);
    this.camera.lookAt(-2.6, 1.35, -13);
    this.scene.add(this.camera);

    // Bright sunny tropical ocean lighting
    this.scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0284c7, 1.35));
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
    keyLight.position.set(12, 22, 18);
    this.scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x67e8f9, 0.72);
    rimLight.position.set(-14, 12, -16);
    this.scene.add(rimLight);

    this.assets = new ProjectorAssetFactory();
    this.buildSkyAndStars();
    this.ferrisWheel = this.buildFerrisWheel();
    this.scene.add(this.ferrisWheel);
    this.buildThreeLanes();
    this.buildLanternsAndTents();
    this.buildSidelineGhosts();

    this.scene.add(this.obstacleLayer, this.hazardLayer, this.runnerLayer, this.fxLayer);
    startPreloadGltfAssets(() => this.onGltfLoaded());
    this.resizeIfNeeded();
  }

  private buildSkyAndStars(): void {
    // Big cheerful golden sun
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(6.4, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, fog: false }),
    );
    sun.position.set(-24, 15.5, -68);
    this.scene.add(sun);

    const sunHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({
        map: makeRadialGlowTexture('rgba(253, 224, 71, 0.5)', 'rgba(251, 146, 60, 0.16)'),
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    sunHalo.position.set(-24, 15.5, -69);
    this.scene.add(sunHalo);

    // Puffy low-poly tropical clouds
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xfffdf5, transparent: true, opacity: 0.9, fog: false });
    for (const [cx, cy, cz, cs] of [
      [-10, 19, -56, 1.5],
      [8, 22, -60, 1.7],
      [24, 17, -54, 1.3],
      [-30, 13, -50, 1.1],
    ] as const) {
      const cloud = new THREE.Group();
      for (const [px, py, pz, r] of [
        [0, 0, 0, 2.2],
        [-1.8, -0.3, 0.2, 1.5],
        [1.9, -0.25, -0.1, 1.6],
      ] as const) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), cloudMat);
        m.position.set(px, py, pz);
        cloud.add(m);
      }
      cloud.position.set(cx, cy, cz);
      cloud.scale.setScalar(cs);
      this.scene.add(cloud);
    }
  }

  private buildFerrisWheel(): THREE.Group {
    const root = new THREE.Group();
    root.position.set(17.5, 13.5, -56);
    const frameMat = new THREE.MeshBasicMaterial({ color: 0x3b1f63, fog: true });
    const glowRimMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, fog: true });
    const wheel = new THREE.Group();
    wheel.name = 'wheelRotor';
    wheel.add(
      new THREE.Mesh(new THREE.TorusGeometry(11.5, 0.34, 6, 22), glowRimMat),
      new THREE.Mesh(new THREE.TorusGeometry(8.0, 0.22, 6, 18), frameMat),
    );
    for (let i = 0; i < 14; i += 1) {
      const a = (Math.PI * 2 * i) / 14;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.18, 22.8, 0.18), frameMat);
      spoke.rotation.z = a;
      wheel.add(spoke);
      const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), glowRimMat);
      pod.position.set(Math.cos(a) * 11.5, Math.sin(a) * 11.5, 0.25);
      wheel.add(pod);
    }
    root.add(wheel);
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 18, 0.7), frameMat);
      leg.position.set(s * 4.5, -7.8, -0.5);
      leg.rotation.z = s * 0.28;
      root.add(leg);
    }
    return root;
  }

  private buildThreeLanes(): void {
    const oceanBase = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 160),
      new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.25, metalness: 0.12 }),
    );
    oceanBase.rotation.x = -Math.PI / 2;
    oceanBase.position.set(0, -0.22, -26);
    this.scene.add(oceanBase);

    const waveGeo = new THREE.BoxGeometry(LANE_WIDTH + 0.2, 0.16, PLANK_SPACING - 0.16);
    const foamGeo = new THREE.BoxGeometry(LANE_WIDTH * 0.54, 0.19, 0.15);
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.65 });
    const curbGeo = new THREE.BoxGeometry(0.28, 0.2, TRACK_SPAN + 6);

    for (const team of TEAM_ORDER) {
      const cx = LANE_X[team];
      const matA = new THREE.MeshStandardMaterial({ color: TEAM_PLANK_A[team], roughness: 0.35, flatShading: true });
      const matB = new THREE.MeshStandardMaterial({ color: TEAM_PLANK_B[team], roughness: 0.38, flatShading: true });
      const curbHex = new THREE.Color(TEAM_META[team].color);
      const curbMat = new THREE.MeshStandardMaterial({
        color: curbHex,
        emissive: curbHex,
        emissiveIntensity: 1.2,
        roughness: 0.3,
        flatShading: true,
      });

      for (let i = 0; i < PLANK_COUNT; i += 1) {
        const wave = new THREE.Mesh(waveGeo, i % 2 === 0 ? matA : matB);
        wave.position.set(cx, -0.06, TRACK_MAX_Z - i * PLANK_SPACING);
        if (i % 3 === 0) {
          const crest = new THREE.Mesh(foamGeo, foamMat);
          crest.position.set(i % 6 === 0 ? -0.6 : 0.6, 0.02, -0.2);
          wave.add(crest);
        }
        this.scene.add(wave);
        this.planks.push(wave);
      }
      for (const ox of [-LANE_WIDTH / 2 - 0.12, LANE_WIDTH / 2 + 0.12]) {
        const rope = new THREE.Mesh(curbGeo, curbMat);
        rope.position.set(cx + ox, 0.08, (TRACK_MIN_Z + TRACK_MAX_Z) / 2);
        this.scene.add(rope);
      }
    }
  }

  private buildLanternsAndTents(): void {
    const redMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.4, flatShading: true });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.45, flatShading: true });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    for (let i = 0; i < 6; i += 1) {
      for (const x of [-11.8, 11.8]) {
        const g = new THREE.Group();
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 0.7, 7), redMat);
        base.position.y = 0.25;
        g.add(base);
        const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.48, 0.45, 7), whiteMat);
        mid.position.y = 0.8;
        g.add(mid);
        const top = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.75, 6), redMat);
        top.position.y = 1.35;
        g.add(top);
        const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), beaconMat);
        beacon.position.y = 1.9;
        g.add(beacon);
        g.position.set(x, 0, TRACK_MAX_Z - 6 - i * 11);
        this.scene.add(g);
        this.lanternPosts.push(g);
      }
    }

    const sandMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.9, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85, flatShading: true });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.6, flatShading: true });
    const duckMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, flatShading: true });

    for (let i = 0; i < 5; i += 1) {
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        const sand = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.4, 1.4, 7), sandMat);
        sand.position.y = 0.1;
        g.add(sand);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 5.2, 5), trunkMat);
        trunk.position.set(0, 2.8, 0);
        trunk.rotation.z = -side * 0.2;
        g.add(trunk);
        for (let f = 0; f < 5; f += 1) {
          const a = (f / 5) * Math.PI * 2;
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.9, 4), leafMat);
          frond.position.set(side * 0.55 + Math.cos(a) * 1.1, 5.2, Math.sin(a) * 1.1);
          frond.rotation.set(Math.sin(a) * 0.95, 0, -Math.cos(a) * 0.95);
          g.add(frond);
        }
        if (i % 2 === 0) {
          const duck = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 6), duckMat);
          duck.position.set(-side * 1.7, 1.1, 1.3);
          g.add(duck);
        }
        g.position.set(side * 16.5, -0.3, -4 - i * 12);
        this.scene.add(g);
      }
    }
  }

  private buildSidelineGhosts(): void {
    const spots: Array<[number, number, number]> = [
      [-12.2, 5.0, -4],
      [-12.6, 6.2, -16],
      [12.4, 5.2, -6],
      [12.8, 6.4, -18],
    ];
    for (const [x, y, z] of spots) {
      const ghost = this.assets.buildSpectralGhost();
      ghost.position.set(x, y, z);
      ghost.visible = false;
      this.scene.add(ghost);
      this.sidelineGhosts.push(ghost);
    }
  }

  setFrame(frame: ProjectorFrameMsg): void {
    this.prevFrame = this.currFrame;
    this.currFrame = frame;
    if (frame.phase === 'lobby') {
      this.clearFx();
    }
  }

  private onGltfLoaded(): void {
    for (const [id, entry] of this.runnerPool.entries()) {
      if (!entry.gltf && hasRunnerGltf(entry.team)) {
        this.runnerLayer.remove(entry.rootObj, entry.shadow);
        entry.labelEl.remove();
        this.runnerPool.delete(id);
      }
    }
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

  triggerElimination(playerId: string, name: string, teamIdx: number): void {
    const entry = this.runnerPool.get(playerId);
    const x = entry ? entry.rootObj.position.x : LANE_X[TEAM_ORDER[teamIdx] ?? 'blue'];
    const z = entry ? entry.rootObj.position.z : 0;
    const teamColor = TEAM_META[TEAM_ORDER[teamIdx] ?? 'blue'].color;
    this.spawnBurst(x, 1.5, z, teamColor, 14);
    if (!this.currFrame?.reduceMotion) {
      this.shakeUntilPerf = performance.now() + 260;
    }
    if (this.risingGhosts.length < 16) {
      const mesh = this.assets.buildSpectralGhost();
      mesh.scale.setScalar(0.62);
      mesh.position.set(x, 1.2, z);
      this.fxLayer.add(mesh);
      const labelEl = document.createElement('div');
      labelEl.className = 'proj-ghost-rise';
      labelEl.textContent = `👻 ${name}`;
      this.labelsLayer.appendChild(labelEl);
      this.risingGhosts.push({ mesh, life: 1, labelEl });
    }
  }

  triggerBurstOnLane(lane: TeamId, colorHex: string, count = 22): void {
    this.spawnBurst(LANE_X[lane], 2.0, -3.5, colorHex, count);
    if (!this.currFrame?.reduceMotion) {
      this.shakeUntilPerf = performance.now() + 300;
    }
  }

  private spawnBurst(x: number, y: number, z: number, colorHex: string, count: number): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count && this.particles.length < 120; i += 1) {
      const m = new THREE.Mesh(this.particleGeo, mat);
      m.position.set(x, y, z);
      this.fxLayer.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 9,
        vy: 3 + Math.random() * 6,
        vz: (Math.random() - 0.5) * 9,
        life: 1,
      });
    }
  }

  private clearFx(): void {
    for (const rg of this.risingGhosts) {
      this.fxLayer.remove(rg.mesh);
      rg.labelEl.remove();
    }
    this.risingGhosts.length = 0;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastFramePerf = performance.now();
    const loop = (now: number) => {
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

  private resizeIfNeeded(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.floor(rect.width));
    const cssH = Math.max(200, Math.floor(rect.height));
    if (cssW === this.lastCssW && cssH === this.lastCssH) return;
    this.lastCssW = cssW;
    this.lastCssH = cssH;
    this.renderer.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / cssH;
    this.camera.updateProjectionMatrix();
  }

  private syncRunners(frame: ProjectorFrameMsg, dtSec: number, paused: boolean): void {
    const livingByTeam: Record<TeamId, ProjectorFrameMsg['pack']> = { red: [], blue: [], green: [] };
    const seen = new Set<string>();

    for (const tuple of frame.pack) {
      if (tuple[4] === 1) {
        livingByTeam[TEAM_ORDER[tuple[2]]!].push(tuple);
      }
    }

    const activeList: Array<{ entry: RunnerPoolEntry; px: number; py: number; headY: number }> = [];
    for (const team of TEAM_ORDER) {
      const list = livingByTeam[team];
      const count = list.length;
      const scale = count <= 4 ? 0.92 : count <= 10 ? 0.8 : count <= 20 ? 0.68 : 0.56;
      const laneX = LANE_X[team];

      list.forEach((tuple, idx) => {
        const [id, name, , hearts, , stateIdx, laneSlot, distDelta] = tuple;
        seen.add(id);
        let entry = this.runnerPool.get(id);
        if (!entry || entry.team !== team) {
          if (entry) {
            this.runnerLayer.remove(entry.rootObj, entry.shadow);
            entry.labelEl.remove();
          }
          const gltf = cloneRunnerGltf(team);
          let rig: ProjectorRunnerRig | null = null;
          const rootObj = new THREE.Group();
          rootObj.add(makeProjSurfboard(team));
          if (gltf) {
            gltf.userData.surfLocked = true;
            gltf.position.y = 0.14;
            gltf.rotation.y = 0.25;
            rootObj.add(gltf);
          } else {
            rig = this.assets.buildRunner(team);
            rig.root.position.y = 0.14;
            rig.root.rotation.y = 0.25;
            rootObj.add(rig.root);
          }
          const shadow = this.assets.buildShadow();
          this.runnerLayer.add(rootObj, shadow);
          const labelEl = document.createElement('div');
          labelEl.className = `proj-runner-pill team-${team}`;
          const nameEl = document.createElement('span');
          const heartsEl = document.createElement('span');
          heartsEl.className = 'prp-hearts';
          labelEl.append(nameEl, heartsEl);
          this.labelsLayer.appendChild(labelEl);
          entry = { rig, gltf, rootObj, shadow, team, labelEl, nameEl, heartsEl };
          this.runnerPool.set(id, entry);
        }

        const row = Math.floor(idx / 3);
        const x = laneX + laneSlot * 2.05;
        const z = Math.max(-14, Math.min(7.5, row * 2.1 - distDelta * 0.22 - 1.5));
        entry.rootObj.visible = true;
        entry.rootObj.scale.setScalar(scale);
        entry.rootObj.position.x = x;
        entry.rootObj.position.z = z;
        entry.shadow.visible = true;
        entry.shadow.scale.setScalar(scale);
        entry.shadow.position.set(x, 0.04, z);
        const act = runnerStateToAction(stateIdx);
        if (entry.gltf) animateGltfRunner(entry.gltf, act, dtSec, paused);
        else if (entry.rig) animateProjectorRunner(entry.rig, act, this.animTimeSec + idx * 0.35, paused);
        const footLift = entry.gltf ? Number(entry.gltf.userData.surfFootLift ?? 0) : act === 'jump' ? 0.95 : 0;
        const targetY = Math.min(1.5, footLift) + (paused ? 0 : Math.sin(this.animTimeSec * 4.0 + idx) * 0.06);
        entry.rootObj.position.y = THREE.MathUtils.lerp(entry.rootObj.position.y, targetY, 0.24);
        const targetPitch = act === 'jump' ? 0.26 : act === 'slide' ? -0.14 : 0.03;
        entry.rootObj.rotation.x = THREE.MathUtils.lerp(entry.rootObj.rotation.x, targetPitch, 0.18);

        entry.nameEl.textContent = name;
        entry.heartsEl.textContent = hearts > 0 && hearts <= 3 ? '♥'.repeat(hearts) : '';
        entry.labelEl.style.display = 'flex';
        activeList.push({ entry, px: x, py: z, headY: 2.35 * scale + (act === 'jump' ? 1.1 : 0) });
      });
    }

    for (const [id, entry] of this.runnerPool.entries()) {
      if (!seen.has(id)) {
        this.runnerLayer.remove(entry.rootObj, entry.shadow);
        entry.labelEl.remove();
        this.runnerPool.delete(id);
      }
    }

    // Update camera matrices before projecting labels
    this.camera.updateMatrixWorld();
    const w = this.lastCssW || this.canvas.clientWidth;
    const h = this.lastCssH || this.canvas.clientHeight;
    const pending: Array<{ entry: RunnerPoolEntry; x: number; y: number }> = [];
    for (const item of activeList) {
      this.projVec.set(item.px, item.headY, item.py);
      this.projVec.project(this.camera);
      if (this.projVec.z > 1) {
        item.entry.labelEl.style.display = 'none';
        continue;
      }
      pending.push({
        entry: item.entry,
        x: Math.max(46, Math.min(w - 46, (this.projVec.x * 0.5 + 0.5) * w)),
        y: Math.max(106, Math.min(h - 70, (-this.projVec.y * 0.5 + 0.5) * h)),
      });
    }

    // Front-to-back vertical collision push so dense packs stay legible
    pending.sort((a, b) => b.y - a.y);
    const placed: Array<{ x: number; y: number }> = [];
    for (const p of pending) {
      let y = p.y;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const hit = placed.find((b) => Math.abs(b.x - p.x) < 120 && Math.abs(b.y - y) < 22);
        if (!hit) break;
        y = hit.y - 23;
      }
      y = Math.max(96, y);
      placed.push({ x: p.x, y });
      p.entry.labelEl.style.left = `${p.x.toFixed(1)}px`;
      p.entry.labelEl.style.top = `${y.toFixed(1)}px`;
    }
  }

  private syncObstaclesAndHazards(frame: ProjectorFrameMsg, spinPhase: number): void {
    const seenObs = new Set<string>();
    for (const obs of frame.obstacles) {
      const key = `${obs.id}:${obs.kind}`;
      seenObs.add(key);
      let entry = this.obstaclePool.get(key);
      if (!entry || entry.kind !== obs.kind) {
        if (entry) this.obstacleLayer.remove(entry.group);
        const group = cloneObstacleGltf(obs.kind) ?? this.assets.buildObstacle(obs.kind);
        entry = { group, kind: obs.kind };
        this.obstaclePool.set(key, entry);
        this.obstacleLayer.add(group);
      }
      const prevObs = this.prevFrame?.obstacles.find((o) => o.id === obs.id);
      const prog = prevObs ? prevObs.progress * 0.35 + obs.progress * 0.65 : obs.progress;
      const z = -prog * Z_PER_BEAT - 2.0;
      entry.group.visible = z >= TRACK_MIN_Z + 2 && z <= 10;
      entry.group.position.set(LANE_X[obs.team], 0, z);
      if (entry.group.userData.spin) {
        entry.group.children.forEach((c, i) => {
          c.rotation.z = spinPhase * 2.5 + i * 0.7;
        });
      }
    }
    for (const [key, entry] of this.obstaclePool.entries()) {
      if (!seenObs.has(key)) {
        this.obstacleLayer.remove(entry.group);
        this.obstaclePool.delete(key);
      }
    }

    const seenHaz = new Set<string>();
    for (const haz of frame.hauntHazards) {
      seenHaz.add(haz.id);
      let entry = this.hazardPool.get(haz.id);
      if (!entry || entry.kind !== haz.hazard) {
        if (entry) this.hazardLayer.remove(entry.group);
        const group = cloneHazardGltf(haz.hazard) ?? this.assets.buildHazard(haz.hazard);
        const halo = new THREE.Mesh(
          new THREE.RingGeometry(1.4, 2.05, 20),
          new THREE.MeshBasicMaterial({
            color: haz.isCombo ? 0xff4d5a : 0x67e8f9,
            transparent: true,
            opacity: 0.75,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = 0.08;
        halo.userData.pulseHalo = true;
        group.add(halo);
        entry = { group, kind: haz.hazard };
        this.hazardPool.set(haz.id, entry);
        this.hazardLayer.add(group);
      }
      const z = haz.telegraphRemainingMs > 0 ? -12.5 : -5.5;
      entry.group.visible = true;
      entry.group.position.set(LANE_X[haz.lane], 0, z);
      entry.group.traverse((c) => {
        if (c.userData.spinZ) c.rotation.z = spinPhase * 3.4;
        if (c.userData.pulseHalo) {
          const s = 0.94 + Math.sin(spinPhase * 7) * 0.14;
          c.scale.set(s, s, 1);
        }
      });
    }
    for (const [id, entry] of this.hazardPool.entries()) {
      if (!seenHaz.has(id)) {
        this.hazardLayer.remove(entry.group);
        this.hazardPool.delete(id);
      }
    }
  }

  private renderFrame(nowPerf: number): void {
    this.resizeIfNeeded();
    const dtSec = Math.min(0.05, Math.max(0.001, (nowPerf - this.lastFramePerf) / 1000));
    this.lastFramePerf = nowPerf;

    const frame = this.currFrame;
    const paused = !frame || frame.phase === 'lobby' || frame.phase === 'epilogue' || frame.paused;
    if (!paused) {
      this.animTimeSec += dtSec;
      this.scrollDistance += dtSec * (Z_PER_BEAT / (BEAT_MS / 1000));
    }

    // Wrap boardwalk planks
    const plankWrapSpan = PLANK_COUNT * PLANK_SPACING;
    const plankOff = this.scrollDistance % plankWrapSpan;
    for (let i = 0; i < this.planks.length; i += 1) {
      const idx = i % PLANK_COUNT;
      let z = TRACK_MAX_Z - idx * PLANK_SPACING + plankOff;
      while (z > TRACK_MAX_Z) z -= plankWrapSpan;
      this.planks[i]!.position.z = z;
    }

    // Wrap lanterns
    const lanternSpan = 6 * 11;
    const lanternOff = this.scrollDistance % lanternSpan;
    for (let i = 0; i < this.lanternPosts.length; i += 1) {
      const pairIdx = Math.floor(i / 2);
      let z = TRACK_MAX_Z - 6 - pairIdx * 11 + lanternOff;
      while (z > TRACK_MAX_Z + 2) z -= lanternSpan;
      this.lanternPosts[i]!.position.z = z;
    }

    // Rotate Ferris wheel
    const rotor = this.ferrisWheel.getObjectByName('wheelRotor');
    if (rotor) rotor.rotation.z = frame?.reduceMotion ? 0.2 : nowPerf * 0.00018;

    // Sideline hovering spectral ghosts
    if (frame) {
      const totalGhosts =
        frame.teams.red.ghostCount + frame.teams.blue.ghostCount + frame.teams.green.ghostCount;
      const showCount = Math.min(this.sidelineGhosts.length, totalGhosts > 0 ? Math.max(1, Math.ceil(totalGhosts / 3)) : 0);
      this.sidelineGhosts.forEach((g, idx) => {
        g.visible = idx < showCount;
        if (g.visible) {
          g.position.y = 5.0 + (idx % 2) * 1.1 + (frame.reduceMotion ? 0 : Math.sin(nowPerf * 0.003 + idx * 1.6) * 0.65);
        }
      });

      this.syncRunners(frame, dtSec, paused);
      this.syncObstaclesAndHazards(frame, this.animTimeSec);
    }

    // Shake on elimination / combo
    let sx = 0;
    let sy = 0;
    if (nowPerf < this.shakeUntilPerf && !frame?.reduceMotion) {
      const ratio = (this.shakeUntilPerf - nowPerf) / 260;
      sx = (Math.random() - 0.5) * 0.55 * ratio;
      sy = (Math.random() - 0.5) * 0.4 * ratio;
    }
    this.camera.position.set(-2.6 + sx, 10.6 + sy, 22.8);
    this.camera.lookAt(-2.6, 1.35, -13);

    this.renderer.render(this.scene, this.camera);

    // Update particles & rising elimination ghosts
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i]!;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y += p.vy * dtSec;
      p.mesh.position.z += p.vz * dtSec;
      p.vy -= 14 * dtSec;
      p.life -= dtSec * 1.4;
      p.mesh.scale.setScalar(Math.max(0.01, p.life));
      if (p.life <= 0) {
        this.fxLayer.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }

    const w = this.lastCssW || this.canvas.clientWidth;
    const h = this.lastCssH || this.canvas.clientHeight;
    for (let i = this.risingGhosts.length - 1; i >= 0; i -= 1) {
      const rg = this.risingGhosts[i]!;
      rg.mesh.position.y += 4.2 * dtSec;
      rg.life -= dtSec * 0.72;
      rg.mesh.scale.setScalar(0.62 * Math.max(0.01, rg.life));
      this.projVec.copy(rg.mesh.position);
      this.projVec.y += 1.8;
      this.projVec.project(this.camera);
      rg.labelEl.style.left = `${((this.projVec.x * 0.5 + 0.5) * w).toFixed(1)}px`;
      rg.labelEl.style.top = `${((-this.projVec.y * 0.5 + 0.5) * h).toFixed(1)}px`;
      rg.labelEl.style.opacity = String(Math.max(0, rg.life));
      if (rg.life <= 0) {
        this.fxLayer.remove(rg.mesh);
        rg.labelEl.remove();
        this.risingGhosts.splice(i, 1);
      }
    }
  }
}
