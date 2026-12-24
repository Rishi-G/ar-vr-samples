// Every sound is synthesised here: drone, water, drips, birds, crickets, footsteps, lamps.
export class Sound {
  constructor() { this.on = true; this.next = {}; this.stepAt = 0; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.ctx = new A(), sr = c.sampleRate;
    this.master = c.createGain(); this.master.gain.value = this.on ? 0.8 : 0; const comp = c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    // A long stone echo
    const len = Math.floor(sr * 3.4), ir = c.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * Math.max(0.06, 0.5 * Math.exp(-t * 1.6)); d[i] = lp * Math.exp(-t * 2.1) * (t < 0.018 ? t / 0.018 : 1); } }
    this.rev = c.createConvolver(); this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = 0.9; this.rev.connect(rg).connect(this.master);
    this.bus = (dry, wet, pan = 0) => { const g = c.createGain(), p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); const a = c.createGain(), b = c.createGain(); a.gain.value = dry; b.gain.value = wet; p.connect(a).connect(this.master); p.connect(b).connect(this.rev); return g; };
    const noise = c.createBuffer(1, sr * 4, sr), nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.noise = noise;
    const bed = (type, f, q) => { const s = c.createBufferSource(); s.buffer = noise; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.master); s.start(); return g; };
    this.wind = bed('lowpass', 320, 0.3); this.water = bed('bandpass', 620, 0.5); this.cricket = null;
    // Drone strings: Pa, Sa, Sa, low Sa
    const pluck = (f) => { const n = Math.floor(sr * 5.5), b = c.createBuffer(1, n, sr), d = b.getChannelData(0); for (let h = 1; h < 26 && f * h < sr / 2.3; h++) { const w = 2 * Math.PI * f * h * (1 + 0.00006 * h * h) / sr, a = 0.5 / h ** 0.75, k = 0.42 + 0.035 * h, on = 9 / h ** 0.9; for (let i = 0; i < n; i++) { const t = i / sr; d[i] += Math.sin(w * i) * a * Math.exp(-t * k) * (1 - Math.exp(-t * on * 4)) * (1 + 0.35 * Math.sin(t * (1.1 + h * 0.37))); } } let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i])); for (let i = 0; i < n; i++) d[i] *= 0.8 / m * Math.min(1, (n - i) / (sr * 0.6)); return b; };
    this.strings = [103.83, 138.59, 138.59, 69.3].map(pluck); this.drone = this.bus(0.35, 0.55); this.drone.gain.value = 0.16; this.k = 0;
  }
  toggle() { this.on = !this.on; if (this.ctx) this.master.gain.setTargetAtTime(this.on ? 0.8 : 0, this.ctx.currentTime, 0.1); }
  play(buffer, bus, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; s.connect(bus); s.start(); return s; }
  tone(f0, f1, dur, vol, bus, type = 'sine', delay = 0) { const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.02); }
  burst(f, dur, vol, bus, type = 'bandpass', q = 0.8) { const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(bus); s.start(t, Math.random() * 3); s.stop(t + dur + 0.05); }
  every(name, lo, hi, fn) { const t = this.ctx.currentTime; if (t < (this.next[name] ?? 0)) return; this.next[name] = t + lo + Math.random() * (hi - lo); fn(); }
  update(eye, hour, waterY) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const deep = Math.min(1, Math.max(0, -eye.y / 8)), near = Math.min(1, Math.max(0, 1 - (eye.y - waterY) / 7)), t = c.currentTime;
    this.wind.gain.setTargetAtTime(0.075 * (1 - deep * 0.75), t, 0.5); this.water.gain.setTargetAtTime(0.012 + 0.028 * near, t, 0.5);
    this.every('string', 1.05, 1.35, () => { this.play(this.strings[this.k % 4], this.drone); this.k++; });
    this.every('drip', 0.5 + 2.5 * (1 - near), 2.2 + 5 * (1 - near), () => { const f = 700 + Math.random() * 1500, b = this.bus(0.10, 0.75, Math.random() * 1.6 - 0.8); this.tone(f, f * 1.9, 0.07, 0.11 * (0.25 + near), b); });
    if (hour < 0.55) this.every('bird', 1.4, 5.5, () => { const b = this.bus(0.25 * (1 - deep) + 0.05, 0.35, Math.random() * 1.8 - 0.9), f = 2300 + Math.random() * 1900, n = 2 + Math.floor(Math.random() * 5); for (let i = 0; i < n; i++) this.tone(f * (1 + 0.2 * Math.random()), f * (0.72 + 0.5 * Math.random()), 0.07 + Math.random() * 0.06, 0.05, b, 'sine', i * 0.13); });
    else this.every('cricket', 0.55, 0.95, () => { const b = this.bus(0.25, 0.12, Math.sin(t) * 0.7); for (let i = 0; i < 4; i++) this.tone(4300, 4250, 0.028, 0.016, b, 'triangle', i * 0.045); });
    this.every('leaf', 5, 14, () => this.burst(2600, 0.7, 0.018, this.bus(0.7, 0.2, Math.random() - 0.5)));
  }
  walk(phase, wet) { if (!this.ctx) return; const n = Math.floor(phase / Math.PI); if (n === this.stepAt) return; this.stepAt = n; const b = this.bus(0.7, 0.35, n % 2 ? 0.12 : -0.12); this.burst(wet ? 900 : 260 + Math.random() * 90, wet ? 0.16 : 0.09, wet ? 0.10 : 0.16, b, wet ? 'bandpass' : 'lowpass'); this.burst(2400, 0.04, 0.02, b); }
  step() { if (this.ctx) this.burst(240, 0.12, 0.2, this.bus(0.7, 0.5), 'lowpass'); }
  ignite() { if (!this.ctx) return; const b = this.bus(0.6, 0.7); this.burst(700, 0.55, 0.22, b); this.burst(180, 0.9, 0.12, b, 'lowpass'); [1, 2.76, 5.4].forEach((k, i) => this.tone(415 * k, 414 * k, 2.4 / (i + 1), 0.05 / (i + 1), b, 'sine', 0.1)); }
  bloom() { if (!this.ctx) return; const b = this.bus(0.35, 0.9); [277.2, 349.2, 415.3, 554.4, 831].forEach((f, i) => [1, 2.01, 2.76].forEach((k, j) => this.tone(f * k, f * k * 0.999, 4.5 / (j + 1), 0.07 / (j + 1), b, 'sine', i * 0.26))); }
}
