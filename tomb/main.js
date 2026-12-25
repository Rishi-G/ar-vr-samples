import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { run } from '../assets/pace.js';
import { CameraView } from '../assets/look.js';
import { arGuide } from '../assets/arguide.js';
import { playMode, thumbStick } from '../assets/play.js';
import { Cine, Walker } from '../assets/cine.js';
import { TextPanel, ARPlacer, startAR, followShadow, xrSupport, fontsReady, initLang, i18n, t } from '../assets/common.js';
import { shared, weather, farStone, thinLeaves, Detail, gust, GUST } from './stone.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id);
const B = (x, y, z) => new THREE.Vector3(x, z, -y);          // plan coordinates: x across, y down the well, z up
const phone = matchMedia('(pointer: coarse)').matches;
const quality = new URLSearchParams(location.search).get('q') === 'low' ? 0.5 : phone ? 0.5 : 1;

// ---------- Renderer ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true;
renderer.xr.setFoveation(1);
let pixelScale = phone ? Math.min(devicePixelRatio, 1.6) * 0.8 : Math.min(devicePixelRatio, 1.5, Math.max(1, 1920 / innerWidth));
renderer.setPixelRatio(pixelScale);
const scene = new THREE.Scene();
const world = new THREE.Group();                             // scaled and moved in AR
scene.add(world);
const rig = new THREE.Group();
const camera = new THREE.PerspectiveCamera(50, 1, 0.06, 260);
rig.add(camera); scene.add(rig);
const cine = new Cine(renderer, { quality });
const sound = new Sound();
// While walking the blur is gentle, so its samples stay inside a small circle and fewer are needed.
{ const m = cine.mDof, a = m.fragmentShader, n = quality > 0.6 ? 44 : 20; m.fragmentShader = a.replace('float rot = ign', `float K = clamp(ap * 1.7, 0.003, 0.020), few = K < 0.0195 ? ${quality > 0.6 ? '18.0' : '11.0'} : ${n}.0; float rot = ign`).replace(`float r = sqrt(float(i) / ${n}.0)`, 'if (float(i) >= few) break; float r = sqrt(float(i) / few)').replace('* r * 0.020;', '* r * K;').replace('smoothstep(r * 0.020 - 0.0012, r * 0.020 + 0.0012,', 'smoothstep(r * K - K * 0.06, r * K + K * 0.06,'); }

// ---------- Sky and sun ----------
const SUN = B(-0.27, 0.34, 0.95).normalize();
const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: SUN }, night: { value: 0 }, time: shared.uTime, uNoise: shared.uNoise },
  vertexShader: 'varying vec3 d; void main(){ d = normalize(position); vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
  fragmentShader: `varying vec3 d; uniform vec3 sun; uniform float night, time; uniform sampler2D uNoise;
    void main(){ vec3 n = normalize(d); float h = max(n.y, 0.0), s = max(dot(n, sun), 0.0);
      vec3 day = mix(vec3(1.05, 0.88, 0.66), vec3(0.20, 0.42, 0.78), pow(h, 0.42)); day += vec3(1.3, 0.95, 0.55) * (pow(s, 7.0) * 0.35 + pow(s, 90.0) * 1.2) + vec3(30.0, 24.0, 16.0) * smoothstep(0.9996, 0.9999, s);
      vec2 uv = n.xz / (n.y + 0.22) * 0.09 + time * 0.0006; float c = texture2D(uNoise, uv).r * 0.6 + texture2D(uNoise, uv * 3.1).g * 0.4; c = smoothstep(0.52, 0.86, c) * smoothstep(0.02, 0.25, n.y);
      day = mix(day, vec3(1.25, 1.12, 0.98) * (0.75 + 0.5 * pow(s, 3.0)), c * 0.75);
      vec3 ng = mix(vec3(0.045, 0.060, 0.095), vec3(0.008, 0.014, 0.034), pow(h, 0.5)); vec2 g = n.xz / (n.y + 0.4) * 90.0; vec2 id = floor(g); float r = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5); float st = step(0.986, r) * smoothstep(0.42, 0.0, length(fract(g) - 0.5 - 0.25 * vec2(fract(r * 91.0) - 0.5, fract(r * 57.0) - 0.5))); ng += st * smoothstep(0.03, 0.4, n.y) * (0.5 + 0.5 * sin(time * (1.0 + r * 3.0) + r * 40.0)) * 0.9 * (1.0 - c);
      gl_FragColor = vec4(mix(day, ng, night), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` }));
sky.frustumCulled = false; sky.renderOrder = -5;
scene.add(sky);
const sun = new THREE.DirectionalLight('#ffdcae', 5);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(quality < 1 ? 2048 : 3072);
sun.shadow.autoUpdate = false;
world.add(sun, sun.target);                                   // the sun belongs to the model: in AR both move together, so the shadows stay true
function aimSun() {
  const s = world.scale.x, r = 23 * s; sun.target.position.copy(B(0, 17, -4)); sun.position.copy(sun.target.position).addScaledVector(SUN, 45);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1 * s, far: 95 * s }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.022 * s; sun.shadow.bias = -0.0004; sun.shadow.radius = 1.6; sun.shadow.needsUpdate = true; followShadow(sun, world, true);
}
const torch = new THREE.PointLight(new THREE.Color(1, 0.66, 0.38), 0, 15, 1.45);   // the flame of the lamp in the visitor's hand
scene.add(torch);

// ---------- Load ----------
const bar = $('bar'), manager = new THREE.LoadingManager();
manager.onProgress = (_, a, b) => { bar.style.transform = `scaleX(${a / Math.max(b, 11)})`; };
const ktx = new KTX2Loader(manager).setTranscoderPath('../vendor/three/addons/libs/basis/').detectSupport(renderer);
const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
const tex = async (name, { srgb = false, repeat = true } = {}) => { const x = await ktx.loadAsync(`assets/${name}.ktx2`); x.wrapS = x.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = repeat ? 8 : 4; if (repeat) x.repeat.setScalar(16); x.needsUpdate = true; return x; };
const pbr = async (n, normal = 1) => { const [map, nrm, orm] = await Promise.all([tex(`${n}_col`, { srgb: true }), tex(`${n}_nrm`), tex(`${n}_orm`)]); return { map, normalMap: nrm, normalScale: new THREE.Vector2(normal, -normal), aoMap: orm, roughnessMap: orm, aoMapIntensity: 1 }; };

// Triangle lists for the middle and far versions of the heavy meshes. Without them everything simply stays in full detail.
const coarse = async () => { try { const [list, bin] = await Promise.all([fetch('assets/lod.json').then((x) => x.json()), fetch('assets/lod.bin').then((x) => x.arrayBuffer())]); await MeshoptDecoder.ready; return Object.fromEntries(Object.entries(list).map(([n, l]) => [n, l.map(({ at, size, count }) => { const o = new Uint8Array(count * 4); MeshoptDecoder.decodeIndexBuffer(o, count, 4, new Uint8Array(bin, at, size)); return new Uint32Array(o.buffer); })])); } catch (err) { console.warn(err); return {}; } };
const [model, wall, flr, trim, rock, bark, lmA, lmB, trees, LISTS, ends] = await Promise.all([
  gltf.loadAsync('assets/tomb.glb'), pbr('wall'), pbr('floor'), pbr('trim', 1.15), pbr('rock', 0.7), pbr('bark'), tex('lmA', { repeat: false }), tex('lmB', { repeat: false }),
  new THREE.TextureLoader(manager).loadAsync('assets/trees.webp'), coarse(), gltf.loadAsync('assets/far.glb').catch(() => null),
]);
const END = {}; ends?.scene.updateMatrixWorld(true); ends?.scene.traverse((o) => { if (o.isMesh) END[o.name] = o; });
const { scale, lamps: LAMPS } = model.parser.json.asset?.extras ?? model.userData ?? {};
for (const x of [lmA, lmB]) { x.minFilter = THREE.LinearFilter; x.needsUpdate = true; }
shared.uLmA.value = lmA; shared.uLmB.value = lmB; shared.uScale.value.fromArray(scale);

// Soft reflections come from the sky only; baked light tells each surface how much of it to see.
const envScene = new THREE.Scene(); envScene.add(sky.clone());
const pmrem = new THREE.PMREMGenerator(renderer);
const envDay = pmrem.fromScene(envScene, 0.02).texture;
scene.environment = envDay;
// Metal is lit like a studio subject: a few warm cards in the dark, so gold and brass always read as metal.
const studio = new THREE.Scene(); { const card = (c, i, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m); }; studio.add(new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12), new THREE.MeshBasicMaterial({ color: '#7a5a38', side: THREE.BackSide }))); card('#ffe2b4', 9, 0.5, 5, 0.5, 3, 3); card('#ffa860', 3.2, -4, 0.6, 2, 1.2, 4); card('#ffa860', 3.2, 4, 0.2, -1, 1.2, 4); card('#7fa0b8', 1.4, 0, 1.5, -5, 5, 2); card('#ff8a3c', 1.6, 0, -3.4, 2, 4, 1.4); }
const envMetal = pmrem.fromScene(studio, 0.03).texture;

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o });
const mats = {
  wall: weather(std(wall)), floor: weather(std(flr)), trim: weather(std(trim)),
  rock: weather(std({ ...rock, normalScale: new THREE.Vector2(0.4, -0.4) }), { vertexLight: true }), bark: weather(std(bark), { kind: 'plain', vertexLight: true, sway: true }),
  trimV: weather(std(trim), { vertexLight: true }), floorV: weather(std(flr), { vertexLight: true }), wallV: weather(std(wall), { vertexLight: true }),
  leaf: weather(std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.25 }), { kind: 'leaf', vertexLight: true, sway: true }),
  brass: weather(std({ color: '#cfae72', roughness: 0.33, metalness: 1, envMap: envMetal, envMapIntensity: 0.80 }), { kind: 'plain', vertexLight: true }),
  gold: weather(std({ color: '#efc677', roughness: 0.25, metalness: 1, envMap: envMetal, envMapIntensity: 1.05, side: THREE.DoubleSide, emissive: '#ff9a2e', emissiveIntensity: 0 }), { kind: 'gold', vertexLight: true }),
};
const FAR = { wall: farStone(mats.wall), floor: farStone(mats.floor), trim: farStone(mats.trim), rock: farStone(mats.rock, { vertexLight: true }), wallV: farStone(mats.wallV, { vertexLight: true }), floorV: farStone(mats.floorV, { vertexLight: true }), trimV: farStone(mats.trimV, { vertexLight: true }) };
let lotus;
const treeParts = [], solid = [];
model.scene.traverse((o) => {
  if (!o.isMesh) return;
  const v = o.geometry.attributes._la, name = o.material.name;
  o.material = mats[v && mats[`${name}V`] ? `${name}V` : name];
  if (name === 'leaf' && o.geometry.attributes.color) { const c = o.geometry.attributes.color; if (!c.userData) { c.userData = 1; } }
  o.castShadow = !/^leaves|lotus|lamps/.test(o.name); o.receiveShadow = name !== 'gold';
  if (/^tree/.test(o.name)) treeParts.push(o);
  if (/^lotus/.test(o.name)) lotus = o; else solid.push([o, v && FAR[`${name}V`] ? `${name}V` : name]);
});
world.add(model.scene); world.updateMatrixWorld(true);
// Dark earth behind the masonry, so hairline joints never show daylight.
{ const earth = new THREE.MeshBasicMaterial({ color: '#120d08', side: THREE.DoubleSide }), wallE = (w, h, x, y, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), earth); m.position.set(x, y, z); m.rotation.y = ry; world.add(m); };
  for (const s of [-1, 1]) wallE(31, 11.6, s * 4.42, -6.05, -15.2, Math.PI / 2); wallE(8.8, 11.6, 0, -6.05, 0.06, 0); for (const s of [-1, 1]) wallE(1.6, 11.6, s * 4.25, -6.05, -30.42, 0);
  const a0 = Math.asin(3.45 / 5.16), pit = new THREE.Mesh(new THREE.CylinderGeometry(5.16, 5.16, 11.6, 64, 1, true, Math.PI + 0 + a0 - Math.PI, 2 * Math.PI - 2 * a0), new THREE.MeshBasicMaterial({ color: '#120d08', side: THREE.BackSide })); pit.position.set(0, -6.05, -34); world.add(pit); const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 42).rotateX(-Math.PI / 2), earth); floor.position.set(0, -11.85, -19); world.add(floor); }
