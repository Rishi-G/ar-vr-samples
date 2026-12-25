// Driving and traffic. No drawing in here, so it can be tested without a browser.
// Ground plane is x and z, y is up. A heading of a points along (cos a, -sin a).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const G = 9.81, BASE = 2.58, TRACK = 1.58, STEP = 1 / 120;
export const SIZE = { suv: [2.10, 0.93, 1.25], hatch: [1.90, 0.86, 1], auto: [1.32, 0.69, 0.45], bus: [5.50, 1.27, 8] };       // half length, half width, weight

// ---------- Shapes: turned boxes and circles ----------
export const box = (x, z, hx, hz, a = 0) => ({ x, z, hx, hz, a, c: Math.cos(a), s: Math.sin(a), r: Math.hypot(hx, hz) });
export const disc = (x, z, r) => ({ x, z, r, disc: true });
const turn = (b, a) => { b.a = a; b.c = Math.cos(a); b.s = Math.sin(a); return b; };
const hit = { n: [0, 0], d: 0, p: [0, 0] };
const corner = (b, i) => { const u = i & 1 ? b.hx : -b.hx, w = i & 2 ? b.hz : -b.hz; return [b.x + u * b.c + w * b.s, b.z - u * b.s + w * b.c]; };
const local = (b, x, z) => { const dx = x - b.x, dz = z - b.z; return [dx * b.c - dz * b.s, dx * b.s + dz * b.c]; };

/** How far box a is inside shape b. The answer is in `hit`: the way out for a, the depth, the contact point. */
export function touch(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z; if (dx * dx + dz * dz > (a.r + b.r) ** 2) return 0;
  if (b.disc) {
    const [u, w] = local(a, b.x, b.z), cu = clamp(u, -a.hx, a.hx), cw = clamp(w, -a.hz, a.hz); let nu = cu - u, nw = cw - w, l = Math.hypot(nu, nw), d;
    if (l > 1e-6) { d = b.r - l; if (d <= 0) return 0; nu /= l; nw /= l; } else { const eu = a.hx - Math.abs(u), ew = a.hz - Math.abs(w); if (eu < ew) { nu = u > 0 ? -1 : 1; nw = 0; d = eu + b.r; } else { nu = 0; nw = w > 0 ? -1 : 1; d = ew + b.r; } }
    hit.n[0] = nu * a.c + nw * a.s; hit.n[1] = -nu * a.s + nw * a.c; hit.d = d; hit.p[0] = b.x + hit.n[0] * b.r; hit.p[1] = b.z + hit.n[1] * b.r; return d;
  }
  let best = Infinity, nx = 0, nz = 0;
  for (const [o, ax, az] of [[a, a.c, -a.s], [a, a.s, a.c], [b, b.c, -b.s], [b, b.s, b.c]]) {
    const ra = a.hx * Math.abs(a.c * ax - a.s * az) + a.hz * Math.abs(a.s * ax + a.c * az), rb = b.hx * Math.abs(b.c * ax - b.s * az) + b.hz * Math.abs(b.s * ax + b.c * az), t = dx * ax + dz * az, d = ra + rb - Math.abs(t);
    if (d <= 0) return 0; if (d < best - 1e-7) { best = d; const k = t < 0 ? -1 : 1; nx = ax * k; nz = az * k; }
  }
  let px = 0, pz = 0, n = 0; const e = 0.02;
  for (let i = 0; i < 4; i++) { const p = corner(a, i), [u, w] = local(b, p[0], p[1]); if (Math.abs(u) < b.hx + e && Math.abs(w) < b.hz + e) { px += p[0]; pz += p[1]; n++; } const q = corner(b, i), [r, t] = local(a, q[0], q[1]); if (Math.abs(r) < a.hx + e && Math.abs(t) < a.hz + e) { px += q[0]; pz += q[1]; n++; } }
  if (!n) { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; n = 1; }
  hit.n[0] = nx; hit.n[1] = nz; hit.d = best; hit.p[0] = px / n; hit.p[1] = pz / n; return best;
}

