// City shading: sky light and street light from a baked ground map, rooms seen through windows, time of day.
import * as THREE from 'three';

export const S = {
  uGround: { value: null }, uRect: { value: new THREE.Vector4() }, uTop: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uBounce: { value: new THREE.Color() }, uNight: { value: 0 }, uHour: { value: 12 }, uTime: { value: 0 },
  uLampC: { value: new THREE.Color(1, 0.62, 0.3) }, uRoot: { value: new THREE.Matrix4() }, uSunC: { value: new THREE.Color() }, uSunD: { value: new THREE.Vector3(0, 1, 0) }, uHaze: { value: new THREE.Color() }, uHazeD: { value: 0.0022 }, uEye: { value: new THREE.Vector3() }, uWet: { value: 0 },
};
const HEAD = `uniform sampler2D uGround; uniform vec4 uRect; uniform vec3 uTop, uSky, uBounce, uLampC, uSunC, uSunD, uHaze, uEye; uniform float uNight, uHour, uTime, uHazeD, uWet; varying vec3 vCp; varying float vAO; varying vec3 vExtra;
  vec3 gmap(vec3 p){ return texture2D(uGround, vec2((p.x - uRect.x) / uRect.z, (-p.z - uRect.y) / uRect.w)).rgb; }
  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float skyline(float a){ float i = floor(a), f = smoothstep(0.35, 0.65, a - i); return mix(h1(vec2(i, 0.0)), h1(vec2(i + 1.0, 0.0)), f); }
  vec3 cityLight(vec3 p, vec3 n){
    vec3 g = gmap(p + n * 2.2); float up = clamp(p.y / 38.0, 0.0, 1.0); float vis = mix(0.22 + 0.78 * g.r, 1.0, up * up * 0.9 + up * 0.1); vis = max(vis, 0.80 * smoothstep(4.5, 9.0, p.y) * smoothstep(0.3, 0.9, n.y));     // roofs see the sky, whatever stands in the street
    float hemi = 0.5 + 0.5 * n.y; vec3 a = (uSky * mix(0.50, 1.0, hemi) * 1.25 + uBounce * (1.15 - hemi * 0.6)) * vis * vAO;
    float lamp = g.g * 1.6 * exp(-max(p.y - 0.5, 0.0) * 0.20) * (0.35 + 0.65 * max(n.y, 0.0) + 0.45 * (1.0 - abs(n.y)));
    return a + uLampC * lamp * uNight * (0.4 + 0.6 * vAO);
  }`;
const HAZE = `{ vec3 hv = vCp - uEye; float hd = length(hv); float hf = 1.0 - exp(-hd * uHazeD * mix(1.0, 0.35, smoothstep(0.0, 90.0, vCp.y))); vec3 hc = uHaze + uSunC * 0.10 * pow(max(dot(hv / max(hd, 0.01), uSunD), 0.0), 6.0); gl_FragColor.rgb = mix(gl_FragColor.rgb, hc, hf); }`;