shared.uRoot.value.identity();

// ---------- The baked light, read back ----------
// Roots, plants and rubble carry baked light in their corners. Averaged into a coarse grid it lights loose leaves and tells the eye how dark a place is.
const PG = [6, 8, 27], PC = 1.5, PO = [-4.5, -10.5, -40.5], probeV = new Float32Array(6 * 8 * 27 * 4);
{ const n = new Float32Array(6 * 8 * 27), p = new THREE.Vector3(), id = (x, y, z) => (z * PG[1] + y) * PG[0] + x;
  for (const [o] of solid) { const g = o.geometry.attributes; if (!g._la) continue; for (let i = 0; i < g.position.count; i += 3) { p.fromBufferAttribute(g.position, i).applyMatrix4(o.matrixWorld); const c = [0, 1, 2].map((k) => Math.floor((p.getComponent(k) - PO[k]) / PC)); if (c.some((v, k) => v < 0 || v >= PG[k])) continue; const j = id(...c), a = g._la, b = g._lb; n[j]++; probeV[j * 4] += Math.max(a.getX(i), a.getY(i)) ** 2 * scale[0]; probeV[j * 4 + 1] += a.getW(i) ** 2 * scale[1]; probeV[j * 4 + 2] += b.getX(i) ** 2 * scale[2]; probeV[j * 4 + 3] += b.getY(i) ** 2 * scale[3]; } }
  for (let j = 0; j < n.length; j++) if (n[j]) for (let k = 0; k < 4; k++) probeV[j * 4 + k] /= n[j];
  for (let turn = 0; turn < 12; turn++) { const add = []; for (let z = 0; z < PG[2]; z++) for (let y = 0; y < PG[1]; y++) for (let x = 0; x < PG[0]; x++) { const j = id(x, y, z); if (n[j]) continue; const v = [0, 0, 0, 0]; let c = 0; for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const X = x + a, Y = y + b, Z = z + d; if (X < 0 || Y < 0 || Z < 0 || X >= PG[0] || Y >= PG[1] || Z >= PG[2] || !n[id(X, Y, Z)]) continue; c++; for (let k = 0; k < 4; k++) v[k] += probeV[id(X, Y, Z) * 4 + k]; } if (c) add.push([j, v.map((q) => q / c)]); } if (!add.length) break; for (const [j, v] of add) { n[j] = 1; probeV.set(v, j * 4); } } }
/** Light arriving at a point: sun bounce, sky and lamps together. */
function lightAt(x, y, z, out) {
  let v = 0.05, w = 0.62, l = 0, c = 0; const F = shared.uFill.value;
  if (y < 0.4 && z < 0.5 && z > -39.5 && Math.abs(x) < 5.2) { v = w = 0; const fx = THREE.MathUtils.clamp((x - PO[0]) / PC - 0.5, 0, PG[0] - 1.001), fy = THREE.MathUtils.clamp((y - PO[1]) / PC - 0.5, 0, PG[1] - 1.001), fz = THREE.MathUtils.clamp((z - PO[2]) / PC - 0.5, 0, PG[2] - 1.001), ix = fx | 0, iy = fy | 0, iz = fz | 0;
    for (let q = 0; q < 8; q++) { const a = q & 1, b = (q >> 1) & 1, d = q >> 2, k = (a ? fx - ix : 1 - fx + ix) * (b ? fy - iy : 1 - fy + iy) * (d ? fz - iz : 1 - fz + iz), j = (((iz + d) * PG[1] + iy + b) * PG[0] + ix + a) * 4; v += probeV[j] * k; w += probeV[j + 1] * k; l += probeV[j + 2] * k; c += probeV[j + 3] * k; } }
  const L = shared.uLand.value, lamp = l * (z > -11.5 ? L.x : z > -21 ? L.y : L.z) + c * shared.uCham.value, f = 0.10 + 0.5 * Math.sqrt(w / scale[1]) + 0.3 * Math.sqrt(v / scale[0]);
  return out.setRGB(v * shared.uBounce.value.r + w * shared.uSky.value.r + lamp * shared.uLamp.value.r + f * F.r, v * shared.uBounce.value.g + w * shared.uSky.value.g + lamp * shared.uLamp.value.g + f * F.g, v * shared.uBounce.value.b + w * shared.uSky.value.b + lamp * shared.uLamp.value.b + f * F.b);
}

// Trees that stand around the well: real ones close by, painted cards in the distance.
const placeTrees = [[9.5, 44.5, 2, 1.15], [-13.5, 38.5, 0.7, 1], [12, 33, 3.6, 1.1], [4, 51, 4.4, 1.25], [-13, 30, 5.2, 1.1]].slice(0, phone ? 3 : 5);
const forest = new THREE.Group();
for (const src of treeParts) {                               // these are never closer than ten metres, so they use the coarse tree
  let g = src.geometry; const list = LISTS[src.name]?.at(-1); src.updateWorldMatrix(true, false);
  if (list) { g = g.clone(); g.setIndex(new THREE.BufferAttribute(list, 1)); } else if (/leaf$/.test(src.name)) g = thinLeaves(g, 5, 2.1);
  g.computeBoundingSphere();
  for (const [x, y, a, k] of placeTrees) {
    const m = new THREE.Mesh(g, src.material); m.matrixAutoUpdate = false; m.castShadow = true; m.receiveShadow = false;
    m.matrix.makeTranslation(B(x, y, 0)).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(B(6.1, -21.6, 0))).multiply(src.matrixWorld); forest.add(m);
  }
}
// Everything heavy is cut into sections that can be skipped when out of view, each with a middle and a far version.
const detail = new Detail(), reachK = quality < 1 ? 0.7 : 1; shared.uNear.value.multiplyScalar(reachK);
const yard = (x, y, z) => y > -0.6 && (z > 0.2 || (z > -30 ? Math.abs(x) > 4.35 : Math.hypot(x, z + 34) > 5.5));   // litter on the ground around the well
{ const cells = { pav: (x, y) => Math.floor((y + 0.6) / 3.2), statues: (x, y, z) => (x > 0 ? 1 : 0) + (z > -10 ? 2 : 0), rubble: (x, y, z) => (yard(x, y, z) ? 'yard' : Math.floor(z / 9.12)), wood: (x, y, z) => Math.floor(z / 9.12) * 2 + (x > 0 ? 1 : 0), leaves: (x, y, z) => (yard(x, y, z) ? 'yard' : '') + (Math.floor(z / 9.12) * 2 + (x > 0 ? 1 : 0)), lamps: (x, y, z) => Math.floor(z / 9.12), treewood: (x, y) => (y > 0.2 ? 1 : 0), treeleaves: (x, y, z) => (x > -5 ? 1 : 0) + (z > -22 ? 2 : 0), plaza: (x, y, z) => Math.floor(z / 10.2) * 2 + (x > 0 ? 1 : 0) };
  for (const [o, key] of solid) { const kind = /^[a-z]+/.exec(o.name)[0], leaf = /leaf$/.test(o.name), split = leaf || LISTS[o.name] || END[o.name];
    detail.add(o, { lists: LISTS[o.name] ?? [], coarse: END[o.name] && { mesh: END[o.name], material: FAR.trimV }, cell: split && cells[kind] ? cells[kind] : undefined, far: FAR[key], at: { statues: [3.5, 9], lamps: [3, 8], rubble: [5, 11], treeleaves: [7, 13], treewood: [8, 16] }[kind] ?? [6, 16], leaves: leaf ? (kind === 'treeleaves' ? [[2, 1.38], [5, 2.1]] : [[2, 1.35], [4, 1.8]]) : null }); } }
