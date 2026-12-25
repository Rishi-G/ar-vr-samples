// Headset movement, phone AR placement and floating glass controls, shared by the samples.
import * as THREE from 'three';
import { ARPlacer, TextPanel, xrSupport } from './common.js';

/** Frosted sheet with a heading, a line of text and buttons you pinch, point at or tap. */
export class Glass extends THREE.Group {
  constructor(w = 0.46, h = 0.30) {
    super(); this.w = w; this.h = h; this.buttons = [];
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uHalf: { value: new THREE.Vector2(w / 2, h / 2) } },
      vertexShader: 'varying vec2 p; varying vec3 v; void main(){ p = position.xy; vec4 m = modelViewMatrix * vec4(position, 1.0); v = m.xyz; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'uniform vec2 uHalf; varying vec2 p; varying vec3 v; float box(vec2 q, vec2 b, float r){ vec2 d = abs(q) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; } void main(){ float d = box(p, uHalf, 0.034); float a = smoothstep(0.001, -0.001, d), rim = smoothstep(0.0035, 0.0, abs(d + 0.002)), sweep = smoothstep(0.10, 0.0, abs(p.x + p.y * 0.8 + v.x * 0.6 - 0.02)); vec3 c = mix(vec3(0.20, 0.215, 0.21), vec3(0.36, 0.38, 0.37), smoothstep(-uHalf.y, uHalf.y, p.y)) + sweep * 0.05; c += rim * (0.35 + 0.65 * smoothstep(-0.1, 0.15, p.y + p.x * 0.3)); gl_FragColor = vec4(c, a * (0.62 + rim * 0.33)); }' }));
    sheet.renderOrder = 10; this.add(sheet);
    this.head = new TextPanel(w - 0.06, h * 0.46, { px: 1024, title: 78, body: 47, bg: '#00000000', accent: '#ffffff' }); this.head.position.set(0, h * 0.21, 0.004); this.head.renderOrder = 11; this.head.material.depthWrite = false; this.add(this.head);
  }
  button(x, y, w, label, act) { const b = new TextPanel(w, 0.052, { px: 512, title: 62, align: 'center', bg: '#ffffff3a' }); b.position.set(x, y, 0.012); b.renderOrder = 12; b.material.depthWrite = false; b.userData = { act, label, paint: () => b.set(label()) }; this.add(b); this.buttons.push(b); return b; }
  text(title, body) { this.head.set(title, body, '#00000000'); this.buttons.forEach((b) => b.userData.paint()); }
}

