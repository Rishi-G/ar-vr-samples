import { THREE, Stage, ARPlacer, TextPanel, initLang, i18n, t, toast, xrSupport, fontsReady } from '../assets/common.js';
import { buildPavilion } from './pavilion.js';

const $ = (id) => document.getElementById(id);
const PARTS = {
  plinth: { at: [-3.2, 0.75, 4.35], name: { en: 'Plinth', hi: 'चबूतरा' }, text: {
    en: 'The raised stone base keeps ground damp and rainwater away from the building. It also lifts the pavilion so people can see it from a distance.',
    hi: 'पत्थर का ऊँचा आधार इमारत को ज़मीन की नमी और बारिश के पानी से बचाता है। इससे मंडप दूर से भी दिखाई देता है।' } },
  columns: { at: [1, 2.1, 3.45], name: { en: 'Columns and jali', hi: 'स्तंभ और जाली' }, text: {
    en: 'Twelve columns carry the roof. Between them are cusped arches and pierced stone screens called jali, which let air through and soften the sun.',
    hi: 'बारह स्तंभ छत का भार उठाते हैं। इनके बीच नक्काशीदार मेहराब और पत्थर की जालियाँ हैं, जिनसे हवा आती है और धूप नरम हो जाती है।' } },
  eaves: { at: [2.6, 3.95, 4.2], name: { en: 'Chhajja', hi: 'छज्जा' }, text: {
    en: 'The sloping stone eaves throw rain clear of the walls and shade the arches through the hot part of the day.',
    hi: 'ढलवाँ पत्थर का छज्जा बारिश का पानी दीवारों से दूर गिराता है और गर्म समय में मेहराबों को छाया देता है।' } },
  chhatris: { at: [-2.5, 5.75, 3.2], name: { en: 'Chhatris', hi: 'छतरियाँ' }, text: {
    en: 'A small domed kiosk stands at each corner. The four chhatris frame the main dome and balance the outline of the roof.',
    hi: 'हर कोने पर एक छोटी गुंबददार छतरी है। चारों छतरियाँ मुख्य गुंबद को घेरकर छत की आकृति को संतुलित करती हैं।' } },
  dome: { at: [0.6, 6.7, 1.9], name: { en: 'Dome and kalash', hi: 'गुंबद और कलश' }, text: {
    en: 'The marble dome sits on an eight-sided drum. Lotus petals ring the top, and the brass finial, or kalash, completes it.',
    hi: 'संगमरमर का गुंबद आठ कोनों वाले आधार पर टिका है। ऊपर कमल की पंखुड़ियाँ हैं और सबसे ऊपर पीतल का कलश है।' } },
};
const INTRO = { name: { en: 'A pavilion you can walk around', hi: 'एक मंडप, जिसे आप चारों ओर से देख सकते हैं' }, text: {
  en: 'Choose a numbered part to learn what it does, or pull the building apart to see how it stacks up.',
  hi: 'किसी भाग का काम जानने के लिए उसका नंबर चुनें, या इमारत के भागों को अलग करके देखें कि वह कैसे बनी है।' } };

const stage = new Stage({ canvas: $('view'), background: '#d9e2d8', eye: [10, 6, 15.3], target: [0, 3.7, 0], minHFov: 48, fov: 38 });
stage.controls.minDistance = 6;
stage.controls.maxDistance = 42;
stage.scene.fog = new THREE.Fog('#d9e2d8', 26, 70);
// Leave room for the panel: beside it on desktop, above it on phones.
stage.offset = (w, h) => (w > 720 ? stage.camera.setViewOffset(w, h, -190, 0, w, h) : stage.camera.setViewOffset(w, h, 0, h * 0.17, w, h));
stage.resize();

const sun = new THREE.DirectionalLight('#ffe2bd', 3.2);
sun.position.set(9, 14, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 13, bottom: -9, near: 1, far: 40 });
sun.shadow.normalBias = 0.03;
stage.scene.add(sun, sun.target);