trees.colorSpace = THREE.SRGBColorSpace; trees.anisotropy = 4;
const cards = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.47, 0), new THREE.ShaderMaterial({
  transparent: false, side: THREE.DoubleSide, uniforms: { map: { value: trees }, night: { value: 0 }, uWindT: shared.uTime },
  vertexShader: `${GUST} attribute float cell; varying vec2 vUv; varying float vD; void main(){ vUv = vec2((uv.x + cell) / 3.0, uv.y); vec4 w = instanceMatrix * vec4(position, 1.0); w.xz += vec2(0.83, 0.56) * (1.1 * gust(w.xyz) - 0.2) * position.y * position.y; vec4 mv = modelViewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform sampler2D map; uniform float night; varying vec2 vUv; varying float vD; void main(){ vec4 c = texture2D(map, vUv); if (c.a < 0.5) discard; vec3 k = c.rgb * 1.05; k = mix(k, vec3(0.60, 0.60, 0.52), 1.0 - exp(-vD * 0.008)); gl_FragColor = vec4(mix(k, k * vec3(0.045, 0.06, 0.09), night), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }` }), 110);
{ const cell = new Float32Array(110), m = new THREE.Matrix4(); for (let i = 0; i < 110; i++) { const a = (i / 110) * Math.PI * 2 + Math.random() * 0.05, r = 34 + ((i * 7) % 5) * 7 + Math.random() * 6, s = 13 + Math.random() * 10; m.makeRotationY(-a + Math.PI / 2 + Math.PI).scale(new THREE.Vector3(s, s, s)); m.setPosition(Math.cos(a) * r, -0.4, -17 + Math.sin(a) * r); cards.setMatrixAt(i, m); cell[i] = i % 3; } cards.geometry.setAttribute('cell', new THREE.InstancedBufferAttribute(cell, 1)); cards.frustumCulled = false; }
const land = new THREE.Mesh(new THREE.RingGeometry(1, 190, 64, 6).rotateX(-Math.PI / 2), weatherGround());
land.position.set(0, -0.06, -17);
function weatherGround() {
  return new THREE.ShaderMaterial({ uniforms: { uNoise: shared.uNoise, night: { value: 0 } }, vertexShader: 'varying vec3 p; varying float vD; void main(){ p = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform sampler2D uNoise; uniform float night; varying vec3 p; varying float vD; void main(){ if (abs(p.x) < 10.9 && p.z > -28.0 && p.z < 25.9) discard; vec4 a = texture2D(uNoise, p.xz * 0.03), b = texture2D(uNoise, p.xz * 0.21); vec3 c = mix(vec3(0.30, 0.235, 0.135), vec3(0.105, 0.135, 0.040), smoothstep(0.35, 0.65, a.r * 0.6 + b.g * 0.4)) * (0.6 + 0.8 * b.b); c *= 1.5; c = mix(c, vec3(0.60, 0.60, 0.52), 1.0 - exp(-vD * 0.008)); gl_FragColor = vec4(mix(c, c * vec3(0.045, 0.06, 0.09), night), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
}
const outside = new THREE.Group(); outside.add(forest, cards, land); world.add(outside);

// ---------- Water ----------
const WATER_Y = -9.82;
const waterFrag = `uniform sampler2D tDiffuse, uNoise; uniform float time, mirror; uniform vec3 deep, tint; varying vec4 vUvR; varying vec3 vW, vV; varying vec2 vP;
  void main(){ vec2 a = vP * 0.23 + time * vec2(0.012, 0.009), b = vP * 0.41 - time * vec2(0.010, 0.013); float e = 0.02;
    vec2 g = vec2(texture2D(uNoise, a + vec2(e, 0.0)).r - texture2D(uNoise, a - vec2(e, 0.0)).r, texture2D(uNoise, a + vec2(0.0, e)).r - texture2D(uNoise, a - vec2(0.0, e)).r) + 0.6 * vec2(texture2D(uNoise, b + vec2(e, 0.0)).g - texture2D(uNoise, b - vec2(e, 0.0)).g, texture2D(uNoise, b + vec2(0.0, e)).g - texture2D(uNoise, b - vec2(0.0, e)).g);
    vec3 n = normalize(vec3(-g.x * 0.16, 1.0, -g.y * 0.16)), v = normalize(vV); float f = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0); f = clamp(f * 1.25 + 0.05, 0.0, 1.0);
    vec3 refl = mix(tint, texture2DProj(tDiffuse, vUvR + vec4(n.x, n.z, 0.0, 0.0) * 0.55 * vUvR.w * 0.35).rgb, mirror);
    float foot = vP.y < -3.25 ? smoothstep(3.40, 2.95, abs(vP.x)) : smoothstep(4.98, 4.50, length(vP - vec2(0.0, 0.4))); refl *= mix(0.16, 1.0, foot);   // the wall shades the water at its foot
    gl_FragColor = vec4(mix(deep, refl, f), mix(0.80, 1.0, f));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const waterGeo = new THREE.PlaneGeometry(10.4, 12.4);
const water = new Reflector(waterGeo, { textureWidth: quality < 1 ? 512 : 1024, textureHeight: quality < 1 ? 512 : 1024, clipBias: 0.002, multisample: 0, shader: {
  name: 'Water', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, uNoise: { value: null }, deep: { value: new THREE.Color(0.012, 0.045, 0.036) }, tint: { value: new THREE.Color(0.1, 0.12, 0.1) }, mirror: { value: 1 } },
  vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vW, vV; varying vec2 vP; void main(){ vUvR = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vV = cameraPosition - w.xyz; vP = position.xy; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: waterFrag } });
water.material.transparent = true; water.material.depthWrite = false;
water.material.uniforms.uNoise.value = shared.uNoise.value;
water.rotation.x = -Math.PI / 2; water.position.set(0, WATER_Y, -33.6); water.renderOrder = 2;
world.add(water);
const mirrorHook = water.onBeforeRender;
let mirrorTurn = 0;                                          // from far away the picture in the water is renewed less often
water.onBeforeRender = (...a) => {
  if (renderer.xr.isPresenting || xr.mode === 'ar') return; const d = v1.setFromMatrixPosition(camera.matrixWorld).distanceTo(water.position); if (mirrorTurn++ % (d < 9 ? 1 : d < 18 ? 2 : 4)) return;
  const was = [outside.visible, dust.visible, handLamp.visible, loose.mesh.visible]; dust.visible = handLamp.visible = loose.mesh.visible = false; detail.mirror(true); mirrorHook.apply(water, a); detail.mirror(false); [outside.visible, dust.visible, handLamp.visible, loose.mesh.visible] = was;
};

// ---------- Flames, dust, fireflies, falling leaves, birds ----------
const FLAMES = LAMPS.map(([x, y, z]) => new THREE.Vector3(x, y + 1.05, z));
// Light added on top of the picture. It leaves the see-through part of the canvas alone, or it would show as black over the phone camera.
const GLOW = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const flame = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.34).translate(0, 0.12, 0), new THREE.ShaderMaterial({ ...GLOW, uniforms: { time: shared.uTime, uWindT: shared.uTime, on: { value: new Float32Array(8) }, gain: { value: 1 } },
  vertexShader: `${GUST} uniform float time, on[8]; varying vec2 vUv; varying float vOn, vS; void main(){ vUv = uv; int k = gl_InstanceID; vOn = on[k]; vS = float(k) * 7.3; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(modelMatrix[0].xyz), up = max(position.y, 0.0) / 0.34; vec3 at = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; c.xy += position.xy * s * vOn; c.xy += (viewMatrix * vec4(0.83, 0.0, 0.56, 0.0)).xy * s * vOn * up * up * (0.13 * gust(at) - 0.01); gl_Position = projectionMatrix * c; }`,
  fragmentShader: 'uniform float time, gain; varying vec2 vUv; varying float vOn, vS; void main(){ vec2 p = vec2(vUv.x - 0.5, vUv.y); p.x += sin(p.y * 9.0 - time * 9.0 + vS) * 0.05 * p.y + sin(time * 5.0 + vS) * 0.03 * p.y; float w = 0.26 * pow(max(p.y + 0.03, 0.0), 0.35) * pow(max(1.0 - p.y * (1.06 + 0.10 * sin(time * 11.0 + vS)), 0.0), 0.9); float d = abs(p.x) / max(w, 0.001); float a = smoothstep(1.0, 0.25, d) * step(0.0, 1.0 - p.y); vec3 c = mix(vec3(7.0, 2.0, 0.35), vec3(12.0, 8.0, 3.2), smoothstep(0.9, 0.1, d) * smoothstep(0.9, 0.2, p.y)); c = mix(vec3(0.6, 0.9, 3.0), c, smoothstep(0.02, 0.16, p.y)); gl_FragColor = vec4(c * a * a * vOn * gain, 0.0); }' }), 8);
FLAMES.forEach((p, i) => flame.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z))); flame.frustumCulled = false; flame.renderOrder = 6; world.add(flame);

const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: 1500 }, () => Math.random()), 3)), new THREE.ShaderMaterial({
  ...GLOW, uniforms: { time: shared.uTime, eye: { value: new THREE.Vector3() }, night: { value: 0 }, px: { value: 800 }, sunVP: { value: new THREE.Matrix4() }, tSun: { value: null } },
  vertexShader: `uniform float time, night, px; uniform vec3 eye; uniform mat4 sunVP; uniform sampler2D tSun; varying float vA; varying vec3 vC;
    void main(){ vec3 q = position * 9.0 + vec3(sin(time * 0.11 + position.y * 20.0), -time * 0.045 + sin(time * 0.17 + position.x * 30.0) * 0.4, cos(time * 0.09 + position.z * 25.0)) * 0.8; q = mod(q - eye, 9.0) - 4.5 + eye; vec4 s = sunVP * vec4(q, 1.0); vec3 u = s.xyz * 0.5 + 0.5; float lit = step(u.z - 0.0012, texture2D(tSun, u.xy).r);
      float fire = step(0.9, fract(position.x * 91.7)); float blink = pow(max(sin(time * (0.6 + fract(position.y * 13.0)) + position.z * 60.0), 0.0), 6.0); vC = mix(vec3(1.0, 0.86, 0.62) * lit, vec3(0.75, 1.0, 0.25) * 5.0 * blink * fire, night); vec4 mv = viewMatrix * vec4(q, 1.0); float d = -mv.z; vA = smoothstep(0.15, 0.7, d) * smoothstep(4.5, 3.0, d) * (0.25 + 0.75 * fract(position.z * 47.0)); gl_PointSize = clamp(px * mix(0.0045, 0.012, night * fire) / d, 1.0, 14.0); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: 'varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * vA * smoothstep(1.0, 0.1, d) * 0.9, 1.0); }' }));
dust.frustumCulled = false; dust.renderOrder = 7; scene.add(dust);

