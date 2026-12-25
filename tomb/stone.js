// Material shading for the tomb: baked light, weathering, damp, moss and caustics on top of standard PBR.
// Also the wind, which moves plants, flames and falling leaves alike, and the cheaper versions of things far from the eye.
import * as THREE from 'three';

function noiseTexture(n = 256) {
  let s = 12345; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = new Float32Array(n * n * 4);
  for (let c = 0; c < 4; c++) for (let o = 0, f = c === 3 ? 32 : 4, a = 0.5; o < 5; o++, f *= 2, a *= 0.55) {
    if (f > n) break;
    const g = Float32Array.from({ length: f * f }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = (x / n) * f, v = (y / n) * f, i = Math.floor(u), j = Math.floor(v); let p = u - i, q = v - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q);
      const G = (a1, b1) => g[(b1 % f) * f + (a1 % f)];
      out[(y * n + x) * 4 + c] += a * ((G(i, j) * (1 - p) + G(i + 1, j) * p) * (1 - q) + (G(i, j + 1) * (1 - p) + G(i + 1, j + 1) * p) * q);
    }
  }
  const b = new Uint8Array(out.length);
  for (let c = 0; c < 4; c++) { let lo = 9, hi = -9; for (let i = c; i < out.length; i += 4) { lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]); } for (let i = c; i < out.length; i += 4) b[i] = ((out[i] - lo) / (hi - lo)) * 255; }
  const t = new THREE.DataTexture(b, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

export const shared = {
  uNoise: { value: noiseTexture() }, uLmA: { value: null }, uLmB: { value: null },
  uScale: { value: new THREE.Vector4(1, 1, 1, 1) },                 // largest baked value: sun bounce, sky, landings, chamber
  uBounce: { value: new THREE.Color() }, uSky: { value: new THREE.Color() },
  uLand: { value: new THREE.Vector3() }, uCham: { value: 0 }, uLamp: { value: new THREE.Color(1, 0.66, 0.37) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunLit: { value: 0 }, uTime: { value: 0 }, uRoot: { value: new THREE.Matrix4() }, uEnvK: { value: 1 },
  uFill: { value: new THREE.Color() },                              // light that has bounced many times and reaches every corner
  uCrown: { value: 1 },                                             // tones the tree down in AR, where it stands in the light of a room
  uUnit: { value: 1 }, uNear: { value: new THREE.Vector2(9, 16) },  // fine surface detail fades out between these distances, in metres
};

// ---------- Wind ----------
// One field for everything: gusts travel along (0.83, 0.56) and die away with depth. The same sums run here and in the shaders.
const smooth = THREE.MathUtils.smoothstep;
export function gust(x, y, z, t) {
  const s = x * 0.83 + z * 0.56, g = 0.5 + 0.5 * Math.sin(s * 0.21 - t * 0.85 + 1.4 * Math.sin(s * 0.06 - t * 0.23)), b = 0.5 + 0.5 * Math.sin(s * 0.47 - t * 1.7 + x * 0.3);
  return (0.16 + 0.60 * g * g + 0.24 * g * b) * (0.10 + 0.90 * smooth(y, -8.5, 0.5));
}
export const GUST = `uniform float uWindT;
  float gust(vec3 p){ float s = dot(p.xz, vec2(0.83, 0.56)), g = 0.5 + 0.5 * sin(s * 0.21 - uWindT * 0.85 + 1.4 * sin(s * 0.06 - uWindT * 0.23)), b = 0.5 + 0.5 * sin(s * 0.47 - uWindT * 1.7 + p.x * 0.3); return (0.16 + 0.60 * g * g + 0.24 * g * b) * mix(0.10, 1.0, smoothstep(-8.5, 0.5, p.y)); }`;
// How far a point of a plant is pushed: crowns lean from the trunk up, vines swing where they hang free of the wall, ferns nod above their roots.
const SWAY = `${GUST}
  vec3 sway(vec3 p, float leafy){
    float g = gust(p); vec3 W = vec3(0.83, 0.0, 0.56), X = vec3(-0.56, 0.0, 0.83), o;
    if (p.y > 0.0) { float h = smoothstep(1.5, 13.0, p.y); o = (W * (0.36 * g - 0.06) + X * 0.05 * sin(uWindT * 0.9 + p.x * 0.15)) * h * h + W * (0.05 * leafy * g * smoothstep(0.02, 0.5, p.y) * (1.0 - h)); }
    else {
      float away = p.z > -30.3 ? 4.0 - abs(p.x) : 5.0 - length(p.xz - vec2(0.0, -34.0)), y = -p.z, k = min(floor(y / 9.12), 2.0), fl = y > 27.36 ? -9.7 : -3.2 * k - 0.2 * min(16.0, (y - k * 9.12) / 0.32);
      float m = smoothstep(0.10, 0.8, away) * smoothstep(0.03, 0.6, p.y - fl) * smoothstep(-0.05, -1.3, p.y);
      o = m * (W * (0.15 * g - 0.03) + X * 0.05 * (0.3 + g) * sin(uWindT * 1.5 + p.x * 1.3 + p.z * 0.9 + p.y * 0.6));
    }
    return o + leafy * 0.010 * (0.2 + g) * sin(uWindT * vec3(5.3, 6.1, 4.7) + vec3(dot(p, vec3(11.0, 7.0, 9.0)), dot(p, vec3(7.0, 13.0, 5.0)), dot(p, vec3(9.0, 5.0, 12.0))));
  }`;

const COMMON = `
  uniform sampler2D uNoise, uLmA, uLmB; uniform vec4 uScale; uniform vec3 uBounce, uSky, uLand, uLamp, uSunDir; uniform float uCham, uSunLit, uTime, uEnvK, uUnit, uCrown; uniform vec3 uFill; uniform vec2 uNear;
  varying vec3 vLp;
  #ifdef VLIGHT
    centroid varying vec4 vLa; centroid varying vec2 vLb;
  #else
    centroid varying vec2 vLm;
  #endif
  vec3 bakedRad;
  vec3 baked(){
    #ifdef VLIGHT
      vec3 a = vLa.rgb; vec3 b = vec3(vLa.a, vLb);
    #else
      vec3 a = texture2D(uLmA, vLm).rgb, b = texture2D(uLmB, vLm).rgb;
    #endif
    vec3 fill = uFill * (0.10 + 0.50 * b.r + 0.30 * max(a.r, a.g));
    a *= a; b *= b;
    float y = -vLp.z;
    vec3 k = vec3(smoothstep(12.5, 10.5, y), smoothstep(10.5, 12.5, y) * smoothstep(22.0, 20.0, y), smoothstep(20.0, 22.0, y));
    vec3 r = a * uScale.x * uBounce + b.r * uScale.y * uSky + uLamp * (b.g * uScale.z * dot(k, uLand) + b.b * uScale.w * uCham);
    return r + fill;
  }`;

/** kind: 'stone' | 'plain' | 'leaf' | 'gold'; sway: moves with the wind; far: the cheap version for distant pieces */
export function weather(mat, { kind = 'stone', vertexLight = false, sway = false, far = false } = {}) {
  mat.defines = { ...mat.defines, ...(vertexLight ? { VLIGHT: '' } : {}) };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform mat4 uRoot; varying vec3 vLp;
      #ifdef VLIGHT
        attribute vec4 _la; attribute vec4 _lb; centroid varying vec4 vLa; centroid varying vec2 vLb;
      #else
        attribute vec2 uv1; centroid varying vec2 vLm;                // centroid: thin edges must not read the light of a neighbouring stone
      #endif`)
      .replace('#include <project_vertex>', `#ifdef USE_INSTANCING
        mat4 toRoot = uRoot * modelMatrix * instanceMatrix;
      #else
        mat4 toRoot = uRoot * modelMatrix;
      #endif
      vLp = (toRoot * vec4(position, 1.0)).xyz;
      ${sway ? `mat3 tr = mat3(toRoot); transformed += (sway(vLp, ${kind === 'leaf' ? '1.0' : '0.0'}) * tr) / dot(tr[0], tr[0]);` : ''}
      #ifdef VLIGHT
        vLa = _la; vLb = _lb.xy;
      #else
        vLm = uv1;
      #endif
      #include <project_vertex>`);
    if (sway) { s.uniforms.uWindT = shared.uTime; s.vertexShader = s.vertexShader.replace('uniform mat4 uRoot;', `uniform mat4 uRoot;\n${SWAY}`); }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 np = vLp.xz * 0.083 + vLp.y * vec2(0.051, 0.097); vec4 nA = texture2D(uNoise, np), nB = vec4(0.5);
        ${far ? 'const float detail = 0.0;' : `float detail = 1.0 - smoothstep(uNear.x, uNear.y, length(vViewPosition) * uUnit); vec2 npx = dFdx(np) * 3.7, npy = dFdy(np) * 3.7;
        if (detail > 0.0) nB = mix(nB, textureGrad(uNoise, np * 3.7 + 0.31, npx, npy), detail);`}
        float wet = 0.0, moss = 0.0;
        ${kind === 'leaf' ? 'diffuseColor.rgb *= mix(vec3(1.0), uCrown * vec3(1.0, 0.93, 0.98), step(0.3, vLp.y));' : ''}
        ${kind === 'stone' ? `
        diffuseColor.rgb *= mix(0.62, 1.16, smoothstep(0.25, 0.75, nA.r * 0.7 + nB.g * 0.3));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.94, 0.98, 1.06), nA.g);
        float upness = normalize(cross(dFdx(vLp), dFdy(vLp))).y;
        wet = smoothstep(-7.6, -9.3, vLp.y + (nA.b - 0.5) * 2.4);
        moss = smoothstep(0.52, 0.92, nB.r * 0.55 + nA.b * 0.45 + max(upness, 0.0) * 0.14 + mix(-0.10, 0.13, smoothstep(1.0, -9.0, vLp.y)));
        moss = max(moss, wet * 0.75 * smoothstep(0.3, 0.6, nB.b));
        vec3 mossC = mix(vec3(0.050, 0.075, 0.018), vec3(0.125, 0.155, 0.040), nB.a);
        diffuseColor.rgb = mix(diffuseColor.rgb, mossC * (0.6 + 1.2 * dot(diffuseColor.rgb, vec3(0.4))) * 1.3, moss * 0.80);
        diffuseColor.rgb *= mix(1.0, 0.55, wet * (1.0 - moss * 0.5));` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ${kind === 'stone' ? 'roughnessFactor = mix(0.86, roughnessFactor, detail); roughnessFactor = mix(roughnessFactor, 0.96, moss * 0.8); roughnessFactor = mix(roughnessFactor, 0.26 + 0.25 * nB.g, wet * (1.0 - moss * 0.7));' : ''}`)
      .replace('#include <normal_fragment_maps>', far ? '' : `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec2 nux = dFdx(vNormalMapUv), nuy = dFdy(vNormalMapUv);
          if (detail > 0.0) { vec3 mapN = textureGrad(normalMap, vNormalMapUv, nux, nuy).xyz * 2.0 - 1.0; mapN.xy *= normalScale * detail; normal = normalize(tbn * mapN); }
        #endif`)
      .replace('#include <lights_fragment_maps>', `
        bakedRad = baked();
        vec3 nW = inverseTransformDirection(normal, viewMatrix), nG = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
        ${kind === 'stone' ? `vec3 dom = normalize(vec3(-sign(vLp.x) * 0.35, 0.85, 0.25)); float df = (0.52 + 0.48 * dot(nW, dom)) / (0.52 + 0.48 * dot(nG, dom) + 0.02); bakedRad *= clamp(df, 0.35, 1.9);
        float low = smoothstep(-6.2, -9.6, vLp.y) * smoothstep(-26.0, -28.0, vLp.z);
        if (low * uSunLit * detail > 0.01) { vec2 cp = vLp.xz * 0.34 + vLp.y * vec2(0.21, -0.17); float c1 = texture2D(uNoise, cp + uTime * vec2(0.011, 0.007)).r, c2 = texture2D(uNoise, cp * 1.31 - uTime * vec2(0.008, 0.012)).g; float ca = detail * pow(clamp(1.0 - abs(c1 - c2) * 4.2, 0.0, 1.0), 7.0); bakedRad += uBounce * ca * low * uSunLit * (0.35 + 0.65 * (1.0 - abs(nG.y))) * 0.075; }` : ''}
        ${kind === 'leaf' ? 'bakedRad *= vec3(0.70, 0.62, 0.34);' : ''}
        irradiance += bakedRad * PI;
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
          float occ = clamp(dot(bakedRad, vec3(0.6, 0.9, 0.5)) * 1.2, ${kind === 'plain' || kind === 'gold' ? '0.40' : '0.02'}, 1.3);
          float shine = ${kind === 'stone' ? 'max(detail, wet)' : '1.0'};
          if (shine > 0.02) radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * occ * shine * ${kind === 'plain' || kind === 'gold' ? '(0.45 + 0.55 * uEnvK)' : 'uEnvK'};
        #endif`);
    if (kind === 'gold') {                                  // petals: darker where they overlap, glow gathers in the heart
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `
        vec2 pq = vLp.xz - vec2(0.0, -34.0); float rd = length(pq), hh = vLp.y + 8.42;
        float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float rib = 0.5 + 0.5 * sin(atan(pq.y, pq.x) * 96.0); rib = mix(1.0, 0.82 + 0.18 * rib, smoothstep(0.08, 0.2, rd));
        float heart = exp(-rd * 6.5), tip = smoothstep(0.24, 0.42, rd);
        diffuseColor.rgb *= rib * mix(0.42, 1.12, smoothstep(0.05, 0.40, rd)) * mix(vec3(1.0, 0.80, 0.62), vec3(1.0), tip);
        totalEmissiveRadiance *= rib * (0.10 + 5.2 * heart + 0.55 * pow(1.0 - facing, 2.5) + 0.35 * tip);`);
    }
    if (kind === 'leaf') {                                  // light glowing through thin leaves
      s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.25, 1.45, 0.45) * directionalLights[0].color * max(0.0, -dot(geometryNormal, directionalLights[0].direction)) * 0.22 * leafShadow;
        #endif`).replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        float leafShadow = 1.0;
        #if NUM_DIR_LIGHT_SHADOWS > 0
          leafShadow = clamp(directLight.color.g / max(directionalLights[0].color.g, 1e-4), 0.0, 1.0);
        #endif`);
    }
  };
  mat.customProgramCacheKey = () => `${kind}${vertexLight}${sway}${far}`;
  return mat;
}

