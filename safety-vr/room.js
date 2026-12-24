// The plant room: walls, electrical panel, alarm point and extinguishers.
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, TextPanel } from '../assets/common.js';

const std = (color, roughness = 0.7, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const mesh = (geo, mat, x = 0, y = 0, z = 0, shadow = true) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = shadow;
  return m;
};
const box = (w, h, d, r = 0.01) => new RoundedBoxGeometry(w, h, d, 2, r);

function wallTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#e3e6dc'; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = '#6f8f84'; g.fillRect(0, 300, 1024, 212);          // painted dado
  g.fillStyle = '#2d463d'; g.fillRect(0, 296, 1024, 6);
  g.fillStyle = 'rgba(0,0,0,.07)';
  for (let y = 0; y < 512; y += 32) { g.fillRect(0, y, 1024, 1.5); for (let x = (y / 32) % 2 ? 0 : 48; x < 1024; x += 96) g.fillRect(x, y, 1.5, 32); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function hazardTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#e9b93a'; g.fillRect(0, 0, 256, 32);
  g.fillStyle = '#1b1f1d';
  for (let x = -32; x < 288; x += 64) { g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 32, 32); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export const PANEL = { x: 0.75, base: 0.62, z: -2.5 };

export function buildRoom(scene) {
  const W = 8, H = 3.2, D = 7;
  const wall = wallTexture();
  const wallMat = new THREE.MeshStandardMaterial({ map: wall, roughness: 0.9 });
  const add = (o) => { scene.add(o); return o; };
  const plane = (w, h, x, y, z, ry, mat) => { const m = mesh(new THREE.PlaneGeometry(w, h), mat, x, y, z); m.castShadow = false; m.rotation.y = ry; return add(m); };
  plane(W, H, 0, H / 2, -D / 2 + 0.5, 0, wallMat);
  plane(D, H, -W / 2, H / 2, 0.5, Math.PI / 2, wallMat);
  plane(D, H, W / 2, H / 2, 0.5, -Math.PI / 2, wallMat);
  plane(W, H, 0, H / 2, D / 2 + 0.5, Math.PI, wallMat);
  const floor = add(mesh(new THREE.PlaneGeometry(W, D), std('#8d938c', 0.55), 0, 0, 0.5)); floor.rotation.x = -Math.PI / 2; floor.castShadow = false;
  const ceil = add(mesh(new THREE.PlaneGeometry(W, D), std('#c9cec6', 1), 0, H, 0.5, false)); ceil.rotation.x = Math.PI / 2;
  for (const x of [-2, 2]) add(mesh(box(0.22, 0.05, 2.6), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#f3f7ff', emissiveIntensity: 2.2 }), x, H - 0.05, 0, false));

  // Hazard line around the panel
  const hz = hazardTexture();
  const strip = (w, x, z, ry) => { const t = hz.clone(); t.repeat.x = w * 2; const m = mesh(new THREE.PlaneGeometry(w, 0.1), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }), x, 0.004, z); m.rotation.set(-Math.PI / 2, 0, ry); m.castShadow = false; add(m); };
  strip(2.4, PANEL.x, -1.55, 0); strip(1.4, PANEL.x - 1.2, -2.25, Math.PI / 2); strip(1.4, PANEL.x + 1.2, -2.25, Math.PI / 2);

  // Electrical panel: three doors with meters, lamps and breakers
  const cab = new THREE.Group();
  cab.position.set(PANEL.x, 0, -2.76);
  const grey = std('#aab3b0', 0.45, 0.35), dark = std('#2a302e', 0.6, 0.2), steel = std('#7f8886', 0.35, 0.8);
  cab.add(mesh(box(1.66, 0.12, 0.42), dark, 0, 0.06, 0), mesh(box(1.7, 1.9, 0.46, 0.015), grey, 0, 1.07, 0));
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.555;
    cab.add(mesh(box(0.53, 1.8, 0.03), std('#b9c1be', 0.4, 0.3), x, 1.07, 0.235), mesh(box(0.025, 0.2, 0.04), dark, x + 0.21, 1.02, 0.262));
    const face = mesh(new THREE.CircleGeometry(0.075, 28), std('#f3f4ee', 0.4), x, 1.72, 0.254); cab.add(face);
    const ring = mesh(new THREE.TorusGeometry(0.077, 0.009, 8, 28), dark, x, 1.72, 0.254); cab.add(ring);
    const needle = mesh(new THREE.PlaneGeometry(0.006, 0.06), std('#b03812'), x, 1.735, 0.257); needle.rotation.z = 0.5 - i * 0.6; cab.add(needle);
    ['#d43d2a', '#e9b93a', '#3f9b62'].forEach((c, k) => cab.add(mesh(new THREE.SphereGeometry(0.017, 12, 8), std(c, 0.3, 0, { emissive: c, emissiveIntensity: 1.2 }), x - 0.07 + k * 0.07, 1.55, 0.255)));
    for (let s = 0; s < 6; s++) cab.add(mesh(box(0.3, 0.012, 0.01, 0.002), dark, x, 0.3 + s * 0.035, 0.252));
  }
  for (const x of [-0.5, 0, 0.5]) cab.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.2, 14), steel, x, 2.62, 0));
  const warn = new TextPanel(0.3, 0.3, { px: 192, title: 40, align: 'center' });
  warn.set('415 V', '', '#e9b93a', '#1b1f1d'); warn.position.set(0, 1.3, 0.256); cab.add(warn);
  scene.add(cab);

  // Alarm call point
  const alarm = new THREE.Group();
  alarm.position.set(-0.75, 1.35, -2.95);
  const red = std('#c62d1f', 0.45);
  alarm.add(mesh(box(0.24, 0.24, 0.08, 0.015), red));
  const button = mesh(box(0.13, 0.13, 0.03), std('#f4f2ea', 0.5), 0, 0, 0.045); alarm.add(button);
  alarm.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 20).rotateX(Math.PI / 2), std('#1b1f1d'), 0, 0, 0.064));
  const beacon = mesh(new THREE.SphereGeometry(0.07, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), std('#c62d1f', 0.2, 0, { emissive: '#ff3015', emissiveIntensity: 0 }), 0, 0.72, 0); beacon.rotation.x = Math.PI / 2; alarm.add(beacon);
  scene.add(alarm);

  // Extinguishers on a stand
  add(mesh(box(1.7, 0.12, 0.4), std('#2d463d', 0.8), -2.35, 0.06, -2.55));
  const exts = ['water', 'co2', 'foam'].map((kind, i) => {
    const e = buildExtinguisher(kind);
    e.position.set(-2.9 + i * 0.55, 0.12, -2.55);
    scene.add(e);
    return e;
  });
  return { alarm, button, beacon, exts };
}

