import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { run } from '../assets/pace.js';
import { CameraView } from '../assets/look.js';
import { arGuide } from '../assets/arguide.js';
import { Cine, Walker } from '../assets/cine.js';
import { followShadow, fontsReady, initLang, i18n, t, xrSupport } from '../assets/common.js';
import { XRKit, Glass } from '../assets/xr.js';
import { S, city } from './shade.js';

const $ = (id) => document.getElementById(id);
const phone = matchMedia('(pointer: coarse)').matches, low = phone || new URLSearchParams(location.search).get('q') === 'low';
const canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.xr.enabled = true; renderer.xr.setFoveation(1); renderer.toneMapping = THREE.NoToneMapping;
let pixelScale = phone ? Math.min(devicePixelRatio, 1.6) * 0.8 : Math.min(devicePixelRatio, 1.5, Math.max(1, 1920 / innerWidth));
const scene = new THREE.Scene(), world = new THREE.Group(), rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(50, 1, 0.12, 1600);
scene.add(world, rig); rig.add(camera);
const cine = new Cine(renderer, { quality: low ? 0.5 : 1 });
cine.settings.scatterTop = 60; cine.settings.maxDist = 260;

// ---------- Load ----------
const bar = $('bar'), manager = new THREE.LoadingManager(); manager.onProgress = (_, a, b) => { bar.style.transform = `scaleX(${a / Math.max(b, 24)})`; };
const ktx = new KTX2Loader(manager).setTranscoderPath('../vendor/three/addons/libs/basis/').detectSupport(renderer), gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder), img = new THREE.TextureLoader(manager);
const tex = async (n, srgb, rep) => { const x = await ktx.loadAsync(`assets/${n}.ktx2`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 8; x.repeat.setScalar(rep); return x; };
const pbr = async (n, rep = 16) => { const [map, nrm, orm] = await Promise.all([tex(`${n}_col`, true, rep), tex(`${n}_nrm`, false, rep), tex(`${n}_orm`, false, rep)]); return { map, normalMap: nrm, normalScale: new THREE.Vector2(1, -1), roughnessMap: orm }; };
const [model, info, plaster, conc, brick, asphalt, pave, grass, sign, ground, cardTex] = await Promise.all([gltf.loadAsync('assets/city.glb'), fetch('assets/plan.json').then((r) => r.json()), pbr('plaster'), pbr('conc'), pbr('brick'), pbr('asphalt', 1), pbr('pave'), pbr('grass'), tex('sign_col', true, 1), img.loadAsync('assets/ground.png'), img.loadAsync('assets/trees.webp')]);
const P = info.plan, XR = (i) => P.X0 + i * (P.BX + P.RD), YR = (j) => P.Y0 + j * (P.BY + P.RD), W2 = -P.X0, H2 = -P.Y0;
ground.flipY = false; ground.colorSpace = THREE.NoColorSpace; ground.needsUpdate = true; S.uGround.value = ground; S.uRect.value.set(P.OX, P.OY, P.GW, P.GH);

// ---------- Sky ----------
const skyU = { sunD: S.uSunD, sunC: S.uSunC, top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, night: S.uNight, time: S.uTime, noise: { value: null } };
{ const n = 128, d = new Uint8Array(n * n * 4), g = [4, 8, 16, 32, 64].map((f) => Float32Array.from({ length: f * f }, Math.random)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; g.forEach((q, o) => { const f = 4 << o, u = (x / n) * f, w = (y / n) * f, i = Math.floor(u), j = Math.floor(w); let a = u - i, b = w - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const G = (p, r) => q[(r % f) * f + (p % f)]; v += ((G(i, j) * (1 - a) + G(i + 1, j) * a) * (1 - b) + (G(i, j + 1) * (1 - a) + G(i + 1, j + 1) * a) * b) * 0.5 ** (o + 1); }); d.fill(v * 255, (y * n + x) * 4, (y * n + x) * 4 + 4); } const x = new THREE.DataTexture(d, n, n); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter; x.generateMipmaps = true; x.needsUpdate = true; skyU.noise.value = x; }
const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: skyU,
  vertexShader: 'varying vec3 d; void main(){ d = normalize(position); vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
  fragmentShader: `varying vec3 d; uniform vec3 sunD, sunC, top, low; uniform float night, time; uniform sampler2D noise;
    void main(){ vec3 n = normalize(d); float h = max(n.y, 0.0), s = max(dot(n, sunD), 0.0); vec3 c = mix(low, top, pow(h, 0.45)); c += sunC * (pow(s, 5.0) * 0.045 * (1.0 - h * 0.6) + pow(s, 60.0) * 0.12) + sunC * 40.0 * smoothstep(0.99985, 0.99996, s) * step(-0.02, n.y);
      vec2 uv = n.xz / (n.y + 0.16) * 0.10; float k = texture2D(noise, uv + time * 0.0007).r * 0.62 + texture2D(noise, uv * 3.3 - time * 0.0011).r * 0.38; float cl = smoothstep(0.50, 0.74, k) * smoothstep(0.0, 0.22, n.y); float ed = smoothstep(0.50, 0.60, k) - smoothstep(0.62, 0.80, k); c = mix(c, low * 0.62 + sunC * (0.06 + 0.16 * pow(s, 3.0) + 0.10 * ed), cl * 0.72);
      vec2 g = n.xz / (n.y + 0.4) * 80.0, id = floor(g); float r = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5); c += night * step(0.985, r) * smoothstep(0.4, 0.0, length(fract(g) - 0.5)) * smoothstep(0.05, 0.5, n.y) * 0.5 * (1.0 - cl); if (n.y < 0.0) c = mix(low, low * 0.6, min(1.0, -n.y * 4.0)); gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` })); sky.frustumCulled = false; sky.renderOrder = -5; scene.add(sky);
const envScene = new THREE.Scene(); envScene.add(sky.clone()); const pmrem = new THREE.PMREMGenerator(renderer); let env = null;

// ---------- Materials and models ----------
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true, ...o });
const mats = { plaster: city(std(plaster)), conc: city(std(conc)), brick: city(std(brick)), pave: city(std(pave)), grass: city(std(grass)), metal: city(std({ roughness: 0.42 })), shutter: city(std({ roughness: 0.5 })), cloth: city(std({ roughness: 0.9, side: THREE.DoubleSide })), paint: city(std({ roughness: 0.16 })), bark: city(std({ color: '#5c4a38' })),
  sign: city(std({ map: sign, roughness: 0.5 }), 'sign'), lamp: city(std({ roughness: 0.4 }), 'lamp'), leaf: city(std({ roughness: 0.6, side: THREE.DoubleSide }), 'leaf'), glass: city(std({ roughness: 0.05, map: plaster.map.clone() }), 'glass') };
mats.glass.map.repeat.setScalar(1);
const parts = {}, V0 = new THREE.Vector3(); model.scene.updateMatrixWorld(true);
model.scene.traverse((o) => { if (!o.isMesh) return; const m = o.material.name, name = o.name.replace(new RegExp(`__${m}$`), ''); const g = o.geometry.clone(), q = g.attributes.position, f = new Float32Array(q.count * 3); for (let i = 0; i < q.count; i++) V0.fromBufferAttribute(q, i).applyMatrix4(o.matrixWorld).toArray(f, i * 3); g.setAttribute('position', new THREE.BufferAttribute(f, 3)); g.boundingSphere = g.boundingBox = null; (parts[name] ??= []).push({ g, m: mats[m], kind: m }); });
const add = (name, group) => parts[name].forEach(({ g, m }) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; group.add(o); return o; });
const fixed = new THREE.Group(); world.add(fixed); add('static', fixed); add('lawn', fixed);