/** The same stone for pieces far from the eye: no fine normals, no roughness map, no small noise. */
export function farStone(mat, options) {
  const m = mat.clone(); Object.assign(m, { normalMap: null, roughnessMap: null });
  return weather(m, { ...options, far: true });
}

// ---------- Detail by distance ----------
const share = (g, index) => { const n = new THREE.BufferGeometry(); for (const k in g.attributes) n.setAttribute(k, g.attributes[k]); n.setIndex(new THREE.BufferAttribute(g.attributes.position.count < 65536 ? Uint16Array.from(index) : Uint32Array.from(index), 1)); return n; };
/** Fewer, larger leaves that cover the same area: keeps one in `every`, grown around its own middle. */
export function thinLeaves(g, every, grow, index = g.index.array) {
  const keep = [], P = g.attributes.position; let own = new Set(), n = -1;
  for (let i = 0; i < index.length; i += 3) { const a = index[i], b = index[i + 1], c = index[i + 2]; if (!own.has(a) && !own.has(b) && !own.has(c)) { own = new Set(); n++; if (n % every === 0) keep.push([]); } own.add(a).add(b).add(c); if (n % every === 0) keep.at(-1).push(a, b, c); }
  const ids = [], map = new Map(), ix = [], mid = [], owner = [];
  keep.forEach((tri, k) => { const m = [0, 0, 0]; let c = 0; for (const v of tri) { if (!map.has(v)) { map.set(v, ids.length); ids.push(v); owner.push(k); m[0] += P.getX(v); m[1] += P.getY(v); m[2] += P.getZ(v); c++; } ix.push(map.get(v)); } mid.push(m.map((x) => x / Math.max(c, 1))); });
  const o = new THREE.BufferGeometry();
  for (const k in g.attributes) { const a = g.attributes[k], s = a.itemSize, src = a.isInterleavedBufferAttribute ? a.data.array : a.array, b = new THREE.BufferAttribute(new src.constructor(ids.length * s), s, a.normalized); ids.forEach((v, i) => { for (let q = 0; q < s; q++) { let x = a.getComponent(v, q); if (k === 'position') { x = mid[owner[i]][q] + (x - mid[owner[i]][q]) * grow; if (a.normalized) x = Math.max(-1, Math.min(1, x)); } b.setComponent(i, q, x); } }); o.setAttribute(k, b); }
  o.setIndex(ix); return o;
}

