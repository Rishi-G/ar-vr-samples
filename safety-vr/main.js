import { THREE, Stage, TextPanel, Puffs, initLang, i18n, t, toast, xrSupport, fontsReady } from '../assets/common.js';
import { buildRoom, heldExtinguisher, PANEL } from './room.js';

const $ = (id) => document.getElementById(id);
const COPY = {
  idle: { title: { en: 'Electrical panel fire', hi: 'बिजली के पैनल में आग' }, text: {
    en: 'You are the first person in the plant room. Raise the alarm, pick the right extinguisher and put the fire out before it runs empty.',
    hi: 'प्लांट रूम में सबसे पहले आप पहुँचे हैं। अलार्म बजाएँ, सही अग्निशामक चुनें और उसके खाली होने से पहले आग बुझाएँ।' } },
  alarm: { title: { en: 'Raise the alarm', hi: 'अलार्म बजाएँ' }, text: {
    en: 'Press the red call point on the wall. Everyone else needs to get out while you deal with a small fire.',
    hi: 'दीवार पर लगा लाल अलार्म बटन दबाएँ। छोटी आग से निपटते समय बाकी सभी का बाहर निकलना ज़रूरी है।' } },
  choose: { title: { en: 'Choose an extinguisher', hi: 'अग्निशामक चुनें' }, text: {
    en: 'The panel may still be live. Pick the extinguisher that is safe to use on electrical equipment.',
    hi: 'पैनल में अब भी बिजली हो सकती है। वह अग्निशामक चुनें जो बिजली के उपकरण पर सुरक्षित है।' } },
  pin: { title: { en: 'Pull the pin', hi: 'पिन खींचें' }, text: {
    en: 'The pin locks the handle. Click the extinguisher in your hand, or pull the trigger in VR.',
    hi: 'पिन से हैंडल बंद रहता है। हाथ में पकड़े अग्निशामक पर क्लिक करें, या वीआर में ट्रिगर दबाएँ।' } },
  spray: { title: { en: 'Aim low, squeeze and sweep', hi: 'नीचे निशाना लगाएँ और दाएँ-बाएँ घुमाएँ' }, text: {
    en: 'Point at the base of the fire. Hold to spray and move slowly from side to side until every flame is out.',
    hi: 'आग की जड़ पर निशाना लगाएँ। दबाकर रखें और धीरे-धीरे दाएँ-बाएँ घुमाएँ, जब तक पूरी आग न बुझ जाए।' } },
  done: { title: { en: 'Fire out', hi: 'आग बुझ गई' } },
  empty: { title: { en: 'The extinguisher is empty', hi: 'अग्निशामक खाली हो गया' }, text: {
    en: 'In a real fire, leave now and close the door behind you. Try again: aim at the base and cover the full width.',
    hi: 'असली आग में अब बाहर निकलें और दरवाज़ा बंद करें। फिर कोशिश करें: आग की जड़ पर निशाना लगाएँ और पूरी चौड़ाई पर घुमाएँ।' } },
};
const NAMES = { water: { en: 'Water', hi: 'पानी' }, co2: { en: 'CO₂', hi: 'CO₂' }, foam: { en: 'Foam', hi: 'फोम' } };
const WRONG = {
  water: { en: 'Not water. It conducts electricity and could give you a shock.', hi: 'पानी नहीं। पानी में करंट दौड़ सकता है और झटका लग सकता है।' },
  foam: { en: 'Not foam. It contains water, so it can conduct electricity.', hi: 'फोम नहीं। इसमें पानी होता है, इसलिए करंट लग सकता है।' },
};
const ORDER = ['alarm', 'choose', 'pin', 'spray'];

