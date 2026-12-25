// Shared helpers for the three samples: stage, input, WebXR sessions, language, text panels.
import { SurfaceLock } from './lock.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { i18n, t, setLang, initLang } from './lang.js';

export function toast(message, ms = 4000) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---------- Stage ----------
export class Stage {
  constructor({ canvas, background, eye, target, orbit = true, minHFov = 50, fov = 45 }) {
    this.background = background ? new THREE.Color(background) : null;
    this.minHFov = minHFov;
    this.baseFov = fov;
    this.scene = new THREE.Scene();
    this.scene.background = this.background;
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 300);
    this.camera.position.set(...eye);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(1);          // each sample picks its own sharpness; never start with a full Retina-size buffer
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.xr.enabled = true;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    // The rig moves the viewer in VR. On screen it stays at the origin.
    this.rig = new THREE.Group();
    this.rig.add(this.camera);
    this.scene.add(this.rig);

    this.interactive = new Set();
    this.frameFns = [];
    this.handlers = { selectstart: [], selectend: [], move: [] };
    this.ray = new THREE.Raycaster();

    if (orbit) {
      this.controls = new OrbitControls(this.camera, canvas);
      this.controls.target.set(...target);
      this.controls.enableDamping = true;
      this.controls.maxPolarAngle = Math.PI * 0.49;
      this.controls.update();
    } else {
      this.camera.lookAt(...target);
    }
    this.#pointer(canvas);
    this.#controllers();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.last = performance.now();
    this.renderer.setAnimationLoop((now, frame) => this.step(Math.min((now - this.last) / 1000, 0.1), now, frame));
  }

  step(dt, now = this.last + dt * 1000, frame = null) {
    this.last = now;
    if (!this.renderer.xr.isPresenting) this.controls?.update();
    for (const fn of this.frameFns) fn(dt, now / 1000, frame);
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    if (this.renderer.xr.isPresenting) return;
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the scene inside narrow phone screens by widening the vertical field of view.
    const needed = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.minHFov / 2)) / this.camera.aspect);
    this.camera.fov = Math.max(this.baseFov, THREE.MathUtils.radToDeg(needed));
    this.offset?.(w, h);
    this.camera.updateProjectionMatrix();
  }

  onFrame(fn) { this.frameFns.push(fn); }
  on(type, fn) { this.handlers[type].push(fn); }
  emit(type, data) { this.handlers[type].forEach((fn) => fn(data)); }

  makeInteractive(object, onSelect) {
    object.userData.onSelect = onSelect;
    this.interactive.add(object);
    return object;
  }

  pick() {
    const shown = [...this.interactive].filter((o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; });
    const hit = this.ray.intersectObjects(shown, true)[0];
    if (!hit) return null;
    let o = hit.object;
    while (o && !o.userData.onSelect) o = o.parent;
    return o && { object: o, hit };
  }

  #pointer(canvas) {
    const ndc = new THREE.Vector2();
    let down = null;
    const aim = (e) => {
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.ray.setFromCamera(ndc, this.camera);
      this.emit('move', { ray: this.ray.ray, ndc });
    };
    canvas.addEventListener('pointermove', (e) => {
      if (this.renderer.xr.isPresenting) return;
      aim(e);
      if (e.pointerType === 'mouse' && !e.buttons) canvas.style.cursor = this.pick() ? 'pointer' : '';
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (this.renderer.xr.isPresenting) return;
      aim(e);
      down = [e.clientX, e.clientY];
      this.emit('selectstart', { ray: this.ray.ray });
    });
    addEventListener('pointerup', (e) => {
      if (!down) return;
      const still = Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8;
      down = null;
      this.emit('selectend', {});
      if (still && e.target === canvas) { aim(e); const p = this.pick(); p?.object.userData.onSelect(p.hit); }
    });
    addEventListener('pointercancel', () => { if (down) { down = null; this.emit('selectend', {}); } });
  }

  #controllers() {
    const line = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -3)]);
    this.controllers = [0, 1].map((i) => {
      const c = this.renderer.xr.getController(i);
      const beam = new THREE.Line(line, new THREE.LineBasicMaterial({ color: 0xff7f4d }));
      beam.visible = false;
      c.add(beam);
      c.userData.beam = beam;
      c.addEventListener('connected', (e) => {
        beam.visible = e.data.targetRayMode !== 'screen';
        c.userData.source = e.data;
      });
      c.addEventListener('disconnected', () => { beam.visible = false; c.userData.source = null; });
      c.addEventListener('selectstart', () => this.emit('selectstart', { ray: this.aimFrom(c), controller: c }));
      c.addEventListener('selectend', () => this.emit('selectend', { controller: c }));
      c.addEventListener('select', () => {
        this.aimFrom(c);
        const p = this.pick();
        if (p) p.object.userData.onSelect(p.hit);
        else this.onEmptySelect?.();
      });
      this.rig.add(c);
      return c;
    });
  }

  aimFrom(controller) {
    controller.updateWorldMatrix(true, false);
    this.ray.setFromXRController(controller);
    return this.ray.ray;
  }

  // ---------- WebXR ----------
  async startXR(mode, { overlay, rigPosition = [0, 0, 0], onStart, onEnd } = {}) {
    const ar = mode === 'immersive-ar';
    const init = { optionalFeatures: ['local-floor', 'hand-tracking'] };
    if (ar) {
      init.requiredFeatures = ['hit-test'];
      init.optionalFeatures = ['local-floor'];
      if (overlay) { init.optionalFeatures.push('dom-overlay'); init.domOverlay = { root: overlay }; }
    }
    const session = await navigator.xr.requestSession(mode, init);
    const saved = { pos: this.camera.position.clone(), quat: this.camera.quaternion.clone() };
    this.renderer.xr.setReferenceSpaceType(ar ? 'local' : 'local-floor');
    this.rig.position.set(...rigPosition);
    if (ar) this.scene.background = null;
    document.body.classList.toggle('in-xr', ar);
    session.addEventListener('end', () => {
      this.rig.position.set(0, 0, 0);
      this.scene.background = this.background;
      this.camera.position.copy(saved.pos);
      this.camera.quaternion.copy(saved.quat);
      document.body.classList.remove('in-xr');
      onEnd?.();
      this.resize();
    });
    await this.renderer.xr.setSession(session);
    this.hasOverlay = Boolean(session.domOverlayState);
    onStart?.(session);
    return session;
  }
}

