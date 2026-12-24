// An invented city district. One unit is about 20 metres.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE } from '../assets/common.js';

export const N = 9, PITCH = 6, HALF = (N * PITCH) / 2, RIVER = 6;
const BLOCK = 4.7;
export const centre = (i) => (i - (N - 1) / 2) * PITCH;
let seed = 20261;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

export const PARKING = [[2, 1], [5, 2], [1, 4], [4, 5], [8, 3], [3, 8]];
const PARKS = [[4, 3], [7, 6], [0, 7], [2, 6], [8, 0]];
const has = (list, i, j) => list.some(([a, b]) => a === i && b === j);

export function buildCity() {
  const root = new THREE.Group();
  const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; root.add(m); return m; };
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);

  // Base: two banks with the river between them
  const riverX = centre(RIVER), ground = std('#c9d1c6'), edge = std('#1d352e');
  const west = [-HALF - 1, riverX - BLOCK / 2], east = [riverX + BLOCK / 2, HALF + 1];
  const D = HALF * 2 + 2;
  const banks = [west, east].map(([a, b]) => add(box(b - a, 0.5, D, (a + b) / 2, -0.5, 0), ground, false));
  const slab = add(box(D, 0.9, D, 0, -1.9, 0), edge, false);
  const water = add(box(BLOCK, 0.1, D, riverX, -0.75, 0), std('#6fa3ad', { roughness: 0.15, metalness: 0.1 }), false);
  add(mergeGeometries([box(0.05, 0.9, D, west[1], -0.95, 0), box(0.05, 0.9, D, east[0], -0.95, 0)]), std('#8d978c'), false);

  // Blocks: buildings, parks and car parks
  const buildings = [], pads = [], parks = [], lots = [], bays = [], trees = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (i === RIVER) continue;
    const x = centre(i), z = centre(j);
    if (has(PARKS, i, j)) {
      parks.push(box(BLOCK, 0.1, BLOCK, x, 0, z));
      for (let k = 0; k < 16; k++) trees.push([x + (rnd() - 0.5) * 4.1, z + (rnd() - 0.5) * 4.1, 0.55 + rnd() * 0.5]);
      continue;
    }
    if (has(PARKING, i, j)) {
      lots.push(box(BLOCK, 0.08, BLOCK, x, 0, z));
      for (let r = -1; r <= 1; r++) for (let k = 0; k <= 9; k++) bays.push(box(0.04, 0.012, 0.95, x - 2.1 + k * 0.467, 0.08, z + r * 1.5));
      continue;
    }
    pads.push(box(BLOCK, 0.08, BLOCK, x, 0, z));
    const core = Math.exp(-((i - 3.6) ** 2 + (j - 3.4) ** 2) / 7);
    const lots4 = rnd() < 0.3 ? [[0, 0, 3.7, 3.7]] : rnd() < 0.5 ? [[-1.1, 0, 1.8, 3.8], [1.1, -1, 1.8, 1.7], [1.1, 1, 1.8, 1.7]] : [[-1.1, -1.1, 1.8, 1.8], [1.1, -1.1, 1.8, 1.8], [-1.1, 1.1, 1.8, 1.8], [1.1, 1.1, 1.8, 1.8]];
    for (const [dx, dz, w, d] of lots4) {
      const h = 0.9 + rnd() * 1.6 + core * (2 + rnd() * 6.5);
      const kind = h > 5 ? 'office' : rnd() < 0.75 ? 'home' : 'public';
      buildings.push({ x: x + dx, z: z + dz, w, d, h, kind, base: 0.35 + rnd() * 0.65 });
      if (h > 6) buildings.push({ x: x + dx, z: z + dz, w: w * 0.62, d: d * 0.62, h: h * 0.24, y: h, kind, cap: buildings.length - 1 });
    }
  }
  const padMesh = add(mergeGeometries(pads), std('#dfe5da'), false);
  const parkMesh = add(mergeGeometries(parks), std('#8fb086'), false);
  const lotMesh = add(mergeGeometries(lots), std('#8b958e'), false);
  const bayMesh = add(mergeGeometries(bays), std('#eff2ec'), false);

  // Buildings, with floors drawn in the shader so any height looks right
  const bMat = std('#ffffff', { roughness: 0.75 });
  bMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vN2;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vB = position * sc; vN2 = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vN2;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (abs(vN2.y) < 0.5) {
          float across = abs(vN2.x) > 0.5 ? vB.z : vB.x;
          float fy = fract(vB.y / 0.42), fx = fract(across / 0.3 + 0.5);
          float win = smoothstep(0.28, 0.36, fy) * smoothstep(0.84, 0.76, fy) * smoothstep(0.14, 0.22, fx) * smoothstep(0.86, 0.78, fx);
          float fade = 1.0 - smoothstep(0.25, 0.8, fwidth(across / 0.3) + fwidth(vB.y / 0.42));
          diffuseColor.rgb *= 1.0 - 0.38 * mix(0.3, win, fade);
        }`);
  };
  const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), bMat, buildings.length);
  bMesh.castShadow = bMesh.receiveShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), white = new THREE.Color('#fff');
  buildings.forEach((b, k) => { m4.compose(new THREE.Vector3(b.x, 0.08 + (b.y ?? 0), b.z), q, new THREE.Vector3(b.w, b.h, b.d)); bMesh.setMatrixAt(k, m4); bMesh.setColorAt(k, white); });
  root.add(bMesh);

  // Trees, also along the river
  for (let k = 0; k < 40; k++) trees.push([riverX + (k % 2 ? 1 : -1) * (BLOCK / 2 + 0.35), -HALF + (k / 40) * HALF * 2 + 0.6, 0.5 + rnd() * 0.25]);
  const treeMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1).scale(0.8, 1, 0.8).translate(0, 0.62, 0), std('#5d8a5f', { flatShading: true }), trees.length);
  treeMesh.castShadow = true;
  trees.forEach(([x, z, s], k) => { m4.makeScale(s, s, s).setPosition(x, 0.05, z); treeMesh.setMatrixAt(k, m4); });
  root.add(treeMesh);

  // Bridges and road markings
  const roads = Array.from({ length: N - 1 }, (_, k) => centre(k) + PITCH / 2);
  const bridgeZ = [roads[1], roads[4], roads[6]];
  add(mergeGeometries(bridgeZ.flatMap((z) => [box(BLOCK + 0.6, 0.16, 1.2, riverX, -0.15, z), box(BLOCK + 0.6, 0.18, 0.07, riverX, 0, z - 0.6), box(BLOCK + 0.6, 0.18, 0.07, riverX, 0, z + 0.6), box(0.3, 0.8, 1.1, riverX, -0.9, z)])), std('#dfe5da'));
  const dashes = [];
  for (const r of roads) for (let p = -HALF; p < HALF; p += 1.2) {
    dashes.push(box(0.04, 0.012, 0.45, r, 0, p + 0.3));
    if (Math.abs(p + 0.3 - riverX) > BLOCK / 2 + 0.3) dashes.push(box(0.45, 0.012, 0.04, p + 0.3, 0, r));
  }
  const dashMesh = add(mergeGeometries(dashes), std('#f6f8f3'), false);

  // Elevated metro
  const metroZ = roads[2], piers = [];
  for (let x = -HALF; x <= HALF; x += 3) if (Math.abs(x - riverX) > 1.5) piers.push(box(0.22, 1.5, 0.3, x, Math.abs(x - riverX) < BLOCK / 2 ? -0.8 : 0, metroZ));
  add(mergeGeometries([...piers, box(D, 0.2, 0.7, 0, 1.5, metroZ), ...[-15, 0, 24].flatMap((x) => [box(3.4, 0.1, 1.5, x, 1.45, metroZ), box(3.2, 0.08, 1.7, x, 2.75, metroZ), box(0.1, 1.2, 0.1, x - 1.4, 1.55, metroZ - 0.65), box(0.1, 1.2, 0.1, x + 1.4, 1.55, metroZ - 0.65), box(0.1, 1.2, 0.1, x - 1.4, 1.55, metroZ + 0.65), box(0.1, 1.2, 0.1, x + 1.4, 1.55, metroZ + 0.65)])]), std('#eef1ea'));
  const train = add(mergeGeometries([0, 1, 2].map((k) => box(1.7, 0.55, 0.5, (k - 1) * 1.8, 1.72, 0))), std('#d9531f', { roughness: 0.4 }));
  train.position.z = metroZ;

  // Traffic keeps left
  const carMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.2, 0.25).translate(0, 0.14, 0), std('#fff', { roughness: 0.4 }), 170);
  carMesh.castShadow = true;
  const paints = ['#f4f7f1', '#f4f7f1', '#33453f', '#a9b4ac', '#b03812', '#e9b93a', '#3d6f80'].map((c) => new THREE.Color(c));
  const cars = Array.from({ length: 170 }, (_, k) => {
    const alongX = k % 2 === 0;
    carMesh.setColorAt(k, paints[k % paints.length]);
    return { alongX, road: alongX ? bridgeZ[(k / 2) % 3] : roads[((k - 1) / 2) % roads.length], dir: rnd() < 0.5 ? 1 : -1, p: (rnd() - 0.5) * HALF * 2, v: 1.4 + rnd() * 1.3 };
  });
  root.add(carMesh);

  const rot = [0, Math.PI / 2];
  const move = (dt, share, time) => {
    const active = Math.round(cars.length * share);
    cars.forEach((c, k) => {
      c.p += c.v * c.dir * dt;
      if (Math.abs(c.p) > HALF + 0.5) c.p = -Math.sign(c.p) * (HALF + 0.5);
      const side = 0.27 * c.dir;
      if (c.alongX) m4.makeRotationY(rot[0]).setPosition(c.p, 0, c.road - side); else m4.makeRotationY(rot[1]).setPosition(c.road + side, 0, c.p);
      if (k >= active) m4.makeScale(0, 0, 0);
      carMesh.setMatrixAt(k, m4);
    });
    carMesh.instanceMatrix.needsUpdate = true;
    train.position.x = Math.sin(time * 0.12) * (HALF - 3);
  };

  // Water mains under the roads: hidden until the water layer is on
  const pipes = new THREE.Group();
  const pipeMat = () => new THREE.MeshStandardMaterial({ color: '#2f7fa3', emissive: '#2f7fa3', emissiveIntensity: 0.6, roughness: 0.4 });
  const tube = (r, len, alongX) => { const g = new THREE.CylinderGeometry(r, r, len, 10); return alongX ? g.rotateZ(Math.PI / 2) : g.rotateX(Math.PI / 2); };
  const mains = roads.map((r) => {
    const z = new THREE.Mesh(tube(0.13, HALF * 2, false), pipeMat()); z.position.set(r, -0.28, 0);
    pipes.add(z);
    return z;
  });
  for (const r of roads) { const x = new THREE.Mesh(tube(0.09, HALF * 2, true), pipeMat()); x.position.set(0, -0.28, r); pipes.add(x); }
  const leakAt = new THREE.Vector3(roads[2], 0.05, roads[4]);
  root.add(pipes);
  pipes.visible = false;

  const solids = [banks[0], padMesh, parkMesh, lotMesh, bayMesh, dashMesh].map((m) => m.material);
  const seeThrough = (on) => solids.forEach((m) => { m.transparent = on; m.opacity = on ? 0.3 : 1; m.depthWrite = !on; m.needsUpdate = true; });
  return { root, buildings, bMesh, move, pipes, mains, leakAt, roads, seeThrough, slab, water };
}