const stage = new Stage({ canvas: $('view'), background: '#1a211e', eye: [-0.35, 1.62, 2.2], target: [-0.35, 1.22, -2.8], orbit: false, minHFov: 58, fov: 52 });
stage.offset = (w, h) => {
  if (w / h < 0.8) stage.camera.position.z = 3.75;        // stand further back on a phone held upright
  return w > 720 ? stage.camera.setViewOffset(w, h, -w * 0.17, 0, w, h) : stage.camera.setViewOffset(w, h, 0, h * 0.2, w, h);
};
stage.resize();
stage.renderer.toneMappingExposure = 0.95;
stage.scene.environmentIntensity = 0.2;
const lamp = new THREE.DirectionalLight('#f1f5ff', 1.15);
lamp.position.set(-1.5, 3.1, 2.6);
lamp.target.position.set(0, 0.6, -2);
lamp.castShadow = true;
lamp.shadow.mapSize.set(1024, 1024);
Object.assign(lamp.shadow.camera, { left: -4, right: 4, top: 3, bottom: -3, near: 0.1, far: 9 });
lamp.shadow.normalBias = 0.02;
stage.scene.add(lamp, lamp.target);
const glow = new THREE.PointLight('#ff7a2a', 0, 7, 1.6);
glow.position.set(PANEL.x, 1.1, -1.9);
const alarmLight = new THREE.PointLight('#ff2a12', 0, 6, 1.5);
alarmLight.position.set(-0.75, 2, -2.5);
stage.scene.add(glow, alarmLight);

const room = buildRoom(stage.scene);
const held = heldExtinguisher();
held.visible = false;
stage.scene.add(held);

// Wall screen repeats the instructions so they are readable inside the headset.
const board = new TextPanel(1.75, 0.95, { px: 1024, title: 66, body: 44 });
board.position.set(-2.35, 2.05, -2.96);
stage.scene.add(board);
const tags = room.exts.map((e) => {
  const tag = new TextPanel(0.4, 0.13, { px: 320, title: 58, align: 'center' });
  tag.position.set(e.position.x, 0.93, -2.6);
  stage.scene.add(tag);
  return tag;
});
// Arrows mark what to reach for next.
const arrows = [0, 1, 2].map(() => new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.11, 20).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#ff9468', toneMapped: false })));
stage.scene.add(...arrows);
const sight = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.095, 32), new THREE.MeshBasicMaterial({ color: '#f4f7f1', transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }));
sight.renderOrder = 6;
sight.visible = false;
stage.scene.add(sight);

// ---------- Fire ----------
const ZONES = [-0.55, 0, 0.55].map((dx) => ({ x: PANEL.x + dx, s: 1 }));
const FLAMES = 150, SMOKE = 60, SPRAY = 170;
const flames = new Puffs(FLAMES, 0.72);
const smoke = new Puffs(SMOKE);
const spray = new Puffs(SPRAY);
smoke.renderOrder = 1; flames.renderOrder = 2; spray.renderOrder = 3;
stage.scene.add(smoke, flames, spray);
const rand = (a, b) => a + Math.random() * (b - a);
const flameP = Array.from({ length: FLAMES }, (_, i) => ({ zone: i % 3, age: Math.random(), dx: rand(-0.3, 0.3), dz: rand(-0.02, 0.14), life: rand(0.5, 1), ph: rand(0, 9) }));
const smokeP = Array.from({ length: SMOKE }, (_, i) => ({ zone: i % 3, age: Math.random(), dx: rand(-0.3, 0.3), ph: rand(0, 9) }));
const sprayP = Array.from({ length: SPRAY }, () => ({ age: 9, p: new THREE.Vector3(), v: new THREE.Vector3() }));

