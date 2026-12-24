// An invented sandstone pavilion, modelled entirely in code. One unit is one metre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function stoneTexture(base, dark, light) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1800; i++) {
    g.globalAlpha = 0.05 + rnd() * 0.09;
    g.fillStyle = rnd() > 0.5 ? dark : light;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 14, 1 + rnd() * 2.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const materials = () => ({
  red: new THREE.MeshStandardMaterial({ map: stoneTexture('#b5674a', '#7d3f2c', '#d99673'), roughness: 0.85 }),
  buff: new THREE.MeshStandardMaterial({ map: stoneTexture('#dcb488', '#b08555', '#f2d8b4'), roughness: 0.85 }),
  marble: new THREE.MeshStandardMaterial({ map: stoneTexture('#efeae0', '#cfc8ba', '#ffffff'), roughness: 0.45 }),
  brass: new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.3, metalness: 0.9 }),
});

const at = (g, x, y, z, ry = 0) => g.rotateY(ry).translate(x, y, z);
/** Box standing on y = 0, with texture scaled to its real size. */
function box(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) { const [a, b] = dims[Math.floor(i / 4)]; uv.setXY(i, uv.getX(i) * a * 0.5, uv.getY(i) * b * 0.5); }
  return g;
}
const lathe = (pts, seg = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
/** Square sloped skirt: chhajja eaves. */
const skirt = (top, bottom, h) => {
  const g = new THREE.CylinderGeometry(top * Math.SQRT2, bottom * Math.SQRT2, h, 4, 1, false).toNonIndexed().rotateY(Math.PI / 4).translate(0, h / 2, 0);
  g.computeVertexNormals();
  return g;
};

const columnProfile = (h, r) => [[0, 0], [r * 1.7, 0], [r * 1.7, h * 0.05], [r * 1.25, h * 0.08], [r * 1.35, h * 0.12], [r, h * 0.16], [r * 0.92, h * 0.5], [r * 0.86, h * 0.8], [r * 1.15, h * 0.83], [r * 0.9, h * 0.86], [r * 1.5, h * 0.93], [r * 1.7, h * 0.95], [r * 1.7, h], [0, h]];
const domeProfile = (r, h) => {
  const p = [];
  for (let i = 0; i <= 26; i++) {
    const a = (i / 26) * (Math.PI / 2);
    // A round shoulder that bulges slightly, then draws up to a point.
    p.push([r * (Math.cos(a) ** 0.8) * (1 + 0.1 * Math.sin(a * 2.6)) + 0.001, h * (Math.sin(a) * 0.82 + 0.18 * (i / 26) ** 3)]);
  }
  return p;
};
const finialProfile = (s) => [[0, 0], [0.16, 0], [0.18, 0.05], [0.07, 0.1], [0.06, 0.16], [0.17, 0.27], [0.18, 0.34], [0.07, 0.45], [0.05, 0.5], [0.11, 0.58], [0.05, 0.68], [0.025, 0.85], [0.001, 1.05]].map(([r, y]) => [r * s, y * s]);

/** Panel with a cusped arch cut out of its lower edge. */
function cuspedArch(w, h, depth) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0).lineTo(-w / 2, h).lineTo(w / 2, h).lineTo(w / 2, 0);
  const rx = w / 2 - 0.06, ry = h * 0.84, n = 90;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    const f = 0.86 + 0.14 * Math.abs(Math.sin(a * 4.5));
    const point = 1 + 0.1 * Math.exp(-(((a - Math.PI / 2) / 0.12) ** 2));
    s.lineTo(Math.cos(a) * rx * f, Math.sin(a) * ry * f * point);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}
/** Pierced stone screen (jali). */
function jali(w, h, depth) {
  const s = new THREE.Shape().moveTo(-w / 2, 0).lineTo(-w / 2, h).lineTo(w / 2, h).lineTo(w / 2, 0).closePath();
  const pitch = 0.17, r = 0.066, rowH = pitch * 0.866;
  for (let row = 0, y = 0.13; y < h - 0.1; row++, y += rowH) {
    for (let x = -w / 2 + 0.13 + (row % 2) * (pitch / 2); x < w / 2 - 0.1; x += pitch) {
      const hole = new THREE.Path();
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 2 + Math.PI / 2, q = k % 2 ? r * 0.58 : r * 1.12;
        k ? hole.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q) : hole.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      }
      s.holes.push(hole);
    }
  }
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