// Sun shadows: a fixed 5 x 5 tent, weighted by where the point lies between the texels. No noise, so edges hold still when the camera moves.
// The first map is the whole district, the second the moving cars near the visitor.
const SHADOW = `
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  float tent(sampler2DShadow m, vec2 size, vec3 c){
    vec2 e = abs(c.xy - 0.5); float edge = smoothstep(0.5, 0.485, max(e.x, e.y)); if (edge <= 0.0 || c.z >= 1.0) return 1.0;
    vec2 uv = c.xy * size, b = floor(uv + 0.5), k = uv + 0.5 - b; b -= 0.5; vec2 px = 1.0 / size;
    vec3 wu = vec3(4.0 - 3.0 * k.x, 7.0, 1.0 + 3.0 * k.x), wv = vec3(4.0 - 3.0 * k.y, 7.0, 1.0 + 3.0 * k.y);
    vec3 u = (vec3((3.0 - 2.0 * k.x) / wu.x - 2.0, (3.0 + k.x) / wu.y, k.x / wu.z + 2.0) + b.x) * px.x, v = (vec3((3.0 - 2.0 * k.y) / wv.x - 2.0, (3.0 + k.y) / wv.y, k.y / wv.z + 2.0) + b.y) * px.y;
    float s = wv.x * (wu.x * texture(m, vec3(u.x, v.x, c.z)) + wu.y * texture(m, vec3(u.y, v.x, c.z)) + wu.z * texture(m, vec3(u.z, v.x, c.z)))
            + wv.y * (wu.x * texture(m, vec3(u.x, v.y, c.z)) + wu.y * texture(m, vec3(u.y, v.y, c.z)) + wu.z * texture(m, vec3(u.z, v.y, c.z)))
            + wv.z * (wu.x * texture(m, vec3(u.x, v.z, c.z)) + wu.y * texture(m, vec3(u.y, v.z, c.z)) + wu.z * texture(m, vec3(u.z, v.z, c.z)));
    return mix(1.0, s / 144.0, edge);
  }
  #endif`;
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(/#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)[\s\S]*?#pragma unroll_loop_end\s*#endif/, `#if NUM_DIR_LIGHTS > 0
    getDirectionalLightInfo( directionalLights[ 0 ], directLight );
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    if (receiveShadow && dot(geometryNormal, directLight.direction) > 0.0) {
      float sh = tent(directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, vDirectionalShadowCoord[ 0 ].xyz + vec3(0.0, 0.0, directionalLightShadows[ 0 ].shadowBias));
      #if NUM_DIR_LIGHT_SHADOWS > 1
      if (sh > 0.0) sh = min(sh, tent(directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, vDirectionalShadowCoord[ 1 ].xyz + vec3(0.0, 0.0, directionalLightShadows[ 1 ].shadowBias)));
      #endif
      directLight.color *= sh;
    }
    #endif
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #endif`);
if (!LIGHTS.includes('tent(')) console.warn('city: the light chunk of this three.js version is different');

/** Depth of field for walking and driving: everything between two distances is sharp, the far city and things right at the lens go soft. */
export function softFar(cine) {
  const u = { zone: { value: new THREE.Vector4() }, amount: { value: new THREE.Vector2() } }, m = cine.mDof, was = 'float coc(float z){ return clamp('; if (!m.fragmentShader.includes(was)) return { zone: u.zone.value, amount: u.amount.value };
  m.fragmentShader = m.fragmentShader.replace(was, 'uniform vec4 zone; uniform vec2 amount; float coc(float z){ if (zone.w > 0.0) return amount.x * (1.0 - smoothstep(zone.x, zone.y, z)) + amount.y * smoothstep(zone.z, zone.w, z); return clamp(')
    .replace('if (ap > 0.0001) {', 'float K = zone.w > 0.0 ? max(c0, 0.0005) : 0.020; if (ap > 0.0001 && (zone.w <= 0.0 || c0 > 0.0003)) {').replace('* r * 0.020;', '* r * K;').replace('smoothstep(r * 0.020 - 0.0012, r * 0.020 + 0.0012, max(ci, 0.0))', 'smoothstep(r * K - 0.0012, r * K + 0.0012, max(ci, 0.0))');
  Object.assign(m.uniforms, u); return { zone: u.zone.value, amount: u.amount.value };
}

/** kind: solid | glass | leaf | road | lamp | paint | outskirts */
export function city(mat, kind = 'solid') {
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', LIGHTS).replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SHADOW}`);
    Object.assign(s.uniforms, S);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uRoot; varying vec3 vCp; varying float vAO; varying vec3 vExtra; uniform float uTime;\n#ifdef OUT\nvarying vec3 vBox; varying float vSeed;\n#endif')
      .replace('#include <color_vertex>', `#include <color_vertex>
        vAO = 1.0; vExtra = vec3(uv, 0.0);
        #ifdef USE_COLOR_ALPHA
          vAO = color.a; ${kind === 'paint' ? 'vExtra.z = 1.0 - step(0.15, max(color.r, max(color.g, color.b)));' : ''} ${kind === 'glass' ? 'vColor = vec4(color.rgb, 1.0);' : `vColor = vec4(color.rgb * color.rgb * 1.3${kind === 'leaf' ? ' * 1.7' : ''}, 1.0);`}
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
          rc *= 0.45 + 0.55 * exp(-q.z * 0.18); float fine = smoothstep(0.045, 0.24, max(length(dux), length(duy)));
          float cur = sd.b * 0.9, cx = fract((uvm.x + sd.r * 1.7) / room.x); float drape = step(cx, 0.10 + 0.22 * step(0.4, cur)) + step(0.90 - 0.25 * step(0.6, cur), cx); vec3 dc = mix(vec3(0.62, 0.52, 0.38), vec3(0.42, 0.18, 0.14), step(0.7, sd.g)) * (0.75 + 0.25 * sin(uvm.x * 38.0)); rc = mix(rc, dc * 0.8, clamp(drape, 0.0, 1.0)); rc = mix(rc, wallC * 0.34 + vec3(0.03), fine);
          float late = smoothstep(17.5, 20.0, uHour) * (1.0 - smoothstep(22.0, 24.0, uHour) * 0.55) + (1.0 - smoothstep(4.5, 6.8, uHour)) * 0.35; float on = step(1.0 - late * 0.50, fract(sd.r * 7.31 + sd.g * 3.17)); vec3 glow = mix(vec3(1.0, 0.68, 0.36), vec3(0.86, 0.94, 1.0), step(0.72, sd.b));
          vec3 inside = rc * (glow * on * (0.45 + 0.75 * h1(floor(sd.rg * 40.0 + 0.5))) * uNight + (uSky * 0.16 + uSunC * 0.006) * (1.0 - uNight * 0.9));
          float F = 0.05 + 0.95 * pow(1.0 - clamp(-dot(N, V), 0.0, 1.0), 5.0); vec3 R = reflect(V, N); float hz = smoothstep(-0.02, 0.22, R.y + 0.10 * (skyline(atan(R.x, R.z) * 14.0) - 0.5)); vec3 sk = mix(uSky * 0.28 + uBounce * 0.10, mix(uHaze * 0.42 + uTop * 0.75, uTop * 1.5, smoothstep(0.02, 0.5, R.y)), hz); sk += uSunC * 0.55 * min(pow(max(dot(R, uSunD), 0.0), 260.0) * 7.0, 3.0) + uSunC * 0.05 * pow(max(dot(R, uSunD), 0.0), 9.0);
          float ripple = 0.92 + 0.16 * h1(floor(uvm / vec2(1.55, 2.95)) + sd.rg); totalEmissiveRadiance = inside * (1.0 - F) * vec3(0.80, 0.90, 0.88) * (0.55 + 0.45 * vAO) + sk * clamp(F * 1.35 + 0.20, 0.0, 1.0) * ripple; diffuseColor.rgb = vec3(0.004);
        }`);
    if (kind === 'paint') f = f.replace('#include <emissivemap_fragment>', `
        { // sky and street mirrored in lacquer and glass; behind the glass a dim cabin
          vec3 V = normalize(vCp - uEye), N = inverseTransformDirection(normal, viewMatrix); float nv = clamp(-dot(N, V), 0.0, 1.0), F = 0.04 + 0.96 * pow(1.0 - nv, 5.0); vec3 R = reflect(V, N); float open = 0.35 + 0.65 * gmap(vCp).r, hz = smoothstep(-0.03, 0.16, R.y - 0.22 * skyline(atan(R.x, R.z) * 5.0) * open);
          vec3 sk = mix(uSky * 0.16 + uBounce * 0.12, mix(uHaze * 0.55 + uTop * 0.45, uTop * 1.3, smoothstep(0.05, 0.7, R.y)), hz) * open + uSunC * 0.05 * pow(max(dot(R, uSunD), 0.0), 10.0) * hz + uLampC * gmap(vCp).g * uNight * 0.10;
          float gl = step(0.5, vExtra.z); float up = clamp((vCp.y - 0.75) / 0.8, 0.0, 1.0); vec3 cabin = (uSky * 0.10 + uSunC * 0.010) * mix(0.35, 1.0, up) * (0.55 + 0.45 * nv);
          totalEmissiveRadiance = gl * (cabin + sk * (0.10 + 0.95 * F)) + (1.0 - gl) * sk * F * 0.75 * vAO; diffuseColor.rgb *= 1.0 - 0.7 * gl;
        }`);
    if (kind === 'leaf') f = f.replace('#include <color_fragment>', `#include <color_fragment>
        if (vExtra.x + vExtra.y > 0.25) { // a twig of small leaves on every card; from further off the card is a plain tuft
          vec2 q = vec2(vExtra.x, vExtra.y - 0.5); float aw = abs(q.y), px = max(length(vec2(dFdx(vExtra.x), dFdy(vExtra.x))), length(vec2(dFdx(vExtra.y), dFdy(vExtra.y)))), far = smoothstep(0.016, 0.050, px);
          float s = (q.x - aw * 0.62) * 4.6 + (q.y < 0.0 ? 0.5 : 0.0), id = floor(s), c = abs(fract(s) - 0.5), len = 0.47 * (1.0 - 0.75 * pow(abs(2.0 * q.x - 0.85), 1.6)), t = clamp(aw / max(len, 0.02), 0.0, 1.0);
          float w = 0.52 * sqrt(sin(3.1416 * pow(t, 0.8)) + 1e-4) * step(aw, len), tip = 0.115 * sqrt(max(sin(3.1416 * clamp((q.x - 0.70) / 0.30, 0.0, 1.0)), 0.0));
          float a = max(max((w - c) / (px * 5.5 + 1e-4), (tip - aw) / (px + 1e-4)), (0.014 - aw) / (px + 1e-4) * step(q.x, 0.8)); a = max(clamp(a + 0.5, 0.0, 1.0), far);
          if (a < 0.2) discard; diffuseColor.a = a; float rib = 1.0 - smoothstep(0.02, 0.10, c); diffuseColor.rgb *= mix(mix(0.80, 1.22, h1(vec2(id, sign(q.y) + floor(vCp.x * 2.0)))) * (1.0 + 0.30 * rib) * (0.82 + 0.3 * t), 1.0, far);
        }`);
    if (kind === 'lamp') f = f.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * mix(0.35, 5.0, uNight); diffuseColor.rgb *= 0.6;');
    if (kind === 'sign') f = f.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * uNight * 1.1;');
    if (kind === 'outskirts') f = f.replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 bn = normalize(cross(dFdx(vCp), dFdy(vCp))); if (abs(bn.y) < 0.5) { float ac = abs(bn.x) > 0.5 ? vBox.z : vBox.x; vec2 c = vec2(ac / 3.3, vBox.y / 3.1), id = floor(c), fr = fract(c); float fw = fwidth(c.x) + fwidth(c.y); float w = step(0.24, fr.x) * step(fr.x, 0.76) * step(0.3, fr.y) * step(fr.y, 0.78); w = mix(w, 0.25, smoothstep(0.3, 1.0, fw)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.06, 0.07), w); outGlow = w * step(0.62, h1(id + vSeed * 97.0)) * mix(vec3(1.0, 0.66, 0.34), vec3(0.8, 0.9, 1.0), step(0.8, h1(id * 1.7 + vSeed))); } }`).replace('void main() {', 'vec3 outGlow = vec3(0.0);\nvoid main() {').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += outGlow * uNight * 0.8;');
    f = f.replace('#include <lights_fragment_maps>', `
        vec3 nWc = inverseTransformDirection(normal, viewMatrix); vec3 amb = cityLight(vCp, nWc); irradiance += amb * PI;
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * clamp(dot(amb, vec3(0.5)) * 2.4 + 0.08, 0.0, 1.5) * (1.0 - 0.96 * uNight) + uLampC * gmap(vCp).g * uNight * 0.25 * (1.0 - material.roughness);
        #endif`);
    if (kind === 'leaf') f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.2, 1.35, 0.4) * directionalLights[0].color * max(0.0, -dot(geometryNormal, directionalLights[0].direction)) * 0.16;
        #endif`);
    s.fragmentShader = f.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${HAZE}`);
  };
  if (kind === 'leaf') mat.alphaToCoverage = true;
  if (kind === 'outskirts') mat.defines = { ...mat.defines, OUT: '' };
  mat.customProgramCacheKey = () => `city${kind}`;
  return mat;
}
export const hazeChunk = { uniforms: S, head: HEAD, tail: HAZE };