function drawFire(dt, time) {
  flameP.forEach((p, i) => {
    p.age += dt / p.life;
    if (p.age > 1) { p.age = 0; p.dx = rand(-0.3, 0.3); p.dz = rand(-0.02, 0.14); p.life = rand(0.5, 1); }
    const s = ZONES[p.zone].s, a = p.age;
    const y = PANEL.base - 0.12 + a * (0.25 + 1.15 * s) * (0.75 + 0.25 * Math.sin(p.ph));
    const x = ZONES[p.zone].x + p.dx * (1 - a * 0.65) + Math.sin(time * 6 + p.ph) * 0.04 * a;
    const heat = 1 - a;
    flames.put(i, x, y, PANEL.z + 0.02 + p.dz, (0.17 + 0.22 * Math.sin(Math.min(1, a * 1.5 + 0.2) * Math.PI)) * (0.35 + 0.65 * s), 1, 0.07 + 0.4 * heat ** 3, 0.008 + 0.1 * heat ** 6, s > 0.02 ? 0.85 * Math.min(1, s * 2) * Math.min(1, a * 8) * heat : 0);
  });
  flames.commit();
  smokeP.forEach((p, i) => {
    p.age += dt * 0.28;
    if (p.age > 1) { p.age = 0; p.dx = rand(-0.3, 0.3); }
    const s = ZONES[p.zone].s, a = p.age;
    smoke.put(i, ZONES[p.zone].x + p.dx + Math.sin(time * 0.7 + p.ph) * 0.25 * a, 1.45 + a * 1.6, PANEL.z + 0.1 + a * 0.35, 0.35 + a * 0.9, 0.09, 0.1, 0.1, (0.05 + 0.3 * s) * Math.sin(a * Math.PI));
  });
  smoke.commit();
}

// ---------- Drill ----------
let state = 'idle', mistakes = 0, startedAt = 0, seconds = 0, charge = 1, spraying = false, presenting = false;
let hand = null;                                   // VR controller holding the extinguisher
const aim = new THREE.Vector3(PANEL.x, 1.1, PANEL.z);
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -PANEL.z);

function resultText() {
  const good = mistakes === 0;
  return {
    en: `You finished in ${seconds} seconds with ${mistakes} wrong ${mistakes === 1 ? 'choice' : 'choices'}. ${good ? 'CO₂ was the right pick because it does not conduct electricity.' : 'Remember: CO₂ is safe on live equipment, water and foam are not.'} Next, have the supply isolated and watch for the fire to restart.`,
    hi: `आपने ${seconds} सेकंड में अभ्यास पूरा किया। गलत चुनाव: ${mistakes}। ${good ? 'CO₂ सही विकल्प था क्योंकि इससे करंट नहीं दौड़ता।' : 'याद रखें: बिजली के उपकरण पर CO₂ सुरक्षित है, पानी और फोम नहीं।'} अब बिजली की सप्लाई बंद करवाएँ और ध्यान रखें कि आग फिर न भड़के।`,
  };
}
function paint() {
  const c = COPY[state];
  const text = t(state === 'done' ? resultText() : c.text);
  const n = ORDER.indexOf(state) + 1;
  $('step').textContent = n ? t({ en: `Step ${n} of 4`, hi: `चरण ${n} / 4` }) : '';
  $('step').hidden = !n;
  $('title').textContent = t(c.title);
  $('text').textContent = text;
  $('start').hidden = n > 0;
  $('start').textContent = t(state === 'idle' ? { en: 'Start the drill', hi: 'अभ्यास शुरू करें' } : { en: 'Try again', hi: 'फिर से करें' });
  const again = state === 'idle' ? { en: ' Pull the trigger to start.', hi: ' शुरू करने के लिए ट्रिगर दबाएँ।' } : { en: ' Pull the trigger to try again.', hi: ' फिर से करने के लिए ट्रिगर दबाएँ।' };
  board.set(t(c.title), text + (presenting && !n ? t(again) : ''));
  tags.forEach((tag, i) => tag.set(t(NAMES[room.exts[i].userData.kind])));
}
function go(next) {
  state = next;
  held.visible = ['pin', 'spray'].includes(state);
  held.userData.pin.visible = state === 'pin';
  room.exts[1].visible = !held.visible;
  spraying = false;
  paint();
}
function reset() {
  ZONES.forEach((z) => { z.s = 1; });
  mistakes = 0; charge = 1; startedAt = performance.now();
  room.button.position.z = 0.045;
  go('alarm');
}
function pressAlarm() {
  if (state !== 'alarm') return;
  room.button.position.z = 0.035;
  go('choose');
}
function choose(kind, controller) {
  if (state !== 'choose') return;
  if (kind !== 'co2') {
    mistakes++;
    toast(t(WRONG[kind]), 6000);
    board.set(t(NAMES[kind]), t(WRONG[kind]));
    return;
  }
  hand = controller ?? null;
  $('toast').hidden = true;
  go('pin');
}
const pullPin = () => { if (state === 'pin') go('spray'); };

