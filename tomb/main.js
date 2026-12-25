import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { run } from '../assets/pace.js';
import { CameraView } from '../assets/look.js';
import { arGuide } from '../assets/arguide.js';
import { Cine, Walker } from '../assets/cine.js';
import { TextPanel, ARPlacer, startAR, xrSupport, fontsReady, initLang, i18n, t } from '../assets/common.js';
import { shared, weather } from './stone.js';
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
sun.shadow.mapSize.setScalar(phone ? 2048 : 4096);
sun.shadow.autoUpdate = false;
scene.add(sun, sun.target);
function aimSun() {
  const s = world.scale.x, c = B(0, 17, -4).multiplyScalar(s).applyQuaternion(world.quaternion).add(world.position), d = SUN.clone().applyQuaternion(world.quaternion), r = 23 * s;
  sun.target.position.copy(c); sun.position.copy(c).addScaledVector(d, 45 * s);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1 * s, far: 95 * s }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.022 * s; sun.shadow.bias = -0.0004; sun.shadow.radius = 1.6; sun.shadow.needsUpdate = true;
}
const torch = new THREE.PointLight('#ff9a4a', 0, 11, 1.7);   // carried by the visitor after dark
scene.add(torch);

// ---------- Load ----------
const bar = $('bar'), manager = new THREE.LoadingManager();
manager.onProgress = (_, a, b) => { bar.style.transform = `scaleX(${a / Math.max(b, 11)})`; };
const ktx = new KTX2Loader(manager).setTranscoderPath('../vendor/three/addons/libs/basis/').detectSupport(renderer);
const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
const tex = async (name, { srgb = false, repeat = true } = {}) => { const x = await ktx.loadAsync(`assets/${name}.ktx2`); x.wrapS = x.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = repeat ? 8 : 4; if (repeat) x.repeat.setScalar(16); x.needsUpdate = true; return x; };
const pbr = async (n, normal = 1) => { const [map, nrm, orm] = await Promise.all([tex(`${n}_col`, { srgb: true }), tex(`${n}_nrm`), tex(`${n}_orm`)]); return { map, normalMap: nrm, normalScale: new THREE.Vector2(normal, -normal), aoMap: orm, roughnessMap: orm, aoMapIntensity: 1 }; };

const [model, wall, flr, trim, rock, bark, lmA, lmB, trees] = await Promise.all([
  gltf.loadAsync('assets/tomb.glb'), pbr('wall'), pbr('floor'), pbr('trim', 1.15), pbr('rock', 0.7), pbr('bark'), tex('lmA', { repeat: false }), tex('lmB', { repeat: false }),
  new THREE.TextureLoader(manager).loadAsync('assets/trees.webp'),
]);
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
  rock: weather(std({ ...rock, normalScale: new THREE.Vector2(0.4, -0.4) }), { vertexLight: true }), bark: weather(std(bark), { kind: 'plain', vertexLight: true }),
  trimV: weather(std(trim), { vertexLight: true }), floorV: weather(std(flr), { vertexLight: true }), wallV: weather(std(wall), { vertexLight: true }),
  leaf: weather(std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.25 }), { kind: 'leaf', vertexLight: true }),
  brass: weather(std({ color: '#c08e3e', roughness: 0.30, metalness: 1, envMap: envMetal, envMapIntensity: 0.9 }), { kind: 'plain', vertexLight: true }),
  gold: weather(std({ color: '#eaa93f', roughness: 0.25, metalness: 1, envMap: envMetal, envMapIntensity: 1.7, side: THREE.DoubleSide, emissive: '#ff9a2e', emissiveIntensity: 0 }), { kind: 'gold', vertexLight: true }),
};
let lotus;
const treeParts = [];
model.scene.traverse((o) => {
  if (!o.isMesh) return;
  const v = o.geometry.attributes._la, name = o.material.name;
  o.material = mats[v && mats[`${name}V`] ? `${name}V` : name];
  if (name === 'leaf' && o.geometry.attributes.color) { const c = o.geometry.attributes.color; if (!c.userData) { c.userData = 1; } }
  o.castShadow = !/^leaves|lotus|lamps/.test(o.name); o.receiveShadow = name !== 'gold';
  if (/^tree/.test(o.name)) treeParts.push(o);
  if (/^lotus/.test(o.name)) lotus = o;
});
world.add(model.scene);
// Dark earth behind the masonry, so hairline joints never show daylight.
{ const earth = new THREE.MeshBasicMaterial({ color: '#120d08', side: THREE.DoubleSide }), wallE = (w, h, x, y, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), earth); m.position.set(x, y, z); m.rotation.y = ry; world.add(m); };
  for (const s of [-1, 1]) wallE(31, 11.6, s * 4.42, -6.05, -15.2, Math.PI / 2); wallE(8.8, 11.6, 0, -6.05, 0.06, 0); for (const s of [-1, 1]) wallE(1.6, 11.6, s * 4.25, -6.05, -30.42, 0);
  const a0 = Math.asin(3.45 / 5.16), pit = new THREE.Mesh(new THREE.CylinderGeometry(5.16, 5.16, 11.6, 64, 1, true, Math.PI + 0 + a0 - Math.PI, 2 * Math.PI - 2 * a0), earth); pit.position.set(0, -6.05, -34); world.add(pit); const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 42).rotateX(-Math.PI / 2), earth); floor.position.set(0, -11.85, -19); world.add(floor); }