const M4 = new THREE.Matrix4(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1), COL = new THREE.Color();
class Pool {
  constructor(name, max, { shadow = true } = {}) { this.meshes = parts[name].map(({ g, m, kind }) => { const o = new THREE.InstancedMesh(g, m, max); o.count = 0; o.castShadow = shadow && kind !== 'glass'; o.receiveShadow = true; o.frustumCulled = false; o.userData.kind = kind; if (['plaster', 'paint', 'leaf', 'conc'].includes(kind)) { o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3); } world.add(o); return o; }); this.n = 0; }
  begin() { this.n = 0; }
  put(m, c) { for (const o of this.meshes) { o.setMatrixAt(this.n, m); if (c && o.instanceColor && o.userData.kind !== 'conc') o.setColorAt(this.n, c); } this.n++; }
  end() { for (const o of this.meshes) { o.count = this.n; o.visible = this.n > 0; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; } }
}
const TREES = ['tree_a', 'tree_b', 'tree_c', 'palm'], CARD = [9.6, 7.6, 11.4, 11.0];
const placed = [], pools = {};
for (const [name, list] of Object.entries(info.inst)) {
  const b = Boolean(parts[`${name}__1`]), kind = b ? 'building' : TREES.includes(name) ? 'tree' : 'prop';
  if (b) { pools[`${name}__1`] = new Pool(`${name}__1`, list.length); pools[`${name}__0`] = new Pool(`${name}__0`, list.length); } else pools[name] = new Pool(name, list.length, { shadow: name !== 'signal' });
  for (const [x, y, z, a, s, r, g, bl] of list) placed.push({ name, kind, x, z, y, a, s, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, a), new THREE.Vector3(s, s, s)), c: new THREE.Color(r, g, bl) });
}
// Distant trees are painted cards; two crossed planes each.
cardTex.colorSpace = THREE.SRGBColorSpace; cardTex.anisotropy = 4;
const cardGeo = new THREE.BufferGeometry(); { const p = [], u = [], n = []; for (const a of [0, Math.PI / 2]) { const c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5; for (const [i, j] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { p.push(i * c, j - 0.03, i * s); u.push((i + 1) / 2, j); n.push(0, 1, 0); } } cardGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); cardGeo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); cardGeo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); }
const nTree = placed.filter((o) => o.kind === 'tree').length, cell = new THREE.InstancedBufferAttribute(new Float32Array(nTree), 1);
const cards = new THREE.InstancedMesh(cardGeo, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...S, map: { value: cardTex } }, vertexShader: 'attribute float cell; uniform mat4 uRoot; varying vec2 vUv; varying vec3 vCp; void main(){ vUv = vec2((uv.x + cell) / 4.0, uv.y); vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vCp = (uRoot * w).xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform sampler2D map, uGround; uniform vec4 uRect; uniform vec3 uSky, uSunC, uSunD, uHaze, uEye, uLampC; uniform float uHazeD, uNight; varying vec2 vUv; varying vec3 vCp; void main(){ vec4 c = texture2D(map, vUv); if (c.a < 0.45) discard; vec2 g = texture2D(uGround, vec2((vCp.x - uRect.x) / uRect.z, (-vCp.z - uRect.y) / uRect.w)).rg; vec3 k = c.rgb * (uSky * (0.4 + 0.6 * g.r) + uSunC * 0.16 * max(uSunD.y + 0.15, 0.0) + uLampC * g.g * uNight * 0.5); vec3 hv = vCp - uEye; float hd = length(hv); k = mix(k, uHaze + uSunC * 0.10 * pow(max(dot(hv / hd, uSunD), 0.0), 6.0), 1.0 - exp(-hd * uHazeD)); gl_FragColor = vec4(k, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }` }), nTree); cardGeo.setAttribute('cell', cell); cards.frustumCulled = false; world.add(cards);