const holder = new THREE.Group();          // placed and scaled in AR
const { root, parts } = buildPavilion();
holder.add(root);
stage.scene.add(holder);

const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#b9c7b1', roughness: 1 }));
const court = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 0.06, 64), new THREE.MeshStandardMaterial({ color: '#d8c6a6', roughness: 1 }));
court.position.y = -0.035;
ground.position.y = -0.066;
ground.receiveShadow = court.receiveShadow = true;
stage.scene.add(ground, court);
const arShadow = new THREE.Mesh(new THREE.PlaneGeometry(24, 24).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.3 }));
arShadow.receiveShadow = true;
arShadow.visible = false;
holder.add(arShadow);

// ---------- Numbered markers ----------
let current = null;
let explode = 0;
const markers = Object.entries(PARTS).map(([key, info], i) => {
  const m = new TextPanel(0.62, 0.62, { px: 128, title: 78, align: 'center' });
  m.material.depthTest = false;
  m.renderOrder = 5;
  m.position.set(info.at[0], info.at[1] - parts[key].y, info.at[2]);
  parts[key].group.add(m);
  stage.makeInteractive(m, () => select(key));
  const b = document.createElement('button');
  b.className = 'btn';
  b.addEventListener('click', () => select(key));
  $('parts').append(b);
  return { key, m, b, n: i + 1 };
});
// Shown beside the model on AR headsets, where the web panel is not visible.
const label = new TextPanel(4.4, 2.3, { px: 1024, title: 74, body: 50 });
label.visible = false;
holder.add(label);

function paint() {
  const info = current ? PARTS[current] : INTRO;
  $('title').textContent = t(info.name);
  $('text').textContent = t(info.text);
  label.set(t(info.name), t(info.text));
  for (const { key, m, b, n } of markers) {
    const on = key === current;
    m.set(String(n), '', on ? '#ff7f4d' : '#12241f', on ? '#12241f' : '#f4f7f1');
    b.textContent = `${n}  ${t(PARTS[key].name)}`;
    b.setAttribute('aria-pressed', on);
  }
  $('scale').textContent = t(lifeSize ? { en: 'Table size', hi: 'मेज़ जितना आकार' } : { en: 'Life size', hi: 'असली आकार' });
}
function select(key) {
  current = current === key ? null : key;
  speechSynthesis?.cancel();
  paint();
}

$('explode').addEventListener('input', (e) => { explode = Number(e.target.value); });
let shown = 0;
const q = new THREE.Quaternion();
stage.onFrame((dt) => {
  const before = shown;
  shown += (explode - shown) * Math.min(1, dt * 8);
  if (Math.abs(shown - before) > 1e-5 && !session) {      // step back so the opened building stays in view
    const { target } = stage.controls, k = (1 + 0.42 * shown) / (1 + 0.42 * before);
    stage.camera.position.sub(target).multiplyScalar(k);
    target.y += (shown - before) * 1.9;
    stage.camera.position.add(target);
  }
  for (const p of Object.values(parts)) p.group.position.y = p.y + p.lift * shown * 0.62;
  // Markers face the viewer.
  stage.camera.getWorldQuaternion(q);
  const local = holder.quaternion.clone().invert().multiply(q);
  for (const { m } of markers) m.quaternion.copy(local);
  if (label.visible) label.quaternion.copy(local);
});

// ---------- Narration with the browser's own voice ----------
if (!('speechSynthesis' in window)) $('listen').hidden = true;
$('listen').addEventListener('click', () => {
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
  const say = new SpeechSynthesisUtterance(t((current ? PARTS[current] : INTRO).text));
  say.lang = i18n.lang === 'hi' ? 'hi-IN' : 'en-IN';
  say.voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-') === say.lang) ?? null;
  speechSynthesis.speak(say);
});

