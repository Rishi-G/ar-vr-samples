// A small film-style camera for WebGL: volumetric sunlight, depth of field, bloom, colour grade.
// Used when the page is on a flat screen. In a headset or phone AR the scene is drawn directly.
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const quadGeo = new THREE.BufferGeometry()
  .setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  .setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const pass = (uniforms, fragmentShader, extra = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...extra });
const rt = (o = {}) => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });
const DEPTH = `uniform float near; uniform float far; float viewZ(float d){ return (near * far) / (far - d * (far - near)); }`;

export class Cine {
  constructor(renderer, { quality = 1 } = {}) {
    this.r = renderer;
    this.quality = quality;
    this.settings = {
      exposure: 1, bloom: 0.06, threshold: 1.0, focus: 8, aperture: 0, vignette: 0.32, grain: 0.018, letterbox: 0, fade: 0,
      shadowTint: new THREE.Vector3(0.93, 1.0, 1.07), lightTint: new THREE.Vector3(1.05, 1.0, 0.94), contrast: 1.06, saturation: 1.04,
      fogDensity: 0.02, sunScatter: 1, ambientScatter: new THREE.Color(0.05, 0.06, 0.07), scatterTop: 6,
    };
    this.scene = rt({ depthBuffer: true, samples: quality > 0.6 ? 4 : 2 });
    this.scene.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
    this.vol = rt(); this.volB = rt(); this.dof = rt();
    this.mips = Array.from({ length: 6 }, () => rt());
    this.ups = Array.from({ length: 5 }, () => rt());
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(quadGeo); this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad);
    const steps = quality > 0.6 ? 36 : 16;

