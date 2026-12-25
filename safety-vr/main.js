import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { run } from '../assets/pace.js';
import { Cine } from '../assets/cine.js';
import { XRKit, Glass } from '../assets/xr.js';
import { CameraView } from '../assets/look.js';
import { arGuide } from '../assets/arguide.js';
import { playMode } from '../assets/play.js';
import { TextPanel, fontsReady, i18n, t, initLang } from '../assets/common.js';
import { F, REFLECT, Flames, Sprites, Embers } from './fire.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id), V = (x, y, z) => new THREE.Vector3(x, y, z), rand = (a, b) => a + Math.random() * (b - a), ss = THREE.MathUtils.smoothstep;
const phone = matchMedia('(pointer: coarse)').matches, low = new URLSearchParams(location.search).get('q') === 'low' || (phone && innerWidth < 900);
const canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.xr.enabled = true; renderer.setClearColor(0, 0);
let pixelScale = low ? Math.min(devicePixelRatio, 1.25) : Math.min(devicePixelRatio, 1.5, Math.max(1, 1920 / innerWidth));
renderer.setPixelRatio(pixelScale);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, 0.04, 40), rig = new THREE.Group(); rig.add(camera); scene.add(rig);
const cine = new Cine(renderer, { quality: low ? 0.5 : 1 }), sound = new Sound();

// ---------- Loading ----------
const manager = new THREE.LoadingManager(); manager.onProgress = (_, a, b) => { $('bar').style.transform = `scaleX(${a / b})`; };
const ktx = new KTX2Loader(manager).setTranscoderPath('../vendor/three/addons/libs/basis/').detectSupport(renderer), img = new THREE.TextureLoader(manager), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const tex = async (url, srgb) => { const x = await ktx.loadAsync(url); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = aniso; x.repeat.set(16, 16); if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
const pbr = async (n, k) => { const [map, normalMap, orm] = await Promise.all([tex(`${n}_col.ktx2`, true), tex(`${n}_nrm.ktx2`), tex(`${n}_orm.ktx2`)]); return { map, normalMap, normalScale: new THREE.Vector2(k, -k), roughnessMap: orm, roughness: 1 }; };
const [gltf, wall, floor, conc, signs, flameTex, puffTex] = await Promise.all([
  new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).loadAsync('assets/fire.glb'), pbr('assets/fwall', 0.8), pbr('assets/ffloor', 0.8), pbr('../city-twin/assets/conc', 0.6), ktx.loadAsync('assets/fsign_col.ktx2'), img.loadAsync('assets/flame.jpg'), img.loadAsync('assets/puff.jpg'), fontsReady(),
]);
signs.colorSpace = THREE.SRGBColorSpace; signs.anisotropy = aniso;
for (const x of [flameTex, puffTex]) { x.flipY = false; x.colorSpace = THREE.NoColorSpace; x.minFilter = THREE.LinearMipmapLinearFilter; x.generateMipmaps = true; }
F.uFlame.value = flameTex;
const { scale: [sLamp, sFire], lamps: tipB } = [gltf.parser.json.extras, gltf.parser.json.asset?.extras, gltf.userData].find((o) => o?.scale);