export class Driving {
  constructor(P, inst, { traffic = 150, random = Math.random } = {}) {
    this.P = P; this.random = random;
    this.XR = (i) => P.X0 + i * (P.BX + P.RD); this.YR = (j) => P.Y0 + j * (P.BY + P.RD); this.W2 = -P.X0; this.H2 = -P.Y0;
    this.car = { x: 0, z: 0, a: 0, v: 0, vx: 0, vz: 0, w: 0, steer: 0, spin: 0, roll: 0, pitch: 0, y: 0, vy: 0, vr: 0, vp: 0, wheel: [0, 0, 0, 0], slide: 0, held: 0, ax: 0, az: 0, glide: null, bump: 0 };
    this.body = box(0, 0, SIZE.suv[0], SIZE.suv[1]); this.events = []; this.near = [];
    this.#solids(inst); this.#lanes(traffic);
  }

  // ---------- What the car can run into ----------
  #solids(inst) {
    const { P, XR, YR, W2, H2 } = this, L = (this.solids = []), add = (s, o = {}) => { L.push(Object.assign(s, { on: true }, o)); return s; };
    const each = (n, f) => (inst[n] ?? []).forEach(([x, , z, a, s], i) => f(x, z, a, s, i));
    for (const [n, [w, d]] of Object.entries(P.sizes)) each(n, (x, z, a) => { const e = n.startsWith('tow') ? 1.7 : 0; add(box(x, z, w / 2 + e, d / 2 + e, a)); });
    for (const [n, r] of [['tree_a', 0.27], ['tree_b', 0.24], ['tree_c', 0.34], ['palm', 0.24]]) each(n, (x, z, a, s) => add(disc(x, z, r * s)));
    each('signal', (x, z) => add(disc(x, z, 0.16))); each('stop', (x, z, a) => add(box(x, z, 3.05, 0.85, a)));
    each('lamp', (x, z, a, s, i) => add(disc(x, z, 0.17), { loose: 7.5, kind: 'lamp', i, cost: 0.45 })); each('bench', (x, z, a, s, i) => add(box(x, z, 0.85, 0.30, a), { loose: 1.4, kind: 'bench', i, cost: 0.10 })); each('cart', (x, z, a, s, i) => add(box(x, z, 0.95, 0.62, a), { loose: 1.8, kind: 'cart', i, cost: 0.16 }));
    // bridges: a railing on each side; the river steps are closed off along the promenade
    const mid = (P.rx0 + P.rx1) / 2, half = (P.rx1 - P.rx0) / 2;
    for (let j = 0; j <= P.NY; j++) for (const y of [YR(j) + 0.25, YR(j) + P.RD - 0.25]) add(box(mid, -y, half, 0.12));
    for (let j = 0; j < P.NY; j++) { const y0 = YR(j) + P.RD + 0.3, y1 = YR(j + 1) - 0.3; add(box(mid, -(y0 + y1) / 2, half - 5.7, (y1 - y0) / 2)); }
    // metro piers and station columns, the park fountains
    for (let x = P.X0 - 20; x < -P.X0 + 21; x += 24) add(disc(x, -P.MY, 0.97)); const s0 = XR(1) + P.RD - 4, s1 = s0 + P.BX + 8; for (let x = s0 + 2; x < s1; x += 10) for (const s of [-1, 1]) add(box(x, -(P.MY + s * 7.4), 0.36, 0.36));
    for (const [i, j] of [[0, 3], [4, 0]]) add(disc(XR(i) + P.RD + P.BX / 2, -(YR(j) + P.RD + P.BY / 2), 4.65));
    // the edge of the district
    const e = 0.35, T = 12; for (const s of [-1, 1]) { add(box(s * (W2 - e + T), 0, T, H2 + 2 * T), { edge: true }); add(box(0, s * (H2 - e + T), W2 + 2 * T, T), { edge: true }); }
    const C = 12, cells = (this.cells = new Map()); this.cell = C;
    for (const s of L) { const r = s.disc ? [s.r, s.r] : [Math.abs(s.hx * s.c) + Math.abs(s.hz * s.s), Math.abs(s.hx * s.s) + Math.abs(s.hz * s.c)]; for (let i = Math.floor((s.x - r[0]) / C); i <= Math.floor((s.x + r[0]) / C); i++) for (let j = Math.floor((s.z - r[1]) / C); j <= Math.floor((s.z + r[1]) / C); j++) { const k = i * 4096 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s); } }
  }
  around(x, z, out = this.near) { out.length = 0; const C = this.cell, r = 3; for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) for (const s of this.cells.get(i * 4096 + j) ?? []) if (s.on && !out.includes(s)) out.push(s); return out; }
  /** Depth of a box inside the solid city. */
  inside(b) { let d = 0; for (const s of this.around(b.x, b.z, [])) d = Math.max(d, touch(b, s)); return d; }

  /** Height of the ground: road 0, pavement 0.15, lawn 0.24. */
  ground(x, z) {
    const { P } = this, px = P.BX + P.RD, py = P.BY + P.RD, i = Math.floor((x - P.X0) / px), j = Math.floor((-z - P.Y0) / py), u = x - P.X0 - i * px - P.RD, v = -z - P.Y0 - j * py - P.RD; if (u < 0 || v < 0 || i < 0 || j < 0 || i >= P.NX || j >= P.NY) return 0; if (i === P.RIV) return 0.15;
    const R = 4, a = Math.max(R - u, u - P.BX + R, 0), b = Math.max(R - v, v - P.BY + R, 0); if (a * a + b * b > R * R) return 0;
    if ((i === 0 && j === 3) || (i === 4 && j === 0)) { const p = Math.abs(u - P.BX / 2), q = Math.abs(v - P.BY / 2); if (p > 3 && p < P.BX / 2 - 5 && q > 3 && q < P.BY / 2 - 5) return 0.24; }
    return 0.15;
  }

  // ---------- The visitor's car ----------
  place(x, z, a = 0) { const c = this.car; Object.assign(c, { x, z, a, v: 0, vx: 0, vz: 0, w: 0, steer: 0, slide: 0, roll: 0, pitch: 0, vr: 0, vp: 0, vy: 0, held: 0, ax: x, az: z, glide: null, bump: 0 }); this.#wheels(); c.y = c.wheel.reduce((p, q) => p + q, 0) / 4; this.#sync(); this.#clear(); }
  reset() { this.solids.forEach((s) => { s.on = true; }); this.events.length = 0; }
  #sync() { const c = this.car, b = this.body; b.x = c.x; b.z = c.z; turn(b, c.a); return b; }
  #wheels() { const c = this.car, k = Math.cos(c.a), s = Math.sin(c.a); let up = 0; for (let i = 0; i < 4; i++) { const u = i < 2 ? 1.29 : -1.29, w = i & 1 ? 0.79 : -0.79, h = this.ground(c.x + u * k + w * s, c.z - u * s + w * k); up = Math.max(up, h - c.wheel[i]); c.wheel[i] = h; } return up; }

  /** One picture's worth of driving. keys: up, down, left, right, brake; steer from 1 (left) to -1 (right) for a thumb. */
  step(dt, keys, time = 0) {
    const c = this.car; if (c.glide) return this.#gliding(dt);
    const n = Math.max(1, Math.ceil(dt / STEP - 1e-6)), h = dt / n; for (let i = 0; i < n; i++) this.#sub(h, keys);
    this.#clear();
    // Held keys and no way forward: the car is put back on the road.
    if (Math.hypot(c.x - c.ax, c.z - c.az) > 0.5) { c.ax = c.x; c.az = c.z; c.held = 0; }
    if ((keys.up || keys.down) && !keys.brake) { c.held += dt; if (c.held > (c.queue ? 2.0 : 1.5)) this.recover(); } else c.held = Math.max(0, c.held - dt * 2);
  }
  #sub(dt, keys) {
    const c = this.car, px = c.x, pz = c.z, pa = c.a, fx = Math.cos(c.a), fz = -Math.sin(c.a), lx = fz, lz = -fx; let f = c.vx * fx + c.vz * fz, l = c.vx * lx + c.vz * lz;
    // along the car: engine, brakes, air and tyres
    let acc = 0; const sg = Math.sign(f);
    if (keys.up) acc = f < -0.3 ? 11 : 6.8 * Math.max(0, 1 - f / 29) * (f < 7 ? 1 : 1 - (f - 7) * 0.016); else if (keys.down) acc = f > 0.4 ? -11.5 : -3.8 * Math.max(0, 1 + f / 6.5);
    if (keys.brake) acc = -sg * 6.2; const soft = c.wheel.filter((q) => q > 0.05).length / 4, drag = 0.0028 * f * Math.abs(f) + sg * (0.22 + (keys.up || keys.down ? 0 : 0.75) + soft * (0.5 + 0.10 * Math.abs(f)));
    let nf = f + (acc - drag) * dt; if (!keys.up && !keys.down && f * nf <= 0) nf = 0; if (keys.brake && f * nf <= 0) nf = 0; const push = (nf - f) / dt; f = nf;
    // steering: less lock at speed; the tyres give way beyond their grip
    const lock = 0.60 / (1 + Math.abs(f) * 0.062), want = clamp((keys.left ? 1 : 0) - (keys.right ? 1 : 0) + (keys.steer || 0), -1, 1) * lock; c.steer += clamp(want - c.steer, -dt * (want * c.steer < 0 || !want ? 3.6 : 2.0), dt * (want * c.steer < 0 || !want ? 3.6 : 2.0));
    const mu = (keys.brake ? 0.42 : 0.92) * (soft > 0.5 ? 0.8 : 1) * G, free = (f / BASE) * Math.tan(c.steer) * (keys.brake && f > 4 ? 1.55 : 1), most = mu * (keys.brake ? 3.4 : 1) / Math.max(Math.abs(f), 0.5), yaw = clamp(free, -most, most); c.w += (yaw - c.w) * (1 - Math.exp(-dt * (keys.brake ? 4.5 : 11)));
    // across the car: the slide dies out as fast as the tyres can hold it
    const grip = clamp(-l * (1 - Math.exp(-dt * (keys.brake ? 2.6 : 9))), -mu * dt, mu * dt); l += grip; c.slide = l;
    c.vx = f * fx + l * lx; c.vz = f * fz + l * lz; const speed = Math.hypot(c.vx, c.vz); if (speed > 32) { c.vx *= 32 / speed; c.vz *= 32 / speed; }
    c.x += c.vx * dt; c.z += c.vz * dt; c.a += c.w * dt; if (c.a > Math.PI) c.a -= 2 * Math.PI; else if (c.a < -Math.PI) c.a += 2 * Math.PI;
    this.#collide(px, pz, pa);
    // kerbs: a knock and some speed lost, never a wall
    const up = this.#wheels(); if (up > 0.04) { const k = 1 - Math.min(0.20, 0.05 + 0.012 * Math.abs(f)); c.vx *= k; c.vz *= k; c.vy += Math.min(0.9, 0.12 * Math.abs(f)); c.bump = Math.min(1, Math.abs(f) * 0.12); }
    // the body on its springs
    const q = c.wheel, my = (q[0] + q[1] + q[2] + q[3]) / 4, mp = Math.atan((q[0] + q[1] - q[2] - q[3]) / 2 / BASE) + clamp(push * 0.0034, -0.045, 0.030), mr = Math.atan((q[0] + q[2] - q[1] - q[3]) / 2 / TRACK) + clamp(c.w * f * 0.0062, -0.075, 0.075);
    c.vy += ((my - c.y) * 210 - c.vy * 17) * dt; c.y += c.vy * dt; c.vp += ((mp - c.pitch) * 130 - c.vp * 13) * dt; c.pitch += c.vp * dt; c.vr += ((mr - c.roll) * 130 - c.vr * 13) * dt; c.roll += c.vr * dt;
    c.v = c.vx * Math.cos(c.a) - c.vz * Math.sin(c.a); c.spin -= (c.v * dt) / 0.345; c.bump *= Math.exp(-dt * 4);
    if (!Number.isFinite(c.x + c.z + c.a + c.vx + c.vz + c.w + c.y + c.pitch + c.roll)) { Object.assign(c, { x: px, z: pz, a: pa, vx: 0, vz: 0, v: 0, w: 0, y: 0, vy: 0, vp: 0, vr: 0, pitch: 0, roll: 0, steer: 0 }); this.#sync(); }
  }
  #collide(px, pz, pa) {
    const c = this.car, b = this.#sync(), solids = this.around(c.x, c.z); let wall = false, veh = false;
    for (let it = 0; it < 6; it++) {
      let any = false;
      for (const s of solids) { if (!s.on) continue; const d = touch(b, s); if (d > 1e-4) { any = true; if (this.#bounce(s, null)) continue; wall = true; } }
      for (const m of this.close ?? []) { const d = touch(b, m.b); if (d > 1e-4) { any = veh = true; this.#shove(m); } }
      if (!any) break;
    }
    if (wall || veh) c.queue = veh && !wall;
    // Jammed between solid things: stay where the car last fitted.
    let deep = 0; for (const s of solids) if (s.on) deep = Math.max(deep, touch(b, s)); if (deep > 0.002) { c.x = px; c.z = pz; c.a = pa; c.vx *= 0.3; c.vz *= 0.3; c.w = 0; this.#sync(); }
  }
  /** Push out of a solid, slide along it, spring back a little from a hard knock. True if the thing broke loose. */
  #bounce(s, m) {
    const c = this.car, [nx, nz] = hit.n, d = hit.d, rx = hit.p[0] - c.x, rz = hit.p[1] - c.z, vx = c.vx + c.w * rz - (m?.vx ?? 0), vz = c.vz - c.w * rx - (m?.vz ?? 0), vn = vx * nx + vz * nz;
    if (s.loose && -vn > s.loose) { s.on = false; this.events.push({ kind: s.kind, i: s.i, vx: c.vx, vz: c.vz }); c.vx *= 1 - s.cost; c.vz *= 1 - s.cost; c.bump = 0.6; return true; }
    const mine = m ? m.weight / (m.weight + 1.25) : 1; c.x += nx * (d * mine + 5e-5); c.z += nz * (d * mine + 5e-5); this.#sync();
    if (vn < 0) {
      const iM = 1 / 1.25, iI = iM / 1.9, k = nx * rz - nz * rx, e = clamp((-vn - 1.2) * 0.055, 0, 0.30), oM = m ? 1 / m.weight : 0, j = (-(1 + e) * vn) / (iM + oM + k * k * iI); let ix = j * nx, iz = j * nz;
      const tx = -nz, tz = nx, vt = vx * tx + vz * tz, kt = tx * rz - tz * rx, jt = clamp(-vt / (iM + oM + kt * kt * iI), -0.22 * j, 0.22 * j); ix += jt * tx; iz += jt * tz;
      c.vx += ix * iM; c.vz += iz * iM; c.w = clamp(c.w + (ix * rz - iz * rx) * iI, -3.2, 3.2); c.bump = Math.max(c.bump, Math.min(1, -vn * 0.12)); if (m) { m.ix -= ix * oM; m.iz -= iz * oM; }
    }
    return false;
  }
  #shove(m) { const [nx, nz] = hit.n, d = hit.d; m.weight = SIZE[m.c.type][2]; m.ix = m.iz = 0; const s = this.#speed(m); m.vx = s[0]; m.vz = s[1]; this.#bounce({}, m); const k = (d * 1.25) / (m.weight + 1.25); this.#nudge(m, -nx * k, -nz * k, m.ix, m.iz); }

  /** The nearest free place on a lane, facing the way the traffic goes. */
  lane(x, z, room = 9) {
    const b = box(0, 0, SIZE.suv[0] + 0.25, SIZE.suv[1] + 0.12); let best = null, bd = Infinity;
    for (const l of this.lanes) for (const o of [0, 5, -5, 10, -10, 16, -16, 24, -24]) { const p = clamp((l.h ? x : -z) + o, -(l.h ? this.W2 : this.H2) + 6, (l.h ? this.W2 : this.H2) - 6), q = l.h ? [p, -l.at] : [l.at, -p], d = Math.hypot(q[0] - x, q[1] - z); if (d >= bd) continue; b.x = q[0]; b.z = q[1]; turn(b, l.a); if (this.inside(b) > 0) continue; if (l.cars.some((c) => { const d = (c.p - p) * l.dir; return d > -SIZE[c.type][0] - 4.5 && d < SIZE[c.type][0] + 2.3 + room; })) continue; bd = d; best = { x: q[0], z: q[1], a: l.a }; }
    return best ?? (room > 1 ? this.lane(x, z, 1) : null);
  }
  /** Lift the car back on to the road. */
  recover() { const c = this.car; if (c.glide) return; const to = this.lane(c.x, c.z); c.held = 0; if (!to) return; let da = to.a - c.a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; c.glide = { t: 0, x: c.x, z: c.z, a: c.a, da, to, d: 0.7 + Math.min(0.2, Math.hypot(to.x - c.x, to.z - c.z) * 0.01) }; Object.assign(c, { v: 0, vx: 0, vz: 0, w: 0, steer: 0 }); }
  #gliding(dt) {
    const c = this.car, g = c.glide; g.t += dt / g.d; const u = Math.min(1, g.t), e = u * u * (3 - 2 * u); c.x = g.x + (g.to.x - g.x) * e; c.z = g.z + (g.to.z - g.z) * e; c.a = g.a + g.da * e; c.y = Math.sin(e * Math.PI) * 0.35 + this.ground(c.x, c.z) * (1 - e); c.roll *= 0.9; c.pitch *= 0.9; this.#sync();
    if (u >= 1) this.place(g.to.x, g.to.z, g.to.a);
  }

  // ---------- Traffic, on the left ----------
  #lanes(count) {
    const { P, XR, YR, W2, H2, random } = this, EXT = 90, L = (this.lanes = []);
    // The metro piers stand in the middle of one road, so its inner lanes keep clear of them.
    for (let j = 0; j <= P.NY; j++) for (const q of j === 2 ? [0.13, 0.325, 0.675, 0.87] : [0.13, 0.37, 0.63, 0.87]) L.push({ h: true, road: j, at: YR(j) + P.RD * q, dir: q > 0.5 ? 1 : -1, L: W2 + EXT, edge: W2, cars: [], stops: Array.from({ length: P.NX + 1 }, (_, i) => XR(i)) });
    for (let i = 0; i <= P.NX; i++) for (const q of [0.13, 0.37, 0.63, 0.87]) L.push({ h: false, road: i, at: XR(i) + P.RD * q, dir: q < 0.5 ? 1 : -1, L: H2 + EXT, edge: H2, cars: [], stops: Array.from({ length: P.NY + 1 }, (_, j) => YR(j)) });
    for (const l of L) l.a = l.h ? (l.dir > 0 ? 0 : Math.PI) : l.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    for (let k = 0; k < count; k++) { const l = L[Math.floor(random() * L.length)], r = random(), type = r < 0.32 ? 'hatch' : r < 0.62 ? 'suv' : r < 0.92 ? 'auto' : 'bus', p = (random() * 2 - 1) * l.L; if (l.cars.some((c) => Math.abs(c.p - p) < 14)) continue; l.cars.push({ type, p, v: 0, o: 0, vo: 0, da: 0, hit: 0, wait: 0, max: type === 'auto' ? 8 : type === 'bus' ? 8.5 : 10 + random() * 3, tint: Math.floor(random() * 8), len: SIZE[type][0] * 2 }); }
    this.gates = []; for (let j = 0; j <= P.NY; j++) for (const s of [-1, 1]) for (const d of [-1, 1]) this.gates.push({ h: true, road: j, side: s, dir: d, open: 0 }); for (let i = 0; i <= P.NX; i++) for (const s of [-1, 1]) for (const d of [-1, 1]) this.gates.push({ h: false, road: i, side: s, dir: d, open: 0 });
    this.gateOf = new Map(this.gates.map((g) => [`${g.h}${g.road}${g.side}${g.dir}`, g]));
  }
  static phase(time) { const k = time % 26; return k < 11 ? 'h' : k < 13 ? '' : k < 24 ? 'v' : ''; }
  pose(l, c, b) { const [hx, hz] = SIZE[c.type]; b.hx = hx; b.hz = hz; b.r = Math.hypot(hx, hz); b.x = l.h ? c.p : l.at + c.o; b.z = l.h ? -l.at + c.o : -c.p; return turn(b, l.a + c.da); }
  #speed(m) { const { l, c } = m; return l.h ? [c.v * l.dir, c.vo] : [c.vo, -c.v * l.dir]; }
  #nudge(m, dx, dz, ix = 0, iz = 0) { const { l, c } = m, along = l.h ? dx : -dz, side = l.h ? dz : dx; c.p += along; c.o = clamp(c.o + side, -1.15, 1.15); c.v = clamp(c.v + (l.h ? ix : -iz) * l.dir, -9, 16); c.vo = clamp(c.vo + (l.h ? iz : ix), -4, 4); c.da = clamp(c.da + ((l.h ? iz : ix) * 0.015 * (this.car.x + this.car.z > m.b.x + m.b.z ? 1 : -1)), -0.16, 0.16); c.hit = 1.4; this.#order(l, c); this.pose(l, c, m.b); }
  /** Cars in one lane never stand inside each other. */
  #order(l, c) { for (const q of l.cars) if (q !== c) { const d = q.p - c.p, need = (q.len + c.len) / 2 + 0.25; if (Math.abs(d) < need && Math.abs(q.p) < l.edge + 60) { const push = (need - Math.abs(d)) * (d < 0 ? -1 : 1); if (this.#open(l, q, push)) { q.p += push; q.hit = 0.8; q.v = Math.max(0, Math.min(q.v, c.v)); } else c.p -= push; } } }
  #open(l, c, push) { return !l.cars.some((q) => q !== c && (q.p - c.p) * push > 0 && Math.abs(q.p - c.p - push) < (q.len + c.len) / 2 + 0.2); }

  /** who: a box the traffic has to stop for (the visitor on foot or in the car), with its speed. */
  traffic(dt, time, who = null, driving = false) {
    const go = Driving.phase(time), near = (this.close = []); for (const g of this.gates) g.want = 0; let span = null;
    if (who) { const t = 0.55; span = (l) => { let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity; for (let i = 0; i < 4; i++) { const [x, z] = corner(who, i); for (const k of [0, t]) { const X = x + (who.vx ?? 0) * k, Z = z + (who.vz ?? 0) * k, a = l.h ? X : -Z, b = l.h ? Z + l.at : X - l.at; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); } } return [a0, a1, b0, b1]; }; }
    for (const l of this.lanes) {
      l.cars.sort((a, b) => (b.p - a.p) * l.dir); const S = span && Math.abs(l.h ? -who.z - l.at : who.x - l.at) < 16 ? span(l) : null;
      l.cars.forEach((c, i) => {
        const ahead = i ? l.cars[i - 1] : null, half = c.len / 2; let gap = ahead ? (ahead.p - c.p) * l.dir - (ahead.len + c.len) / 2 - 2.2 : 99;
        for (const s of l.stops) { const line = l.dir > 0 ? s - 2.2 : s + this.P.RD + 2.2, d = (line - c.p) * l.dir - half; if (d > -0.8 && go !== (l.h ? 'h' : 'v')) gap = Math.min(gap, d); }
        if (S) { const w = SIZE[c.type][1] + 0.3; if (S[3] > c.o - w && S[2] < c.o + w) { const d = l.dir > 0 ? S[0] - c.p : c.p - S[1]; if (d > -half * 0.6 && d < 45) gap = Math.min(gap, d - half - 1.5); } }
        if (c.block > 0) { c.block -= dt; gap = 0; }
        const e = Math.abs(Math.abs(c.p) - l.edge); let want = Math.min(c.max, Math.max(0, gap) * 0.9); if (e < 16) want = Math.min(want, 4.2 + e * 0.4);
        if (c.hit > 0) { c.hit -= dt; const f = 3.0 * dt; c.v = Math.abs(c.v) < f ? 0 : c.v - Math.sign(c.v) * f; } else { c.v += clamp(want - c.v, -9.5 * dt, 2.6 * dt); if (gap < 0.3) c.v = Math.max(0, c.v - 14 * dt); if (gap < 0) c.v = 0; }
        c.p += c.v * l.dir * dt; const f = 3.4 * dt; c.vo = Math.abs(c.vo) < f ? 0 : c.vo - Math.sign(c.vo) * f; c.o = clamp(c.o + c.vo * dt, -1.15, 1.15); if (c.hit <= 0 && c.v > 0.4) { const k = Math.min(1, dt * 0.12 * c.v); c.o -= c.o * k; c.da -= c.da * k * 1.6; }
        if (c.p * l.dir > l.L) { c.p = -l.L * l.dir; c.o = c.da = 0; }
        const g = Math.abs(c.p) - l.edge; if (Math.abs(g) < 15) { const side = Math.sign(c.p), out = side === l.dir; if (out ? g < half + 1.5 && g > -15 : g > -half - 1.5) this.gateOf.get(`${l.h}${l.road}${side}${l.dir}`).want = 1; }
        if (who) { const x = l.h ? c.p : l.at, z = l.h ? -l.at : -c.p; if (Math.abs(x - who.x) < 55 && Math.abs(z - who.z) < 55) near.push({ l, c, b: this.pose(l, c, box(0, 0, 1, 1)) }); }
      });
      if (who) for (let i = 1; i < l.cars.length; i++) { const a = l.cars[i - 1], c = l.cars[i], d = (a.p - c.p) * l.dir - (a.len + c.len) / 2 - 0.2; if (d < 0) { c.p += d * l.dir; c.v = Math.min(c.v, Math.max(0, a.v)); } }
    }
    for (const g of this.gates) g.open += clamp(g.want - g.open, -dt * 0.55, dt * 0.9);
    // Near the visitor, nobody drives through a car that is standing across the junction.
    for (const m of near) { if (m.c.v < 0.05 && !(m.c.block > 0)) m.c.wait += dt; else if (m.c.v > 1) m.c.wait = 0; if (m.c.wait > 6) { if (m.c.wait > 9) m.c.wait = 0; continue; } const d = m.l.dir, half = m.c.len / 2; for (const o of near) if (o.l.h !== m.l.h && o.c.v < 1.2) { const a = m.l.h ? o.b.x : -o.b.z, s = m.l.h ? o.b.z + m.l.at : o.b.x - m.l.at, q = (a - m.c.p) * d; if (q > 0 && q < half + SIZE[o.c.type][1] + 2.2 + m.c.v * 0.5 && Math.abs(s) < SIZE[o.c.type][0] + SIZE[m.c.type][1]) m.c.block = 0.3; } }
    if (!driving) this.close = [];
  }
  /** Whatever is still inside the visitor's car is moved along its lane. */
  #clear() {
    const b = this.#sync(); for (const l of this.lanes) { if (Math.abs(l.h ? -b.z - l.at : b.x - l.at) > 4.6) continue; for (const c of l.cars) { const q = this.pose(l, c, box(0, 0, 1, 1)); if (touch(b, q) < 0.02) continue; const at = l.h ? b.x : -b.z, s = c.p >= at ? 1 : -1; for (let k = 0; k < 90 && touch(b, this.pose(l, c, q)) > 0; k++) c.p += s * 0.1; c.v = 0; c.hit = 0.6; for (const o of l.cars.filter((o) => o !== c && (o.p - c.p) * s >= 0).sort((x, y) => (x.p - y.p) * s)) { let front = c.p; for (const r of l.cars) if (r !== o && (r.p - c.p) * s >= 0 && (o.p - r.p) * s > 0) front = s > 0 ? Math.max(front, r.p + r.len / 2 - c.len / 2) : Math.min(front, r.p - r.len / 2 + c.len / 2); const need = (o.len + c.len) / 2 + 0.25, d = (o.p - front) * s; if (d < need) o.p = front + s * need; } const m = (this.close ?? []).find((m) => m.c === c); if (m) this.pose(l, c, m.b); } }
  }
  overlap() { const b = this.#sync(), q = box(0, 0, 1, 1); let d = 0; for (const l of this.lanes) for (const c of l.cars) d = Math.max(d, touch(b, this.pose(l, c, q))); return d; }
}
