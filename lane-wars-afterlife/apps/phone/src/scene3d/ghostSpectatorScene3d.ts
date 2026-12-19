import {
  RUNNER_STATES,
  TEAM_META,
  type ActionType,
  type GhostSpectatorRunnerTuple,
  type HazardKind,
  type IncomingGhostHazard,
  type ObstacleKind,
  type TeamId,
  type UpcomingObstacle,
} from '@lane-wars/shared';
import * as THREE from 'three';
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
  makeSunsetOceanSkyTexture,
} from './surfProps.js';

export interface GhostSpectatorState {
  lane: TeamId;
  beat: number;
  beatProgress: number;
  paused: boolean;
  obstacles: UpcomingObstacle[];
  hazards: IncomingGhostHazard[];
  runners: GhostSpectatorRunnerTuple[];
}

export interface GhostSpectatorRenderer {
  update(next: GhostSpectatorState): void;
  pulseDrop(): void;
  triggerHitShockwave(isKill: boolean): void;
  start(): void;
  stop(): void;
  dispose?(): void;
}

const DECK_WIDTH = 6.2;
const PLANK_SPACING = 1.3;
const PLANK_COUNT = 50;
const TRACK_MIN_Z = -56;
const TRACK_MAX_Z = 10;
const TRACK_SPAN = TRACK_MAX_Z - TRACK_MIN_Z;
const Z_PER_SEC = 13.0;
const LANTERN_SPACING = 9.5;
const LANTERN_PAIRS = 7;

const TEAM_PLANK_A = TEAM_SEA_A;
const TEAM_PLANK_B = TEAM_SEA_B;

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

function makeSpectralSkyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#050614');
  grad.addColorStop(0.32, '#13163b');
  grad.addColorStop(0.64, '#242461');
  grad.addColorStop(0.86, '#152a48');
  grad.addColorStop(1.0, '#090e22');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function runnerStateToAction(stateIdx: number): ActionType {
  const state = RUNNER_STATES[stateIdx] ?? 'run';
  switch (state) {
    case 'jump':
      return 'jump';
    case 'slide':
      return 'slide';
    case 'dash':
      return 'dash';
    case 'collect':
      return 'collect';
    default:
      return 'hold';
  }
}

interface RunnerSlotEntry {
  rig: RunnerRig | null;
  gltf: THREE.Group | null;
  rootObj: THREE.Group;
  shadow: THREE.Mesh;
  labelEl: HTMLDivElement;
  nameEl: HTMLSpanElement;
  heartsEl: HTMLSpanElement;
}

/**
 * Elevated 3D Ghost Spectator Camera powered by Three.js.
 * Reuses the Style A Low-Poly Haunted Carnival runners and hazards so fallen Ghosts
 * can watch the selected lane live, see every upcoming hurdle, and time traps accurately.
 */