// ---------- Surfaces ----------
const S = { uLamp: { value: new THREE.Color() }, uFireC: { value: new THREE.Color() }, uRed: { value: 0 }, uScale: { value: new THREE.Vector2(sLamp, sFire) }, uSoft: { value: new THREE.Color() } };
const NOISE = `float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); } float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
/** kind: wall, floor, metal, paint, sign. baked: vertex light from the room; otherwise a soft fill. */
function shade(mat, kind, baked) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, S, F);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vKp; ${baked ? 'attribute vec4 _la; varying vec4 vLa;' : ''}`).replace('#include <project_vertex>', `#include <project_vertex>\nvKp = transformed; ${baked ? 'vLa = _la;' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 uLamp, uFireC, uSoft; uniform vec2 uScale; uniform float uRed; varying vec3 vKp; ${baked ? 'varying vec4 vLa;' : ''}\n${NOISE}\n${REFLECT}\nfloat gAO = 1.0, gN = 0.5;`)
      .replace('#include <color_fragment>', `gAO = ${baked ? '1.0' : 'vColor.a'}; diffuseColor.rgb *= vColor.rgb * vColor.rgb * 1.3; gN = n3(vKp * 3.1) * 0.6 + n3(vKp * vec3(9.0, 2.2, 9.0)) * 0.4;
        ${kind === 'metal' || kind === 'paint' ? `float fine = n3(vKp * 46.0); float drip = smoothstep(0.62, 0.92, n3(vKp * vec3(24.0, 1.1, 24.0))); diffuseColor.rgb *= mix(0.86, 1.07, gN) * (0.97 + 0.06 * fine); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.56, 0.50), drip * ${kind === 'metal' ? '0.30' : '0.05'}); { float dusty = max(0.0, normalize(cross(dFdx(vKp), dFdy(vKp))).y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.30, 0.27), dusty * smoothstep(0.35, 0.8, gN) * ${kind === 'metal' ? '0.30' : '0.05'}); }` : ''}
        ${kind === 'wall' ? 'diffuseColor.rgb *= mix(0.90, 1.05, gN) * mix(0.80, 1.0, smoothstep(0.0, 0.45, vKp.y + gN * 0.2));' : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${kind === 'metal' ? 'roughnessFactor = clamp(roughnessFactor + (gN - 0.5) * 0.28 + 0.08 * fine, 0.12, 1.0);' : ''}`)
      .replace('#include <lights_fragment_maps>', `
        vec3 kN = inverseTransformDirection(normal, viewMatrix), kV = inverseTransformDirection(geometryViewDir, viewMatrix);
        ${baked ? 'vec4 la = vLa * vLa; vec3 rad = la.rgb * uScale.x * uLamp + la.a * uScale.y * uFireC / (1.0 + 0.30 * la.a * uScale.y); rad += uRed * vec3(1.0, 0.03, 0.015) * (0.07 + 0.38 / (1.0 + 1.3 * dot(vKp - vec3(-0.62, 2.45, -2.7), vKp - vec3(-0.62, 2.45, -2.7))));' : 'vec3 rad = uSoft * (0.55 + 0.45 * kN.y) * gAO;'}
        irradiance += rad * PI;
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
          float occ = clamp(dot(rad, vec3(1.4)), 0.05, 1.2) * mix(0.35, 1.0, gAO); radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * occ;
        #endif
        ${kind === 'wall' ? '' : `if (material.roughness < 0.8) { vec3 R = reflect(-kV, kN); ${kind === 'floor' ? 'R = normalize(R + vec3(0.0, 0.0, 0.0));' : ''} radiance += fireMirror(vKp, R, material.roughness) * ${kind === 'floor' ? '1.35' : '0.75'} * mix(0.3, 1.0, gAO) * smoothstep(0.8, 0.35, material.roughness); }`}`);
  };
  mat.customProgramCacheKey = () => `fire-${kind}-${baked}`; return mat;
}
const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
const make = (baked) => ({
  plaster: shade(std({ ...wall, metalness: 0 }), 'wall', baked), pave: shade(std({ ...floor, metalness: 0 }), 'floor', baked), conc: shade(std({ ...conc, metalness: 0 }), 'wall', baked),
  metal: shade(std({ roughness: 0.42, metalness: 0.12 }), 'metal', baked), paint: shade(std({ roughness: 0.16, metalness: 0.02 }), 'paint', baked), cloth: shade(std({ roughness: 0.92 }), 'wall', baked),
  sign: shade(std({ map: signs, roughness: 0.34, emissiveMap: signs, emissive: '#fff', emissiveIntensity: 0 }), 'paint', baked),
});
const bakedM = make(true), plainM = make(false), battenM = new THREE.MeshBasicMaterial({ color: '#fff' }), pilotM = new THREE.MeshBasicMaterial({ vertexColors: true });
const parts = {}, room = new THREE.Group(), kit = new THREE.Group(); scene.add(room, kit);
gltf.scene.updateMatrixWorld(true);
for (const n of [...gltf.scene.children]) {
  const [name, kind] = n.name.split('__'), m = n.isMesh ? n : n.children[0], g = m.geometry.clone();
  // Positions are packed as whole numbers; open them up so everything shares one coordinate space.
  const p = g.attributes.position, out = new Float32Array(p.count * 3), v = V(0, 0, 0); for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(out, i * 3); g.setAttribute('position', new THREE.BufferAttribute(out, 3)); g.computeBoundingSphere(); g.computeBoundingBox();
  const mat = kind === 'lamp' ? (name === 'room' ? pilotM : pilotM) : (name === 'room' ? bakedM : plainM)[kind], o = new THREE.Mesh(g, mat); o.name = n.name; (parts[name] ??= new THREE.Group()).add(o);
}
room.add(parts.room);
// Ceiling battens share the lamp material with the small panel lights; white ones follow the room lights.
pilotM.onBeforeCompile = (s) => { s.uniforms.uLampOn = lampOn; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLampOn;').replace('#include <color_fragment>', 'vec3 q = vColor.rgb * vColor.rgb * 1.3; float white = step(0.8, min(q.g, q.b)); diffuseColor.rgb = q * mix(3.0, 0.05 + 7.0 * uLampOn, white);'); };
const lampOn = { value: 1 };

const PX = 0.75, FACE = -2.42;                          // cabinet centre and front in the room
const cabinet = parts.cubicle; cabinet.visible = false; kit.add(cabinet);
const flames = new Flames(), smoke = new Sprites(low ? 26 : 60, puffTex), spray = new Sprites(low ? 60 : 130, puffTex), embers = new Embers(); smoke.renderOrder = 2; spray.renderOrder = 5; kit.add(smoke, flames, embers, spray);
const KINDS = ['water', 'co2', 'foam'], bottles = KINDS.map((k) => { const g = new THREE.Group(); g.add(parts[`ext_${k}`], parts[`pin_${k}`], parts[`hose_${k}`]); g.userData.kind = k; g.rotation.y = 0; kit.add(g); return g; });
const alarm = new THREE.Group(), sirenM = new THREE.MeshStandardMaterial({ color: '#8a0d07', roughness: 0.18, emissive: '#ff0c04', emissiveIntensity: 0 }), siren = parts.siren; siren.children[0].material = sirenM; siren.rotation.x = Math.PI / 2; alarm.add(parts.alarm); parts.alarm.scale.setScalar(1.35); kit.add(alarm, siren);
const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.15, 12).translate(0, 0.575, 0), new THREE.MeshStandardMaterial({ color: '#8d9292', roughness: 0.35, metalness: 0.7 })), foot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.015, 32), post.material); post.add(foot); post.visible = false; kit.add(post);
const held = parts.held, heldPin = parts.heldpin; held.add(heldPin); held.visible = false; scene.add(held); const tipL = V(tipB[0], tipB[2], -tipB[1]);
const fireL = new THREE.PointLight('#ff8436', 0, 9, 1.7), redL = new THREE.PointLight('#ff1c0c', 0, 7, 1.6), keyL = new THREE.DirectionalLight('#eef3ff', 0); keyL.position.set(-1.2, 3, 1.6); kit.add(fireL, redL); scene.add(keyL, keyL.target);
// Soft contact shadows for the loose objects.
const blobT = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 6, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.75)'); r.addColorStop(0.45, 'rgba(0,0,0,.36)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const blob = (w, d) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false })); m.position.y = 0.006; m.renderOrder = 1; return m; };
bottles.forEach((b) => b.add(blob(0.50, 0.50))); const cabShadow = blob(1.55, 1.45); cabShadow.position.z = -0.28; cabinet.add(cabShadow); post.add(blob(0.46, 0.46));
// Rings on the floor or wall mark what to reach for.
const ringM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { uTime: F.uTime }, vertexShader: 'varying vec2 p; void main(){ p = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 p; uniform float uTime; void main(){ float d = length(p), k = 0.72 + 0.10 * sin(uTime * 3.4); float a = smoothstep(0.045, 0.0, abs(d - k)) + 0.5 * smoothstep(0.03, 0.0, abs(d - k * 0.86)); gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * a, a * 0.95); }' });
const rings = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), ringM); m.renderOrder = 8; kit.add(m); return m; });
const sight = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), ringM); sight.renderOrder = 8; sight.visible = false; kit.add(sight);
const tags = KINDS.map(() => { const p = new TextPanel(0.30, 0.085, { px: 384, title: 58, align: 'center', bg: '#10140fe0' }); p.renderOrder = 9; kit.add(p); return p; });

