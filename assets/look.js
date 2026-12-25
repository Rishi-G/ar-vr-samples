// AR for phones whose browser has no AR of its own (iPhone): the camera behind, the phone's own turning in front.
// It knows how the phone turns, not how far it has moved, so the person stands still and looks around.
import * as THREE from 'three';
import { makeReticle } from './common.js';

const RAD = Math.PI / 180, LENS = 64 * RAD;              // what a phone's main camera sees along its long side, in video
export class CameraView {
  static get possible() { return matchMedia('(pointer: coarse)').matches && Boolean(navigator.mediaDevices?.getUserMedia) && 'DeviceOrientationEvent' in window; }
  /** o: scene, camera, world, canvas, video, eye (metres above the surface), pinch ('near' | 'size'), turn, onPlaced(), onState(s), onSize(k) */
  constructor(o) {
    Object.assign(this, { eye: 1.38, pinch: 'near', turn: false }, o); this.on = false; this.placing = false; this.log = []; this.size = 1; this.info = { state: '-', turns: 0, video: '-', pose: 'turning only' };
    this.reticle = makeReticle(); this.scene.add(this.reticle); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.f = new THREE.Vector3(); this.spin = 0; this.touch = new Map();
    this.tilt = (e) => this.#tilt(e); this.back = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); this.roll = new THREE.Quaternion(); this.z = new THREE.Vector3(0, 0, 1);
    const c = this.canvas; c.addEventListener('pointerdown', (e) => { if (this.on) this.touch.set(e.pointerId, { x: e.clientX, y: e.clientY, d: 0 }); });
    c.addEventListener('pointermove', (e) => this.#drag(e)); const up = (e) => { const t = this.touch.get(e.pointerId); this.touch.delete(e.pointerId); this.moved = t?.d ?? 0; if (this.on && t && t.d < 14 && this.placing && e.type === 'pointerup') { this.place(); this.justPlaced = performance.now(); } }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  /** Must be called straight from a tap: iPhone asks for motion first, then for the camera. */
  async start() {
    if (DeviceOrientationEvent.requestPermission && (await DeviceOrientationEvent.requestPermission()) !== 'granted') throw new Error('motion not allowed');
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    const v = this.video; v.srcObject = this.stream; v.muted = true; v.setAttribute('playsinline', ''); v.hidden = false; await v.play().catch(() => {});
    this.log.length = 0; addEventListener('deviceorientation', this.tilt); this.on = true; this.size = 1; this.spin = 0; this.touch.clear(); document.body.classList.add('in-ar'); this.move();
  }
  stop() {
    this.on = this.placing = false; removeEventListener('deviceorientation', this.tilt); this.stream?.getTracks().forEach((k) => k.stop()); this.stream = null; this.video.srcObject = null; this.video.hidden = true; this.reticle.visible = false;
    document.body.classList.remove('in-ar'); this.world.visible = true; this.world.position.set(0, 0, 0); this.world.rotation.set(0, 0, 0); this.info.state = '-';
  }
  move() { this.placing = true; this.world.visible = false; this.info.state = ''; this.#state('search'); }
  place() {
    if (!this.placing || !this.reticle.visible) return false;
    const p = this.world.position.copy(this.reticle.position), l = Math.hypot(p.x, p.z); if (this.room && l < this.room) { p.x *= this.room / l; p.z *= this.room / l; }
    this.base = Math.atan2(-this.world.position.x, -this.world.position.z); this.spin = 0; this.world.rotation.set(0, this.base, 0); this.world.visible = true; this.placing = this.reticle.visible = false; this.info.state = 'placed'; this.onPlaced?.(); return true;
  }
  #state(s) { if (this.info.state === s) return; this.info.state = s; this.onState?.(s); }
  #tilt(e) {
    if (e.alpha === null || e.beta === null) return; const o = (screen.orientation?.angle ?? window.orientation ?? 0) * RAD; this.e.set(e.beta * RAD, e.alpha * RAD, -e.gamma * RAD, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(this.e).multiply(this.back).multiply(this.roll.setFromAxisAngle(this.z, -o)); this.log.push({ t: performance.now(), q }); if (this.log.length > 20) this.log.shift(); this.info.turns++;
  }
  #drag(e) {
    const t = this.touch.get(e.pointerId); if (!this.on || !t) return; const dx = e.clientX - t.x, dy = e.clientY - t.y, two = [...this.touch.values()], was = two.length === 2 ? Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y) : 0; t.x = e.clientX; t.y = e.clientY; t.d += Math.abs(dx) + Math.abs(dy); if (this.placing) return;
    if (was) { const k = Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y) / Math.max(was, 1); two.forEach((p) => { p.d = 99; }); if (this.pinch === 'size') { this.size = THREE.MathUtils.clamp(this.size * k, 0.35, 4); this.onSize?.(this.size); } else { const p = this.world.position, l = Math.hypot(p.x, p.z), n = THREE.MathUtils.clamp(l / k, 1.1, 5); p.x *= n / l; p.z *= n / l; } } else if (this.turn) { this.spin += dx * 0.008; this.world.rotation.y = this.base + this.spin; }
  }
  frame() {
    const { camera: c, log, video: v } = this; c.position.set(0, this.eye, 0); c.up.set(0, 1, 0);
    // The picture reaches the screen a little after the phone has turned, so use the turn from that moment.
    const at = performance.now() - 65; let i = log.length - 1; while (i > 0 && log[i].t > at) i--; const a = log[i], b = log[i + 1];
    if (a) { this.q.copy(a.q); if (b && at > a.t) this.q.slerp(b.q, Math.min(1, (at - a.t) / Math.max(1, b.t - a.t))); c.quaternion.copy(this.q); } else c.rotation.set(-0.62, 0, 0);
    const w = innerWidth, h = innerHeight, vw = v.videoWidth || (w < h ? 720 : 1280), vh = v.videoHeight || (w < h ? 1280 : 720), s = Math.max(w / vw, h / vh), focal = Math.max(vw, vh) / 2 / Math.tan(LENS / 2); c.aspect = w / h; c.fov = (2 * Math.atan(h / s / 2 / focal)) / RAD; c.updateProjectionMatrix(); this.info.video = `${vw}x${vh}`;
    if (!this.placing) return;
    this.f.set(0, 0, -1).applyQuaternion(c.quaternion); if (this.f.y > -0.16) { this.reticle.visible = false; this.#state('search'); return; }
    const flat = Math.hypot(this.f.x, this.f.z) || 1e-3, d = THREE.MathUtils.clamp((this.eye * flat) / -this.f.y, this.eye * 0.45, this.eye * 3.4); this.reticle.position.set((this.f.x / flat) * d, 0, (this.f.z / flat) * d); this.reticle.scale.setScalar(this.eye / 1.38); this.reticle.visible = true; this.#state('ready');
  }
}
