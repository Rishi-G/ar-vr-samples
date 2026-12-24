import { THREE, Stage, ARPlacer, TextPanel, initLang, i18n, t, toast, xrSupport, fontsReady } from '../assets/common.js';
import { buildCity, centre, PARKING, HALF } from './city.js';

const $ = (id) => document.getElementById(id);
const stage = new Stage({ canvas: $('view'), background: '#d9e2d8', eye: [45, 45, 60], target: [0, 1, 0], minHFov: 46, fov: 34 });
Object.assign(stage.controls, { minDistance: 18, maxDistance: 120, maxPolarAngle: Math.PI * 0.46 });
stage.offset = (w, h) => (w > 720 ? stage.camera.setViewOffset(w, h, -190, 0, w, h) : stage.camera.setViewOffset(w, h, 0, h * 0.2, w, h));
stage.resize();

const holder = new THREE.Group();
const city = buildCity();
holder.add(city.root);
stage.scene.add(holder);

const sun = new THREE.DirectionalLight('#fff', 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
stage.scene.add(sun, sun.target);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.16 }));
floor.position.y = -1.92;
floor.receiveShadow = true;
holder.add(floor);

// ---------- Simulated data ----------
const bump = (h, at, width) => { const d = Math.min(Math.abs(h - at), 24 - Math.abs(h - at)); return Math.exp(-((d / width) ** 2)); };
const curve = {
  office: (h) => 0.14 + 0.86 * bump(h, 13.5, 4.6),
  home: (h) => 0.25 + 0.35 * bump(h, 8, 2) + 0.75 * bump(h, 20.5, 2.8),
  public: (h) => 0.18 + 0.7 * bump(h, 12, 4.2),
};
const traffic = (h) => 0.12 + 0.72 * bump(h, 9.5, 2.3) + 0.76 * bump(h, 18.5, 2.6) + 0.3 * bump(h, 14, 3);
const lots = PARKING.map(([i, j], k) => ({ x: centre(i), z: centre(j), spaces: [180, 240, 120, 200, 90, 150][k], peak: [13, 14, 19, 12, 20, 11][k] }));
const lotUse = (l, h) => Math.min(0.98, 0.16 + 0.8 * bump(h, l.peak, 4.2));
const STATIONS = [[0, 2], [2, 3], [4, 4], [5, 7], [7, 2], [8, 7], [1, 8]].map(([i, j], k) => ({ x: centre(i), z: centre(j), base: [62, 88, 104, 74, 58, 48, 55][k] }));
const aqi = (s, h) => Math.round(s.base * (0.72 + 0.62 * traffic(h)));

// Light to dark ramps in one hue, so they also read without colour vision.
const RAMP = {
  energy: ['#f3e6d2', '#eda363', '#b8431a', '#5e1c0c'],
  parking: ['#dcebe6', '#86bdb0', '#2f7f74', '#0f4640'],
  air: ['#e6e3ef', '#b3a5d1', '#7a5fa8', '#432a6b'],
  water: ['#cfe6ee', '#6fb1c9', '#2f7fa3', '#13435c'],
};
const tmpC = new THREE.Color();
const ramp = (name, v, out = new THREE.Color()) => {
  const stops = RAMP[name], f = THREE.MathUtils.clamp(v, 0, 1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f));
  return out.set(stops[i]).lerp(tmpC.set(stops[i + 1]), f - i);
};

// ---------- Layer visuals ----------
const columns = new THREE.Group(), domes = new THREE.Group();
holder.add(columns, domes);
const tag = (w = 5.4, h = 2.4) => new TextPanel(w, h, { px: 256, title: 66, align: 'center' });
lots.forEach((l) => {
  const full = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 9, 40, 1, true).translate(0, 4.5, 0), new THREE.MeshStandardMaterial({ color: '#0f4640', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 1, 40).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.5 }));
  fill.castShadow = true;
  const label = tag();
  const g = new THREE.Group();
  g.position.set(l.x, 0.1, l.z);
  label.position.y = 11;
  g.add(full, fill, label);
  columns.add(g);
  Object.assign(l, { fill, label });
});
STATIONS.forEach((s) => {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, depthWrite: false, roughness: 1 }));
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1, 8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#12241f' }));
  const label = tag(4, 2.2);
  const g = new THREE.Group();
  g.position.set(s.x, 0.1, s.z);
  g.add(dome, mast, label);
  domes.add(g);
  Object.assign(s, { dome, mast, label });
});
const leak = new THREE.Group();
leak.position.copy(city.leakAt);
const leakRing = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.16, 10, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#d9531f', toneMapped: false }));
const leakMast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 13, 8).translate(0, 6.5, 0), new THREE.MeshBasicMaterial({ color: '#d9531f', toneMapped: false }));
const leakTag = new TextPanel(8.4, 2.7, { px: 512, title: 62, align: 'center' });
leakTag.position.y = 14;
leak.add(leakRing, leakMast, leakTag);
holder.add(leak);