// ---------- AR ----------
let lifeSize = false;
let session = null;
const TABLE = 0.07;                       // 9 m plinth becomes about 63 cm
const placer = new ARPlacer(stage, holder);
function applyScale() {
  const s = session && !lifeSize ? TABLE : 1;
  holder.scale.setScalar(s);
  const r = 13 * s;
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, far: 40 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.target.position.copy(holder.position);
  sun.position.copy(holder.position).add(new THREE.Vector3(9, 14, 8));
  sun.shadow.normalBias = 0.03 * s;
}
const arUI = (on) => {
  for (const o of [ground, court]) o.visible = !on;
  arShadow.visible = on;
  stage.scene.fog.near = on ? 500 : 26;
  stage.scene.fog.far = on ? 900 : 70;
  $('ar').hidden = on;
  $('exit').hidden = $('scale').hidden = $('move').hidden = !on;
};
async function startAR() {
  try {
    session = await stage.startXR('immersive-ar', {
      overlay: $('overlay'),
      onEnd() {
        session = null; lifeSize = false; label.visible = false;
        placer.stop(); applyScale(); arUI(false); paint();
      },
    });
    arUI(true);
    label.position.set(0, 8.6, 0);
    toast(t({ en: 'Point at the floor or a table, then tap the ring to place it.', hi: 'फ़ोन को फ़र्श या मेज़ की ओर करें, फिर घेरे पर टैप करके मॉडल रखें।' }), 9000);
    await placer.start(session, () => { applyScale(); label.visible = !stage.hasOverlay; $('toast').hidden = true; });
  } catch (err) {
    console.error(err);
    session?.end();
    toast(t({ en: 'AR could not start. Allow camera access and try again.', hi: 'एआर शुरू नहीं हुआ। कैमरे की अनुमति दें और फिर कोशिश करें।' }));
  }
}
$('exit').addEventListener('click', () => session?.end());
$('scale').addEventListener('click', () => { lifeSize = !lifeSize; applyScale(); paint(); });
$('move').addEventListener('click', () => placer.move());
// A tap on the controls must not also tap the scene behind them.
document.querySelectorAll('.panel, .topbar').forEach((el) => el.addEventListener('beforexrselect', (e) => e.preventDefault()));

/** iPhone and iPad: export the model as USDZ and open it in AR Quick Look. */
async function quickLook() {
  const button = $('ar');
  button.disabled = true;
  try {
    const { USDZExporter } = await import('three/addons/exporters/USDZExporter.js');
    const { root: copy } = buildPavilion();
    copy.scale.setScalar(TABLE);
    copy.updateMatrixWorld(true);
    const data = await new USDZExporter().parseAsync(copy);
    const a = document.createElement('a');
    a.rel = 'ar';
    a.href = URL.createObjectURL(new Blob([data], { type: 'model/vnd.usdz+zip' }));
    a.download = 'pavilion.usdz';
    a.append(document.createElement('img'));       // Quick Look needs an image child
    a.click();
  } catch (err) {
    console.error(err);
    toast(t({ en: 'The AR model could not be prepared on this device.', hi: 'इस डिवाइस पर एआर मॉडल तैयार नहीं हो सका।' }));
  }
  button.disabled = false;
}

i18n.listeners.push(paint);
await fontsReady();
initLang($('lang'));

const { ar } = await xrSupport();
const ios = document.createElement('a').relList.supports('ar');
if (ar || ios) {
  $('ar').hidden = false;
  $('ar').addEventListener('click', ar ? startAR : quickLook);
}
const hint = () => {
  $('hint').textContent = t(ar || ios
    ? { en: 'Drag to look around.', hi: 'चारों ओर देखने के लिए खींचें।' }
    : { en: 'Drag to look around. Open this page on an Android phone in Chrome, or on an iPhone, to place it in your room.', hi: 'चारों ओर देखने के लिए खींचें। अपने कमरे में रखने के लिए यह पेज Android के Chrome या iPhone पर खोलें।' });
};
i18n.listeners.push(hint);
hint();
window.sample = { stage, select, setExplode: (v) => { explode = v; } };
