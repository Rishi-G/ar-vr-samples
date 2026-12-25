import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { run } from '../assets/pace.js';
import { CameraView } from '../assets/look.js';
import { arGuide } from '../assets/arguide.js';
import { playMode, thumbStick } from '../assets/play.js';
import { Cine, Walker } from '../assets/cine.js';
import { followShadow, fontsReady, initLang, i18n, t, xrSupport } from '../assets/common.js';
import { XRKit, Glass } from '../assets/xr.js';
import { S, city, softFar } from './shade.js';
import { Driving, SIZE, touch, box } from './drive.js';

const $ = (id) => document.getElementById(id);
const phone = matchMedia('(pointer: coarse)').matches, low = phone || new URLSearchParams(location.search).get('q') === 'low';
const canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.xr.enabled = true; renderer.xr.setFoveation(1); renderer.toneMapping = THREE.NoToneMapping;
let pixelScale = phone ? Math.min(devicePixelRatio, 1.6) * 0.8 : Math.min(devicePixelRatio, 1);
const scene = new THREE.Scene(), world = new THREE.Group(), rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(50, 1, 0.12, 1600);
scene.add(world, rig); rig.add(camera);
const cine = new Cine(renderer, { quality: low ? 0.5 : 1 });
cine.settings.scatterTop = 60; cine.settings.maxDist = 260; cine.settings.grain = 0.006; const soft = softFar(cine);
// Layers: 0 is what the camera sees, 1 throws the fixed shadows of the city, 2 the shadows of moving cars.
const FIXED = 1, MOVING = 2;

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
const mats = { plaster: city(std(plaster)), conc: city(std(conc)), brick: city(std(brick)), pave: city(std(pave)), grass: city(std(grass)), metal: city(std({ roughness: 0.42 })), shutter: city(std({ roughness: 0.5 })), cloth: city(std({ roughness: 0.9, side: THREE.DoubleSide })), paint: city(std({ roughness: 0.16 }), 'paint'), bark: city(std({ color: '#5c4a38' })),
  sign: city(std({ map: sign, roughness: 0.5 }), 'sign'), lamp: city(std({ roughness: 0.4 }), 'lamp'), leaf: city(std({ roughness: 0.6, side: THREE.DoubleSide }), 'leaf'), glass: city(std({ roughness: 0.05, map: plaster.map.clone() }), 'glass') };
mats.glass.map.repeat.setScalar(1);
const parts = {}, V0 = new THREE.Vector3(); model.scene.updateMatrixWorld(true);
model.scene.traverse((o) => { if (!o.isMesh) return; const m = o.material.name, name = o.name.replace(new RegExp(`__${m}$`), ''); const g = o.geometry.clone(), q = g.attributes.position, f = new Float32Array(q.count * 3); for (let i = 0; i < q.count; i++) V0.fromBufferAttribute(q, i).applyMatrix4(o.matrixWorld).toArray(f, i * 3); g.setAttribute('position', new THREE.BufferAttribute(f, 3)); g.boundingSphere = g.boundingBox = null; (parts[name] ??= []).push({ g, m: mats[m], kind: m }); });
const add = (name, group) => parts[name].map(({ g, m }) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; group.add(o); return o; });
const fixed = new THREE.Group(); world.add(fixed); add('static', fixed).forEach((o) => o.layers.enable(FIXED)); add('lawn', fixed);
// Road paint lies a hair above the road: it gets a clear win, near and far.
fixed.children.forEach((o) => { if (o.material === mats.cloth) o.material = city(std({ roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 })); });