export async function xrSupport() {
  const check = async (m) => { try { return Boolean(await navigator.xr?.isSessionSupported(m)); } catch { return false; } };
  const [ar, vr] = await Promise.all([check('immersive-ar'), check('immersive-vr')]);
  return { ar, vr };
}

/** The ring on the floor that shows where a tap will put things. */
export function makeReticle() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { sure: { value: 1 } },
    vertexShader: 'varying vec2 p; void main(){ p = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 p; uniform float sure; void main(){ float d = length(p), w = fwidth(d) * 1.5; float ring = smoothstep(0.045 + w, 0.045, abs(d - 0.78)), dot_ = smoothstep(0.10 + w, 0.10, d), edge = smoothstep(0.10 + w, 0.10, abs(d - 0.78)), a = max(max(ring, dot_), edge * 0.45); if (a < 0.02) discard; vec3 c = mix(vec3(0.0), mix(vec3(1.0), vec3(1.0, 0.80, 0.42), sure), max(ring, dot_)); gl_FragColor = vec4(c, a); }' }));
  m.renderOrder = 20; m.frustumCulled = false; m.visible = false; return m;
}

/** What to ask the phone for. Depth is a bonus: it measures plain surfaces that show no detail. */
export async function startAR(overlay) {
  const init = { requiredFeatures: ['hit-test'], optionalFeatures: ['local-floor', 'dom-overlay', 'hand-tracking'], domOverlay: { root: overlay } }, phone = /Android/.test(navigator.userAgent) && !/Quest|Oculus/.test(navigator.userAgent);
  try { return await navigator.xr.requestSession('immersive-ar', { ...init, optionalFeatures: [...init.optionalFeatures, ...(phone ? ['depth-sensing', 'camera-access'] : [])], ...(phone ? { depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] } } : {}) }); } catch (e) { if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw e; return navigator.xr.requestSession('immersive-ar', init); }
}