// Loose leaves. Each one lets go of the canopy above an opening, tumbles down with the wind, lies on a step or drifts on the water, and crumbles away.
const loose = (() => {
  const N = phone ? 26 : 44, W = [0.83, 0.56], OPEN = [[-4.5, -0.7], [-13.7, -9.7], [-22.8, -18.9], [-38.4, -28.2], [-38.4, -28.2]];
  // Leaf: a pointed oval, folded along the rib and curled at the tip, darker on one half.
  const pos = [], col = [], ix = [], S = 6; for (let i = 0; i <= S; i++) { const u = i / S, w = 0.0125 * Math.sin(Math.PI * Math.pow(u, 0.72)) + 0.0006, z = (u - 0.5) * 0.058, lift = 0.016 * (u - 0.45) ** 2 * 4 * 0.55; for (const k of [-1, 0, 1]) { pos.push(k * w, lift + Math.abs(k) * w * 0.38, z); const t = k === 0 ? 1.22 : k < 0 ? 0.74 : 1.0; col.push(t * (1 - 0.18 * u), t * (1 - 0.28 * u), t * (1 - 0.25 * u)); } if (i < S) { const a = i * 3; ix.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); } }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); g.computeVertexNormals();
  const lit = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aLit', lit);
  const mat = std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, envMapIntensity: 0 });
  mat.onBeforeCompile = (q) => { q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aLit; varying vec4 vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
    q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vLit;').replace('#include <map_fragment>', 'if (vLit.a < 0.999 && fract(52.98 * fract(dot(floor(gl_FragCoord.xy), vec2(0.0671, 0.00584)))) > vLit.a) discard;').replace('#include <lights_fragment_maps>', 'irradiance += vLit.rgb * PI;'); };
  const mesh = new THREE.InstancedMesh(g, mat, N); mesh.frustumCulled = false; mesh.receiveShadow = true;
  const tones = ['#8d6a34', '#6e5526', '#9b8140', '#5c6430', '#7c4d28', '#a08a4c'], c = new THREE.Color(), rnd = (a, b) => a + Math.random() * (b - a);
  const list = Array.from({ length: N }, (_, i) => { mesh.setColorAt(i, c.set(tones[i % 6]).multiplyScalar(rnd(0.75, 1.15))); return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: rnd(0, 6), tilt: 0, roll: 0, ph: rnd(0, 6), size: rnd(0.75, 1.25), state: 'wait', t: rnd(0, 26), a: 0 }; });
  const block = [[-2.04, -30.65, 0.98], [2.04, -30.65, 0.98], [-1.12, -33.65, 0.2], [1.12, -33.65, 0.2], [0, -34, 0.46]];
  const channel = (z) => z > -30.45;
  function floorAt(x, z) { const y = -z; if (y > 29.9) { const d = Math.hypot(x, y - 34); return d < 1.42 && Math.abs(x) + Math.abs(y - 34) < 1.9 ? [-9.53, false] : [WATER_Y, true]; } if (y > 27.36) return y < 28.4 ? [Math.max(-9.6 - 0.2 * Math.ceil((y - 27.36) / 0.32), WATER_Y), y > 27.7] : [WATER_Y, true]; const k = Math.min(Math.floor(y / 9.12), 2), s = y - k * 9.12; return [s < 5.12 ? -3.2 * k - 0.2 * Math.min(16, Math.floor(s / 0.32) + 1) : -3.2 * (k + 1), false]; }
  let few = false;                                          // over a real floor: a handful, only under the crown and inside the opening
  function drop(p, high = few ? rnd(0.5, 3) : rnd(3, 7)) { const o = OPEN[few ? 2 + Math.floor(Math.random() * 3) : Math.floor(Math.random() * 5)]; p.band = o; p.z = rnd(o[0], o[1]); const wide = channel(p.z) ? 3.5 : Math.sqrt(Math.max(0, 4.5 ** 2 - (p.z + 34) ** 2)); p.x = rnd(-wide, wide); p.y = high; p.vx = p.vz = 0; p.vy = -0.4; p.w = rnd(3.0, 4.6); p.dir = rnd(0, 6.28); p.swing = rnd(0.35, 0.8); p.sink = rnd(0.62, 0.92); p.spin = rnd(-1.6, 1.6); p.state = 'fall'; p.a = 0; }
  function keepIn(p, r = 0) {                                 // walls, roofs and statues turn a leaf aside
    if (channel(p.z)) p.x = THREE.MathUtils.clamp(p.x, -3.9 + r, 3.9 - r); else { const d = Math.hypot(p.x, p.z + 34), m = 4.88 - r; if (d > m) { p.x *= m / d; p.z = -34 + (p.z + 34) * m / d; } }
    if (p.z < p.band[0]) { p.z = p.band[0]; p.vz = Math.abs(p.vz) * 0.3; } else if (p.z > p.band[1]) { p.z = p.band[1]; p.vz = -Math.abs(p.vz) * 0.3; }
    if (p.y < -8.0) for (const [bx, bz, br] of block) { const dx = p.x - bx, dz = p.z - bz, d = Math.hypot(dx, dz); if (d < br && d > 1e-3) { p.x = bx + dx / d * br; p.z = bz + dz / d * br; } }
  }
  const M = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), P = new THREE.Vector3(), K = new THREE.Vector3();
  function move(p, dt, t) {
    if (p.state === 'wait') { p.a = 0; if ((p.t -= dt) < 0 && (!few || list.indexOf(p) < 10)) drop(p); return; }
    const g = gust(p.x, p.y, p.z, t);
    if (p.state === 'fall') {
      p.ph += dt * p.w; p.a = Math.min(1, p.a + dt * 1.5); const s = Math.sin(p.ph), k = 1 - Math.exp(-dt * 3.2), side = Math.cos(p.ph) * p.swing;
      p.vx += (W[0] * 1.7 * g + Math.cos(p.dir) * side - p.vx) * k; p.vz += (W[1] * 1.7 * g + Math.sin(p.dir) * side - p.vz) * k; p.vy += (-(p.sink + 0.55 * s * s) - p.vy) * k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.yaw += p.spin * dt * (0.5 + g); p.tilt = s * 0.95; p.roll = 0.35 * Math.cos(p.ph * 0.7 + p.dir); keepIn(p);
      const [f, wet] = floorAt(p.x, p.z); if (p.y <= f + 0.006) { p.y = f + 0.006; p.state = wet ? 'float' : 'rest'; p.t = rnd(28, 70); }
      return;
    }
    const ease = 1 - Math.exp(-dt * 5); p.tilt -= p.tilt * ease; p.roll -= p.roll * ease;
    if (p.state === 'float') {                                // the water carries it slowly round the island
      const dx = p.x, dz = p.z + 34, d = Math.max(Math.hypot(dx, dz), 0.5), k = 1 - Math.exp(-dt * 0.6); p.vx += (W[0] * 0.10 * g - dz / d * 0.022 - p.vx) * k; p.vz += (W[1] * 0.10 * g + dx / d * 0.022 - p.vz) * k;
      p.x += p.vx * dt; p.z += p.vz * dt; if (p.z < -30.5 && d < 1.66) { p.x = dx / d * 1.66; p.z = -34 + dz / d * 1.66; } keepIn(p, 0.06); if (p.z > -27.9) p.z = -27.9; p.y = WATER_Y + 0.005; p.yaw += 0.06 * dt * (p.spin > 0 ? 1 : -1);
    } else if (g > 0.55) {                                    // a strong gust shoves a dry leaf along its step, never over the edge
      const d = (g - 0.55) * 0.9 * dt, x = p.x + W[0] * d, z = p.z + W[1] * d, f = floorAt(x, z)[0]; if (Math.abs(f - p.y + 0.006) < 0.01 && Math.abs(x) < 3.85 && z < p.band[1] && z > p.band[0]) { p.x = x; p.z = z; p.yaw += p.spin * d * 4; p.tilt = Math.max(p.tilt, (g - 0.55) * 0.5); }
    }
    if ((p.t -= dt) < 3) p.a = Math.max(0, p.t / 3); if (p.t <= 0) { p.state = 'wait'; p.t = rnd(0, 9); }
  }
  // Begin with a scene that has been like this for a while.
  for (let i = 0; i < N; i++) { const p = list[i]; if (i % 5 === 0) continue; drop(p); for (let k = 0; k < 400 && p.state === 'fall'; k++) move(p, 0.06, i * 3 + k * 0.06); p.a = 1; p.t = rnd(6, 60); if (i % 7 === 1) { drop(p, rnd(-3, 4)); p.a = 1; const f = floorAt(p.x, p.z)[0]; if (p.y < f + 0.5) p.y = f + rnd(0.5, 3); } }
  return { mesh, list, sparse(on) { few = on; if (on) for (const p of list) if (p.y > -0.2 || list.indexOf(p) >= 10) { p.state = 'wait'; p.t = rnd(0, 20); } }, step(dt, t) { list.forEach((p, i) => { move(p, dt, t); const on = p.state !== 'wait' && p.a > 0; if (on) lightAt(p.x, p.y + 0.1, p.z, c); lit.setXYZW(i, c.r, c.g, c.b, p.a); M.compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E.set(p.tilt, p.yaw, p.roll)), K.setScalar(on ? p.size : 0)); mesh.setMatrixAt(i, M); }); lit.needsUpdate = mesh.instanceMatrix.needsUpdate = true; } };
})();
world.add(loose.mesh);
const birds = new THREE.InstancedMesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.16, 0, 0, -0.14, 0.42, 0, 0, 0, 0, 0.16, -0.42, 0, 0, 0, 0, -0.14, 0.05, 0, -0.12, 0, 0, -0.34, -0.05, 0, -0.12], 3)), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { time: shared.uTime, night: { value: 0 } }, vertexShader: 'uniform float time; void main(){ float k = float(gl_InstanceID); vec3 p = position; p.y += abs(p.x) * 0.9 * sin(time * (8.0 + mod(k, 3.0)) + k * 1.7) * smoothstep(-0.2, 0.7, sin(time * 0.6 + k)); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0); }', fragmentShader: 'uniform float night; void main(){ gl_FragColor = vec4(vec3(0.05, 0.045, 0.04) * (1.0 - night), 1.0); }' }), 16);
birds.frustumCulled = false; outside.add(birds);

// Light shafts for headset and AR views, where the film camera is off.
const beamLen = 15, beam = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.55, beamLen, 40, 1, true).translate(0, beamLen / 2, 0), new THREE.ShaderMaterial({ ...GLOW, side: THREE.DoubleSide, uniforms: { time: shared.uTime, k: { value: 0 }, uNoise: shared.uNoise },
  vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform float time, k; uniform sampler2D uNoise; varying vec2 vUv; varying vec3 vN, vV; void main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.4); float s = texture2D(uNoise, vec2(vUv.x * 2.0, vUv.y * 0.12 + time * 0.004)).r; s = 0.35 + 0.9 * smoothstep(0.35, 0.75, s); gl_FragColor = vec4(vec3(1.0, 0.84, 0.58) * e * s * k * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.75, vUv.y) * 0.16, 1.0); }' }));
beam.position.copy(B(0, 34, -9.5)); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN); beam.visible = false; beam.renderOrder = 8; world.add(beam);

// ---------- The visitor's eyes and lamp ----------
// dark: how much the lamp is needed; gain: how far the eye has opened; focus: distance to what is in the middle of the view.
const sight = { vr: false, dark: 0, carry: 0, gain: 1, focus: 6, reach: 6, k: 0.05 };
const handLamp = new THREE.Group(), handFlame = new THREE.InstancedMesh(flame.geometry, flame.material.clone(), 1);
{ const cv = document.createElement('canvas'); cv.width = cv.height = 128; const q = cv.getContext('2d'); let g = q.createRadialGradient(58, 34, 2, 64, 64, 66); [[0, '#fff3cf'], [0.16, '#f3c572'], [0.42, '#b0742c'], [0.74, '#4b2a10'], [0.93, '#1d0f06'], [1, '#5f3a18']].forEach(([a, c]) => g.addColorStop(a, c)); q.fillStyle = g; q.fillRect(0, 0, 128, 128); g = q.createRadialGradient(98, 92, 1, 98, 92, 22); g.addColorStop(0, '#e0a55a99'); g.addColorStop(1, '#e0a55a00'); q.fillStyle = g; q.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; const brass = handLamp.brass = new THREE.MeshMatcapMaterial({ matcap: map, side: THREE.DoubleSide });
  const v = (x, y) => new THREE.Vector2(x, y), dish = new THREE.LatheGeometry([v(0, -0.020), v(0.021, -0.020), v(0.024, -0.017), v(0.013, -0.011), v(0.012, -0.004), v(0.030, 0.003), v(0.046, 0.014), v(0.052, 0.026), v(0.055, 0.028), v(0.053, 0.030), v(0.046, 0.024), v(0.028, 0.012), v(0, 0.009)], 40); { const P = dish.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), r = Math.hypot(x, z), a = Math.atan2(x, -z), lip = Math.exp(-((a / 0.34) ** 2)) * THREE.MathUtils.smoothstep(r, 0.028, 0.055); P.setXYZ(i, x * (1 - lip * 0.25), y + lip * 0.004, z * (1 + lip * 0.42)); } dish.computeVertexNormals(); }   // a dish drawn out into a spout for the wick
  const c3 = (...p) => new THREE.CatmullRomCurve3(p.map((x) => new THREE.Vector3(...x)));
  handLamp.add(new THREE.Mesh(dish, brass), new THREE.Mesh(new THREE.TubeGeometry(c3([0.028, 0.022, 0.040], [0.044, 0.040, 0.066], [0.066, 0.030, 0.096], [0.082, -0.004, 0.118], [0.110, -0.030, 0.160], [0.17, -0.06, 0.24]), 40, 0.0052, 10), brass), new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0028, 8, 20).rotateX(0.7).translate(0.052, 0.040, 0.076), brass));
  const oil = new THREE.Mesh(new THREE.CircleGeometry(0.040, 32).rotateX(-Math.PI / 2).translate(0, 0.021, 0), brass); handLamp.add(oil); const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0028, 0.03, 8).rotateX(-1.05).translate(0, 0.031, -0.066), new THREE.MeshBasicMaterial({ color: '#2a1408' })); handLamp.add(wick);
  handFlame.material.uniforms.time = shared.uTime; handFlame.material.uniforms.uWindT = shared.uTime; handFlame.material.uniforms.on = { value: new Float32Array(8) }; handFlame.setMatrixAt(0, new THREE.Matrix4()); handFlame.position.set(0, 0.040, -0.078); handFlame.scale.setScalar(0.19); handFlame.frustumCulled = false; handFlame.renderOrder = 6; handLamp.add(handFlame); handLamp.visible = false; camera.add(handLamp); }