// ---------- Where things stand ----------
const place = { fx: PX, fz: FACE + 0.07, spread: 0.52, base: 0.36 };
function layout(where) {
  const inRoom = where === 'room'; room.visible = inRoom; cabinet.visible = !inRoom; post.visible = !inRoom; siren.visible = true;
  Object.assign(place, inRoom ? { fx: PX, fz: FACE + 0.07, spread: 0.52, base: 0.36 } : { fx: 0, fz: 0.07, spread: 0.135, base: 0.27 }); F.uWide.value = inRoom ? 0.98 : 0.60; F.uGain.value = inRoom ? 1 : 0.75;
  bottles.forEach((b, i) => { b.position.set(...(inRoom ? [-3.0 + i * 0.62, 0.0, -2.52] : [-1.08 + i * 0.29, 0, 0.30 + i * 0.05])); b.rotation.y = inRoom ? 0 : 0.25; tags[i].position.set(b.position.x, inRoom ? 0.86 : 0.80, b.position.z + 0.06); });
  alarm.position.set(...(inRoom ? [-0.62, 1.38, -2.985] : [0.60, 1.16, 0.23])); post.position.set(0.60, 0, 0.20); siren.position.set(...(inRoom ? [-0.62, 2.42, -2.985] : [0.60, 1.27, 0.21])); siren.rotation.x = inRoom ? Math.PI / 2 : 0;
  fireL.position.set(place.fx, 1.15, place.fz + 0.35); redL.position.copy(siren.position).add(V(0, 0.05, 0.25)); place.where = where;
  scene.environment = inRoom ? envRoom : envSoft; smoke.visible = true;
}

// ---------- The drill ----------
const COPY = {
  alarm: { title: { en: 'Raise the alarm', hi: 'अलार्म बजाइए' }, text: { en: 'Press the red alarm button, so everyone else gets out.', hi: 'लाल अलार्म बटन दबाइए, ताकि बाकी सब बाहर निकल जाएँ।' } },
  choose: { title: { en: 'Choose an extinguisher', hi: 'अग्निशामक चुनिए' }, text: { en: 'The cabinet may still be live. Which one is safe on electrical equipment?', hi: 'पैनल में अब भी बिजली हो सकती है। बिजली के उपकरण पर कौन-सा सुरक्षित है?' } },
  pin: { title: { en: 'Pull the pin', hi: 'पिन खींचिए' }, text: { en: 'The pin locks the handle. Tap the extinguisher in your hand.', hi: 'पिन से हैंडल बंद रहता है। हाथ के अग्निशामक पर टैप कीजिए।' } },
  spray: { title: { en: 'Aim at the base, and sweep', hi: 'आग की जड़ पर निशाना, दाएँ-बाएँ घुमाइए' }, text: { en: 'Hold to spray. Cover the whole width until every flame is out.', hi: 'दबाकर रखिए। जब तक पूरी आग न बुझे, पूरी चौड़ाई पर घुमाते रहिए।' } },
  done: { title: { en: 'The fire is out', hi: 'आग बुझ गई' } },
  empty: { title: { en: 'The extinguisher is empty', hi: 'अग्निशामक खाली हो गया' }, text: { en: 'In a real fire, leave now and close the door. Try again: aim low and cover the full width.', hi: 'असली आग में अब बाहर निकलिए और दरवाज़ा बंद कीजिए। फिर कोशिश कीजिए: नीचे निशाना रखिए और पूरी चौड़ाई पर घुमाइए।' } },
};
const NAMES = { water: { en: 'Water', hi: 'पानी' }, co2: { en: 'CO₂', hi: 'CO₂' }, foam: { en: 'Foam', hi: 'फोम' } };
const WRONG = { water: { en: 'Not water. It conducts electricity and could give you a shock.', hi: 'पानी नहीं। इसमें करंट दौड़ता है और झटका लग सकता है।' }, foam: { en: 'Not foam. It contains water, so it can conduct electricity.', hi: 'फोम नहीं। इसमें पानी होता है, इसलिए करंट लग सकता है।' } };
const ORDER = ['alarm', 'choose', 'pin', 'spray'], FULL = 15;
const zone = [1, 1, 1], drill = { step: null, wrong: 0, start: 0, seconds: 0, charge: 1, spraying: false, lights: 1, lightsTo: 1, red: 0, button: 0 };
let mode = 'film', held3 = null;                     // film, play, ar, look (camera background), vr
const film = { i: 0, t: 0 };
const say = (m, ms = 5200) => { const h = $('hint'); h.textContent = m ? t(m) : ''; h.hidden = !m; clearTimeout(say.t); if (m && ms) say.t = setTimeout(() => { h.hidden = true; }, ms); };
const board = new TextPanel(1.5, 0.62, { px: 1024, title: 70, body: 48, bg: '#10140fee' }); board.position.set(-1.98, 2.36, -2.95); board.visible = false; scene.add(board);
function resultText() { const n = drill.wrong; return { en: `${drill.seconds} seconds, ${n === 0 ? 'no wrong choices' : n === 1 ? 'one wrong choice' : `${n} wrong choices`}. CO₂ does not conduct electricity, so it is safe on a live cabinet. Next: keep the room clear and call the electrician.`, hi: `${drill.seconds} सेकंड, गलत चुनाव ${n}। CO₂ में करंट नहीं दौड़ता, इसलिए चालू पैनल पर सुरक्षित है। अब कमरा खाली रखिए और इलेक्ट्रीशियन को बुलाइए।` }; }
function paint() {
  const s = drill.step, c = COPY[s]; $('task').hidden = !c || mode === 'film'; tags.forEach((p, i) => { p.set(t(NAMES[KINDS[i]])); p.visible = s === 'choose' && mode !== 'film'; });
  const over = s === 'done' || s === 'empty';
  if (c) { const n = ORDER.indexOf(s) + 1, body = t(s === 'done' ? resultText() : c.text); $('tTitle').textContent = t(c.title); $('tText').textContent = body; board.set(`${n ? `${n} / 4  ` : ''}${t(c.title)}`, body); }
  board.visible = mode === 'vr' && Boolean(c); $('gauge').hidden = s !== 'spray'; $('cross').hidden = !(s === 'spray' && (mode === 'ar' || mode === 'look'));
  $('start').textContent = t(mode === 'film' ? { en: 'Start the drill', hi: 'अभ्यास शुरू करें' } : over ? { en: 'Try again', hi: 'फिर से करें' } : { en: 'Start over', hi: 'शुरू से करें' }); $('start').classList.toggle('main', mode === 'film' || over); $('start').classList.toggle('keep', over);
  $('size').hidden = mode !== 'ar'; if (mode === 'ar') $('size').textContent = t(xr.placer.size > 0.7 ? { en: 'Small model', hi: 'छोटा मॉडल' } : { en: 'Life size', hi: 'असली साइज़' });
  $('redo').hidden = !over; $('film').hidden = mode === 'film'; $('mute').textContent = t(sound.on ? { en: 'Sound on', hi: 'आवाज़ चालू' } : { en: 'Sound off', hi: 'आवाज़ बंद' });
}
function go(s) {
  drill.step = s; held.visible = s === 'pin' || s === 'spray'; heldPin.visible = s === 'pin'; bottles[1].visible = !held.visible && s !== 'done' && s !== 'empty'; drill.spraying = false; if (s === 'done' || s === 'empty') { sound.ring = false; drill.red = 0; if (s === 'done') { sound.good(); drill.lightsTo = 1; } }
  paint(); station();
}
function reset() { zone.fill(1); Object.assign(drill, { wrong: 0, charge: 1, start: performance.now(), lightsTo: 1, red: 0, button: 0 }); sound.ring = false; bottles.forEach((b) => { b.visible = true; }); say(null); go('alarm'); }
function press() { if (drill.step !== 'alarm') return; sound.click(); sound.ring = true; drill.red = 1; drill.button = 1; drill.lightsTo = 0.55; go('choose'); }
function choose(k, hand = null) { if (drill.step !== 'choose') return; if (k !== 'co2') { drill.wrong++; sound.wrong(); say(WRONG[k], 6000); if (mode === 'vr') board.set(t(NAMES[k]), t(WRONG[k])); return; } held3 = hand; say(null); sound.click(); go('pin'); }
function pull() { if (drill.step !== 'pin') return; sound.pin(); go('spray'); if (mode === 'ar' || mode === 'look') say({ en: 'Stand about two metres away. Point the phone at the base of the fire and hold the screen.', hi: 'करीब दो मीटर दूर खड़े रहिए। फ़ोन को आग की जड़ की ओर कीजिए और स्क्रीन दबाए रखिए।' }, 7000); }