// Ground, the outer city and the river
const gmat = city(std({ map: asphalt.map, normalMap: asphalt.normalMap, normalScale: new THREE.Vector2(0.8, -0.8), roughnessMap: asphalt.roughnessMap, vertexColors: false }), 'road');
const big = 900, strip = (x0, x1) => { const g = new THREE.PlaneGeometry(x1 - x0, big * 2, 1, 1).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, 0), uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 3.6, p.getZ(i) / 3.6); const m = new THREE.Mesh(g, gmat); m.receiveShadow = true; fixed.add(m); return m; };
const land = [strip(-big, P.rx0), strip(P.rx1, big)];
const outer = new THREE.Group(); world.add(outer);
{ const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), list = [], pal = ['#d9ceb6', '#c9a58f', '#a9b8b4', '#d6d3cb', '#b8a98a', '#9aa7b3', '#c7b9a0'], rnd = (() => { let s = 91; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  for (let i = -9; i < 14; i++) for (let j = -10; j < 14; j++) { if (i >= 0 && i < P.NX && j >= 0 && j < P.NY) continue; const bx = XR(i) + P.RD, by = YR(j) + P.RD; if (bx + P.BX > P.rx0 && bx < P.rx1) continue; const d = Math.max(i < 0 ? -i : i - P.NX + 1, j < 0 ? -j : j - P.NY + 1), tall = d > 3 && d < 8 ? 1 : 0; if (rnd() < 0.10) continue; for (const [u, v] of [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]) { if (rnd() < 0.12) continue; const w = 13 + rnd() * 4, dp = 13 + rnd() * 5, h = 8 + rnd() * 14 + (rnd() < 0.14 ? rnd() * 40 * tall : 0); list.push([bx + 9.5 + u * 19, -(by + 11 + v * 23), w, h, dp, pal[Math.floor(rnd() * 7)]]); } }
  const m = new THREE.InstancedMesh(g, city(std({ vertexColors: false, roughness: 0.85 }), 'outskirts'), list.length); list.forEach(([x, z, w, h, d, c], i) => { m.setMatrixAt(i, M4.makeScale(w, h, d).setPosition(x, 0, z)); m.setColorAt(i, COL.set(c).multiplyScalar(0.8)); }); m.receiveShadow = true; m.frustumCulled = false; outer.add(m); }
const riverM = new THREE.ShaderMaterial({ uniforms: { ...S, noise: skyU.noise, top: skyU.top, low: skyU.low }, vertexShader: 'uniform mat4 uRoot; varying vec3 vCp; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vCp = (uRoot * w).xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform sampler2D noise; uniform vec3 top, low, uSunD, uSunC, uEye, uHaze; uniform float uTime, uHazeD, uNight; varying vec3 vCp; float n(vec2 p){ return texture2D(noise, p).r; }
    void main(){ vec2 p = vCp.xz * 0.045, e = vec2(0.012, 0.0); vec2 a = p + uTime * vec2(0.004, 0.018), b = p * 2.7 + uTime * vec2(-0.010, 0.030); vec2 g = vec2(n(a + e) - n(a - e), n(a + e.yx) - n(a - e.yx)) + 0.7 * vec2(n(b + e) - n(b - e), n(b + e.yx) - n(b - e.yx)); vec3 v = uEye - vCp; float D = length(v); v /= D; vec3 N = normalize(vec3(-g.x, 1.6 + D * 0.012, -g.y)); float F = 0.03 + 0.97 * pow(1.0 - max(dot(N, v), 0.0), 5.0); vec3 R = reflect(-v, N); R.y = abs(R.y); vec3 s = mix(low, top, pow(R.y, 0.45)); s += uSunC * (pow(max(dot(R, uSunD), 0.0), 220.0) * 3.0 + pow(max(dot(R, uSunD), 0.0), 8.0) * 0.05); s += vec3(1.0, 0.6, 0.28) * uNight * smoothstep(0.35, 0.0, R.y) * (0.10 + 0.8 * pow(n(vec2(vCp.x * 0.10, vCp.z * 0.004)), 4.0)); vec3 c = mix(low * vec3(0.10, 0.17, 0.14) + 0.004, s, F); c = mix(c, uHaze, 1.0 - exp(-D * uHazeD * 0.8)); gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
const river = new THREE.Mesh(new THREE.PlaneGeometry(P.BX, big * 2, 1, 1).rotateX(-Math.PI / 2), riverM); river.position.set((P.rx0 + P.rx1) / 2, P.WZ, 0); world.add(river);
for (const s of [-1, 1]) for (const e of [-1, 1]) { const L = big - H2, w = new THREE.Mesh(new THREE.PlaneGeometry(L, 4.2), city(std({ ...conc, vertexColors: false, map: null, color: '#8d877a', normalMap: null, roughnessMap: null }))); w.rotation.y = s * Math.PI / 2; w.position.set(s > 0 ? P.rx0 : P.rx1, -2.1, e * (H2 + L / 2)); outer.add(w); }

// ---------- Traffic, on the left ----------
const LANES = [], CAR = { suv: 4.2, hatch: 3.8, auto: 2.7, bus: 11 }, PAINT = ['#e9e9e6', '#e9e9e6', '#b9bcbe', '#2b2f33', '#7d1712', '#1d3a5e', '#8a8f86', '#c9b98f'].map((c) => new THREE.Color(c));
const EXT = 90;
for (let j = 0; j <= P.NY; j++) for (const q of [0.13, 0.37, 0.63, 0.87]) LANES.push({ h: true, at: YR(j) + P.RD * q, dir: q > 0.5 ? 1 : -1, L: W2 + EXT, cars: [], stops: Array.from({ length: P.NX + 1 }, (_, i) => XR(i)) });
for (let i = 0; i <= P.NX; i++) for (const q of [0.13, 0.37, 0.63, 0.87]) LANES.push({ h: false, at: XR(i) + P.RD * q, dir: q < 0.5 ? 1 : -1, L: H2 + EXT, cars: [], stops: Array.from({ length: P.NY + 1 }, (_, j) => YR(j)) });
{ const N = low ? 80 : 150; for (let k = 0; k < N; k++) { const l = LANES[Math.floor(Math.random() * LANES.length)], r = Math.random(), type = r < 0.32 ? 'hatch' : r < 0.62 ? 'suv' : r < 0.92 ? 'auto' : 'bus', p = (Math.random() * 2 - 1) * l.L; if (l.cars.some((c) => Math.abs(c.p - p) < 14)) continue; l.cars.push({ type, p, v: 0, max: type === 'auto' ? 8 : type === 'bus' ? 8.5 : 10 + Math.random() * 3, c: PAINT[Math.floor(Math.random() * 8)].clone(), len: CAR[type] }); } }
for (const k of Object.keys(CAR)) pools[k] = new Pool(k, 160);
const pool3 = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { night: S.uNight }, vertexShader: 'varying vec2 u; void main(){ u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 u; void main(){ vec2 q = max(abs(u) - vec2(0.55, 0.62), 0.0) / vec2(0.45, 0.38); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * smoothstep(1.0, 0.0, length(q))); }' }), 200); pool3.frustumCulled = false; pool3.renderOrder = 1; world.add(pool3);
const beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { night: S.uNight }, vertexShader: 'varying vec2 u; void main(){ u = vec2(position.x, position.z * 2.0); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float night; varying vec2 u; void main(){ float w = 0.25 + 0.75 * u.x; float a = smoothstep(1.0, 0.0, abs(u.y) / w) * smoothstep(0.0, 0.10, u.x) * pow(max(1.0 - u.x, 0.0), 1.6); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * a * night * 1.5, 1.0); }' }), 200); beams.frustumCulled = false; beams.renderOrder = 2; world.add(beams);
const sigs = info.inst.signal ?? [], sigGeo = new THREE.BufferGeometry(), sigC = new Float32Array(sigs.length * 3), sigP = []; for (const [x, , z, a] of sigs) { V.set(0.2, 5.40, 4.3).applyAxisAngle(UP, a); sigP.push(x + V.x, V.y, z + V.z); } sigGeo.setAttribute('position', new THREE.Float32BufferAttribute(sigP, 3)); sigGeo.setAttribute('color', new THREE.BufferAttribute(sigC, 3)); const sigPts = new THREE.Points(sigGeo, new THREE.PointsMaterial({ size: 0.42, vertexColors: true, toneMapped: false })); world.add(sigPts);
const phase = (time) => { const k = time % 26; return k < 11 ? 'h' : k < 13 ? '' : k < 24 ? 'v' : ''; };
const train = [new THREE.Group(), new THREE.Group()]; train.forEach((g, i) => { add('train', g); g.userData = { p: i * 220 - 120, wait: 0 }; world.add(g); });
function traffic(dt, time, eye) {
  const go = phase(time); for (const k of Object.keys(CAR)) pools[k].begin(); let n = 0, nb = 0;
  for (const l of LANES) {
    l.cars.sort((a, b) => (b.p - a.p) * l.dir);
    l.cars.forEach((c, i) => {
      const ahead = i ? l.cars[i - 1] : null; let gap = ahead ? (ahead.p - c.p) * l.dir - (ahead.len + c.len) / 2 - 2.2 : 99;
      for (const s of l.stops) { const line = l.dir > 0 ? s - 2.2 : s + P.RD + 2.2, d = (line - c.p) * l.dir - c.len / 2; if (d > -0.8 && go !== (l.h ? 'h' : 'v')) gap = Math.min(gap, d); }
      if (mode === 'drive' || mode === 'walk') { const px = mode === 'drive' ? car.x : walker.pos.x, pz = mode === 'drive' ? car.z : walker.pos.z, a = l.h ? px : -pz, off = Math.abs((l.h ? -pz : px) - l.at), d = (a - c.p) * l.dir - c.len / 2 - 2.6; if (off < 1.9 && d > -2 && d < 30) gap = Math.min(gap, d); }
      const want = Math.min(c.max, Math.max(0, gap) * 0.9); c.v += THREE.MathUtils.clamp(want - c.v, -9 * dt, 2.6 * dt); if (gap < 0.3) c.v = 0; c.p += c.v * l.dir * dt; if (c.p * l.dir > l.L) { c.p = -l.L * l.dir; }
      const x = l.h ? c.p : l.at, z = l.h ? -l.at : -c.p, a = l.h ? (l.dir > 0 ? 0 : Math.PI) : (l.dir > 0 ? Math.PI / 2 : -Math.PI / 2); if (l.h ? false : false) return;
      if (mode === 'table' && (Math.abs(x) > W2 + 4 - c.len / 2 || Math.abs(z) > H2 + 4 - c.len / 2)) return; Q.setFromAxisAngle(UP, a); M4.compose(V.set(x, 0, z), Q, ONE); if (Math.hypot(x - eye.x, z - eye.z) < (low ? 190 : 420)) pools[c.type].put(M4, c.type === 'auto' ? null : c.c);
      const w = c.type === 'bus' ? 2.5 : c.type === 'auto' ? 1.3 : 1.8; pool3.setMatrixAt(n++, M4.compose(V.set(x, 0.022, z), Q, V2.set(c.len * 1.25, 1, w * 1.45)));
      V2.set(1, 0, 0).applyQuaternion(Q); beams.setMatrixAt(nb++, M4.compose(V.set(x + V2.x * c.len * 0.5, 0.05, z + V2.z * c.len * 0.5), Q, ONE.clone().set(13, 1, 6)));
    });
  }
  for (const k of Object.keys(CAR)) pools[k].end();
  if (hero.visible) { Q.setFromAxisAngle(UP, car.a); pool3.setMatrixAt(n++, M4.compose(V.set(car.x, 0.024, car.z), Q, V2.set(5.2, 1, 2.6))); V2.set(1, 0, 0).applyQuaternion(Q); beams.setMatrixAt(nb++, M4.compose(V.set(car.x + V2.x * 2, 0.06, car.z + V2.z * 2), Q, ONE.clone().set(20, 1, 8))); }
  pool3.count = n; pool3.instanceMatrix.needsUpdate = true; beams.count = nb; beams.instanceMatrix.needsUpdate = true; beams.visible = S.uNight.value > 0.05;
  sigs.forEach((s, i) => { const g = go === (i % 2 ? 'h' : 'h'), y = go === ''; sigC.set(y ? [3, 1.6, 0.1] : g ? [0.1, 3, 0.9] : [3.4, 0.2, 0.1], i * 3); }); sigGeo.attributes.color.needsUpdate = true;
  train.forEach((g, i) => { const u = g.userData, dir = i ? -1 : 1, stop = XR(1) + P.RD + P.BX / 2; if (u.wait > 0) u.wait -= dt; else { const d = (stop - u.p) * dir, sp = d > 0 && d < 90 ? Math.max(1.2, d * 0.24) : d <= 0 && d > -70 ? Math.min(20, 2 - d * 0.35) : 20; u.p += dir * sp * dt; if (d > 0 && d < 0.6) { u.p = stop + dir * 0.01; u.wait = 7; } if (u.p * dir > W2 + 130) u.p = -(W2 + 130) * dir; } g.visible = mode !== 'table' || Math.abs(u.p) < W2 - 22; g.position.set(u.p, P.MZ + 0.42, -(P.MY + (i ? 2.1 : -2.1))); });
}