const M4 = new THREE.Matrix4(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1), COL = new THREE.Color(), V3 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), E0 = new THREE.Euler();
class Pool {
  constructor(name, max) { this.meshes = parts[name].map(({ g, m, kind }) => { const o = new THREE.InstancedMesh(g, m, max); o.count = 0; o.receiveShadow = true; o.frustumCulled = false; o.userData.kind = kind; if (['plaster', 'paint'].includes(kind)) { o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3); } world.add(o); return o; }); this.n = 0; }
  begin() { this.n = 0; }
  put(m, c) { for (const o of this.meshes) { o.setMatrixAt(this.n, m); if (c && o.instanceColor) o.setColorAt(this.n, c); } this.n++; }
  end() { for (const o of this.meshes) { o.count = this.n; o.visible = this.n > 0; if (!this.n) continue; for (const [a, k] of [[o.instanceMatrix, 16], [o.instanceColor, 3]]) if (a) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * k); a.needsUpdate = true; } } }
}
const TREES = ['tree_a', 'tree_b', 'tree_c', 'palm'], CARD = [9.6, 7.6, 11.4, 11.0];
const TALL = { tree_a: [8.6, 5], tree_b: [7, 4.4], tree_c: [9.9, 6.6], palm: [7.9, 3.4], lamp: [8.5, 3], signal: [6, 4.7], bench: [1, 0.9], stop: [2.8, 3.3], cart: [2.5, 1.5] };
const placed = [], pools = {}, named = {}, proxies = new THREE.Group(); world.add(proxies);
for (const [name, list] of Object.entries(info.inst)) {
  const b = Boolean(parts[`${name}__1`]), kind = b ? 'building' : TREES.includes(name) ? 'tree' : 'prop', levels = b ? [`${name}__1`, `${name}__0`] : parts[`${name}_mid`] ? [name, `${name}_mid`] : [name];
  for (const k of levels) pools[k] = new Pool(k, list.length);
  const size = P.sizes[name], tall = size ? size[2] + 6 : TALL[name][0], wide = size ? Math.hypot(size[0], size[1]) / 2 + 2.5 : TALL[name][1];
  named[name] = list.map(([x, y, z, a, s, r, g, bl]) => { const o = { name, kind, levels, x, z, y, a, s, tall: tall * s, wide: wide * s, level: -1, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, a), new THREE.Vector3(s, s, s)), c: new THREE.Color(r, g, bl) }; o.home = o.m.clone(); placed.push(o); return o; });
  // One full set of everything that stands still, seen only by the sun: a building throws the same shadow however near you are.
  const from = kind === 'tree' && parts[`${name}_mid`] ? `${name}_mid` : name === 'cart' ? 'cart_mid' : b ? `${name}__1` : name;
  if (name !== 'signal') for (const { g, m, kind: k } of parts[from]) { const o = new THREE.InstancedMesh(g, m, list.length); named[name].forEach((p, i) => o.setMatrixAt(i, p.m)); o.castShadow = true; o.frustumCulled = false; o.layers.set(FIXED); o.userData.of = name; proxies.add(o); }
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
// The road runs on across the river: the bridges were built without a top.
for (let j = 0; j <= P.NY; j++) { const g = new THREE.PlaneGeometry(P.BX + 0.04, P.RD, 1, 1).rotateX(-Math.PI / 2).translate((P.rx0 + P.rx1) / 2, 0, -(YR(j) + P.RD / 2)), uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 3.6, p.getZ(i) / 3.6); const m = new THREE.Mesh(g, gmat); m.receiveShadow = true; m.name = 'deck'; fixed.add(m); }
const outer = new THREE.Group(); world.add(outer);
{ const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), list = [], pal = ['#d9ceb6', '#c9a58f', '#a9b8b4', '#d6d3cb', '#b8a98a', '#9aa7b3', '#c7b9a0'], rnd = (() => { let s = 91; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  for (let i = -9; i < 14; i++) for (let j = -10; j < 14; j++) { if (i >= 0 && i < P.NX && j >= 0 && j < P.NY) continue; const bx = XR(i) + P.RD, by = YR(j) + P.RD; if (bx + P.BX > P.rx0 && bx < P.rx1) continue; const d = Math.max(i < 0 ? -i : i - P.NX + 1, j < 0 ? -j : j - P.NY + 1), tall = d > 3 && d < 8 ? 1 : 0; if (rnd() < 0.10) continue; for (const [u, v] of [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]) { if (rnd() < 0.12) continue; const w = 13 + rnd() * 4, dp = 13 + rnd() * 5, h = 8 + rnd() * 14 + (rnd() < 0.14 ? rnd() * 40 * tall : 0); let x = bx + 9.5 + u * 19, y = by + 11 + v * 23; const gx = W2 + 8 + w / 2, gy = H2 + 8 + dp / 2; if (i < 0) x = Math.min(x, -gx); else if (i >= P.NX) x = Math.max(x, gx); if (j < 0) y = Math.min(y, -gy); else if (j >= P.NY) y = Math.max(y, gy); list.push([x, -y, w, h, dp, pal[Math.floor(rnd() * 7)]]); } }
  const m = new THREE.InstancedMesh(g, city(std({ vertexColors: false, roughness: 0.85 }), 'outskirts'), list.length); list.forEach(([x, z, w, h, d, c], i) => { m.setMatrixAt(i, M4.makeScale(w, h, d).setPosition(x, 0, z)); m.setColorAt(i, COL.set(c).multiplyScalar(0.8)); }); m.receiveShadow = true; m.frustumCulled = false; outer.add(m); }
const riverM = new THREE.ShaderMaterial({ uniforms: { ...S, noise: skyU.noise, top: skyU.top, low: skyU.low }, vertexShader: 'uniform mat4 uRoot; varying vec3 vCp; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vCp = (uRoot * w).xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform sampler2D noise; uniform vec3 top, low, uSunD, uSunC, uEye, uHaze; uniform float uTime, uHazeD, uNight; varying vec3 vCp; float n(vec2 p){ return texture2D(noise, p).r; }
    void main(){ vec2 p = vCp.xz * 0.045, e = vec2(0.012, 0.0); vec2 a = p + uTime * vec2(0.004, 0.018), b = p * 2.7 + uTime * vec2(-0.010, 0.030); vec2 g = vec2(n(a + e) - n(a - e), n(a + e.yx) - n(a - e.yx)) + 0.7 * vec2(n(b + e) - n(b - e), n(b + e.yx) - n(b - e.yx)); vec3 v = uEye - vCp; float D = length(v); v /= D; vec3 N = normalize(vec3(-g.x, 1.6 + D * 0.012, -g.y)); float F = 0.03 + 0.97 * pow(1.0 - max(dot(N, v), 0.0), 5.0); vec3 R = reflect(-v, N); R.y = abs(R.y); vec3 s = mix(low, top, pow(R.y, 0.45)); s += uSunC * (pow(max(dot(R, uSunD), 0.0), 220.0) * 3.0 + pow(max(dot(R, uSunD), 0.0), 8.0) * 0.05); s += vec3(1.0, 0.6, 0.28) * uNight * smoothstep(0.35, 0.0, R.y) * (0.10 + 0.8 * pow(n(vec2(vCp.x * 0.10, vCp.z * 0.004)), 4.0)); vec3 c = mix(low * vec3(0.10, 0.17, 0.14) + 0.004, s, F); c = mix(c, uHaze, 1.0 - exp(-D * uHazeD * 0.8)); gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
const river = new THREE.Mesh(new THREE.PlaneGeometry(P.BX, big * 2, 1, 1).rotateX(-Math.PI / 2), riverM); river.position.set((P.rx0 + P.rx1) / 2, P.WZ, 0); world.add(river);
for (const s of [-1, 1]) for (const e of [-1, 1]) { const L = big - H2, w = new THREE.Mesh(new THREE.PlaneGeometry(L, 4.2), city(std({ ...conc, vertexColors: false, map: null, color: '#8d877a', normalMap: null, roughnessMap: null }))); w.rotation.y = s * Math.PI / 2; w.position.set(s > 0 ? P.rx0 : P.rx1, -2.1, e * (H2 + L / 2)); outer.add(w); }

// ---------- The edge of the district: a boundary wall with trees behind it, and a boom gate on every road out ----------
const D = new Driving(P, info.inst, { traffic: low ? 80 : 150 }), car = D.car;
const bits = []; const bit = (x, y, z, w, h, d, c) => bits.push([x, y, z, w, h, d, c]);
{ const run = (h, at, a, b) => { const mid = (a + b) / 2, L = b - a, put = (u, y, w, hh, t, c) => (h ? bit(at, y, -u, t, hh, w, c) : bit(u, y, -at, w, hh, t, c)); put(mid, 0, L, 0.16, 0.9, '#a9a59a'); put(mid, 0, L, 1.75, 0.2, '#c9bfa6'); put(mid, 1.75, L, 0.12, 0.34, '#8f877a'); put(mid, 0.16, L, 0.42, 0.24, '#8b5a46'); const n = Math.round(L / 5.8); for (let i = 0; i <= n; i++) put(a + (L * i) / n, 0, 0.42, 2.05, 0.42, '#b3a88f'); };
  for (const s of [-1, 1]) { for (let j = 0; j < P.NY; j++) run(true, s * (W2 + 0.3), YR(j) + P.RD + 0.3, YR(j + 1) - 0.3); for (let i = 0; i < P.NX; i++) if (i !== P.RIV) run(false, s * (H2 + 0.3), XR(i) + P.RD + 0.3, XR(i + 1) - 0.3); }
  for (const g of D.gates) { const at = g.side * ((g.h ? W2 : H2) + 0.55), r0 = g.h ? YR(g.road) : XR(g.road), left = g.h ? g.dir < 0 : g.dir > 0, u = left ? r0 + 0.25 : r0 + P.RD - 0.25, x = g.h ? at : u, z = g.h ? -u : -at; g.at = [x, z]; g.turn = Math.atan2(g.h ? (left ? 1 : -1) : 0, g.h ? 0 : left ? 1 : -1); bit(x, 0, z, 0.34, 1.12, 0.34, '#d9a21b'); if (left) bit(g.h ? at : r0 + P.RD / 2, 0, g.h ? -(r0 + P.RD / 2) : -at, 0.3, 0.95, 0.3, '#c9c4b8'); } }
{ const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), city(std({ vertexColors: false, roughness: 0.85 })), bits.length); bits.forEach(([x, y, z, w, h, d, c], i) => { m.setMatrixAt(i, M4.makeScale(w, h, d).setPosition(x, y, z)); m.setColorAt(i, COL.set(c)); }); m.receiveShadow = m.castShadow = true; m.layers.enable(FIXED); m.frustumCulled = false; outer.add(m); }
const boom = (() => { const n = 7, L = 6.35, g = new THREE.BoxGeometry(L, 0.11, 0.07, n, 1, 1).toNonIndexed().translate(L / 2, 0, 0), p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i += 3) { const k = Math.floor(((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3 / L) * n - 1e-3); const q = k % 2 ? [0.85, 0.84, 0.8] : [0.7, 0.05, 0.04]; for (let j = 0; j < 3; j++) c.set(q, (i + j) * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); const m = new THREE.InstancedMesh(g, city(std({ roughness: 0.5 })), D.gates.length); m.frustumCulled = false; m.receiveShadow = true; outer.add(m); return m; })();
const placeBooms = () => { D.gates.forEach((g, i) => { const k = g.open * g.open * (3 - 2 * g.open); if (g.shown === k) return; g.shown = k; boom.setMatrixAt(i, M4.compose(V.set(g.at[0], 0.98, g.at[1]), Q.setFromEuler(E0.set(0, g.turn, k * 1.38, 'YXZ')), ONE)); boom.instanceMatrix.needsUpdate = true; }); };
{ const list = []; let k = 7; const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647, row = (h, at, a, b) => { for (let u = a + 2; u < b - 1; u += 5.2 + rnd() * 3) list.push([h ? at : u, h ? -u : -at, Math.floor(rnd() * 3), 0.75 + rnd() * 0.35]); };
  for (const s of [-1, 1]) { for (let j = 0; j < P.NY; j++) row(true, s * (W2 + 3.4), YR(j) + P.RD, YR(j + 1)); for (let i = 0; i < P.NX; i++) if (i !== P.RIV) row(false, s * (H2 + 3.4), XR(i) + P.RD, XR(i + 1)); }
  const g = cardGeo.clone(), a = new Float32Array(list.length), m = new THREE.InstancedMesh(g, cards.material, list.length); g.setAttribute('cell', new THREE.InstancedBufferAttribute(a, 1)); list.forEach(([x, z, c, s], i) => { a[i] = c; m.setMatrixAt(i, M4.compose(V.set(x, 0, z), Q.setFromAxisAngle(UP, i * 1.7), V2.setScalar(CARD[c] * s))); }); m.frustumCulled = false; outer.add(m); }
{ const at = []; for (const x of [P.rx0 + 5.85, P.rx1 - 5.85]) for (let j = 0; j < P.NY; j++) for (let y = YR(j) + P.RD + 1; y < YR(j + 1) - 0.6; y += 1.9) at.push([x, -y]); const g = new THREE.LatheGeometry([[0.13, 0], [0.13, 0.12], [0.085, 0.16], [0.085, 0.62], [0.115, 0.66], [0.10, 0.76], [0, 0.80]].map((p) => new THREE.Vector2(...p)), 8), m = new THREE.InstancedMesh(g, city(std({ vertexColors: false, color: '#3f4644', roughness: 0.5 })), at.length); at.forEach(([x, z], i) => m.setMatrixAt(i, M4.makeTranslation(x, 0.15, z))); m.castShadow = m.receiveShadow = true; m.layers.enable(FIXED); m.computeBoundingSphere(); fixed.add(m); }

// ---------- Traffic, on the left ----------
const PAINT = ['#e9e9e6', '#e9e9e6', '#b9bcbe', '#2b2f33', '#7d1712', '#1d3a5e', '#8a8f86', '#c9b98f'].map((c) => new THREE.Color(c)), KINDS = Object.keys(SIZE), CARS = KINDS.flatMap((k) => [k, `${k}_mid`, `${k}_far`]);
for (const k of CARS) pools[k] = new Pool(k, k.endsWith('_far') ? 160 : 60);
// The sun sees the lightest version of the cars close to the visitor, every picture.
const shade = Object.fromEntries(KINDS.map((k) => [k, parts[`${k}_far`].map(({ g, m }) => { const o = new THREE.InstancedMesh(g, m, 40); o.count = 0; o.castShadow = true; o.frustumCulled = false; o.layers.set(MOVING); world.add(o); return o; })]));
const pool3 = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10, uniforms: { night: S.uNight }, vertexShader: 'varying vec2 u; void main(){ u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 u; void main(){ vec2 q = max(abs(u) - vec2(0.55, 0.62), 0.0) / vec2(0.45, 0.38); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * smoothstep(1.0, 0.0, length(q))); }' }), 200); pool3.frustumCulled = false; pool3.renderOrder = 1; world.add(pool3);
const beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -14, blending: THREE.AdditiveBlending, uniforms: { night: S.uNight }, vertexShader: 'varying vec2 u; void main(){ u = vec2(position.x, position.z * 2.0); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float night; varying vec2 u; void main(){ float w = 0.25 + 0.75 * u.x; float a = smoothstep(1.0, 0.0, abs(u.y) / w) * smoothstep(0.0, 0.10, u.x) * pow(max(1.0 - u.x, 0.0), 1.6); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * a * night * 1.5, 1.0); }' }), 200); beams.frustumCulled = false; beams.renderOrder = 2; world.add(beams);
const sigs = info.inst.signal ?? [], sigGeo = new THREE.BufferGeometry(), sigC = new Float32Array(sigs.length * 3), sigP = []; for (const [x, , z, a] of sigs) { V.set(0.2, 5.40, 4.3).applyAxisAngle(UP, a); sigP.push(x + V.x, V.y, z + V.z); } sigGeo.setAttribute('position', new THREE.Float32BufferAttribute(sigP, 3)); sigGeo.setAttribute('color', new THREE.BufferAttribute(sigC, 3)); const sigPts = new THREE.Points(sigGeo, new THREE.PointsMaterial({ size: 0.42, vertexColors: true, toneMapped: false })); world.add(sigPts);
const train = [new THREE.Group(), new THREE.Group()]; train.forEach((g, i) => { add('train', g).forEach((o) => { o.castShadow = false; }); g.userData = { p: i * 220 - 120, wait: 0 }; world.add(g); });
const who = box(0, 0, 0.35, 0.35), seat = box(0, 0, 1, 1); let sigWas = null;
function traffic(dt, time, eye) {
  let w = null; if (mode === 'drive') { w = D.body; w.vx = car.vx; w.vz = car.vz; } else if (mode === 'walk' || mode === 'vr') { w = who; w.x = mode === 'walk' ? walker.pos.x : eye.x; w.z = mode === 'walk' ? walker.pos.z : eye.z; }
  D.traffic(dt, time, w, mode === 'drive'); placeBooms();
  for (const k of CARS) pools[k].begin(); let n = 0, nb = 0; const reach = low ? 190 : 420, chased = mode === 'film' && hero.visible, sunny = moving.on && S.uSunD.value.y > 0.04, ns = Object.fromEntries(KINDS.map((k) => [k, 0]));
  for (const l of D.lanes) for (const c of l.cars) {
    D.pose(l, c, seat); const { x, z } = seat; if (mode === 'table' && (Math.abs(x) > W2 + 4 - c.len / 2 || Math.abs(z) > H2 + 4 - c.len / 2)) continue; const d = Math.hypot(x - eye.x, z - eye.z); if (d > reach) { c.level = 2; continue; }
    if (chased && Math.abs(z - car.z) < 9 && Math.abs(x - car.x) < 9 + c.len / 2 + 6) continue;                  // the film keeps the road clear for its car
    const D1 = Math.hypot(d, Math.max(0, eye.y - 3) * 0.8), near = low ? 13 : 20, mid = low ? 40 : 62, was = c.level ?? 2; c.level = D1 < near * (was === 0 ? 1.12 : 1) ? 0 : D1 < mid * (was <= 1 ? 1.1 : 1) ? 1 : 2;
    Q.setFromAxisAngle(UP, seat.a); M4.compose(V.set(x, 0, z), Q, ONE); const t = c.type;
    if (sunny && d < 44 && ns[t] < 40) { for (const o of shade[t]) o.setMatrixAt(ns[t], M4); ns[t]++; }
    if (!seen(x, 1, z, SIZE[t][0] + 1)) continue; pools[c.level === 0 ? t : c.level === 1 ? `${t}_mid` : `${t}_far`].put(M4, t === 'auto' ? null : PAINT[c.tint]);
    if (d < 150 || eye.y > 45) { const wd = SIZE[t][1] * 2; pool3.setMatrixAt(n++, M4.compose(V.set(x, 0.022, z), Q, V2.set(c.len * 1.25, 1, wd * 1.45))); }
    if (S.uNight.value > 0.05 && nb < 198) { V2.set(1, 0, 0).applyQuaternion(Q); beams.setMatrixAt(nb++, M4.compose(V.set(x + V2.x * c.len * 0.5, 0.05, z + V2.z * c.len * 0.5), Q, V3.set(13, 1, 6))); }
  }
  for (const k of CARS) pools[k].end(); for (const t of KINDS) for (const o of shade[t]) { o.count = ns[t]; o.visible = ns[t] > 0; o.instanceMatrix.needsUpdate = true; }
  if (hero.visible) { Q.setFromAxisAngle(UP, car.a); const h = D.ground(car.x, car.z); pool3.setMatrixAt(n++, M4.compose(V.set(car.x, h + 0.024, car.z), Q, V2.set(5.2, 1, 2.6))); V2.set(1, 0, 0).applyQuaternion(Q); beams.setMatrixAt(nb++, M4.compose(V.set(car.x + V2.x * 2, h + 0.06, car.z + V2.z * 2), Q, V3.set(20, 1, 8))); }
  pool3.count = n; pool3.instanceMatrix.needsUpdate = true; beams.count = nb; beams.visible = nb > 0 && S.uNight.value > 0.05; if (beams.visible) beams.instanceMatrix.needsUpdate = true;
  const go = Driving.phase(time); if (go !== sigWas) { sigWas = go; sigs.forEach((s, i) => { sigC.set(go === '' ? [3, 1.6, 0.1] : go === 'h' ? [0.1, 3, 0.9] : [3.4, 0.2, 0.1], i * 3); }); sigGeo.attributes.color.needsUpdate = true; }
  train.forEach((g, i) => { const u = g.userData, dir = i ? -1 : 1, stop = XR(1) + P.RD + P.BX / 2; if (u.wait > 0) u.wait -= dt; else { const d = (stop - u.p) * dir, sp = d > 0 && d < 90 ? Math.max(1.2, d * 0.24) : d <= 0 && d > -70 ? Math.min(20, 2 - d * 0.35) : 20; u.p += dir * sp * dt; if (d > 0 && d < 0.6) { u.p = stop + dir * 0.01; u.wait = 7; } if (u.p * dir > W2 + 130) u.p = -(W2 + 130) * dir; } g.visible = mode !== 'table' || Math.abs(u.p) < W2 - 22; g.position.set(u.p, P.MZ + 0.42, -(P.MY + (i ? 2.1 : -2.1))); });
}

