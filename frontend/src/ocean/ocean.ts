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
    r.x += A * sin(ph); r.yz += A * k * cos(ph) * dir;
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
void main() {
  vec2 w = vW.xz; vec3 toF = vW - cameraPosition; float dist = length(toF); vec3 V = -toF / max(dist, 0.001);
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
  float nfade = 1.0 / (1.0 + dist * 0.0007);
  vec3 N = normalize(vec3(-wf.y - dn.x * chop * 0.55 * nfade, 1.0, -wf.z - dn.y * chop * 0.55 * nfade));
  // 雨滴涟漪（仅近景降雨时采样）
  if (uFx.z > 0.05 && dist < 160.0) {
    N = normalize(N + vec3(vnoise(w * 7.0 + uTime * 9.0) - 0.5, 0.0, vnoiseG(w * 7.0 - uTime * 8.0) - 0.5) * uFx.z * 0.35 * (1.0 - smoothstep(20.0, 160.0, dist)));
  }
  float day = smoothstep(-0.10, 0.22, uSunDir.y);
  float fres = 0.02 + 0.98 * powS(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 refl = skyBase(R, uSunDir);
  // 云的倒影（低成本近似）
  float cl = smoothstep(1.0 - uCloud.x * 0.7, 1.1, fbm3((w + R.xz * (2400.0 / max(R.y, 0.12))) * 0.00032 + uCloudOff * 40.0) + 0.3);
  vec3 low = vec3(1.0, 0.33, 0.10) * uTint * uFx.x * smoothstep(-0.16, -0.01, uSunDir.y) * (1.0 - smoothstep(0.0, 0.42, uSunDir.y));
  refl = mix(refl, mix(uAmbSky * 1.1, uAmbSky * 0.6, uHaze.y) + low * 0.9, cl * 0.6);
  vec3 lightAmt = uSunColor * max(uLightDir.y, 0.0) * 0.5 + uAmbSky * 0.9;
  // 三段物理水深吸收色阶：近岸浅碧 -> 海湾蔚蓝 -> 外海深靛（消除深水区异常斑块）
  vec3 shallow = vec3(0.035, 0.25, 0.25);
  vec3 midBay  = vec3(0.012, 0.095, 0.145);
  vec3 deep    = vec3(0.005, 0.038, 0.072);
  vec3 waterCol = mix(shallow, midBay, smoothstep(0.1, 4.8, depth));
  waterCol = mix(waterCol, deep, smoothstep(4.5, 18.0, depth));
  vec3 body = waterCol * lightAmt;
  body = mix(body, vec3(0.18, 0.17, 0.12) * lightAmt, uWave > 1.8 ? 0.35 * smoothstep(12.0, 0.0, depth) : 0.0); // 风暴时近岸浑浊
  // 物理约束次表面散射（SSS）：仅在近中景低空、且严格受逆光与薄浪尖调制时透出柔和海蓝绿
  float sssFade = (1.0 - smoothstep(180.0, 720.0, dist)) * (1.0 - smoothstep(45.0, 220.0, cameraPosition.y));
  float crest = smoothstep(0.18, 0.78, wf.x / max(vAmp * 0.75, 0.10)) * smoothstep(0.08, 0.32, vAmp);
  float backLit = powS(max(dot(V, normalize(-uLightDir + N * 0.52)), 0.0), 4.0);
  float coastalTrans = 0.35 + 0.65 * (1.0 - smoothstep(1.5, 10.0, depth));
  vec3 sss = vec3(0.018, 0.19, 0.18) * uSunColor * (backLit * (0.45 + 0.55 * crest) * coastalTrans) * day * (1.0 - uHaze.y * 0.7) * sssFade;
  body += sss;
  vec3 col = mix(body, refl, fres);
  // 太阳/月亮在海面上的长条形光带 + 细碎微浪日耀闪烁（Sun Glitter）
  float rough = clamp(0.12 + uWind.z * 0.012 + dist * 0.00002, 0.05, 0.6);
  float sd = max(dot(R, uLightDir), 0.0);
  float glitter = smoothstep(0.76, 0.96, vnoise(w * 2.6 + t * 28.0) * 0.55 + vnoiseG(w * 4.3 - t * 22.0) * 0.45) * (1.0 - smoothstep(220.0, 1400.0, dist));
  col += uSunColor * (powS(sd, mix(1350.0, 65.0, rough)) * 3.8 + powS(sd, 120.0) * glitter * 1.45 + powS(sd, 26.0) * 0.06) * (1.0 - uHaze.y);
  // 泡沫：岸线 + 浪尖白帽
  float fn = vnoise(w * 1.6 + t * 30.0) * 0.6 + vnoiseG(w * 0.5 - t * 12.0) * 0.4;
  float surfBand1 = smoothstep(1.45 + uWave * 0.85, 0.0, depth) * (0.42 + 0.58 * sin(depth * 5.4 - uTime * 1.45 + fn * 4.6));
  float surfBand2 = smoothstep(0.45, 0.0, depth) * 0.75;
  float shore = max(surfBand1, surfBand2);
  float caps = smoothstep(0.55, 1.0, wf.x / max(vAmp * 0.55, 0.05)) * smoothstep(0.9, 2.4, uWave) + smoothstep(2.2, 3.8, uWave) * 0.25;
  float foam = clamp(shore * smoothstep(0.35, 0.75, fn + shore * 0.4) + caps * smoothstep(0.4, 0.8, fn), 0.0, 1.0);
  col = mix(col, (uSunColor * 0.5 + uAmbSky) * 0.85, foam * 0.85);
  col = applyFog(col, toF);
  float alpha = smoothstep(-0.05, 0.45, depth + foam * 0.3);
  gl_FragColor = vec4(safeHDR(col), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Ocean {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial;
  constructor(range: number, detail: number) {
    const n = detail >= 3 ? 148 : detail === 2 ? 112 : 76;
    const g = new THREE.PlaneGeometry(2, 2, n, n); g.rotateX(-Math.PI / 2);
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...env, ...worldTex, uCenter: { value: new THREE.Vector2() }, uRange: { value: range }, uDetail: { value: detail } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: true });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  update(cam: THREE.Vector3) { (this.mat.uniforms.uCenter.value as THREE.Vector2).set(cam.x, cam.z); }
}
