// City shading: sky light and street light from a baked ground map, rooms seen through windows, time of day.
import * as THREE from 'three';

export const S = {
  uGround: { value: null }, uRect: { value: new THREE.Vector4() }, uTop: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uBounce: { value: new THREE.Color() }, uNight: { value: 0 }, uHour: { value: 12 }, uTime: { value: 0 },
  uLampC: { value: new THREE.Color(1, 0.62, 0.3) }, uRoot: { value: new THREE.Matrix4() }, uSunC: { value: new THREE.Color() }, uSunD: { value: new THREE.Vector3(0, 1, 0) }, uHaze: { value: new THREE.Color() }, uHazeD: { value: 0.0022 }, uEye: { value: new THREE.Vector3() }, uWet: { value: 0 },
};
const HEAD = `uniform sampler2D uGround; uniform vec4 uRect; uniform vec3 uTop, uSky, uBounce, uLampC, uSunC, uSunD, uHaze, uEye; uniform float uNight, uHour, uTime, uHazeD, uWet; varying vec3 vCp; varying float vAO;
  vec3 gmap(vec3 p){ return texture2D(uGround, vec2((p.x - uRect.x) / uRect.z, (-p.z - uRect.y) / uRect.w)).rgb; }
  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 cityLight(vec3 p, vec3 n){
    vec3 g = gmap(p + n * 2.2); float up = clamp(p.y / 38.0, 0.0, 1.0); float vis = mix(0.22 + 0.78 * g.r, 1.0, up * up * 0.9 + up * 0.1);
    float hemi = 0.5 + 0.5 * n.y; vec3 a = (uSky * mix(0.50, 1.0, hemi) * 1.25 + uBounce * (1.15 - hemi * 0.6)) * vis * vAO;
    float lamp = g.g * 1.6 * exp(-max(p.y - 0.5, 0.0) * 0.20) * (0.35 + 0.65 * max(n.y, 0.0) + 0.45 * (1.0 - abs(n.y)));
    return a + uLampC * lamp * uNight * (0.4 + 0.6 * vAO);
  }`;
const HAZE = `{ vec3 hv = vCp - uEye; float hd = length(hv); float hf = 1.0 - exp(-hd * uHazeD * mix(1.0, 0.35, smoothstep(0.0, 90.0, vCp.y))); vec3 hc = uHaze + uSunC * 0.10 * pow(max(dot(hv / max(hd, 0.01), uSunD), 0.0), 6.0); gl_FragColor.rgb = mix(gl_FragColor.rgb, hc, hf); }`;