const BAND = { water: '#f4f2ea', co2: '#1b1f1d', foam: '#e8d9a8' };
export function buildExtinguisher(kind) {
  const g = new THREE.Group();
  g.userData.kind = kind;
  const red = std('#c62d1f', 0.3, 0.15), black = std('#1b1f1d', 0.55), steel = std('#a9b0ad', 0.3, 0.85);
  const r = 0.085, h = 0.46;
  const prof = [[0, 0], [r, 0], [r, h], [r * 0.93, h + 0.03], [r * 0.7, h + 0.06], [r * 0.32, h + 0.08], [r * 0.3, h + 0.11], [0, h + 0.11]].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(prof, 32), red));
  g.add(mesh(new THREE.CylinderGeometry(r + 0.001, r + 0.001, 0.07, 32, 1, true), std(BAND[kind], 0.5), 0, h - 0.06, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.06, 16), steel, 0, h + 0.13, 0));
  const top = mesh(box(0.028, 0.014, 0.17, 0.005), black, 0, h + 0.2, 0.06); top.rotation.x = -0.18; g.add(top);
  g.add(mesh(box(0.028, 0.014, 0.15, 0.005), black, 0, h + 0.155, 0.06));
  const pin = new THREE.Group();
  pin.position.set(0, h + 0.18, 0.02);
  const brass = std('#e9b93a', 0.35, 0.8);
  pin.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 8).rotateZ(Math.PI / 2), brass));
  const ring = mesh(new THREE.TorusGeometry(0.026, 0.004, 8, 24), brass, 0.06, 0, 0); pin.add(ring);
  g.add(pin); g.userData.pin = pin;
  // Hose and nozzle point toward -z
  const curve = new THREE.CatmullRomCurve3([[0, h + 0.13, -0.02], [0, h + 0.15, -0.1], [0.05, h + 0.02, -0.17], [0.05, h - 0.08, -0.17]].map((p) => new THREE.Vector3(...p)));
  g.add(mesh(new THREE.TubeGeometry(curve, 24, 0.011, 8), black));
  const horn = mesh(new THREE.CylinderGeometry(kind === 'co2' ? 0.045 : 0.018, 0.014, 0.17, 20, 1, false), black, 0.05, h - 0.02, -0.17); horn.rotation.x = Math.PI; horn.position.y = h - 0.15; g.add(horn);
  g.userData.hose = [g.children.at(-2), horn];
  return g;
}

/** Version held in the hand: the horn points forward along -z. */
export function heldExtinguisher() {
  const g = buildExtinguisher('co2');
  g.userData.hose.forEach((o) => g.remove(o));
  const black = std('#1b1f1d', 0.55);
  const curve = new THREE.CatmullRomCurve3([[0, 0.59, -0.02], [0, 0.63, -0.1], [-0.05, 0.68, -0.16], [-0.06, 0.7, -0.22]].map((p) => new THREE.Vector3(...p)));
  g.add(mesh(new THREE.TubeGeometry(curve, 24, 0.012, 8), black));
  const horn = mesh(new THREE.CylinderGeometry(0.014, 0.05, 0.2, 24).rotateX(Math.PI / 2), black, -0.06, 0.7, -0.32); g.add(horn);
  const tip = new THREE.Object3D(); tip.position.set(-0.06, 0.7, -0.43); g.add(tip);
  g.userData.tip = tip;
  g.traverse((o) => { o.castShadow = false; });
  return g;
}
