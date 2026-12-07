// 全局环境 uniform 与共享 GLSL：天空、海面、地形、道路、建筑、植被共用同一套光照/雾/天空函数。
import * as THREE from "three";

function makeNoise(): THREE.DataTexture {
  const n = 256, data = new Uint8Array(n * n * 4);
  let s = 1234567;
  for (let i = 0; i < data.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; data[i] = (s >>> 24) & 255; }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

export const env = {
  uSunDir: { value: new THREE.Vector3(0.5, 0.5, 0.5).normalize() },   // 实际太阳方向（天空用）
  uLightDir: { value: new THREE.Vector3(0.5, 0.5, 0.5).normalize() }, // 主光方向（日/月）
  uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uAmbSky: { value: new THREE.Color(0.4, 0.5, 0.7) },
  uAmbGround: { value: new THREE.Color(0.2, 0.2, 0.2) },
  uFogColor: { value: new THREE.Color(0.6, 0.7, 0.8) },
  uFogSun: { value: new THREE.Color(1, 0.8, 0.6) },
  uFogDensity: { value: 0.00006 },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector3(1, 0, 3) }, // xz 方向, z 分量存风速
  uTint: { value: new THREE.Vector3(1, 1, 1) },
  uCloud: { value: new THREE.Vector4(0.3, 0.6, 0.3, 0) }, // cover, density, cirrus, storm
  uFx: { value: new THREE.Vector4(0, 0, 0, 0) }, // fire, rays, rain, lightning
  uHaze: { value: new THREE.Vector2(0.2, 0) }, // haze, overcast
  uStormAz: { value: 2 },
  uCloudOff: { value: new THREE.Vector2(0, 0) },
  uNoise: { value: makeNoise() },
  uSea: { value: 0.6 },
  uWave: { value: 0.4 },
  uMoonPhase: { value: 0.5 },
  uHeadPos: { value: new THREE.Vector3(0, -9999, 0) },
  uHeadDir: { value: new THREE.Vector3(0, 0, 1) },
  uHeadOn: { value: 0 },
  uShadowMap: { value: (() => { const d = new Uint8Array([255, 255, 255, 255]); const t = new THREE.DataTexture(d, 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; })() as THREE.Texture },
  uShadowMat: { value: new THREE.Matrix4() },
  uShadowInfo: { value: new THREE.Vector4(0, 2048, 0.0005, 0.06) }, // x=enabled(0..1), y=mapSize, z=bias, w=normalBias
  uShadowMapFar: { value: (() => { const d = new Uint8Array([255, 255, 255, 255]); const t = new THREE.DataTexture(d, 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; })() as THREE.Texture },
  uShadowMatFar: { value: new THREE.Matrix4() },
  uShadowInfoFar: { value: new THREE.Vector4(0, 1024, 0.0012, 0.42) }, // x=enabled(0..1), y=mapSize, z=bias, w=normalBias
};

export const ENV_PARS = /* glsl */ `
uniform vec3 uSunDir, uLightDir, uMoonDir, uSunColor, uAmbSky, uAmbGround, uFogColor, uFogSun, uWind, uTint, uHeadPos, uHeadDir;
uniform float uFogDensity, uNight, uWet, uTime, uStormAz, uSea, uWave, uMoonPhase, uHeadOn;
uniform vec4 uCloud, uFx, uShadowInfo, uShadowInfoFar; uniform vec2 uHaze, uCloudOff;
uniform sampler2D uNoise, uShadowMap, uShadowMapFar;
uniform mat4 uShadowMat, uShadowMatFar;
float sq(float x) { return x * x; }
float powS(float x, float p) { return pow(max(x, 0.0001), p); }
vec3 safeHDR(vec3 c) {
  return vec3(c.r >= 0.0 ? min(c.r, 12.0) : 0.0, c.g >= 0.0 ? min(c.g, 12.0) : 0.0, c.b >= 0.0 ? min(c.b, 12.0) : 0.0);
}
float vnoise(vec2 p) { return texture2D(uNoise, (p + 0.5) / 256.0).r; }
float vnoiseG(vec2 p) { return texture2D(uNoise, (p + 0.5) / 256.0).g; }
float vnoiseB(vec2 p) { return texture2D(uNoise, (p + 0.5) / 256.0).b; }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
float fbm3(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * vnoiseG(p); p = p * 2.07 + vec2(5.7, 13.9); a *= 0.5; } return s; }
float unpackDepthRGBA(vec4 v) {
  return dot(v, vec4(255.0/256.0, 255.0/(256.0*256.0), 255.0/(256.0*256.0*256.0), 1.0/(256.0*256.0*256.0)));
}
float sampleCascadeNear(vec3 wPos, vec3 n, out float edgeOut) {
  vec4 sc = uShadowMat * vec4(wPos + n * uShadowInfo.w, 1.0);
  vec3 p = sc.xyz / max(sc.w, 1e-5);
  edgeOut = min(min(p.x, 1.0 - p.x), min(p.y, 1.0 - p.y));
  if (edgeOut <= 0.0 || p.z >= 1.0 || p.z <= 0.0) { edgeOut = 0.0; return 1.0; }
  float ndl = max(dot(n, uLightDir), 0.0);
  float cmp = p.z - (uShadowInfo.z * (1.15 + 2.2 * (1.0 - ndl)) + 0.00035);
  // 4-tap 世界空间哈希旋转泊松盘软阴影（兼容顶点/片元着色器且旋转视角无屏幕闪烁）
  float ang = fract(52.9829189 * fract(dot(wPos.xz * 3.7 + vec2(wPos.y * 5.3), vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float ca = cos(ang), sa = sin(ang);
  vec2 ts = vec2(1.85 / max(uShadowInfo.y, 256.0));
  vec2 o0 = vec2(-0.613,  0.627), o1 = vec2(-0.835, -0.527), o2 = vec2( 0.757,  0.572), o3 = vec2( 0.403, -0.891);
  float s = 0.0;
  s += step(cmp, unpackDepthRGBA(texture2D(uShadowMap, p.xy + vec2(o0.x*ca - o0.y*sa, o0.x*sa + o0.y*ca) * ts)));
  s += step(cmp, unpackDepthRGBA(texture2D(uShadowMap, p.xy + vec2(o1.x*ca - o1.y*sa, o1.x*sa + o1.y*ca) * ts)));
  s += step(cmp, unpackDepthRGBA(texture2D(uShadowMap, p.xy + vec2(o2.x*ca - o2.y*sa, o2.x*sa + o2.y*ca) * ts)));
  s += step(cmp, unpackDepthRGBA(texture2D(uShadowMap, p.xy + vec2(o3.x*ca - o3.y*sa, o3.x*sa + o3.y*ca) * ts)));
  return s * 0.25;
}
float sampleCascadeFar(vec3 wPos, vec3 n, out float edgeOut) {
  vec4 sc = uShadowMatFar * vec4(wPos + n * uShadowInfoFar.w, 1.0);
  vec3 p = sc.xyz / max(sc.w, 1e-5);
  edgeOut = min(min(p.x, 1.0 - p.x), min(p.y, 1.0 - p.y));
  if (edgeOut <= 0.0 || p.z >= 1.0 || p.z <= 0.0) { edgeOut = 0.0; return 1.0; }
  float ndl = max(dot(n, uLightDir), 0.0);
  float cmp = p.z - (uShadowInfoFar.z * (1.25 + 2.4 * (1.0 - ndl)) + 0.00055);
  float ang = fract(52.9829189 * fract(dot(wPos.xz * 2.1 + vec2(wPos.y * 3.1), vec2(0.06711056, 0.00583715)))) * 6.2831853;
  vec2 d = vec2(cos(ang), sin(ang)) * (1.15 / max(uShadowInfoFar.y, 256.0));
  float s = step(cmp, unpackDepthRGBA(texture2D(uShadowMapFar, p.xy + d)))
          + step(cmp, unpackDepthRGBA(texture2D(uShadowMapFar, p.xy - d)));
  return s * 0.5;
}
float shadowAt(vec3 wPos, vec3 n) {
  if (uShadowInfo.x < 0.01) return 1.0;
  // 背光面早退：法线背向光源时直射光为 0，直接跳过全部阴影贴图采样（削减 ~50% 片元阴影开销）
  if (dot(n, uLightDir) <= 0.002) return 0.22;
  float eNear = 0.0;
  float sNear = sampleCascadeNear(wPos, n, eNear);
  float nearW = smoothstep(0.0, 0.11, eNear);
  if (nearW >= 0.99 || uShadowInfoFar.x < 0.01) {
    return mix(1.0, sNear, nearW * uShadowInfo.x * 0.80);
  }
  float eFar = 0.0;
  float sFar = sampleCascadeFar(wPos, n, eFar);
  float farW = smoothstep(0.0, 0.10, eFar) * uShadowInfoFar.x;
  float combined = mix(sFar, sNear, nearW);
  float weight = max(nearW * uShadowInfo.x, farW) * 0.80;
  return mix(1.0, combined, weight);
}
vec3 headlight(vec3 wPos, vec3 n) {
  if (uHeadOn < 0.01) return vec3(0.0);
  vec3 toP = wPos - uHeadPos;
  float d = length(toP);
  if (d > 58.0 || d < 0.4) return vec3(0.0);
  vec3 dir = toP / d;
  float spot = smoothstep(0.76, 0.96, dot(dir, uHeadDir));
  float att = 1.0 / (1.0 + 0.012 * d + 0.0022 * d * d);
  float nd = max(dot(n, -dir), 0.25);
  return vec3(1.0, 0.93, 0.80) * spot * att * nd * uHeadOn * 2.6;
}
vec3 shadeSh(vec3 albedo, vec3 n, float sh) {
  float nl = max(dot(n, uLightDir), 0.0);
  float wrap = max(0.0, (dot(n, uLightDir) + 0.25) / 1.25);
  vec3 amb = mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5);
  vec3 nightBounce = vec3(0.06, 0.055, 0.075) * uNight * (0.55 + 0.45 * clamp(n.y, 0.0, 1.0));
  return albedo * (uSunColor * (nl * 0.92 + wrap * 0.08) * sh + amb * (1.06 - (1.0 - sh) * 0.14) + nightBounce);
}
vec3 shade(vec3 albedo, vec3 n) { return shadeSh(albedo, n, 1.0); }
vec3 applyFog(vec3 c, vec3 toFrag) {
  float dist = length(toFrag);
  float avgH = max(0.0, cameraPosition.y + toFrag.y * 0.5);
  float hAtten = mix(1.0, exp(-avgH * 0.0014), 0.55);
  float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist * hAtten);
  vec3 sf = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + 1e-5);
  float s = powS(max(dot(normalize(vec3(toFrag.x, 0.0, toFrag.z) + 1e-5), sf), 0.0), 3.2);
  float mie = powS(max(dot(toFrag / max(dist, 0.001), uSunDir), 0.0), 8.0) * (1.0 - uNight) * 0.35;
  return mix(c, mix(uFogColor, uFogSun, clamp(s + mie, 0.0, 1.0)), f);
}
vec3 skyBase(vec3 d, vec3 sun) {
  float se = sun.y;
  float day = smoothstep(-0.10, 0.22, se);
  float tw = smoothstep(-0.32, -0.02, se);
  float gold = smoothstep(0.36, 0.04, se) * smoothstep(-0.14, 0.0, se);
  float dusk = smoothstep(0.03, -0.09, se) * smoothstep(-0.36, -0.12, se);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 sf = normalize(vec3(sun.x, 0.0, sun.z) + 1e-5);
  float az = dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), sf);
  float cosG = dot(d, sun);
  vec3 zen = mix(vec3(0.003, 0.006, 0.018), vec3(0.085, 0.25, 0.64), day);
  zen = mix(zen, vec3(0.09, 0.17, 0.44), gold * 0.55);
  zen = mix(zen, vec3(0.045, 0.05, 0.20) * mix(vec3(1.0), uTint, 0.4), dusk * 0.85);
  vec3 hor = mix(vec3(0.010, 0.016, 0.036), vec3(0.50, 0.70, 0.92), day);
  vec3 warm = mix(vec3(1.0, 0.28, 0.07), vec3(1.0, 0.64, 0.28), smoothstep(-0.08, 0.25, se)) * uTint;
  float sw = powS(az * 0.5 + 0.5, 2.0);
  hor = mix(hor, mix(vec3(0.50, 0.47, 0.62) * mix(vec3(1.0), uTint, 0.5), vec3(1.0, 0.56, 0.20) * uTint * 0.92, sw), gold * 0.9);
  hor = mix(hor, mix(vec3(0.27, 0.20, 0.42) * mix(vec3(1.0), uTint, 0.6), vec3(0.95, 0.27, 0.07) * uTint * 0.8, sw * sw), dusk * 0.95);
  vec3 col = mix(zen, hor, powS(1.0 - h, mix(3.0, 5.5, day)));
  float band = exp(-sq((h - 0.17) / 0.14));
  col += (dusk + gold * 0.25) * band * (0.25 + 0.75 * sw) * vec3(0.60, 0.20, 0.34) * uTint * 0.55;
  float cg = max(cosG, 0.0);
  col += warm * (powS(cg, 8.0) * 0.22 + powS(cg, 64.0) * 0.7) * tw * mix(1.0, 0.3, day * (1.0 - gold));
  col = mix(col, mix(hor, vec3(dot(hor, vec3(0.33))), 0.4), uHaze.x * powS(1.0 - h, 2.0));
  float g = dot(col, vec3(0.3, 0.5, 0.2));
  col = mix(col, vec3(g) * vec3(0.78, 0.83, 0.90), uHaze.y);
  return col;
}
`;

// skyBase 的 CPU 版本（用于雾色与环境光），与上面的 GLSL 保持同构
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export function skyColorCPU(d: number[], sun: number[], tint: number[], haze: number, overcast: number): number[] {
  const se = sun[1], day = sm(-0.1, 0.22, se), gold = (1 - sm(0.04, 0.36, se)) * sm(-0.14, 0, se), dusk = (1 - sm(-0.09, 0.03, se)) * sm(-0.36, -0.12, se), h = Math.max(0, Math.min(1, d[1]));
  const tm = (c: number[], k: number) => c.map((v, i) => v * (1 + (tint[i] - 1) * k));
  const sl = Math.hypot(sun[0], sun[2]) || 1, dl = Math.hypot(d[0], d[2]) || 1, az = (d[0] * sun[0] + d[2] * sun[2]) / (sl * dl);
  let zen = mix3([0.003, 0.006, 0.018], [0.085, 0.25, 0.64], day);
  zen = mix3(zen, [0.09, 0.17, 0.44], gold * 0.55);
  zen = mix3(zen, tm([0.045, 0.05, 0.2], 0.4), dusk * 0.85);
  let hor = mix3([0.01, 0.016, 0.036], [0.5, 0.7, 0.92], day);
  const sw = (az * 0.5 + 0.5) ** 2;
  hor = mix3(hor, mix3(tm([0.5, 0.47, 0.62], 0.5), tm([0.92, 0.515, 0.184], 1), sw), gold * 0.9);
  hor = mix3(hor, mix3(tm([0.27, 0.2, 0.42], 0.6), tm([0.76, 0.216, 0.056], 1), sw * sw), dusk * 0.95);
  let col = mix3(zen, hor, Math.pow(1 - h, 3 + 2.5 * day));
  const band = Math.exp(-(((h - 0.17) / 0.14) ** 2));
  col = col.map((v, i) => v + (dusk + gold * 0.25) * band * (0.25 + 0.75 * sw) * [0.6, 0.2, 0.34][i] * tint[i] * 0.55);
  const hg = (hor[0] + hor[1] + hor[2]) * 0.33;
  col = mix3(col, mix3(hor, [hg, hg, hg], 0.4), haze * (1 - h) ** 2);
  const g = col[0] * 0.3 + col[1] * 0.5 + col[2] * 0.2;
  return mix3(col, [g * 0.78, g * 0.83, g * 0.9], overcast);
}
