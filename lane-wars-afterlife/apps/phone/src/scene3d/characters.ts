import type { ActionType, TeamId } from '@lane-wars/shared';
import * as THREE from 'three';

export interface RunnerRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  accessoryPivot: THREE.Group;
  emblemMat: THREE.MeshStandardMaterial;
}

const PALETTES: Record<TeamId, { primary: number; dark: number; accent: number; eye: number }> = {
  red: { primary: 0xd93045, dark: 0x7c1523, accent: 0xf4c44e, eye: 0xffe27a },
  blue: { primary: 0x2b6fe8, dark: 0x16397d, accent: 0xf4c44e, eye: 0x67e8f9 },
  green: { primary: 0x1fb36b, dark: 0x0f5c37, accent: 0xe6b84c, eye: 0xffe27a },
};

function flatMat(color: number, roughness = 0.72, metalness = 0.08): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

function glowMat(color: number, intensity = 1.6): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.25,
    flatShading: true,
  });
}

function buildTeamEmblem(team: TeamId, mat: THREE.MeshStandardMaterial): THREE.Mesh {
  if (team === 'red') {
    return new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 6, 16), mat);
  }
  if (team === 'blue') {
    const geo = new THREE.RingGeometry(0.13, 0.2, 4);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.z = Math.PI / 4;
    return mesh;
  }
  const triGeo = new THREE.RingGeometry(0.13, 0.21, 3);
  const mesh = new THREE.Mesh(triGeo, mat);
  mesh.rotation.z = Math.PI / 2;
  return mesh;
}

/**
 * Builds one of the three Style A "Low-Poly Haunted Carnival" 3D runner models:
 * - Red (Crimson Acrobat): spiky crown hood, ivory skull mask, flowing crimson cape
 * - Blue (Cobalt Jester): twin-horned jester hood with brass bells, cyan visor
 * - Green (Emerald Masquerade): feathered emerald hood, brass masquerade mask, gold scarf
 *
 * Character faces -Z (away from the behind-the-runner phone camera).
 */