// ---------- State ----------
let layer = 'overview', hour = 9;
const LAYERS = {
  overview: { en: 'Overview', hi: 'पूरा शहर' }, parking: { en: 'Parking', hi: 'पार्किंग' }, air: { en: 'Air', hi: 'हवा' },
  water: { en: 'Water', hi: 'पानी' }, energy: { en: 'Energy', hi: 'बिजली' },
};
const report = {
  overview: (h) => ({ title: { en: 'Vehicles on the road', hi: 'सड़क पर वाहन' }, figure: `${Math.round(traffic(h) * 34) * 100}`, text: {
    en: 'Pick a layer to see one city service at a time. Move the clock to see how the day changes it.',
    hi: 'एक-एक शहरी सेवा देखने के लिए ऊपर से परत चुनें। दिन भर का बदलाव देखने के लिए समय बदलें।' } }),
  parking: (h) => {
    const total = lots.reduce((s, l) => s + l.spaces, 0), used = lots.reduce((s, l) => s + Math.round(l.spaces * lotUse(l, h)), 0);
    return { title: { en: 'Spaces free now', hi: 'अभी खाली जगह' }, figure: `${total - used} / ${total}`, lo: '0%', hi: { en: '100% full', hi: '100% भरा' }, text: {
      en: 'Each cylinder is one car park. The filled part shows how much of it is taken.', hi: 'हर सिलिंडर एक पार्किंग है। भरा हुआ हिस्सा बताता है कि कितनी जगह ली जा चुकी है।' } };
  },
  air: (h) => ({ title: { en: 'Highest AQI reading', hi: 'सबसे ज़्यादा एक्यूआई' }, figure: `${Math.max(...STATIONS.map((s) => aqi(s, h)))}`, lo: '40', hi: '160', text: {
    en: 'Seven sensors report air quality. Larger, darker domes mean more pollution, and the peaks follow traffic.', hi: 'सात सेंसर हवा की गुणवत्ता बताते हैं। बड़े और गहरे गुंबद का मतलब ज़्यादा प्रदूषण है, जो ट्रैफ़िक के साथ बढ़ता है।' } }),
  water: (h) => ({ title: { en: 'Leak found near the centre', hi: 'केंद्र के पास रिसाव मिला' }, figure: t({ en: `${pressure(2, h).toFixed(1)} bar`, hi: `${pressure(2, h).toFixed(1)} बार` }), lo: '1.0 bar', hi: '4.0 bar', text: {
    en: 'The ground turns clear to show the mains. Pressure in the orange main is well below its neighbours, which points to a leak.', hi: 'ज़मीन पारदर्शी होकर नीचे की पाइपलाइन दिखाती है। नारंगी पाइप का दबाव बाकी से काफ़ी कम है, जो रिसाव का संकेत है।' } }),
  energy: (h) => {
    const mw = city.buildings.reduce((s, b) => s + (b.cap === undefined ? b.w * b.d * b.h * b.base * curve[b.kind](h) : 0), 0) / 38;
    return { title: { en: 'Power demand', hi: 'बिजली की माँग' }, figure: `${mw.toFixed(1)} MW`, lo: { en: 'Low use', hi: 'कम खपत' }, hi: { en: 'High use', hi: 'ज़्यादा खपत' }, text: {
      en: 'Offices peak in the afternoon and homes in the evening. Darker buildings use more power for their size.', hi: 'दफ़्तरों की खपत दोपहर में और घरों की शाम को बढ़ती है। गहरे रंग की इमारतें अपने आकार के हिसाब से ज़्यादा बिजली लेती हैं।' } };
  },
};
function pressure(k, h) { const demand = 0.5 * bump(h, 7.5, 2) + 0.45 * bump(h, 19, 2.2); return k === 2 ? 1.5 - demand * 0.5 : 3.6 - demand - (k % 3) * 0.12; }