let lastController = null;
stage.makeInteractive(room.alarm, pressAlarm);
room.exts.forEach((e) => stage.makeInteractive(e, () => choose(e.userData.kind, lastController)));
stage.makeInteractive(held, () => { if (!presenting) pullPin(); });
$('start').addEventListener('click', () => { reset(); $('view').focus({ preventScroll: true }); });

const setAim = (ray) => { const p = ray.intersectPlane(aimPlane, new THREE.Vector3()); if (p) aim.set(THREE.MathUtils.clamp(p.x, -3.5, 3.5), THREE.MathUtils.clamp(p.y, 0, 3), PANEL.z); };
stage.on('move', ({ ray }) => { if (state === 'spray') setAim(ray); });
stage.on('selectstart', ({ ray, controller }) => {
  lastController = controller ?? null;
  if (presenting) {
    if (state === 'pin') return pullPin();
    if (['idle', 'done', 'empty'].includes(state)) return void setTimeout(reset, 0);
  }
  if (state === 'spray' && (!controller || controller === hand)) { setAim(ray); spraying = true; }
});
stage.on('selectend', () => { spraying = false; });

// Keyboard: Enter performs the step, arrows aim, Space sprays.
const keys = new Set();
$('view').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.repeat) ({ idle: reset, done: reset, empty: reset, alarm: pressAlarm, choose: () => choose('co2'), pin: pullPin })[state]?.();
  if (e.key.startsWith('Arrow') || e.key === ' ') { e.preventDefault(); keys.add(e.key); }
  if (e.key === ' ' && state === 'spray') spraying = true;
  if (state === 'choose' && '123'.includes(e.key)) choose(['water', 'co2', 'foam'][e.key - 1]);
});
$('view').addEventListener('keyup', (e) => { keys.delete(e.key); if (e.key === ' ') spraying = false; });
$('view').addEventListener('blur', () => { keys.clear(); spraying = false; });