// ---------- Picking ----------
const ray = new THREE.Raycaster(), hitM = new THREE.MeshBasicMaterial({ visible: false }), hot = [];
const hitbox = (parent, w, h, d, y, act, step) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, y, 0), hitM); m.userData = { act, step }; parent.add(m); hot.push(m); return m; };
hitbox(alarm, 0.26, 0.26, 0.16, 0, press, 'alarm'); bottles.forEach((b) => hitbox(b, 0.33, 0.78, 0.30, 0.36, (h) => choose(b.userData.kind, h), 'choose')); hitbox(held, 0.36, 0.95, 0.5, 0.42, pull, 'pin');
const live = () => hot.filter((m) => m.userData.step === drill.step);
function pickAt(x, y) { ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera); const h = ray.intersectObjects(live(), false)[0]; if (h) h.object.userData.act(); return Boolean(h); }

// ---------- Aim ----------
const aim = V(PX, 0.7, FACE), aimTo = aim.clone(), pl = new THREE.Plane(), v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), pointer = { x: innerWidth / 2, y: innerHeight / 2, down: null, d: 0 };
function aimRay(r) { // world ray to a point on the front of the cabinet, in the kit's own space
  kit.updateWorldMatrix(true, false); v1.copy(r.origin); kit.worldToLocal(v1); v2.copy(r.origin).add(r.direction); kit.worldToLocal(v2).sub(v1).normalize(); if (v2.z > -0.02) return; const k = (place.fz - v1.z) / v2.z; if (k > 0) aimTo.copy(v1).addScaledVector(v2, Math.min(k, 9)).clamp(v3.set(place.fx - 3, 0, -9), V(place.fx + 3, 3, 9));
}
const keys = new Set();
addEventListener('keydown', (e) => {
  if (play.open || (e.target.closest?.('button,a,input,dialog') && e.key !== 'Escape')) return; if (e.key === 'Enter' && !e.repeat) ({ alarm: press, choose: () => choose('co2'), pin: pull }[drill.step] ?? begin)(); if (drill.step === 'choose' && '123'.includes(e.key)) choose(KINDS[e.key - 1]);
  if (e.key.startsWith('Arrow') || e.key === ' ') { e.preventDefault(); keys.add(e.key); if (e.key === ' ' && drill.step === 'spray') drill.spraying = true; }
}); addEventListener('keyup', (e) => { keys.delete(e.key); if (e.key === ' ') drill.spraying = false; }); addEventListener('blur', () => { keys.clear(); drill.spraying = false; });
const free = { yaw: 0, pitch: 0 };
canvas.addEventListener('pointerdown', (e) => { Object.assign(pointer, { x: e.clientX, y: e.clientY, down: e.pointerId, d: 0 }); sound.start(); canvas.setPointerCapture(e.pointerId); if (drill.step === 'spray' && mode !== 'film') drill.spraying = true; });
canvas.addEventListener('pointermove', (e) => { const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y; pointer.x = e.clientX; pointer.y = e.clientY; if (pointer.down !== null) { pointer.d += Math.abs(dx) + Math.abs(dy); if (mode === 'play' && drill.step !== 'spray') { free.yaw = THREE.MathUtils.clamp(free.yaw + dx * 0.0032, -2.4, 2.4); free.pitch = THREE.MathUtils.clamp(free.pitch + dy * 0.0026, -0.8, 0.8); } } else if (mode === 'play') { ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera); canvas.style.cursor = ray.intersectObjects(live(), false)[0] ? 'pointer' : drill.step === 'spray' ? 'crosshair' : ''; } });
const lift = (e) => { if (pointer.down !== e.pointerId) return; pointer.down = null; drill.spraying = false; if (mode === 'look' && look3.placing) return; if (pointer.d < 14 && mode !== 'film') pickAt(e.clientX, e.clientY); }; canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);

// ---------- Camera on a flat screen ----------
const EYES = { alarm: [[-0.15, 1.60, -1.05], [-0.42, 1.45, -3], 46], choose: [[-1.48, 1.40, -0.98], [-2.22, 0.50, -2.62], 48], pin: [[0.10, 1.60, 0.10], [0.62, 1.02, -2.42], 47], spray: [[0.10, 1.60, 0.10], [0.62, 1.02, -2.42], 47], done: [[-0.20, 1.62, 0.55], [0.55, 1.20, -2.5], 45], empty: [[-0.20, 1.62, 0.55], [0.55, 1.20, -2.5], 45] };
const eye = V(2.9, 1.5, 2.6), look = V(0.5, 1.1, -2.5), eyeTo = eye.clone(), lookTo = look.clone(); let fov = 42, fovTo = 42;
function station() { const s = EYES[drill.step]; if (!s) return; eyeTo.set(...s[0]); lookTo.set(...s[1]); fovTo = s[2]; const shape = innerWidth / innerHeight;
  if (drill.step === 'choose' && shape < 1.1) { // tall screen: stand back until all three fit side by side
    fovTo = 60; lookTo.set(-2.38, 0.34, -2.52); eyeTo.set(1.0, 0.82, 2.6).normalize().multiplyScalar(Math.min(3.9, 0.86 / (Math.tan(Math.PI / 6) * shape))).add(lookTo);
  } else if (shape < 0.8) { eyeTo.z += 0.55; fovTo += 12; } }
