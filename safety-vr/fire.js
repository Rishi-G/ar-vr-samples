// Fire, smoke and extinguisher spray, drawn from a simulated flame and a simulated puff.
import * as THREE from 'three';

export const FRAMES = 72, COLS = 12, ROWS = 6;
/** Shared by the flames themselves and by every shiny surface that reflects them. */
export const F = {
  uFlame: { value: null }, uTime: { value: 0 }, uZone: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },   // x, base height, z, strength
  uWide: { value: 0.98 }, uGain: { value: 1 },
};
export const FLAME = `
  uniform sampler2D uFlame; uniform float uTime, uWide, uGain; uniform vec4 uZone[3];
  vec3 cellTex(float f, vec2 q, float lod){ f = mod(f, ${FRAMES}.0); vec2 c = vec2(mod(f, ${COLS}.0), floor(f / ${COLS}.0)); q = clamp(q, 0.006 * exp2(lod), 1.0 - 0.006 * exp2(lod)); return textureLod(uFlame, (c + vec2(q.x, 1.0 - q.y)) / vec2(${COLS}.0, ${ROWS}.0), lod).rgb; }
  // q: 0 to 1 across one flame. s: how alive it is. Returns glowing colour and cover.
  vec4 flameAt(vec2 q, float s, float ph, float lod){
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || s < 0.01) return vec4(0.0);
    float f = uTime * 27.0 + ph, i = floor(f); vec3 t = mix(cellTex(i, q, lod), cellTex(i + 1.0, q, lod), f - i);
    float e = -log(max(1.0 - t.r * 0.985, 0.015)) * 2.2, h = t.g * 1.25; float cut = (1.0 - s) * 1.15; e *= smoothstep(cut * 0.55, cut * 0.55 + 0.30, h) * smoothstep(0.0, 0.13, q.y) * (0.35 + 0.65 * s);
    float edge = smoothstep(0.0, 0.14, q.x) * smoothstep(1.0, 0.86, q.x) * smoothstep(1.0, 0.78, q.y); e *= edge;
    vec3 c = mix(vec3(1.0, 0.115, 0.012), vec3(1.0, 0.40, 0.085), smoothstep(0.25, 0.70, h)); c = mix(c, vec3(1.0, 0.62, 0.22), smoothstep(0.70, 1.20, h));
    float hot = 1.0 - exp(-e * 0.62); return vec4(c * (hot * 1.15 + e * 0.27) * uGain, clamp(hot * 0.55 + t.b * 0.55 * s * edge * smoothstep(0.0, 0.2, q.y), 0.0, 1.0));
  }`;
/** Reflected fire for floors and metal: follow the mirror ray to the wall of flame. */
export const REFLECT = `${FLAME}
  vec3 fireMirror(vec3 p, vec3 r, float rough){ vec3 sum = vec3(0.0);
    for (int k = 0; k < 3; k++) { vec4 z = uZone[k]; if (z.w < 0.02) continue; float t = (z.z - p.z) / (r.z == 0.0 ? 1e-4 : r.z); if (t < 0.02) continue; vec3 h = p + r * t; float wide = uWide * (1.0 + rough * t * 0.5), tall = uWide * 1.8; vec2 q = vec2((h.x - z.x) / wide + 0.5, (h.y - z.y) / tall); sum += flameAt(q, z.w, float(k) * 23.0, clamp(1.0 + rough * 9.0 * min(t, 2.5), 0.0, 4.5)).rgb; }
    return sum; }`;

const over = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

/** Two curtains of flame for each of the three zones. They turn on their foot to face the viewer. */
export class Flames extends THREE.Mesh {
  constructor(depth = 0.13) {
    const q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.attributes = { position: q.attributes.position, uv: q.attributes.uv }; g.instanceCount = 6;
    g.setAttribute('slot', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 1, 0, 2, 0, 0, 1, 1, 1, 2, 1]), 2));
    super(g, new THREE.ShaderMaterial({ ...over, side: THREE.DoubleSide, uniforms: { ...F, uDepth: { value: depth } }, defines: {},
      vertexShader: `attribute vec2 slot; uniform vec4 uZone[3]; uniform float uWide, uDepth, uTime; varying vec2 vQ; varying float vS, vP;
        void main(){ int k = int(slot.x + 0.5); vec4 z = k == 0 ? uZone[0] : k == 1 ? uZone[1] : uZone[2]; vec3 foot = z.xyz + vec3(slot.y * (slot.x - 1.0) * 0.06 + slot.y * 0.09, 0.0, slot.y * uDepth);
          vec4 f = modelViewMatrix * vec4(foot, 1.0); vec3 up = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), right = normalize(cross(up, -normalize(f.xyz))); float sc = length((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
          float m = slot.y > 0.5 ? 0.74 : 1.0; float flip = mod(slot.x + slot.y, 2.0) < 0.5 ? 1.0 : -1.0; vS = z.w; vP = slot.x * 23.0 + slot.y * 37.0; vQ = vec2(0.5 + position.x * flip, uv.y);
          f.xyz += (right * position.x * uWide + up * position.y * uWide * 1.8) * m * (0.55 + 0.45 * z.w) * sc; gl_Position = projectionMatrix * f; }`,
      fragmentShader: `${FLAME} varying vec2 vQ; varying float vS, vP; void main(){ gl_FragColor = flameAt(vQ, vS, vP, max(0.0, log2(max(length(dFdx(vQ) * vec2(160.0, 288.0)), length(dFdy(vQ) * vec2(160.0, 288.0)))))); if (max(gl_FragColor.r, gl_FragColor.a) < 0.004) discard;
        #ifdef TONE_MAPPING
          float A = clamp(1.0 - exp(-1.9 * max(gl_FragColor.r, 0.0)), 0.0, 1.0); A = max(A, gl_FragColor.a * 0.6); vec3 k = gl_FragColor.rgb / max(A, 0.02);
          gl_FragColor = vec4(linearToOutputTexel(vec4(toneMapping(k), 1.0)).rgb * A, A * 0.92);
        #endif
      }` }));
    this.frustumCulled = false; this.renderOrder = 3;
  }
}