/** kind: solid | glass | leaf | road | lamp | paint | outskirts */
export function city(mat, kind = 'solid') {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, S);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uRoot; varying vec3 vCp; varying float vAO; uniform float uTime;\n#ifdef OUT\nvarying vec3 vBox; varying float vSeed;\n#endif')
      .replace('#include <color_vertex>', `#include <color_vertex>
        vAO = 1.0;
        #ifdef USE_COLOR_ALPHA
          vAO = color.a; ${kind === 'glass' ? 'vColor = vec4(color.rgb, 1.0);' : `vColor = vec4(color.rgb * color.rgb * 1.3${kind === 'leaf' ? ' * 1.7' : ''}, 1.0);`}
          #ifdef USE_INSTANCING_COLOR
            ${kind === 'glass' ? '' : 'vColor.rgb *= instanceColor.rgb;'}
          #endif
        #endif`)
      .replace('#include <project_vertex>', `vec4 cp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cp = instanceMatrix * cp;
        #endif
        vCp = (uRoot * modelMatrix * cp).xyz;
        #ifdef OUT
          vec3 os = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vBox = position * os; vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);
        #endif
        ${kind === 'leaf' ? 'float sw = uTime * 1.4 + vCp.x * 0.7 + vCp.z * 0.9; transformed += vec3(sin(sw), 0.4 * sin(sw * 1.7), cos(sw * 0.8)) * 0.022 * smoothstep(1.5, 6.0, vCp.y);' : ''}
        #include <project_vertex>`);
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}\n#ifdef OUT\nvarying vec3 vBox; varying float vSeed;\n#endif`);
    if (kind === 'road') f = f.replace('#include <map_fragment>', `#include <map_fragment>
        float big = texture2D(map, vCp.xz * 0.011).g; diffuseColor.rgb *= 1.55 + 1.2 * big;`);
    if (kind === 'glass') f = f.replace('#include <emissivemap_fragment>', `
        { // a furnished room behind every pane, worked out per pixel
          vec2 uvm = vMapUv * 16.0; vec3 sd = floor(vColor.rgb * 255.0 + 0.5) / 255.0; vec3 dpx = dFdx(vCp), dpy = dFdy(vCp); vec2 dux = dFdx(uvm), duy = dFdy(uvm);
          vec3 N = normalize(cross(dpx, dpy)); vec3 V = normalize(vCp - uEye); if (dot(N, V) > 0.0) N = -N;
          vec3 T = normalize(dpx * duy.y - dpy * dux.y); T = normalize(T - N * dot(T, N)) * sign(dux.x * duy.y - dux.y * duy.x + 1e-9); vec3 Bt = vec3(0.0, 1.0, 0.0);
          vec3 d = vec3(dot(V, T), dot(V, Bt), max(-dot(V, N), 0.02)); vec3 room = vec3(3.4, 2.75, 4.6); vec3 p = vec3(mod(uvm.x + sd.r * 1.7, room.x), clamp(uvm.y + 0.25, 0.0, room.y - 0.02), 0.0);
          vec3 iv = 1.0 / (d + sign(d) * 1e-4); vec3 t3 = vec3(((d.x > 0.0 ? room.x : 0.0) - p.x) * iv.x, ((d.y > 0.0 ? room.y : 0.0) - p.y) * iv.y, room.z * iv.z); float t = min(t3.x, min(t3.y, t3.z)); vec3 q = p + d * t;
          vec3 wallC = mix(vec3(0.72, 0.64, 0.50), mix(vec3(0.45, 0.58, 0.58), vec3(0.74, 0.70, 0.66), sd.b), step(0.45, sd.g)); vec3 rc;
          if (t == t3.y) rc = d.y > 0.0 ? vec3(0.80) + 2.2 * step(abs(q.x - room.x * 0.5), 0.28) * step(abs(q.z - 2.2), 0.9) : mix(vec3(0.30, 0.20, 0.13), vec3(0.42, 0.40, 0.37), step(0.6, sd.b));
          else if (t == t3.z) { rc = wallC; vec2 w = q.xy; float shelf = step(0.5, sd.r); rc = mix(rc, vec3(0.22, 0.13, 0.08) + 0.5 * h1(floor(w * vec2(9.0, 2.6)) + sd.rg * 31.0) * vec3(0.7, 0.5, 0.4), shelf * step(0.5, w.x) * step(w.x, 2.0) * step(w.y, 1.95) * step(0.12, fract(w.y * 2.6))); rc = mix(rc, vec3(0.13, 0.22, 0.27) + 0.35 * h1(floor(w * 5.0)), (1.0 - shelf) * step(1.0, w.x) * step(w.x, 2.4) * step(1.1, w.y) * step(w.y, 1.95)); rc *= mix(1.0, 0.35, step(w.y, 0.8) * step(0.35, w.x) * step(w.x, 2.9)); }
          else rc = wallC * 0.82;
          rc *= 0.45 + 0.55 * exp(-q.z * 0.18);
          float cur = sd.b * 0.9, cx = fract((uvm.x + sd.r * 1.7) / room.x); float drape = step(cx, 0.10 + 0.22 * step(0.4, cur)) + step(0.90 - 0.25 * step(0.6, cur), cx); vec3 dc = mix(vec3(0.62, 0.52, 0.38), vec3(0.42, 0.18, 0.14), step(0.7, sd.g)) * (0.75 + 0.25 * sin(uvm.x * 38.0)); rc = mix(rc, dc * 0.8, clamp(drape, 0.0, 1.0));
          float late = smoothstep(17.5, 20.0, uHour) * (1.0 - smoothstep(22.0, 24.0, uHour) * 0.55) + (1.0 - smoothstep(4.5, 6.8, uHour)) * 0.35; float on = step(1.0 - late * 0.50, fract(sd.r * 7.31 + sd.g * 3.17)); vec3 glow = mix(vec3(1.0, 0.68, 0.36), vec3(0.86, 0.94, 1.0), step(0.72, sd.b));
          vec3 inside = rc * (glow * on * (0.45 + 0.75 * h1(floor(sd.rg * 40.0 + 0.5))) * uNight + (uSky * 0.16 + uSunC * 0.006) * (1.0 - uNight * 0.9));
          float F = 0.05 + 0.95 * pow(1.0 - clamp(-dot(N, V), 0.0, 1.0), 5.0); vec3 R = reflect(V, N); float hz = smoothstep(-0.02, 0.22, R.y + 0.10 * (h1(floor(vec2(atan(R.x, R.z) * 14.0, 0.0))) - 0.5)); vec3 sk = mix(uSky * 0.28 + uBounce * 0.10, mix(uHaze * 0.42 + uTop * 0.75, uTop * 1.5, smoothstep(0.02, 0.5, R.y)), hz); sk += uSunC * 0.55 * pow(max(dot(R, uSunD), 0.0), 420.0) * 12.0 + uSunC * 0.05 * pow(max(dot(R, uSunD), 0.0), 9.0);
          float ripple = 0.92 + 0.16 * h1(floor(uvm / vec2(1.55, 2.95)) + sd.rg); totalEmissiveRadiance = inside * (1.0 - F) * vec3(0.80, 0.90, 0.88) * (0.55 + 0.45 * vAO) + sk * clamp(F * 1.35 + 0.20, 0.0, 1.0) * ripple; diffuseColor.rgb = vec3(0.004);
        }`);
    if (kind === 'lamp') f = f.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * mix(0.35, 5.0, uNight); diffuseColor.rgb *= 0.6;');
    if (kind === 'sign') f = f.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * uNight * 1.1;');
    if (kind === 'outskirts') f = f.replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 bn = normalize(cross(dFdx(vCp), dFdy(vCp))); if (abs(bn.y) < 0.5) { float ac = abs(bn.x) > 0.5 ? vBox.z : vBox.x; vec2 c = vec2(ac / 3.3, vBox.y / 3.1), id = floor(c), fr = fract(c); float fw = fwidth(c.x) + fwidth(c.y); float w = step(0.24, fr.x) * step(fr.x, 0.76) * step(0.3, fr.y) * step(fr.y, 0.78); w = mix(w, 0.25, smoothstep(0.3, 1.0, fw)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.06, 0.07), w); outGlow = w * step(0.62, h1(id + vSeed * 97.0)) * mix(vec3(1.0, 0.66, 0.34), vec3(0.8, 0.9, 1.0), step(0.8, h1(id * 1.7 + vSeed))); } }`).replace('void main() {', 'vec3 outGlow = vec3(0.0);\nvoid main() {').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += outGlow * uNight * 0.8;');
    f = f.replace('#include <lights_fragment_maps>', `
        vec3 nWc = inverseTransformDirection(normal, viewMatrix); vec3 amb = cityLight(vCp, nWc); irradiance += amb * PI;
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * clamp(dot(amb, vec3(0.5)) * 2.4 + 0.08, 0.0, 1.5) * (1.0 - 0.96 * uNight) + uLampC * gmap(vCp).g * uNight * 0.25 * (1.0 - material.roughness);
        #endif`);
    if (kind === 'leaf') f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.2, 1.35, 0.4) * directionalLights[0].color * max(0.0, -dot(geometryNormal, directionalLights[0].direction)) * 0.16;
        #endif`);
    s.fragmentShader = f.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${HAZE}`);
  };
  if (kind === 'outskirts') mat.defines = { ...mat.defines, OUT: '' };
  mat.customProgramCacheKey = () => `city${kind}`;
  return mat;
}
export const hazeChunk = { uniforms: S, head: HEAD, tail: HAZE };