const SHOTS = [
  { d: 7, a: [V(2.75, 1.42, 2.5), V(1.75, 1.36, 1.2)], l: [V(0.1, 1.12, -2.6), V(0.35, 1.10, -2.5)], fov: [44, 42], fx: 4.6, ap: 0.012, lights: 1 },
  { d: 5.5, a: [V(-0.55, 1.05, -0.95), V(-0.25, 1.20, -1.05)], l: [V(0.95, 1.02, -2.4), V(0.90, 1.10, -2.4)], fov: [42, 40], fx: 1.75, ap: 0.030, lights: 0.38, red: 1 },
  { d: 5.5, a: [V(-1.30, 0.34, -1.35), V(-1.62, 0.42, -1.30)], l: [V(-2.5, 0.36, -2.55), V(-2.46, 0.38, -2.55)], fov: [34, 32], fx: 1.55, ap: 0.045, lights: 0.38, red: 1 },
  { d: 5, a: [V(-1.35, 1.12, -1.75), V(-1.12, 1.22, -1.95)], l: [V(-0.45, 1.44, -2.98), V(-0.5, 1.42, -2.98)], fov: [36, 34], fx: 1.35, ap: 0.045, lights: 0.38, red: 1 },
  { d: 8, a: [V(-0.05, 1.56, 0.45), V(0.12, 1.55, 0.05)], l: [V(0.60, 1.02, -2.42), V(0.68, 0.98, -2.42)], fov: [46, 44], fx: 2.6, ap: 0.010, lights: 0.38, red: 1, spray: 1 },
];
function runFilm(dt, time) {
  const s = SHOTS[film.i]; film.t += dt; const u = Math.min(1, film.t / s.d), e = 0.2 * u + 0.8 * u * u * (3 - 2 * u); camera.position.lerpVectors(s.a[0], s.a[1], e); v1.lerpVectors(s.l[0], s.l[1], e); camera.up.set(0, 1, 0); camera.lookAt(v1); camera.fov = s.fov[0] + (s.fov[1] - s.fov[0]) * e; if (camera.aspect < 0.9) camera.fov *= 1.42;
  drill.lights = drill.lightsTo = s.lights; drill.red = s.red ?? 0; drill.button = s.red ?? 0; held.visible = Boolean(s.spray); heldPin.visible = false; bottles.forEach((b, i) => { b.visible = !(s.spray && i === 1); });
  drill.spraying = Boolean(s.spray) && u > 0.14 && u < 0.92; if (s.spray) { aimTo.set(PX + 0.62 * Math.sin(film.t * 1.25 - 1.2), 0.62, FACE); zone.forEach((_, i) => { zone[i] = 1 - ss(u, 0.24 + i * 0.16, 0.50 + i * 0.16); }); } else zone.fill(1);
  const c = cine.settings; c.focus = s.fx; c.aperture = s.ap; c.letterbox = camera.aspect > 1 ? 0.055 : 0; c.fade = Math.max(ss(u, 1 - 0.35 / s.d, 1), 1 - ss(film.t, 0, 0.45)); if (film.t >= s.d) { film.t = 0; film.i = (film.i + 1) % SHOTS.length; }
}

