// Material shading for the tomb: baked light, weathering, damp, moss and caustics on top of standard PBR.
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
  uLand: { value: new THREE.Vector3() }, uCham: { value: 0 }, uLamp: { value: new THREE.Color(1, 0.60, 0.30) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunLit: { value: 0 }, uTime: { value: 0 }, uRoot: { value: new THREE.Matrix4() }, uEnvK: { value: 1 },
};

const COMMON = `
  uniform sampler2D uNoise, uLmA, uLmB; uniform vec4 uScale; uniform vec3 uBounce, uSky, uLand, uLamp, uSunDir; uniform float uCham, uSunLit, uTime, uEnvK;
  varying vec3 vLp;
  #ifdef VLIGHT
    varying vec4 vLa; varying vec2 vLb;
  #else
    varying vec2 vLm;
  #endif
  vec3 bakedRad;
  vec3 baked(){
    #ifdef VLIGHT
      vec3 a = vLa.rgb; vec3 b = vec3(vLa.a, vLb);
    #else
      vec3 a = texture2D(uLmA, vLm).rgb, b = texture2D(uLmB, vLm).rgb;
    #endif
    a *= a; b *= b;
    float y = -vLp.z;
    vec3 k = vec3(smoothstep(12.5, 10.5, y), smoothstep(10.5, 12.5, y) * smoothstep(22.0, 20.0, y), smoothstep(20.0, 22.0, y));
    vec3 r = a * uScale.x * uBounce + b.r * uScale.y * uSky + uLamp * (b.g * uScale.z * dot(k, uLand) + b.b * uScale.w * uCham);
    return r;
  }`;

/** kind: 'stone' | 'plain' | 'leaf' | 'gold' */
export function weather(mat, { kind = 'stone', vertexLight = false, damp = true } = {}) {
  mat.defines = { ...mat.defines, ...(vertexLight ? { VLIGHT: '' } : {}) };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform mat4 uRoot; varying vec3 vLp;
      #ifdef VLIGHT
        attribute vec4 _la; attribute vec4 _lb; varying vec4 vLa; varying vec2 vLb;
      #else
        attribute vec2 uv1; varying vec2 vLm;
      #endif`)
      .replace('#include <project_vertex>', `#ifdef USE_INSTANCING
        vLp = (uRoot * modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
      #else
        vLp = (uRoot * modelMatrix * vec4(position, 1.0)).xyz;
      #endif
      ${kind === 'leaf' ? 'transformed += (0.012 + 0.02 * smoothstep(1.0, 6.0, vLp.y)) * vec3(sin(uTimeV * 1.3 + vLp.x * 2.1 + vLp.y), 0.4 * sin(uTimeV * 1.9 + vLp.z * 3.0), cos(uTimeV * 1.1 + vLp.z * 1.7)) * uWind;' : ''}
      #ifdef VLIGHT
        vLa = _la; vLb = _lb.xy;
      #else
        vLm = uv1;
      #endif
      #include <project_vertex>`);
    if (kind === 'leaf') { s.uniforms.uTimeV = shared.uTime; s.uniforms.uWind = mat.userData.wind ??= { value: 1 }; s.vertexShader = s.vertexShader.replace('uniform mat4 uRoot;', 'uniform mat4 uRoot; uniform float uTimeV, uWind;'); }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 np = vLp.xz * 0.083 + vLp.y * vec2(0.051, 0.097); vec4 nA = texture2D(uNoise, np), nB = texture2D(uNoise, np * 3.7 + 0.31);
        float wet = 0.0, moss = 0.0;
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
        ${kind === 'stone' ? 'roughnessFactor = mix(roughnessFactor, 0.96, moss * 0.8); roughnessFactor = mix(roughnessFactor, 0.26 + 0.25 * nB.g, wet * (1.0 - moss * 0.7));' : ''}`)
      .replace('#include <lights_fragment_maps>', `
        bakedRad = baked();
        vec3 nW = inverseTransformDirection(normal, viewMatrix), nG = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
        ${kind === 'stone' ? `vec3 dom = normalize(vec3(-sign(vLp.x) * 0.35, 0.85, 0.25)); float df = (0.52 + 0.48 * dot(nW, dom)) / (0.52 + 0.48 * dot(nG, dom) + 0.02); bakedRad *= clamp(df, 0.35, 1.9);
        float low = smoothstep(-6.2, -9.6, vLp.y) * smoothstep(-26.0, -28.0, vLp.z);
        if (low * uSunLit > 0.01) { vec2 cp = vLp.xz * 0.34 + vLp.y * vec2(0.21, -0.17); float c1 = texture2D(uNoise, cp + uTime * vec2(0.011, 0.007)).r, c2 = texture2D(uNoise, cp * 1.31 - uTime * vec2(0.008, 0.012)).g; float ca = pow(clamp(1.0 - abs(c1 - c2) * 4.2, 0.0, 1.0), 7.0); bakedRad += uBounce * ca * low * uSunLit * (0.35 + 0.65 * (1.0 - abs(nG.y))) * 0.075; }` : ''}
        ${kind === 'leaf' ? 'bakedRad *= vec3(0.70, 0.62, 0.34);' : ''}
        irradiance += bakedRad * PI;
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
          float occ = clamp(dot(bakedRad, vec3(0.6, 0.9, 0.5)) * 1.2, ${kind === 'plain' || kind === 'gold' ? '0.8' : '0.02'}, 1.3);
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * occ * ${kind === 'plain' || kind === 'gold' ? '(0.55 + 0.45 * uEnvK)' : 'uEnvK'};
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
  mat.customProgramCacheKey = () => `${kind}${vertexLight}${damp}`;
  return mat;
}