/**
 * Finds a level surface, puts `content` exactly where the ring is and keeps it there.
 * onState('search' | 'ready' | 'ask' | 'lost' | null) lets the page say what to do next. `size` is the size chosen by the page (fit) and by pinching.
 */
/** Moves the shadows along with an object that is shifted or resized, without drawing them again. Call with fresh = true when they are about to be drawn. */
export function followShadow(light, world, fresh) {
  const u = light.userData, s = light.shadow; if (fresh) { u.from = world.matrixWorld.clone(); u.map = null; return; }
  if (!u.from || s.needsUpdate) return; u.map ??= s.matrix.clone(); s.matrix.copy(u.map).multiply(u.from).multiply(TILT.copy(world.matrixWorld).invert());
}
const TILT = new THREE.Matrix4();
const middle = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
export class ARPlacer {
  constructor(stage, content) {
    this.stage = stage; this.content = content; this.size = 1; this.info = { hits: '-', state: '-', pose: '-', far: 0, trip: 0, slips: 0, shake: 0 };
    this.home = new THREE.Vector3(); this.reticle = makeReticle(); this.reticle.matrixAutoUpdate = false; stage.scene.add(this.reticle);
    this.eye = new THREE.Vector3(); this.was = new THREE.Vector3(); this.dir = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.m = new THREE.Matrix4();
    this.shake = 0; this.felt = 0; this.calm = new THREE.Vector3();
    this.onMotion = (e) => { const a = e.acceleration?.x != null ? e.acceleration : e.accelerationIncludingGravity; if (a?.x == null) return; this.v.set(a.x, a.y, a.z); if (!this.felt) this.calm.copy(this.v); this.calm.lerp(this.v, 0.06); this.shake += (this.v.distanceTo(this.calm) - this.shake) * 0.12; this.felt = performance.now(); };
    this.fingers = null; this.onTouch = (e) => this.#pinch(e);
    stage.onFrame((dt, time, frame) => this.#update(dt, frame));
  }
  async start(session, onPlaced) {
    this.onPlaced = onPlaced; this.session = session; this.content.visible = false; this.#search(); this.trail = []; this.info.slips = this.info.trip = 0; this.known = false; this.sharp = 1; this.beat = 1 / 30; this.lock = new SurfaceLock(this.stage.renderer);
    addEventListener('devicemotion', this.onMotion); for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) addEventListener(t, this.onTouch, { passive: true }); document.body.classList.add('ar-touch');
    // Look in five directions at once, both for whole surfaces and for single spots on them.
    const viewer = await session.requestReferenceSpace('viewer'), ways = [[0, 0], [0, -0.17], [-0.15, -0.05], [0.15, -0.05], [0, 0.13]];
    const ask = async (o) => session.requestHitTestSource({ space: viewer, ...o }).catch(() => null), ray = ([x, y]) => (window.XRRay ? { offsetRay: new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x, y, z: -1, w: 0 }) } : {});
    this.planes = (await Promise.all((window.XRRay ? ways : [ways[0]]).map((w) => ask(ray(w))))).filter(Boolean); this.spots = (await Promise.all((window.XRRay ? ways : [ways[0]]).map((w) => ask({ ...ray(w), entityTypes: ['point'] })))).filter(Boolean);
    if (this.session !== session) return; this.stage.onEmptySelect = () => this.place();
  }
  /** Puts the object at the ring. `drop` is only given when the person had to say what they are pointing at. */
  place(drop) {
    if (!this.placing || performance.now() - this.since < 450) return; const e = this.eye;
    if (drop && this.dir.y < -0.12) { const k = Math.min(drop / -this.dir.y, 3.2); this.ring = { x: e.x + this.dir.x * k, y: e.y - drop, z: e.z + this.dir.z * k, sure: 0 }; } else if (!this.reticle.visible) return;
    const r = this.ring, p = this.content.position.set(r.x, r.y, r.z); this.content.rotation.set(0, Math.atan2(e.x - p.x, e.z - p.z), 0);
    this.sure = r.sure; this.placing = false; this.reticle.visible = false; this.content.visible = true; this.since = performance.now(); this.trail = []; this.home.copy(p); this.turn = this.content.rotation.y; this.lock?.reset(); this.size = this.fit?.(e.y - r.y, e.distanceTo(p)) ?? 1; this.info.state = 'placed'; if (this.sure > 1) this.#settled();
    this.onPlaced?.(); this.onSettle?.();
  }
  move() { this.content.visible = false; this.#search(); }
  stop() {
    for (const s of [...(this.planes ?? []), ...(this.spots ?? [])]) s.cancel?.(); this.lock?.dispose(); this.lock = null; this.planes = this.spots = null; this.session = null; this.placing = false; this.reticle.visible = false; this.stage.onEmptySelect = null; this.size = 1;
    removeEventListener('devicemotion', this.onMotion); for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) removeEventListener(t, this.onTouch); document.body.classList.remove('ar-touch');
    this.content.visible = true; this.content.position.set(0, 0, 0); this.content.rotation.set(0, 0, 0);
  }
  #search() { this.placing = true; this.since = performance.now(); this.seen = []; this.ring = null; this.reticle.visible = false; this.sure = 0; this.info.state = '-'; this.#state('search'); }
  #state(s) { if (this.info.state === s) return; this.info.state = s; this.onState?.(s); }
  #settled() { this.sure = 2; }

  #update(dt, frame) {
    if (!frame || !this.planes) return;
    const space = this.stage.renderer.xr.getReferenceSpace(), pose = frame.getViewerPose(space), now = performance.now(); this.info.pose = !pose ? 'lost' : pose.emulatedPosition ? 'turning only' : 'tracking'; this.info.shake = +this.shake.toFixed(2);
    if (!pose) { this.lost = (this.lost ?? 0) + dt; if (this.lost > 0.6 && !this.placing) this.onState?.('lost'); this.trail = []; return; }
    if (this.lost > 0.6 && !this.placing) this.onState?.(null); this.lost = 0;
    const o = pose.transform.position, u = pose.transform.orientation; this.was.copy(this.eye); this.eye.set(o.x, o.y, o.z); this.dir.set(0, 0, -1).applyQuaternion(this.q.set(u.x, u.y, u.z, u.w));
    if (!this.known) { this.was.copy(this.eye); this.known = true; } this.info.trip += Math.min(1, this.was.distanceTo(this.eye));
    this.#pace(dt, pose);
    if (!this.placing) { this.#fingers(now); this.#steady(now); this.#hold(pose, now, dt); this.info.far = +this.eye.distanceTo(this.content.position).toFixed(2); if (this.sure > 1) return; }
    const found = this.#look(frame, space, pose, now);
    if (this.placing) this.#aim(found, now); else if (now - this.since < 45000) this.#correct(found);
  }

  /** Where the surface is, best knowledge first: a recognised plane, measured depth, single spots. */
  #look(frame, space, pose, now) {
    const e = this.eye, add = (x, y, z, kind) => { const drop = e.y - y; if (drop > 0.1 && drop < 2.6) this.seen.push({ x, y, z, kind, t: now }); };
    for (const s of this.planes) for (const h of frame.getHitTestResults(s).slice(0, 2)) { const m = h.getPose(space)?.transform.matrix; if (m && m[5] > 0.92) { add(m[12], m[13], m[14], 3); break; } }
    for (const s of this.spots) for (const h of frame.getHitTestResults(s).slice(0, 2)) { const p = h.getPose(space)?.transform.position; if (p) add(p.x, p.y, p.z, 1); }
    if (this.dir.y < -0.15 && (this.tick = (this.tick ?? 0) + 1) % 3 === 0) this.#depth(frame, pose, add);
    this.seen = this.seen.filter((p) => now - p.t < (p.kind === 3 ? 700 : 2200)); if (this.seen.length > 700) this.seen.splice(0, this.seen.length - 700);
    const n = (k) => this.seen.filter((p) => p.kind === k).length; this.info.hits = n(3) ? 'surface' : n(2) ? `depth ${n(2)}` : `${n(1)} spots`; return this.seen;
  }
  #depth(frame, pose, add) {
    if (!frame.getDepthInformation || this.noDepth) return; const view = pose.views[0]; let d; try { d = frame.getDepthInformation(view); } catch { this.noDepth = true; return; } if (!d) return;
    const P = view.projectionMatrix, pts = []; this.m.fromArray(view.transform.matrix);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const x = 0.5 + i * 0.07, y = 0.5 + j * 0.05; let z = 0; try { z = d.getDepthInMeters(x, y); } catch { return; } if (z > 0.15 && z < 5) pts.push(new THREE.Vector3(((x * 2 - 1 + P[8]) / P[0]) * z, ((1 - y * 2 + P[9]) / P[5]) * z, -z).applyMatrix4(this.m)); }
    if (pts.length < 12) return; const y = middle(pts.map((p) => p.y)), rough = middle(pts.map((p) => Math.abs(p.y - y))), far = pts[pts.length >> 1].distanceTo(this.eye);
    if (rough < 0.02 + far * 0.035) { const k = (this.eye.y - y) / -this.dir.y; add(this.eye.x + this.dir.x * k, y, this.eye.z + this.dir.z * k, 2); }
  }
  /** Seen points that lie along `way` as seen from the eye. */
  #near(list, way, angle) { return list.filter((p) => { const x = p.x - this.eye.x, y = p.y - this.eye.y, z = p.z - this.eye.z; return (x * way.x + y * way.y + z * way.z) / Math.hypot(x, y, z) > Math.cos(angle); }); }
  #aim(seen, now) {
    const f = this.dir, e = this.eye; if (f.y > -0.12) { this.reticle.visible = false; if (this.info.state === 'ready') this.#state('search'); return; }
    let y = null, sure = 0;
    for (const [kind, least, angle, s] of [[3, 1, 0.05, 2], [2, 2, 0.2, 1], [3, 1, 0.35, 2], [1, 8, 0.3, 1]]) { const c = this.#near(seen.filter((p) => p.kind === kind), f, angle); if (c.length < least) continue; const m = middle(c.map((p) => p.y)); if (kind === 1 && middle(c.map((p) => Math.abs(p.y - m))) > 0.05) continue; y = m; sure = s; break; }
    if (y === null) { this.reticle.visible = false; this.#state(now - this.since > 9000 ? 'ask' : 'search'); return; }
    const k = Math.min((e.y - y) / -f.y, 5), r = { x: e.x + f.x * k, y, z: e.z + f.z * k, sure }; if (this.ring && Math.abs(this.ring.y - y) < 0.05) r.y = this.ring.y + (y - this.ring.y) * 0.2;
    this.ring = r; this.reticle.material.uniforms.sure.value = sure > 1 ? 1 : 0.6; this.reticle.matrix.makeScale(...Array(3).fill(THREE.MathUtils.clamp(k * 0.55, 0.3, 1.1))).setPosition(r.x, r.y, r.z); this.reticle.visible = true; this.#state('ready');
  }
  /**
   * Placed before the surface was fully known. Scaling the object about the eye does not change the picture at all,
   * so the distance can be put right in one step without the person seeing anything move.
   */
  #correct(seen) {
    const p = this.content.position, way = this.v.copy(p).sub(this.eye), l = way.length(); if (l < 0.05) return; way.divideScalar(l); if (way.y > -0.12) return;
    for (const [kind, least, s] of [[3, 2, 2], [2, 6, 1], [1, 14, 1]]) {
      if (s < this.sure || (s === 1 && this.sure === 1)) continue; const c = this.#near(seen.filter((q) => q.kind === kind), way, 0.21); if (c.length < least) continue;
      const y = middle(c.map((q) => q.y)), k = (this.eye.y - y) / (this.eye.y - p.y); if (!(k > 0.08 && k < 6)) continue;
      p.sub(this.eye).multiplyScalar(k).add(this.eye); p.y = y; this.home.copy(p); if (Math.abs(k - 1) > 0.02) this.lock?.reset(); this.size *= k; this.sure = s; this.onSettle?.(); return;
    }
  }
  /** Some phones report that they are flying off while they are held still. The hand is the judge: if it is calm, the object comes along instead of sliding away. */
  #steady(now) {
    const t = this.trail, e = this.eye; t.push({ t: now, x: e.x, y: e.y, z: e.z }); while (t.length > 2 && now - t[0].t > 400) t.shift(); if (t.length < 5) return;
    const a = t[0], span = (now - a.t) / 1000, speed = Math.hypot(e.x - a.x, e.y - a.y, e.z - a.z) / Math.max(span, 0.05), felt = now - this.felt < 500, step = this.was.distanceTo(e);
    const bad = speed > 2.6 || step > 0.35 || (felt && speed > (this.slip ? 0.15 : 0.3) && this.shake < (this.slip ? 0.16 : 0.1) + 0.15 * speed) || (felt && speed > 0.015 && this.shake < (this.slip ? 0.10 : 0.07)); this.info.speed = +speed.toFixed(2);
    if (!bad) { this.slip = false; return; }
    // Fast nonsense is taken back as a whole, slow wandering only from here on.
    const back = !this.slip && speed > 0.3 ? a : this.was, x = e.x - back.x, y = e.y - back.y, z = e.z - back.z; if (!this.slip && speed > 0.3) this.info.slips++; this.slip = true;
    this.home.x += x; this.home.y += y; this.home.z += z; const p = this.content.position; p.x += x; p.y += y; p.z += z;
  }
  /** Ties the object to the pattern of the surface under it, using the camera picture. */
  #hold(pose, now, dt) {
    const p = this.content.position, lock = this.lock, xr = this.stage.renderer.xr, view = pose.views[0]; this.info.lock = !lock ? '-' : SurfaceLock.flip === null ? 'trying' : `${lock.score} (${lock.keys.length})`;
    if (lock && !lock.broken && view?.camera && this.sure > 0) {
      const tex = xr.getCameraTexture?.(view.camera); this.info.video = tex ? 'yes' : 'no';
      if (tex?.sourceTexture ?? tex?.isTexture) {
        const vp = TILT.fromArray(view.projectionMatrix).multiply(this.m.fromArray(view.transform.inverse.matrix)), eye = this.eye, run = this.since;
        lock.look(tex, vp, eye, this.home, this.turn, this.shake < 1.1 && (this.info.speed ?? 0) < 0.6, now, (e) => {
          if (this.placing || run !== this.since || e.size > 0.75) return; const big = e.size > 0.03 ? 1 : 0.8; if (e.size < 0.0015) return;
          this.home.x += e.x * big; this.home.y += e.y * big * 0.6; this.home.z += e.z * big; this.turn += e.yaw * 0.5; this.content.rotation.y += e.yaw * 0.5;
        });
      }
    }
    const far = p.distanceTo(this.home); if (far > 0.0004) { p.lerp(this.home, far > 0.4 ? 1 : 1 - Math.exp(-dt * 16)); this.onSettle?.(true); }
  }
  /** Fewer dots when the phone cannot keep up: a phone that is out of breath also loses its place. */
  #pace(dt, pose) {
    this.beat += (Math.min(dt, 0.2) - this.beat) * 0.05; this.rest = (this.rest ?? 0) + dt; if (this.rest > 0.7) { if (this.beat > 1 / 23 && this.sharp > 0.5) { this.sharp = Math.max(0.5, this.sharp * 0.82); this.rest = 0; } else if (this.beat < 1 / 28.5 && this.sharp < 1 && this.rest > 3) { this.sharp = Math.min(1, this.sharp * 1.1); this.rest = 0; } }
    this.info.sharp = +this.sharp.toFixed(2); for (const v of pose.views) v.requestViewportScale?.(this.sharp);
  }
  /** Two fingers: size and turn. Gathered here, used once per picture. */
  #pinch(e) {
    if (this.placing || !this.session || e.touches.length !== 2) { this.fingers = null; return; } const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), r = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX), was = this.fingers; this.fingers = { d, r }; this.pinched = performance.now(); if (!was) return;
    let turn = r - was.r; if (turn > Math.PI) turn -= 2 * Math.PI; if (turn < -Math.PI) turn += 2 * Math.PI; const w = this.want ??= { k: 1, turn: 0 }; w.k *= d / Math.max(was.d, 1); w.turn += turn;
  }
  #fingers(now) {
    const w = this.want; if (w) { this.want = null; this.size = THREE.MathUtils.clamp(this.size * w.k, 0.08, 6); this.content.rotation.y -= w.turn; this.tidy = true; this.onSettle?.(true); } else if (this.tidy && now - this.pinched > 220) { this.tidy = false; this.onSettle?.(); }
  }
}