// ---------- Every frame ----------
const sm = Array.from({ length: smoke.n }, (_, i) => ({ a: i / smoke.n, z: i % 3, x: rand(-0.2, 0.2), s: rand(0.8, 1.25), r: rand(0, 6.3), w: rand(-0.3, 0.3), vx: rand(-0.5, 0.5), vz: rand(0.15, 0.8) })), sp = Array.from({ length: spray.n }, () => ({ a: 9, p: V(0, 0, 0), v: V(0, 0, 0), r: 0, w: 0, s: 1, hit: false })), tip = V(0, 0, 0), dir = V(0, 0, 0);
let spawn = 0, haze = 0; const col = new THREE.Color();
function effects(dt, time) {
  F.uTime.value = time; const flick = 0.86 + 0.10 * Math.sin(time * 11.3) + 0.07 * Math.sin(time * 23.7 + 1.0) + 0.05 * Math.sin(time * 5.1), sum = (zone[0] + zone[1] + zone[2]) / 3;
  zone.forEach((s, i) => F.uZone.value[i].set(place.fx + (i - 1) * place.spread, place.base, place.fz, s));
  drill.lights += (drill.lightsTo - drill.lights) * (1 - Math.exp(-dt * 3)); const L = drill.lights, inRoom = place.where === 'room', beat = drill.red * Math.max(0, Math.sin(time * 6.2)) ** 2;
  lampOn.value = L; S.uLamp.value.setRGB(1.0, 0.985, 0.94).multiplyScalar(1.15 * L * (L < 0.9 && L > 0.45 ? 0.6 + 0.4 * Math.sin(time * 60) : 1)); S.uFireC.value.setRGB(1.0, 0.36, 0.095).multiplyScalar(0.66 * sum * flick); S.uRed.value = beat;
  S.uSoft.value.setRGB(1.0, 0.985, 0.94).multiplyScalar(inRoom ? 0.16 * L + 0.05 : 0.30); keyL.intensity = inRoom ? 0.55 * L : 1.2; fireL.intensity = (inRoom ? 6.5 : 2.2) * sum * flick; redL.intensity = (inRoom ? 5 : 1.4) * beat; sirenM.emissiveIntensity = 0.05 + (mode === 'film' || mode === 'play' ? 9 : 2.4) * beat;
  bakedM.sign.emissiveIntensity = 0.05;
  // Smoke climbs, meets the ceiling and spreads.
  const top = inRoom ? 3.05 : 2.75; sm.forEach((p, i) => {
    p.a += dt * 0.17; if (p.a > 1) { p.a -= 1; p.x = rand(-0.2, 0.2); p.vx = rand(-1, 1); p.vz = rand(0.1, 0.9); p.r = rand(0, 6.3); }
    const a = p.a, y = Math.min(top, 1.25 + a * 5.2), sp1 = Math.max(0, a - 0.33); v1.set(place.fx + (p.z - 1) * place.spread * 0.8 + p.x + p.vx * sp1 * (inRoom ? 3.6 : 1.1) + Math.sin(time * 0.8 + i) * 0.05, y + Math.sin(i * 7.7) * 0.10 - sp1 * 0.10, place.fz + 0.10 + p.vz * sp1 * (inRoom ? 3.2 : 1.0) + a * 0.14);
    smoke.put(i, v1, (0.40 + a * 1.55) * p.s * (inRoom ? 1 : 0.75), 0.050, 0.048, 0.047, (inRoom ? 0.72 : 0.26) * (0.18 + 0.82 * zone[p.z]) * ss(a, 0, 0.12) * ss(1 - a, 0, 0.55) * (sum > 0.02 ? 1 : haze), p.r + p.w * a * 3, 2 + a * 11);
  }); haze += ((sum > 0.02 ? 1 : 0) - haze) * (1 - Math.exp(-dt * 0.8)); smoke.commit(); smoke.material.uniforms.glow.value.setRGB(1.0, 0.30, 0.07).multiplyScalar(0.26 * sum * flick); smoke.material.uniforms.glowAt.value.set(place.fx, 1.05, place.fz + 0.05);
  // Gas from the horn
  const on = drill.spraying && drill.charge > 0 && held.visible; held.updateMatrixWorld(true); tip.copy(tipL); held.localToWorld(tip); kit.worldToLocal(tip); dir.copy(aim).sub(tip).normalize(); spawn = on ? spawn + dt * (low ? 46 : 105) : 0; const push = mode === 'ar' || mode === 'look' ? Math.max(1, (tip.distanceTo(aim) * 2.35) / 7) : 1;   // far away in the model's own scale, so the gas needs more push
  const side = Math.abs(aim.x - place.fx) < (inRoom ? 0.95 : 0.36);
  sp.forEach((p, i) => {
    if (p.a >= 1 && spawn >= 1) { spawn -= 1; p.a = 0; p.p.copy(tip); p.v.copy(dir).multiplyScalar(rand(6.2, 7.8) * push).add(v1.set(rand(-0.42, 0.42), rand(-0.34, 0.34), rand(-0.42, 0.42))); p.p.addScaledVector(p.v, Math.random() * dt); p.r = rand(0, 6.3); p.w = rand(-2, 2); p.s = rand(0.8, 1.3); p.hit = false; }
    if (p.a < 1) { p.a += dt / 1.15; const drag = Math.exp(-dt * 1.9); p.v.multiplyScalar(drag); p.v.y -= dt * 1.1; p.p.addScaledVector(p.v, dt); if (!p.hit && side && p.p.z < place.fz - 0.03) { p.hit = true; p.p.z = place.fz - 0.03; p.v.set(p.v.x * 0.4 + rand(-1.1, 1.1), p.v.y * 0.3 + rand(-0.9, 0.8), rand(0.15, 0.9)); } if (p.p.y < 0.08) { p.p.y = 0.08; p.v.y = 0; } }
    const a = Math.min(1, p.a), b = 0.30 + 0.62 * (0.3 + 0.7 * (inRoom ? L : 1)); spray.put(i, p.p, (0.055 + 0.88 * a ** 0.72) * p.s, b, b * 1.01, b * 1.04, p.a < 1 ? 0.50 * ss(a, 0, 0.03) * (1 - a) ** 1.25 : 0, p.r + p.w * a, 1 + a * 10);
  }); spray.commit(); spray.material.uniforms.glow.value.setRGB(1.0, 0.34, 0.09).multiplyScalar(0.34 * sum * flick); spray.material.uniforms.glowAt.value.copy(smoke.material.uniforms.glowAt.value);
  // Gas on the seat of the fire puts it out; anywhere else it comes back.
  if (mode !== 'film' && drill.step === 'spray') {
    if (on) drill.charge = Math.max(0, drill.charge - dt / FULL); const reach = tip.distanceTo(aim) * kit.scale.x;
    zone.forEach((s, i) => { if (s <= 0) return; const dx = Math.abs(aim.x - (place.fx + (i - 1) * place.spread)), good = on && reach < 4.2 && dx < place.spread * 0.75 + 0.05 && aim.y < 1.05; zone[i] = Math.max(0, Math.min(1, s + dt * (good ? -0.42 : 0.045))); if (good && zone[i] < 0.05) zone[i] = 0; });
    if (on && aim.y >= 1.05) { drill.high = (drill.high ?? 0) + dt; if (drill.high > 1.2) { drill.high = -4; say({ en: 'Lower. Aim at the base, not at the flames.', hi: 'और नीचे। लपटों पर नहीं, आग की जड़ पर निशाना रखिए।' }); } }
    $('left').style.transform = `scaleX(${drill.charge.toFixed(3)})`; if (zone.every((s) => s === 0)) { drill.seconds = Math.round((performance.now() - drill.start) / 1000); go('done'); } else if (drill.charge <= 0) go('empty');
  }
  sound.update(sum * (mode === 'film' ? 0.7 : 1), on);
}
function handheld(dt, time) {
  aim.lerp(aimTo, 1 - Math.exp(-dt * 14)); if (!held.visible) return;
  if (mode === 'vr' && held3) { held3.getWorldPosition(v1); held.position.copy(v1).add(v2.set(0, -0.68, 0)); held3.getWorldQuaternion(q1); v2.set(0, 0, -1).applyQuaternion(q1); held.rotation.set(0, Math.atan2(-v2.x, -v2.z), 0); return; }
  camera.getWorldPosition(v1); camera.getWorldQuaternion(q1);
  if (mode === 'ar' || mode === 'look') { // on a phone it sits low in the right corner, so the fire stays in view
    held.scale.setScalar(0.42); held.position.set(0.082, -0.44 + Math.sin(time * 1.6) * 0.003 + (drill.spraying ? Math.sin(time * 47) * 0.0012 : 0), -0.5).applyQuaternion(q1).add(v1); held.quaternion.copy(q1).multiply(q2.setFromAxisAngle(v2.set(0, 1, 0), 0.16)); return;
  }
  held.scale.setScalar(1); v2.set(0, 0, -1).applyQuaternion(q1); const yaw = Math.atan2(-v2.x, -v2.z), tall = camera.aspect < 0.9, r = tall ? 0.17 : 0.45, f = tall ? 0.72 : 0.74; const c = Math.cos(yaw), s = Math.sin(yaw), sway = Math.sin(time * 1.6) * 0.006 + (drill.spraying ? Math.sin(time * 47) * 0.0018 : 0), down = 0.90;
  held.position.set(v1.x + r * c - f * s, v1.y - down + sway + v2.y * 0.30, v1.z - r * s - f * c); v3.copy(aim); kit.localToWorld(v3); const goal = Math.atan2(held.position.x - v3.x, held.position.z - v3.z); held.rotation.set(THREE.MathUtils.clamp(v2.y * 0.35, -0.22, 0.22), goal, 0, 'YXZ');
}
function marks(time) {
  const s = mode === 'film' ? null : drill.step; rings.forEach((r) => { r.visible = false; }); camera.getWorldPosition(v1); const face = (o) => { kit.worldToLocal(v2.copy(v1)); o.lookAt(v1.x, v1.y, v1.z); };
  if (s === 'alarm') { rings[0].visible = true; rings[0].position.copy(alarm.position); rings[0].position.z += 0.07; face(rings[0]); } if (s === 'choose') tags.forEach(face); tags.forEach((p) => { p.visible = s === 'choose'; });
  sight.visible = s === 'spray' && mode !== 'ar' && mode !== 'look'; if (sight.visible) { sight.position.copy(aim); sight.position.z = place.fz + 0.1; face(sight); }
}
let last = performance.now();
function step(dt, now, frame) {
  const time = now / 1000; if (renderer.xr.isPresenting) xr.frame(dt, time, frame);
  if (mode === 'film') runFilm(dt, time);
  else if (mode === 'play') {
    const k = 1 - Math.exp(-dt * 2.6); eye.lerp(eyeTo, k); look.lerp(lookTo, k); fov += (fovTo - fov) * k; camera.position.copy(eye).add(v1.set(Math.sin(time * 0.7) * 0.006, Math.sin(time * 1.1) * 0.005, 0)); camera.up.set(0, 1, 0); camera.lookAt(look); if (pointer.down === null) { free.yaw *= Math.exp(-dt * 0.9); free.pitch *= Math.exp(-dt * 0.9); } camera.rotation.reorder('YXZ'); camera.rotation.y += free.yaw; camera.rotation.x += free.pitch; camera.fov = fov;
    if (drill.step === 'spray') { if (keys.size) { aimTo.x += ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) * dt * 1.2; aimTo.y += ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * dt * 1.2; } else { camera.updateMatrixWorld(); camera.updateProjectionMatrix(); ray.setFromCamera(new THREE.Vector2((pointer.x / innerWidth) * 2 - 1, 1 - (pointer.y / innerHeight) * 2), camera); aimRay(ray.ray); } }
    Object.assign(cine.settings, { focus: Math.max(1.2, eye.distanceTo(look)), aperture: 0.003, letterbox: 0, fade: 0 });
  } else if (mode === 'look') { look3.frame(); if (look3.touch.size > 1) drill.spraying = false; }
  if (mode === 'ar' || mode === 'look') { camera.getWorldPosition(ray.ray.origin); camera.getWorldDirection(ray.ray.direction); aimRay(ray.ray); }
  if (mode === 'vr' && held3 && drill.step === 'spray') { ray.setFromXRController(held3); aimRay(ray.ray); }
  handheld(dt, time); effects(dt, time); marks(time);
  if (mode === 'film' || mode === 'play') {
    camera.updateProjectionMatrix(); rig.updateMatrixWorld(true); const s = cine.settings, u = cine.mVol.uniforms, sum = (zone[0] + zone[1] + zone[2]) / 3, L = drill.lights;
    Object.assign(s, { exposure: 1.18 + 0.55 * (1 - L), fogDensity: 0.030, scatterTop: 9, bloom: 0.055, threshold: 1.05, contrast: 1.10, saturation: 1.05, vignette: 0.36, grain: 0.022, maxDist: 12 }); s.ambientScatter.setRGB(0.045, 0.050, 0.052).multiplyScalar(L); s.shadowTint.set(0.94, 1.0, 1.06); s.lightTint.set(1.05, 1.0, 0.94);
    u.lampN.value = 4; for (let i = 0; i < 3; i++) { u.lampP.value[i].set(place.fx + (i - 1) * place.spread, 1.0, place.fz + 0.12); u.lampC.value[i].setRGB(1.0, 0.36, 0.10).multiplyScalar(0.26 * zone[i]); } u.lampP.value[3].copy(redL.position); u.lampC.value[3].setRGB(1.0, 0.05, 0.02).multiplyScalar(0.9 * S.uRed.value); renderer.toneMapping = THREE.NoToneMapping; cine.render(scene, camera, time);
  } else { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = mode === 'vr' ? 1.5 + 0.6 * (1 - drill.lights) : 1.25; renderer.render(scene, camera); }
}
function resize() { if (renderer.xr.isPresenting) return; const w = innerWidth, h = innerHeight; renderer.setPixelRatio(pixelScale); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); embers.material.uniforms.uPx.value = h * pixelScale; } addEventListener('resize', resize);