/** How far the eye can see along a line before stone, floor or water stops it. */
function reach(p, d) {
  for (let t = 0.5; t < 34; t += t < 6 ? 0.2 : 0.4) { const x = p.x + d.x * t, y = p.y + d.y * t, z = p.z + d.z * t, w = -z; if (y > 0.05) continue;
    const pit = Math.hypot(x, z + 34) < 5.02; if (!pit && (Math.abs(x) > 4.02 || w < 0 || w > 31)) return t; if (y < Math.max(height(x, z), WATER_Y)) return t; if (pit && Math.hypot(x, z + 34) < 0.6 && y < -8.4) return t;
    if (w < 27.6) { const k = Math.min(Math.floor(w / SEG), 2), b = w - k * SEG; if (b > 4.9) { for (let j = 0; j <= k; j++) if (y < -3.2 * j + 0.05 && y > -3.2 * j - 0.35) return t; if (b > 5.3 && b < 8.95) for (const c of [0.55, 3.45]) for (const X of [1.45, 3.6]) if ((b - RUN - c) ** 2 + (Math.abs(x) - X) ** 2 < 0.075) return t; } } }
  return 34;
}
const S1 = new THREE.Vector3(), S2 = new THREE.Vector3(), SQ = new THREE.Quaternion(), SC = new THREE.Color(), lum = (c) => c.r * 0.3 + c.g * 0.55 + c.b * 0.15;
/** Opens the eye in dark places and closes it in the sun, from the baked light where the visitor stands and looks. */
function look(dt) {
  camera.getWorldPosition(S1); S2.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(SQ)); const far = reach(S1, S2); sight.reach = far;
  const here = lum(lightAt(S1.x, S1.y, S1.z, SC)), up = Math.max(0, S2.y), day = shared.uSunLit.value; let seen = 0;
  for (const [f, w] of [[0.35, 0.25], [0.7, 0.35], [0.98, 0.4]]) { const d = far * f; seen += w * (lum(lightAt(S1.x + S2.x * d, S1.y + S2.y * d, S1.z + S2.z * d, SC)) + torch.intensity * 0.22 / (0.4 + d ** 1.45)); }
  seen = Math.max(seen, here * 0.5) + (far > 30 ? up * 1.2 : 0) * day; const ref = 0.52 - 0.23 * state.hour, want = THREE.MathUtils.clamp((ref / Math.max(seen, 0.01)) ** 0.55, 0.85, 2.3 - 0.9 * state.hour);
  sight.gain += (want - sight.gain) * (1 - Math.exp(-dt * (want > sight.gain ? 0.9 : 2.6)));
  const need = 1 - THREE.MathUtils.smoothstep(here, 0.10, 0.42); sight.dark += (need - sight.dark) * (1 - Math.exp(-dt * 1.6)); sight.k = 1 - Math.exp(-dt * 2.5);
  const f = 1 / THREE.MathUtils.clamp(far, 0.9, 16); sight.focus = 1 / (1 / sight.focus + (f - 1 / sight.focus) * (1 - Math.exp(-dt * 2.8)));
  cine.settings.focus = sight.focus; cine.settings.aperture = phone ? 0.0030 : 0.0045;
}
function holdLamp(time) {                                    // lower right corner, a little behind the movement of the head
  const c = sight.carry, tall = camera.aspect < 1, b = walker.bob; handLamp.position.set((tall ? 0.125 : 0.235) + Math.sin(b * 0.5) * 0.004, (tall ? -0.235 : -0.200) - 0.22 * (1 - Math.min(1, c * 1.6)) + Math.abs(Math.sin(b * 0.5)) * 0.004 + Math.sin(time * 1.1) * 0.0015, -0.52); handLamp.rotation.set(0.10 + Math.sin(b) * 0.012, 0.42, -0.04 + Math.sin(time * 0.9) * 0.01);
  const e = cine.settings.exposure; handLamp.brass.color.setScalar(0.62 / e); const u = handFlame.material.uniforms; u.on.value[0] = c > 0.05 ? 1 : 0; u.gain.value = 0.62 / e;
}

// ---------- Light state ----------
const state = { hour: 0, hourTo: 0, lamp: [0, 0, 0, 0], lampTo: [0, 0, 0, 0], open: 0 };   // hour: 0 afternoon, 1 night
const C1 = new THREE.Color(), C2 = new THREE.Color();
const vol = cine.mVol.uniforms;
function applyLight(time) {
  const h = state.hour, day = 1 - THREE.MathUtils.smoothstep(h, 0.15, 0.75), dusk = Math.exp(-(((h - 0.45) / 0.18) ** 2)), xr = renderer.xr.isPresenting || document.body.classList.contains('in-ar');
  sun.color.set('#ffdfb4').lerp(C1.set('#ffb684'), Math.min(1, h * 2)).lerp(C2.set('#b4c4dc'), THREE.MathUtils.smoothstep(h, 0.7, 1));
  sun.intensity = 6.2 * day + 0.42 * THREE.MathUtils.smoothstep(h, 0.75, 1);
  shared.uBounce.value.copy(sun.color).multiplyScalar((sun.intensity / 5) * 4.6);
  shared.uSky.value.setRGB(0.62, 0.80, 1.08).multiplyScalar(2.5 * day + 0.03).add(C1.setRGB(0.55, 0.30, 0.26).multiplyScalar(dusk * 0.7)).add(C2.setRGB(0.36, 0.43, 0.56).multiplyScalar(h));
  shared.uFill.value.setRGB(0.43, 0.385, 0.315).multiplyScalar(day).add(C1.setRGB(0.30, 0.235, 0.205).multiplyScalar(dusk * 0.8)).add(C2.setRGB(0.150, 0.170, 0.205).multiplyScalar(THREE.MathUtils.smoothstep(h, 0.35, 0.9)));
  shared.uSunLit.value = day; shared.uSunDir.value.copy(SUN); shared.uEnvK.value = 0.12 + 0.88 * day;
  const fl = (i) => { const p = FLAMES[Math.min(7, i * 2)], g = gust(p.x, p.y, p.z, time); return 0.90 - 0.10 * g + (0.05 + 0.10 * g) * Math.sin(time * 7.3 + i * 5) + (0.03 + 0.08 * g) * Math.sin(time * 13.7 + i * 9); }, L = state.lamp.map((v, i) => v * fl(i)), k = 0.55 + 0.45 * h;
  shared.uLand.value.set(L[0], L[1], L[2]).multiplyScalar(0.62 * k); shared.uCham.value = (L[3] * 0.75 + state.open * 0.45) * 1.25 * k;
  flame.material.uniforms.on.value.set([L[0], L[0], L[1], L[1], L[2], L[2], L[3], L[3]]);
  mats.gold.emissiveIntensity = state.open * (0.62 + 0.12 * Math.sin(time * 1.7)) + 0.012;
  for (const m of [sky.material, cards.material, land.material, dust.material, birds.material]) m.uniforms.night.value = h > 0 ? THREE.MathUtils.smoothstep(h, 0.25, 0.95) : 0;
  sight.carry = xr || film.on ? 0 : sight.carry + ((walkMode ? sight.dark : 0) - sight.carry) * sight.k; torch.intensity = 5.2 * sight.carry * fl(3); handLamp.visible = sight.carry > 0.02;
  water.material.uniforms.tint.value.setRGB(0.10 * day + 0.01, 0.12 * day + 0.012, 0.10 * day + 0.014); water.material.uniforms.deep.value.setRGB(0.012, 0.045, 0.036).multiplyScalar(0.22 + 0.78 * day);
  beam.material.uniforms.k.value = day; 
  const s = cine.settings; s.scatterTop = 1.5; s.fogDensity = (0.013 + 0.010 * h) / (walkMode ? sight.gain ** 0.8 : 1); s.sunScatter = 1; vol.sunCol.value.copy(sun.color).multiplyScalar(sun.intensity * 0.62);
  s.ambientScatter.setRGB(0.040, 0.050, 0.055).multiplyScalar(day).add(C1.setRGB(0.006, 0.010, 0.018).multiplyScalar(h)); s.exposure = (1.18 + 0.95 * h) * (walkMode ? sight.gain : 1 + 0.35 * Math.exp(-(((h - 0.6) / 0.22) ** 2))); s.threshold = 1.1 / (walkMode ? sight.gain : 1); s.contrast = walkMode ? 0.985 : 1.03;
  // Drawn straight to the screen in a headset or over the camera. Over the camera the exposure is fixed, so the model keeps the look of the room.
  if (xr) renderer.toneMappingExposure = sight.vr ? (0.95 + 0.75 * h) * Math.min(1.8, sight.gain) : 0.82 + 0.70 * h; shared.uCrown.value = xr && !sight.vr ? 0.42 + 0.4 * h : 1 - 0.4 * h;
  s.shadowTint.set(0.96, 1.0, 1.06 + 0.02 * h); s.saturation = 1.04 - 0.12 * h; s.lightTint.set(1.05, 1.0, 0.93);
  vol.lampN.value = 8; FLAMES.forEach((p, i) => { vol.lampP.value[i].copy(p); vol.lampC.value[i].setRGB(1, 0.56, 0.24).multiplyScalar(L[i >> 1] * 0.42); });
  if (state.open > 0.01) { vol.lampN.value = 8; vol.lampP.value[7].copy(B(0, 34, -8.3)); vol.lampC.value[7].setRGB(1, 0.66, 0.24).multiplyScalar(state.open * 0.8); }
}
const DUSK = [0, 0.22, 0.42, 0.66, 1];
function light(group) {
  if (state.lampTo[group]) return;
  state.lampTo[group] = 1; sound.ignite();
  const n = state.lampTo.reduce((a, b) => a + b, 0);
  if (!film.on) setHour(Math.max(state.hourTo, DUSK[n]));
  if (n === 4) setTimeout(() => { state.openTo = 1; sound.bloom(); say(STORY.open, 9000); }, 1400); else say(STORY.lit(4 - n), 4500);
}
const setHour = (h, now = false) => { state.hourTo = h; if (now) state.hour = h; if (!film.on) $('hour').value = h; };