const plain = { office: new THREE.Color('#f1f4ee'), home: new THREE.Color('#e6d9c6'), public: new THREE.Color('#cfdcd6') };
const col = new THREE.Color();
const pad = (n) => String(n).padStart(2, '0');
function update() {
  const r = report[layer](hour);
  $('title').textContent = t(r.title);
  $('figure').textContent = r.figure;
  $('text').textContent = t(r.text);
  $('legend').hidden = !r.lo;
  if (r.lo) { $('ramp').style.background = `linear-gradient(90deg, ${RAMP[layer].join(',')})`; $('lo').textContent = t(r.lo); $('hi').textContent = t(r.hi); }
  $('clock').textContent = `${pad(Math.floor(hour))}:${hour % 1 ? '30' : '00'}`;
  buttons.forEach(({ key, b, p }) => {
    b.textContent = t(LAYERS[key]);
    b.setAttribute('aria-pressed', key === layer);
    p.set(t(LAYERS[key]), '', key === layer ? '#ff7f4d' : '#12241f', key === layer ? '#12241f' : '#f4f7f1');
  });
  readout.set(`${t(r.title)}: ${r.figure}`, t(r.text));

  columns.visible = layer === 'parking';
  domes.visible = layer === 'air';
  leak.visible = city.pipes.visible = layer === 'water';
  city.seeThrough(layer === 'water');
  city.buildings.forEach((b, k) => {
    const src = b.cap === undefined ? b : city.buildings[b.cap];
    if (layer === 'energy') ramp('energy', (0.25 + src.base * 0.95) * curve[b.kind](hour), col);
    else col.copy(plain[b.kind]);
    city.bMesh.setColorAt(k, col);
  });
  city.bMesh.instanceColor.needsUpdate = true;
  lots.forEach((l) => { const u = lotUse(l, hour); l.fill.scale.y = u * 9; ramp('parking', u, l.fill.material.color); l.label.set(`${Math.round(u * 100)}%`); });
  STATIONS.forEach((s) => {
    const v = aqi(s, hour), size = 2.2 + (v - 40) / 26;
    ramp('air', (v - 40) / 120, s.dome.material.color);
    s.dome.scale.setScalar(size);
    s.mast.scale.y = 5 + size; s.label.position.y = 6 + size;
    s.label.set(String(v));
  });
  city.mains.forEach((m, k) => { ramp('water', (pressure(k, hour) - 1) / 3, m.material.color); if (k === 2) m.material.color.set('#e0531c'); m.material.emissive.copy(m.material.color); m.scale.set(k === 2 ? 2 : 1, k === 2 ? 2 : 1, 1); });
  leakTag.set(t({ en: `Leak  ${pressure(2, hour).toFixed(1)} bar`, hi: `रिसाव  ${pressure(2, hour).toFixed(1)} बार` }), '', '#b03812');

  // Daylight follows the clock but never gets too dark to read.
  const day = THREE.MathUtils.clamp(Math.sin(((hour - 5.5) / 13) * Math.PI), 0, 1), up = hour > 5.5 && hour < 18.5;
  const a = ((hour - 5.5) / 13) * Math.PI;
  sunDir.set(up ? Math.cos(a) * 1.1 : -0.4, up ? 0.45 + day * 0.9 : 1, 0.55).normalize();
  sun.color.set(up ? '#ffd0a0' : '#a9c1e6').lerp(new THREE.Color('#fff6e8'), day);
  sun.intensity = up ? 1.7 + day * 1.5 : 0.9;
  stage.scene.environmentIntensity = 0.32 + day * 0.3;
  stage.background.set('#5d7480').lerp(new THREE.Color('#d9e2d8'), Math.min(1, day * 2));
  placeSun();
}
const sunDir = new THREE.Vector3(1, 1, 1);
function placeSun() {
  const s = holder.scale.x, r = HALF * 1.45 * s;
  sun.target.position.copy(holder.position);
  sun.position.copy(holder.position).addScaledVector(sunDir, 80 * s);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1 * s, far: 170 * s });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.08 * s;
}