// ---------- The visitor's own car ----------
const hero = new THREE.Group(), wheels = []; { const paint = mats.paint.clone(); paint.color = new THREE.Color('#9c1c12'); city(paint); parts.suv_body.forEach(({ g, m, kind }) => { const o = new THREE.Mesh(g, kind === 'paint' ? paint : m); o.castShadow = o.receiveShadow = true; hero.add(o); }); for (const [x, s] of [[1.28, 1], [1.28, -1], [-1.30, 1], [-1.30, -1]]) { const st = new THREE.Group(), w = new THREE.Group(); parts.suv_wheel.forEach(({ g, m }) => { const o = new THREE.Mesh(g, m); o.castShadow = true; w.add(o); }); const flip = new THREE.Group(); flip.add(w); flip.rotation.y = s > 0 ? 0 : Math.PI; st.add(flip); st.position.set(x, 0.345, -s * 0.79); hero.add(st); wheels.push({ st, w, s, front: x > 0 }); } }
hero.visible = false; world.add(hero);
const car = { x: 0, z: 0, a: 0, v: 0, steer: 0, roll: 0, spin: 0 };
const inBlock = (x, y, m) => { for (let i = 0; i < P.NX; i++) { const bx = XR(i) + P.RD; if (x > bx - m && x < bx + P.BX + m) for (let j = 0; j < P.NY; j++) { const by = YR(j) + P.RD; if (y > by - m && y < by + P.BY + m) return true; } } return false; };
const carFree = (x, z) => !inBlock(x, -z, 0.85) && Math.abs(x) < W2 - 0.8 && Math.abs(z) < H2 - 0.8;
function drive(dt) {
  const k = walker.keys, up = k.has('ArrowUp') || k.has('KeyW'), dn = k.has('ArrowDown') || k.has('KeyS'), l = k.has('ArrowLeft') || k.has('KeyA'), r = k.has('ArrowRight') || k.has('KeyD');
  let acc = up ? 6.2 * (1 - Math.max(0, car.v) / 25) : 0; if (dn) acc = car.v > 0.4 ? -13 : -3.2 * (1 + Math.min(0, car.v) / 6); acc -= car.v * 0.12 + Math.sign(car.v) * (up || dn ? 0 : 0.8); if (k.has('Space')) acc = -Math.sign(car.v) * 15; car.v += acc * dt; if (!up && !dn && Math.abs(car.v) < 0.12) car.v = 0;
  const lim = 0.58 / (1 + Math.abs(car.v) * 0.075), to = ((l ? 1 : 0) - (r ? 1 : 0)) * lim; car.steer += (to - car.steer) * (1 - Math.exp(-dt * 6)); const w = (car.v / 2.58) * Math.tan(car.steer); car.a += w * dt;
  const nx = car.x + Math.cos(car.a) * car.v * dt, nz = car.z - Math.sin(car.a) * car.v * dt, f = (x, z) => carFree(x, z) && carFree(x + Math.cos(car.a) * 1.7, z - Math.sin(car.a) * 1.7) && carFree(x - Math.cos(car.a) * 1.6, z + Math.sin(car.a) * 1.6) && !hitCar(x, z);
  if (f(nx, nz)) { car.x = nx; car.z = nz; } else if (f(nx, car.z)) { car.x = nx; car.v *= 0.94; } else if (f(car.x, nz)) { car.z = nz; car.v *= 0.94; } else car.v *= -0.25;
  car.roll += (w * car.v * 0.0065 - car.roll) * Math.min(1, dt * 6); car.pitch = (car.pitch ?? 0) + (THREE.MathUtils.clamp(-acc * 0.0032, -0.03, 0.04) - (car.pitch ?? 0)) * Math.min(1, dt * 5); car.spin -= (car.v * dt) / 0.345;
}
const hitCar = (x, z) => LANES.some((l) => { const a = l.h ? x : -z, o = (l.h ? -z : x) - l.at; return Math.abs(o) < 1.75 && l.cars.some((c) => Math.abs(c.p - a) < c.len / 2 + 1.6); });
function poseCar() { hero.position.set(car.x, 0, car.z); hero.rotation.set(car.roll, car.a, car.pitch ?? 0, 'YXZ'); wheels.forEach(({ st, w, s, front }) => { st.rotation.y = front ? car.steer : 0; w.rotation.z = car.spin * s; }); }

// ---------- Walking ----------
const solids = placed.filter((o) => P.sizes[o.name]).map((o) => { const [w, d] = P.sizes[o.name], extra = o.name.startsWith('tow') ? 1.7 : 0; return [o.x - w / 2 - extra - 0.35, o.x + w / 2 + extra + 0.35, o.z - d / 2 - extra - 0.35, o.z + d / 2 + extra + 0.35]; });
const height = (x, z) => { const y = -z; if (x > P.rx0 && x < P.rx1) { for (let j = 0; j <= P.NY; j++) if (y > YR(j) && y < YR(j) + P.RD) return 0; const d = Math.min(x - P.rx0, P.rx1 - x); return d < 6 ? 0.15 : 0.15 - 0.32 * Math.ceil((d - 6) / 0.55); } return inBlock(x, y, 0) ? 0.15 : 0; };
const free = (x, z) => { if (Math.abs(x) > W2 + 4 || Math.abs(z) > H2 + 4) return false; if (x > P.rx0 && x < P.rx1) { const y = -z; let bridge = false; for (let j = 0; j <= P.NY; j++) if (y > YR(j) + 0.6 && y < YR(j) + P.RD - 0.6) bridge = true; if (!bridge && Math.min(x - P.rx0, P.rx1 - x) > 11) return false; } return !solids.some(([a, b, c, d]) => x > a && x < b && z > c && z < d); };
const walker = new Walker(canvas, { speed: 2.3, ground: height, block: (n, p) => (free(n.x, n.z) ? n : free(n.x, p.z) ? (n.z = p.z, n) : free(p.x, n.z) ? (n.x = p.x, n) : p.clone()) });
walker.onStick = (s) => { const k = $('stick'); k.hidden = !s; if (s) { k.style.left = `${s.x}px`; k.style.top = `${s.y}px`; k.firstElementChild.style.transform = `translate(${s.dx * 40}px, ${s.dy * 40}px)`; } };
document.querySelectorAll('.pad button').forEach((b) => { const k = b.dataset.k; b.addEventListener('pointerdown', (e) => { e.preventDefault(); walker.keys.add(k); b.setPointerCapture(e.pointerId); }); for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => walker.keys.delete(k)); });