// ---------- Words ----------
const STORY = {
  start: { en: 'Go down to the water. Light the lamps on the way.', hi: 'नीचे पानी तक जाइए। रास्ते में दीये जलाते जाइए।' },
  lit: (n) => ({ en: n === 1 ? 'One pair of lamps left, beside the golden lotus.' : `${n} pairs of lamps left.`, hi: n === 1 ? 'सुनहरे कमल के पास एक जोड़ी दीये बाकी हैं।' : `दीयों की ${n} जोड़ियाँ बाकी हैं।` }),
  open: { en: 'Every lamp is lit. The lotus wakes.', hi: 'सारे दीये जल गए। कमल जाग उठा।' },
};
const NOTES = [
  { at: B(3.9, 11.4, -2.9), r: 2.6, en: 'Elephants walk along every floor. Each band is cut into the wall stones, not added later.', hi: 'हर मंज़िल पर हाथियों की कतार है। ये पट्टियाँ दीवार के पत्थरों में ही तराशी गई हैं।' },
  { at: B(-3.9, 21.8, -5.4), r: 2.8, en: 'Banyan roots have worked down through the joints for generations. In places they now hold the wall up.', hi: 'बरगद की जड़ें पीढ़ियों से पत्थरों के जोड़ों में उतर रही हैं। कहीं-कहीं दीवार अब इन्हीं के सहारे खड़ी है।' },
  { at: B(0, 16.2, -5), r: 2.4, en: 'The pavilions brace the side walls against the earth, and shade the steps on the way down.', hi: 'ये मंडप दोनों दीवारों को मिट्टी के दबाव से थामते हैं और सीढ़ियों को छाया देते हैं।' },
  { at: B(0, 28.2, -9), r: 2.2, en: 'Stepwells stored water through the dry months. The level rose and fell with the seasons, so the steps go on below the surface.', hi: 'बावड़ियाँ सूखे महीनों के लिए पानी जमा करती थीं। पानी का स्तर मौसम के साथ बदलता था, इसलिए सीढ़ियाँ पानी के नीचे तक जाती हैं।' },
];
let sayTimer = 0;
function say(entry, ms = 6000) { const c = $('caption'); c.textContent = t(entry); c.classList.add('on'); caption3d.set('', t(entry)); caption3d.visible = true; sayTimer = performance.now() + ms; }

// ---------- Where people can stand ----------
const SEG = 9.12, RUN = 5.12;
const COLS = []; for (let k = 0; k < 3; k++) for (const dy of [0.55, 3.45]) for (const x of [-3.6, -1.45, 1.45, 3.6]) COLS.push([x, k * SEG + RUN + dy, 0.42]);
COLS.push([-2.35, -1.15, 0.55], [2.35, -1.15, 0.55], [-4.6, -1.7, 1.15], [4.6, -1.7, 1.15], [-6.1, 21.6, 1.3]);
LAMPS.forEach(([x, , z]) => COLS.push([x, -z, 0.3]));
function height(x, z) {
  const y = -z; if (y < 0 || Math.abs(x) > 4.2 || y > 39.5) return 0;
  if (y > 32.55) return -9.53; if (y > 29.9) return -9.7;
  const k = Math.min(Math.floor(y / SEG), 2), s = y - k * SEG;
  if (k === 2 && y > 27.36) return Math.max(-9.6 - 0.2 * Math.ceil((y - 27.36) / 0.32), -9.72);
  return s < RUN ? -3.2 * k - 0.2 * Math.min(16, (s / 0.32) + 0.5) : -3.2 * (k + 1);
}
function free(x, z) {
  const y = -z, ax = Math.abs(x);
  if (y < -8.4 || y > 43.5 || ax > 10.3) return false;
  if (y > 0 && ax > 3.55 && ax < 4.75 && y < 30) return false;
  if (ax < 4.75 && y > 29.2) { const d = Math.hypot(x, y - 34); if (d < 5.7) { if (y < 32.6) { if (ax > 0.5) return false; } else if (d > 1.42 || d < 0.86) return false; } }
  return !COLS.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 < r * r);
}
const slide = (n, p) => { if (free(n.x, n.z)) return n; if (free(n.x, p.z)) { n.z = p.z; return n; } if (free(p.x, n.z)) { n.x = p.x; return n; } return p.clone(); };
const walker = new Walker(canvas, { speed: 2.1, ground: height, block: slide });
let walkMode = false;

// ---------- Film ----------
const SHOTS = [
  { d: 7, a: [B(-1.5, -8.2, 0.8), B(-0.35, -4.4, 1.35)], l: [B(0.3, 6, 1.5), B(0, 12, -0.6)], fov: [42, 40], ap: 0.010, hour: [0, 0], lamps: 0, fx: 7 },
  { d: 7, a: [B(-0.9, 8.4, -0.75), B(0.5, 11.4, -2.35)], l: [B(0.4, 20, -5.2), B(0.2, 24, -6.6)], fov: [48, 46], ap: 0.006, hour: [0.02, 0.02], lamps: 0, fx: 7 },
  { d: 6, a: [B(2.75, 10.2, -2.88), B(2.85, 11.3, -2.92)], l: [B(3.98, 11.9, -3.0), B(3.98, 13.0, -3.0)], fov: [32, 32], ap: 0.030, hour: [0.02, 0.02], lamps: 0 },
  { d: 9, a: [B(1.0, 23.4, -8.1), B(0.62, 27.4, -8.55)], l: [B(-0.1, 34, -7.7), B(-0.05, 34, -8.2)], fov: [50, 46], ap: 0.010, hour: [0.02, 0.05], lamps: 0, fx: 8 },
  { d: 7, orbit: [B(0, 34, -8.42), 2.35, 2.5, 3.6, 0.34], fov: [34, 32], ap: 0.040, hour: [0.05, 0.05], lamps: 0 },
  { d: 9, a: [B(2.3, 37.3, -9.25), B(1.5, 36.6, -8.55)], l: [B(-0.7, 22, -4.8), B(-0.5, 22, -4.2)], fov: [66, 62], ap: 0.005, hour: [0.12, 0.72], lamps: 3, fx: 9 },
  { d: 8, a: [B(-0.35, 28.6, -8.55), B(-0.12, 30.7, -8.45)], l: [B(0.05, 34, -8.55), B(0.02, 34, -8.35)], fov: [46, 42], ap: 0.014, hour: [0.85, 1], lamps: 4, open: 1 },
];
const film = { on: false, i: 0, t: 0 };
const eye = new THREE.Vector3(), aim = new THREE.Vector3(), ease = (x) => x * x * (3 - 2 * x);
function runFilm(dt) {
  const s = SHOTS[film.i]; film.t += dt; const u = Math.min(1, film.t / s.d), e = 0.15 * u + 0.85 * ease(u);
  if (s.orbit) { const [c, r, a0, a1, h] = s.orbit, a = a0 + (a1 - a0) * e; eye.set(c.x + Math.cos(a) * r, c.y + h + 0.25 * e, c.z + Math.sin(a) * r); aim.copy(c); } else { eye.lerpVectors(s.a[0], s.a[1], e); aim.lerpVectors(s.l[0], s.l[1], e); }
  const w = performance.now() / 1000; eye.x += Math.sin(w * 0.9) * 0.006; eye.y += Math.sin(w * 1.23) * 0.007;
  camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(aim);
  const portrait = camera.aspect < 1 ? 1.35 : 1; camera.fov = (s.fov[0] + (s.fov[1] - s.fov[0]) * e) * portrait; camera.updateProjectionMatrix();
  cine.settings.focus = s.fx ?? eye.distanceTo(aim); cine.settings.aperture = s.ap;
  state.hour = state.hourTo = s.hour[0] + (s.hour[1] - s.hour[0]) * e;
  state.lampTo = [0, 1, 2, 3].map((k) => (k < s.lamps && u > 0.12 + k * 0.12 ? 1 : k < s.lamps && s.lamps === 4 ? 1 : 0)); state.openTo = s.open ? THREE.MathUtils.smoothstep(u, 0.05, 0.6) : 0;
  cine.settings.fade = Math.max(1 - film.t / 0.7, 1 - (s.d - film.t) / 0.6, 0);
  if (film.t >= s.d) { film.t = 0; film.i = (film.i + 1) % SHOTS.length; const n = SHOTS[film.i]; state.lamp = [0, 1, 2, 3].map((k) => (n.lamps === 4 && k < 4 ? 1 : 0)); state.open = 0; }
}
function startFilm() { film.on = true; film.i = 0; film.t = 0; walkMode = walker.enabled = false; state.lamp.fill(0); state.lampTo.fill(0); state.open = 0; state.openTo = 0; document.body.classList.add('film'); $('caption').classList.remove('on'); play.stop(); ui(); }
function startWalk(x = 0, y = -5.2) {
  if (film.on) { state.lamp.fill(0); state.lampTo.fill(0); state.open = state.openTo = 0; film.on = false; setHour(0.02, true); }
  walkMode = walker.enabled = true; walker.place(x, -y, 0, -0.06); camera.fov = camera.aspect < 1 ? 74 : 58; camera.updateProjectionMatrix(); document.body.classList.remove('film');
  cine.settings.fade = 0; sight.focus = 6; canvas.focus({ preventScroll: true }); say(STORY.start, 8000); play.start(); ui();
}
const play = playMode({ overlay: $('overlay'), rest: thumbStick($('stick'), walker), pause: () => { walker.enabled = false; walker.keys.clear(); walker.stick = walker.look = null; }, go: () => { walker.enabled = walkMode; canvas.focus({ preventScroll: true }); } });

// ---------- Picking lamps ----------
const ray = new THREE.Raycaster(), hits = FLAMES.map((p, i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.5, 8), new THREE.MeshBasicMaterial({ visible: false })); m.position.copy(p).y -= 0.4; m.userData.group = i >> 1; world.add(m); return m; });
walker.onTap = (e) => {
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const h = ray.intersectObjects(hits)[0]; if (h && h.distance < 9) light(h.object.userData.group);
};
let near = -1;
addEventListener('keydown', (e) => { if (e.code === 'KeyF' && walkMode && near >= 0) light(near); });

