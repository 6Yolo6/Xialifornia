// 海面：Gerstner 波 + Fresnel 天空反射 + 太阳光带 + 岸边泡沫 + 浅水透色 + 台风浪。
import * as THREE from "three";
import { env, ENV_PARS } from "../game/env";
import { HEIGHT_FN, worldTex } from "../world/terrain";

const WAVES = /* glsl */ `
const vec4 WV[6] = vec4[6](vec4(0.0, 74.0, 0.34, 1.0), vec4(0.55, 41.0, 0.24, 1.0), vec4(-0.5, 23.0, 0.16, 1.0), vec4(1.1, 12.0, 0.085, 0.0), vec4(-0.95, 6.4, 0.05, 0.0), vec4(0.3, 3.1, 0.026, 0.0));
// 返回 (高度, d/dx, d/dz)
vec3 waveField(vec2 w, float amp, float n) {
  vec3 r = vec3(0.0);
  float wa = atan(uWind.y, uWind.x);
  for (int i = 0; i < 6; i++) {
    if (float(i) >= n) break;
    float a = wa + WV[i].x, k = 6.28318 / WV[i].y, sp = sqrt(9.8 / k);
    vec2 dir = vec2(cos(a), sin(a));
    float ph = dot(dir, w) * k - uTime * sp * k;
    float A = WV[i].z * amp * mix(0.6, 1.0, WV[i].w);
    // 主涌浪叠加轻微二阶谐波，模拟真实海浪“尖峰宽谷”的摆线形态
    float sharp = 0.14 * WV[i].w;
    r.x += A * (sin(ph) + sharp * sin(2.0 * ph));
    r.yz += A * k * (cos(ph) + 2.0 * sharp * cos(2.0 * ph)) * dir;
  }
  return r;
}`;

