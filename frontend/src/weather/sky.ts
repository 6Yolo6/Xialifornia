// 程序化天空：解析大气渐变 + 光线步进积云 + 卷云 + 远处积雨云塔 + 雨幕 + 体积光 + 星月。不使用任何 HDR 贴图。
import * as THREE from "three";
import { env, ENV_PARS } from "../game/env";

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uCam; uniform float uSteps;
${ENV_PARS}
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.015);
  return (1.0 - g2) / (4.0 * 3.14159265 * powS(denom, 1.5));
}
float cloudJitter(uvec2 pixel) {
  uint seed = pixel.x | (pixel.y << 16u);
  seed = (seed ^ (seed >> 16u)) * 0x7feb352du;
  seed = (seed ^ (seed >> 15u)) * 0x846ca68bu;
  return float(seed ^ (seed >> 16u)) * (1.0 / 4294967296.0) - 0.5;
}
float cloudDensity(vec3 p, float cover, bool cheap) {
  float hf = clamp((p.y - 1500.0) / 1700.0, 0.0, 1.0);
  vec2 q = p.xz * 0.00030 + uCloudOff * 40.0;
  float base = cheap ? fbm3(q * 1.02 + 3.1) : fbm(q);
  // 穹顶状积云：云体越厚的地方云顶越高，云底平直
  float d = (base - mix(0.72, 0.30, cover) - hf * (0.24 - 0.08 * cover)) * 5.0;
  if (!cheap) d -= (1.0 - vnoiseG(p.xz * 0.0027 + vec2(p.y * 0.0011) + uCloudOff * 150.0)) * 0.30 * (0.35 + hf);
  return clamp(d, 0.0, 1.0) * smoothstep(0.0, 0.07, hf);
}
void main() {
  vec3 d = normalize(vDir);
  vec3 sun = uSunDir;
  float se = sun.y;
  vec3 col = skyBase(vec3(d.x, abs(d.y), d.z), sun);
  float day = smoothstep(-0.10, 0.22, se), low = 1.0 - smoothstep(0.02, 0.34, se);
  float cosG = dot(d, sun);
  // 星空与月亮
  if (d.y > 0.0) {
    float nightF = (1.0 - smoothstep(-0.22, -0.05, se)) * (1.0 - uCloud.x * 0.7) * (1.0 - uHaze.y);
    if (nightF > 0.01) {
      vec2 sp = vec2(atan(d.x, d.z + 1e-5), asin(clamp(d.y, -1.0, 1.0))) * 190.0; vec2 id = floor(sp);
      float st = hash21(id); vec2 o = fract(sp) - 0.5 - (vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5) * 0.6;
      col += vec3(0.9, 0.95, 1.0) * step(0.985, st) * (1.0 - smoothstep(0.0, 0.12, length(o))) * nightF * (0.6 + 0.4 * sin(uTime * 3.0 + st * 60.0)) * 1.6 * smoothstep(0.0, 0.2, d.y);
    }
    float moonRise = smoothstep(sin(radians(8.0)), sin(radians(10.0)), uMoonDir.y);
    float moonVisibility = moonRise * (1.0 - smoothstep(-0.12, -0.025, se));
    if (moonVisibility > 0.0) {
      float cm = clamp(dot(d, uMoonDir), 0.0, 1.0), illum = 0.3 + 0.7 * sin(uMoonPhase * 3.14159);
      col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.99988, 0.99993, cm) * 1.4 + powS(cm, 4000.0) * 0.12) * illum * moonVisibility * (1.0 - uHaze.y * 0.8);
    }
  }
  // 太阳圆盘 + 层次化黄金时刻日冕
  vec3 warm = mix(vec3(1.0, 0.30, 0.08), vec3(1.0, 0.93, 0.82), smoothstep(-0.02, 0.35, se)) * mix(uTint, vec3(1.0), smoothstep(0.0, 0.4, se));
  float disc = smoothstep(0.99974, 0.99992, cosG) * smoothstep(0.0, 0.01, d.y);
  float corona = (powS(max(cosG, 0.0), 320.0) * 0.85 + powS(max(cosG, 0.0), 42.0) * 0.22) * smoothstep(-0.08, 0.08, se) * smoothstep(-0.02, 0.06, d.y);
  col += warm * (disc * 8.5 + corona * mix(1.4, 0.55, day)) * (1.0 - uHaze.y * 0.92);
  vec3 sunLit = mix(vec3(1.0, 0.36, 0.10), vec3(1.0, 0.95, 0.86), smoothstep(0.0, 0.30, se)) * mix(uTint, vec3(1.0), smoothstep(0.0, 0.4, se)) * mix(0.0, 1.12, smoothstep(-0.11, 0.07, se));
  float gold = (1.0 - smoothstep(0.04, 0.36, se)) * smoothstep(-0.14, 0.0, se), dusk = (1.0 - smoothstep(-0.09, 0.03, se)) * smoothstep(-0.36, -0.12, se);
  vec3 fireCol = vec3(1.0, 0.24, 0.05) * uTint * 1.55;
  float duskLit = smoothstep(-0.16, -0.01, se) * low;
  vec3 ambC = mix(vec3(0.014, 0.018, 0.032), vec3(0.50, 0.57, 0.70), day) * (1.0 - uHaze.y * 0.45);
  ambC = mix(ambC, vec3(0.19, 0.14, 0.23) * mix(vec3(1.0), uTint, 0.5), clamp(gold * 0.72 + dusk * 0.5, 0.0, 1.0));
  float lightn = uFx.w * (0.5 + 0.5 * sin(atan(d.x, d.z + 1e-5) * 3.0 + uTime));
  float fk = clamp(uFx.x, 0.0, 1.0) * duskLit, towerMask = 0.0;
  float sunFacing = max(cosG, 0.0);
  float sunLobe = sunFacing * sunFacing * sunFacing;
  vec3 fireNear = mix(vec3(1.0, 0.15, 0.05), vec3(1.0, 0.52, 0.14), sunLobe) * uTint * 1.55;   // 远离太阳偏深红，靠近太阳偏金
  // 卷云（高空，最后被照亮）
  if (d.y > 0.02 && uCloud.z > 0.01) {
    float altCirrus = max(1200.0, 13000.0 - uCam.y);
    vec2 q = (uCam.xz + d.xz * (altCirrus / d.y)) * 0.00009 + uCloudOff * 9.0;
    float c = fbm(q * vec2(1.0, 2.6) + fbm3(q * 2.0) * 0.6);
    float cth = mix(0.72, 0.42, uCloud.z); c = smoothstep(cth, cth + 0.24, c) * smoothstep(0.02, 0.2, d.y);
    float hiLit = smoothstep(-0.24, -0.03, se);
    vec3 cc = mix(ambC * 0.8, mix(vec3(1.0, 0.40, 0.44) * uTint, vec3(1.0), smoothstep(0.0, 0.3, se)) * 0.92, hiLit) + fireCol * uFx.x * hiLit * low * 0.3;
    col = mix(col, cc, c * 0.7);
  }
  // 远处积雨云塔 + 雨幕
  if (uCloud.w > 0.01 && d.y > -0.02) {
    float az = atan(d.x, -d.z + 1e-5), da = az - uStormAz; da = atan(sin(da), cos(da) + 1e-5);
    float e = asin(clamp(d.y, -1.0, 1.0));
    float top = (0.40 * exp(-da * da * 1.6) + 0.10 * exp(-(da - 0.9) * (da - 0.9) * 4.0) + 0.07 * exp(-(da + 1.1) * (da + 1.1) * 3.0)) * uCloud.w;
    float bump = (fbm(vec2(da * 5.0 + 3.0, e * 9.0) * 3.0 + uCloudOff * 3.0) - 0.5);
    float body = smoothstep(0.0, 0.05, top + bump * 0.16 - e);
    float anvil = (1.0 - smoothstep(0.0, 0.03, abs(e - top * 0.93) - 0.012)) * (1.0 - smoothstep(0.2, 1.3, abs(da))) * step(0.05, top);
    body = max(body, anvil * 0.8) * smoothstep(-0.02, 0.01, d.y + 0.02);
    float hf = clamp(e / max(top, 0.05), 0.0, 1.0);
    float side = powS(max(dot(normalize(vec3(d.x, 0.0, d.z) + vec3(1e-5, 0.0, 1e-5)), normalize(vec3(sun.x, 0.0, sun.z) + vec3(1e-5, 0.0, 1e-5))) * 0.5 + 0.5, 0.0), 0.7);
    vec3 baseC = mix(vec3(0.045, 0.05, 0.065), vec3(0.30, 0.33, 0.40), day) * (0.6 + 0.4 * side);
    vec3 topC = sunLit * (0.75 + 0.5 * (bump + 0.5)) * (0.45 + 0.75 * side) + ambC * 0.5;
    vec3 cc = mix(baseC, topC, smoothstep(0.25, 0.95, hf + bump * 0.5));
    cc = mix(cc, cc * vec3(0.5, 0.48, 0.58), fk * (1.0 - smoothstep(0.1, 0.6, hf)));          // 云底保持深灰
    cc += fireCol * uFx.x * duskLit * (1.0 - smoothstep(0.0, 0.55, hf)) * 0.2 * side;         // 云底被夕阳染红
    cc += vec3(1.0, 0.45, 0.62) * uTint * duskLit * (1.0 - smoothstep(0.0, 0.03, abs(top + bump * 0.16 - e))) * 0.8; // 紫红色云缘
    cc += vec3(0.7, 0.8, 1.0) * lightn * 2.5 * (1.0 - smoothstep(0.1, 0.8, hf));
    col = mix(col, cc, body * 0.97); towerMask = body;
    float veil = (1.0 - smoothstep(0.0, 0.16, e)) * (1.0 - smoothstep(0.3, 1.5, abs(da))) * (0.45 + 0.55 * fbm3(vec2(da * 26.0, e * 1.5 + uTime * 0.02))) * uCloud.w;
    col = mix(col, mix(vec3(0.05, 0.055, 0.07), vec3(0.42, 0.45, 0.5), day) + sunLit * 0.08, veil * 0.55);
  }
  // 积云：穿过云层平板的光线步进
  if (d.y > 0.015 && uCloud.x > 0.02 && uCam.y < 3180.0) {
    float tb = max(0.0, (1500.0 - uCam.y) / d.y), tt = (3200.0 - uCam.y) / d.y;
    float T = 1.0; vec3 acc = vec3(0.0);
    float fade = exp(-tb * 0.000028);
    vec3 sflat = normalize(sun + vec3(0.0, 0.25, 0.0));
    if (uSteps < 0.5) {
      vec3 p = uCam + d * mix(tb, tt, 0.35);
      float dn = cloudDensity(p, uCloud.x, true);
      float sh = cloudDensity(p + sflat * 420.0, uCloud.x, true);
      float od = sh * 2.4;
      float multiT = max(exp(-od), 0.34 * exp(-od * 0.28));
      vec3 lit = sunLit * multiT + ambC * 0.78 + fireCol * uFx.x * duskLit * 0.85 * exp(-sh * 1.4);
      float a = clamp(dn * 2.4 * uCloud.y, 0.0, 1.0);
      acc = lit * a; T = 1.0 - a;
    } else {
      float dt = (tt - tb) / uSteps;
      float start = tb + dt * 0.5 + cloudJitter(uvec2(gl_FragCoord.xy)) * min(dt * 0.24, 48.0);
      // 双瓣 Henyey-Greenstein 相函数：顺光蓬松柔和，逆光勾勒清澈银边/金边
      float phaseFwd = clamp(hgPhase(cosG, 0.68) * 2.4, 0.0, 3.2);
      float phaseBack = clamp(hgPhase(cosG, -0.22) * 3.2, 0.2, 1.2);
      float phaseMix = mix(phaseBack, phaseFwd, 0.55);
      vec3 silver = sunLit * (0.42 * phaseFwd + 0.65 * sunLobe * sunLobe);
      // 海面与黄金夕阳向上反射到云底的柔和补光
      vec3 oceanBounce = mix(vec3(0.08, 0.22, 0.26) * day, vec3(0.42, 0.20, 0.12) * uTint, clamp(gold + dusk * 0.7, 0.0, 1.0)) * (1.0 - uHaze.y * 0.75);
      for (float i = 0.0; i < 16.0; i++) {
        if (i >= uSteps || T < 0.03) break;
        vec3 p = uCam + d * (start + dt * i);
        float dn = cloudDensity(p, uCloud.x, false);
        if (dn > 0.008) {
          float hf = clamp((p.y - 1500.0) / 1700.0, 0.0, 1.0);
          float sh = cloudDensity(p + sflat * 380.0, uCloud.x, true) + cloudDensity(p + sflat * 900.0, uCloud.x, true) * 0.6;
          float od = sh * 2.1 * uCloud.y;
          // 两阶多重散射近似：避免白天热带积云发灰，同时保留暴雨云底的厚重暗部
          float lightT = max(exp(-od), 0.34 * exp(-od * 0.28));
          float powder = 1.0 - exp(-dn * 6.0);
          vec3 lit = sunLit * lightT * (0.48 + 0.62 * hf) * mix(1.0, powder * 1.45, 0.38) * (0.72 + 0.38 * phaseMix)
                   + ambC * (0.52 + 0.42 * hf) * (1.0 - uHaze.y * 0.3) * mix(1.0, 0.52, fk)
                   + oceanBounce * (1.0 - hf) * 0.24;
          lit += silver * lightT * (1.0 - 0.30 * powder) * (0.45 + 0.55 * hf);                               // 向阳银边/金边
          lit += fireNear * uFx.x * duskLit * (1.0 - hf * 0.78) * (0.06 + 1.38 * exp(-sh * 2.8));            // 火烧云：低角度阳光照亮云底
          lit += vec3(0.75, 0.82, 1.0) * lightn * 3.0;
          lit *= mix(1.0, 0.42, uHaze.y * (1.0 - hf));                                                       // 阴雨云底更暗
          float a = 1.0 - exp(-dn * min(dt, 900.0) * 0.0075 * uCloud.y);
          acc += lit * a * T; T *= 1.0 - a;
        }
      }
    }
    vec3 hz = skyBase(vec3(d.x, 0.03, d.z), sun);
    float fin = smoothstep(0.015, 0.09, d.y) * fade;
    vec3 cl = acc / max(1.0 - T, 1e-3);
    // 火烧云：保色相的软上限，避免高亮被色调映射洗成浅粉
    float mx = max(cl.r, max(cl.g, cl.b));
    cl *= mix(1.0, 0.9 * (1.0 - exp(-mx / 0.9)) / max(mx, 1e-3), fk);
    col = mix(col, mix(hz, cl, fade), (1.0 - T) * smoothstep(0.015, 0.07, d.y) * (1.0 - towerMask * 0.82));   // 积雨云塔高出积云层
    // 云隙体积光（丁达尔光束：高对比度射线，避免把天空整体洗白）
    float rays = uFx.y * sunLobe * sunFacing * sunFacing * smoothstep(-0.08, 0.1, se);
    if (rays > 0.002) {
      vec3 up = abs(sun.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
      vec3 sx = normalize(cross(up, sun)), sy = cross(sun, sx);
      float rx = dot(d, sx), ry = dot(d, sy);
      float ang = (abs(rx) + abs(ry) < 1e-5) ? 0.0 : atan(ry, rx);
      float streak = powS(smoothstep(0.32, 0.88, fbm3(vec2(ang * 7.5, 2.0 + uCloudOff.x * 30.0))), 2.2) * 3.8;
      col += warm * rays * streak * (0.20 + 0.80 * (1.0 - T)) * 0.62 * fin;
    }
  }
  // 低空雨雾
  col = mix(col, uFogColor, clamp(uFx.z * 0.55 * powS(1.0 - max(d.y, 0.0), 3.0), 0.0, 1.0));
  if (d.y < 0.0) col = mix(col, uFogColor, 1.0 - smoothstep(-0.06, 0.0, d.y));
  gl_FragColor = vec4(safeHDR(col), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial;
  constructor(steps: number) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...env, uCam: { value: new THREE.Vector3() }, uSteps: { value: steps } },
      vertexShader: `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), this.mat);
    // 置于所有不透明地形/建筑之后、透明海面之前绘制：利用硬件 Early-Z 直接跳过 60%~80% 被地表/建筑遮挡的体积云步进像素
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  setSteps(n: number) { this.mat.uniforms.uSteps.value = n; }
  update(cam: THREE.Camera) {
    this.mesh.position.copy(cam.position); this.mesh.scale.setScalar(1000);
    (this.mat.uniforms.uCam.value as THREE.Vector3).copy(cam.position);
  }
}