export class XRKit {
  /** o: renderer, scene, camera, rig, world, height(x,z), free(x,z), targets(), onTarget(object), overlay, onStart(mode), onEnd(), onPlaced() */
  constructor(o) {
    Object.assign(this, o); this.mode = null; this.frameFns = [];
    const { renderer, scene, rig } = o;
    this.placer = new ARPlacer({ scene, camera: o.camera, renderer, onFrame: (fn) => this.frameFns.push(fn), set onEmptySelect(_) { /* handled below */ } }, o.world);
    this.spot = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.22, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd39a', transparent: true, opacity: 0.9, depthTest: false })); this.spot.visible = false; this.spot.renderOrder = 9; scene.add(this.spot);
    this.ray = new THREE.Raycaster(); this.v1 = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.q = new THREE.Quaternion();
    this.hands = [0, 1].map((i) => {
      const c = renderer.xr.getController(i), arc = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(72), 3)), new THREE.LineBasicMaterial({ color: '#ffd39a', transparent: true, opacity: 0.8 }));
      arc.frustumCulled = false; arc.visible = false; scene.add(arc); c.userData = { arc }; rig.add(c);
      c.addEventListener('connected', (e) => { c.userData.src = e.data; }); c.addEventListener('disconnected', () => { c.userData.src = null; arc.visible = this.spot.visible = false; });
      c.addEventListener('selectstart', () => { if (this.mode !== 'vr') return; const h = this.hit(c); if (h) this.onTarget?.(h.object, c); else if (this.onTrigger?.(c, true)) c.userData.held = true; else if (this.height) c.userData.aiming = true; });
      c.addEventListener('selectend', () => { if (c.userData.held) { c.userData.held = false; this.onTrigger(c, false); } if (!c.userData.aiming) return; c.userData.aiming = false; arc.visible = false; const p = c.userData.to; if (this.spot.visible && p) { this.v1.setFromMatrixPosition(o.camera.matrixWorld).sub(rig.position); rig.position.set(p.x - this.v1.x, this.height(p.x, p.z), p.z - this.v1.z); } this.spot.visible = false; });
      c.addEventListener('select', () => { if (this.mode !== 'ar') return; if (this.placer.placing) { this.placer.place(); return; } const h = this.hit(c); if (h) this.onTarget?.(h.object, c); });
      return c;
    });
  }
  hit(c) { this.ray.setFromXRController(c); const list = this.targets().filter((o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }); return this.ray.intersectObjects(list, false)[0] ?? null; }
  async support() { return xrSupport(); }
  async start(mode) {
    const isAR = mode === 'ar', { renderer } = this;
    const session = await navigator.xr.requestSession(isAR ? 'immersive-ar' : 'immersive-vr', isAR ? { requiredFeatures: ['hit-test'], optionalFeatures: ['local-floor', 'dom-overlay', 'anchors', 'hand-tracking'], domOverlay: { root: this.overlay } } : { optionalFeatures: ['local-floor', 'hand-tracking'] });
    this.session = session; this.mode = mode; document.body.classList.add(isAR ? 'in-ar' : 'in-vr'); this.onStart(mode);
    if (isAR && matchMedia('(pointer: coarse)').matches) renderer.xr.setFramebufferScaleFactor(0.8);
    renderer.xr.setReferenceSpaceType(isAR ? 'local' : 'local-floor');
    session.addEventListener('end', () => { this.placer.stop(); this.world.scale.setScalar(1); this.world.updateMatrixWorld(true); this.rig.position.set(0, 0, 0); this.rig.rotation.set(0, 0, 0); this.mode = this.session = null; document.body.classList.remove('in-ar', 'in-vr'); this.onEnd(); });
    await renderer.xr.setSession(session);
    if (isAR) await this.placer.start(session, () => this.onPlaced?.());
  }
  frame(dt, time, frame) {
    for (const fn of this.frameFns) fn(dt, time, frame);
    if (this.mode !== 'vr') return;
    const { rig, camera, v1, v2, q } = this;
    for (const c of this.hands) {
      const src = c.userData.src, ax = src?.gamepad?.axes;
      if (ax?.length >= 4 && this.height) {
        const x = ax[2], y = ax[3];
        if (src.handedness === 'right') { if (Math.abs(x) > 0.7 && !c.userData.snap) { c.userData.snap = true; v1.setFromMatrixPosition(camera.matrixWorld); const a = -Math.sign(x) * Math.PI / 6; rig.position.sub(v1).applyAxisAngle(THREE.Object3D.DEFAULT_UP, a).add(v1); rig.rotation.y += a; } else if (Math.abs(x) < 0.3) c.userData.snap = false; }
        else if (Math.hypot(x, y) > 0.15) { camera.getWorldQuaternion(q); v1.set(x, 0, y).applyQuaternion(q); v1.y = 0; v1.normalize().multiplyScalar(Math.min(1, Math.hypot(x, y)) * 2 * dt); v2.setFromMatrixPosition(camera.matrixWorld); if (this.free(v2.x + v1.x, v2.z + v1.z)) { rig.position.x += v1.x; rig.position.z += v1.z; } rig.position.y += (this.height(v2.x, v2.z) - rig.position.y) * Math.min(1, dt * 10); }
      }
      if (!c.userData.aiming) continue;
      c.getWorldPosition(v1); v2.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(q)).multiplyScalar(7.5); const pos = c.userData.arc.geometry.attributes.position; let ok = false; c.userData.to = null;
      for (let i = 0; i < 24; i++) { pos.setXYZ(i, v1.x, v1.y, v1.z); if (!ok) { v1.addScaledVector(v2, 0.055); v2.y -= 0.54; const g = this.height(v1.x, v1.z); if (v1.y <= g) { v1.y = g; ok = true; c.userData.to = this.free(v1.x, v1.z) ? v1.clone() : null; } } }
      pos.needsUpdate = true; c.userData.arc.visible = true; this.spot.visible = Boolean(c.userData.to); if (c.userData.to) this.spot.position.copy(c.userData.to).y += 0.02;
    }
  }
}