shared.uRoot.value.identity();

// Trees that stand around the well: real ones close by, painted cards in the distance.
const placeTrees = [[9.5, 44.5, 2, 1.15], [-13.5, 38.5, 0.7, 1], [12, 33, 3.6, 1.1], [4, 51, 4.4, 1.25], [-13, 30, 5.2, 1.1]].slice(0, phone ? 3 : 5);
const forest = new THREE.Group();
for (const src of treeParts) {
  const m = new THREE.InstancedMesh(src.geometry, src.material, placeTrees.length);
  src.updateWorldMatrix(true, false);
  placeTrees.forEach(([x, y, a, k], i) => m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(B(x, y, 0)).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(B(6.1, -21.6, 0))).multiply(src.matrixWorld)));
  m.castShadow = true; m.frustumCulled = false; forest.add(m);
}
trees.colorSpace = THREE.SRGBColorSpace; trees.anisotropy = 4;
const cards = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.47, 0), new THREE.ShaderMaterial({
  transparent: false, side: THREE.DoubleSide, uniforms: { map: { value: trees }, night: { value: 0 } },
  vertexShader: 'attribute float cell; varying vec2 vUv; varying float vD; void main(){ vUv = vec2((uv.x + cell) / 3.0, uv.y); vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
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
const water = new Reflector(waterGeo, { textureWidth: phone ? 512 : 1024, textureHeight: phone ? 512 : 1024, clipBias: 0.002, multisample: 0, shader: {
  name: 'Water', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, uNoise: { value: null }, deep: { value: new THREE.Color(0.012, 0.045, 0.036) }, tint: { value: new THREE.Color(0.1, 0.12, 0.1) }, mirror: { value: 1 } },
  vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vW, vV; varying vec2 vP; void main(){ vUvR = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vV = cameraPosition - w.xyz; vP = position.xy; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: waterFrag } });
water.material.transparent = true; water.material.depthWrite = false;
water.material.uniforms.uNoise.value = shared.uNoise.value;
water.rotation.x = -Math.PI / 2; water.position.set(0, WATER_Y, -33.6); water.renderOrder = 2;
world.add(water);
const mirrorHook = water.onBeforeRender;
water.onBeforeRender = (...a) => { if (renderer.xr.isPresenting || xr.mode === 'ar') return; const was = [outside.visible, dust.visible]; dust.visible = false; mirrorHook.apply(water, a); [outside.visible, dust.visible] = was; };

// ---------- Flames, dust, fireflies, falling leaves, birds ----------
const FLAMES = LAMPS.map(([x, y, z]) => new THREE.Vector3(x, y + 1.05, z));
const flame = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.34).translate(0, 0.12, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time: shared.uTime, on: { value: new Float32Array(8) } },
  vertexShader: 'uniform float time, on[8]; varying vec2 vUv; varying float vOn, vS; void main(){ vUv = uv; int k = gl_InstanceID; vOn = on[k]; vS = float(k) * 7.3; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(modelMatrix[0].xyz); c.xy += position.xy * s * vOn; gl_Position = projectionMatrix * c; }',
  fragmentShader: 'uniform float time; varying vec2 vUv; varying float vOn, vS; void main(){ vec2 p = vec2(vUv.x - 0.5, vUv.y); p.x += sin(p.y * 9.0 - time * 9.0 + vS) * 0.05 * p.y + sin(time * 5.0 + vS) * 0.03 * p.y; float w = 0.26 * pow(max(p.y + 0.03, 0.0), 0.35) * pow(max(1.0 - p.y * (1.06 + 0.10 * sin(time * 11.0 + vS)), 0.0), 0.9); float d = abs(p.x) / max(w, 0.001); float a = smoothstep(1.0, 0.25, d) * step(0.0, 1.0 - p.y); vec3 c = mix(vec3(7.0, 2.0, 0.35), vec3(12.0, 8.0, 3.2), smoothstep(0.9, 0.1, d) * smoothstep(0.9, 0.2, p.y)); c = mix(vec3(0.6, 0.9, 3.0), c, smoothstep(0.02, 0.16, p.y)); gl_FragColor = vec4(c * a * vOn, a * vOn); }' }), 8);