// ---------- Light caught by shiny things ----------
const pmrem = new THREE.PMREMGenerator(renderer), softScene = new THREE.Scene(); { const card = (c, k, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); softScene.add(m); }; softScene.add(new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12), new THREE.MeshBasicMaterial({ color: '#4c4d4b', side: THREE.BackSide }))); card('#ffffff', 5, 0.6, 5, 1.5, 4, 1.4); card('#e8f0ff', 3, -4.5, 1.8, 1, 1.4, 4); card('#fff2e0', 2.2, 4.5, 1.2, 2.5, 1.2, 3); card('#2a2622', 1, 0, -4, 0, 9, 9); }
const envSoft = pmrem.fromScene(softScene, 0.02).texture; let envRoom = envSoft;
layout('room'); effects(0.016, 1);
{ // photograph the real room, once, from where the extinguishers and cabinet are seen
  [flames, smoke, spray, embers, sight, ...rings, ...tags, held].forEach((o) => { o.userData.v = o.visible; o.visible = false; }); scene.environment = null; renderer.toneMapping = THREE.NoToneMapping; zone.fill(0); effects(0.016, 1);
  const rtc = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(0.05, 20, rtc); cc.position.set(-0.2, 1.5, -0.6); scene.add(cc); cc.update(renderer, scene); scene.remove(cc); envRoom = pmrem.fromCubemap(rtc.texture).texture; rtc.dispose(); zone.fill(1); [flames, smoke, spray, embers, sight, ...rings, ...tags, held].forEach((o) => { o.visible = o.userData.v; }); layout('room'); }

