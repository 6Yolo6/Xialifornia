// 城市材质：次世代道路（沥青微粒、抗锯齿标线、环岛路彩色自行车道与图标、木栈道、盲道、车灯照明）、建筑（凹陷窗框、阳台/幕墙竖梃、接地AO、室内层次）、植被与灯光。
import * as THREE from "three";
import { env, ENV_PARS } from "../game/env";

const ROAD_V = /* glsl */ `
attribute vec2 roadSize;
attribute vec3 roadBits;
varying vec2 vUv; varying vec3 vAttr; varying vec3 vW; varying vec3 vRoadRelative;
void main() {
  vec3 p = position;
  vUv = vec2(roadBits.x, roadSize.x);
  vAttr = vec3(roadBits.y, roadSize.y, roadBits.z);
  vRoadRelative = p - cameraPosition;
  float st = mod(roadBits.z, 2.0);
  p.y += (1.0 - st) * min(distance(p, cameraPosition) * 0.00045, 2.4); // 远处轻微抬升，避免与地形深度冲突
  vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const ROAD_F = /* glsl */ `
precision highp float;
varying vec2 vUv; varying vec3 vAttr; varying vec3 vW; varying vec3 vRoadRelative;
${ENV_PARS}
uniform sampler2D uAsphalt, uAsphaltNormal;
uniform float uAsphaltReady;
float bit(float v, float b) { return step(0.5, mod(floor(v / b), 2.0)); }
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}
float bikeIcon(vec2 p) {
  // 坐标系：p.x 为横向 (-0.5..0.5 m)，p.y 为纵向 (-0.9..0.9 m)
  float d = 1e5;
  d = min(d, abs(length(p - vec2(0.0, -0.42)) - 0.22));
  d = min(d, abs(length(p - vec2(0.0, 0.42)) - 0.22));
  d = min(d, sdSeg(p, vec2(0.0, -0.42), vec2(-0.18, 0.02)));
  d = min(d, sdSeg(p, vec2(-0.18, 0.02), vec2(0.18, 0.26)));
  d = min(d, sdSeg(p, vec2(0.0, -0.42), vec2(0.16, -0.02)));
  d = min(d, sdSeg(p, vec2(0.16, -0.02), vec2(0.18, 0.26)));
  d = min(d, sdSeg(p, vec2(0.18, 0.26), vec2(0.0, 0.42)));
  d = min(d, sdSeg(p, vec2(-0.24, 0.02), vec2(-0.12, 0.02)));
  d = min(d, sdSeg(p, vec2(0.12, 0.30), vec2(0.28, 0.24)));
  vec2 q = p - vec2(0.0, 1.05);
  d = min(d, sdSeg(q, vec2(0.0, -0.26), vec2(0.0, 0.26)));
  d = min(d, sdSeg(q, vec2(0.0, 0.26), vec2(-0.20, 0.05)));
  d = min(d, sdSeg(q, vec2(0.0, 0.26), vec2(0.20, 0.05)));
  return 1.0 - smoothstep(0.032, 0.068, d);
}
void main() {
  float cls = floor(vAttr.x + 0.5), width = vAttr.y, x = (vUv.x - 0.5) * width, v = vUv.y;
  vec3 toF = vW - cameraPosition; float dist = length(toF); vec3 V = -toF / max(dist, 0.001);
  float mk = 1.0 - smoothstep(220.0, 720.0, dist);
  float nearD = 1.0 - smoothstep(30.0, 180.0, dist);
  float nz = 0.88 + 0.24 * vnoise(vW.xz * 2.3);
  float grain = 0.91 + 0.18 * vnoiseB(vW.xz * 14.0);
  float oneway = bit(vAttr.z, 4.0), lampF = 0.0;
  vec3 alb; float gloss = 0.35;
  vec3 n = vec3(0.0, 1.0, 0.0);
  if (cls < 6.5) {
    float baseTone = cls > 4.5 ? 0.115 : 0.084;
    float track = exp(-sq((abs(x) - width * 0.24) * 1.4));
    float wear = 1.0 - 0.13 * track;
    float tarSeam = smoothstep(0.96, 0.995, abs(sin(v * 0.17 + vnoise(vW.xz * 0.25) * 4.0))) * nearD;
    alb = vec3(baseTone) * nz * mix(1.0, grain, nearD) * wear * (1.0 - 0.16 * tarSeam) * vec3(0.98, 0.99, 1.05);
    gloss = mix(0.32, 0.44, track * 0.75 + tarSeam * 0.25);
    n = normalize(vec3((vnoise(vW.xz * 12.0) - 0.5) * 0.07 * nearD, 1.0, (vnoiseG(vW.xz * 12.0) - 0.5) * 0.07 * nearD));
    vec2 gravelUV = mat2(0.86, 0.51, -0.51, 0.86) * vW.xz * 0.24;
    gravelUV += 0.27 * vec2(vnoise(vW.xz * 0.16), vnoiseG(vW.zx * 0.21));
    float relief = nearD * uAsphaltReady;
    vec3 gravel = texture2D(uAsphalt, gravelUV).rgb;
    vec2 slope = texture2D(uAsphaltNormal, gravelUV).xy * 2.0 - 1.0;
    alb *= mix(vec3(1.0), clamp(gravel * 8.4, 0.19, 2.75), relief);
    n = normalize(n + vec3(dot(slope, vec2(.86,.51)), 0.0, dot(slope, vec2(-.51,.86))) * relief * 0.36);
    float line = 0.0, yellow = 0.0;
    float aa = 0.03 + dist * 0.0005;
    if (cls < 4.5 && oneway < 0.5 && width > 6.5) yellow = 1.0 - smoothstep(0.06, 0.06 + aa, abs(abs(x) - 0.18));
    else if (cls < 5.5 && oneway < 0.5 && width > 5.0) line = (1.0 - smoothstep(0.06, 0.06 + aa, abs(x))) * step(fract(v / 10.0), 0.42);
    if (width > 12.0) line += (1.0 - smoothstep(0.06, 0.06 + aa, abs(abs(x) - width * 0.25))) * step(fract(v / 12.0), 0.38);
    if (oneway > 0.5 && width > 7.0) line += (1.0 - smoothstep(0.06, 0.06 + aa, abs(x))) * step(fract(v / 12.0), 0.38);
    if (cls < 4.5) line += 1.0 - smoothstep(0.055, 0.055 + aa, abs(abs(x) - (width * 0.5 - 0.28)));
    if (cls >= 1.5 && cls <= 4.5 && width >= 6.0) {
      float zv = mod(v + 3.0, 140.0);
      float zebraZone = step(zv, 4.2) * step(abs(x), width * 0.5 - 0.45);
      float stripes = 1.0 - smoothstep(0.18, 0.23, abs(fract(x / 0.85) - 0.5));
      float stopLine = step(4.8, zv) * step(zv, 5.25) * step(abs(x), width * 0.5 - 0.35);
      line = max(line, max(zebraZone * stripes * 0.92, stopLine * 0.85));
    }
    alb *= mix(0.76, 1.0, smoothstep(0.0, 0.45, width * 0.5 - abs(x)));
    float paintWear = mix(1.0, clamp(gravel.r * 4.0 + 0.46, 0.44, 0.98), relief);
    line *= paintWear;
    yellow *= paintWear;
    alb = mix(alb, vec3(0.65, 0.64, 0.61), clamp(line, 0.0, 1.0) * mk * 0.92);
    alb = mix(alb, vec3(0.84, 0.62, 0.10), clamp(yellow, 0.0, 1.0) * mk * 0.92);
    lampF = step(cls, 5.5) * exp(-sq((fract(v / 36.0) - 0.5) * 4.2));
  } else if (cls < 7.5) {
    vec2 tl = fract(vec2(x, v) / 0.9);
    float mortar = smoothstep(0.0, 0.055, tl.x) * smoothstep(0.0, 0.055, tl.y);
    float tint = 0.92 + 0.16 * vnoise(floor(vec2(x, v) / 0.9) * 1.9);
    alb = vec3(0.42, 0.35, 0.28) * nz * tint * (0.82 + 0.18 * mortar) * mix(1.0, grain, nearD);
    alb = mix(alb, vec3(0.56, 0.52, 0.46), (1.0 - smoothstep(0.22, 0.28, width * 0.5 - abs(x))) * mk);
    lampF = exp(-sq((fract(v / 22.0) - 0.5) * 4.0));
  } else if (cls < 8.5) {
    vec2 tl = fract(vec2(x, v) / 0.65);
    float mortar = smoothstep(0.0, 0.06, tl.x) * smoothstep(0.0, 0.06, tl.y);
    alb = vec3(0.38, 0.36, 0.33) * nz * (0.86 + 0.14 * mortar);
    if (bit(vAttr.z, 32.0) > 0.5) alb *= 0.72 + 0.28 * step(0.45, fract(v / 0.45));
    lampF = 0.45 * exp(-sq((fract(v / 28.0) - 0.5) * 4.0));
  } else if (cls < 9.5) {
    float elevated = bit(vAttr.z, 1.0);
    alb = mix(vec3(0.09, 0.30, 0.24), vec3(0.08, 0.36, 0.28), elevated) * nz * mix(1.0, grain, nearD);
    float edge = 1.0 - smoothstep(0.04, 0.08, abs(abs(x) - (width * 0.5 - 0.14)));
    float dash = (1.0 - smoothstep(0.03, 0.06, abs(x))) * step(fract(v / 5.5), 0.45);
    float icon = nearD > 0.05 ? bikeIcon(vec2(x, mod(v, 18.0) - 9.0)) : 0.0;
    alb = mix(alb, vec3(0.84, 0.86, 0.84), clamp(max(max(edge, dash * 0.85), icon), 0.0, 1.0) * mk);
    float rimGlow = elevated * smoothstep(width * 0.5 - 0.48, width * 0.5 - 0.08, abs(x));
    lampF = max(0.55 * exp(-sq((fract(v / 28.0) - 0.5) * 4.0)), rimGlow * 0.85);
    gloss = mix(0.24, 0.30, elevated);
  } else if (cls < 10.5) {
    alb = vec3(0.40, 0.33, 0.24) * nz * mix(1.0, grain, nearD); gloss = 0.1;
  } else if (cls < 11.5) {
    alb = vec3(0.26, 0.24, 0.22) * nz * (0.8 + 0.2 * step(0.35, fract(v / 0.65)));
    alb = mix(alb, vec3(0.58, 0.60, 0.64), step(abs(abs(x) - 0.72), 0.06) * mk); gloss = 0.18;
  } else if (cls < 20.5) {
    vec2 tl = fract(vec2(x, v) / 0.6);
    float mortar = smoothstep(0.0, 0.055, tl.x) * smoothstep(0.0, 0.055, tl.y);
    float tint = 0.93 + 0.14 * vnoise(floor(vec2(x, v) / 0.6) * 2.1);
    alb = vec3(0.42, 0.40, 0.37) * nz * tint * (0.85 + 0.15 * mortar) * mix(1.0, grain, nearD);
    float blindMask = 1.0 - smoothstep(0.15, 0.18, abs(x + width * 0.22));
    float ribs = 0.84 + 0.16 * sin(x * 85.0);
    alb = mix(alb, vec3(0.68, 0.54, 0.12) * ribs, blindMask * nearD * 0.85);
    float curbRim = 1.0 - smoothstep(0.12, 0.17, width * 0.5 - abs(x));
    alb = mix(alb, vec3(0.56, 0.55, 0.52), curbRim * mk * 0.75);
    lampF = 0.75 * exp(-sq((fract(v / 32.0) - 0.5) * 4.0));
    gloss = 0.22;
  } else if (cls < 21.5) {
    alb = vec3(0.46, 0.135, 0.105) * nz * mix(1.0, grain, nearD);
    float edge = 1.0 - smoothstep(0.04, 0.075, abs(abs(x) - (width * 0.5 - 0.13)));
    float centerDash = (1.0 - smoothstep(0.03, 0.06, abs(x))) * step(fract(v / 5.0), 0.46);
    float icon = nearD > 0.03 ? bikeIcon(vec2(x, mod(v, 16.0) - 8.0)) : 0.0;
    float mark = clamp(max(max(edge, centerDash * 0.85), icon), 0.0, 1.0);
    alb = mix(alb, vec3(0.88, 0.88, 0.86), mark * mk * 0.94);
    n = normalize(vec3((vnoise(vW.xz * 15.0) - 0.5) * 0.05 * nearD, 1.0, (vnoiseG(vW.xz * 15.0) - 0.5) * 0.05 * nearD));
    lampF = 0.85 * exp(-sq((fract(v / 30.0) - 0.5) * 3.8));
    gloss = 0.26;
  } else if (cls < 22.5) {
    float plankIdx = floor(v / 0.24);
    float plankV = fract(v / 0.24);
    float plankFade = 1.0 - smoothstep(16.0, 48.0, dist);
    float gap = mix(0.86, smoothstep(0.0, 0.09, plankV) * smoothstep(1.0, 0.91, plankV), plankFade);
    float woodVar = 0.86 + 0.28 * vnoise(vec2(plankIdx * 1.7, floor((x + 4.0) / 1.8) * 3.1));
    float fiber = 0.94 + 0.12 * vnoiseG(vec2(x * 9.0, plankIdx * 2.3));
    vec3 teak = mix(vec3(0.36, 0.22, 0.12), vec3(0.49, 0.31, 0.16), woodVar * 0.78);
    // Subtle sun-bleached coastal boardwalk patina & hidden joist fastener line
    float sunBleach = 0.08 * smoothstep(0.2, 0.9, vnoise(vW.xz * 0.18));
    float joist = (1.0 - smoothstep(0.0, 0.06, abs(fract((x + 4.0) / 1.8) - 0.5))) * 0.14 * plankFade;
    alb = mix(teak, vec3(0.56, 0.45, 0.34), sunBleach) * fiber * (0.25 + 0.75 * gap) * (1.0 - joist);
    float trim = 1.0 - smoothstep(0.11, 0.15, width * 0.5 - abs(x));
    alb = mix(alb, vec3(0.28, 0.17, 0.09), trim * 0.65);
    n = normalize(vec3(0.0, 1.0, (step(0.92, plankV) - step(plankV, 0.08)) * 0.22 * plankFade));
    lampF = 0.8 * exp(-sq((fract(v / 26.0) - 0.5) * 3.6));
    gloss = 0.20;
  } else if (cls < 23.5) {
    float gPat = fbm3(vW.xz * 0.55);
    alb = mix(vec3(0.10, 0.24, 0.075), vec3(0.20, 0.38, 0.12), gPat) * (0.86 + 0.28 * grain);
    float rim = 1.0 - smoothstep(0.11, 0.16, width * 0.5 - abs(x));
    alb = mix(alb, vec3(0.50, 0.49, 0.46) * nz, rim);
    n = normalize(vec3((vnoise(vW.xz * 8.0) - 0.5) * 0.2 * nearD, 1.0, (vnoiseG(vW.xz * 8.0) - 0.5) * 0.2 * nearD));
    gloss = 0.05;
  } else if (cls < 24.5) {
    float blockF = smoothstep(0.0, 0.05, fract(v / 1.0));
    float alt = step(0.5, fract(v / 2.0));
    alb = mix(vec3(0.56, 0.55, 0.52), vec3(0.46, 0.45, 0.43), alt * 0.35) * nz * (0.86 + 0.14 * blockF);
    gloss = 0.12;
  } else {
    // 厦门山海健康步道（云海线/林海线）经典暖陶红防滑透水彩色空中步道 + 银白收边 + 夜间护栏底脚暖光漫反射
    float agg = 0.90 + 0.20 * vnoiseB(vW.xz * 18.0);
    vec3 terra = mix(vec3(0.46, 0.19, 0.13), vec3(0.54, 0.24, 0.16), 0.5 + 0.5 * vnoise(vW.xz * 0.8));
    alb = terra * nz * mix(1.0, agg, nearD);
    float edgeBand = 1.0 - smoothstep(0.16, 0.21, width * 0.5 - abs(x));
    float innerTrim = 1.0 - smoothstep(0.025, 0.05, abs(abs(x) - (width * 0.5 - 0.26)));
    float centerDash = (1.0 - smoothstep(0.025, 0.055, abs(x))) * step(fract(v / 6.0), 0.42);
    float expJoint = 1.0 - smoothstep(0.0, 0.04, abs(fract(v / 8.0) - 0.5) * 8.0);
    alb *= 1.0 - 0.18 * expJoint * nearD;
    alb = mix(alb, vec3(0.76, 0.77, 0.78), edgeBand * 0.92);
    alb = mix(alb, vec3(0.92, 0.90, 0.86), clamp(max(innerTrim * 0.85, centerDash * 0.75), 0.0, 1.0) * mk);
    n = normalize(vec3((vnoise(vW.xz * 16.0) - 0.5) * 0.06 * nearD, 1.0, (vnoiseG(vW.xz * 16.0) - 0.5) * 0.06 * nearD));
    float rimWash = smoothstep(width * 0.5 - 0.65, width * 0.5 - 0.08, abs(x));
    lampF = max(0.45 * exp(-sq((fract(v / 24.0) - 0.5) * 3.8)), rimWash * 0.95);
    gloss = 0.24;
  }
  float tunnel = bit(vAttr.z, 2.0);
  float sh = tunnel > 0.5 ? 1.0 : shadowAt(vW, n);
  vec3 col = shadeSh(alb * mix(1.0, 0.62, uWet), n, sh) * (1.0 - tunnel) + alb * vec3(1.0, 0.85, 0.6) * 0.55 * tunnel;
  col += alb * headlight(vW, n);
  // Break the water film at aggregate peaks, retaining a continuous sheen in depressions.
  float basin = vnoise(vW.xz * 0.34) * 0.63 + vnoiseG(vW.xz * 1.57) * 0.27 + grain * 0.10;
  float puddle = smoothstep(0.39, 0.66, basin - length(n.xz) * 0.58) * uWet;
  float g = uWet * (0.25 + 0.75 * puddle) * gloss / 0.35 * (1.0 - tunnel);
  vec3 faceNormal = cross(dFdx(vRoadRelative), dFdy(vRoadRelative));
  if (faceNormal.y < 0.0) faceNormal = -faceNormal;
  vec3 roadNormal = dot(faceNormal, faceNormal) > 1e-20 ? normalize(faceNormal) : vec3(0.0, 1.0, 0.0);
  // 雨滴涟漪扰动（雨天湿路面高频水波纹）
  float ripple = sin(length(fract(vW.xz * 0.65) - 0.5) * 34.0 - uTime * 11.0) * smoothstep(0.15, 0.7, uFx.z) * puddle * nearD;
  float waveAmp = 0.055 * (1.0 + uFx.z * 2.5);
  vec3 wetDetail = vec3((vnoise(vW.xz * 1.7 + uTime * 0.6) - 0.5) * waveAmp + ripple * 0.035,
                        0.0,
                        (vnoiseG(vW.xz * 1.7 - uTime * 0.5) - 0.5) * waveAmp - ripple * 0.035);
  vec3 wetTangentDetail = wetDetail - roadNormal * dot(roadNormal, wetDetail);
  vec3 rn = normalize(roadNormal + wetTangentDetail + vec3(n.x, 0.0, n.z) * (0.62 - puddle * 0.53));
  vec3 R = reflect(-V, rn);
  float fres = 0.05 + 0.95 * powS(1.0 - clamp(dot(V, rn), 0.0, 1.0), 4.0);
  col = mix(col, skyBase(R, uSunDir), clamp(fres * g * 1.3, 0.0, 0.92));
  col += uSunColor * powS(max(dot(R, uLightDir), 0.0), 180.0) * g * 2.5;
  vec3 Hh = normalize(uLightDir + V);
  col += uSunColor * powS(max(dot(n, Hh), 0.0), 36.0) * gloss * 0.22 * (1.0 - uWet) * (1.0 - tunnel) * sh;
  vec3 lamp = vec3(1.0, 0.74, 0.40) * uNight * lampF * (1.0 - tunnel);
  col += alb * lamp * 3.6 + lamp * (0.04 + g * 0.55 * fres);
  // 湿路面夜间路灯与城市霓虹/建筑灯光拉长倒影 + 车灯水面高光
  if (g > 0.02 && uNight > 0.05) {
    float streakV = exp(-sq((fract(v / 32.0) - 0.5) * 2.3)) * (0.55 + 0.45 * smoothstep(width * 0.12, width * 0.48, abs(x)));
    float neonBand = 0.5 + 0.5 * sin(v * 0.28 + vW.x * 0.07);
    vec3 neonCol = mix(vec3(1.0, 0.42, 0.20), vec3(0.24, 0.74, 1.0), smoothstep(0.35, 0.78, vnoise(floor(vW.xz * 0.05) * 1.7)));
    vec3 streakCol = mix(vec3(1.0, 0.76, 0.42), neonCol, neonBand * 0.45);
    float micro = 0.65 + 0.35 * vnoiseB(vec2(x * 3.5, v * 0.55 + uTime * 0.3));
    col += streakCol * streakV * g * fres * uNight * micro * 1.65;
    if (uHeadOn > 0.01) {
      vec3 toH = normalize(uHeadPos - vW);
      float headSpec = powS(max(dot(R, toH), 0.0), 42.0) * smoothstep(55.0, 4.0, length(uHeadPos - vW));
      col += vec3(1.0, 0.94, 0.82) * headSpec * g * uHeadOn * 2.2;
    }
  }
  col = applyFog(col, toF);
  // The opaque HDR target reserves inverse alpha for the wet asphalt reflection pass.
  float reflection = cls < 6.5 ? clamp((0.16 + 1.2 * fres) * g, 0.0, 0.88) : 0.0;
  gl_FragColor = vec4(safeHDR(col), 1.0 - reflection);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const BLD_V = /* glsl */ `
attribute vec3 fac; varying vec3 vFac; varying vec3 vN; varying vec3 vW; varying vec3 vC;
void main() { vFac = fac; vN = normal; vC = color; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const BLD_F = /* glsl */ `
precision highp float;
varying vec3 vFac; varying vec3 vN; varying vec3 vW; varying vec3 vC;
uniform sampler2D uPlaster, uPlasterNormal;
uniform float uPlasterReady;
${ENV_PARS}
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 interiorParallax(vec2 wuv, vec3 V, vec3 n, vec2 cellId, float rnd, float glassy, float lit, vec3 roomWarm) {
  vec3 T = normalize(vec3(-n.z, 0.0, n.x) + vec3(1e-5, 0.0, 0.0));
  vec3 B = vec3(0.0, 1.0, 0.0);
  float roomDepth = mix(1.35, 1.95, glassy);
  vec3 p0 = vec3(wuv * 2.0 - 1.0, 0.0);
  vec3 rd = vec3(-dot(V, T), -dot(V, B), -max(dot(V, n), 0.10));
  float tx = ((rd.x > 0.0 ? 1.0 : -1.0) - p0.x) / (abs(rd.x) > 1e-4 ? rd.x : 1e-4);
  float ty = ((rd.y > 0.0 ? 1.0 : -1.0) - p0.y) / (abs(rd.y) > 1e-4 ? rd.y : 1e-4);
  float tz = -roomDepth / rd.z;
  float tHit = min(min(tx, ty), tz);
  vec3 hit = p0 + rd * tHit;
  float zNorm = clamp(-hit.z / roomDepth, 0.0, 1.0);
  float rSeed = h21(cellId + vec2(rnd * 37.0, 13.7));
  vec3 wallCol = mix(vec3(0.76, 0.72, 0.64), mix(vec3(0.66, 0.72, 0.76), vec3(0.82, 0.78, 0.72), step(0.5, rSeed)), glassy * 0.65 + 0.25);
  vec3 floorCol = mix(vec3(0.36, 0.25, 0.16), vec3(0.42, 0.44, 0.48), glassy);
  vec3 ceilCol = vec3(0.88, 0.88, 0.86);
  vec3 surf = wallCol;
  float lampEmis = 0.0;
  if (ty <= tx && ty <= tz) {
    if (rd.y > 0.0) {
      surf = ceilCol * (0.85 - 0.20 * zNorm);
      vec2 lp = vec2(hit.x, (zNorm - 0.5) * 2.0);
      float fixture = glassy > 0.5
        ? (step(abs(lp.x), 0.52) * step(abs(fract(zNorm * 2.0) - 0.5), 0.18))
        : smoothstep(0.42, 0.14, length(lp));
      lampEmis = fixture * (0.95 + 0.55 * lit);
    } else {
      float rug = smoothstep(0.68, 0.58, max(abs(hit.x), abs(zNorm - 0.52) * 1.7));
      surf = mix(floorCol, floorCol * vec3(1.18, 0.96, 0.85), rug * (1.0 - glassy) * 0.45);
    }
  } else if (tz <= tx && tz <= ty) {
    float furn = step(hit.y, -0.22) * (0.55 + 0.45 * step(0.35, h21(cellId + vec2(3.1, 9.4))));
    float frameArt = step(abs(hit.x), 0.34) * step(0.08, hit.y) * step(hit.y, 0.54) * step(0.42, rSeed);
    surf = mix(wallCol * 0.78, wallCol * 0.38, furn * 0.7);
    surf = mix(surf, vec3(0.54, 0.46, 0.38), frameArt * 0.55);
  } else {
    surf = wallCol * (0.72 - 0.16 * zNorm);
  }
  float cornerAO = mix(0.68, 1.0, smoothstep(0.0, 0.25, 1.0 - max(abs(hit.x), abs(hit.y)) * 0.75)) * (1.0 - 0.28 * zNorm);
  vec3 dayLight = (uAmbSky * 0.42 + uSunColor * 0.14 + vec3(0.05)) * (1.0 - 0.45 * zNorm);
  vec3 nightLight = roomWarm * lit * (0.95 + 0.45 * (1.0 - zNorm));
  return surf * cornerAO * (dayLight + nightLight) + roomWarm * lampEmis * lit * 1.65;
}
void main() {
  vec3 n = normalize(vN + vec3(1e-5)); vec3 toF = vW - cameraPosition; float dist = length(toF); vec3 V = -toF / max(dist, 0.001);
  float seed = vFac.z; vec3 alb = vC, emis = vec3(0.0), col;
  if (seed < -2.5) {
    // 夜间建筑景观灯带（白天呈银白/香槟金构件，黄昏与夜晚自动亮起暖金光带）
    float glowAmt = smoothstep(0.06, 0.62, uNight);
    float shL = shadowAt(vW, n);
    vec3 dayCol = shadeSh(vec3(0.86, 0.84, 0.80), n, shL);
    col = mix(dayCol, vC * 2.35, glowAmt);
  } else if (seed < -1.5) { col = vC * 2.2; }
  else {
    float nearB = 1.0 - smoothstep(140.0, 620.0, dist);
    float texN = 0.92 + 0.16 * vnoise(vW.xz * 0.55 + vW.y * 0.42);
    float fineN = 0.95 + 0.10 * vnoiseB(vW.xz * 3.2 + vW.y * 2.7);
    // Reduce the chalk-white glare of sunlit masonry, keeping glass and light strips separate.
    alb = mix(alb, vec3(dot(alb, vec3(0.21, 0.72, 0.07))), 0.19);
    alb *= texN * mix(1.0, fineN, nearB) * 0.58;
    vec3 facadeN = n;
    // 近景建筑墙面微凹凸法线扰动（模拟花岗岩/真石漆/闽南红砖灰缝立体受光）
    if (nearB > 0.05 && abs(n.y) < 0.5) {
      vec3 wallT = normalize(vec3(-n.z, 0.0, n.x) + vec3(1e-5, 0.0, 0.0));
      vec2 wallUv = vec2(dot(vW.xz, wallT.xz), vW.y) / 4.25 + fract(seed) * 7.1;
      vec3 plaster = texture2D(uPlaster, wallUv).rgb;
      vec2 relief = texture2D(uPlasterNormal, wallUv).rg * 2.0 - 1.0;
      float worn = uPlasterReady * nearB * (1.0 - smoothstep(90.0, 220.0, dist));
      float stain = clamp(dot(plaster, vec3(.22,.7,.08)) * 4.25, .26, 1.34);
      alb *= mix(1.0, stain, worn * .75);
      n = normalize(n + (wallT * relief.x + vec3(0,relief.y,0)) * .46 * worn);
    }
    if (abs(n.y) > 0.5) {
      vec2 rGrid = fract(vW.xz / 3.5);
      float rSeam = smoothstep(0.0, 0.035, rGrid.x) * smoothstep(0.0, 0.035, rGrid.y);
      alb *= mix(1.0, (0.90 + 0.10 * rSeam) * (0.92 + 0.16 * vnoise(vW.xz * 2.1)), nearB);
    }
    float contactAO = abs(n.y) < 0.5 && seed >= 0.0 ? mix(0.66, 1.0, smoothstep(0.0, 4.2, vFac.y)) : 1.0;
    float sh = dist < 340.0 ? shadowAt(vW, n) : 1.0;
    col = shadeSh(alb, n, sh);
    if (seed >= 0.0 && abs(n.y) < 0.5) {
      float type = floor(seed), rnd = fract(seed), glassy = step(2.5, type) * step(type, 3.5), ind = step(3.5, type) * step(type, 4.5);
      float hist = step(1.5, type) * step(type, 2.5) + step(4.5, type) * step(type, 5.5);
      float hotel = step(7.5, type) * step(type, 8.5);
      float modernGlass = clamp(glassy + hotel * 0.65, 0.0, 1.0);
      float module = h21(vec2(rnd * 131.0, type));
      float fh = mix(3.05 + 0.43 * module, 3.95, glassy);
      float ww = mix(2.5 + 1.65 * module, 2.45, glassy);
      vec2 cell = vec2(vFac.x / ww, vFac.y / fh), id = floor(cell), f = fract(cell);
      float spandrel = (1.0 - smoothstep(0.04, 0.13, f.y)) * nearB;
      float pilaster = (1.0 - smoothstep(0.03, 0.09, min(f.x, 1.0 - f.x))) * nearB;
      col *= mix(1.0, 0.84, spandrel * (0.55 + 0.45 * modernGlass));
      col *= mix(1.0, 0.91, pilaster * (0.4 + 0.45 * hist));
      if (hist > 0.5 && nearB > 0.05) {
        float cornice = 1.0 - smoothstep(0.0, 0.08, abs(f.y - 0.94));
        col = mix(col, col * 1.16 + vec3(0.045, 0.04, 0.03), cornice * nearB * 0.70);
        // Minnan red-brick running-bond masonry (闽南红砖/燕尾古厝肌理) on warm brick-toned historic facades
        if (vC.r > vC.b * 1.12) {
          float bRow = floor(vFac.y * 5.5);
          vec2 bUv = vec2(fract(vFac.x * 2.4 + mod(bRow, 2.0) * 0.5), fract(vFac.y * 5.5));
          float mortar = smoothstep(0.0, 0.09, bUv.x) * smoothstep(0.0, 0.14, bUv.y);
          float brickTone = 0.88 + 0.24 * h21(vec2(floor(vFac.x * 2.4 + mod(bRow, 2.0) * 0.5), bRow));
          col = mix(col * vec3(0.76, 0.74, 0.70), col * brickTone, mix(1.0, mortar, nearB * 0.65));
        }
      }
      float podium = 1.0 - smoothstep(3.4, 3.8, vFac.y);
      float awning = smoothstep(3.1, 3.35, vFac.y) * (1.0 - smoothstep(3.55, 3.8, vFac.y));
      col = mix(col, col * vec3(0.78, 0.77, 0.75), podium * 0.45);
      col *= mix(1.0, 0.52, awning * nearB);
      // Nanyang arcade (南洋骑楼) arched colonnade recess & warm corridor light on ground floor
      if (hist > 0.5 && podium > 0.05 && nearB > 0.05) {
        float archX = (f.x - 0.5) * 2.0;
        float archH = 2.15 + sqrt(max(0.0, 1.0 - archX * archX * 1.65)) * 0.85;
        float inArch = step(abs(archX), 0.74) * (1.0 - smoothstep(archH - 0.12, archH + 0.06, vFac.y)) * step(0.1, vFac.y);
        col *= mix(1.0, 0.34, inArch * podium * nearB);
        emis += vec3(1.0, 0.72, 0.36) * inArch * podium * nearB * uNight * 0.48;
      }

      vec2 lo = mix(vec2(0.19, 0.26), vec2(0.05, 0.13), modernGlass);
      vec2 hi = mix(vec2(0.81, 0.83), vec2(0.95, 0.92), modernGlass);
      float inset = (module - .45) * (1.0 - modernGlass);
      lo += vec2(.18, .21) * inset;
      hi.x -= .18 * inset;
      float winRaw = step(lo.x, f.x) * step(f.x, hi.x) * step(lo.y, f.y) * step(f.y, hi.y) * step(3.6, vFac.y) * (1.0 - ind * step(0.3, fract(id.y * 0.5)));
      vec2 wuv = clamp((f - lo) / max(hi - lo, vec2(0.01)), 0.0, 1.0);
      float frame = max(1.0 - smoothstep(0.035, 0.075, min(wuv.x, 1.0 - wuv.x)), 1.0 - smoothstep(0.045, 0.09, min(wuv.y, 1.0 - wuv.y)));
      float mullion = (1.0 - smoothstep(0.025, 0.05, abs(wuv.x - 0.5))) * (0.75 + 0.25 * modernGlass)
                    + (1.0 - smoothstep(0.025, 0.05, abs(wuv.y - 0.62))) * (1.0 - modernGlass) * 0.6;
      float lintelSh = (1.0 - smoothstep(0.78, 0.98, wuv.y)) * 0.35 * nearB;
      float sillLit = step(abs(f.y - lo.y + 0.03), 0.055) * step(lo.x - 0.04, f.x) * step(f.x, hi.x + 0.04) * step(3.6, vFac.y);
      col += uSunColor * 0.08 * sillLit * nearB * (1.0 - modernGlass);
      float balcony = (1.0 - modernGlass) * (1.0 - ind) * step(0.5, h21(vec2(id.x, rnd * 19.0))) * step(0.14, f.y) * step(f.y, 0.28) * step(0.15, f.x) * step(f.x, 0.85) * step(3.6, vFac.y);
      col *= mix(1.0, 0.62, balcony * nearB);

      float pane = winRaw * (1.0 - clamp(max(frame, mullion * nearB), 0.0, 1.0));
      float frameMask = winRaw * clamp(max(frame, mullion * nearB), 0.0, 1.0);
      float lod = 1.0 - smoothstep(480.0, 2500.0, dist);
      // 真实有机夜景亮灯分布：按楼层聚类 + 单户随机 + 多色温强弱层次，告别整齐划一的亮黄格子
      float floorBias = 0.55 + 0.45 * h21(vec2(id.y, rnd * 47.3));
      float hh = h21(id + rnd * 91.7), frac = uNight * mix(0.36, 0.28, glassy) * floorBias * (0.65 + 0.65 * h21(vec2(rnd, 3.0)));
      float litRaw = step(hh, frac);
      float litDim = 0.45 + 0.55 * h21(id + vec2(31.7, rnd * 19.3));
      float lit = litRaw * litDim;
      float blindH = 0.22 + 0.58 * h21(id + vec2(17.3, rnd * 31.0));
      float curtain = smoothstep(blindH - 0.08, blindH + 0.08, wuv.y);
      float roomTone = h21(id + vec2(7.0, 2.0));
      vec3 warm = mix(vec3(1.0, 0.62, 0.26), mix(vec3(1.0, 0.86, 0.64), vec3(0.68, 0.84, 1.0), step(0.76, roomTone)), clamp(step(0.42, roomTone) + glassy * 0.35, 0.0, 1.0));
      // Per-pane micro normal tilt on curtain-wall glass for authentic architectural reflection break-up
      vec3 paneN = facadeN;
      if (modernGlass > 0.25 && nearB > 0.05) {
        vec3 pT = normalize(vec3(-facadeN.z, 0.0, facadeN.x) + vec3(1e-5, 0.0, 0.0));
        float tiltU = (h21(id + vec2(rnd * 13.0, 5.1)) - 0.5) * 0.075 * modernGlass * nearB;
        float tiltV = (h21(id + vec2(9.7, rnd * 23.0)) - 0.5) * 0.055 * modernGlass * nearB;
        paneN = normalize(facadeN + pT * tiltU + vec3(0.0, 1.0, 0.0) * tiltV);
      }
      vec3 R = reflect(-V, paneN); R.y = abs(R.y);
      float fr = 0.08 + 0.92 * powS(1.0 - max(dot(paneN, V), 0.0), 4.0);
      float paraFade = 1.0 - smoothstep(140.0, 340.0, dist);
      float parallaxWeight = paraFade * smoothstep(0.10, 0.20, pane);
      vec3 roomCol = mix(vec3(0.035, 0.05, 0.075), vec3(0.11, 0.10, 0.09), curtain * 0.45) * (uAmbSky + uSunColor * 0.25 + 0.08);
      if (parallaxWeight > 0.0) {
        vec3 pRoom = interiorParallax(wuv, V, facadeN, id, rnd, modernGlass, lit, warm);
        vec3 blindCol = mix(vec3(0.16, 0.15, 0.14) * (uAmbSky + 0.16), warm * 0.42, lit) * (0.85 + 0.15 * sin(wuv.y * 42.0));
        pRoom = mix(pRoom, blindCol, curtain * 0.38);
        roomCol = mix(roomCol, pRoom, parallaxWeight);
      }
      vec3 skyRefl = skyBase(R, uSunDir) * mix(1.0, 0.68, uNight * 0.5);
      float reflAmt = mix(0.28 + 0.60 * fr, 0.12 + 0.28 * fr, lit * uNight);
      vec3 glass = mix(roomCol, skyRefl, reflAmt) + uSunColor * powS(max(dot(R, uLightDir), 0.0), 42.0) * (1.15 - 0.55 * lit * uNight);
      glass *= (1.0 - lintelSh) * mix(.64, 1.13, hh);
      float recess = smoothstep(0.02, 0.22, min(min(wuv.x, 1.0-wuv.x), 1.0-wuv.y));
      glass *= mix(1.0, 0.55 + 0.45 * recess, nearB);
      col = mix(col, glass, pane * mix(0.35, 1.0, lod) * mix(0.84, 1.0, modernGlass));
      vec3 mullionCol = shade(mix(vec3(0.16, 0.18, 0.20), vec3(0.38, 0.42, 0.46), modernGlass), n);
      mullionCol += uSunColor * powS(max(dot(reflect(-V, n), uLightDir), 0.0), 22.0) * 0.32 * modernGlass;
      col = mix(col, mullionCol, frameMask * nearB * 0.88);
      float roomGlow = (0.45 + 0.55 * (1.0 - curtain * 0.55)) * (0.72 + 0.28 * sin(wuv.y * 3.14159));
      emis += warm * pane * lit * roomGlow * mix(1.05, 0.44, paraFade) * mix(0.55, 1.0, lod) + warm * frac * 0.09 * (1.0 - lod) * step(3.6, vFac.y);
      // 夜间街道底商与路灯向上漫反射暖光，赋予城市峡谷真实光影层次
      if (uNight > 0.05) {
        float streetBounce = exp(-max(vFac.y, 0.0) * 0.14) * uNight;
        col += alb * vec3(1.0, 0.66, 0.34) * streetBounce * 0.42;
      }
      float hasShop = step(0.5, type) * step(type, 1.5) * step(0.42, rnd) + glassy + hotel;
      if (hasShop > 0.5 && vFac.y >= 0.0 && vFac.y < 3.4 && nearB > 0.0) {
        float y = vFac.y;
        float x = abs(f.x - 0.5) * ww;
        float entry = 1.0 - step(1.0, mod(id.x + floor(rnd * 3.0), 3.0));
        float sill = mix(0.39, 0.045, entry);
        float halfWidth = ww * 0.5 - 0.17;
        float edge = min(halfWidth - x, min(y - sill, 3.02 - y));
        float openBay = smoothstep(0.0, 0.025, edge);
        float frameDist = min(edge, min(x, abs(y - 2.37)));
        float glazing = smoothstep(0.026, 0.052, frameDist);
        float pull = entry * (1.0 - smoothstep(0.012, 0.026, abs(x - 0.115))) * step(abs(y - 1.12), 0.32);
        vec2 bayUV = clamp(vec2((f.x * ww - 0.17) / (2.0 * halfWidth), (y - sill) / (3.02 - sill)), 0.0, 1.0);
        vec3 shopWarm = mix(vec3(1.0, 0.62, 0.31), vec3(1.0, 0.88, 0.72), h21(vec2(floor(id.x / 3.0), rnd)));
        vec3 inside = vec3(0.055, 0.072, 0.084) + shopWarm * (0.29 * uNight);
        if (paraFade > 0.0 && glazing > 0.0) {
          vec3 shop = interiorParallax(bayUV, V, facadeN, vec2(id.x, 0.0), rnd, 1.0, 0.17 + uNight * 0.73, shopWarm);
          inside = mix(inside, shop, paraFade);
        }
        vec3 displayGlass = mix(inside, skyRefl, 0.13 + 0.58 * fr);
        vec3 metal = shade(vec3(0.055, 0.066, 0.075), facadeN) + skyRefl * 0.055;
        vec3 bay = mix(metal, displayGlass, glazing);
        bay = mix(bay, vec3(0.31, 0.30, 0.27) + skyRefl * 0.38, pull);
        float joint = 1.0 - smoothstep(0.005, 0.016, abs(fract(y / 0.53 + 0.5) - 0.5));
        vec3 stone = col * (0.69 - 0.16 * joint) * (1.0 - 0.26 * step(3.02, y));
        col = mix(col, mix(stone, bay, openBay), nearB);
        emis += shopWarm * uNight * nearB * (1.0 - smoothstep(0.013, 0.038, abs(y - 3.13)));
      }
    }
    col *= contactAO;
    col += alb * headlight(vW, n) * 0.65;
    col += emis;
  }
  col = applyFog(col, toF);
  gl_FragColor = vec4(safeHDR(col), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const TREE_V = /* glsl */ `
attribute float sway; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vS; varying vec2 vBlade;
uniform vec3 uWind; uniform float uTime;
void main() {
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
  m = m * instanceMatrix;
  #endif
  vec4 w = m * vec4(position, 1.0);
  float s = max(sway, 0.0), ws = uWind.z;
  float ph = uTime * (1.2 + ws * 0.09) + w.x * 0.07 + w.z * 0.05;
  vec2 bend = uWind.xy * (ws * 0.012 * (1.0 + 0.6 * sin(ph)) + 0.015 * sin(ph * 1.7)) * s * s;
  w.xz += bend * 6.0; w.y -= length(bend) * 2.0 * s;
  vC = color;
  #ifdef USE_INSTANCING_COLOR
  vC *= instanceColor;
  #endif
  vBlade = uv; vS = sway; vW = w.xyz; vN = normalize(mat3(m) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const TREE_F = /* glsl */ `
precision highp float;
varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vS; varying vec2 vBlade;
${ENV_PARS}
void main() {
  vec3 toF = vW - cameraPosition; float dist = length(toF); vec3 V = -toF / max(dist, 0.001);
  vec3 n = normalize(vN + vec3(1e-5)); if (!gl_FrontFacing) n = -n;
  vec3 col;
  if (vS < -0.5) col = vC * (0.25 + 3.0 * uNight);
  else {
    float sh = dist < 165.0 ? mix(1.0, shadowAt(vW, n), 0.65) : 1.0;
    float nl = max(dot(n, uLightDir), 0.0) * 0.82 + 0.18 * max(dot(-n, uLightDir), 0.0);
    float crownAO = mix(0.58, 1.18, clamp(vS, 0.0, 1.0)) * mix(0.76, 1.14, n.y * 0.5 + 0.5);
    float leafMicro = 0.82 + 0.34 * vnoise(vW.xz * 2.25 + vW.y * 1.35) + 0.10 * (vnoiseG(vW.xz * 5.8) - 0.5);
    float dapple = clamp(leafMicro, 0.70, 1.24);
    // Subtle vertical bark crevice shading on trunks/roots (vS < 0.22)
    float barkCrevice = mix(0.76 + 0.32 * vnoise(vec2(atan(n.z, n.x) * 4.5, vW.y * 2.8)), 1.0, smoothstep(0.14, 0.26, vS));
    vec3 leafAlb = vC * crownAO * dapple * barkCrevice;
    if (vBlade.x > 0.0) {
      // Split each swaying frond into staggered, tapering leaflets. Filter to solid coverage at distance.
      float edge = abs(vBlade.y);
      float rib = vBlade.x * 57.0 + edge * edge * 0.7 + step(0.0, vBlade.y) * 0.43;
      float blade = vnoise(vec2(floor(rib), sign(vBlade.y)));
      float gap = abs(fract(rib) - .5);
      float detail = 1.0 - smoothstep(.35, 1.35, fwidth(rib));
      float width = .51 - edge * (.15 + .22 * blade);
      if (edge > .055 && (gap > mix(.51, width, detail) || edge > 1.07 - blade * .25 * detail)) discard;
      leafAlb *= mix(.89, .60 + .56 * blade + gap * .31, detail);
      leafAlb = mix(leafAlb, vec3(.135,.116,.031), (1.0-smoothstep(.01,.06,edge)) * detail);
    }
    vec3 amb = mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5) + vec3(0.05, 0.05, 0.065) * uNight;
    col = leafAlb * (uSunColor * nl * sh + amb * (0.94 + 0.12 * n.y));
    // 叶片逆光次表面散射（SSS）与日光微蜡质光泽
    float backLit = powS(max(dot(normalize(toF + vec3(1e-5)), uLightDir), 0.0), 2.8);
    vec3 sssTint = leafAlb * vec3(1.22, 1.28, 0.68);
    col += sssTint * uSunColor * backLit * (0.64 + 0.36 * sh) * smoothstep(0.18, 0.36, vS);
    vec3 H = normalize(uLightDir + V);
    float leafSpec = powS(max(dot(n, H), 0.0), 28.0) * (0.08 + 0.18 * uWet) * step(0.22, vS) * sh;
    col += uSunColor * leafSpec;
    col += leafAlb * headlight(vW, n) * 0.55;
  }
  col = applyFog(col, toF);
  gl_FragColor = vec4(safeHDR(col), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const GLOW_V = /* glsl */ `
attribute vec3 gcol; varying vec3 vC; varying float vFade; uniform float uNight, uPx, uFogDensity;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0); float d = -mv.z;
  gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uPx * 2.2 / max(d, 1.0), 1.6, 26.0);
  vFade = uNight * exp(-uFogDensity * uFogDensity * d * d * 0.6) * smoothstep(1.0, 3.0, gl_PointSize + 1.0); vC = gcol;
}`;
const GLOW_F = /* glsl */ `
precision highp float; varying vec3 vC; varying float vFade;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(1.0 - r, 0.0001), 2.2) * vFade;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vC * a * 1.6, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// 分扇区实例化远景天际线 HLOD 着色器（3–32 km 跨海天际线与 12,000 m 高空俯瞰专用）
const HLOD_V = /* glsl */ `
varying vec3 vN; varying vec3 vW; varying vec3 vC; varying float vH;
void main() {
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
  m = m * instanceMatrix;
  vC = instanceColor;
  #else
  vC = vec3(0.75);
  #endif
  // Opposite BoxGeometry walls differ by a half-turn around Y, including winding and diagonal.
  vec3 local = position;
  vec3 worldNormal = mat3(m) * normal;
  if (normal.y == 0.0 && dot(worldNormal, cameraPosition - m[3].xyz) < 0.0) {
    local.xz = -local.xz;
    worldNormal = -worldNormal;
  }
  vec4 w = m * vec4(local, 1.0);
  vW = w.xyz;
  vN = normalize(worldNormal);
  vH = position.y + 0.5;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const HLOD_F = /* glsl */ `
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec3 vC; varying float vH;
${ENV_PARS}
void main() {
  vec3 n = normalize(vN + vec3(1e-5));
  vec3 toF = vW - cameraPosition;
  vec3 col = shade(vC * 0.80, n);
  if (abs(n.y) < 0.5) {
    // Daytime coastal skyscraper glass glint across Lujiang Strait
    vec3 Vh = normalize(-toF + vec3(1e-5));
    vec3 Rh = reflect(-Vh, n);
    float glint = powS(max(dot(Rh, uLightDir), 0.0), 26.0) * (1.0 - uNight) * smoothstep(0.25, 0.95, vH);
    col += uSunColor * glint * 0.42;
    if (uNight > 0.04) {
      float band = step(0.45, fract(vW.y / 6.5)) * step(0.25, fract((vW.x + vW.z) / 9.0));
      float sparkle = 0.55 + 0.45 * vnoise(floor(vec2((vW.x + vW.z) * 0.12, vW.y * 0.16)));
      vec3 winCol = mix(vec3(1.0, 0.72, 0.36), vec3(0.78, 0.88, 1.0), step(0.65, sparkle));
      col += winCol * uNight * band * sparkle * 0.55;
      // 顶部暖金天际线轮廓冠灯
      col += vec3(1.0, 0.78, 0.42) * uNight * smoothstep(0.94, 0.99, vH) * 1.15;
    }
  }
  col = applyFog(col, toF);
  gl_FragColor = vec4(safeHDR(col), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function surfaceMaps(name: string) {
  const loader = new THREE.TextureLoader();
  let loaded = 0;
  const ready = { value: 0 };
  function map(suffix: string, colorSpace: THREE.ColorSpace) {
    const value = loader.load(`/textures/${name}_${suffix}.jpg`, () => {
      if (++loaded === 2) ready.value = 1;
    });
    value.colorSpace = colorSpace;
    value.wrapS = value.wrapT = THREE.RepeatWrapping;
    value.anisotropy = 4;
    return { value };
  }
  return { diffuse: map("diff", THREE.SRGBColorSpace), normal: map("nor_gl", THREE.NoColorSpace), ready };
}

export function makeMaterials() {
  const { diffuse: uAsphalt, normal: uAsphaltNormal, ready: uAsphaltReady } = surfaceMaps("asphalt_02");
  const { diffuse: uPlaster, normal: uPlasterNormal, ready: uPlasterReady } = surfaceMaps("rough_plaster_03");
  const road = new THREE.ShaderMaterial({ uniforms: { ...env, uAsphalt, uAsphaltNormal, uAsphaltReady }, vertexShader: ROAD_V, fragmentShader: ROAD_F, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  road.addEventListener("dispose", () => {
    uAsphalt.value.dispose();
    uAsphaltNormal.value.dispose();
  });
  const bld = new THREE.ShaderMaterial({ uniforms: { ...env, uPlaster, uPlasterNormal, uPlasterReady }, vertexShader: BLD_V, fragmentShader: BLD_F, vertexColors: true });
  bld.addEventListener("dispose", () => {
    uPlaster.value.dispose();
    uPlasterNormal.value.dispose();
  });
  const tree = new THREE.ShaderMaterial({ uniforms: { ...env }, vertexShader: TREE_V, fragmentShader: TREE_F, vertexColors: true, side: THREE.DoubleSide });
  const glow = new THREE.ShaderMaterial({ uniforms: { ...env, uPx: { value: 900 } }, vertexShader: GLOW_V, fragmentShader: GLOW_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const hlod = new THREE.ShaderMaterial({ uniforms: { ...env }, vertexShader: HLOD_V, fragmentShader: HLOD_F });
  return { road, bld, tree, glow, hlod };
}
