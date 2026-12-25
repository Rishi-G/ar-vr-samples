// Shared helpers for the three samples: stage, input, WebXR sessions, language, text panels.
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
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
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

/**
 * Finds a level surface and puts `content` where the person taps, then holds it there.
 * onState('search' | 'ready') lets the page say what to do next.
 */
export class ARPlacer {
  constructor(stage, content) {
    this.stage = stage; this.content = content; this.info = { hits: '-', state: '-', anchor: false, pose: '-' }; this.drops = []; this.level = null;
    this.reticle = makeReticle(); this.reticle.matrixAutoUpdate = false; stage.scene.add(this.reticle);
    this.v = new THREE.Vector3(); this.d = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.to = new THREE.Vector3();
    stage.onFrame((dt, time, frame) => this.#update(dt, frame));
  }
  async start(session, onPlaced) {
    this.onPlaced = onPlaced; this.session = session; this.#release(); this.content.visible = false; this.placing = true; this.missing = 0; this.drops = []; this.level = null; this.#state('search');
    const viewer = await session.requestReferenceSpace('viewer');
    // Planes are best, but plain shiny tiles give few of them; single points still tell how far down the floor is.
    this.source = await session.requestHitTestSource({ space: viewer });
    this.points = await session.requestHitTestSource({ space: viewer, entityTypes: ['point'] }).catch(() => null);
    this.stage.onEmptySelect = () => this.place();
  }
  place() {
    if (!this.placing || !this.reticle.visible) return;
    this.content.position.setFromMatrixPosition(this.reticle.matrix);
    // Face the person.
    const eye = this.v.setFromMatrixPosition(this.stage.camera.matrixWorld);
    // Big things need room: if the ring is at the person's feet, set the object back along the same line.
    const p = this.content.position, dx = p.x - eye.x, dz = p.z - eye.z, l = Math.hypot(dx, dz); if (this.room && l < this.room) { const f = this.d.set(0, 0, -1).applyQuaternion(this.stage.camera.getWorldQuaternion(this.q)); const ux = l > 0.3 ? dx / l : f.x / Math.hypot(f.x, f.z), uz = l > 0.3 ? dz / l : f.z / Math.hypot(f.x, f.z); p.x = eye.x + ux * this.room; p.z = eye.z + uz * this.room; }
    this.content.rotation.set(0, Math.atan2(eye.x - p.x, eye.z - p.z), 0);
    this.content.visible = true; this.placing = false; this.reticle.visible = false; this.guessed = this.reticle.material.uniforms.sure.value < 0.5; this.pin = !this.guessed; this.since = 0; this.info.state = 'placed';
    this.onPlaced?.();
  }
  move() { this.#release(); this.guessed = false; this.placing = true; this.missing = 0; this.content.visible = false; this.#state('search'); }
  stop() {
    this.source?.cancel?.(); this.points?.cancel?.(); this.source = this.points = null; this.session = null; this.#release(); this.placing = false; this.reticle.visible = false; this.stage.onEmptySelect = null;
    this.content.visible = true; this.content.position.set(0, 0, 0); this.content.rotation.set(0, 0, 0);
  }
  #release() { try { this.anchor?.delete(); } catch { /* already gone */ } this.anchor = null; this.pin = this.guessed = false; this.info.anchor = false; }
  #state(s) { if (this.info.state === s) return; this.info.state = s; this.onState?.(s); }
  #update(dt, frame) {
    if (!frame || !this.source) return;
    const space = this.stage.renderer.xr.getReferenceSpace(), pose = frame.getViewerPose(space); this.info.pose = !pose ? 'lost' : pose.emulatedPosition ? 'turning only' : 'tracking';
    if (this.pin) { // tie the object to the room, so it stays put while the phone learns more about the place
      this.pin = false; const p = this.content.position;
      if (frame.createAnchor && window.XRRigidTransform) frame.createAnchor(new XRRigidTransform({ x: p.x, y: p.y, z: p.z }), space).then((a) => { if (this.placing || !this.source) a.delete(); else { this.anchor = a; this.info.anchor = true; } }).catch(() => {});
    }
    if (this.anchor && !this.placing) { const a = frame.getPose(this.anchor.anchorSpace, space); if (a) { const o = a.transform.position; this.to.set(o.x, o.y, o.z); if (this.to.distanceTo(this.content.position) > 0.002) { this.content.position.lerp(this.to, 1 - Math.exp(-dt * 6)); this.onSettle?.(); } } }
    const cam = this.stage.camera, e = this.v.setFromMatrixPosition(cam.matrixWorld), f = this.d.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(this.q));
    const level = this.placing || this.guessed ? frame.getHitTestResults(this.source).map((h) => h.getPose(space)?.transform.matrix).filter((m) => m && m[5] > 0.9)[0] : null; if (this.placing || this.guessed) this.info.hits = level ? 'found' : `${this.drops.length} points`;
    if (level) this.level = level[13];
    if (!this.placing) { if (this.guessed) this.#settle(dt, e); return; }
    if (level) { this.missing = 0; this.reticle.material.uniforms.sure.value = 1; this.#aim(level[12], level[13], level[14]); return; }
    if (this.points && f.y < -0.3) for (const h of frame.getHitTestResults(this.points).slice(0, 3)) { const o = h.getPose(space)?.transform.position, drop = o ? e.y - o.y : 0; if (drop > 0.45 && drop < 2) { this.drops.push(o.y); if (this.drops.length > 60) this.drops.shift(); } }
    // No floor recognised yet: use the height seen so far, or the height a phone is usually held at, so nobody is left waiting.
    this.missing += dt; if (this.missing < 1) return;
    const y = this.level ?? (this.drops.length > 7 ? [...this.drops].sort((a, b) => a - b)[Math.floor(this.drops.length * 0.4)] : e.y - 1.3);
    if (pose && f.y < -0.2 && e.y - y > 0.25) { const k = Math.min((e.y - y) / -f.y, 4.5); this.reticle.material.uniforms.sure.value = 0; this.#aim(e.x + f.x * k, y, e.z + f.z * k); } else { this.reticle.visible = false; this.#state('search'); }
  }
  /** Placed on an estimated floor: once the real one is known, slide along the line of sight so it stays under the same spot on screen. */
  #settle(dt, e) {
    this.since += dt; const p = this.content.position; if (this.since > 25) { this.guessed = false; this.pin = true; return; } if (this.level === null) return;
    const gap = this.level - p.y; if (Math.abs(gap) > 0.7) { this.level = null; return; } if (Math.abs(gap) < 0.004) { this.guessed = false; this.pin = true; this.onSettle?.(); return; }
    const y = p.y + gap * (1 - Math.exp(-dt * 3)), k = (e.y - y) / Math.max(0.2, e.y - p.y); p.set(e.x + (p.x - e.x) * k, y, e.z + (p.z - e.z) * k); this.onSettle?.();
  }
  #aim(x, y, z) { this.reticle.matrix.makeTranslation(x, y, z); this.reticle.visible = true; this.#state('ready'); }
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