FLAMES.forEach((p, i) => flame.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z))); flame.frustumCulled = false; flame.renderOrder = 6; world.add(flame);

const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: 1500 }, () => Math.random()), 3)), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time: shared.uTime, eye: { value: new THREE.Vector3() }, night: { value: 0 }, px: { value: 800 }, sunVP: { value: new THREE.Matrix4() }, tSun: { value: null } },
  vertexShader: `uniform float time, night, px; uniform vec3 eye; uniform mat4 sunVP; uniform sampler2D tSun; varying float vA; varying vec3 vC;
    void main(){ vec3 q = position * 9.0 + vec3(sin(time * 0.11 + position.y * 20.0), -time * 0.045 + sin(time * 0.17 + position.x * 30.0) * 0.4, cos(time * 0.09 + position.z * 25.0)) * 0.8; q = mod(q - eye, 9.0) - 4.5 + eye; vec4 s = sunVP * vec4(q, 1.0); vec3 u = s.xyz * 0.5 + 0.5; float lit = step(u.z - 0.0012, texture2D(tSun, u.xy).r);
      float fire = step(0.9, fract(position.x * 91.7)); float blink = pow(max(sin(time * (0.6 + fract(position.y * 13.0)) + position.z * 60.0), 0.0), 6.0); vC = mix(vec3(1.0, 0.86, 0.62) * lit, vec3(0.75, 1.0, 0.25) * 5.0 * blink * fire, night); vec4 mv = viewMatrix * vec4(q, 1.0); float d = -mv.z; vA = smoothstep(0.15, 0.7, d) * smoothstep(4.5, 3.0, d) * (0.25 + 0.75 * fract(position.z * 47.0)); gl_PointSize = clamp(px * mix(0.0045, 0.012, night * fire) / d, 1.0, 14.0); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: 'varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * vA * smoothstep(1.0, 0.1, d) * 0.9, 1.0); }' }));
dust.frustumCulled = false; dust.renderOrder = 7; scene.add(dust);

const FALL = 70, fall = new THREE.InstancedMesh(new THREE.CircleGeometry(0.028, 5).scale(1.5, 0.8, 1), std({ color: '#7d5a22', side: THREE.DoubleSide, roughness: 0.7 }), FALL);
const fallP = Array.from({ length: FALL }, (_, i) => ({ x: (Math.random() - 0.5) * 6.6, z: -(i % 2 ? 29 + Math.random() * 9 : 9 + Math.random() * 14), o: Math.random(), s: 0.05 + Math.random() * 0.05, r: Math.random() * 6 })); fall.frustumCulled = false; world.add(fall);
const birds = new THREE.InstancedMesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.16, 0, 0, -0.14, 0.42, 0, 0, 0, 0, 0.16, -0.42, 0, 0, 0, 0, -0.14, 0.05, 0, -0.12, 0, 0, -0.34, -0.05, 0, -0.12], 3)), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { time: shared.uTime, night: { value: 0 } }, vertexShader: 'uniform float time; void main(){ float k = float(gl_InstanceID); vec3 p = position; p.y += abs(p.x) * 0.9 * sin(time * (8.0 + mod(k, 3.0)) + k * 1.7) * smoothstep(-0.2, 0.7, sin(time * 0.6 + k)); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0); }', fragmentShader: 'uniform float night; void main(){ gl_FragColor = vec4(vec3(0.05, 0.045, 0.04) * (1.0 - night), 1.0); }' }), 16);
birds.frustumCulled = false; outside.add(birds);

// Light shafts for headset and AR views, where the film camera is off.
const beamLen = 15, beam = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.55, beamLen, 40, 1, true).translate(0, beamLen / 2, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { time: shared.uTime, k: { value: 0 }, uNoise: shared.uNoise },
  vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform float time, k; uniform sampler2D uNoise; varying vec2 vUv; varying vec3 vN, vV; void main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.4); float s = texture2D(uNoise, vec2(vUv.x * 2.0, vUv.y * 0.12 + time * 0.004)).r; s = 0.35 + 0.9 * smoothstep(0.35, 0.75, s); gl_FragColor = vec4(vec3(1.0, 0.84, 0.58) * e * s * k * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.75, vUv.y) * 0.16, 1.0); }' }));
beam.position.copy(B(0, 34, -9.5)); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN); beam.visible = false; beam.renderOrder = 8; world.add(beam);

// ---------- Light state ----------
const state = { hour: 0, hourTo: 0, lamp: [0, 0, 0, 0], lampTo: [0, 0, 0, 0], open: 0 };   // hour: 0 afternoon, 1 night
const C1 = new THREE.Color(), C2 = new THREE.Color();
const vol = cine.mVol.uniforms;
function applyLight(time) {
  const h = state.hour, day = 1 - THREE.MathUtils.smoothstep(h, 0.15, 0.75), dusk = Math.exp(-(((h - 0.45) / 0.18) ** 2)), xr = renderer.xr.isPresenting || document.body.classList.contains('in-ar');
  sun.color.set('#ffdfb4').lerp(C1.set('#ffb684'), Math.min(1, h * 2)).lerp(C2.set('#8fb0e0'), THREE.MathUtils.smoothstep(h, 0.7, 1));
  sun.intensity = 6.2 * day + 0.30 * THREE.MathUtils.smoothstep(h, 0.75, 1);
  shared.uBounce.value.copy(sun.color).multiplyScalar((sun.intensity / 5) * 4.6);
  shared.uSky.value.setRGB(0.62, 0.80, 1.08).multiplyScalar(2.5 * day + 0.03).add(C1.setRGB(0.55, 0.30, 0.26).multiplyScalar(dusk * 0.7)).add(C2.setRGB(0.24, 0.38, 0.70).multiplyScalar(h));
  shared.uSunLit.value = day; shared.uSunDir.value.copy(SUN); shared.uEnvK.value = 0.12 + 0.88 * day;
  const fl = (i) => 0.86 + 0.10 * Math.sin(time * 7.3 + i * 5) + 0.07 * Math.sin(time * 13.7 + i * 9), L = state.lamp.map((v, i) => v * fl(i)), k = 0.55 + 0.45 * h;
  shared.uLand.value.set(L[0], L[1], L[2]).multiplyScalar(0.62 * k); shared.uCham.value = (L[3] * 0.75 + state.open * 0.45) * 1.25 * k;
  flame.material.uniforms.on.value.set([L[0], L[0], L[1], L[1], L[2], L[2], L[3], L[3]]);
  mats.gold.emissiveIntensity = state.open * (0.62 + 0.12 * Math.sin(time * 1.7)) + 0.012;
  for (const m of [sky.material, cards.material, land.material, dust.material, birds.material]) m.uniforms.night.value = h > 0 ? THREE.MathUtils.smoothstep(h, 0.25, 0.95) : 0;
  torch.intensity = walkMode && !xr ? 5.5 * THREE.MathUtils.smoothstep(h, 0.5, 0.95) * fl(3) : 0;
  water.material.uniforms.tint.value.setRGB(0.10 * day + 0.01, 0.12 * day + 0.012, 0.10 * day + 0.014);
  beam.material.uniforms.k.value = day; 
  const s = cine.settings; s.scatterTop = 1.5; s.fogDensity = 0.013 + 0.012 * h; s.sunScatter = 1; vol.sunCol.value.copy(sun.color).multiplyScalar(sun.intensity * 0.62);
  s.ambientScatter.setRGB(0.040, 0.050, 0.055).multiplyScalar(day).add(C1.setRGB(0.006, 0.010, 0.018).multiplyScalar(h)); s.exposure = 1.18 + 0.95 * h; s.threshold = 1.1;
  s.shadowTint.set(0.95 - 0.05 * h, 1.0, 1.07 + 0.08 * h); s.lightTint.set(1.05, 1.0, 0.93);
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
function startFilm() { film.on = true; film.i = 0; film.t = 0; walkMode = walker.enabled = false; state.lamp.fill(0); state.lampTo.fill(0); state.open = 0; state.openTo = 0; document.body.classList.add('film'); $('caption').classList.remove('on'); ui(); }
function startWalk(x = 0, y = -5.2) {
  if (film.on) { state.lamp.fill(0); state.lampTo.fill(0); state.open = state.openTo = 0; film.on = false; setHour(0.02, true); }
  walkMode = walker.enabled = true; walker.place(x, -y, 0, -0.06); camera.fov = camera.aspect < 1 ? 74 : 58; camera.updateProjectionMatrix(); document.body.classList.remove('film');
  cine.settings.fade = 0; cine.settings.aperture = 0; canvas.focus({ preventScroll: true }); say(STORY.start, 8000); ui();
}

// ---------- Picking lamps ----------
const ray = new THREE.Raycaster(), hits = FLAMES.map((p, i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.5, 8), new THREE.MeshBasicMaterial({ visible: false })); m.position.copy(p).y -= 0.4; m.userData.group = i >> 1; world.add(m); return m; });
walker.onTap = (e) => {
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const h = ray.intersectObjects(hits)[0]; if (h && h.distance < 9) light(h.object.userData.group);
};
walker.onStick = (s) => { const k = $('stick'); k.hidden = !s; if (s) { k.style.left = `${s.x}px`; k.style.top = `${s.y}px`; k.firstElementChild.style.transform = `translate(${s.dx * 40}px, ${s.dy * 40}px)`; } };
let near = -1;
addEventListener('keydown', (e) => { if (e.code === 'KeyF' && walkMode && near >= 0) light(near); if (e.code === 'Escape' && film.on) startWalk(); });

// ---------- Headset and phone AR ----------
const caption3d = new TextPanel(1.5, 0.42, { px: 1024, body: 58, title: 50, bg: '#1d241ee6' }); caption3d.visible = false; scene.add(caption3d);
const hands = [0, 1].map((i) => { const c = renderer.xr.getController(i); const arc = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 24), 3)), new THREE.LineBasicMaterial({ color: '#ffd39a', transparent: true, opacity: 0.8 })); arc.frustumCulled = false; arc.visible = false; scene.add(arc); c.userData = { arc, aiming: false }; rig.add(c);
  c.addEventListener('connected', (e) => { c.userData.src = e.data; }); c.addEventListener('disconnected', () => { c.userData.src = null; arc.visible = spot.visible = false; });
  c.addEventListener('selectstart', () => { if (xr.mode === 'vr') { const g = lampAt(c); if (g >= 0) light(g); else c.userData.aiming = true; } });
  c.addEventListener('selectend', () => { if (c.userData.aiming) { c.userData.aiming = false; arc.visible = false; if (spot.visible && c.userData.to) { const p = c.userData.to, off = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).sub(rig.position); rig.position.set(p.x - off.x, height(p.x, p.z), p.z - off.z); sound.step(); } spot.visible = false; } });
  c.addEventListener('select', () => { if (xr.mode !== 'ar') return; if (performance.now() - (placer.pinched ?? 0) < 400) return; if (placer.placing) { placer.place(); return; } ray.setFromXRController(c); const h = ray.intersectObjects([...hits, ...glass.buttons], false)[0]; if (h?.object.userData.act) h.object.userData.act(); else if (h) light(h.object.userData.group); });
  return c; });
const lampInHand = new THREE.Group(); // a small brass oil lamp carried in VR
{ const pts = [[0, 0], [0.03, 0], [0.034, 0.006], [0.012, 0.016], [0.010, 0.04], [0.02, 0.05], [0.045, 0.062], [0.052, 0.075], [0.047, 0.076], [0.03, 0.066], [0, 0.064]].map(([x, y]) => new THREE.Vector2(x, y)); lampInHand.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 32), std({ color: '#c79a4a', roughness: 0.3, metalness: 1 }))); const l = new THREE.PointLight('#ff9a4a', 0.9, 7, 1.8); l.position.y = 0.14; lampInHand.add(l); const f = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 10).scale(1, 2.4, 1), new THREE.MeshBasicMaterial({ color: '#ffd18a', toneMapped: false })); f.position.y = 0.092; lampInHand.add(f); lampInHand.position.set(0, 0, -0.06); lampInHand.visible = false; hands[1].add(lampInHand); }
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
placer.onSettle = () => arScale(); placer.fit = (drop, away) => THREE.MathUtils.clamp(away / 1.5, 0.3, 1.2);
function arScale() { world.scale.setScalar((ar.big ? 1 / 9 : 1 / 22) * (view.on ? view.size : placer.size)); world.updateMatrixWorld(true); aimSun(); dockGlass(); }
function dockGlass() { const k = view.on ? Math.max(1, view.size) : THREE.MathUtils.clamp(placer.size, 0.4, 1.3); glass.scale.setScalar(view.on ? 1 : Math.min(k, 1)); v1.set(ar.big ? 1.05 : 0.62, 0.52, -0.42).multiplyScalar(k).applyQuaternion(world.quaternion).add(world.position); glass.position.copy(v1); glass.quaternion.copy(world.quaternion); }
const plaza = model.scene.children.filter((o) => /^plaza__floor/.test(o.name));
const guide = arGuide($('overlay'), 'floor', (drop) => (view.on ? view.place() : placer.place(drop))); placer.onState = guide;
const view = new CameraView({ scene, camera, world, canvas, video: $('cam'), pinch: 'size', turn: true, onState: guide, onSize: () => arScale(), onPlaced: () => { arScale(); glass.visible = true; paint(); guide(null); sound.bloom(); } });
/** Leaves only the well itself, seen through its opening. */
function floorOnly(on) { outside.visible = sky.visible = !on; plaza.forEach((o) => { o.visible = !on; }); mask.visible = on; dust.visible = !on; water.material.uniforms.mirror.value = on ? 0 : 1; if (on) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.5; } else renderer.toneMapping = THREE.NoToneMapping; }
async function enterView() {
  try { sound.start(); await view.start(); } catch (err) { console.error(err); view.stop(); guide(null); hint({ en: 'The camera and motion need your permission. Allow them, then try again.', hi: 'कैमरा और मोशन की अनुमति चाहिए। अनुमति देकर फिर कोशिश करें।' }); setTimeout(() => hint(null), 5000); return; }
  film.on = false; walkMode = walker.enabled = false; xr.mode = 'ar'; document.body.classList.remove('film'); floorOnly(true); beam.visible = true; setHour(0.02, true); hint(null);
}
function leaveView() { guide(null); view.stop(); xr.mode = null; world.scale.setScalar(1); world.updateMatrixWorld(true); camera.position.set(0, 0, 0); floorOnly(false); glass.visible = beam.visible = false; resize(); aimSun(); startWalk(); }
canvas.addEventListener('pointerup', (e) => { if (!view.on || view.placing || performance.now() - (view.justPlaced ?? 0) < 350 || view.moved > 14) return; ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera); const h = ray.intersectObjects([...hits, ...glass.buttons], false)[0]; if (h?.object.userData.act) h.object.userData.act(); else if (h) light(h.object.userData.group); });
async function enterXR(mode) {
  const isAR = mode === 'ar';
  try {
    sound.start();
    const init = { optionalFeatures: ['local-floor', 'hand-tracking'] };
    const session = isAR ? await startAR($('overlay')) : await navigator.xr.requestSession('immersive-vr', init);
    film.on = false; walkMode = walker.enabled = false; Object.assign(xr, { mode, session }); document.body.classList.remove('film'); document.body.classList.add(isAR ? 'in-ar' : 'in-vr');
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.5; renderer.xr.setReferenceSpaceType(isAR ? 'local' : 'local-floor'); if (isAR && phone) renderer.xr.setFramebufferScaleFactor(0.7);
    water.material.uniforms.mirror.value = 0; dust.visible = !isAR; beam.visible = true;
    session.addEventListener('end', () => { guide(null); placer.stop(); world.scale.setScalar(1); world.updateMatrixWorld(true); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); camera.position.set(0, 0, 0);
      outside.visible = sky.visible = true; plaza.forEach((o) => { o.visible = true; }); mask.visible = glass.visible = beam.visible = lampInHand.visible = caption3d.visible = false; dust.visible = true; scene.fog = null; renderer.toneMapping = THREE.NoToneMapping; water.material.uniforms.mirror.value = 1;
      Object.assign(xr, { mode: null, session: null }); document.body.classList.remove('in-ar', 'in-vr'); resize(); aimSun(); startWalk(); });
    await renderer.xr.setSession(session);
    if (isAR) { outside.visible = sky.visible = false; plaza.forEach((o) => { o.visible = false; }); mask.visible = true; setHour(0.02, true); hint(null); await placer.start(session, () => { arScale(); glass.visible = true; paint(); guide(null); sound.bloom(); }); } else { setHour(0.02, true); state.lampTo.fill(0); state.openTo = 0; rig.position.set(0, 0, 4.6); lampInHand.visible = true; aimSun(); say(STORY.start, 9000); }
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
  const presenting = renderer.xr.isPresenting || view.on; if (view.on) view.frame();
  for (const fn of stageLike.frameFns) fn(dt, time, frame);
  if (film.on) runFilm(dt); else if (walkMode && !presenting) walker.update(dt, camera); else if (xr.mode === 'vr') vrInput(dt);
  if (!film.on) state.hour += (state.hourTo - state.hour) * (1 - Math.exp(-dt * 0.55));
  state.lamp.forEach((v, i) => { state.lamp[i] += (state.lampTo[i] - v) * (1 - Math.exp(-dt * 2.2)); }); state.open += ((state.openTo ?? 0) - state.open) * (1 - Math.exp(-dt * 0.9));
  world.updateMatrixWorld(); shared.uRoot.value.copy(world.matrixWorld).invert(); applyLight(time);
  cine.settings.letterbox += ((film.on && camera.aspect > 1 ? Math.max(0, 0.5 - camera.aspect / 2.39 / 2) : 0) - cine.settings.letterbox) * Math.min(1, dt * 3);
  
  camera.getWorldPosition(v1); torch.position.copy(v1).add(v2.set(0.28, -0.25, -0.35).applyQuaternion(camera.getWorldQuaternion(q1))); dust.material.uniforms.eye.value.copy(v1);
  const M = new THREE.Matrix4(), E = new THREE.Euler();
  fallP.forEach((p, i) => { const k = (time * p.s + p.o) % 1, y = 2 - k * 11.5, x = p.x + Math.sin(time * 0.7 + p.r) * 0.35; M.makeRotationFromEuler(E.set(time * 1.3 + p.r, time * 0.8 + p.r * 2, Math.sin(time + p.r))); M.setPosition(x, y, p.z); if (y < height(x, p.z) + 0.02) M.makeScale(0, 0, 0); fall.setMatrixAt(i, M); }); fall.instanceMatrix.needsUpdate = true;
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
await fontsReady(); initLang($('lang')); paint();
world.updateMatrixWorld(true); aimSun(); cine.bakeSun(scene, SUN, B(0, 20, -3), 27, phone ? 2048 : 4096, [sky, dust, cards, water, fall, birds, land, flame, beam]);
dust.material.uniforms.sunVP.value = vol.sunVP.value; dust.material.uniforms.tSun.value = vol.tSun.value;
resize(); startFilm(); $('load').classList.add('done'); setTimeout(() => { $('load').hidden = true; }, 1200);
run(renderer, { draw: (dt, now, frame) => { last = now; step(dt, now, frame); }, slower: () => { if (pixelScale > 0.62) { pixelScale *= 0.85; resize(); } }, resting: () => film.on });
window.sample = { stage: { renderer, step: (dt, f = null) => { last += dt * 1000; step(dt, last, f); }, frameFns: [] }, film, state, startWalk, startFilm, walker, light, setHour, SHOTS, camera, cine, world, xr, arScale, shared, view, enterView, placer, arInfo: () => (view.on ? { way: 'camera view', ...view.info } : { way: xr.mode === 'ar' ? 'WebXR' : xr.mode ?? 'screen', ...placer.info }) };