export function buildRunnerModel(team: TeamId): RunnerRig {
  const pal = PALETTES[team];
  const primaryMat = flatMat(pal.primary, 0.68, 0.08);
  const darkMat = flatMat(pal.dark, 0.78, 0.05);
  const goldMat = flatMat(pal.accent, 0.32, 0.78);
  const leatherMat = flatMat(0x4b2f21, 0.85, 0.05);
  const skinMat = flatMat(0xf0c9a8, 0.75, 0.0);
  const eyeMat = glowMat(pal.eye, 1.9);
  const emblemColor = team === 'red' ? 0xff7b88 : team === 'blue' ? 0x67e8f9 : 0x6ee7b7;
  const emblemMat = glowMat(emblemColor, 1.6);

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.02;
  root.add(body);

  // Tapered low-poly tunic torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.86, 6), primaryMat);
  torso.position.y = 0.22;
  torso.castShadow = true;
  body.add(torso);

  // Gold belt + buckle
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.39, 0.12, 6), leatherMat);
  belt.position.y = -0.05;
  body.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.08), goldMat);
  buckle.position.set(0, -0.05, -0.37);
  body.add(buckle);

  // Glowing team shape emblem on front (-Z). Back emblem mounts on the outer cape/back so it never clips.
  const frontEmblem = buildTeamEmblem(team, emblemMat);
  frontEmblem.position.set(0, 0.28, -0.37);
  frontEmblem.rotation.y = Math.PI;
  body.add(frontEmblem);
  if (team !== 'red') {
    const backEmblem = buildTeamEmblem(team, emblemMat);
    backEmblem.position.set(0, 0.28, 0.39);
    body.add(backEmblem);
  }

  // Head group
  const head = new THREE.Group();
  head.position.set(0, 0.96, 0);
  body.add(head);

  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.33, 0), skinMat);
  skull.castShadow = true;
  head.add(skull);

  // Hood shell wrapping the back & top of head
  const hood = new THREE.Mesh(new THREE.DodecahedronGeometry(0.39, 0), primaryMat);
  hood.position.set(0, 0.05, 0.06);
  hood.scale.set(1.04, 1.06, 1.08);
  hood.castShadow = true;
  head.add(hood);

  // Accessory pivot (animated cape, jester bell sway, or flowing emerald scarf)
  const accessoryPivot = new THREE.Group();
  body.add(accessoryPivot);

  if (team === 'red') {
    // Spiky crimson crown on hood
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI * 2 * i) / 6;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 4), i % 2 === 0 ? primaryMat : goldMat);
      spike.position.set(Math.sin(a) * 0.28, 0.42, Math.cos(a) * 0.24 + 0.04);
      spike.rotation.z = -Math.sin(a) * 0.35;
      spike.rotation.x = Math.cos(a) * 0.25;
      head.add(spike);
    }

    // Bone-white skull mask (front -Z)
    const mask = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), flatMat(0xf5efe6, 0.65));
    mask.position.set(0, -0.02, -0.22);
    mask.scale.set(0.95, 1.05, 0.6);
    head.add(mask);

    for (const sx of [-0.09, 0.09]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.06), eyeMat);
      eye.position.set(sx, 0.02, -0.35);
      head.add(eye);
    }

    // Flowing Crimson Acrobat cape with gold bottom hem (negative X tilt billows outward toward +Z!)
    accessoryPivot.position.set(0, 0.62, 0.36);
    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.02, 0.06), darkMat);
    cape.position.set(0, -0.48, 0.14);
    cape.rotation.x = -0.18;
    cape.castShadow = true;
    accessoryPivot.add(cape);

    const hem = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.09, 0.08), goldMat);
    hem.position.set(0, -0.5, 0.0);
    cape.add(hem);

    // Mount Red's glowing circle emblem on the outer face of the cape so it never clips
    const capeEmblem = buildTeamEmblem(team, emblemMat);
    capeEmblem.position.set(0, 0.05, 0.06);
    cape.add(capeEmblem);

    const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), goldMat);
    clasp.position.set(0, 0.0, 0.06);
    accessoryPivot.add(clasp);
  } else if (team === 'blue') {
    // Twin-horned Cobalt Jester hood tipped with glossy brass bells
    for (const side of [-1, 1] as const) {
      const hornA = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.56, 5), primaryMat);
      hornA.position.set(side * 0.34, 0.36, 0.05);
      hornA.rotation.z = -side * 0.68;
      hornA.rotation.x = 0.2;
      head.add(hornA);

      const hornTip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.42, 5), darkMat);
      hornTip.position.set(side * 0.62, 0.24, 0.12);
      hornTip.rotation.z = -side * 1.48;
      head.add(hornTip);

      const bell = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 1), goldMat);
      bell.position.set(side * 0.78, 0.06, 0.12);
      head.add(bell);
    }

    // Center crest bell
    const centerBell = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 1), goldMat);
    centerBell.position.set(0, 0.48, 0.02);
    head.add(centerBell);

    // Dark visor + cyan glowing eyes
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.16), flatMat(0x161b33, 0.3, 0.5));
    visor.position.set(0, 0.02, -0.29);
    head.add(visor);
    for (const sx of [-0.11, 0.11]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.05), eyeMat);
      eye.position.set(sx, 0.02, -0.37);
      head.add(eye);
    }

    // Hanging gold sash tail behind hips (negative X tilt trails outward toward +Z)
    accessoryPivot.position.set(0, -0.02, 0.42);
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 0.07), goldMat);
    sash.position.set(0.16, -0.28, 0.1);
    sash.rotation.x = -0.22;
    sash.rotation.z = 0.18;
    accessoryPivot.add(sash);
  } else {
    // Emerald Masquerade feathered hood + golden scarf tail
    for (const side of [-1, 1] as const) {
      const feather = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.46, 4), primaryMat);
      feather.position.set(side * 0.34, 0.34, 0.06);
      feather.rotation.z = -side * 0.48;
      feather.rotation.x = 0.28;
      head.add(feather);
    }

    // Ornate brass masquerade mask
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.16), goldMat);
    mask.position.set(0, 0.03, -0.28);
    head.add(mask);
    for (const sx of [-0.12, 0.12]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.06), eyeMat);
      eye.position.set(sx, 0.03, -0.36);
      head.add(eye);
    }

    // Layered gold neck scarf wrapping around shoulders + fluttering tail behind!
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 5, 8), goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.64, 0);
    body.add(collar);

    accessoryPivot.position.set(0, 0.6, 0.4);
    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.88, 0.06), goldMat);
    scarf.position.set(0.08, -0.38, 0.2);
    scarf.rotation.x = -0.32;
    scarf.rotation.z = 0.12;
    scarf.castShadow = true;
    accessoryPivot.add(scarf);
  }

  // Articulated arms
  const makeArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.44, 0.52, 0);
    const shoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), team === 'blue' ? darkMat : goldMat);
    pivot.add(shoulder);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.58, 5), primaryMat);
    arm.position.y = -0.28;
    arm.castShadow = true;
    pivot.add(arm);
    const glove = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), leatherMat);
    glove.position.y = -0.58;
    pivot.add(glove);
    return pivot;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  body.add(leftArm, rightArm);

  // Articulated legs + golden-trimmed boots
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.2, -0.2, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.56, 5), darkMat);
    leg.position.y = -0.28;
    leg.castShadow = true;
    pivot.add(leg);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.38), team === 'red' ? goldMat : leatherMat);
    boot.position.set(0, -0.66, -0.08);
    boot.castShadow = true;
    pivot.add(boot);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.28), goldMat);
    trim.position.set(0, -0.52, 0);
    pivot.add(trim);
    return pivot;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  body.add(leftLeg, rightLeg);

  return {
    root,
    body,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    accessoryPivot,
    emblemMat,
  };
}