    this.mVol = pass({
      tDepth: { value: this.scene.depthTexture }, tSun: { value: null }, sunVP: { value: new THREE.Matrix4() }, invVP: { value: new THREE.Matrix4() },
      eye: { value: new THREE.Vector3() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, amb: { value: new THREE.Color() },
      density: { value: 0.02 }, top: { value: 6 }, time: { value: 0 }, hasSun: { value: 0 }, maxDist: { value: 60 },
      lampN: { value: 0 }, lampP: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) }, lampC: { value: Array.from({ length: 8 }, () => new THREE.Color()) },
    }, `varying vec2 vUv; uniform sampler2D tDepth, tSun; uniform mat4 sunVP, invVP; uniform vec3 eye, sunDir, sunCol, amb; uniform float density, top, time, hasSun, maxDist;
      uniform int lampN; uniform vec3 lampP[8]; uniform vec3 lampC[8];
      float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        float d = texture2D(tDepth, vUv).r;
        vec4 w = invVP * vec4(vec3(vUv, d) * 2.0 - 1.0, 1.0); vec3 end = w.xyz / w.w; vec3 dir = end - eye; float len = length(dir); dir /= len; len = min(len, maxDist);
        float g = 0.55, c = dot(dir, sunDir); float ph = 0.35 + 0.65 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.5;
        float dt = len / ${steps}.0, t = dt * ign(gl_FragCoord.xy); vec3 sum = vec3(0.0); float trans = 1.0;
        for (int i = 0; i < ${steps}; i++) {
          vec3 p = eye + dir * t;
          float dens = density * smoothstep(top + 3.0, top - 2.0, p.y) * (0.55 + 0.9 * vn(p * 0.55 + vec3(time * 0.05, -time * 0.03, time * 0.04)));
          float lit = 0.0;
          if (hasSun > 0.5) { vec4 s = sunVP * vec4(p, 1.0); vec3 q = s.xyz * 0.5 + 0.5; lit = (any(lessThan(q.xy, vec2(0.0))) || any(greaterThan(q.xy, vec2(1.0)))) ? 1.0 : step(q.z - 0.0012, texture2D(tSun, q.xy).r); }
          vec3 L = sunCol * lit * ph + amb;
          for (int k = 0; k < 8; k++) { if (k >= lampN) break; vec3 v = lampP[k] - p; L += lampC[k] / (0.35 + dot(v, v)); }
          float a = 1.0 - exp(-dens * dt); sum += trans * a * L; trans *= 1.0 - a; t += dt;
        }
        gl_FragColor = vec4(sum, trans);
      }`);
    this.mBlur = pass({ t: { value: null }, tDepth: { value: this.scene.depthTexture }, px: { value: new THREE.Vector2() }, near: { value: 0.1 }, far: { value: 100 } },
      `varying vec2 vUv; uniform sampler2D t, tDepth; uniform vec2 px; ${DEPTH}
      void main(){ float z0 = viewZ(texture2D(tDepth, vUv).r); vec4 s = vec4(0.0); float w = 0.0;
        for (int i = -4; i <= 4; i++) { vec2 u = vUv + px * float(i); float z = viewZ(texture2D(tDepth, u).r); float k = exp(-float(i * i) * 0.09) / (1.0 + abs(z - z0) * 6.0 / (1.0 + z0 * 0.2)); s += texture2D(t, u) * k; w += k; }
        gl_FragColor = s / w; }`);
    // Bright parts spread softly over several sizes.
    this.mDown = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 }, th: { value: 1 }, tVol: { value: null } },
      `varying vec2 vUv; uniform sampler2D t, tVol; uniform vec2 px; uniform float first, th;
      vec3 g(vec2 o){ vec3 c = texture2D(t, vUv + o * px).rgb; if (first > 0.5) { vec4 v = texture2D(tVol, vUv + o * px); c = clamp(c * v.a + v.rgb, 0.0, 60.0); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(th * 0.6, th * 1.6, l); c /= 1.0 + 0.12 * l; } return c; }
      void main(){ vec3 a = g(vec2(0.0)) * 0.25 + (g(vec2(1.0)) + g(vec2(-1.0)) + g(vec2(1.0, -1.0)) + g(vec2(-1.0, 1.0))) * 0.125 + (g(vec2(2.0, 0.0)) + g(vec2(-2.0, 0.0)) + g(vec2(0.0, 2.0)) + g(vec2(0.0, -2.0))) * 0.0625; gl_FragColor = vec4(a, 1.0); }`);
    this.mUp = pass({ t: { value: null }, t2: { value: null }, px: { value: new THREE.Vector2() } },
      `varying vec2 vUv; uniform sampler2D t, t2; uniform vec2 px; void main(){ vec3 s = vec3(0.0); for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture2D(t, vUv + vec2(x, y) * px).rgb * (2.0 - abs(float(x))) * (2.0 - abs(float(y))); gl_FragColor = vec4(s / 16.0 + texture2D(t2, vUv).rgb, 1.0); }`);
    // Depth of field: a spiral of samples sized by how far each pixel is from focus.
    this.mDof = pass({ t: { value: null }, tVol: { value: null }, tDepth: { value: this.scene.depthTexture }, near: { value: 0.1 }, far: { value: 100 }, focus: { value: 8 }, ap: { value: 0 }, asp: { value: 1 } },
      `varying vec2 vUv; uniform sampler2D t, tVol, tDepth; uniform float focus, ap, asp; ${DEPTH}
      float coc(float z){ return clamp(ap * abs(1.0 / focus - 1.0 / z), 0.0, 0.020); }
      vec3 col(vec2 u){ vec4 v = texture2D(tVol, u); return clamp(texture2D(t, u).rgb * v.a + v.rgb, 0.0, 60.0); }
      float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main(){ float z = viewZ(texture2D(tDepth, vUv).r), c0 = coc(z); vec3 s = col(vUv); float w = 1.0;
        if (ap > 0.0001) { float rot = ign(gl_FragCoord.xy) * 6.2832; for (int i = 1; i < ${quality > 0.6 ? 44 : 20}; i++) { float r = sqrt(float(i) / ${quality > 0.6 ? 44 : 20}.0), a = float(i) * 2.39996 + rot; vec2 o = vec2(cos(a), sin(a)) * r * 0.020; vec2 u = vUv + o * vec2(1.0 / asp, 1.0);
          float zi = viewZ(texture2D(tDepth, u).r), ci = coc(zi); if (zi > z) ci = min(ci, c0 * 2.0); float k = smoothstep(r * 0.020 - 0.0012, r * 0.020 + 0.0012, max(ci, 0.0)); vec3 q = min(col(u), vec3(12.0)); s += q * k; w += k; } }
        gl_FragColor = vec4(s / w, 1.0); }`);
    this.mFinal = pass({
      t: { value: null }, tBloom: { value: null }, time: { value: 0 }, exposure: { value: 1 }, bloom: { value: 0.1 }, vig: { value: 0.3 }, grain: { value: 0.03 }, box: { value: 0 }, fade: { value: 0 }, asp: { value: 1 },
      sh: { value: this.settings.shadowTint }, hi: { value: this.settings.lightTint }, con: { value: 1 }, sat: { value: 1 },
    }, `varying vec2 vUv; uniform sampler2D t, tBloom; uniform float time, exposure, bloom, vig, grain, box, fade, asp, con, sat; uniform vec3 sh, hi;
      vec3 aces(vec3 v){ v = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777) * v; vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return clamp(mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602) * (a / b), 0.0, 1.0); }
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
      void main(){ vec2 q = vUv - 0.5; float r2 = dot(q * vec2(asp * 0.75, 1.0), q * vec2(asp * 0.75, 1.0)); vec2 ca = q * r2 * 0.0012;
        vec3 c = vec3(texture2D(t, vUv + ca).r, texture2D(t, vUv).g, texture2D(t, vUv - ca).b);
        c = mix(c, texture2D(tBloom, vUv).rgb, 0.0) + texture2D(tBloom, vUv).rgb * bloom; c *= exposure * (1.0 - vig * smoothstep(0.05, 0.75, r2) * 1.4);
        c = aces(c * 1.35); float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c *= mix(sh, hi, smoothstep(0.05, 0.75, l)); c = mix(vec3(l), c, sat); c = clamp((c - 0.18) * con + 0.18, 0.0, 1.0);
        c = mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(0.0031308, c)); c += (h(gl_FragCoord.xy) - 0.5) * grain * (1.0 - l * 0.6);
        float bar = step(abs(q.y), 0.5 - box); gl_FragColor = vec4(c * bar * (1.0 - fade), 1.0); }`);
  }

  /** Depth seen from the sun, drawn once, so light shafts are cut by the real geometry. */
  bakeSun(scene, dir, centre, radius, size = 2048, hide = []) {
    const cam = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 1, radius * 4);
    cam.position.copy(centre).addScaledVector(dir, radius * 2); cam.up.set(0, 0, 1); cam.lookAt(centre); cam.updateMatrixWorld();
    this.sun ??= new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType) });
    const keep = scene.overrideMaterial, was = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    scene.overrideMaterial = this.depthOnly ??= new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const auto = this.r.shadowMap.autoUpdate; this.r.shadowMap.autoUpdate = false;
    this.r.setRenderTarget(this.sun); this.r.clear(); this.r.render(scene, cam); this.r.setRenderTarget(null);
    this.r.shadowMap.autoUpdate = auto; scene.overrideMaterial = keep; hide.forEach((o, i) => { o.visible = was[i]; });
    const u = this.mVol.uniforms; u.tSun.value = this.sun.depthTexture; u.sunVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.sunDir.value.copy(dir); u.hasSun.value = 1;
  }

  // Prepares every material in the background, so the first picture does not freeze the graphics chip.
  async warm(scene, camera, most = 12000) {
    const was = this.r.getRenderTarget(); this.r.setRenderTarget(this.scene);
    const ready = this.r.compileAsync(scene, camera).catch(() => {}); this.r.setRenderTarget(was);
    await Promise.race([ready, new Promise((f) => setTimeout(f, most))]);
  }
  setSize(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.scene.setSize(w, h); this.dof.setSize(w, h);
    this.vol.setSize(w >> 1, h >> 1); this.volB.setSize(w >> 1, h >> 1);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.ups.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }
  #run(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.quadScene, this.cam); }

  render(scene, camera, time) {
    const s = this.settings, r = this.r, size = r.getDrawingBufferSize(new THREE.Vector2());
    this.setSize(size.x, size.y);
    const auto = r.autoClear; r.autoClear = true;
    r.setRenderTarget(this.scene); r.render(scene, camera);
    const nf = (u) => { u.near.value = camera.near; u.far.value = camera.far; };
    let u = this.mVol.uniforms;
    u.invVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert(); u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    u.density.value = s.fogDensity; u.top.value = s.scatterTop; u.amb.value.copy(s.ambientScatter); u.time.value = time; u.maxDist.value = s.maxDist ?? 60;
    this.#run(this.mVol, this.vol);
    u = this.mBlur.uniforms; nf(u); u.t.value = this.vol.texture; u.px.value.set(1.5 / this.vol.width, 0); this.#run(this.mBlur, this.volB);
    u.t.value = this.volB.texture; u.px.value.set(0, 1.5 / this.vol.height); this.#run(this.mBlur, this.vol);
    u = this.mDown.uniforms; u.tVol.value = this.vol.texture; u.th.value = s.threshold;
    this.mips.forEach((m, i) => { const src = i ? this.mips[i - 1] : this.scene; u.first.value = i ? 0 : 1; u.t.value = src.texture; u.px.value.set(1 / src.width, 1 / src.height); this.#run(this.mDown, m); });
    u = this.mUp.uniforms;
    for (let i = 4; i >= 0; i--) { const src = i === 4 ? this.mips[5] : this.ups[i + 1]; u.t.value = src.texture; u.t2.value = this.mips[i].texture; u.px.value.set(1 / src.width, 1 / src.height); this.#run(this.mUp, this.ups[i]); }
    u = this.mDof.uniforms; nf(u); u.t.value = this.scene.texture; u.tVol.value = this.vol.texture; u.focus.value = s.focus; u.ap.value = s.aperture; u.asp.value = this.w / this.h; this.#run(this.mDof, this.dof);
    u = this.mFinal.uniforms; u.t.value = this.dof.texture; u.tBloom.value = this.ups[0].texture; u.time.value = time % 10; u.exposure.value = s.exposure; u.bloom.value = s.bloom; u.vig.value = s.vignette; u.grain.value = s.grain; u.box.value = s.letterbox; u.fade.value = s.fade; u.asp.value = this.w / this.h; u.con.value = s.contrast; u.sat.value = s.saturation;
    this.#run(this.mFinal, null);
    r.autoClear = auto;
  }
}

/** First-person movement: keys, mouse or touch to look, thumb stick on phones. */
export class Walker {
  constructor(canvas, { speed = 2.2, eye = 1.65, ground = () => 0, block = (p) => p } = {}) {
    Object.assign(this, { speed, eye, ground, block, yaw: 0, pitch: 0, pos: new THREE.Vector3(), enabled: false, keys: new Set(), stick: null, look: null, move: new THREE.Vector2(), bob: 0, y: null });
    const kd = (e) => { if (!this.enabled || e.target.closest?.('input,button,a')) { if (e.key.startsWith?.('Arrow') && e.target.matches?.('input')) return; } this.keys.add(e.code); if (this.enabled && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && !e.target.matches?.('input,button')) e.preventDefault(); };
    addEventListener('keydown', kd); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      const touch = e.pointerType !== 'mouse';
      if (touch && e.clientX < innerWidth * 0.42 && !this.stick) { this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; this.onStick?.(this.stick); } else if (!this.look) this.look = { id: e.pointerId, x: e.clientX, y: e.clientY, d: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.stick?.id === e.pointerId) { const s = this.stick, m = 56, dx = e.clientX - s.x, dy = e.clientY - s.y, l = Math.max(1, Math.hypot(dx, dy) / m); s.dx = dx / m / l; s.dy = dy / m / l; this.onStick?.(s); }
      if (this.look?.id === e.pointerId) { const k = e.pointerType === 'mouse' ? 0.0028 : 0.0052; const dx = e.clientX - this.look.x, dy = e.clientY - this.look.y; this.look.d += Math.abs(dx) + Math.abs(dy); this.yaw += dx * k; this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -1.35, 1.35); this.look.x = e.clientX; this.look.y = e.clientY; }
    });
    const up = (e) => { if (this.stick?.id === e.pointerId) { this.stick = null; this.onStick?.(null); } if (this.look?.id === e.pointerId) { if (this.look.d < 6) this.onTap?.(e); this.look = null; } };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  }
  place(x, z, yaw = 0, pitch = 0) { this.pos.set(x, 0, z); this.yaw = yaw; this.pitch = pitch; this.y = this.ground(x, z); }
  update(dt, camera) {
    const k = this.keys, on = (...c) => c.some((x) => k.has(x));
    let f = (on('KeyW', 'ArrowUp') ? 1 : 0) - (on('KeyS', 'ArrowDown') ? 1 : 0) - (this.stick?.dy ?? 0), r = (on('KeyD') ? 1 : 0) - (on('KeyA') ? 1 : 0) + (this.stick?.dx ?? 0);
    const turn = (on('ArrowRight', 'KeyE') ? 1 : 0) - (on('ArrowLeft', 'KeyQ') ? 1 : 0); this.yaw -= turn * dt * 1.6;
    const l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; }
    const sp = this.speed * (on('ShiftLeft', 'ShiftRight') ? 1.9 : 1), a = 1 - Math.exp(-dt * 9);
    this.move.x += (r * sp - this.move.x) * a; this.move.y += (f * sp - this.move.y) * a;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), next = this.pos.clone();
    next.x += (this.move.x * c - this.move.y * s) * dt; next.z += (-this.move.x * s - this.move.y * c) * dt;
    this.pos.copy(this.block(next, this.pos));
    const g = this.ground(this.pos.x, this.pos.z); this.y = this.y === null ? g : this.y + (g - this.y) * (1 - Math.exp(-dt * 11));
    const v = this.move.length(); this.bob += v * dt * 4.1;
    camera.position.set(this.pos.x, this.y + this.eye + Math.sin(this.bob) * 0.022 * Math.min(1, v), this.pos.z);
    camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob * 0.5) * 0.0025 * Math.min(1, v), 'YXZ');
    this.moving = v;
  }
}