// ---------- Headset and phone AR ----------
const caption3d = new TextPanel(1.5, 0.42, { px: 1024, body: 58, title: 50, bg: '#1d241ee6' }); caption3d.visible = false; scene.add(caption3d);
const hands = [0, 1].map((i) => { const c = renderer.xr.getController(i); const arc = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 24), 3)), new THREE.LineBasicMaterial({ color: '#ffd39a', transparent: true, opacity: 0.8 })); arc.frustumCulled = false; arc.visible = false; scene.add(arc); c.userData = { arc, aiming: false }; rig.add(c);
  c.addEventListener('connected', (e) => { c.userData.src = e.data; }); c.addEventListener('disconnected', () => { c.userData.src = null; arc.visible = spot.visible = false; });
  c.addEventListener('selectstart', () => { if (xr.mode === 'vr') { const g = lampAt(c); if (g >= 0) light(g); else c.userData.aiming = true; } });
  c.addEventListener('selectend', () => { if (c.userData.aiming) { c.userData.aiming = false; arc.visible = false; if (spot.visible && c.userData.to) { const p = c.userData.to, off = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).sub(rig.position); rig.position.set(p.x - off.x, height(p.x, p.z), p.z - off.z); sound.step(); } spot.visible = false; } });
  c.addEventListener('select', () => { if (xr.mode !== 'ar') return; if (performance.now() - (placer.pinched ?? 0) < 400) return; if (placer.placing) { placer.place(); return; } ray.setFromXRController(c); const h = ray.intersectObjects([...hits, ...glass.buttons], false)[0]; if (h?.object.userData.act) h.object.userData.act(); else if (h) light(h.object.userData.group); });
  return c; });
const lampInHand = new THREE.Group(); // a small brass oil lamp carried in VR
{ const pts = [[0, 0], [0.03, 0], [0.034, 0.006], [0.012, 0.016], [0.010, 0.04], [0.02, 0.05], [0.045, 0.062], [0.052, 0.075], [0.047, 0.076], [0.03, 0.066], [0, 0.064]].map(([x, y]) => new THREE.Vector2(x, y)); lampInHand.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 32), std({ color: '#cfae72', roughness: 0.33, metalness: 1, envMap: envMetal, envMapIntensity: 0.6 }))); const l = new THREE.PointLight('#ff9a4a', 0.9, 7, 1.8); l.position.y = 0.14; lampInHand.add(l); const f = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 10).scale(1, 2.4, 1), new THREE.MeshBasicMaterial({ color: '#ffd18a', toneMapped: false })); f.position.y = 0.092; lampInHand.add(f); lampInHand.position.set(0, 0, -0.06); lampInHand.visible = false; hands[1].add(lampInHand); }
const spot = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.22, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd39a', transparent: true, opacity: 0.9, depthTest: false })); spot.visible = false; spot.renderOrder = 9; scene.add(spot);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion();
function lampAt(c) { ray.setFromXRController(c); const h = ray.intersectObjects(hits)[0]; if (h && h.distance < 4) return h.object.userData.group; c.getWorldPosition(v1); const i = FLAMES.findIndex((p) => p.distanceTo(v1) < 0.35); return i >= 0 ? i >> 1 : -1; }
function vrInput(dt) {
  for (const c of hands) {
    const pad = c.userData.src?.gamepad; if (pad?.axes?.length >= 4) {
      const x = pad.axes[2], y = pad.axes[3];
      if (c.userData.src.handedness === 'right') { if (Math.abs(x) > 0.7 && !c.userData.snap) { c.userData.snap = true; v1.setFromMatrixPosition(camera.matrixWorld); const a = -Math.sign(x) * Math.PI / 6; rig.position.sub(v1).applyAxisAngle(THREE.Object3D.DEFAULT_UP, a).add(v1); rig.rotation.y += a; } else if (Math.abs(x) < 0.3) c.userData.snap = false; }
      else if (Math.hypot(x, y) > 0.15) { camera.getWorldQuaternion(q1); v1.set(x, 0, y).applyQuaternion(q1); v1.y = 0; v1.normalize().multiplyScalar(Math.min(1, Math.hypot(x, y)) * 1.8 * dt); v2.setFromMatrixPosition(camera.matrixWorld); const n = slide(v2.clone().add(v1), v2); rig.position.x += n.x - v2.x; rig.position.z += n.z - v2.z; rig.position.y += (height(n.x, n.z) - rig.position.y) * Math.min(1, dt * 10); }
    }
    if (!c.userData.aiming) continue;
    c.getWorldPosition(v1); v2.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(q1)).multiplyScalar(7); const pos = c.userData.arc.geometry.attributes.position; let ok = false; c.userData.to = null;
    for (let i = 0; i < 24; i++) { pos.setXYZ(i, v1.x, v1.y, v1.z); if (!ok) { const s = 0.055; v1.addScaledVector(v2, s); v2.y -= 9.8 * s; const g = height(v1.x, v1.z); if (v1.y <= g) { v1.y = g; ok = true; c.userData.to = free(v1.x, v1.z) ? v1.clone() : null; } } }
    pos.needsUpdate = true; c.userData.arc.visible = true; spot.visible = Boolean(c.userData.to); if (c.userData.to) spot.position.copy(c.userData.to).y += 0.02;
  }
}

/** A sheet of frosted glass that floats beside the model, with buttons you pinch or tap. */
const glass = new THREE.Group(); glass.buttons = [];
{
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.30), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 p; varying vec3 v; void main(){ p = position.xy; vec4 m = modelViewMatrix * vec4(position, 1.0); v = m.xyz; gl_Position = projectionMatrix * m; }',
    fragmentShader: 'varying vec2 p; varying vec3 v; float box(vec2 q, vec2 b, float r){ vec2 d = abs(q) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; } void main(){ float d = box(p, vec2(0.23, 0.15), 0.034); float a = smoothstep(0.001, -0.001, d); float rim = smoothstep(0.0035, 0.0, abs(d + 0.002)); float sweep = smoothstep(0.10, 0.0, abs(p.x + p.y * 0.8 + v.x * 0.6 - 0.02)); vec3 c = mix(vec3(0.20, 0.215, 0.21), vec3(0.36, 0.38, 0.37), smoothstep(-0.15, 0.15, p.y)) + sweep * 0.05; c += rim * (0.35 + 0.65 * smoothstep(-0.1, 0.15, p.y + p.x * 0.3)); gl_FragColor = vec4(c, a * (0.60 + rim * 0.35)); }' }));
  sheet.renderOrder = 10; glass.add(sheet);
  glass.head = new TextPanel(0.40, 0.13, { px: 1024, title: 78, body: 47, bg: '#00000000', accent: '#ffffff' }); glass.head.position.set(0, 0.066, 0.004); glass.head.renderOrder = 11; glass.head.material.depthWrite = false; glass.add(glass.head);
  const mk = (x, w, act) => { const b = new TextPanel(w, 0.052, { px: 512, title: 62, align: 'center', bg: '#ffffff3a' }); b.position.set(x, -0.088, 0.012); b.renderOrder = 12; b.material.depthWrite = false; b.userData.act = act; glass.add(b); glass.buttons.push(b); return b; };
  glass.night = mk(-0.105, 0.195, () => { setHour(state.hourTo > 0.5 ? 0.02 : 1); state.lampTo.fill(state.hourTo > 0.5 ? 1 : 0); state.openTo = state.hourTo > 0.5 ? 1 : 0; paint(); });
  glass.size = mk(0.105, 0.195, () => { ar.big = !ar.big; arScale(); paint(); });
  glass.visible = false; scene.add(glass);
}
// Hides everything under the floor except what shows through the opening.
const hole = new THREE.Shape([[-60, -60], [60, -60], [60, 60], [-60, 60]].map((p) => new THREE.Vector2(...p)));
{ const R = 5.02, a0 = Math.asin(3.4 / R), pts = [[4.02, 0], [4.02, 30.4]]; for (let i = 0; i <= 48; i++) { const a = -Math.PI / 2 + a0 + (i / 48) * (2 * Math.PI - 2 * a0); pts.push([R * Math.cos(a), 34 + R * Math.sin(a)]); } pts.push([-4.02, 30.4], [-4.02, 0]); hole.holes.push(new THREE.Path(pts.map((p) => new THREE.Vector2(...p)))); }
const mask = new THREE.Mesh(new THREE.ShapeGeometry(hole).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })); mask.renderOrder = -4; mask.position.y = -0.03; mask.visible = false; world.add(mask);
const ar = { big: false };
const xr = { mode: null, session: null };
const stageLike = { scene, camera, renderer, frameFns: [], onFrame(fn) { this.frameFns.push(fn); }, set onEmptySelect(_) { /* selection is handled above */ } };
const placer = new ARPlacer(stageLike, world);
placer.onSettle = (live) => arScale(live); placer.fit = (drop, away) => THREE.MathUtils.clamp(away / 1.5, 0.3, 1.2);
function arScale(live) { world.scale.setScalar((ar.big ? 1 / 9 : 1 / 22) * (view.on ? view.size : placer.size)); world.updateMatrixWorld(true); if (live !== true) aimSun(); else followShadow(sun, world); dockGlass(); }
function dockGlass() { const k = view.on ? Math.max(1, view.size) : THREE.MathUtils.clamp(placer.size, 0.4, 1.3); glass.scale.setScalar(view.on ? 1 : Math.min(k, 1)); v1.set(ar.big ? 1.05 : 0.62, 0.52, -0.42).multiplyScalar(k).applyQuaternion(world.quaternion).add(world.position); glass.position.copy(v1); glass.quaternion.copy(world.quaternion); }
const plaza = model.scene.children.filter((o) => /^plaza__floor/.test(o.name) || String(o.userData.cell).startsWith('yard'));   // the ground around the well and what lies on it
const guide = arGuide($('overlay'), 'floor', (drop) => (view.on ? view.place() : placer.place(drop))); placer.onState = guide;
const view = new CameraView({ scene, camera, world, canvas, video: $('cam'), pinch: 'size', turn: true, onState: guide, onSize: () => arScale(), onPlaced: () => { arScale(); glass.visible = true; paint(); guide(null); sound.bloom(); } });
/** Leaves only the well itself, seen through its opening. */
function floorOnly(on) { outside.visible = sky.visible = !on; plaza.forEach((o) => { o.visible = !on; }); loose.sparse(on); mask.visible = on; dust.visible = !on; water.material.uniforms.mirror.value = on ? 0 : 1; if (on) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.5; } else renderer.toneMapping = THREE.NoToneMapping; }
async function enterView() {
  try { sound.start(); await view.start(); } catch (err) { console.error(err); view.stop(); guide(null); hint({ en: 'The camera and motion need your permission. Allow them, then try again.', hi: 'कैमरा और मोशन की अनुमति चाहिए। अनुमति देकर फिर कोशिश करें।' }); setTimeout(() => hint(null), 5000); return; }
  film.on = false; walkMode = walker.enabled = false; xr.mode = 'ar'; document.body.classList.remove('film'); play.stop(true); floorOnly(true); beam.visible = true; setHour(0.02, true); hint(null);
}
function leaveView() { guide(null); view.stop(); xr.mode = null; world.scale.setScalar(1); world.updateMatrixWorld(true); camera.position.set(0, 0, 0); floorOnly(false); glass.visible = beam.visible = false; resize(); aimSun(); startWalk(); play.menu(); }
canvas.addEventListener('pointerup', (e) => { if (!view.on || view.placing || performance.now() - (view.justPlaced ?? 0) < 350 || view.moved > 14) return; ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera); const h = ray.intersectObjects([...hits, ...glass.buttons], false)[0]; if (h?.object.userData.act) h.object.userData.act(); else if (h) light(h.object.userData.group); });
async function enterXR(mode) {
  const isAR = mode === 'ar';
  try {
    sound.start();
    const init = { optionalFeatures: ['local-floor', 'hand-tracking'] };
    const session = isAR ? await startAR($('overlay')) : await navigator.xr.requestSession('immersive-vr', init);
    film.on = false; walkMode = walker.enabled = false; Object.assign(xr, { mode, session }); document.body.classList.remove('film'); play.stop(true); document.body.classList.add(isAR ? 'in-ar' : 'in-vr');
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.5; renderer.xr.setReferenceSpaceType(isAR ? 'local' : 'local-floor'); if (isAR && phone) renderer.xr.setFramebufferScaleFactor(0.7);
    water.material.uniforms.mirror.value = 0; dust.visible = !isAR; beam.visible = true;
    session.addEventListener('end', () => { guide(null); placer.stop(); world.scale.setScalar(1); world.updateMatrixWorld(true); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); camera.position.set(0, 0, 0);
      outside.visible = sky.visible = true; loose.sparse(false); plaza.forEach((o) => { o.visible = true; }); mask.visible = glass.visible = beam.visible = lampInHand.visible = caption3d.visible = false; dust.visible = true; scene.fog = null; renderer.toneMapping = THREE.NoToneMapping; water.material.uniforms.mirror.value = 1;
      Object.assign(xr, { mode: null, session: null }); document.body.classList.remove('in-ar', 'in-vr'); resize(); aimSun(); startWalk(); play.menu(); });
    await renderer.xr.setSession(session);
    if (isAR) { outside.visible = sky.visible = false; plaza.forEach((o) => { o.visible = false; }); loose.sparse(true); mask.visible = true; setHour(0.02, true); hint(null); await placer.start(session, () => { arScale(); glass.visible = true; paint(); guide(null); sound.bloom(); }); } else { setHour(0.02, true); state.lampTo.fill(0); state.openTo = 0; rig.position.set(0, 0, 4.6); lampInHand.visible = true; aimSun(); say(STORY.start, 9000); }
  } catch (err) { console.error(err); hint({ en: 'This did not start. Allow the camera or connect the headset, then try again.', hi: 'शुरू नहीं हुआ। कैमरे की अनुमति दें या हेडसेट जोड़ें, फिर कोशिश करें।' }); setTimeout(() => hint(null), 5000); }
}
function hint(entry) { $('hint').hidden = !entry; if (entry) $('hint').textContent = t(entry); }
document.querySelectorAll('#overlay button, #overlay input').forEach((el) => el.addEventListener('beforexrselect', (e) => e.preventDefault()));