/**
 * Updates articulated low-poly run/jump/slide/dash/collect pose each frame.
 */
export function animateRunnerRig(
  rig: RunnerRig,
  action: ActionType,
  timeSec: number,
  paused: boolean,
): void {
  const t = paused ? 0 : timeSec;
  const stride = Math.sin(t * 11.5);
  const flutter = Math.sin(t * 8.2);

  if (action === 'jump') {
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 2.75, 0.24);
    rig.body.rotation.x = THREE.MathUtils.lerp(rig.body.rotation.x, -0.22, 0.2);
    rig.body.scale.lerp(new THREE.Vector3(0.94, 1.08, 0.94), 0.2);
    rig.leftLeg.rotation.x = 0.65;
    rig.rightLeg.rotation.x = -0.85;
    rig.leftArm.rotation.x = -1.1;
    rig.rightArm.rotation.x = -0.65;
    rig.accessoryPivot.rotation.x = -0.38 - flutter * 0.14;
  } else if (action === 'slide') {
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 0.58, 0.28);
    rig.body.rotation.x = THREE.MathUtils.lerp(rig.body.rotation.x, -1.05, 0.26);
    rig.body.scale.lerp(new THREE.Vector3(1.1, 0.72, 1.1), 0.24);
    rig.leftLeg.rotation.x = 0.25;
    rig.rightLeg.rotation.x = 0.15;
    rig.leftArm.rotation.x = 0.85;
    rig.rightArm.rotation.x = 0.85;
    rig.accessoryPivot.rotation.x = -0.45;
  } else if (action === 'dash') {
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 1.38, 0.24);
    rig.body.rotation.x = THREE.MathUtils.lerp(rig.body.rotation.x, 0.48, 0.24);
    rig.body.scale.lerp(new THREE.Vector3(0.95, 1.04, 1.12), 0.22);
    rig.leftArm.rotation.x = 1.2;
    rig.rightArm.rotation.x = 1.2;
    rig.leftLeg.rotation.x = stride * 0.95;
    rig.rightLeg.rotation.x = -stride * 0.95;
    rig.accessoryPivot.rotation.x = -0.68 - flutter * 0.15;
  } else {
    const bounce = paused ? 0 : Math.abs(Math.cos(t * 11.5)) * 0.16;
    rig.body.position.y = THREE.MathUtils.lerp(rig.body.position.y, 1.02 + bounce, 0.25);
    rig.body.rotation.x = THREE.MathUtils.lerp(rig.body.rotation.x, 0.14, 0.2);
    rig.body.scale.lerp(new THREE.Vector3(1, 1, 1), 0.22);
    rig.leftLeg.rotation.x = stride * 0.85;
    rig.rightLeg.rotation.x = -stride * 0.85;
    rig.leftArm.rotation.x = -stride * 0.72;
    rig.rightArm.rotation.x = stride * 0.72;
    rig.accessoryPivot.rotation.x = -0.22 - flutter * 0.12;
  }
}