// ---------- Controls: page buttons, and matching ones in the headset ----------
const console3d = new THREE.Group();
console3d.visible = false;
stage.scene.add(console3d);
const readout = new TextPanel(0.92, 0.42, { px: 1024, title: 60, body: 42 });
readout.position.set(0, 0.62, -0.95);
console3d.add(readout);
const buttons = Object.keys(LAYERS).map((key, i) => {
  const pick = () => { layer = key; update(); };
  const b = document.createElement('button');
  b.className = 'btn';
  b.addEventListener('click', pick);
  $('layers').append(b);
  const p = new TextPanel(0.2, 0.08, { px: 320, title: 52, align: 'center' });
  p.position.set((i - 2) * 0.22, -0.12, 0.66);
  p.rotation.x = -0.9;
  console3d.add(p);
  stage.makeInteractive(p, pick);
  return { key, b, p };
});
const later = new TextPanel(0.42, 0.08, { px: 640, title: 52, align: 'center' });
later.position.set(0, -0.21, 0.72);
later.rotation.x = -0.9;
console3d.add(later);
stage.makeInteractive(later, () => { setHour((hour + 2) % 24); });
const setHour = (h) => { hour = h; $('hour').value = h; later.set(t({ en: `${pad(Math.floor(h))}:00, move on 2 hours`, hi: `${pad(Math.floor(h))}:00, 2 घंटे आगे` })); update(); };
$('hour').addEventListener('input', (e) => setHour(Number(e.target.value)));

const q = new THREE.Quaternion();
stage.onFrame((dt, time) => {
  city.move(dt, Math.min(1, traffic(hour)), time);
  stage.camera.getWorldQuaternion(q);
  const local = holder.quaternion.clone().invert().multiply(q);
  for (const o of [...lots, ...STATIONS]) o.label.quaternion.copy(local);
  leakTag.quaternion.copy(local);
  leakRing.scale.setScalar(1 + 0.12 * Math.sin(time * 3));
});

// ---------- AR and VR ----------
let session = null;
const placer = new ARPlacer(stage, holder);
const setScale = (s) => { holder.scale.setScalar(s); placeSun(); };
function ended() {
  session = null;
  placer.stop();
  setScale(1);
  console3d.visible = false;
  for (const id of ['exit', 'move']) $(id).hidden = true;
  $('ar').hidden = !support.ar;
  $('vr').hidden = !support.vr;
}
async function startAR() {
  try {
    session = await stage.startXR('immersive-ar', { overlay: $('overlay'), onEnd: ended });
    $('ar').hidden = $('vr').hidden = true;
    $('exit').hidden = $('move').hidden = false;
    toast(t({ en: 'Point at a table, then tap the ring to place the city.', hi: 'फ़ोन को मेज़ की ओर करें, फिर घेरे पर टैप करके शहर रखें।' }), 9000);
    await placer.start(session, () => {
      setScale(0.013);                                 // about 70 cm across
      holder.position.y += 0.025;
      placeSun();
      if (!stage.hasOverlay) {                         // headset AR has no web panel, so show the 3D buttons
        console3d.position.copy(holder.position);
        console3d.rotation.copy(holder.rotation);
        console3d.visible = true;
      }
      $('toast').hidden = true;
    });
  } catch (err) {
    console.error(err);
    session?.end();
    toast(t({ en: 'AR could not start. Allow camera access and try again.', hi: 'एआर शुरू नहीं हुआ। कैमरे की अनुमति दें और फिर कोशिश करें।' }));
  }
}
async function startVR() {
  try {
    session = await stage.startXR('immersive-vr', { rigPosition: [0, 0, 1.15], onEnd: ended });
    setScale(0.02);                                    // a table about 1.1 m wide
    holder.position.set(0, 0.86, 0);
    console3d.position.set(0, 0.92, 0);
    console3d.rotation.set(0, 0, 0);
    console3d.visible = true;
    placeSun();
  } catch (err) {
    console.error(err);
    toast(t({ en: 'VR could not start. Check that the headset is connected.', hi: 'वीआर शुरू नहीं हुआ। देखें कि हेडसेट जुड़ा है।' }));
  }
}
$('ar').addEventListener('click', startAR);
$('vr').addEventListener('click', startVR);
$('exit').addEventListener('click', () => session?.end());
$('move').addEventListener('click', () => placer.move());
document.querySelectorAll('.panel, .topbar').forEach((el) => el.addEventListener('beforexrselect', (e) => e.preventDefault()));

i18n.listeners.push(() => setHour(hour));
await fontsReady();
initLang($('lang'));
const support = await xrSupport();
$('ar').hidden = !support.ar;
$('vr').hidden = !support.vr;
window.sample = { stage, setHour, setLayer: (l) => { layer = l; update(); } };