// ---------- The visitor's own car ----------
const hero = new THREE.Group(), wheels = []; { const paint = mats.paint.clone(); paint.color = new THREE.Color('#9c1c12'); city(paint, 'paint'); parts.suv_body.forEach(({ g, m, kind }) => { const o = new THREE.Mesh(g, kind === 'paint' ? paint : m); o.castShadow = o.receiveShadow = true; o.layers.enable(MOVING); hero.add(o); }); for (const [x, s] of [[1.28, 1], [1.28, -1], [-1.30, 1], [-1.30, -1]]) { const st = new THREE.Group(), w = new THREE.Group(); parts.suv_wheel.forEach(({ g, m }) => { const o = new THREE.Mesh(g, m); w.add(o); }); const flip = new THREE.Group(); flip.add(w); flip.rotation.y = s > 0 ? 0 : Math.PI; st.add(flip); st.position.set(x, 0.345, -s * 0.79); hero.add(st); wheels.push({ st, w, s, front: x > 0, x, z: -s * 0.79 }); } }
hero.visible = false; world.add(hero);
const wheelAt = [1, 0, 3, 2], keysNow = {};       // the model's wheels in the order the driving model counts them
function poseCar() {
  hero.position.set(car.x, car.y ?? 0, car.z); hero.rotation.set(car.roll, car.a, car.pitch ?? 0, 'YXZ');
  wheels.forEach(({ st, w, s, front, x, z }, i) => { st.rotation.y = front ? car.steer : 0; w.rotation.z = car.spin * s; const body = car.y + x * car.pitch - z * car.roll, g = mode === 'drive' && !car.glide ? car.wheel[wheelAt[i]] : car.y; st.position.y += (0.345 + THREE.MathUtils.clamp(g - body, -0.09, 0.10) - st.position.y) * 0.35; });
}
function drive(dt, time) {
  const k = walker.keys; Object.assign(keysNow, { up: k.has('ArrowUp') || k.has('KeyW'), down: k.has('ArrowDown') || k.has('KeyS'), left: k.has('ArrowLeft') || k.has('KeyA'), right: k.has('ArrowRight') || k.has('KeyD'), brake: k.has('Space'), steer });
  D.step(dt, keysNow, time); for (const e of D.events.splice(0)) knock(e);
}
// Things that give way: lamp posts at speed, benches and carts at a touch.
const falling = [];
function knock(e) { const o = named[e.kind]?.[e.i]; if (!o || o.fall) return; const v = Math.max(1, Math.hypot(e.vx, e.vz)), dx = e.vx / v, dz = e.vz / v; o.fall = { t: 0, x: o.x, z: o.z, vx: dx * Math.min(7, v * 0.8), vz: dz * Math.min(7, v * 0.8), axis: new THREE.Vector3(dz, 0, -dx).normalize(), spin: e.kind === 'lamp' ? 0 : (Math.random() - 0.5) * 5, turn: 0 }; falling.push(o); proxies.children.forEach((p) => { if (p.userData.of !== e.kind) return; p.setMatrixAt(e.i, M4.makeScale(0, 0, 0)); p.instanceMatrix.needsUpdate = true; }); sunKey = ''; }
function fall(dt) {
  for (let i = falling.length - 1; i >= 0; i--) { const o = falling[i], f = o.fall; f.t += dt; const lamp = o.name === 'lamp', d = Math.exp(-dt * 2.2); if (!lamp) { f.x += f.vx * dt; f.z += f.vz * dt; f.vx *= d; f.vz *= d; f.turn += f.spin * dt; f.spin *= d; } const T = lamp ? 1.15 : 0.55, u = Math.min(1, f.t / T), tip = lamp ? 1.53 : 1.35, r = (u < 1 ? u * u * tip : tip - Math.abs(Math.sin((f.t - T) * 9)) * 0.09 * Math.exp(-(f.t - T) * 4)); Q.setFromAxisAngle(f.axis, r).multiply(Q1.setFromAxisAngle(UP, o.a + f.turn)); o.m.compose(V.set(f.x, o.y + (lamp ? 0.05 : Math.sin(Math.min(1, r)) * 0.22), f.z), Q, V2.setScalar(o.s)); lodSig = -1; if (f.t > 4) falling.splice(i, 1); }
}
function standUp() { D.reset(); let any = false; for (const o of placed) if (o.fall) { any = true; o.fall = null; o.m.copy(o.home); const i = named[o.name].indexOf(o); proxies.children.forEach((p) => { if (p.userData.of === o.name) { p.setMatrixAt(i, o.m); p.instanceMatrix.needsUpdate = true; } }); } falling.length = 0; if (any) { sunKey = ''; lodSig = -1; } }
// Chase camera: swings round behind the car, comes closer when something is in the way, never into another car.
const cam = { a: 0, d: 6.6, h: 2.2, x: 0, z: 0 }, probe = box(0, 0, 0.45, 0.45);
function chaseCam(dt, snap) {
  let da = car.a - cam.a + (car.v < -1.5 ? 0 : 0); da = Math.atan2(Math.sin(da), Math.cos(da)); cam.a += da * (snap ? 1 : 1 - Math.exp(-dt * (2.2 + Math.min(4, Math.abs(car.v) * 0.45)))); const want = 6.5 + Math.min(1.8, Math.abs(car.v) * 0.07), cx = -Math.cos(cam.a), cz = Math.sin(cam.a); let clear = want;
  for (let d = 2.9; d <= want + 0.5; d += 0.35) { probe.x = car.x + cx * d; probe.z = car.z + cz * d; let bad = false; for (const s of D.around(probe.x, probe.z, [])) if ((s.disc ? s.r > 0.6 : s.hx > 2 && s.hz > 2) && !s.river && !s.edge && touch(probe, s)) { bad = true; break; } if (!bad && d > 3.4) for (const m of D.close ?? []) if (touch(probe, m.b)) { bad = true; break; } if (bad) { clear = Math.max(3.5, d - 0.9); break; } }
  cam.d += (clear - cam.d) * (snap ? 1 : 1 - Math.exp(-dt * (clear < cam.d ? 9 : 1.4))); const h = 2.15 + Math.max(0, want - cam.d) * 0.36; cam.h += (h - cam.h) * (snap ? 1 : 1 - Math.exp(-dt * 4)); const lift = car.y * 0.5;
  camera.position.set(car.x + cx * cam.d, cam.h + lift + car.bump * 0.04 * Math.sin(car.spin * 3), car.z + cz * cam.d); const l = 3.2 - Math.max(0, want - cam.d) * 0.3; look.set(car.x - cx * l, 1.02 + lift * 0.6, car.z - cz * l);
}