export class GhostSpectatorScene3D implements GhostSpectatorRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly labelsLayer: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hazardFactory: HazardMeshFactory;

  private readonly planks: THREE.Mesh[] = [];
  private readonly plankMatA: THREE.MeshStandardMaterial;
  private readonly plankMatB: THREE.MeshStandardMaterial;
  private readonly borderRailMat: THREE.MeshStandardMaterial;
  private readonly lanternPosts: THREE.Group[] = [];
  private readonly ferrisWheel: THREE.Group;
  private readonly teamPointLight: THREE.PointLight;
  private readonly impactRing: THREE.Mesh;
  private readonly obstacleLayer = new THREE.Group();
  private readonly hazardLayer = new THREE.Group();
  private readonly runnerLayer = new THREE.Group();

  private readonly obstaclePool = new Map<string, { group: THREE.Group; kind: ObstacleKind }>();
  private readonly hazardPool = new Map<string, { group: THREE.Group; kind: HazardKind }>();
  private readonly runnerSlots: RunnerSlotEntry[] = [];
  private readonly projVec = new THREE.Vector3();

  private activeLane: TeamId = 'red';
  private builtRunnerLane: TeamId | null = null;
  private state: GhostSpectatorState | null = null;
  private lastUpdatePerf = 0;
  private lastFramePerf = 0;
  private scrollDistance = 0;
  private animTimeSec = 0;
  private lanePanKick = 0;
  private dropPulseUntilPerf = 0;
  private hitShakeUntilPerf = 0;
  private hitShakePower = 0.25;
  private lastCssW = 0;
  private lastCssH = 0;
  private rafId: number | null = null;
  private disposed = false;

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
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = makeSunsetOceanSkyTexture();
    this.scene.fog = new THREE.FogExp2(0x38bdf8, 0.0115);

    // Elevated sunny drone camera overlooking surfers + upcoming waves/buoys
    this.camera = new THREE.PerspectiveCamera(56, 1.0, 0.1, 140);
    this.camera.position.set(1.85, 7.6, 11.4);
    this.camera.lookAt(0, 1.0, -9.5);
    this.scene.add(this.camera);

    // Bright tropical ocean lighting
    this.scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0284c7, 1.3));
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    keyLight.position.set(8, 16, 10);
    this.scene.add(keyLight);
    const spectralRim = new THREE.DirectionalLight(0x67e8f9, 0.85);
    spectralRim.position.set(-7, 9, -12);
    this.scene.add(spectralRim);

    this.teamPointLight = new THREE.PointLight(0xff4d5a, 4.5, 22, 1.3);
    this.teamPointLight.position.set(0, 4.5, 1.5);
    this.scene.add(this.teamPointLight);

    this.hazardFactory = new HazardMeshFactory();

    this.plankMatA = new THREE.MeshStandardMaterial({
      color: TEAM_PLANK_A.red,
      roughness: 0.86,
      flatShading: true,
    });
    this.plankMatB = new THREE.MeshStandardMaterial({
      color: TEAM_PLANK_B.red,
      roughness: 0.9,
      flatShading: true,
    });
    this.borderRailMat = new THREE.MeshStandardMaterial({
      color: 0xff4d5a,
      emissive: 0xff4d5a,
      emissiveIntensity: 1.5,
      roughness: 0.25,
      flatShading: true,
    });

    this.buildSkyAndGlow();
    this.ferrisWheel = this.buildFerrisWheel();
    this.scene.add(this.ferrisWheel);
    this.buildTrack();
    this.buildLanterns();

    // Spectral pulse ring shown briefly when the player drops a trap
    this.impactRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 2.2, 24),
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.impactRing.rotation.x = -Math.PI / 2;
    this.impactRing.position.set(0, 0.14, -7.5);
    this.scene.add(this.impactRing);

    this.scene.add(this.obstacleLayer);
    this.scene.add(this.hazardLayer);
    this.scene.add(this.runnerLayer);

    this.applyLaneTheme('red');
    startPreloadGltfAssets(() => this.onGltfLoaded());
    this.resizeIfNeeded();
  }

  private buildSkyAndGlow(): void {
    const moon = new THREE.Mesh(
      new THREE.CircleGeometry(3.8, 24),
      new THREE.MeshBasicMaterial({ color: 0xcffafe, fog: false }),
    );
    moon.position.set(-10.5, 17.5, -66);
    this.scene.add(moon);

    const moonHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshBasicMaterial({
        map: makeRadialGlowTexture('rgba(103, 232, 249, 0.36)', 'rgba(168, 85, 247, 0.12)'),
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    moonHalo.position.set(-10.5, 17.5, -67);
    this.scene.add(moonHalo);

    const mistGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(72, 42),
      new THREE.MeshBasicMaterial({
        map: makeRadialGlowTexture('rgba(103, 232, 249, 0.25)', 'rgba(126, 34, 206, 0.14)'),
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    mistGlow.position.set(0, 5.5, -62);
    this.scene.add(mistGlow);
  }

  private buildFerrisWheel(): THREE.Group {
    const root = new THREE.Group();
    root.position.set(11.5, 11.5, -56);
    const frameMat = new THREE.MeshBasicMaterial({ color: 0x2a2761, fog: true });
    const glowRimMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, fog: true });

    const wheel = new THREE.Group();
    wheel.name = 'wheelRotor';
    wheel.add(
      new THREE.Mesh(new THREE.TorusGeometry(9.2, 0.26, 6, 20), glowRimMat),
      new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.16, 6, 16), frameMat),
    );
    for (let i = 0; i < 12; i += 1) {
      const a = (Math.PI * 2 * i) / 12;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, 18.2, 0.14), frameMat);
      spoke.rotation.z = a;
      wheel.add(spoke);
      const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), glowRimMat);
      pod.position.set(Math.cos(a) * 9.2, Math.sin(a) * 9.2, 0.2);
      wheel.add(pod);
    }
    root.add(wheel);
    return root;
  }

  private buildTrack(): void {
    const oceanBase = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 150),
      new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.25, metalness: 0.12 }),
    );
    oceanBase.rotation.x = -Math.PI / 2;
    oceanBase.position.set(0, -0.2, -26);
    this.scene.add(oceanBase);

    const waveGeo = new THREE.BoxGeometry(DECK_WIDTH + 0.4, 0.16, PLANK_SPACING - 0.16);
    const foamGeo = new THREE.BoxGeometry(DECK_WIDTH * 0.54, 0.19, 0.14);
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.65 });
    for (let i = 0; i < PLANK_COUNT; i += 1) {
      const wave = new THREE.Mesh(waveGeo, i % 2 === 0 ? this.plankMatA : this.plankMatB);
      wave.position.set(0, -0.06, TRACK_MAX_Z - i * PLANK_SPACING);
      if (i % 3 === 0) {
        const crest = new THREE.Mesh(foamGeo, foamMat);
        crest.position.set(i % 6 === 0 ? -0.6 : 0.6, 0.02, -0.2);
        wave.add(crest);
      }
      this.scene.add(wave);
      this.planks.push(wave);
    }

    const curbGeo = new THREE.BoxGeometry(0.28, 0.2, TRACK_SPAN + 6);
    for (const cx of [-DECK_WIDTH / 2 - 0.1, DECK_WIDTH / 2 + 0.1]) {
      const curb = new THREE.Mesh(curbGeo, this.borderRailMat);
      curb.position.set(cx, 0.08, (TRACK_MIN_Z + TRACK_MAX_Z) / 2);
      this.scene.add(curb);
    }

    // Puffy white clouds in the sky
    for (const [cx, cy, cz, cs] of [
      [-14, 15, -52, 1.2],
      [6, 18, -58, 1.4],
      [18, 14, -48, 0.95],
    ] as const) {
      const cloud = buildPuffyCloud(cs);
      cloud.position.set(cx, cy, cz);
      this.scene.add(cloud);
    }
  }

  private buildLanterns(): void {
    for (let i = 0; i < LANTERN_PAIRS; i += 1) {
      for (const side of [-1, 1] as const) {
        const buoy = buildSeaBuoy(side);
        buoy.position.set(side * 3.85, 0, TRACK_MAX_Z - 4 - i * LANTERN_SPACING);
        this.scene.add(buoy);
        this.lanternPosts.push(buoy);
      }
    }
  }

  private applyLaneTheme(lane: TeamId): void {
    const changed = this.activeLane !== lane;
    this.activeLane = lane;
    const teamColor = new THREE.Color(TEAM_META[lane].color);
    this.borderRailMat.color.copy(teamColor);
    this.borderRailMat.emissive.copy(teamColor);
    this.teamPointLight.color.copy(teamColor);
    this.plankMatA.color.setHex(TEAM_PLANK_A[lane]);
    this.plankMatB.color.setHex(TEAM_PLANK_B[lane]);
    if (changed) this.lanePanKick = 1.0;

    if (this.builtRunnerLane !== lane) {
      this.clearRunnerSlots();
      this.builtRunnerLane = lane;
    }
  }

  private onGltfLoaded(): void {
    if (this.disposed) return;
    if (hasRunnerGltf(this.activeLane) && this.runnerSlots.some((s) => !s.gltf)) {
      this.clearRunnerSlots();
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

  private clearRunnerSlots(): void {
    for (const slot of this.runnerSlots) {
      this.runnerLayer.remove(slot.rootObj, slot.shadow);
      if (slot.rig) disposeObjectTree(slot.rig.root);
      slot.shadow.geometry.dispose();
      (slot.shadow.material as THREE.Material).dispose();
      slot.labelEl.remove();
    }
    this.runnerSlots.length = 0;
  }

  private ensureRunnerSlot(index: number): RunnerSlotEntry {
    const existing = this.runnerSlots[index];
    if (existing) return existing;

    const board = buildSurfboard(this.activeLane);
    board.scale.setScalar(0.86);
    const gltf = cloneRunnerGltf(this.activeLane);
    let rig: RunnerRig | null = null;
    const rootObj = new THREE.Group();
    rootObj.add(board);
    if (gltf) {
      gltf.userData.surfLocked = true;
      gltf.scale.setScalar(0.84);
      gltf.position.y = 0.12;
      gltf.rotation.y = 0.26;
      rootObj.add(gltf);
    } else {
      rig = buildRunnerModel(this.activeLane);
      rig.root.scale.setScalar(0.84);
      rig.root.position.y = 0.12;
      rig.root.rotation.y = 0.26;
      rootObj.add(rig.root);
    }
    this.runnerLayer.add(rootObj);

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.58, 12),
      new THREE.MeshBasicMaterial({
        color: 0x050814,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    this.runnerLayer.add(shadow);

    const labelEl = document.createElement('div');
    labelEl.className = `ghost-runner-pill team-${this.activeLane}`;
    const nameEl = document.createElement('span');
    nameEl.className = 'grp-name';
    const heartsEl = document.createElement('span');
    heartsEl.className = 'grp-hearts';
    labelEl.append(nameEl, heartsEl);
    this.labelsLayer.appendChild(labelEl);

    const entry: RunnerSlotEntry = { rig, gltf, rootObj, shadow, labelEl, nameEl, heartsEl };
    this.runnerSlots[index] = entry;
    return entry;
  }

  update(next: GhostSpectatorState): void {
    this.state = next;
    this.lastUpdatePerf = performance.now();
    this.applyLaneTheme(next.lane);
  }

  pulseDrop(): void {
    this.dropPulseUntilPerf = performance.now() + 520;
  }

  triggerHitShockwave(isKill: boolean): void {
    const now = performance.now();
    this.dropPulseUntilPerf = now + 680;
    this.hitShakeUntilPerf = now + (isKill ? 420 : 260);
    this.hitShakePower = isKill ? 0.36 : 0.18;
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
    this.clearRunnerSlots();
    for (const entry of this.obstaclePool.values()) this.obstacleLayer.remove(entry.group);
    this.obstaclePool.clear();
    for (const entry of this.hazardPool.values()) this.hazardLayer.remove(entry.group);
    this.hazardPool.clear();
    this.renderer.dispose();
  }

  private resizeIfNeeded(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(200, Math.floor(rect.width));
    const cssH = Math.max(150, Math.floor(rect.height));
    if (cssW === this.lastCssW && cssH === this.lastCssH) return;
    this.lastCssW = cssW;
    this.lastCssH = cssH;
    this.renderer.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / cssH;
    this.camera.updateProjectionMatrix();
  }

  private syncObstacles(elapsedSinceSnapMs: number, spinPhase: number): void {
    const state = this.state;
    const seen = new Set<string>();
    if (state) {
      for (const obs of state.obstacles) {
        const key = `${state.lane}:${state.beat + obs.beatOffset}:${obs.obstacle}`;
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
        const z = -(etaNowMs / 1000) * Z_PER_SEC;
        entry.group.visible = z >= TRACK_MIN_Z + 2 && z <= 6.5;
        entry.group.position.set(0, 0, z);

        if (entry.group.userData.spin) {
          entry.group.children.forEach((child, idx) => {
            child.rotation.z = spinPhase * 2.6 + idx * 0.7;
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
    if (state) {
      const count = state.hazards.length;
      state.hazards.forEach((haz, index) => {
        seen.add(haz.id);
        let entry = this.hazardPool.get(haz.id);
        if (!entry || entry.kind !== haz.hazard) {
          if (entry) this.hazardLayer.remove(entry.group);
          const group = cloneHazardGltf(haz.hazard) ?? this.hazardFactory.buildHazard(haz.hazard);
          // Add glowing spectral targeting halo underneath each active Ghost trap
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(1.3, 1.85, 20),
            new THREE.MeshBasicMaterial({
              color: haz.isCombo ? 0xff4d5a : 0x67e8f9,
              transparent: true,
              opacity: 0.78,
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

        const remMs = Math.max(-320, haz.telegraphRemainingMs - elapsedSinceSnapMs);
        const z = Math.max(TRACK_MIN_Z + 4, -(remMs / 1000) * 12.0 - (haz.isCombo ? 1.5 : 0));
        const spread = count === 1 ? 0 : (index - (count - 1) / 2) * 1.55;
        entry.group.visible = true;
        entry.group.position.set(spread, 0, z);

        entry.group.traverse((child) => {
          if (child.userData.spinZ) child.rotation.z = spinPhase * 3.4;
          if (child.userData.pulseHalo) {
            const s = 0.94 + Math.sin(spinPhase * 7 + index) * 0.14;
            child.scale.set(s, s, 1);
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
    if (!paused) {
      this.animTimeSec += dtSec;
      this.scrollDistance += dtSec * Z_PER_SEC;
    }

    // Scroll boardwalk planks
    const plankWrapSpan = PLANK_COUNT * PLANK_SPACING;
    const plankOffset = this.scrollDistance % plankWrapSpan;
    for (let i = 0; i < this.planks.length; i += 1) {
      let z = TRACK_MAX_Z - i * PLANK_SPACING + plankOffset;
      while (z > TRACK_MAX_Z) z -= plankWrapSpan;
      this.planks[i]!.position.z = z;
    }

    // Scroll spectral lanterns
    const lanternSpan = LANTERN_PAIRS * LANTERN_SPACING;
    const lanternOff = this.scrollDistance % lanternSpan;
    for (let i = 0; i < this.lanternPosts.length; i += 1) {
      const pairIdx = Math.floor(i / 2);
      let z = TRACK_MAX_Z - 4 - pairIdx * LANTERN_SPACING + lanternOff;
      while (z > TRACK_MAX_Z + 1) z -= lanternSpan;
      this.lanternPosts[i]!.position.z = z;
    }

    // Distant rotating Ferris wheel
    const rotor = this.ferrisWheel.getObjectByName('wheelRotor');
    if (rotor) rotor.rotation.z = -this.animTimeSec * 0.16;

    // Subtle drone camera sway + smooth kick when switching lanes
    this.lanePanKick = Math.max(0, this.lanePanKick - dtSec * 3.2);
    const swayX = Math.sin(this.animTimeSec * 0.75) * 0.55;
    const swayY = Math.cos(this.animTimeSec * 1.1) * 0.22;
    let shakeX = 0;
    let shakeY = 0;
    if (nowPerf < this.hitShakeUntilPerf) {
      const fade = (this.hitShakeUntilPerf - nowPerf) / 420;
      shakeX = Math.sin(nowPerf * 0.08) * this.hitShakePower * fade;
      shakeY = Math.cos(nowPerf * 0.11) * this.hitShakePower * 0.65 * fade;
    }
    this.camera.position.set(1.85 + swayX + this.lanePanKick * 1.6 + shakeX, 7.6 + swayY + shakeY, 11.4);
    this.camera.lookAt(0, 1.0, -9.5);

    // Impact ring pulse when player drops a trap
    const ringMat = this.impactRing.material as THREE.MeshBasicMaterial;
    if (nowPerf < this.dropPulseUntilPerf) {
      const progress = 1 - (this.dropPulseUntilPerf - nowPerf) / 520;
      const scale = 0.7 + progress * 2.1;
      this.impactRing.scale.set(scale, scale, 1);
      ringMat.opacity = (1 - progress) * 0.85;
    } else {
      ringMat.opacity = 0;
    }

    const elapsedSinceSnapMs =
      state && !paused ? Math.min(1200, Math.max(0, nowPerf - this.lastUpdatePerf)) : 0;
    this.syncObstacles(elapsedSinceSnapMs, this.animTimeSec);
    this.syncHazards(elapsedSinceSnapMs, this.animTimeSec);

    // Update live 3D runners in watched lane
    const runners = state?.runners ?? [];
    for (let i = 0; i < runners.length; i += 1) {
      const [name, slot, distDelta, hearts, stateIdx] = runners[i]!;
      const entry = this.ensureRunnerSlot(i);
      const x = slot * 2.05;
      const z = Math.max(-7.5, Math.min(3.5, -distDelta * 0.28));
      entry.rootObj.visible = true;
      entry.rootObj.position.x = x;
      entry.rootObj.position.z = z;
      entry.shadow.visible = true;
      entry.shadow.position.set(x, 0.04, z);
      const act = runnerStateToAction(stateIdx);
      if (entry.gltf) animateGltfRunner(entry.gltf, act, dtSec, paused);
      else if (entry.rig) animateRunnerRig(entry.rig, act, this.animTimeSec + i * 0.4, paused);
      const footLift = entry.gltf ? Number(entry.gltf.userData.surfFootLift ?? 0) : act === 'jump' ? 0.9 : 0;
      const targetY = Math.min(1.45, footLift * 0.95) + (paused ? 0 : Math.sin(this.animTimeSec * 4.2 + i) * 0.06);
      entry.rootObj.position.y = THREE.MathUtils.lerp(entry.rootObj.position.y, targetY, 0.22);
      const targetPitch = act === 'jump' ? 0.24 : act === 'slide' ? -0.14 : 0.03;
      entry.rootObj.rotation.x = THREE.MathUtils.lerp(entry.rootObj.rotation.x, targetPitch, 0.18);
      const isLast = runners.length === 1;
      const isBounty = hearts === 1;
      entry.nameEl.textContent = `${isLast ? '👑 ' : isBounty ? '🎯 ' : ''}${name}`;
      entry.heartsEl.textContent = '♥'.repeat(Math.min(3, Math.max(0, hearts)));
      entry.labelEl.classList.toggle('bounty', isBounty);
      entry.labelEl.classList.toggle('last-survivor', isLast);
      entry.labelEl.style.display = 'flex';
    }
    for (let i = runners.length; i < this.runnerSlots.length; i += 1) {
      const entry = this.runnerSlots[i]!;
      entry.rootObj.visible = false;
      entry.shadow.visible = false;
      entry.labelEl.style.display = 'none';
    }

    this.renderer.render(this.scene, this.camera);

    // Project floating username + heart pills into screen space (robust multi-pass collision spread)
    const w = this.lastCssW || this.canvas.clientWidth;
    const h = this.lastCssH || this.canvas.clientHeight;
    const pending: Array<{ entry: RunnerSlotEntry; px: number; py: number }> = [];
    for (let i = 0; i < runners.length; i += 1) {
      const entry = this.runnerSlots[i]!;
      this.projVec.set(entry.rootObj.position.x, 2.35, entry.rootObj.position.z);
      this.projVec.project(this.camera);
      if (this.projVec.z > 1) {
        entry.labelEl.style.display = 'none';
        continue;
      }
      const px = Math.max(54, Math.min(w - 54, (this.projVec.x * 0.5 + 0.5) * w));
      const py = Math.max(44, Math.min(h - 14, (-this.projVec.y * 0.5 + 0.5) * h));
      pending.push({ entry, px, py });
    }
    // Sort bottom-to-top so front pills hold their spot and back pills stack cleanly above
    pending.sort((a, b) => b.py - a.py);
    const placed: Array<{ x: number; y: number }> = [];
    for (const item of pending) {
      let py = item.py;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const hit = placed.find((p) => Math.abs(p.x - item.px) < 104 && Math.abs(p.y - py) < 20);
        if (!hit) break;
        py = hit.y - 21;
      }
      py = Math.max(38, py);
      placed.push({ x: item.px, y: py });
      item.entry.labelEl.style.left = `${item.px.toFixed(1)}px`;
      item.entry.labelEl.style.top = `${py.toFixed(1)}px`;
    }
  }
}

/**
 * Lightweight 2D spectral fallback if WebGL is unavailable on an older phone browser.
 */
export class GhostSpectatorFallback2D implements GhostSpectatorRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private state: GhostSpectatorState | null = null;
  private rafId: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable');
    this.ctx = ctx;
  }

  update(next: GhostSpectatorState): void {
    this.state = next;
  }

  pulseDrop(): void {
    // Visual pulse omitted in minimal 2D fallback.
  }

  triggerHitShockwave(_isKill: boolean): void {
    // Shockwave omitted in minimal 2D fallback.
  }

  start(): void {
    if (this.rafId !== null) return;
    const loop = () => {
      this.draw();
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

  private draw(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(150, Math.floor(rect.height));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.ctx;
    ctx.fillStyle = '#0c102b';
    ctx.fillRect(0, 0, w, h);

    const state = this.state;
    if (!state) return;
    const color = TEAM_META[state.lane].color;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(w * 0.16, 0, w * 0.68, h);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.strokeRect(w * 0.16, 0, w * 0.68, h);

    for (const [name, slot, distDelta] of state.runners) {
      const rx = w * 0.5 + slot * w * 0.24;
      const ry = Math.max(24, Math.min(h - 24, h * 0.72 - distDelta * 4));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(rx, ry, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff8e7';
      ctx.font = '700 10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(name, rx, ry - 12);
    }

    for (const haz of state.hazards) {
      ctx.fillStyle = haz.isCombo ? '#ff4d5a' : '#67e8f9';
      ctx.font = '900 12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`👻 ${haz.hazard.toUpperCase()}`, w * 0.5, 42);
    }
  }
}
