import type { ActionType, HazardKind, ObstacleKind, TeamId } from '@lane-wars/shared';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const RUNNER_FILES: Record<TeamId, string> = {
  red: 'red_acrobat.glb',
  blue: 'blue_jester.glb',
  green: 'green_masquerade.glb',
};

const OBSTACLE_FILES: Record<ObstacleKind, string> = {
  barrier_jump: 'jump_barrier.glb',
  overhead_slide: 'slide_archway.glb',
  coin_line: 'gold_coins.glb',
};

const HAZARD_FILES: Record<HazardKind, string> = {
  tram: 'yellow_tram.glb',
  tram_rush: 'yellow_tram.glb',
  pothole: 'spectral_pothole.glb',
  banana: 'banana_peel.glb',
  dhaka: 'dhaka_barricade.glb',
  jhumka: 'jhumka_totem.glb',
  fake_coin: 'fake_coin.glb',
};

const ASSET_SCALES: Record<string, number> = {
  'red_acrobat.glb': 0.96,
  'blue_jester.glb': 0.96,
  'green_masquerade.glb': 0.96,
  'jump_barrier.glb': 1.48,
  'slide_archway.glb': 1.38,
  'gold_coins.glb': 1.28,
  'yellow_tram.glb': 1.18,
  'dhaka_barricade.glb': 1.32,
  'spectral_pothole.glb': 1.25,
  'banana_peel.glb': 1.22,
  'jhumka_totem.glb': 1.12,
  'fake_coin.glb': 1.25,
};

const ALL_FILES = Array.from(
  new Set([
    ...Object.values(RUNNER_FILES),
    ...Object.values(OBSTACLE_FILES),
    ...Object.values(HAZARD_FILES),
  ]),
);

const cache = new Map<string, THREE.Group>();
const listeners = new Set<() => void>();
let loadStarted = false;

function modelBaseUrl(): string {
  return window.location.pathname.startsWith('/projector') ? '/projector/models' : '/models';
}

export function startPreloadGltfAssets(onAnyLoaded?: () => void): void {
  if (onAnyLoaded) listeners.add(onAnyLoaded);
  if (loadStarted) {
    if (onAnyLoaded && cache.size > 0) onAnyLoaded();
    return;
  }
  loadStarted = true;
  const loader = new GLTFLoader();
  const base = modelBaseUrl();

  for (const file of ALL_FILES) {
    loader.load(
      `${base}/${file}`,
      (gltf) => {
        const scene = gltf.scene;
        scene.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = false;
            child.receiveShadow = false;
            const mat = child.material;
            if (mat instanceof THREE.MeshStandardMaterial && mat.emissiveIntensity > 0) {
              mat.emissiveIntensity = Math.min(2.2, Math.max(mat.emissiveIntensity, 0.85));
            }
          }
        });
        cache.set(file, scene);
        for (const cb of listeners) cb();
      },
      undefined,
      (err) => {
        console.warn(`[projector-gltf] Failed to load ${file}:`, err);
      },
    );
  }
}

export function hasRunnerGltf(team: TeamId): boolean {
  return cache.has(RUNNER_FILES[team]);
}

export function cloneRunnerGltf(team: TeamId): THREE.Group | null {
  const file = RUNNER_FILES[team];
  const base = cache.get(file);
  if (!base) return null;

  const wrapper = new THREE.Group();
  const model = base.clone(true);
  model.rotation.y = Math.PI;
  model.scale.setScalar(ASSET_SCALES[file] ?? 1.0);
  model.name = 'gltfModel';
  wrapper.add(model);
  wrapper.userData.isGltf = true;
  return wrapper;
}

export function cloneObstacleGltf(kind: ObstacleKind): THREE.Group | null {
  const file = OBSTACLE_FILES[kind];
  const base = cache.get(file);
  if (!base) return null;

  const wrapper = new THREE.Group();
  const model = base.clone(true);
  model.scale.setScalar(ASSET_SCALES[file] ?? 1.0);
  wrapper.add(model);
  wrapper.userData.isGltf = true;
  if (kind === 'coin_line') wrapper.userData.spin = true;
  return wrapper;
}

export function cloneHazardGltf(kind: HazardKind): THREE.Group | null {
  const file = HAZARD_FILES[kind];
  const base = cache.get(file);
  if (!base) return null;

  const wrapper = new THREE.Group();
  const model = base.clone(true);
  const scale = (ASSET_SCALES[file] ?? 1.0) * (kind === 'tram_rush' ? 1.18 : 1.0);
  model.scale.setScalar(scale);
  wrapper.add(model);
  wrapper.userData.isGltf = true;
  if (kind === 'fake_coin') wrapper.userData.spin = true;
  if (kind === 'pothole') {
    model.traverse((child) => {
      if (child.name.toLowerCase().includes('vortex')) {
        child.userData.spinZ = true;
      }
    });
  }
  return wrapper;
}

export function animateGltfRunner(
  wrapper: THREE.Group,
  action: ActionType,
  timeSec: number,
  paused: boolean,
): void {
  const model = wrapper.getObjectByName('gltfModel');
  if (!model) return;
  const t = paused ? 0 : timeSec;
  const stride = Math.sin(t * 11.2);
  const hop = Math.abs(Math.cos(t * 11.2));

  if (action === 'jump') {
    model.position.y = THREE.MathUtils.lerp(model.position.y, 1.55, 0.25);
    model.rotation.x = -0.22;
    model.rotation.z = 0;
    model.scale.set(0.94, 1.05, 0.94);
  } else if (action === 'slide') {
    model.position.y = THREE.MathUtils.lerp(model.position.y, -0.15, 0.28);
    model.rotation.x = 0.68;
    model.rotation.z = 0;
    model.scale.set(1.06, 0.74, 1.06);
  } else if (action === 'dash') {
    model.position.y = THREE.MathUtils.lerp(model.position.y, 0.3 + hop * 0.1, 0.24);
    model.rotation.x = -0.32;
    model.rotation.z = stride * 0.08;
    model.scale.set(0.95, 1.03, 1.06);
  } else {
    model.position.y = paused ? 0 : hop * 0.2;
    model.rotation.x = -0.09;
    model.rotation.z = paused ? 0 : stride * 0.085;
    model.scale.set(0.96, 0.96, 0.96);
  }
}
