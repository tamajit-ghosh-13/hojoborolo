import type { ActionType, HazardKind, ObstacleKind, TeamId } from '@lane-wars/shared';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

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
const clipCache = new Map<string, Record<string, THREE.AnimationClip>>();
const listeners = new Set<() => void>();
let loadStarted = false;

interface RunnerAnimController {
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  activeClip: string | null;
}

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
      `${base}/${file}?v=rig3`,
      (gltf) => {
        const scene = gltf.scene;
        scene.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = false;
            child.receiveShadow = true;
            // Ensure skinned low-poly meshes never frustum-cull prematurely mid-jump
            if (child instanceof THREE.SkinnedMesh) {
              child.frustumCulled = false;
            }
            const mat = child.material;
            if (mat instanceof THREE.MeshStandardMaterial && mat.emissiveIntensity > 0) {
              mat.emissiveIntensity = Math.min(2.2, Math.max(mat.emissiveIntensity, 0.85));
            }
          }
        });
        cache.set(file, scene);

        if (gltf.animations && gltf.animations.length > 0) {
          const map: Record<string, THREE.AnimationClip> = {};
          for (const clip of gltf.animations) {
            map[clip.name.toLowerCase()] = clip;
          }
          clipCache.set(file, map);
        }

        for (const cb of listeners) cb();
      },
      undefined,
      (err) => {
        console.warn(`[gltf] Failed to load ${file}, using procedural fallback:`, err);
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
  // SkeletonUtils.clone preserves SkinnedMesh bone bindings for every cloned runner!
  const model = SkeletonUtils.clone(base) as THREE.Group;
  model.rotation.y = Math.PI;
  model.scale.setScalar(ASSET_SCALES[file] ?? 1.0);
  model.name = 'gltfModel';
  wrapper.add(model);
  wrapper.userData.isGltf = true;

  const clips = clipCache.get(file);
  if (clips) {
    const mixer = new THREE.AnimationMixer(model);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const [name, clip] of Object.entries(clips)) {
      const act = mixer.clipAction(clip);
      if (name === 'jump' || name === 'slide') {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      } else {
        act.setLoop(THREE.LoopRepeat, Infinity);
      }
      actions[name] = act;
    }
    const ctrl: RunnerAnimController = {
      mixer,
      actions,
      activeClip: null,
    };
    mixer.addEventListener('finished', () => {
      // Smoothly return to Run once a one-shot Jump or Slide finishes!
      const runAct = ctrl.actions.run;
      if (runAct && (ctrl.activeClip === 'jump' || ctrl.activeClip === 'slide')) {
        const prev = ctrl.activeClip ? ctrl.actions[ctrl.activeClip] : undefined;
        runAct.reset();
        runAct.setEffectiveWeight(1);
        runAct.timeScale = 1.18;
        runAct.play();
        if (prev && prev !== runAct) prev.crossFadeTo(runAct, 0.14, false);
        ctrl.activeClip = 'run';
      }
    });
    const startClip = actions.run ? 'run' : Object.keys(actions)[0] ?? null;
    if (startClip && actions[startClip]) {
      actions[startClip]!.play();
      ctrl.activeClip = startClip;
    }
    wrapper.userData.animCtrl = ctrl;
  }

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

function actionToClipName(action: ActionType, paused: boolean): string {
  if (paused) return 'idle';
  if (action === 'jump') return 'jump';
  if (action === 'slide') return 'slide';
  if (action === 'dash') return 'dash';
  return 'run';
}

/**
 * Plays the smooth Blender skeletal animations (Run, Jump, Slide, Dash, Idle)
 * using real wall-clock dtSec (never inflated by Dash speedMult!) with clean cross-fades.
 */
export function animateGltfRunner(
  wrapper: THREE.Group,
  action: ActionType,
  dtSec: number,
  paused: boolean,
): void {
  const ctrl = wrapper.userData.animCtrl as RunnerAnimController | undefined;
  const model = wrapper.getObjectByName('gltfModel');
  if (!model) return;

  if (ctrl) {
    const dt = Math.min(0.05, Math.max(0.0, dtSec));
    const desired = actionToClipName(action, paused);
    const nextAction = ctrl.actions[desired] ?? ctrl.actions.run;
    const targetName = ctrl.actions[desired] ? desired : 'run';

    if (nextAction && ctrl.activeClip !== targetName) {
      const prevAction = ctrl.activeClip ? ctrl.actions[ctrl.activeClip] : undefined;
      nextAction.reset();
      nextAction.setEffectiveWeight(1);
      if (targetName === 'run') nextAction.timeScale = 1.18;
      else if (targetName === 'dash') nextAction.timeScale = 1.32;
      else if (targetName === 'jump') nextAction.timeScale = 1.05;
      else if (targetName === 'slide') nextAction.timeScale = 1.05;
      else nextAction.timeScale = 1.0;
      nextAction.play();
      if (prevAction && prevAction !== nextAction) {
        prevAction.crossFadeTo(nextAction, 0.14, false);
      }
      ctrl.activeClip = targetName;
    }

    // Update mixer first, then track hip lift AND keep boots glued to the surfboard deck
    // when the wrapper is mounted on a surfboard (surfLocked = true).
    ctrl.mixer.update(dt);

    const hips = model.getObjectByName('Hips');
    const hipY = hips ? hips.position.y : 0.95;
    wrapper.userData.animLift = Math.max(0, hipY - 0.95);

    if (wrapper.userData.surfLocked) {
      model.updateMatrixWorld(true);
      const footL = model.getObjectByName('Foot_L');
      const footR = model.getObjectByName('Foot_R');
      const hipsObj = hips ?? null;
      const tmp = new THREE.Vector3();
      const invModel = model.matrixWorld.clone().invert();
      const localY = (obj: THREE.Object3D | null): number => {
        if (!obj) return 0;
        tmp.setFromMatrixPosition(obj.matrixWorld).applyMatrix4(invModel);
        return tmp.y;
      };
      const curMinFoot =
        footL && footR
          ? Math.min(localY(footL), localY(footR))
          : hipsObj
            ? localY(hipsObj) - 0.95
            : 0;
      if (typeof wrapper.userData.restFootY !== 'number' && targetName !== 'jump') {
        wrapper.userData.restFootY = curMinFoot;
      }
      const restY = typeof wrapper.userData.restFootY === 'number' ? wrapper.userData.restFootY : curMinFoot;
      const footOffset = Math.max(0, curMinFoot - restY);
      model.position.y = -footOffset * model.scale.y;
      wrapper.userData.surfFootLift = footOffset * model.scale.y;
    } else {
      model.position.y = 0;
    }
    return;
  }

  model.position.y = paused ? 0 : Math.abs(Math.cos(performance.now() * 0.0115)) * 0.18;
}
