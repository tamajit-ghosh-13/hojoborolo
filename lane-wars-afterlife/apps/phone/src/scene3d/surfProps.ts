import { TEAM_META, type TeamId } from '@lane-wars/shared';
import * as THREE from 'three';

export type SurfGesture = 'shaka' | 'quack' | 'salsa' | 'derp';

export const TEAM_SEA_A: Record<TeamId, number> = {
  red: 0x0e9bb0,
  blue: 0x0284c7,
  green: 0x0d9488,
};

export const TEAM_SEA_B: Record<TeamId, number> = {
  red: 0x0b7f96,
  blue: 0x0369a1,
  green: 0x0f766e,
};

export function makeSunsetOceanSkyTexture(): THREE.CanvasTexture {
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

/**
 * Low-poly tropical surfboard with upturned nose, racing stripe, tail fin, and frothy wake.
 */
export function buildSurfboard(team: TeamId): THREE.Group {
  const group = new THREE.Group();
  const teamColor = new THREE.Color(TEAM_META[team].color);

  const deckMat = new THREE.MeshStandardMaterial({
    color: teamColor,
    roughness: 0.25,
    metalness: 0.08,
    flatShading: true,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    roughness: 0.3,
    flatShading: true,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    roughness: 0.35,
    flatShading: true,
  });
  const foamMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.82,
  });

  // Main deck slab
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.11, 2.35), deckMat);
  deck.position.set(0, 0.08, 0.02);
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);

  // Upturned pointed nose
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.95, 4), deckMat);
  nose.rotation.set(-Math.PI / 2 - 0.18, Math.PI / 4, 0);
  nose.scale.set(1.25, 1.0, 0.22);
  nose.position.set(0, 0.15, -1.35);
  group.add(nose);

  // Center cream racing stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.125, 2.2), stripeMat);
  stripe.position.set(0, 0.085, -0.02);
  group.add(stripe);

  // Tail fin underneath
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.42), finMat);
  fin.position.set(0, -0.04, 0.88);
  group.add(fin);

  // Trailing white V-wake foam ribbons
  const wakeGroup = new THREE.Group();
  wakeGroup.name = 'surfWake';
  for (const side of [-1, 1] as const) {
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 1.95), foamMat);
    ribbon.position.set(side * 0.56, 0.04, 1.55);
    ribbon.rotation.y = side * -0.24;
    wakeGroup.add(ribbon);
  }
  const tailSpray = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.36), foamMat);
  tailSpray.position.set(0, 0.05, 1.25);
  wakeGroup.add(tailSpray);
  group.add(wakeGroup);

  return group;
}

/**
 * Striped bobbing sea buoy with warm solar beacon (replaces dark railway lanterns).
 */
export function buildSeaBuoy(side: number): THREE.Group {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.4, flatShading: true });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.45, flatShading: true });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const floatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.55, 7), baseMat);
  floatBase.position.y = 0.22;
  g.add(floatBase);

  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.35, 7), whiteMat);
  ring.position.y = 0.65;
  g.add(ring);

  const topCone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.62, 6), baseMat);
  topCone.position.y = 1.12;
  g.add(topCone);

  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), beaconMat);
  beacon.position.y = 1.55;
  g.add(beacon);

  // Subtle white splash ring at waterline
  const foam = new THREE.Mesh(
    new THREE.RingGeometry(0.52, 0.78, 10),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.68, side: THREE.DoubleSide }),
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.04;
  g.add(foam);

  g.rotation.z = side * 0.08;
  return g;
}

/**
 * Cheerful low-poly palm-tree island with a beach umbrella or rubber ducky (replaces dark circus tents).
 */
export function buildTropicalIsland(index: number, side: number): THREE.Group {
  const g = new THREE.Group();
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.9, flatShading: true });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85, flatShading: true });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.6, flatShading: true });

  // Sand mound
  const sand = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.6, 1.1, 7), sandMat);
  sand.position.y = 0.1;
  g.add(sand);

  // Foam shoreline ring
  const foam = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 4.15, 10),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.03;
  g.add(foam);

  // Curving palm trunk
  const palm = new THREE.Group();
  const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 2.5, 5), trunkMat);
  t1.position.set(0, 1.5, 0);
  t1.rotation.z = -side * 0.18;
  palm.add(t1);

  const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.2, 5), trunkMat);
  t2.position.set(side * 0.42, 3.55, 0);
  t2.rotation.z = -side * 0.3;
  palm.add(t2);

  // Palm fronds
  for (let f = 0; f < 5; f += 1) {
    const angle = (f / 5) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.2, 4), leafMat);
    frond.position.set(side * 0.72 + Math.cos(angle) * 0.85, 4.35, Math.sin(angle) * 0.85);
    frond.rotation.set(Math.sin(angle) * 0.95, 0, -Math.cos(angle) * 0.95);
    palm.add(frond);
  }
  g.add(palm);

  // Alternate between a striped beach umbrella and a giant goofy rubber ducky!
  if (index % 2 === 0) {
    const duckMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, flatShading: true });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4, flatShading: true });
    const duck = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 6), duckMat);
    body.scale.set(1.0, 0.78, 1.25);
    body.position.y = 0.7;
    duck.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), duckMat);
    head.position.set(0, 1.5, -0.55);
    duck.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.45, 5), beakMat);
    beak.rotation.x = -Math.PI / 2;
    beak.position.set(0, 1.45, -1.08);
    duck.add(beak);
    duck.position.set(-side * 1.45, 0.35, 1.1);
    duck.rotation.y = side * 0.75;
    g.add(duck);
  } else {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.5 });
    const umbMat = new THREE.MeshStandardMaterial({
      color: index % 4 === 1 ? 0xf43f5e : 0x3b82f6,
      roughness: 0.5,
      flatShading: true,
    });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.5, 5), poleMat);
    pole.position.set(-side * 1.2, 1.45, 0.8);
    pole.rotation.z = side * 0.14;
    g.add(pole);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.65, 6), umbMat);
    canopy.position.set(-side * 1.38, 2.6, 0.8);
    canopy.rotation.z = side * 0.14;
    g.add(canopy);
  }

  return g;
}

/**
 * Low-poly puffy white cloud for the bright sunset ocean sky.
 */
export function buildPuffyCloud(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xfffdf5, transparent: true, opacity: 0.9, fog: false });
  const puffs: Array<[number, number, number, number]> = [
    [0, 0, 0, 2.2],
    [-1.8, -0.35, 0.2, 1.55],
    [1.9, -0.25, -0.1, 1.65],
    [0.6, 0.75, -0.15, 1.4],
  ];
  for (const [x, y, z, r] of puffs) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat);
    m.position.set(x, y, z);
    g.add(m);
  }
  g.scale.setScalar(scale);
  return g;
}