export function buildPavilion() {
  const mat = materials();
  const parts = {};
  const part = (name, y, lift) => {
    const bins = { red: [], buff: [], marble: [], brass: [] };
    return parts[name] = { bins, y, lift, group: new THREE.Group(), add: (m, ...g) => bins[m].push(...g) };
  };
  const sides = (fn) => { for (let k = 0; k < 4; k++) fn((k * Math.PI) / 2, k); };
  const spin = (g, a) => g.rotateY(a);

  // Plinth
  const plinth = part('plinth', 0, 0);
  plinth.add('red', box(9, 0.35, 9), at(box(8.2, 0.55, 8.2), 0, 0.35, 0));
  plinth.add('buff', at(box(8.36, 0.09, 8.36), 0, 0.82, 0));
  for (let i = 0; i < 5; i++) plinth.add('buff', at(box(2.4, 0.16 * (i + 1), 0.34), 0, 0, 5.45 - i * 0.34 + 0.17));
  for (const x of [-1.38, 1.38]) plinth.add('red', at(box(0.3, 0.95, 1.9), x, 0, 4.85));
  sides((a) => { for (let i = -3; i <= 3; i++) plinth.add('buff', spin(at(box(0.7, 0.24, 0.06), i * 1.12, 0.46, 4.11), a)); });

  // Columns, arches and screens
  const cols = part('columns', 0.91, 1.5);
  const H = 2.7;
  for (const x of [-3, -1, 1, 3]) for (const z of [-3, -1, 1, 3]) {
    if (Math.abs(x) === 1 && Math.abs(z) === 1) continue;
    cols.add('buff', at(lathe(columnProfile(H, 0.15), 16), x, 0, z), at(box(0.52, 0.1, 0.52), x, 0, z), at(box(0.5, 0.1, 0.5), x, H - 0.1, z));
  }
  sides((a, k) => {
    for (const x of [-2, 0, 2]) {
      cols.add('red', spin(at(cuspedArch(1.72, 1.0, 0.2), x, H - 1.0, 3), a));
      if (k === 0 && x === 0) continue;                 // front entrance stays open
      cols.add('marble', spin(at(jali(1.7, 0.78, 0.07), x, 0.05, 3), a));
      cols.add('red', spin(at(box(1.72, 0.09, 0.16), x, 0.83, 3), a));
    }
  });
  cols.add('marble', box(1.5, 0.32, 1.5), at(lathe([[0, 0], [0.5, 0], [0.42, 0.12], [0.2, 0.24], [0.16, 0.6], [0.36, 0.78], [0.44, 0.92], [0.38, 0.92], [0.001, 0.8]], 24), 0, 0.32, 0));

  // Eaves
  const eaves = part('eaves', 3.61, 3.0);
  eaves.add('red', box(6.7, 0.26, 6.7));
  eaves.add('buff', at(skirt(3.4, 4.35, 0.42), 0, 0.02, 0));
  eaves.add('red', at(box(6.5, 0.36, 6.5), 0, 0.42, 0));
  sides((a) => {
    for (const x of [-3, -1, 1, 3]) eaves.add('red', spin(at(box(0.16, 0.2, 0.75), x, -0.16, 3.55), a));
    for (let i = 0; i < 17; i++) eaves.add('buff', spin(at(box(0.22, 0.2, 0.1), -3.12 + i * 0.39, 0.78, 3.2), a));
  });

  // Corner kiosks
  const chhatri = part('chhatris', 4.39, 4.6);
  for (const x of [-2.5, 2.5]) for (const z of [-2.5, 2.5]) {
    chhatri.add('red', at(box(1.15, 0.12, 1.15), x, 0, z), at(box(0.98, 0.12, 0.98), x, 0.88, z));
    for (const dx of [-0.4, 0.4]) for (const dz of [-0.4, 0.4]) chhatri.add('buff', at(lathe(columnProfile(0.78, 0.045), 8), x + dx, 0.12, z + dz));
    chhatri.add('buff', at(skirt(0.5, 0.76, 0.13), x, 0.9, z));
    chhatri.add('marble', at(lathe(domeProfile(0.46, 0.6), 24), x, 1.02, z));
    chhatri.add('brass', at(lathe(finialProfile(0.34), 12), x, 1.59, z));
  }

  // Dome
  const dome = part('dome', 4.39, 6.2);
  dome.add('red', lathe([[0, 0], [1.95, 0], [1.95, 0.12], [1.8, 0.16], [1.8, 0.66], [1.98, 0.72], [1.98, 0.82], [0, 0.82]], 8));
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; dome.add('marble', spin(at(box(0.72, 0.34, 0.06), 0, 0.24, 1.66), a)); }
  dome.add('marble', at(lathe(domeProfile(1.8, 2.35), 48), 0, 0.82, 0));
  for (let k = 0; k < 16; k++) {
    const petal = new THREE.SphereGeometry(0.2, 8, 6).scale(0.75, 0.22, 1.5).rotateX(0.5);
    dome.add('buff', spin(petal.translate(0, 3.0, 0.4), (k / 16) * Math.PI * 2));
  }
  dome.add('brass', at(lathe(finialProfile(0.95), 20), 0, 3.08, 0));

  const root = new THREE.Group();
  for (const [name, p] of Object.entries(parts)) {
    for (const [m, list] of Object.entries(p.bins)) {
      if (!list.length) continue;
      const clean = list.map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; });
      const mesh = new THREE.Mesh(mergeGeometries(clean), mat[m]);
      mesh.castShadow = mesh.receiveShadow = true;
      p.group.add(mesh);
    }
    p.group.position.y = p.y;
    p.group.name = name;
    delete p.bins;
    root.add(p.group);
  }
  return { root, parts };
}