const tip = new THREE.Vector3(), dir = new THREE.Vector3(), tmp = new THREE.Vector3(), look = new THREE.Matrix4();
let lowHint = 0;
stage.onFrame((dt, time) => {
  if (state === 'spray') {
    aim.x += ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) * dt * 1.2;
    aim.y += ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * dt * 1.2;
  }
  // Extinguisher in hand
  if (held.visible) {
    if (presenting && hand) {
      const ray = stage.aimFrom(hand);
      if (state === 'spray') setAim(ray);
      hand.getWorldPosition(tmp);
      held.position.copy(tmp).add(dir.set(0, -0.62, 0));
    } else {
      const narrow = stage.camera.aspect < 0.8;
      held.position.set(stage.camera.position.x + (narrow ? 0.24 : 0.42), narrow ? 0.42 : 0.72, stage.camera.position.z - 0.95);
    }
    const goal = state === 'spray' ? aim : tmp.set(PANEL.x, 1.2, PANEL.z);
    held.rotation.y = Math.atan2(held.position.x - goal.x, held.position.z - goal.z);
    held.updateMatrixWorld();
  }
  // Spray and its effect on the fire
  const active = state === 'spray' && spraying && charge > 0;
  held.userData.tip.getWorldPosition(tip);
  dir.copy(aim).sub(tip).normalize();
  let spawn = active ? Math.ceil(dt * 200) : 0;
  sprayP.forEach((p, i) => {
    if (p.age >= 1 && spawn > 0) {
      spawn--;
      p.age = Math.random() * 0.1;
      p.p.copy(tip);
      p.v.copy(dir).multiplyScalar(rand(5.5, 7)).add(tmp.set(rand(-0.35, 0.35), rand(-0.3, 0.35), rand(-0.2, 0.2)));
    }
    if (p.age < 1) {
      p.age += dt * 1.25;
      p.p.addScaledVector(p.v, dt);
      if (p.p.z < PANEL.z + 0.05) { p.p.z = PANEL.z + 0.05; p.v.set(p.v.x * 0.2 + rand(-0.8, 0.8), rand(-0.2, 0.9), rand(0, 0.6)); }
      p.v.multiplyScalar(1 - dt * 1.4);
      spray.put(i, p.p.x, p.p.y, p.p.z, 0.05 + p.age * 0.5, 0.9, 0.95, 0.97, 0.3 * (1 - p.age));
    } else spray.put(i, 0, -9, 0, 0, 0, 0, 0, 0);
  });
  spray.commit();
  if (active) {
    charge -= dt / 18;
    const low = aim.y < PANEL.base + 0.32 && aim.y > PANEL.base - 0.4;
    let touching = false;
    for (const z of ZONES) if (low && Math.abs(aim.x - z.x) < 0.33) { z.s = Math.max(0, z.s - dt * 0.55); touching = true; }
    lowHint = !low && Math.abs(aim.x - PANEL.x) < 1.2 ? lowHint + dt : 0;
    if (lowHint > 1.2) { lowHint = -4; const m = t({ en: 'Aim lower, at the base of the fire.', hi: 'नीचे निशाना लगाएँ, आग की जड़ पर।' }); toast(m, 3000); board.set(t(COPY.spray.title), m); }
    sight.material.color.set(touching ? '#7fe0a8' : '#f4f7f1');
    if (ZONES.every((z) => z.s === 0)) { seconds = Math.round((performance.now() - startedAt) / 1000); go('done'); } else if (charge <= 0) go('empty');
  }
  if (state === 'spray') for (const z of ZONES) if (z.s > 0) z.s = Math.min(1, z.s + dt * 0.05);
  drawFire(dt, time);
  const total = (ZONES[0].s + ZONES[1].s + ZONES[2].s) / 3;
  glow.intensity = total * (3.4 + Math.sin(time * 9) * 0.25 + Math.sin(time * 14) * 0.2);
  // The beacon breathes slowly rather than flashing, so it is safe for photosensitive users.
  const on = ['choose', 'pin', 'spray'].includes(state) ? 0.5 + 0.5 * Math.sin(time * 4) : 0;
  room.beacon.material.emissiveIntensity = on * 4;
  alarmLight.intensity = on * 1.2;

  sight.visible = state === 'spray';
  sight.position.set(aim.x, aim.y, PANEL.z + 0.3);
  const bob = 0.03 * Math.sin(time * 4);
  arrows.forEach((a, i) => {
    a.visible = state === 'choose' || (state === 'alarm' && i === 0);
    if (state === 'alarm') a.position.set(-0.75, 1.66 + bob, -2.85);
    else a.position.set(room.exts[i].position.x, 1.1 + bob, -2.55);
  });
});

// ---------- VR ----------
$('vr').addEventListener('click', async () => {
  try {
    await stage.startXR('immersive-vr', {
      rigPosition: [-0.35, 0, 0.1],
      onStart() { presenting = true; go('idle'); },
      onEnd() { presenting = false; hand = null; go('idle'); },
    });
  } catch (err) { console.error(err); toast(t({ en: 'VR could not start. Check that the headset is connected.', hi: 'वीआर शुरू नहीं हुआ। देखें कि हेडसेट जुड़ा है।' })); }
});

i18n.listeners.push(paint);
await fontsReady();
initLang($('lang'));
go('idle');
if ((await xrSupport()).vr) $('vr').hidden = false;
window.sample = { stage, reset, pressAlarm, choose, pullPin, setAim: (x, y) => aim.set(x, y, PANEL.z), hold: (v) => { spraying = v; }, get state() { return state; }, ZONES };