// ---------- Text inside the 3D scene ----------
const FONT = "'Bricolage', 'Mukta', Arial, sans-serif";
const BODY = "'Public Sans', 'Mukta', Arial, sans-serif";
export class TextPanel extends THREE.Mesh {
  constructor(w, h, { bg = '#12241f', fg = '#f4f7f1', accent = '#ff9468', px = 512, title = 40, body = 30, align = 'left' } = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(px);
    canvas.height = Math.round((px * h) / w);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    super(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false }));
    this.o = { bg, fg, accent, title, body, align };
    this.canvas = canvas;
  }
  set(title = '', body = '', bg = this.o.bg, fg = this.o.fg) {
    const key = [title, body, bg, fg].join('|');
    if (key === this.key) return;
    this.key = key;
    const { canvas, o } = this;
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(0, 0, canvas.width, canvas.height, 14); g.fill();
    const pad = o.align === 'center' ? 12 : 30;
    const lines = [];
    const wrap = (text, size, font, weight, color) => {
      if (!text) return;
      g.font = `${weight} ${size}px ${font}`;
      let line = '';
      for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && g.measureText(next).width > canvas.width - pad * 2) { lines.push([line, size, font, weight, color]); line = word; } else line = next;
      }
      lines.push([line, size, font, weight, color]);
    };
    wrap(title, o.title, FONT, 700, body ? o.accent : fg);
    wrap(body, o.body, BODY, 400, fg);
    const total = lines.reduce((s, l) => s + l[1] * 1.3, 0);
    let y = o.align === 'center' ? (canvas.height - total) / 2 : pad;
    g.textAlign = o.align;
    g.textBaseline = 'middle';
    for (const [text, size, font, weight, color] of lines) {
      g.font = `${weight} ${size}px ${font}`;
      g.fillStyle = color;
      g.fillText(text, o.align === 'center' ? canvas.width / 2 : pad, y + size * 0.65);
      y += size * 1.3;
    }
    this.material.map.needsUpdate = true;
  }
}
export const fontsReady = () => Promise.all([
  document.fonts.load(`700 20px 'Bricolage'`), document.fonts.load(`400 20px 'Public Sans'`),
  document.fonts.load(`400 20px 'Mukta'`, 'आग'), document.fonts.load(`700 20px 'Mukta'`, 'आग'),
]).catch(() => {});