const VERT = /* glsl */ `
uniform vec2 uCenter; uniform float uRange;
varying vec3 vW; varying float vAmp;
${ENV_PARS}
${HEIGHT_FN}
${WAVES}
void main() {
  vec2 q = position.xz; float r = max(abs(q.x), abs(q.y));
  vec2 w = uCenter + q * (45.0 + uRange * r * r * r);
  float th = terrainH(w);
  float depth = uSea - th;
  float dist = length(w - cameraPosition.xz);
  float altFade = 1.0 - smoothstep(180.0, 800.0, cameraPosition.y);
  vAmp = (0.35 + uWave) * smoothstep(-0.2, 5.0, depth) * (1.0 - smoothstep(900.0, 3600.0, dist)) * altFade;
  // 深内陆区域下压至地形下方，让硬件 Early-Z 直接剔除内陆海水片元，零片元着色开销
  float y = depth < -2.4 ? (th - 6.0) : (uSea + waveField(w, vAmp, 4.0).x);
  vW = vec3(w.x, y, w.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vW; varying float vAmp;
uniform float uDetail;
${ENV_PARS}
${HEIGHT_FN}
${WAVES}
vec4 oceanNoise(vec2 w, float scale, vec2 offset, vec2 gradX, vec2 gradY) {
  return textureGrad(uNoise, (w * scale + offset + 0.5) / 256.0, gradX * scale, gradY * scale);
}
void main() {
  vec2 w = vW.xz;
  vec2 noiseGradX = dFdx(w) / 256.0, noiseGradY = dFdy(w) / 256.0;
  vec3 toF = vW - cameraPosition; float dist = length(toF); vec3 V = -toF / max(dist, 0.001);
  float depth = uSea - terrainH(w);
  if (depth < -0.25) discard;
  float waveCnt = dist < 450.0 ? 6.0 : (dist < 1800.0 ? 3.0 : 2.0);
  vec3 wf = waveField(w, vAmp, waveCnt);
  float chop = (0.35 + uWave * 0.5);
  vec2 t = uTime * 0.045 * (0.6 + uWind.z * 0.08) * uWind.xy;
  vec2 dn = vec2(0.0);
  if (dist < 2400.0) {
    dn += vec2(vnoise(w * 0.21 - t * 9.0) - vnoise(w * 0.21 + vec2(1.3, 0.0) - t * 9.0), vnoiseG(w * 0.21 + t * 7.0) - vnoiseG(w * 0.21 + vec2(0.0, 1.3) + t * 7.0)) * 1.3;
    if (dist < 900.0) {
      dn += vec2(vnoise(w * 0.9 + t * 20.0) - vnoise(w * 0.9 + vec2(1.7, 0.0) + t * 20.0), vnoiseG(w * 0.9 - t * 16.0) - vnoiseG(w * 0.9 + vec2(0.0, 1.7) - t * 16.0)) * 0.9;
      if (uDetail > 1.5 && dist < 260.0) dn += vec2(vnoise(w * 3.1 + t * 60.0) - 0.5, vnoiseG(w * 3.1 - t * 50.0) - 0.5) * 0.35 * (1.0 - smoothstep(40.0, 260.0, dist));
    }
  }
  float nfade = 1.0 / (1.0 + dist * 0.00072);
  float horizonDamp = 1.0 - smoothstep(1400.0, 5200.0, dist) * 0.48;
  vec3 N = normalize(vec3((-wf.y * horizonDamp) - dn.x * chop * 0.55 * nfade, 1.0, (-wf.z * horizonDamp) - dn.y * chop * 0.55 * nfade));
  // 雨滴涟漪（仅近景降雨时采样）
  if (uFx.z > 0.05 && dist < 160.0) {
    N = normalize(N + vec3(vnoise(w * 7.0 + uTime * 9.0) - 0.5, 0.0, vnoiseG(w * 7.0 - uTime * 8.0) - 0.5) * uFx.z * 0.35 * (1.0 - smoothstep(20.0, 160.0, dist)));
  }
  float day = smoothstep(-0.10, 0.22, uSunDir.y);
  float goldHour = (1.0 - smoothstep(0.04, 0.36, uSunDir.y)) * smoothstep(-0.12, 0.02, uSunDir.y);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.02 + 0.98 * powS(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 refl = skyBase(R, uSunDir);
  // 云的倒影（低成本近似）
  float cl = smoothstep(1.0 - uCloud.x * 0.7, 1.1, fbm3((w + R.xz * (2400.0 / max(R.y, 0.12))) * 0.00032 + uCloudOff * 40.0) + 0.3);
  vec3 low = vec3(1.0, 0.36, 0.10) * uTint * max(uFx.x, goldHour * 0.55) * smoothstep(-0.16, -0.01, uSunDir.y) * (1.0 - smoothstep(0.0, 0.42, uSunDir.y));
  refl = mix(refl, mix(uAmbSky * 1.12, uAmbSky * 0.6, uHaze.y) + low * 0.95, cl * 0.62);
  // 掠射角天空镜像增强：让鹭江落日与晴空倒影更通透
  refl *= mix(1.0, 1.08 + goldHour * 0.12, powS(1.0 - ndv, 3.0) * (1.0 - uHaze.y * 0.5));
  vec3 lightAmt = uSunColor * max(uLightDir.y, 0.0) * 0.52 + uAmbSky * 0.92;
  // Beer-Lambert 指数吸收水色：白城浅滩琥珀碧绿 -> 环岛路清澈海蓝 -> 台湾海峡深靛蓝
  float safeDepth = max(depth, 0.0);
  vec3 absorb = exp(-safeDepth * vec3(0.42, 0.135, 0.082));
  vec3 shallowSand = vec3(0.18, 0.42, 0.36);
  vec3 coastalTeal = vec3(0.016, 0.145, 0.205);
  vec3 deepStrait  = vec3(0.004, 0.032, 0.074);
  vec3 waterCol = mix(deepStrait, coastalTeal, clamp(absorb.g, 0.0, 1.0));
  waterCol = mix(waterCol, shallowSand, clamp(absorb.r * 0.82, 0.0, 1.0) * (1.0 - smoothstep(0.4, 3.8, safeDepth)));
  vec3 body = waterCol * lightAmt;
  // 近岸浅水焦散微光（仅在晴朗近景浅滩采样，极低开销）
  if (safeDepth > 0.05 && safeDepth < 3.8 && dist < 160.0 && day > 0.05) {
    float caustFade = (1.0 - smoothstep(45.0, 160.0, dist)) * smoothstep(0.05, 0.45, safeDepth) * (1.0 - smoothstep(1.2, 3.8, safeDepth)) * day * (1.0 - uHaze.y * 0.8);
    float c1 = oceanNoise(w, 0.85, t * 14.0, noiseGradX, noiseGradY).r;
    float c2 = oceanNoise(w, 1.15, -t * 11.0 + vec2(3.7, 1.9), noiseGradX, noiseGradY).g;
    float caust = powS(1.0 - abs(c1 - c2), 4.0);
    body += vec3(0.09, 0.34, 0.30) * uSunColor * caust * caustFade * 0.55;
  }
  float turbidity = smoothstep(1.8, 2.1, uWave) * (1.0 - smoothstep(0.0, 12.0, safeDepth)) * 0.35;
  body = mix(body, vec3(0.18, 0.17, 0.12) * lightAmt, turbidity); // 风暴时近岸浑浊
  // 物理约束次表面散射（SSS）：仅在近中景低空、且严格受逆光与薄浪尖调制时透出柔和海蓝绿
  float sssFade = (1.0 - smoothstep(180.0, 740.0, dist)) * (1.0 - smoothstep(45.0, 220.0, cameraPosition.y));
  float crest = smoothstep(0.16, 0.76, wf.x / max(vAmp * 0.75, 0.10)) * smoothstep(0.08, 0.32, vAmp);
  float backLit = powS(max(dot(V, normalize(-uLightDir + N * 0.52)), 0.0), 3.8);
  float coastalTrans = 0.38 + 0.62 * (1.0 - smoothstep(1.5, 11.0, safeDepth));
  vec3 sss = vec3(0.022, 0.24, 0.22) * uSunColor * (backLit * (0.45 + 0.55 * crest) * coastalTrans) * day * (1.0 - uHaze.y * 0.7) * sssFade;
  body += sss;
  vec3 col = mix(body, refl, fres);
  // 太阳/月亮在海面上的长条形光带 + 鹭江黄金时刻熔金拖尾 + 细碎微浪日耀闪烁（Sun Glitter）
  float rough = clamp(0.11 + uWind.z * 0.012 + dist * 0.00002, 0.05, 0.6);
  float sd = max(dot(R, uLightDir), 0.0);
  float specTight = powS(sd, mix(1450.0, 70.0, rough)) * 4.2;
  float specBroad = powS(sd, mix(36.0, 14.0, rough)) * (0.07 + goldHour * 0.14);
  float specular = specTight + specBroad;
  float glitterMask = (1.0 - smoothstep(240.0, 1550.0, dist))
    * smoothstep(0.0, 0.42, depth) * smoothstep(0.86, 0.93, sd);
  if (glitterMask > 0.0 && uHaze.y < 1.0) {
    float glitterNoise = oceanNoise(w, 2.6, t * 28.0, noiseGradX, noiseGradY).r * 0.55
      + oceanNoise(w, 4.3, -t * 22.0, noiseGradX, noiseGradY).g * 0.45;
    specular += powS(sd, 110.0) * smoothstep(0.75, 0.96, glitterNoise) * glitterMask * (1.55 + goldHour * 0.65);
  }
  vec3 specTint = mix(uSunColor, uSunColor * vec3(1.12, 0.88, 0.62), goldHour * 0.65);
  col += specTint * specular * (1.0 - uHaze.y);
  // 泡沫：双层滚动拍岸碎浪 + 退潮蕾丝泡沫网 + 浪尖白帽
  float shoreMask = 1.0 - smoothstep(0.0, 1.85 + uWave * 0.95, depth);
  float caps = 0.0;
  if (uWave > 0.85) {
    caps = smoothstep(0.52, 1.0, wf.x / max(vAmp * 0.55, 0.05)) * smoothstep(0.85, 2.3, uWave)
      + smoothstep(2.2, 3.8, uWave) * 0.25;
  }
  float foam = 0.0;
  if (shoreMask > 0.0 || caps > 0.0) {
    float foamDetail = 1.0 - smoothstep(900.0, 2400.0, dist);
    float foamNoise = 0.5;
    float surfWave = 0.36;
    if (foamDetail > 0.0) {
      float nFine = oceanNoise(w, 1.75, t * 26.0, noiseGradX, noiseGradY).r;
      float nCoarse = oceanNoise(w, 0.48, -t * 11.0, noiseGradX, noiseGradY).g;
      float detailNoise = nFine * 0.58 + nCoarse * 0.42;
      foamNoise = mix(foamNoise, detailNoise, foamDetail);
      if (shoreMask > 0.0) {
        // 双频拍岸浪脊 + 退水蕾丝泡沫带
        float phase1 = depth * 4.8 - uTime * 1.45 + nCoarse * 4.2;
        float phase2 = depth * 8.6 - uTime * 1.05 - nFine * 3.1;
        float band1 = powS(0.5 + 0.5 * sin(phase1), 2.4);
        float band2 = powS(0.5 + 0.5 * sin(phase2), 3.2) * 0.65;
        float lacySwash = smoothstep(0.38, 0.78, detailNoise) * (1.0 - smoothstep(0.0, 0.85, depth)) * 0.72;
        surfWave = mix(surfWave, max(max(band1, band2), lacySwash), foamDetail);
      }
    }
    float shoreRim = (1.0 - smoothstep(-0.04, 0.38, depth)) * 0.78;
    float shore = max(shoreMask * surfWave, shoreRim);
    foam = clamp(shore * smoothstep(0.32, 0.74, foamNoise + shore * 0.42)
      + caps * smoothstep(0.40, 0.80, foamNoise), 0.0, 1.0);
  }
  vec3 foamCol = (uSunColor * 0.54 + uAmbSky * 0.96) * vec3(0.96, 0.99, 1.0);
  col = mix(col, foamCol * 0.88, foam * 0.86);
  // 岸边浅水湿地过渡（消除硬水线接缝）
  float wetEdge = 1.0 - smoothstep(-0.08, 0.32, depth);
  col = mix(col, col * 0.86 + refl * 0.14, wetEdge * 0.35);
  col = applyFog(col, toF);
  float alpha = smoothstep(-0.10, 0.42, depth + foam * 0.28);
  gl_FragColor = vec4(safeHDR(col), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function segmentsForDetail(detail: number) {
  return detail >= 3 ? 148 : detail === 2 ? 112 : 76;
}

function makeOceanGeometry(segments: number) {
  const geometry = new THREE.PlaneGeometry(2, 2, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export class Ocean {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; mat: THREE.ShaderMaterial;
  constructor(range: number, detail: number) {
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...env, ...worldTex, uCenter: { value: new THREE.Vector2() }, uRange: { value: range }, uDetail: { value: detail } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: true });
    this.mesh = new THREE.Mesh(makeOceanGeometry(segmentsForDetail(detail)), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  setQuality(viewDistance: number, detail: number) {
    this.mat.uniforms.uRange.value = viewDistance;
    this.mat.uniforms.uDetail.value = detail;
    const segments = segmentsForDetail(detail);
    const previousGeometry = this.mesh.geometry;
    if (previousGeometry.parameters.widthSegments === segments) return;
    this.mesh.geometry = makeOceanGeometry(segments);
    previousGeometry.dispose();
  }
  update(cam: THREE.Vector3) { (this.mat.uniforms.uCenter.value as THREE.Vector2).set(cam.x, cam.z); }
}