/** Lit puffs of smoke, powder or cold gas. */
export class Sprites extends THREE.Mesh {
  constructor(n, map) {
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.attributes = { position: q.attributes.position, uv: q.attributes.uv }; g.instanceCount = n;
    g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); g.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); g.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2));
    super(g, new THREE.ShaderMaterial({ ...over, uniforms: { map: { value: map }, glow: { value: new THREE.Color(0, 0, 0) }, glowAt: { value: new THREE.Vector3() } },
      vertexShader: `attribute vec4 at, tint; attribute vec2 look; varying vec2 vU; varying vec4 vT; varying float vF, vD; uniform vec3 glowAt;
        void main(){ vT = tint; vF = look.y; vec4 p = modelViewMatrix * vec4(at.xyz, 1.0); float c = cos(look.x), s = sin(look.x); float sc = length((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz); p.xy += mat2(c, s, -s, c) * position.xy * at.w * sc; vU = uv; vec3 d = at.xyz - glowAt; vD = 1.0 / (0.35 + dot(d, d)); gl_Position = projectionMatrix * p; if (tint.a < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 glow; varying vec2 vU; varying vec4 vT; varying float vF, vD; vec2 tile(float f){ return (vec2(mod(f, 4.0), floor(f / 4.0)) + vec2(vU.x, 1.0 - vU.y)) / 4.0; }
        void main(){ float f = clamp(vF, 0.0, 14.99), i = floor(f); vec3 t = mix(texture2D(map, tile(i)).rgb, texture2D(map, tile(i + 1.0)).rgb, f - i); float a = t.g * vT.a, l = t.r / max(t.g, 0.04); gl_FragColor = vec4((vT.rgb * l + glow * vD * (1.25 - 0.5 * l)) * a, a);
        #ifdef TONE_MAPPING
          gl_FragColor.rgb = linearToOutputTexel(vec4(toneMapping(gl_FragColor.rgb / max(a, 0.001)), 1.0)).rgb * a;
        #endif
      }` }));
    this.frustumCulled = false; this.n = n;
  }
  put(i, p, size, r, g, b, a, turn, frame) { const q = this.geometry.attributes; q.at.setXYZW(i, p.x, p.y, p.z, size); q.tint.setXYZW(i, r, g, b, a); q.look.setXY(i, turn, frame); }
  commit() { const q = this.geometry.attributes; q.at.needsUpdate = q.tint.needsUpdate = q.look.needsUpdate = true; }
}

/** Glowing flecks carried up by the heat. */
export class Embers extends THREE.Points {
  constructor(n = 46) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('seed', new THREE.BufferAttribute(Float32Array.from({ length: n }, () => Math.random()), 1));
    super(g, new THREE.ShaderMaterial({ ...over, uniforms: { uTime: F.uTime, uZone: F.uZone, uPx: { value: 900 } },
      vertexShader: `attribute float seed; uniform float uTime, uPx; uniform vec4 uZone[3]; varying float vL; float h(float n){ return fract(sin(n * 91.7) * 43758.5); }
        void main(){ int k = int(floor(h(seed) * 2.999)); vec4 z = k == 0 ? uZone[0] : k == 1 ? uZone[1] : uZone[2]; float life = 1.1 + h(seed + 1.0) * 1.7, t = uTime / life + h(seed + 2.0), n = floor(t), a = t - n; float r = h(seed + n * 0.37);
          vec3 p = z.xyz + vec3((r - 0.5) * 0.7 + sin(a * 7.0 + r * 30.0) * 0.10 * a, 0.35 + a * (1.0 + 1.1 * h(r)), 0.05 + a * 0.5 * h(r + 3.0) + cos(a * 6.0 + r * 9.0) * 0.06); vL = (1.0 - a) * step(h(r + 5.0), z.w * 1.05) * (0.4 + 0.6 * fract(sin(uTime * 30.0 + seed * 50.0) * 7.0));
          vec4 m = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = clamp(uPx * 0.0075 / -m.z, 1.0, 7.0); if (vL < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `varying float vL; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.34, 0.07) * 5.0 * vL * smoothstep(1.0, 0.1, d), 0.0); }` }));
    this.frustumCulled = false; this.renderOrder = 4;
  }
}
