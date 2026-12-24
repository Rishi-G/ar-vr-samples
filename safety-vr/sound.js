// Fire crackle, alarm bell and extinguisher hiss, all made in the browser.
export class Sound {
  constructor() { this.on = true; this.next = 0; this.bell = 0; this.ring = false; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.ctx = new A(), sr = c.sampleRate; this.master = c.createGain(); this.master.gain.value = this.on ? 0.7 : 0; this.master.connect(c.createDynamicsCompressor()).connect(c.destination);
    const b = c.createBuffer(1, sr * 3, sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = b;
    const len = Math.floor(sr * 0.7), ir = c.createBuffer(2, len, sr); for (let ch = 0; ch < 2; ch++) { const q = ir.getChannelData(ch); for (let i = 0; i < len; i++) q[i] = (Math.random() * 2 - 1) * Math.exp((-i / sr) * 8); } this.room = c.createConvolver(); this.room.buffer = ir; const rg = c.createGain(); rg.gain.value = 0.35; this.room.connect(rg).connect(this.master);
    const bed = (type, f, q) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; const e = c.createBiquadFilter(); e.type = type; e.frequency.value = f; e.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(e).connect(g); g.connect(this.master); g.connect(this.room); s.start(); return g; };
    this.roar = bed('lowpass', 210, 0.4); this.air = bed('bandpass', 1400, 0.4); this.hiss = bed('highpass', 2300, 0.3); this.jet = bed('bandpass', 700, 0.5);
  }
  toggle() { this.on = !this.on; if (this.ctx) this.master.gain.setTargetAtTime(this.on ? 0.7 : 0, this.ctx.currentTime, 0.1); }
  pop(f, dur, vol, type = 'bandpass', q = 1.2) { const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), e = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; e.type = type; e.frequency.value = f; e.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0004, t + dur); s.connect(e).connect(g); g.connect(this.master); g.connect(this.room); s.start(t, Math.random() * 2, dur + 0.05); }
  tone(f, dur, vol, type = 'sine') { const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0004, t + dur); o.connect(g); g.connect(this.master); g.connect(this.room); o.start(t); o.stop(t + dur); }
  click() { if (this.ctx) { this.pop(2600, 0.05, 0.35); this.pop(300, 0.09, 0.4, 'lowpass'); } }
  pin() { if (this.ctx) { this.pop(4200, 0.09, 0.25, 'bandpass', 5); this.tone(3150, 0.25, 0.05); } }
  wrong() { if (this.ctx) { this.tone(196, 0.28, 0.16, 'triangle'); this.tone(147, 0.4, 0.14, 'triangle'); } }
  good() { if (this.ctx) [392, 523.3, 659.3].forEach((f, i) => setTimeout(() => this.tone(f, 0.9, 0.09), i * 120)); }
  update(fire, spray) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime;
    this.roar.gain.setTargetAtTime(0.30 * fire, t, 0.2); this.air.gain.setTargetAtTime(0.022 * fire, t, 0.2); this.hiss.gain.setTargetAtTime(spray ? 0.13 : 0, t, 0.04); this.jet.gain.setTargetAtTime(spray ? 0.20 : 0, t, 0.05);
    if (fire > 0.02 && t > this.next) { this.next = t + 0.03 + Math.random() * 0.22 / (0.3 + fire); this.pop(900 + Math.random() * 3600, 0.02 + Math.random() * 0.05, (0.05 + 0.22 * Math.random() ** 3) * (0.3 + fire)); }
    if (this.ring && t > this.bell) { this.bell = t + 0.085; for (const [f, v] of [[1180, 0.020], [2630, 0.012], [3940, 0.006]]) this.tone(f, 0.22, v); }
  }
}
