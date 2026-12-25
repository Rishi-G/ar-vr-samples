// Holds a placed object to the pattern of the real surface under it.
// A phone's own idea of where it is can wander by tens of centimetres. The camera picture does not lie: a small
// top-down picture of the surface is kept when the object is placed, compared with the live one about ten times a
// second, and the object is moved by the difference. Everything stays on the phone.
import * as THREE from 'three';

const N = 48, LEVELS = 2;
export class SurfaceLock {
  static flip = (() => { try { const v = localStorage.getItem('cam-way-up'); return v === null ? null : +v; } catch { return null; } })();          // some phones hand over the camera picture upside down; found out by trying both
  constructor(renderer) {
    this.r = renderer; this.rt = new THREE.WebGLRenderTarget(N, N * LEVELS, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { cam: { value: null }, vp: { value: new THREE.Matrix4() }, at: { value: new THREE.Vector3() }, ax: { value: new THREE.Vector3() }, az: { value: new THREE.Vector3() }, half_: { value: new THREE.Vector2() }, flip: { value: 0 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 u; uniform sampler2D cam; uniform mat4 vp; uniform vec3 at, ax, az; uniform vec2 half_; uniform float flip;
        void main(){ float lv = step(0.5, u.y), h = mix(half_.x, half_.y, lv); vec2 q = vec2(u.x, fract(u.y * 2.0)) * 2.0 - 1.0; float s = 0.0, ok = 1.0;
          for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) { vec2 o = (q + (vec2(float(i), float(j)) - 1.0) * ${(1.34 / N).toFixed(5)}) * h; vec4 c = vp * vec4(at + ax * o.x + az * o.y, 1.0); vec2 p = c.xy / c.w; if (c.w < 0.03 || max(abs(p.x), abs(p.y)) > 0.985) ok = 0.0; p.y *= 1.0 - 2.0 * flip; s += dot(texture2D(cam, p * 0.5 + 0.5).rgb, vec3(0.30, 0.59, 0.11)); }
          gl_FragColor = vec4(s / 9.0, ok, 0.0, 1.0); }` });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.cam = new THREE.Camera(); this.v = new THREE.Vector3(); this.reset();
  }
  /** Forget the surface, for example when the object is put somewhere else. */
  reset() { this.keys = []; this.trial = [null, null]; this.busy = false; this.run = (this.run ?? 0) + 1; this.score = 0; this.fixed = 0; this.good = -1e9; this.last = 0; }
  dispose() { this.rt.dispose(); this.mat.dispose(); this.mesh.geometry.dispose(); }

  /**
   * tex: camera picture that fills this view; vp: projection x view; eye, at: camera and object in the phone's space; yaw: turn of the object's frame.
   * done({ x, y, z, yaw }) gets the correction. steady: the picture is sharp enough to remember.
   */
  look(tex, vp, eye, at, yaw, steady, now, done) {
    if (this.busy || now - this.last < 55) return; this.last = now; const far = eye.distanceTo(at), high = eye.y - at.y; if (high < 0.08) return; const run = this.run, r = this.r;
    this.half ??= null; if (!this.keys.length && !this.trial[0] && !this.trial[1]) this.half = [THREE.MathUtils.clamp(far * 0.17, 0.07, 0.45), THREE.MathUtils.clamp(far * 0.40, 0.16, 1.0)];
    const f = SurfaceLock.flip ?? (this.side = 1 - (this.side ?? 1)), up = this.v.copy(at).applyMatrix4(vp).y; const u = this.mat.uniforms, c = Math.cos(yaw), s = Math.sin(yaw); u.cam.value = tex; u.flip.value = f; u.vp.value.copy(vp); u.at.value.copy(at); u.ax.value.set(c, 0, -s); u.az.value.set(s, 0, c); u.half_.value.set(...this.half);
    const dx = eye.x - at.x, dz = eye.z - at.z, C = { x: dx * c - dz * s, y: high, z: dx * s + dz * c };           // the camera as seen from the object
    const was = r.getRenderTarget(), xr = r.xr.enabled, auto = r.autoClear; r.xr.enabled = false; r.setRenderTarget(this.rt); r.autoClear = true; r.render(this.scene, this.cam); r.autoClear = auto;
    this.busy = true; const buf = this.buf ??= new Uint8Array(N * N * LEVELS * 4); r.readRenderTargetPixelsAsync(this.rt, 0, 0, N, N * LEVELS, buf).then(() => { this.busy = false; if (run === this.run) if (SurfaceLock.flip === null) this.#try(buf, C, f, up, steady); else this.#compare(buf, C, c, s, steady, now, done); }).catch(() => { this.busy = false; this.broken = true; });
    r.setRenderTarget(was); r.xr.enabled = xr;
  }
  /** Before the first correction: which way up is the picture? Only the right way keeps matching when the phone tilts. */
  #try(buf, C, f, up, steady) {
    const pic = Array.from({ length: LEVELS }, (_, l) => picture(buf, l)), a = this.trial[f]; if (!a) { if (steady && pic[1].fill > 0.42 && pic[1].spread > 1.4) this.trial[f] = { pic, up, dir: Math.atan2(C.x, C.z), far: Math.hypot(C.x, C.y, C.z), sum: 0, n: 0 }; return; }
    if (Math.abs(up - a.up) < 0.11 || pic[1].fill < 0.35) return; const m = this.#match(a.pic, pic); a.sum += m ? Math.max(0, m.score) : 0; a.n++; const [p, q] = this.trial; if (!p || !q || p.n < 3 || q.n < 3) return;
    const d = p.sum / p.n - q.sum / q.n; if (Math.abs(d) > 0.22 && Math.max(p.sum / p.n, q.sum / q.n) > 0.55) { SurfaceLock.flip = d > 0 ? 0 : 1; try { localStorage.setItem('cam-way-up', SurfaceLock.flip); } catch { /* storage blocked */ } const k = this.trial[SurfaceLock.flip]; this.keys = [{ pic: k.pic, dir: k.dir, far: k.far, at: { tx: 0, tz: 0, ds: 0, ro: 0 } }]; } else if (p.n > 14 && q.n > 14) this.trial = [null, null];
  }
  #compare(buf, C, c, s, steady, now, done) {
    const pic = Array.from({ length: LEVELS }, (_, l) => picture(buf, l)), dir = Math.atan2(C.x, C.z), far = Math.hypot(C.x, C.y, C.z);
    if (!this.keys.length) { if (steady && pic[1].fill > 0.42 && pic[1].spread > 1.4) this.keys.push({ pic, dir, far, at: { tx: 0, tz: 0, ds: 0, ro: 0 } }); return; }
    // Compare with the remembered pictures taken from the most similar place.
    const near = [...this.keys].sort((a, b) => apart(a, dir, far) - apart(b, dir, far)).slice(0, 3); let best = null;
    for (const k of near) { const m = onto(k.at, this.#match(k.pic, pic)); if (m && (!best || m.score > best.score)) best = m; if (best && best.score > 0.85) break; }
    this.score = best ? +best.score.toFixed(2) : 0; if (!best || best.score < 0.55) return;
    this.good = now; const { tx, tz, ds, ro } = best, h = -ds, ex = C.x * h - tx, ez = C.z * h - tz, ey = h * C.y; this.fixed += Math.hypot(ex, ez);
    done({ x: ex * c + ez * s, y: ey, z: -ex * s + ez * c, yaw: ro, size: Math.hypot(ex, ey, ez), score: best.score });
    // Remember the surface from new sides, but only when it is certain where it is.
    if (steady && best.score > 0.72 && Math.hypot(ex, ez) < far * 0.05 && apart(near[0], dir, far) > 0.42 && this.keys.length < 14 && pic[1].fill > 0.42) this.keys.push({ pic, dir, far, at: { tx, tz, ds, ro } });
  }
  /** Finds shift, size and turn that lay the remembered picture on the new one: roughly on the wide picture, finely on the close one. */
  #match(old, pic) {
    let p = { tx: 0, tz: 0, ds: 0, ro: 0 }; const wide = this.half[1], close = this.half[0]; let w = refine(old[1], pic[1], p, wide, 6);
    if (!w || w.score < 0.6) { const g = search(old[1], pic[1]); if (!g) return null; w = refine(old[1], pic[1], { tx: g.x * wide * 2 / N, tz: g.y * wide * 2 / N, ds: 0, ro: 0 }, wide, 8); if (!w || w.score < 0.55) return null; }
    const f = old[0].fill > 0.5 && pic[0].fill > 0.5 && old[0].spread > 1.4 ? refine(old[0], pic[0], w, close, 6) : null; if (f && f.score > 0.5 && Math.hypot(f.tx - w.tx, f.tz - w.tz) < wide * 0.12) return { ...f, score: Math.max(f.score, Math.min(w.score, 0.8)) }; return w;
  }
}
/** A picture remembered later knows how it lies on the first one. */
const onto = (a, m) => (m ? { ...m, tx: m.tx * (1 + a.ds) + a.tx, tz: m.tz * (1 + a.ds) + a.tz, ds: (1 + m.ds) * (1 + a.ds) - 1, ro: m.ro + a.ro } : null);
const apart = (k, dir, far) => { let a = Math.abs(k.dir - dir) % (2 * Math.PI); if (a > Math.PI) a = 2 * Math.PI - a; return a + Math.abs(Math.log(k.far / far)) * 0.9; };
/** One small picture: slightly blurred brightness, slopes and which points are really in view. */
function picture(buf, l) {
  const a = new Float32Array(N * N), ok = new Uint8Array(N * N), o = l * N * N * 4; let n = 0, sum = 0, sq = 0;
  for (let i = 0; i < N * N; i++) { a[i] = buf[o + i * 4]; ok[i] = buf[o + i * 4 + 1] > 127 ? 1 : 0; if (ok[i]) { n++; sum += a[i]; sq += a[i] * a[i]; } }
  const b = new Float32Array(N * N), t = new Float32Array(N * N), at = (v, x, y) => v[Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) t[y * N + x] = (at(a, x - 1, y) + 2 * at(a, x, y) + at(a, x + 1, y)) / 4; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) b[y * N + x] = (at(t, x, y - 1) + 2 * at(t, x, y) + at(t, x, y + 1)) / 4;
  const gx = new Float32Array(N * N), gy = new Float32Array(N * N); for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = y * N + x; gx[i] = (b[i + 1] - b[i - 1]) / 2; gy[i] = (b[i + N] - b[i - N]) / 2; }
  return { b, ok, gx, gy, fill: n / (N * N), spread: n ? Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) : 0 };
}
/** Gauss-Newton on brightness: new(q) = old(q * (1 + ds) + turn + t), with free contrast and brightness. */
function refine(old, pic, from, half, rounds) {
  const px = (half * 2) / N, mid = (N - 1) / 2; let tx = from.tx / px, tz = from.tz / px, ds = from.ds, ro = from.ro, score = 0;
  for (let it = 0; it <= rounds; it++) {
    let n = 0, So = 0, Sn = 0, Soo = 0, Snn = 0, Son = 0; const list = []; const cr = Math.cos(ro), sr = Math.sin(ro), k = 1 + ds;
    for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) { const i = y * N + x; if (!pic.ok[i]) continue; const qx = x - mid, qy = y - mid, X = (qx * cr - qy * sr) * k + tx + mid, Y = (qx * sr + qy * cr) * k + tz + mid; if (X < 1 || Y < 1 || X > N - 2.01 || Y > N - 2.01) continue;
      const X0 = X | 0, Y0 = Y | 0, j = Y0 * N + X0; if (!(old.ok[j] && old.ok[j + 1] && old.ok[j + N] && old.ok[j + N + 1])) continue; const fx = X - X0, fy = Y - Y0, bi = (v) => (v[j] * (1 - fx) + v[j + 1] * fx) * (1 - fy) + (v[j + N] * (1 - fx) + v[j + N + 1] * fx) * fy;
      const o = bi(old.b), v = pic.b[i]; n++; So += o; Sn += v; Soo += o * o; Snn += v * v; Son += o * v; list.push(o, v, bi(old.gx), bi(old.gy), qx, qy); }
    if (n < N * N * 0.22) return null; const mo = So / n, mn = Sn / n, vo = Soo / n - mo * mo, vn = Snn / n - mn * mn; if (vo < 1 || vn < 1) return null; score = (Son / n - mo * mn) / Math.sqrt(vo * vn); if (it === rounds) break;
    const g = Math.sqrt(vo / vn), A = new Float64Array(16), B = new Float64Array(4);
    for (let q = 0; q < list.length; q += 6) { const e = (list[q + 1] - mn) * g - (list[q] - mo), w = 1 / (1 + (e * e) / (vo * 2.2 + 4)), gx = list[q + 2], gy = list[q + 3], x = list[q + 4], y = list[q + 5], J = [gx, gy, gx * x + gy * y, -gx * y + gy * x]; for (let a = 0; a < 4; a++) { B[a] += w * J[a] * e; for (let b = a; b < 4; b++) A[a * 4 + b] += w * J[a] * J[b]; } }
    for (let a = 0; a < 4; a++) { for (let b = 0; b < a; b++) A[a * 4 + b] = A[b * 4 + a]; A[a * 5] *= 1.001; } A[10] += vo * n * 0.04; A[15] += vo * n * 0.04; if (Math.min(A[0], A[5]) < n * 0.012) return null;
    const d = solve(A, B); if (!d) return null; const cut = Math.min(1, 4 / Math.max(1e-6, Math.hypot(d[0], d[1]))); tx += d[0] * cut; tz += d[1] * cut; ds += d[2] * cut; ro += d[3] * cut; if (Math.abs(ds) > 0.45 || Math.abs(ro) > 0.4) return null;
  }
  return { tx: tx * px, tz: tz * px, ds, ro, score };
}
function solve(A, B) { const M = Array.from(A), v = Array.from(B); for (let i = 0; i < 4; i++) { let p = i; for (let r = i + 1; r < 4; r++) if (Math.abs(M[r * 4 + i]) > Math.abs(M[p * 4 + i])) p = r; if (Math.abs(M[p * 4 + i]) < 1e-9) return null; if (p !== i) { for (let c = 0; c < 4; c++) [M[i * 4 + c], M[p * 4 + c]] = [M[p * 4 + c], M[i * 4 + c]]; [v[i], v[p]] = [v[p], v[i]]; } for (let r = i + 1; r < 4; r++) { const f = M[r * 4 + i] / M[i * 5]; for (let c = i; c < 4; c++) M[r * 4 + c] -= f * M[i * 4 + c]; v[r] -= f * v[i]; } } for (let i = 3; i >= 0; i--) { for (let c = i + 1; c < 4; c++) v[i] -= M[i * 4 + c] * v[c]; v[i] /= M[i * 5]; } return v; }
/** Tries every shift up to a third of the picture. Used when the object comes back into view. */
function search(old, pic) {
  const R = Math.round(N / 3), H = N >> 1, half = (p) => { const b = new Float32Array(H * H), ok = new Uint8Array(H * H); for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) { const i = y * 2 * N + x * 2; b[y * H + x] = (p.b[i] + p.b[i + 1] + p.b[i + N] + p.b[i + N + 1]) / 4; ok[y * H + x] = p.ok[i] & p.ok[i + 1] & p.ok[i + N] & p.ok[i + N + 1]; } return { b, ok }; };
  const a = old.small ??= half(old), c = half(pic), r = R >> 1; let best = null;
  for (let sy = -r; sy <= r; sy++) for (let sx = -r; sx <= r; sx++) { let n = 0, A = 0, C = 0, AA = 0, CC = 0, AC = 0; for (let y = Math.max(0, -sy); y < Math.min(H, H - sy); y++) for (let x = Math.max(0, -sx); x < Math.min(H, H - sx); x++) { const i = y * H + x, j = (y + sy) * H + x + sx; if (!c.ok[i] || !a.ok[j]) continue; const u = a.b[j], v = c.b[i]; n++; A += u; C += v; AA += u * u; CC += v * v; AC += u * v; } if (n < H * H * 0.3) continue; const va = AA / n - (A / n) ** 2, vc = CC / n - (C / n) ** 2; if (va < 1 || vc < 1) continue; const s = (AC / n - (A / n) * (C / n)) / Math.sqrt(va * vc); if (!best || s > best.s) best = { s, x: sx * 2, y: sy * 2 }; }
  return best && best.s > 0.45 ? best : null;
}