// ---------- Light through the day ----------
let hour = 16.6, hourTo = 16.6, sunAt = -1, shadowKey = '';
const sun = new THREE.DirectionalLight('#fff', 4); sun.castShadow = true; sun.shadow.mapSize.setScalar(low ? 2048 : 4096); scene.add(sun, sun.target);
const c = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k), ramp = (h, keys) => { let i = 0; while (i < keys.length - 2 && h > keys[i + 1][0]) i++; const [h0, a] = keys[i], [h1, b] = keys[i + 1]; return c(a, b, THREE.MathUtils.clamp((h - h0) / (h1 - h0), 0, 1)); };
function applyHour() {
  const h = hour, a = ((h - 6) / 12.6) * Math.PI, el = Math.sin(a), up = el > -0.04, night = THREE.MathUtils.smoothstep(h, 17.9, 19.0) + 1 - THREE.MathUtils.smoothstep(h, 5.4, 6.5); S.uNight.value = Math.min(1, night); S.uHour.value = h;
  if (up) S.uSunD.value.set(Math.cos(a) * 0.80, Math.max(el, 0.035) * 0.95, 0.56).normalize(); else S.uSunD.value.set(0.45, 0.72, -0.4).normalize();
  const day = THREE.MathUtils.smoothstep(el, -0.02, 0.28), dusk = Math.exp(-(((h - 18.45) / 0.75) ** 2)) + Math.exp(-(((h - 5.9) / 0.6) ** 2)); S.uSunC.value.copy(ramp(el, [[-0.05, '#ff8a58'], [0.06, '#ffa46a'], [0.25, '#ffc58c'], [0.6, '#fff0dc'], [1, '#fff6ea']])).multiplyScalar(up ? 0.6 + 5.8 * day : 0.12); if (!up) S.uSunC.value.set(0.17, 0.19, 0.25);
  skyU.top.value.copy(ramp(h, [[4.5, '#050a18'], [6, '#2a4a78'], [7.5, '#3f78b8'], [13, '#2f6cb8'], [16.8, '#3a72b0'], [18.3, '#2a3f70'], [19.4, '#0a1226'], [24, '#040816']])); skyU.low.value.copy(ramp(h, [[4.5, '#0c1424'], [6, '#e8956a'], [7.5, '#e9d3b8'], [13, '#cfe0ea'], [16.8, '#dfd6c8'], [18.3, '#d3a08e'], [19.4, '#2a2a44'], [24, '#2b2730']]));
  S.uTop.value.copy(skyU.top.value); S.uSky.value.copy(skyU.top.value).lerp(skyU.low.value, 0.45 - 0.17 * day).multiplyScalar(0.62 * day + 1.02).multiplyScalar(up ? 1 : 0.62 + 0.4 * dusk); { const g = (S.uSky.value.r + S.uSky.value.g + S.uSky.value.b) / 3; S.uSky.value.lerp(COL.setRGB(g, g, g * 1.12), Math.min(0.6, 0.45 * dusk + 0.40 * S.uNight.value)).multiplyScalar(1 + 1.5 * dusk + 1.7 * S.uNight.value); } S.uBounce.value.copy(S.uSunC.value).multiplyScalar(0.12); S.uHaze.value.copy(skyU.low.value).multiplyScalar(0.80).lerp(skyU.top.value, 0.12 + 0.34 * day).multiplyScalar(1 - 0.12 * day); S.uHazeD.value = 0.00048 + 0.0006 * (1 - day);
  sun.color.copy(S.uSunC.value).multiplyScalar(1 / Math.max(S.uSunC.value.r, 0.01)); sun.intensity = S.uSunC.value.r * (up ? 1.05 : 1.4);
  const s = cine.settings; s.exposure = 1.10 + 0.75 * S.uNight.value + 0.25 * dusk; s.fogDensity = 0.0007 + 0.0007 * (1 - day); cine.mVol.uniforms.sunCol.value.copy(S.uSunC.value).multiplyScalar(up ? 0.24 : 0.2); s.ambientScatter.copy(skyU.low.value).multiplyScalar(0.07 - 0.045 * day); s.bloom = 0.045 + 0.05 * S.uNight.value; s.threshold = 1.15; s.shadowTint.set(0.95, 1.0, 1.07); s.lightTint.set(1.05, 1.0, 0.94); s.contrast = 1.12;
  $('clock').textContent = `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
}
function shadows(eye, wide) {
  const k = world.scale.x, r = (wide ? 250 : low ? 75 : 105), step = wide ? 60 : 14, cx = Math.round(eye.x / step) * step, cz = Math.round(eye.z / step) * step, key = `${cx},${cz},${r},${Math.round(hour * 12)},${k}`; if (key === shadowKey) return; shadowKey = key;
  const d = V.copy(S.uSunD.value).applyQuaternion(world.quaternion), tgt = V2.set(cx, 0, cz).multiplyScalar(k).applyQuaternion(world.quaternion).add(world.position); sun.target.position.copy(tgt); sun.position.copy(tgt).addScaledVector(d, 420 * k); Object.assign(sun.shadow.camera, { left: -r * k, right: r * k, top: r * k, bottom: -r * k, near: 5 * k, far: 900 * k }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.normalBias = (wide ? 0.32 : 0.10) * k; sun.shadow.bias = -0.0004; sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true; followShadow(sun, world, true);
  if (!renderer.xr.isPresenting && !view.on) cine.bakeSun(scene, S.uSunD.value, new THREE.Vector3(cx, 10, cz), wide ? 260 : 130, 1024, [sky, outer, cards, river, pool3, beams, sigPts]);
}
function freshSky() { if (Math.abs(sunAt - hour) < 0.25) return; sunAt = hour; env?.dispose(); env = pmrem.fromScene(envScene, 0.02, 1, 3000); scene.environment = env.texture; }

// ---------- Detail by distance ----------
let lodAt = 0;
function lod(eye, wide) {
  for (const p of Object.values(pools)) if (!(p === pools.suv || p === pools.hatch || p === pools.auto || p === pools.bus)) p.begin();
  let n = 0; const near = low ? 42 : 95, treeR = low ? 22 : 48, propR = wide ? 140 : 120;
  for (const o of placed) { const d = Math.hypot(o.x - eye.x, o.z - eye.z), dy = Math.max(0, eye.y - 20), D = Math.hypot(d, dy);
    if (o.kind === 'building') pools[`${o.name}__${D < near ? 1 : 0}`].put(o.m, o.c);
    else if (o.kind === 'tree') { if (D < treeR) pools[o.name].put(o.m, null); else { const k = TREES.indexOf(o.name), s = CARD[k] * o.s; cell.setX(n, k); cards.setMatrixAt(n++, M4.compose(V.set(o.x, o.y, o.z), Q.setFromAxisAngle(UP, o.a), V2.set(s, s, s))); } }
    else if (D < (o.name === 'lamp' ? 260 : propR)) pools[o.name].put(o.m, null); }
  for (const p of Object.values(pools)) if (!(p === pools.suv || p === pools.hatch || p === pools.auto || p === pools.bus)) p.end();
  cards.count = n; cards.instanceMatrix.needsUpdate = true; cell.needsUpdate = true;
}

// ---------- Aerial view, places, map ----------
const orbit = new OrbitControls(camera, canvas); orbit.enabled = false; orbit.enableDamping = true; orbit.maxPolarAngle = 1.42; orbit.minDistance = 30; orbit.maxDistance = 420; orbit.zoomToCursor = true;
const cxB = (i) => XR(i) + P.RD + P.BX / 2, cyB = (j) => YR(j) + P.RD + P.BY / 2;
const PLACES = [
  { en: 'Bazaar street', hi: 'बाज़ार', at: [cxB(1) - 24.5, -(YR(3) + P.RD + 1.9)], yaw: -2.25, pitch: 0.12 }, { en: 'Metro station', hi: 'मेट्रो स्टेशन', at: [XR(1) + P.RD + 4, -(YR(2) - 1.6)], yaw: -0.85, pitch: 0.16 }, { en: 'Civic hall', hi: 'नगर भवन', at: [cxB(2) + 7, -(YR(1) - 1.4)], yaw: 0.2, pitch: 0.12 },
  { en: 'Riverfront', hi: 'नदी किनारा', at: [P.rx0 + 4.4, -(YR(1) + P.RD + 6)], yaw: -0.9 }, { en: 'Business towers', hi: 'टावर', at: [cxB(1) + 24, -(YR(1) - 1.6)], yaw: 0.62, pitch: 0.38 }, { en: 'Park', hi: 'पार्क', at: [cxB(0), -(YR(3) + P.RD + 12)], yaw: 0 },
];
let mode = 'film', dest = null, fly = null;
const setMode = (m) => {
  mode = m; walker.enabled = m === 'walk'; orbit.enabled = m === 'air'; document.body.classList.toggle('film', m === 'film'); document.body.classList.toggle('driving', m === 'drive'); hero.visible = m === 'drive'; cine.settings.fade = 0; cine.settings.aperture = 0; walker.keys.clear();
  $('speed').hidden = m !== 'drive'; $('padl').hidden = $('padr').hidden = !(phone && m === 'drive'); $('places').hidden = m === 'film'; $('map').hidden = m === 'film' || m === 'air'; camera.fov = m === 'air' ? 38 : camera.aspect < 1 ? 74 : 60; camera.updateProjectionMatrix(); shadowKey = ''; lodAt = 0; ui(); canvas.focus({ preventScroll: true });
};
const startWalk = (p = PLACES[0]) => { walker.place(p.at[0], p.at[1], p.yaw, p.pitch ?? 0.04); setMode('walk'); };
const startDrive = (x = XR(1) + P.RD + 6, z = -(YR(1) + P.RD * 0.63), a = 0) => { Object.assign(car, { x, z, a, v: 0, steer: 0 }); chase.set(x - Math.cos(a) * 7, 2.6, z + Math.sin(a) * 7); setMode('drive'); };
const startAir = () => { orbit.target.set(-20, 12, 0); camera.position.set(-150, 118, 205); setMode('air'); orbit.update(); };
function goTo(i) { const p = PLACES[i]; if (mode === 'drive') { dest = dest === p ? null : p; ui(); return; } if (mode === 'air') { const b = new THREE.Vector3(p.at[0], height(...p.at) + 1.65, p.at[1]); fly = { t: 0, a: camera.position.clone(), b, qa: camera.quaternion.clone(), qb: new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch ?? 0.04, p.yaw, 0, 'YXZ')), p }; orbit.enabled = false; return; } startWalk(p); }
const mapC = $('map').getContext('2d'), mapS = Math.min(416 / (W2 * 2), 296 / (H2 * 2)), mx = (x) => 208 + x * mapS, my = (z) => 148 + z * mapS;
function route() { // along the streets to the chosen place
  if (!dest) return null; const near = (v, f, n) => { let b = 0, bd = 1e9; for (let i = 0; i <= n; i++) { const d = Math.abs(f(i) + P.RD / 2 - v); if (d < bd) { bd = d; b = f(i) + P.RD / 2; } } return b; };
  const y0 = near(-car.z, YR, P.NY), x1 = near(dest.at[0], XR, P.NX), y1 = near(-dest.at[1], YR, P.NY), x0 = near(car.x, XR, P.NX), onH = Math.abs(-car.z - y0) < P.RD / 2; const pts = [[car.x, car.z]]; if (onH) pts.push([x1, -y0], [x1, -y1]); else pts.push([x0, -y1]); pts.push([dest.at[0], -y1]); return pts;
}
function drawMap() {
  const g = mapC; g.clearRect(0, 0, 416, 296); g.fillStyle = '#26302bdd'; g.fillRect(0, 0, 416, 296); for (let i = 0; i < P.NX; i++) for (let j = 0; j < P.NY; j++) { g.fillStyle = i === P.RIV ? '#3b6f86' : (i === 0 && j === 3) || (i === 4 && j === 0) ? '#4d6b3c' : '#55605a'; g.fillRect(mx(XR(i) + P.RD), my(-(YR(j) + P.RD + P.BY)), P.BX * mapS, P.BY * mapS); }
  g.strokeStyle = '#d8d2c3'; g.lineWidth = 2; g.setLineDash([7, 4]); g.beginPath(); g.moveTo(0, my(-P.MY)); g.lineTo(416, my(-P.MY)); g.stroke(); g.setLineDash([]);
  const r = mode === 'drive' ? route() : null; if (r) { g.strokeStyle = '#ffd27a'; g.lineWidth = 6; g.lineJoin = 'round'; g.beginPath(); r.forEach(([x, z], i) => (i ? g.lineTo(mx(x), my(z)) : g.moveTo(mx(x), my(z)))); g.stroke(); }
  for (const p of PLACES) { g.fillStyle = p === dest ? '#ffd27a' : '#fff'; g.beginPath(); g.arc(mx(p.at[0]), my(p.at[1]), p === dest ? 8 : 5, 0, 7); g.fill(); }
  const x = mode === 'drive' ? car.x : walker.pos.x, z = mode === 'drive' ? car.z : walker.pos.z, a = mode === 'drive' ? -car.a : -walker.yaw - Math.PI / 2; g.save(); g.translate(mx(x), my(z)); g.rotate(a); g.fillStyle = '#ff5a36'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(14, 0); g.lineTo(-9, 9); g.lineTo(-4, 0); g.lineTo(-9, -9); g.closePath(); g.fill(); g.stroke(); g.restore();
}
$('map').addEventListener('click', (e) => { const r = e.target.getBoundingClientRect(), x = (((e.clientX - r.left) / r.width) * 416 - 208) / mapS, z = (((e.clientY - r.top) / r.height) * 296 - 148) / mapS; if (mode === 'walk') { for (let k = 0; k < 60; k++) { const a = k * 2.4, d = k * 0.5, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (free(px, pz)) { walker.place(px, pz, walker.yaw); break; } } } else if (mode === 'drive') { let b = 0; PLACES.forEach((p, i) => { if (Math.hypot(p.at[0] - x, p.at[1] - z) < Math.hypot(PLACES[b].at[0] - x, PLACES[b].at[1] - z)) b = i; }); dest = PLACES[b]; ui(); } });

// ---------- Film ----------
const B = (x, y, z) => new THREE.Vector3(x, z, -y);
const SHOTS = [
  { d: 9, a: [B(196, -176, 74), B(146, -150, 52)], l: [B(-40, 10, 12), B(-52, 16, 13)], fov: [40, 38], h: [16.5, 17.0], fx: 190, ap: 0.2 },
  { d: 8, a: [B(cxB(1) - 34, YR(3) + 1.4, 1.2), B(cxB(1) - 12, YR(3) + 1.6, 1.5)], l: [B(cxB(1) + 10, YR(3) + 9.5, 4.6), B(cxB(1) + 34, YR(3) + 11, 5.2)], fov: [42, 40], h: [16.4, 16.6], fx: 12, ap: 0.018 },
  { d: 8, a: [B(P.rx0 + 9, YR(1) + P.RD + 8, 0.2), B(P.rx0 + 12, YR(1) + P.RD + 16, -0.6)], l: [B(P.rx0 + 30, YR(2) + 8, 4), B(P.rx0 + 26, YR(2) + 6, 5)], fov: [40, 38], h: [17.9, 18.1], fx: 28, ap: 0.03 },
  { d: 8, chase: true, fov: [50, 46], h: [18.2, 18.5], fx: 7, ap: 0.012 },
  { d: 8, a: [B(XR(1) + 2, YR(1) + 4, 14), B(XR(1) + 8, YR(1) + 7, 34)], l: [B(cxB(1), cyB(1), 34), B(cxB(2), cyB(2), 40)], fov: [48, 44], h: [18.6, 19.6], fx: 60, ap: 0.05 },
  { d: 10, a: [B(150, -165, 66), B(96, -158, 78)], l: [B(0, 0, 18), B(-10, 0, 14)], fov: [36, 36], h: [20.5, 21.5], fx: 170, ap: 0.2 },
];
const film = { on: true, i: 0, t: 0 }, ease = (x) => x * x * (3 - 2 * x), E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), chase = new THREE.Vector3();
function runFilm(dt) {
  const s = SHOTS[film.i]; film.t += dt; const u = Math.min(1, film.t / s.d), e = 0.2 * u + 0.8 * ease(u); hour = hourTo = s.h[0] + (s.h[1] - s.h[0]) * u; hero.visible = Boolean(s.chase);
  if (s.chase) { car.x = XR(1) + P.RD + 6 + film.t * 12; car.z = -(YR(3) + P.RD * 0.63); car.a = 0; car.v = 12; car.steer = 0; car.roll = 0; car.spin -= (12 * dt) / 0.345; E1.set(car.x + 6.4 - 2.6 * e, 0.75 + 0.5 * e, car.z + 4.4 - 1.2 * e); E2.set(car.x + 0.2, 0.75, car.z); } else { E1.lerpVectors(s.a[0], s.a[1], e); E2.lerpVectors(s.l[0], s.l[1], e); }
  camera.position.copy(E1); camera.up.set(0, 1, 0); camera.lookAt(E2); camera.fov = (s.fov[0] + (s.fov[1] - s.fov[0]) * e) * (camera.aspect < 1 ? 1.4 : 1); camera.updateProjectionMatrix(); cine.settings.focus = s.fx; cine.settings.aperture = s.ap; cine.settings.fade = Math.max(1 - film.t / 0.7, 1 - (s.d - film.t) / 0.6, 0);
  if (film.t >= s.d) { film.t = 0; film.i = (film.i + 1) % SHOTS.length; shadowKey = ''; lodAt = 0; }
}

// ---------- Headset and phone AR ----------
const glass = new Glass(0.5, 0.36); glass.visible = false; scene.add(glass);
glass.button(-0.115, -0.045, 0.21, () => t({ en: 'Morning', hi: 'सुबह' }), () => { hourTo = 8; }); glass.button(0.115, -0.045, 0.21, () => t({ en: 'Evening', hi: 'शाम' }), () => { hourTo = 17.6; }); glass.button(-0.115, -0.115, 0.21, () => t({ en: 'Night', hi: 'रात' }), () => { hourTo = 21; }); glass.button(0.115, -0.115, 0.21, () => t(arBig ? { en: 'Smaller', hi: 'छोटा' } : { en: 'Larger', hi: 'बड़ा' }), () => { arBig = !arBig; arScale(); });
let arBig = false; const arScale = (live) => { world.scale.setScalar((arBig ? 1 / 190 : 1 / 480) * (view.on ? view.size : kit.placer.size)); world.updateMatrixWorld(true); if (live !== true) { shadowKey = ''; lodAt = 0; } else followShadow(sun, world); { const k = view.on ? 1 : THREE.MathUtils.clamp(kit.placer.size, 0.4, 1.3); glass.scale.setScalar(Math.min(k, 1)); glass.position.set(arBig ? 1.25 : 0.55, 0.42, -0.2).multiplyScalar(k); } glass.position.applyQuaternion(world.quaternion).add(world.position); glass.quaternion.copy(world.quaternion); if (live !== true) glass.text(t({ en: 'Smart city twin', hi: 'स्मार्ट सिटी' }), t({ en: 'Pinch or tap to change the time of day.', hi: 'दिन का समय बदलने के लिए टैप करें।' })); };
const guide = arGuide($('overlay'), 'table', (drop) => (view.on ? view.place() : kit.placer.place(drop)));
const view = new CameraView({ scene, camera, world, canvas, video: $('cam'), eye: 0.72, pinch: 'size', turn: true, onState: guide, onSize: () => arScale(), onPlaced: () => kit.onPlaced() });
const kit = new XRKit({ renderer, scene, camera, rig, world, height, free, overlay: $('overlay'), targets: () => glass.buttons, onTarget: (o) => { o.userData.act(); glass.buttons.forEach((b) => b.userData.paint()); },
  onStart(m) { mode = m === 'ar' ? 'table' : 'vr'; walker.enabled = orbit.enabled = false; hero.visible = false; document.body.classList.remove('film', 'driving'); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25; if (m === 'ar') { sky.visible = outer.visible = false; land.forEach((o) => { o.visible = false; }); hint(null); } else rig.position.set(PLACES[0].at[0], 0.15, PLACES[0].at[1]); shadowKey = ''; lodAt = 0; },
  onPlaced() { arScale(); glass.visible = true; guide(null); },
  onEnd() { guide(null); sky.visible = outer.visible = true; land.forEach((o) => { o.visible = true; }); glass.visible = false; renderer.toneMapping = THREE.NoToneMapping; resize(); startWalk(); } });
const base = new THREE.Group(), slabM = city(std({ ...asphalt, map: null, normalMap: null, roughnessMap: null, color: '#3a3c3e', vertexColors: false }));
for (const [x0, x1, y0, y1] of [[-W2 - 6, P.rx0, -6, -0.05], [P.rx1, W2 + 6, -6, -0.05], [P.rx0, P.rx1, -6, P.WZ - 0.6]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, H2 * 2 + 12), slabM); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); base.add(m); }
base.visible = false; world.add(base);
kit.placer.onState = guide; kit.placer.onSettle = (live) => arScale(live); kit.placer.fit = (drop, away) => THREE.MathUtils.clamp(away / 1.4, 0.3, 1.2);
const enterView = async () => { try { await view.start(); } catch (err) { console.error(err); view.stop(); guide(null); hint({ en: 'The camera and motion need your permission. Allow them, then try again.', hi: 'कैमरा और मोशन की अनुमति चाहिए। अनुमति देकर फिर कोशिश करें।' }); setTimeout(() => hint(null), 5000); return; } kit.onStart('ar'); };
const leaveView = () => { view.stop(); world.scale.setScalar(1); world.updateMatrixWorld(true); camera.position.set(0, 0, 0); kit.onEnd(); };
canvas.addEventListener('pointerup', (e) => { if (!view.on || view.placing || performance.now() - (view.justPlaced ?? 0) < 350 || view.moved > 14) return; const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera); const h = r.intersectObjects(glass.buttons, false)[0]; if (h) kit.onTarget(h.object); });
const enter = async (m) => { try { await kit.start(m); } catch (err) { console.error(err); hint({ en: 'This did not start. Allow the camera or connect the headset, then try again.', hi: 'शुरू नहीं हुआ। कैमरे की अनुमति दें या हेडसेट जोड़ें, फिर कोशिश करें।' }); setTimeout(() => hint(null), 5000); } };
function hint(e) { $('hint').hidden = !e; if (e) $('hint').textContent = t(e); }
document.querySelectorAll('#overlay button, #overlay input').forEach((el) => el.addEventListener('beforexrselect', (e) => e.preventDefault()));

// ---------- Page ----------
const support = await xrSupport();
PLACES.forEach((p, i) => { const b = document.createElement('button'); b.addEventListener('click', () => goTo(i)); $('places').append(b); });
function ui() {
  [['walk', 'walk'], ['drive', 'drive'], ['air', 'air'], ['film', 'film']].forEach(([id, m]) => $(id).setAttribute('aria-pressed', mode === m)); $('timebox').hidden = mode === 'film'; $('vr').hidden = !support.vr; $('ar').hidden = !(support.ar || CameraView.possible);
  [...$('places').children].forEach((b, i) => { b.textContent = t(PLACES[i]); b.setAttribute('aria-current', PLACES[i] === dest && mode === 'drive'); });
  const K = { walk: phone ? { en: 'Left thumb walks, right thumb looks.', hi: 'बाएँ अँगूठे से चलें, दाएँ से देखें।' } : { en: 'W A S D to walk, drag to look, Shift to run.', hi: 'चलने के लिए W A S D, देखने के लिए खींचें, दौड़ने के लिए Shift।' }, drive: phone ? { en: 'Pick a place on the map for a route.', hi: 'रास्ता देखने के लिए नक्शे पर जगह चुनें।' } : { en: 'Arrow keys drive, Space brakes, C changes the camera. Pick a place for a route.', hi: 'गाड़ी के लिए ऐरो कुंजियाँ, ब्रेक के लिए Space, कैमरा बदलने के लिए C। रास्ते के लिए जगह चुनें।' }, air: { en: 'Drag to turn, scroll to zoom. Pick a place to land there.', hi: 'घुमाने के लिए खींचें, ज़ूम के लिए स्क्रॉल करें। किसी जगह उतरने के लिए उसे चुनें।' } }[mode]; $('keys').hidden = !K; if (K) $('keys').textContent = t(K);
}
let hood = false; addEventListener('keydown', (e) => { if (e.code === 'KeyC') hood = !hood; });
$('walk').addEventListener('click', () => startWalk()); $('drive').addEventListener('click', () => startDrive()); $('air').addEventListener('click', startAir); $('film').addEventListener('click', () => { film.i = film.t = 0; setMode('film'); });
$('vr').addEventListener('click', () => enter('vr')); $('ar').addEventListener('click', () => (support.ar ? enter('ar') : enterView())); $('exit').addEventListener('click', () => (view.on ? leaveView() : kit.session?.end())); $('again').addEventListener('click', () => { if (view.on) view.move(); else kit.placer.move(); glass.visible = false; });
$('hour').addEventListener('input', (e) => { hourTo = Number(e.target.value); }); i18n.listeners.push(ui);
function resize() { if (renderer.xr.isPresenting) return; const w = innerWidth, h = innerHeight; renderer.setPixelRatio(pixelScale); renderer.setSize(w, h, false); camera.aspect = w / h; if (mode === 'walk' || mode === 'drive') camera.fov = camera.aspect < 1 ? 74 : 60; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

// ---------- Frame ----------
let last = performance.now(); const eyeW = new THREE.Vector3(), eyeL = new THREE.Vector3(), look = new THREE.Vector3();
function step(dt, now, frame) {
  const time = now / 1000; S.uTime.value = time; const xr = renderer.xr.isPresenting || view.on; if (view.on) view.frame(); kit.frame(dt, time, frame);
  if (mode === 'film') runFilm(dt);
  else if (mode === 'walk') walker.update(dt, camera);
  else if (mode === 'drive') {
    drive(dt); const c1 = Math.cos(car.a), s1 = Math.sin(car.a), back = 6.4 + Math.abs(car.v) * 0.07;
    if (hood) { camera.position.set(car.x + c1 * 0.35, 1.34, car.z - s1 * 0.35); look.set(car.x + c1 * 20, 1.0, car.z - s1 * 20); } else { V.set(car.x - c1 * back, 2.25, car.z + s1 * back); chase.lerp(V, 1 - Math.exp(-dt * 5)); camera.position.copy(chase); look.set(car.x + c1 * 3.5, 1.05, car.z - s1 * 3.5); }
    camera.up.set(0, 1, 0); camera.lookAt(look); const f = (camera.aspect < 1 ? 74 : 58) + Math.min(12, Math.abs(car.v) * 0.5); camera.fov += (f - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); $('speed').firstElementChild.textContent = Math.round(Math.abs(car.v) * 3.6); if (dest && Math.hypot(dest.at[0] - car.x, dest.at[1] - car.z) < 12) { dest = null; ui(); }
  } else if (mode === 'air') { if (fly) { fly.t += dt / 3.2; const e = ease(Math.min(1, fly.t)); camera.position.lerpVectors(fly.a, fly.b, e); camera.position.y += Math.sin(e * Math.PI) * 18; camera.quaternion.slerpQuaternions(fly.qa, fly.qb, ease(Math.min(1, fly.t * 1.15))); if (fly.t >= 1) { const p = fly.p; fly = null; startWalk(p); } } else { orbit.target.x = THREE.MathUtils.clamp(orbit.target.x, -W2, W2); orbit.target.z = THREE.MathUtils.clamp(orbit.target.z, -H2, H2); orbit.target.y = Math.max(0, orbit.target.y); orbit.update(); } }
  if (mode !== 'film') hour += (hourTo - hour) * (1 - Math.exp(-dt * 1.4)); if (mode !== 'film' && document.activeElement !== $('hour')) $('hour').value = hourTo;
  hero.visible = mode === 'drive' ? !hood : hero.visible; poseCar(); applyHour(); freshSky();
  world.updateMatrixWorld(); S.uRoot.value.copy(world.matrixWorld).invert(); camera.updateMatrixWorld(); camera.getWorldPosition(eyeW); eyeL.copy(eyeW).applyMatrix4(S.uRoot.value); S.uEye.value.copy(eyeL); base.visible = mode === 'table'; river.scale.z = base.visible ? (H2 * 2 + 12) / (big * 2) : 1; sigPts.material.size = 0.42 * world.scale.x;
  const wide = mode === 'table' || eyeL.y > 45, c0 = wide ? V.set(0, 0, 0) : eyeL; traffic(dt, time, mode === 'table' ? { x: 0, z: 0 } : eyeL); if (now - lodAt > 350 || lodAt === 0) { lodAt = now; lod(mode === 'table' ? { x: 0, y: 900, z: 0 } : eyeL, wide); } shadows(c0.clone(), wide);
  const box = mode === 'film' && camera.aspect > 1 ? Math.max(0, 0.5 - camera.aspect / 2.39 / 2) : 0; cine.settings.letterbox += (box - cine.settings.letterbox) * Math.min(1, dt * 3);
  if (mode === 'walk' || mode === 'drive') { cine.settings.focus = mode === 'drive' ? 9 : 7; cine.settings.aperture = low ? 0 : 0.0045; if ((now | 0) % 3 === 0) drawMap(); }
  if (xr) renderer.render(scene, camera); else cine.render(scene, camera, time);
}
await fontsReady(); initLang($('lang')); ui(); resize(); setMode('film'); $('load').classList.add('done'); setTimeout(() => { $('load').hidden = true; }, 1200);
run(renderer, { draw: (dt, now, frame) => { last = now; step(dt, now, frame); }, slower: () => { if (pixelScale > 0.62) { pixelScale *= 0.85; resize(); } }, resting: () => mode === 'film' });
window.sample = { stage: { renderer, step: (dt, f = null) => { last += dt * 1000; step(dt, last, f); }, frameFns: [] }, film, startWalk, startDrive, startAir, setMode, car, walker, PLACES, setHour: (h) => { hour = hourTo = h; }, camera, cine, orbit, SHOTS, kit, view, enterView, arInfo: () => (view.on ? { way: 'camera view', ...view.info } : { way: mode === 'table' ? 'WebXR' : mode, ...kit.placer.info }), hoodOn: (v) => { hood = v; }, goTo, world, S };