// ---------- Walking ----------
const inBlock = (x, y, m) => { for (let i = 0; i < P.NX; i++) { const bx = XR(i) + P.RD; if (x > bx - m && x < bx + P.BX + m) for (let j = 0; j < P.NY; j++) { const by = YR(j) + P.RD; if (y > by - m && y < by + P.BY + m) return true; } } return false; };
const solids = placed.filter((o) => P.sizes[o.name]).map((o) => { const [w, d] = P.sizes[o.name], extra = o.name.startsWith('tow') ? 1.7 : 0; return [o.x - w / 2 - extra - 0.35, o.x + w / 2 + extra + 0.35, o.z - d / 2 - extra - 0.35, o.z + d / 2 + extra + 0.35]; });
const height = (x, z) => { const y = -z; if (x > P.rx0 && x < P.rx1) { for (let j = 0; j <= P.NY; j++) if (y > YR(j) && y < YR(j) + P.RD) return 0; const d = Math.min(x - P.rx0, P.rx1 - x); return d < 6 ? 0.15 : 0.15 - 0.32 * Math.ceil((d - 6) / 0.55); } return inBlock(x, y, 0) ? 0.15 : 0; };
const free = (x, z) => { if (Math.abs(x) > W2 - 0.5 || Math.abs(z) > H2 - 0.5) return false; if (x > P.rx0 && x < P.rx1) { const y = -z; let bridge = false; for (let j = 0; j <= P.NY; j++) if (y > YR(j) + 0.6 && y < YR(j) + P.RD - 0.6) bridge = true; if (!bridge && Math.min(x - P.rx0, P.rx1 - x) > 11) return false; } return !solids.some(([a, b, c, d]) => x > a && x < b && z > c && z < d); };
const walker = new Walker(canvas, { speed: 2.3, ground: height, block: (n, p) => (free(n.x, n.z) ? n : free(n.x, p.z) ? (n.z = p.z, n) : free(p.x, n.z) ? (n.x = p.x, n) : p.clone()) });
document.querySelectorAll('#pedals button').forEach((b) => { const k = b.dataset.k; b.addEventListener('pointerdown', (e) => { e.preventDefault(); walker.keys.add(k); b.classList.add('on'); b.setPointerCapture(e.pointerId); }); for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => { walker.keys.delete(k); b.classList.remove('on'); }); });
// Steering on a phone: the thumb slides, and the car turns as far as the thumb has gone.
let steer = 0; const turnWheel = (v) => { steer = -Math.sign(v) * Math.max(0, (Math.abs(v) - 0.06) / 0.94) ** 1.35; $('wheel').querySelector('i').style.transform = `translateX(${v * ($('wheel').clientWidth / 2 - 38)}px)`; };
{ const w = $('wheel'); let id = null; const at = (e) => { const r = w.getBoundingClientRect(); turnWheel(THREE.MathUtils.clamp((e.clientX - r.left - r.width / 2) / (r.width / 2 - 34), -1, 1)); };
  w.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; w.setPointerCapture(id); at(e); }); w.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); }); for (const ev of ['pointerup', 'pointercancel']) w.addEventListener(ev, (e) => { if (e.pointerId === id) { id = null; turnWheel(0); } }); }