// ---------- Headset ----------
const glass = new Glass(0.46, 0.27); glass.visible = false; scene.add(glass); glass.button(-0.105, -0.085, 0.195, () => t({ en: 'Try again', hi: 'फिर से करें' }), () => reset()); glass.button(0.105, -0.085, 0.195, () => t({ en: 'Leave', hi: 'बाहर निकलें' }), () => xr.session?.end());
const xr = new XRKit({ renderer, scene, camera, rig, world: kit, overlay: $('overlay'), height: () => 0, free: (x, z) => Math.abs(x) < 3.6 && z < 3.6 && z > -2.0 && !(x < -2.1 && z > -0.9 && z < 0.5),
  targets: () => [...live(), ...(glass.visible ? glass.buttons : [])], onTarget: (o, c) => (o.userData.step ? o.userData.act(c) : o.userData.act()), onTrigger: (c, down) => { if (drill.step === 'pin' && c === held3 && down) { pull(); return true; } if (drill.step !== 'spray' || (held3 && c !== held3)) return false; held3 ??= c; drill.spraying = down; return true; },
  onStart: (m) => { mode = m; sound.start(); play.stop(true); document.body.classList.remove('film'); layout(m === 'ar' ? 'ar' : 'room'); drill.lights = drill.lightsTo = 1; if (m === 'vr') { rig.position.set(0, 0, 0.6); reset(); } else { zone.fill(1); drill.step = null; held.visible = false; paint(); say(null);
    xr.session.addEventListener('selectstart', () => { if (drill.step === 'spray') drill.spraying = true; }); xr.session.addEventListener('selectend', () => { drill.spraying = false; }); } },
  onPlaced: () => { guide(null); if (drill.step) return; reset(); raise(); }, onEnd: () => { guide(null); glass.visible = false; held3 = null; toFilm(); resize(); } });
$('overlay').addEventListener('beforexrselect', (e) => { if (e.target.closest('button,a')) e.preventDefault(); });

// ---------- Phone without WebXR: the camera as background, the phone's own motion to look around ----------
const guide = arGuide($('overlay'), 'floor', (drop) => (mode === 'look' ? look3.place() : xr.placer.place(drop))); xr.placer.onState = guide;
// On a sofa or table the cabinet is a small model; on the floor it is life size.
xr.placer.fit = (drop, away) => (drop < 0.95 ? THREE.MathUtils.clamp(away * 0.27, 0.14, 0.34) : 1); xr.placer.onSettle = (live) => { kit.scale.setScalar(xr.placer.size); kit.updateMatrixWorld(true); if (live !== true) paint(); };
const raise = () => { if (mode === 'ar' && xr.placer.size < 0.7) return; say({ en: 'Now raise the phone and look at the cabinet. Step back if it fills the screen.', hi: 'अब फ़ोन ऊपर उठाकर पैनल को देखिए। बहुत बड़ा लगे तो पीछे हटिए।' }, 6000); };
const look3 = new CameraView({ room: 2.4, scene, camera, world: kit, canvas, video: $('cam'), onState: guide, onPlaced: () => { guide(null); if (!drill.step) { reset(); raise(); } } });
async function startLook() {
  sound.start(); try { await look3.start(); } catch (err) { console.error(err); look3.stop(); say({ en: 'The camera and motion need your permission. Allow them, then try again.', hi: 'कैमरा और मोशन की अनुमति चाहिए। अनुमति देकर फिर कोशिश कीजिए।' }); return; }
  mode = 'look'; play.stop(true); document.body.classList.remove('film'); layout('ar'); kit.visible = false; zone.fill(1); drill.step = null; held.visible = false; drill.lights = drill.lightsTo = 1; say(null); paint();
}
function stopLook() { guide(null); look3.stop(); toFilm(); resize(); }

// ---------- Page ----------
function toFilm() { mode = 'film'; film.i = film.t = 0; Object.assign(drill, { step: null, spraying: false, charge: 1, red: 0 }); sound.ring = false; say(null); document.body.classList.add('film'); play.stop(); layout('room'); camera.quaternion.identity(); paint(); }
const play = playMode({ overlay: $('overlay'), pause: () => { drill.spraying = false; keys.clear(); pointer.down = null; }, go: () => canvas.focus({ preventScroll: true }) });
function begin() { sound.start(); play.start(); if (mode === 'film') { eye.copy(camera.position); v1.set(0, 0, -1).applyQuaternion(camera.quaternion); look.copy(eye).addScaledVector(v1, 3); fov = camera.fov; mode = 'play'; layout('room'); document.body.classList.remove('film'); drill.lights = 1; } free.yaw = free.pitch = 0; reset(); canvas.focus({ preventScroll: true }); }
const sup = await xr.support(), camAR = CameraView.possible;
$('ar').hidden = !(sup.ar || camAR); $('vr').hidden = !sup.vr; $('phone').hidden = !$('ar').hidden;
$('ar').onclick = () => { if (sup.ar) { sound.start(); xr.start('ar').catch(() => (camAR ? startLook() : say({ en: 'AR could not start on this phone.', hi: 'इस फ़ोन पर AR शुरू नहीं हो सका।' }))); } else startLook(); }; $('vr').onclick = () => { sound.start(); xr.start('vr').catch(() => say({ en: 'The headset did not start. Check that it is connected.', hi: 'हेडसेट शुरू नहीं हुआ। कनेक्शन जाँचिए।' })); };
$('start').onclick = begin; $('redo').onclick = reset; $('film').onclick = toFilm; $('phone').onclick = () => $('qr').showModal(); $('qrClose').onclick = () => $('qr').close(); $('mute').onclick = () => { sound.start(); sound.toggle(); paint(); }; $('exit').onclick = () => (mode === 'look' ? stopLook() : xr.session?.end()); $('again').onclick = () => { if (mode === 'look') look3.move(); else xr.placer.move(); }; $('size').onclick = () => { xr.placer.size = xr.placer.size > 0.7 ? 0.3 : 1; xr.placer.onSettle(); };
i18n.listeners.push(() => { paint(); glass.text(t({ en: 'Fire drill', hi: 'अग्नि अभ्यास' }), ''); }); initLang($('lang')); resize();
await cine.warm(scene, camera);
run(renderer, { draw: (dt, now, frame) => { last = now; step(Math.min(dt, 0.06), now, frame); }, slower: () => { if (pixelScale > 0.75) { pixelScale *= 0.85; resize(); } }, resting: () => mode === 'film' });
$('load').classList.add('done');
window.sample = { stage: { renderer, step: (dt, f = null) => { last += dt * 1000; step(dt, last, f); }, frameFns: [] }, film, drill, zone, SHOTS, camera, cine, kit, room, held, xr, begin, press, choose, pull, reset, go, layout, startLook, look: look3, aimTo, S, F, arInfo: () => (mode === 'look' ? { way: 'camera view', ...look3.info } : { way: mode === 'ar' ? 'WebXR' : mode, ...xr.placer.info }), setMode: (m) => { mode = m; } };