// ---------- Page controls ----------
$('film').addEventListener('click', () => { sound.start(); startFilm(); });
$('walk').addEventListener('click', () => { sound.start(); startWalk(); });
$('water').addEventListener('click', () => { sound.start(); startWalk(0.2, 26.4); });
$('vr').addEventListener('click', () => enterXR('vr'));
$('ar').addEventListener('click', () => (support.ar ? enterXR('ar') : enterView()));
$('exit').addEventListener('click', () => (view.on ? leaveView() : xr.session?.end()));
$('again').addEventListener('click', () => { if (view.on) view.move(); else placer.move(); glass.visible = false; });
$('hour').addEventListener('input', (e) => { state.hourTo = Number(e.target.value); });
$('mute').addEventListener('click', () => { sound.toggle(); ui(); });
const support = await xrSupport();
function ui() {
  $('walk').setAttribute('aria-pressed', walkMode); $('film').setAttribute('aria-pressed', film.on); $('timebox').hidden = film.on;
  $('mute').textContent = t(sound.on ? { en: 'Sound on', hi: 'आवाज़ चालू' } : { en: 'Sound off', hi: 'आवाज़ बंद' }); $('vr').hidden = !support.vr; $('ar').hidden = !(support.ar || CameraView.possible);
  $('keys').textContent = t(phone ? { en: 'Left thumb walks, right thumb looks. Tap a lamp to light it.', hi: 'बाएँ अँगूठे से चलें, दाएँ से देखें। दीया जलाने के लिए उस पर टैप करें।' } : { en: 'W A S D to walk, drag to look, Shift to go faster. Click a lamp to light it.', hi: 'चलने के लिए W A S D, देखने के लिए खींचें, तेज़ चलने के लिए Shift। दीया जलाने के लिए उस पर क्लिक करें।' }); $('keys').hidden = !walkMode;
}
function paint() { ui(); glass.head.set(t({ en: 'The sunken tomb', hi: 'धँसी हुई समाधि' }), t({ en: 'Three floors below ground, with water at the bottom.', hi: 'ज़मीन से तीन मंज़िल नीचे, सबसे नीचे पानी।' }), '#00000000'); glass.night.set(t(state.hourTo > 0.5 ? { en: 'Day', hi: 'दिन' } : { en: 'Night', hi: 'रात' })); glass.size.set(t(ar.big ? { en: 'Smaller', hi: 'छोटा' } : { en: 'Larger', hi: 'बड़ा' })); }
i18n.listeners.push(paint);

function resize() {
  if (renderer.xr.isPresenting) return;
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(pixelScale); renderer.setSize(w, h, false); camera.aspect = w / h;
  if (walkMode) camera.fov = camera.aspect < 1 ? 74 : 58; camera.updateProjectionMatrix(); cine.settings.letterbox = film.on && w > h ? 0.5 - (w / 2.39 / h) / 2 : 0; dust.material.uniforms.px.value = h * pixelScale;
}
addEventListener('resize', resize);

// ---------- Frame ----------
let last = performance.now(), said = -1;
function step(dt, now, frame) {
  const time = now / 1000; shared.uTime.value = time; water.material.uniforms.time.value = time;
  const presenting = renderer.xr.isPresenting || view.on || xr.direct; if (view.on) view.frame();
  for (const fn of stageLike.frameFns) fn(dt, time, frame);
  if (film.on) runFilm(dt); else if (walkMode && !presenting) { walker.update(dt, camera); camera.updateMatrixWorld(); look(dt); } else if (xr.mode === 'vr') { vrInput(dt); look(dt); }
  sight.vr = xr.mode === 'vr';
  if (!film.on) state.hour += (state.hourTo - state.hour) * (1 - Math.exp(-dt * 0.55));
  state.lamp.forEach((v, i) => { state.lamp[i] += (state.lampTo[i] - v) * (1 - Math.exp(-dt * 2.2)); }); state.open += ((state.openTo ?? 0) - state.open) * (1 - Math.exp(-dt * 0.9));
  world.updateMatrixWorld(); shared.uRoot.value.copy(world.matrixWorld).invert(); shared.uUnit.value = 1 / world.scale.x; applyLight(time); if (handLamp.visible) holdLamp(time);
  if (presenting) { sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); if (!sun.shadow.needsUpdate) sun.shadow.updateMatrices(sun); }
  cine.settings.letterbox += ((film.on && camera.aspect > 1 ? Math.max(0, 0.5 - camera.aspect / 2.39 / 2) : 0) - cine.settings.letterbox) * Math.min(1, dt * 3);
  
  camera.getWorldPosition(v1); torch.position.copy(v1).add(v2.set(0.20, -0.10, -0.42).applyQuaternion(camera.getWorldQuaternion(q1))); dust.material.uniforms.eye.value.copy(v1);
  const M = new THREE.Matrix4();
  loose.step(dt, time); detail.update(v2.copy(v1).applyMatrix4(shared.uRoot.value), reachK, sun.shadow.needsUpdate ? 1 : 2);
  for (let i = 0; i < 16; i++) { const a = time * 0.16 + i * 0.42 + Math.sin(time * 0.2 + i) * 0.2, r = 11 + (i % 5) * 2.2; M.makeRotationY(-a + Math.PI); M.setPosition(Math.cos(a) * r, 13 + (i % 4) * 1.4 + Math.sin(time * 0.5 + i), -26 + Math.sin(a) * r); birds.setMatrixAt(i, M); } birds.instanceMatrix.needsUpdate = true;
  if (walkMode || xr.mode === 'vr') {
    near = FLAMES.findIndex((p, i) => !state.lampTo[i >> 1] && p.distanceTo(v1) < 2.4); near = near < 0 ? -1 : near >> 1;
    if (now > sayTimer - 500) { const n = NOTES.findIndex((o) => o.at.distanceTo(v1) < o.r); if (n >= 0 && n !== said) { said = n; say(NOTES[n], 9000); } }
    if (walkMode && walker.moving > 0.4) sound.walk(walker.bob, height(v1.x, v1.z) < -9.55);
  }
  if (now > sayTimer) { $('caption').classList.remove('on'); caption3d.visible = false; }
  if (caption3d.visible) { caption3d.visible = xr.mode === 'vr'; v2.set(0, -0.32, -1.7).applyQuaternion(camera.getWorldQuaternion(q1)).add(v1); caption3d.position.lerp(v2, 0.12); caption3d.quaternion.slerp(q1, 0.12); }
  sound.update(v1, state.hour, WATER_Y);
  if (presenting) renderer.render(scene, camera); else cine.render(scene, camera, time);
}
renderer.toneMapping = THREE.NoToneMapping;
/** Prepares every material before the first picture, the far versions and the hand lamp included. */
async function warmUp() {
  const extra = new THREE.Group(); for (const m of Object.values(FAR)) { const o = detail.items.find((i) => i.far === m); if (o) { const q = new THREE.Mesh(o.geos.at(-1), m); q.receiveShadow = true; q.matrixAutoUpdate = false; extra.add(q); } } scene.add(extra); handLamp.visible = true;
  await cine.warm?.(scene, camera); scene.remove(extra); handLamp.visible = false;
}
await fontsReady(); initLang($('lang')); paint();
world.updateMatrixWorld(true); aimSun(); detail.update(B(0, 20, 2), 1, 1); cine.bakeSun(scene, SUN, B(0, 20, -3), 27, 2048, [sky, dust, cards, water, loose.mesh, birds, land, flame, beam]);
dust.material.uniforms.sunVP.value = vol.sunVP.value; dust.material.uniforms.tSun.value = vol.tSun.value;
resize(); startFilm(); await warmUp(); $('load').classList.add('done'); setTimeout(() => { $('load').hidden = true; }, 1200);
run(renderer, { draw: (dt, now, frame) => { last = now; step(dt, now, frame); }, slower: () => { if (pixelScale > 0.62) { pixelScale *= 0.85; resize(); } }, resting: () => film.on });
window.sample = { sight, floorOnly, hits, sun, scene, detail, loose, reach, lightAt, settle: () => { for (let i = 0; i < 60; i++) { walker.update(0, camera); camera.updateMatrixWorld(); applyLight(last / 1000); look(0.2); } }, stage: { renderer, step: (dt, f = null) => { last += dt * 1000; step(dt, last, f); }, frameFns: [] }, film, state, startWalk, startFilm, walker, light, setHour, SHOTS, camera, cine, world, xr, arScale, shared, view, enterView, placer, arInfo: () => (view.on ? { way: 'camera view', ...view.info } : { way: xr.mode === 'ar' ? 'WebXR' : xr.mode ?? 'screen', ...placer.info }) };