// ---------- Light through the day ----------
let hour = 16.6, hourTo = 16.6, sunHour = 16.6, sunAt = -1, sunKey = '', placeKey = '', sunBake = false, sunDrawn = 0;
// Two maps of the sun. One holds the whole district and is drawn only when the sun moves, so nothing in it can shift with the camera.
// The other holds the moving cars around the visitor. Small depth and colour formats keep them light on graphics memory.
const mapOf = (light, w, h, layer) => { const s = light.shadow; s.mapSize.set(w, h); s.map = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, generateMipmaps: false }); const d = new THREE.DepthTexture(w, h, THREE.UnsignedShortType); d.format = THREE.DepthFormat; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; s.map.depthTexture = d; s.camera.layers.set(layer); light.castShadow = true; scene.add(light, light.target); };
const sun = new THREE.DirectionalLight('#fff', 4), moving = new THREE.DirectionalLight('#fff', 0); mapOf(sun, low ? 2048 : 4096, low ? 1536 : 3072, FIXED); mapOf(moving, low ? 512 : 1024, low ? 512 : 1024, MOVING); moving.on = true; sun.shadow.autoUpdate = false; renderer.shadowMap.autoUpdate = true;
const c = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k), ramp = (h, keys) => { let i = 0; while (i < keys.length - 2 && h > keys[i + 1][0]) i++; const [h0, a] = keys[i], [h1, b] = keys[i + 1]; return c(a, b, THREE.MathUtils.clamp((h - h0) / (h1 - h0), 0, 1)); };
function applyHour() {
  const h = hour, a = ((sunHour - 6) / 12.6) * Math.PI, el = Math.sin(a), up = el > -0.04, night = THREE.MathUtils.smoothstep(h, 17.9, 19.0) + 1 - THREE.MathUtils.smoothstep(h, 5.4, 6.5); S.uNight.value = Math.min(1, night); S.uHour.value = h;
  if (up) S.uSunD.value.set(Math.cos(a) * 0.80, Math.max(el, 0.035) * 0.95, 0.56).normalize(); else S.uSunD.value.set(0.45, 0.72, -0.4).normalize();
  const day = THREE.MathUtils.smoothstep(el, -0.02, 0.28), dusk = Math.exp(-(((h - 18.45) / 0.75) ** 2)) + Math.exp(-(((h - 5.9) / 0.6) ** 2)); S.uSunC.value.copy(ramp(el, [[-0.05, '#ff8a58'], [0.06, '#ffa46a'], [0.25, '#ffc58c'], [0.6, '#fff0dc'], [1, '#fff6ea']])).multiplyScalar(up ? 0.6 + 5.8 * day : 0.12); if (!up) S.uSunC.value.set(0.17, 0.19, 0.25);
  skyU.top.value.copy(ramp(h, [[4.5, '#050a18'], [6, '#2a4a78'], [7.5, '#3f78b8'], [13, '#2f6cb8'], [16.8, '#3a72b0'], [18.3, '#2a3f70'], [19.4, '#0a1226'], [24, '#040816']])); skyU.low.value.copy(ramp(h, [[4.5, '#0c1424'], [6, '#e8956a'], [7.5, '#e9d3b8'], [13, '#cfe0ea'], [16.8, '#dfd6c8'], [18.3, '#d3a08e'], [19.4, '#2a2a44'], [24, '#2b2730']]));
  S.uTop.value.copy(skyU.top.value); S.uSky.value.copy(skyU.top.value).lerp(skyU.low.value, 0.45 - 0.17 * day).multiplyScalar(0.62 * day + 1.02).multiplyScalar(up ? 1 : 0.62 + 0.4 * dusk); { const g = (S.uSky.value.r + S.uSky.value.g + S.uSky.value.b) / 3; S.uSky.value.lerp(COL.setRGB(g, g, g * 1.12), Math.min(0.6, 0.45 * dusk + 0.40 * S.uNight.value)).multiplyScalar(1 + 1.5 * dusk + 1.7 * S.uNight.value); } S.uBounce.value.copy(S.uSunC.value).multiplyScalar(0.12); S.uHaze.value.copy(skyU.low.value).multiplyScalar(0.80).lerp(skyU.top.value, 0.12 + 0.34 * day).multiplyScalar(1 - 0.12 * day); S.uHazeD.value = 0.00048 + 0.0006 * (1 - day);
  sun.color.copy(S.uSunC.value).multiplyScalar(1 / Math.max(S.uSunC.value.r, 0.01)); sun.intensity = S.uSunC.value.r * (up ? 1.05 : 1.4);
  const s = cine.settings; s.exposure = 1.10 + 0.75 * S.uNight.value + 0.25 * dusk; s.fogDensity = 0.0007 + 0.0007 * (1 - day); cine.mVol.uniforms.sunCol.value.copy(S.uSunC.value).multiplyScalar(up ? 0.24 : 0.2); s.ambientScatter.copy(skyU.low.value).multiplyScalar(0.07 - 0.045 * day); s.bloom = 0.045 + 0.05 * S.uNight.value; s.threshold = 1.15; s.shadowTint.set(0.95, 1.0, 1.07); s.lightTint.set(1.05, 1.0, 0.94); s.contrast = 1.12;
  $('clock').textContent = `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
}
const LX = new THREE.Vector3(), LY = new THREE.Vector3(), LZ = new THREE.Vector3();
/** Point a light along the sun and fit its map round a set of points, on whole texels. */
function aim(light, pts, snap) {
  const k = world.scale.x, s = light.shadow, d = LZ.copy(S.uSunD.value); LX.set(0, 1, 0).cross(d).normalize(); LY.copy(d).cross(LX); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of pts) { const x = p.dot(LX), y = p.dot(LY), z = p.dot(LZ); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = (x1 - x0) / 2, h = (y1 - y0) / 2; if (snap) { const tx = (2 * snap) / s.mapSize.x, ty = (2 * snap) / s.mapSize.y; w = h = snap; cx = Math.round(cx / tx) * tx; cy = Math.round(cy / ty) * ty; z0 = Math.floor(z0 / 20) * 20 - 40; z1 = Math.ceil(z1 / 20) * 20 + 40; }
  V.copy(LX).multiplyScalar(cx).addScaledVector(LY, cy).addScaledVector(LZ, z1 + 2); V2.copy(V).addScaledVector(LZ, -(z1 - z0) - 2);
  for (const [v, o] of [[V, light], [V2, light.target]]) { o.position.copy(v).multiplyScalar(k).applyQuaternion(world.quaternion).add(world.position); o.updateMatrixWorld(); }
  Object.assign(s.camera, { left: -w * k, right: w * k, top: h * k, bottom: -h * k, near: 0.5 * k, far: (z1 - z0 + 4) * k }); s.camera.up.set(0, 1, 0).applyQuaternion(world.quaternion); s.camera.updateProjectionMatrix(); return z1 - z0;
}
const CITY = []; for (const x of [-1, 1]) for (const z of [-1, 1]) { CITY.push(new THREE.Vector3(x * W2, -4, z * H2), new THREE.Vector3(x * W2, 62, z * H2)); } const ROUND = [new THREE.Vector3()];
function shadows(eye, wide, now) {
  // the sun itself moves in small steps, and at most eight times a second while the slider is dragged
  const want = mode === 'film' ? filmHour() : Math.round(hour * 40) / 40, k = world.scale.x, key = `${want}`;
  if (key !== sunKey && (sunKey === '' || now - sunDrawn > 125 || (mode !== 'film' && Math.abs(hour - hourTo) < 0.004))) {
    sunKey = key; sunDrawn = now; sunHour = want; placeKey = ''; applyHour(); sun.shadow.needsUpdate = true; followShadow(sun, world, true); sunBake = true;
  }
  // Moving or resizing the model on a table only moves the finished map along with it.
  const place = `${k.toFixed(6)},${world.quaternion.toArray().map((v) => v.toFixed(4))},${world.position.toArray().map((v) => v.toFixed(4))}`;
  if (place !== placeKey) { placeKey = place; const r = aim(sun, CITY, 0); sun.shadow.normalBias = 0.12 * k; sun.shadow.bias = -0.10 / (r + 124); sun.shadow.camera.near = -120 * k; sun.shadow.camera.updateProjectionMatrix(); sun.shadow.updateMatrices(sun); }
  if (sunBake && !renderer.xr.isPresenting && !view.on) { sunBake = false; proxies.children.forEach((o) => o.layers.enable(0)); cine.bakeSun(scene, S.uSunD.value, V.set(0, 10, 0), 235, 1024, [sky, outer, cards, river, pool3, beams, sigPts, hero, ...train, ...seenOnly()]); proxies.children.forEach((o) => o.layers.set(FIXED)); }
  const on = !wide && mode !== 'table' && S.uSunD.value.y > 0.04 && S.uNight.value < 0.9; if (on) { ROUND[0].set(eye.x, 0, eye.z); const r = aim(moving, ROUND, 46); moving.shadow.normalBias = 0.05; moving.shadow.bias = -0.09 / r; moving.shadow.autoUpdate = true; } else if (moving.on) moving.shadow.needsUpdate = true; if (!on) moving.shadow.autoUpdate = false; moving.on = on;
}
const seenOnly = () => Object.values(pools).flatMap((p) => p.meshes);
function freshSky() { if (Math.abs(sunAt - sunHour) < 0.25) return; sunAt = sunHour; env?.dispose(); env = pmrem.fromScene(envScene, 0.02, 1, 3000); scene.environment = env.texture; }

// ---------- Detail by distance ----------
const frustum = new THREE.Frustum(), ball = new THREE.Sphere(), PV = new THREE.Matrix4(); let cull = false, lodSig = -1;
const seen = (x, y, z, r) => { if (!cull) return true; ball.center.set(x, y, z); ball.radius = r; return frustum.intersectsSphere(ball); };
const lookFrom = (on) => { cull = on; if (on) frustum.setFromProjectionMatrix(PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world.matrixWorld)); };
/** Full models close by, lighter ones further off, painted cards or nothing beyond; only what the camera can see. A step back needs a little more distance than a step up, so nothing switches to and fro. */
function lod(eye, wide) {
  const near = low ? 30 : 55, tree = low ? 11 : 20, treeMid = wide ? (low ? 60 : 130) : low ? 38 : 85, prop = low ? 48 : 80; let sig = cards.count === -1 ? 1 : 7;
  for (const o of placed) { const dx = o.x - eye.x, dz = o.z - eye.z, dy = Math.max(0, eye.y - o.y - o.tall), h = Math.hypot(dx, dz), D1 = o.kind === 'building' ? Math.hypot(Math.max(0, h - o.wide + 2.5), dy) : Math.hypot(h, dy), was = o.level, more = 1.12; let l;
    if (o.kind === 'building') l = D1 < near * (was === 0 ? more : 1) ? 0 : 1; else if (o.kind === 'tree') l = o.levels[1] ? (D1 < tree * (was === 0 ? more : 1) ? 0 : D1 < treeMid * (was === 0 || was === 1 ? more : 1) ? 1 : 2) : D1 < treeMid * (was === 0 ? more : 1) ? 0 : 2;
    else if (o.name === 'lamp' || o.name === 'signal') l = D1 < (wide ? 300 : low ? 130 : 190) * (was === 0 ? 1.05 : 1) ? 0 : 3; else l = o.levels[1] && D1 > (was === 0 ? 22 : 19) ? (D1 < prop * 1.12 ? 1 : 3) : D1 < prop * 1.12 ? 0 : 3;
    o.level = l; o.size = l < 2 && o.kind === 'prop' && o.name !== 'lamp' && o.name !== 'signal' ? Math.min(1, (prop * 1.12 - D1) / (prop * 0.12)) : 1; o.show = l < 3 && seen(o.x, o.y + o.tall / 2, o.z, Math.max(o.wide, o.tall * 0.5) + o.wide * 0.5); sig = (Math.imul(sig, 31) + (o.show ? l + 1 + Math.round(o.size * 24) * 4 : 0)) | 0; }
  if (sig === lodSig) return; lodSig = sig; for (const p of still) p.begin(); let n = 0;
  for (const o of placed) { if (!o.show) continue; if (o.level === 2) { const k = TREES.indexOf(o.name), s = CARD[k] * o.s; cell.setX(n, k); cards.setMatrixAt(n++, M4.compose(V.set(o.x, o.y, o.z), Q.setFromAxisAngle(UP, o.a), V2.set(s, s, s))); } else if (o.size < 1) pools[o.levels[o.level]].put(M4.copy(o.m).scale(V2.setScalar(Math.max(0.01, o.size))), null); else pools[o.levels[o.level]].put(o.m, o.kind === 'building' ? o.c : null); }
  for (const p of still) p.end(); cards.count = n; cards.instanceMatrix.needsUpdate = true; cell.needsUpdate = true;
}
const still = Object.entries(pools).filter(([k]) => !CARS.includes(k)).map(([, p]) => p);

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
  $('speed').hidden = m !== 'drive'; $('wheel').hidden = $('pedals').hidden = !(phone && m === 'drive'); turnWheel(0); if (m === 'film') play.stop(); else play.start(); $('places').hidden = m === 'film'; $('map').hidden = m === 'film' || m === 'air'; camera.fov = m === 'air' ? 38 : camera.aspect < 1 ? 74 : 60; camera.updateProjectionMatrix(); sunKey = ''; lodSig = -1; ui(); canvas.focus({ preventScroll: true });
};
const carryOn = () => { play.start(); walker.enabled = mode === 'walk'; orbit.enabled = mode === 'air' && !fly; canvas.focus({ preventScroll: true }); };
const play = playMode({ overlay: $('overlay'), rest: thumbStick($('stick'), walker), go: carryOn, pause: () => { walker.enabled = orbit.enabled = false; walker.keys.clear(); walker.stick = walker.look = null; turnWheel(0); document.querySelectorAll('#pedals .on').forEach((b) => b.classList.remove('on')); } });
const startWalk = (p = PLACES[0]) => { walker.place(p.at[0], p.at[1], p.yaw, p.pitch ?? 0.04); setMode('walk'); };
const startDrive = (x = XR(1) + P.RD + 6, z = -(YR(1) + P.RD * 0.63), a = 0) => { standUp(); D.place(x, z, a); setMode('drive'); chaseCam(0, true); };
const startAir = () => { orbit.target.set(-20, 12, 0); camera.position.set(-150, 118, 205); setMode('air'); orbit.update(); };
function goTo(i) { const p = PLACES[i]; if (play.open) carryOn(); if (mode === 'drive') { dest = dest === p ? null : p; ui(); return; } if (mode === 'air') { const b = new THREE.Vector3(p.at[0], height(...p.at) + 1.65, p.at[1]); fly = { t: 0, a: camera.position.clone(), b, qa: camera.quaternion.clone(), qb: new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch ?? 0.04, p.yaw, 0, 'YXZ')), p }; orbit.enabled = false; return; } startWalk(p); }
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
const film = { on: true, i: 0, t: 0 }, ease = (x) => x * x * (3 - 2 * x), E1 = new THREE.Vector3(), E2 = new THREE.Vector3();
const filmHour = () => (SHOTS[film.i].h[0] + SHOTS[film.i].h[1]) / 2;        // the sun stands still within a shot
function runFilm(dt) {
  const s = SHOTS[film.i]; film.t += dt; const u = Math.min(1, film.t / s.d), e = 0.2 * u + 0.8 * ease(u); hour = hourTo = s.h[0] + (s.h[1] - s.h[0]) * u; hero.visible = Boolean(s.chase);
  if (s.chase) { car.x = XR(1) + P.RD + 6 + film.t * 12; car.z = -(YR(3) + P.RD * 0.63); car.a = 0; car.v = 12; car.steer = car.roll = car.pitch = car.y = 0; car.glide = null; car.spin -= (12 * dt) / 0.345; E1.set(car.x + 6.4 - 2.6 * e, 0.75 + 0.5 * e, car.z + 4.4 - 1.2 * e); E2.set(car.x + 0.2, 0.75, car.z); } else { E1.lerpVectors(s.a[0], s.a[1], e); E2.lerpVectors(s.l[0], s.l[1], e); }
  camera.position.copy(E1); camera.up.set(0, 1, 0); camera.lookAt(E2); camera.fov = (s.fov[0] + (s.fov[1] - s.fov[0]) * e) * (camera.aspect < 1 ? 1.4 : 1); camera.updateProjectionMatrix(); cine.settings.focus = s.fx; cine.settings.aperture = s.ap; cine.settings.fade = Math.max(1 - film.t / 0.7, 1 - (s.d - film.t) / 0.6, 0);
  if (film.t >= s.d) { film.t = 0; film.i = (film.i + 1) % SHOTS.length; sunKey = ''; lodSig = -1; }
}

// ---------- Headset and phone AR ----------
const glass = new Glass(0.5, 0.36); glass.visible = false; scene.add(glass);
glass.button(-0.115, -0.045, 0.21, () => t({ en: 'Morning', hi: 'सुबह' }), () => { hourTo = 8; }); glass.button(0.115, -0.045, 0.21, () => t({ en: 'Evening', hi: 'शाम' }), () => { hourTo = 17.6; }); glass.button(-0.115, -0.115, 0.21, () => t({ en: 'Night', hi: 'रात' }), () => { hourTo = 21; }); glass.button(0.115, -0.115, 0.21, () => t(arBig ? { en: 'Smaller', hi: 'छोटा' } : { en: 'Larger', hi: 'बड़ा' }), () => { arBig = !arBig; arScale(); });
let arBig = false; const arScale = (live) => { world.scale.setScalar((arBig ? 1 / 190 : 1 / 480) * (view.on ? view.size : kit.placer.size)); world.updateMatrixWorld(true); if (live !== true) { sunKey = ''; lodSig = -1; } else followShadow(sun, world); { const k = view.on ? 1 : THREE.MathUtils.clamp(kit.placer.size, 0.4, 1.3); glass.scale.setScalar(Math.min(k, 1)); glass.position.set(arBig ? 1.25 : 0.55, 0.42, -0.2).multiplyScalar(k); } glass.position.applyQuaternion(world.quaternion).add(world.position); glass.quaternion.copy(world.quaternion); if (live !== true) glass.text(t({ en: 'Smart city twin', hi: 'स्मार्ट सिटी' }), t({ en: 'Pinch or tap to change the time of day.', hi: 'दिन का समय बदलने के लिए टैप करें।' })); };
const guide = arGuide($('overlay'), 'table', (drop) => (view.on ? view.place() : kit.placer.place(drop)));
const view = new CameraView({ scene, camera, world, canvas, video: $('cam'), eye: 0.72, pinch: 'size', turn: true, onState: guide, onSize: () => arScale(), onPlaced: () => kit.onPlaced() });
const kit = new XRKit({ renderer, scene, camera, rig, world, height, free, overlay: $('overlay'), targets: () => glass.buttons, onTarget: (o) => { o.userData.act(); glass.buttons.forEach((b) => b.userData.paint()); },
  onStart(m) { mode = m === 'ar' ? 'table' : 'vr'; walker.enabled = orbit.enabled = false; hero.visible = false; document.body.classList.remove('film', 'driving'); play.stop(true); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25; if (m === 'ar') { sky.visible = outer.visible = false; land.forEach((o) => { o.visible = false; }); hint(null); } else rig.position.set(PLACES[0].at[0], 0.15, PLACES[0].at[1]); sunKey = ''; lodSig = -1; },
  onPlaced() { arScale(); glass.visible = true; guide(null); },
  onEnd() { guide(null); sky.visible = outer.visible = true; land.forEach((o) => { o.visible = true; }); glass.visible = false; renderer.toneMapping = THREE.NoToneMapping; resize(); startWalk(); play.menu(); } });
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
  const K = { walk: phone ? { en: 'Left thumb walks, right thumb looks.', hi: 'बाएँ अँगूठे से चलें, दाएँ से देखें।' } : { en: 'W A S D to walk, drag to look, Shift to run.', hi: 'चलने के लिए W A S D, देखने के लिए खींचें, दौड़ने के लिए Shift।' }, drive: phone ? { en: 'Slide your left thumb to steer. Hold Go to drive. Hold Brake to stop, then to reverse. Tap the map for a route.', hi: 'मोड़ने के लिए बायाँ अँगूठा सरकाएँ। चलाने के लिए “चलो” दबाए रखें। “ब्रेक” दबाए रखें तो गाड़ी रुकेगी, फिर पीछे जाएगी। रास्ते के लिए नक्शे पर टैप करें।' } : { en: 'Arrow keys drive, Space is the handbrake, C changes the camera, R puts the car back on the road. Pick a place for a route.', hi: 'गाड़ी के लिए ऐरो कुंजियाँ, हैंडब्रेक के लिए Space, कैमरा बदलने के लिए C, गाड़ी सड़क पर वापस लाने के लिए R। रास्ते के लिए जगह चुनें।' }, air: { en: 'Drag to turn, scroll to zoom. Pick a place to land there.', hi: 'घुमाने के लिए खींचें, ज़ूम के लिए स्क्रॉल करें। किसी जगह उतरने के लिए उसे चुनें।' } }[mode]; $('keys').hidden = !K; if (K) $('keys').textContent = t(K);
}
let hood = false; addEventListener('keydown', (e) => { if (mode !== 'drive' || e.repeat) return; if (e.code === 'KeyC') { hood = !hood; if (!hood) chaseCam(0, true); } else if (e.code === 'KeyR') D.recover(); });
$('walk').addEventListener('click', () => startWalk()); $('drive').addEventListener('click', () => startDrive()); $('air').addEventListener('click', startAir); $('film').addEventListener('click', () => { film.i = film.t = 0; setMode('film'); });
$('vr').addEventListener('click', () => enter('vr')); $('ar').addEventListener('click', () => (support.ar ? enter('ar') : enterView())); $('exit').addEventListener('click', () => (view.on ? leaveView() : kit.session?.end())); $('again').addEventListener('click', () => { if (view.on) view.move(); else kit.placer.move(); glass.visible = false; });
$('hour').addEventListener('input', (e) => { hourTo = Number(e.target.value); }); i18n.listeners.push(ui);
function resize() { if (renderer.xr.isPresenting) return; const w = innerWidth, h = innerHeight; renderer.setPixelRatio(pixelScale); renderer.setSize(w, h, false); camera.aspect = w / h; if (mode === 'walk' || mode === 'drive') camera.fov = camera.aspect < 1 ? 74 : 60; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

// ---------- Frame ----------
let mapTick = 0, last = performance.now(); const eyeW = new THREE.Vector3(), eyeL = new THREE.Vector3(), look = new THREE.Vector3();
const MIDDLE = { x: 0, y: 900, z: 0 };
function step(dt, now, frame) {
  const time = now / 1000; S.uTime.value = time; const xr = renderer.xr.isPresenting || view.on; if (view.on) view.frame(); kit.frame(dt, time, frame);
  if (mode === 'film') runFilm(dt);
  else if (mode === 'walk') walker.update(dt, camera);
  else if (mode === 'drive') {
    drive(dt, time); const c1 = Math.cos(car.a), s1 = Math.sin(car.a);
    if (hood) { camera.position.set(car.x + c1 * 0.35, 1.34 + car.y, car.z - s1 * 0.35); look.set(car.x + c1 * 20, 1.0 + car.y + car.pitch * 14, car.z - s1 * 20); } else chaseCam(dt);
    camera.up.set(0, 1, 0); camera.lookAt(look); const f = (camera.aspect < 1 ? 74 : 58) + Math.min(12, Math.abs(car.v) * 0.5); camera.fov += (f - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); $('speed').firstElementChild.textContent = Math.round(Math.abs(car.v) * 3.6); if (dest && Math.hypot(dest.at[0] - car.x, dest.at[1] - car.z) < 12) { dest = null; ui(); }
  } else if (mode === 'air') { if (fly) { fly.t += dt / 3.2; const e = ease(Math.min(1, fly.t)); camera.position.lerpVectors(fly.a, fly.b, e); camera.position.y += Math.sin(e * Math.PI) * 18; camera.quaternion.slerpQuaternions(fly.qa, fly.qb, ease(Math.min(1, fly.t * 1.15))); if (fly.t >= 1) { const p = fly.p; fly = null; startWalk(p); } } else { orbit.target.x = THREE.MathUtils.clamp(orbit.target.x, -W2, W2); orbit.target.z = THREE.MathUtils.clamp(orbit.target.z, -H2, H2); orbit.target.y = Math.max(0, orbit.target.y); orbit.update(); } }
  if (mode !== 'film') hour += (hourTo - hour) * (1 - Math.exp(-dt * 1.4)); if (mode !== 'film' && document.activeElement !== $('hour')) $('hour').value = hourTo;
  hero.visible = mode === 'drive' ? !hood : hero.visible; poseCar(); applyHour(); if (falling.length) fall(dt);
  const eyeH = camera.position.y, near = xr ? 0.1 : mode === 'air' ? (fly ? THREE.MathUtils.clamp(eyeH * 0.03, 0.15, 2) : 2) : mode === 'film' ? (eyeH > 30 ? 2 : 0.25) : mode === 'drive' ? 0.3 : 0.15; if (!renderer.xr.isPresenting && Math.abs(camera.near - near) > near * 0.05) { camera.near = near; camera.updateProjectionMatrix(); }
  world.updateMatrixWorld(); S.uRoot.value.copy(world.matrixWorld).invert(); camera.updateMatrixWorld(); camera.getWorldPosition(eyeW); eyeL.copy(eyeW).applyMatrix4(S.uRoot.value); S.uEye.value.copy(eyeL); base.visible = mode === 'table'; river.scale.z = base.visible ? (H2 * 2 + 12) / (big * 2) : 1; sigPts.material.size = 0.42 * world.scale.x;
  const wide = mode === 'table' || eyeL.y > 45; shadows(eyeL, wide, now); freshSky(); lookFrom(!xr); traffic(dt, time, mode === 'table' ? MIDDLE : eyeL); lod(mode === 'table' ? MIDDLE : eyeL, wide);
  const bar = mode === 'film' && camera.aspect > 1 ? Math.max(0, 0.5 - camera.aspect / 2.39 / 2) : 0; cine.settings.letterbox += (bar - cine.settings.letterbox) * Math.min(1, dt * 3);
  if (mode === 'walk' || mode === 'drive') { cine.settings.aperture = 0.001; const d = mode === 'drive' && !hood; soft.zone.set(...(d ? [2.4, 3.9, 55, 240] : [0.4, 1.1, 40, 190])); soft.amount.set(0.007, d ? 0.0036 : 0.0032); if (++mapTick % 4 === 0) drawMap(); } else soft.zone.w = 0;
  if (xr) renderer.render(scene, camera); else cine.render(scene, camera, time);
}
await fontsReady(); initLang($('lang')); ui(); resize(); setMode('film'); applyHour(); freshSky(); await cine.warm(scene, camera); $('load').classList.add('done'); setTimeout(() => { $('load').hidden = true; }, 1200);
run(renderer, { draw: (dt, now, frame) => { last = now; step(dt, now, frame); }, slower: () => { if (pixelScale > 0.62) { pixelScale *= 0.85; resize(); } }, resting: () => mode === 'film' });
window.sample = { stage: { renderer, step: (dt, f = null) => { last += dt * 1000; step(dt, last, f); }, frameFns: [] }, film, startWalk, startDrive, startAir, setMode, car, walker, PLACES, setHour: (h) => { hour = hourTo = h; }, camera, cine, orbit, SHOTS, kit, view, enterView, arInfo: () => (view.on ? { way: 'camera view', ...view.info } : { way: mode === 'table' ? 'WebXR' : mode, ...kit.placer.info }), hoodOn: (v) => { hood = v; }, goTo, world, S, D, cam, sun, moving, lodNow: () => placed.map((o) => o.level), only: (f) => scene.traverse(f) };