// ---------- Soft billboards for fire, smoke and spray ----------
/** `solid` runs from 0 (pure glow, adds light) to 1 (covers what is behind it). */
export class Puffs extends THREE.Mesh {
  constructor(count, solid = 1) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.attributes.position = quad.attributes.position;
    geo.attributes.uv = quad.attributes.uv;
    geo.instanceCount = count;
    const center = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const color = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    geo.setAttribute('center', center);
    geo.setAttribute('tint', color);
    super(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { solid: { value: solid } },
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 center; attribute vec4 tint; varying vec2 vUv; varying vec4 vTint;
        void main(){ vUv = uv; vTint = tint; vec4 mv = modelViewMatrix * vec4(center.xyz, 1.0); mv.xy += position.xy * center.w; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float solid; varying vec2 vUv; varying vec4 vTint;
        void main(){ float d = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); a *= a * vTint.a; gl_FragColor = vec4(vTint.rgb, 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * a, a * solid);
        }`,
    }));
    this.frustumCulled = false;
    this.count = count;
  }
  put(i, x, y, z, size, r, g, b, a) {
    this.geometry.attributes.center.setXYZW(i, x, y, z, size);
    this.geometry.attributes.tint.setXYZW(i, r, g, b, a);
  }
  commit() { this.geometry.attributes.center.needsUpdate = true; this.geometry.attributes.tint.needsUpdate = true; }
}

export { THREE, i18n, t, setLang, initLang };
