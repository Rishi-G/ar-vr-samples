// The ambience is synthesised here: wind, water, drips, birds, crickets, footsteps, lamps.
// The music is two long flute pieces over a tanpura, streamed after the first tap: raga Ahir Bhairav by day, Malkauns by night.
const MUSIC = { day: new URL('./assets/music-day.mp3', import.meta.url).href, night: new URL('./assets/music-night.mp3', import.meta.url).href }, LEVEL = { day: 0.23, night: 0.2 };
export class Sound {
  constructor() {
    this.on = true; this.next = {}; this.stepAt = 0; this.hour = 0; this.duckTill = 0; this.failed = {}; this.left = {};
    document.addEventListener('visibilitychange', () => { this.asleep = document.hidden; this.frames = 0; if (!this.ctx) return; if (this.asleep) this.ctx.suspend(); else this.ctx.resume(); this.sync(); });
  }
  start() {
    if (this.ctx) { this.ctx.resume(); this.sync(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.ctx = new A(), sr = c.sampleRate;
    this.master = c.createGain(); this.master.gain.value = this.on ? 0.8 : 0; const comp = c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    // A long stone echo
    const len = Math.floor(sr * 3.4), ir = c.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * Math.max(0.06, 0.5 * Math.exp(-t * 1.6)); d[i] = lp * Math.exp(-t * 2.1) * (t < 0.018 ? t / 0.018 : 1); } }
    this.rev = c.createConvolver(); this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = 0.9; this.rev.connect(rg).connect(this.master);
    this.bus = (dry, wet, pan = 0) => { const g = c.createGain(), p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); const a = c.createGain(), b = c.createGain(); a.gain.value = dry; b.gain.value = wet; p.connect(a).connect(this.master); p.connect(b).connect(this.rev); return g; };
    const noise = c.createBuffer(1, sr * 4, sr), nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.noise = noise;
    const bed = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; b.connect(g).connect(this.master); for (const rate of [1, 0.73]) { const s = c.createBufferSource(), h = c.createGain(); s.buffer = noise; s.loop = true; s.playbackRate.value = rate; h.gain.value = 0.71; s.connect(h).connect(b); s.start(); } return g; }; // two speeds, so the four seconds of noise are not heard coming round
    this.wind = bed('lowpass', 320, 0.3); this.water = bed('bandpass', 620, 0.5); this.cricket = null;
    // One element for both pieces: once a tap has unlocked it, phones let it change tracks by itself
    const a = this.tune = new Audio(); a.preload = 'none'; this.tuneGain = c.createGain(); this.tuneGain.gain.value = 0; this.duckGain = c.createGain();
    c.createMediaElementSource(a).connect(this.tuneGain).connect(this.duckGain).connect(this.master);
    a.addEventListener('ended', () => { this.restTill = c.currentTime + 9 + Math.random() * 12; });
    a.addEventListener('error', () => { if (this.piece) this.failed[this.piece] = true; });
    this.sync();
  }
  // Start, stop or load the music so that it matches the switch, the page and the hour
  sync() {
    const a = this.tune; if (!a) return;
    if (!this.on || this.asleep) { a.pause(); return; }
    if (!this.piece) this.cue(this.hour < 0.55 ? 'day' : 'night'); else if (a.paused && !a.ended && !this.failed[this.piece]) this.playTune();
  }
  cue(piece) { this.piece = piece; this.swapAt = this.restTill = 0; if (this.failed[piece]) { this.tune.pause(); return; } const g = this.tuneGain.gain, t = this.ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(0, t); this.tune.src = MUSIC[piece];
    const from = this.left[piece]; this.left[piece] = 0; if (from > 5) this.tune.addEventListener('loadedmetadata', () => { if (this.piece === piece) this.tune.currentTime = from; }, { once: true }); // go on from where this piece was left
    this.playTune();
  }
  playTune() { this.tune.play().catch((e) => { if (e.name === 'NotAllowedError') addEventListener('click', () => this.sync(), { once: true }); }); }
  duck(seconds = 4) { if (this.ctx) this.duckTill = Math.max(this.duckTill, this.ctx.currentTime + seconds); }
  music(t, deep) {
    if (!this.on || !this.piece) return;
    const want = this.hour < 0.5 ? 'day' : this.hour > 0.6 ? 'night' : this.piece;
    if (want === this.piece) this.swapAt = 0; else if (!this.swapAt) this.swapAt = t + 5; else if (t > this.swapAt) { this.left[this.piece] = this.tune.ended ? 0 : this.tune.currentTime; this.cue(want); } // fade out, then change
    if (this.restTill && t > this.restTill) this.cue(this.piece);
    this.tuneGain.gain.setTargetAtTime(this.swapAt ? 0 : LEVEL[this.piece] * (0.75 + 0.25 * deep), t, this.swapAt ? 1.1 : 2.2);
    this.duckGain.gain.setTargetAtTime(t < this.duckTill ? 0.5 : 1, t, t < this.duckTill ? 0.25 : 1.4);
  }
  toggle() { this.on = !this.on; if (this.ctx) this.master.gain.setTargetAtTime(this.on ? 0.8 : 0, this.ctx.currentTime, 0.1); if (this.on) this.sync(); else setTimeout(() => this.sync(), 600); }
  play(buffer, bus, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; s.connect(bus); s.start(); return s; }
  tone(f0, f1, dur, vol, bus, type = 'sine', delay = 0) { const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.02); }
  burst(f, dur, vol, bus, type = 'bandpass', q = 0.8) { const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(bus); s.start(t, Math.random() * 3); s.stop(t + dur + 0.05); }
  every(name, lo, hi, fn) { const t = this.ctx.currentTime; if (t < (this.next[name] ?? 0)) return; this.next[name] = t + lo + Math.random() * (hi - lo); fn(); }
  update(eye, hour, waterY) {
    this.hour = hour; const c = this.ctx; if (this.asleep && ++this.frames > 30) { this.asleep = false; if (c) { c.resume(); this.sync(); } } // still drawing: a headset is showing the scene
    if (!c || c.state !== 'running') return;
    const deep = Math.min(1, Math.max(0, -eye.y / 8)), near = Math.min(1, Math.max(0, 1 - (eye.y - waterY) / 7)), t = c.currentTime;
    this.wind.gain.setTargetAtTime(0.075 * (1 - deep * 0.75), t, 0.5); this.water.gain.setTargetAtTime(0.012 + 0.028 * near, t, 0.5);
    this.music(t, deep);
    this.every('drip', 0.5 + 2.5 * (1 - near), 2.2 + 5 * (1 - near), () => { const f = 700 + Math.random() * 1500, b = this.bus(0.10, 0.75, Math.random() * 1.6 - 0.8); this.tone(f, f * 1.9, 0.07, 0.11 * (0.25 + near), b); });
    if (hour < 0.55) this.every('bird', 1.4, 5.5, () => { const b = this.bus(0.25 * (1 - deep) + 0.05, 0.35, Math.random() * 1.8 - 0.9), f = 2300 + Math.random() * 1900, n = 2 + Math.floor(Math.random() * 5); for (let i = 0; i < n; i++) this.tone(f * (1 + 0.2 * Math.random()), f * (0.72 + 0.5 * Math.random()), 0.07 + Math.random() * 0.06, 0.05, b, 'sine', i * 0.13); });
    else this.every('cricket', 0.55, 0.95, () => { const b = this.bus(0.25, 0.12, Math.sin(t) * 0.7); for (let i = 0; i < 4; i++) this.tone(4300, 4250, 0.028, 0.016, b, 'triangle', i * 0.045); });
    this.every('leaf', 5, 14, () => this.burst(2600, 0.7, 0.018, this.bus(0.7, 0.2, Math.random() - 0.5)));
  }
  walk(phase, wet) { if (!this.ctx) return; const n = Math.floor(phase / Math.PI); if (n === this.stepAt) return; this.stepAt = n; const b = this.bus(0.7, 0.35, n % 2 ? 0.12 : -0.12); this.burst(wet ? 900 : 260 + Math.random() * 90, wet ? 0.16 : 0.09, wet ? 0.10 : 0.16, b, wet ? 'bandpass' : 'lowpass'); this.burst(2400, 0.04, 0.02, b); }
  step() { if (this.ctx) this.burst(240, 0.12, 0.2, this.bus(0.7, 0.5), 'lowpass'); }
  ignite() { if (!this.ctx) return; this.duck(2.5); const b = this.bus(0.6, 0.7); this.burst(700, 0.55, 0.22, b); this.burst(180, 0.9, 0.12, b, 'lowpass'); [1, 2.76, 5.4].forEach((k, i) => this.tone(415 * k, 414 * k, 2.4 / (i + 1), 0.05 / (i + 1), b, 'sine', 0.1)); }
  bloom() { if (!this.ctx) return; this.duck(5); const b = this.bus(0.35, 0.9); [277.2, 349.2, 415.3, 554.4, 831].forEach((f, i) => [1, 2.01, 2.76].forEach((k, j) => this.tone(f * k, f * k * 0.999, 4.5 / (j + 1), 0.07 / (j + 1), b, 'sine', i * 0.26))); }
}