/** Keeps every piece of the scene in the version its distance calls for. Pieces are small enough to be skipped when out of view. */
export class Detail {
  constructor() { this.items = []; }
  /** lists: triangle lists from fine to coarse that share the vertices of `mesh`. coarse: a far version with its own vertices and material.
      cell: names the section a point belongs to. leaves: thin them out instead. */
  add(mesh, { lists = [], coarse = null, cell = () => 0, far = null, at = [7, 16], leaves = null } = {}) {
    const g = mesh.geometry, P = g.attributes.position, xyz = new Float32Array(P.count * 3), v = new THREE.Vector3(), out = []; mesh.updateWorldMatrix(true, false);
    for (let i = 0; i < P.count; i++) v.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld).toArray(xyz, i * 3);
    const parts = new Map(), ends = new Map(); if (coarse) { const Q = coarse.mesh.geometry.attributes.position, I = coarse.mesh.geometry.index.array; coarse.mesh.updateWorldMatrix(true, false); for (let i = 0; i < I.length; i += 3) { v.fromBufferAttribute(Q, I[i]).applyMatrix4(coarse.mesh.matrixWorld); const k = cell(v.x, v.y, v.z); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(I[i], I[i + 1], I[i + 2]); } }
    [g.index.array, ...lists].forEach((ix, l, all) => { for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, key = cell(xyz[a], xyz[a + 1], xyz[a + 2]); let p = parts.get(key); if (!p) parts.set(key, p = all.map(() => [])); p[l].push(ix[i], ix[i + 1], ix[i + 2]); } });
    for (const [key, p] of parts) {
      const m = mesh.clone(), box = new THREE.Box3(), local = new THREE.Box3(), geos = p.filter((l) => l.length);
      for (const i of p[0]) { box.expandByPoint(v.fromArray(xyz, i * 3)); local.expandByPoint(v.fromBufferAttribute(P, i)); }
      const sphere = local.getBoundingSphere(new THREE.Sphere()), ready = geos.map((ix) => share(g, ix)); if (leaves) for (const [every, grow] of leaves) ready.push(thinLeaves(g, every, grow, p[0]));
      for (const q of ready) { q.boundingBox = local; q.boundingSphere = sphere; }
      m.geometry = ready[0]; m.matrixAutoUpdate = false; m.userData = { cell: key }; mesh.parent.add(m); out.push(m);
      let end = null; if (ends.has(key)) { const q = share(coarse.mesh.geometry, ends.get(key)); q.computeBoundingSphere(); end = { g: q, mat: coarse.material, M: coarse.mesh.matrixWorld.clone().premultiply(mesh.parent.matrixWorld.clone().invert()) }; }
      this.items.push({ m, geos: ready, end, M: m.matrix.clone(), near: mesh.material, far: far ?? mesh.material, box, at, l: 0, cheap: false });
    }
    mesh.removeFromParent(); return out;
  }
  #set(i, l, cheap) {
    const end = l === 2 && i.end; if (i.end && Boolean(end) !== i.gone) { i.gone = Boolean(end); i.m.matrix.copy(end ? i.end.M : i.M); i.m.matrixWorldNeedsUpdate = true; i.m.matrixWorld.multiplyMatrices(i.m.parent.matrixWorld, i.m.matrix); }
    if (end) { i.m.geometry = end.g; i.m.material = end.mat; return; }
    i.m.geometry = i.geos[Math.min(l, i.geos.length - 1)]; i.m.material = cheap ? i.far : i.near; }
  /** eye: position in the tomb's own metres. k below 1 brings the coarse versions closer, for phones. most: the coarsest version allowed. */
  update(eye, k = 1, most = 2) {
    const f = shared.uNear.value.y;
    for (const i of this.items) { const d = i.box.distanceToPoint(eye), [a, b] = i.at; let l = d < a * k ? 0 : d < b * k ? 1 : 2; if (l < i.l && d > (i.l === 1 ? a : b) * k * 0.9) l = i.l; i.l = l; i.cheap = d > f; this.#set(i, Math.min(l, most), i.cheap); }
  }
  /** The picture in the water can be coarser than the thing itself. */
  mirror(on) { for (const i of this.items) this.#set(i, on ? (i.box.min.z < -26 ? Math.max(1, i.l) : 2) : i.l, on || i.cheap); }
}
