// 次世代模块化后处理管线：半分辨率深度驱动 GTAO + 深度感知双边合成 + 合并 HDR ACESFilmic 电影调色 / CAS 锐化 / FXAA 抗锯齿。
import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

export class BloomPass extends UnrealBloomPass {
  constructor() {
    super(new THREE.Vector2(4, 4), 0.18, 0.34, 1.12);
    for (const target of [this.renderTargetBright, ...this.renderTargetsHorizontal, ...this.renderTargetsVertical]) {
      target.depthBuffer = false;
    }
  }

  override setSize(width: number, height: number) {
    super.setSize(Math.max(1, width), Math.max(1, height));
  }

  override dispose() {
    this.materialHighPassFilter.dispose();
    super.dispose();
  }
}

const FULLSCREEN_V = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const GTAO_HALF_F = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth;
uniform vec2 uInvRes;
uniform float uNear;
uniform float uFar;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uStrength;
uniform float uRadius;

float linearDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
}

vec3 viewPosAt(vec2 uv, float linZ) {
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(ndc.x * uAspect * uTanHalfFov * linZ, ndc.y * uTanHalfFov * linZ, -linZ);
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec2 encodeDepth(float z) {
  float scaled = clamp(z / 256.0, 0.0, 1.0);
  float coarse = floor(scaled * 255.0) / 255.0;
  return vec2(coarse, (scaled - coarse) * 255.0);
}

void main() {
  float d0 = texture2D(tDepth, vUv).r;
  if (d0 >= 0.99992) {
    gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0);
    return;
  }
  float z0 = linearDepth(d0);
  float distFade = 1.0 - smoothstep(75.0, 230.0, z0);
  if (distFade <= 0.001) {
    gl_FragColor = vec4(1.0, encodeDepth(z0), 1.0);
    return;
  }
  vec3 P = viewPosAt(vUv, z0);
  float zR = linearDepth(texture2D(tDepth, vUv + vec2(uInvRes.x, 0.0)).r);
  float zL = linearDepth(texture2D(tDepth, vUv - vec2(uInvRes.x, 0.0)).r);
  float zU = linearDepth(texture2D(tDepth, vUv + vec2(0.0, uInvRes.y)).r);
  float zD = linearDepth(texture2D(tDepth, vUv - vec2(0.0, uInvRes.y)).r);
  vec3 dX = abs(zR - z0) < abs(zL - z0)
    ? viewPosAt(vUv + vec2(uInvRes.x, 0.0), zR) - P
    : P - viewPosAt(vUv - vec2(uInvRes.x, 0.0), zL);
  vec3 dY = abs(zU - z0) < abs(zD - z0)
    ? viewPosAt(vUv + vec2(0.0, uInvRes.y), zU) - P
    : P - viewPosAt(vUv - vec2(0.0, uInvRes.y), zD);
  vec3 N = normalize(cross(dX, dY) + vec3(1e-6));

  float worldR = uRadius * mix(0.65, 1.35, clamp(z0 / 45.0, 0.0, 1.0));
  vec2 screenR = clamp(vec2(worldR / (z0 * uTanHalfFov * uAspect), worldR / (z0 * uTanHalfFov)) * 0.5, uInvRes * 2.0, vec2(0.055));
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  float occ = 0.0;
  const float SAMPLES = 6.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float ang = rot + fi * 1.04719755;
    float frac = (fi + 0.5) / SAMPLES;
    float rScale = 0.28 + 0.72 * frac * frac;
    vec2 suv = clamp(vUv + vec2(cos(ang), sin(ang)) * screenR * rScale, uInvRes, 1.0 - uInvRes);
    float ds = texture2D(tDepth, suv).r;
    if (ds >= 0.99992) continue;
    float zs = linearDepth(ds);
    vec3 V = viewPosAt(suv, zs) - P;
    float len = length(V);
    if (len < 1e-4) continue;
    float ndv = dot(N, V / len) - 0.14;
    float rangeW = 1.0 - smoothstep(worldR * 0.25, worldR * 1.9, len);
    occ += max(ndv, 0.0) * rangeW;
  }
  float ao = clamp(1.0 - (occ / SAMPLES) * uStrength * distFade * 1.58, 0.42, 1.0);
  gl_FragColor = vec4(ao, encodeDepth(z0), 1.0);
}`;

const GTAO_COMP_F = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D tAo;
uniform vec2 uHalfInvRes;
uniform float uNear;
uniform float uFar;

float linearDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
}

vec2 aoSample(vec2 uv, float z, float tolerance, float spatialWeight) {
  vec3 data = texture2D(tAo, uv).rgb;
  float sampleDepth = (data.g + data.b / 255.0) * 256.0;
  float weight = spatialWeight * (1.0 - smoothstep(tolerance * 0.24, tolerance, abs(sampleDepth - z)));
  return vec2((1.0 - data.r) * weight, weight);
}

void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  float z0 = linearDepth(texture2D(tDepth, vUv).r);
  if (z0 >= 230.0) { gl_FragColor = base; return; }
  vec2 pixel = vUv / uHalfInvRes - 0.5;
  vec2 uv = (floor(pixel) + 0.5) * uHalfInvRes;
  vec2 fraction = fract(pixel);
  float tolerance = 0.35 + z0 * 0.018;
  vec2 sum = aoSample(uv, z0, tolerance, (1.0 - fraction.x) * (1.0 - fraction.y));
  sum += aoSample(uv + vec2(uHalfInvRes.x, 0.0), z0, tolerance, fraction.x * (1.0 - fraction.y));
  sum += aoSample(uv + vec2(0.0, uHalfInvRes.y), z0, tolerance, (1.0 - fraction.x) * fraction.y);
  sum += aoSample(uv + uHalfInvRes, z0, tolerance, fraction.x * fraction.y);
  float ao = 1.0 - sum.x / max(sum.y, 0.35);
  vec3 tinted = mix(base.rgb * vec3(0.86, 0.91, 1.0), base.rgb, ao);
  gl_FragColor = vec4(tinted * mix(0.87, 1.0, ao), base.a);
}`;

const GRADING_F = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uInvRes;
uniform float uExposure;
uniform float uNight;
uniform float uWarmth;
uniform float uOvercast;
uniform float uSharpen;
uniform float uFxaa;
uniform float uVignette;
uniform float uBoost;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// 合并 ACESFilmic HDR 色调映射 + 线性转 sRGB（消除独立 OutputPass，省一整轮全屏纹理带宽）
vec3 tonemapSRGB(vec3 hdr) {
  vec3 x = max(hdr * uExposure, vec3(0.0));
  // Three.js ACESFilmic 近似曲线
  x *= 0.6;
  vec3 mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  return mix(mapped * 12.92, 1.055 * pow(mapped, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), mapped));
}

vec3 fetchLDR(vec2 uv) { return tonemapSRGB(texture2D(tDiffuse, uv).rgb); }

vec3 sampleFXAA(vec2 uv) {
  vec3 rgbM = fetchLDR(uv);
  if (uFxaa < 0.5) return rgbM;
  vec3 rgbNW = fetchLDR(uv + vec2(-uInvRes.x, -uInvRes.y));
  vec3 rgbNE = fetchLDR(uv + vec2( uInvRes.x, -uInvRes.y));
  vec3 rgbSW = fetchLDR(uv + vec2(-uInvRes.x,  uInvRes.y));
  vec3 rgbSE = fetchLDR(uv + vec2( uInvRes.x,  uInvRes.y));
  float lumaM = luma(rgbM), lumaNW = luma(rgbNW), lumaNE = luma(rgbNE), lumaSW = luma(rgbSW), lumaSE = luma(rgbSE);
  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  float range = lumaMax - lumaMin;
  if (range < max(0.0312, lumaMax * 0.125)) return rgbM;
  vec2 dir;
  dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));
  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 1.0 / 128.0);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uInvRes;
  vec3 rgbA = 0.5 * (
    fetchLDR(uv + dir * (1.0 / 3.0 - 0.5)) +
    fetchLDR(uv + dir * (2.0 / 3.0 - 0.5))
  );
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    fetchLDR(uv + dir * -0.5) +
    fetchLDR(uv + dir *  0.5)
  );
  float lumaB = luma(rgbB);
  return (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
}

void main() {
  vec3 col = sampleFXAA(vUv);
  // 氮气加速 / 极速冲刺：屏幕边缘轻微径向色散营造次时代速度感
  if (uBoost > 0.02) {
    vec2 radial = vUv - 0.5;
    float r2 = dot(radial, radial);
    vec2 caOff = radial * (uBoost * 0.0085 * smoothstep(0.06, 0.48, r2));
    float rCh = fetchLDR(clamp(vUv + caOff, uInvRes, 1.0 - uInvRes)).r;
    float bCh = fetchLDR(clamp(vUv - caOff, uInvRes, 1.0 - uInvRes)).b;
    col.r = mix(col.r, rCh, 0.72);
    col.b = mix(col.b, bCh, 0.72);
  }
  // 轻量 CAS 对比度自适应锐化，提升建筑立面窗格与远景清晰度
  if (uSharpen > 0.01) {
    vec3 n = fetchLDR(vUv + vec2(0.0, uInvRes.y));
    vec3 s = fetchLDR(vUv - vec2(0.0, uInvRes.y));
    vec3 e = fetchLDR(vUv + vec2(uInvRes.x, 0.0));
    vec3 w = fetchLDR(vUv - vec2(uInvRes.x, 0.0));
    vec3 blur = (n + s + e + w) * 0.25;
    vec3 detail = clamp(col - blur, vec3(-0.08), vec3(0.08));
    col = clamp(col + detail * uSharpen, 0.0, 1.0);
  }
  // 电影化昼夜氛围调色（分离高光/暗部色调 + 柔和 S 曲线对比度 + 自然饱和度）
  float lum = luma(col);
  vec3 shadowTint = mix(vec3(0.96, 0.99, 1.04), vec3(0.89, 0.94, 1.09), uNight);
  vec3 highTint = mix(vec3(1.03, 1.005, 0.97), vec3(1.09, 0.97, 0.89), uWarmth);
  col *= mix(shadowTint, highTint, smoothstep(0.16, 0.82, lum));
  // 轻微胶片 S 曲线提升立体感，同时保护暗部与云层高光细节
  vec3 scurve = col * col * (3.0 - 2.0 * col);
  col = mix(col, scurve, 0.15 * (1.0 - uOvercast * 0.45));
  float sat = mix(1.08, 1.01, uOvercast * 0.7) + uWarmth * 0.06;
  col = mix(vec3(luma(col)), col, sat);
  // 柔和电影暗角
  vec2 p = (vUv - 0.5) * vec2(1.18, 1.0);
  float vig = 1.0 - dot(p, p) * (uVignette + uBoost * 0.14);
  col *= clamp(vig, 0.74, 1.0);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export class GTAOPass extends Pass {
  private aoQuad: FullScreenQuad;
  private compQuad: FullScreenQuad;
  private aoRT: THREE.WebGLRenderTarget;
  material: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  aoEnabled = true;

  constructor() {
    super();
    this.needsSwap = true;
    this.aoRT = new THREE.WebGLRenderTarget(640, 360, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uInvRes: { value: new THREE.Vector2(1 / 640, 1 / 360) },
        uNear: { value: 0.75 },
        uFar: { value: 50000 },
        uTanHalfFov: { value: Math.tan((58 * Math.PI) / 360) },
        uAspect: { value: 16 / 9 },
        uStrength: { value: 0.52 },
        uRadius: { value: 2.8 },
      },
      vertexShader: FULLSCREEN_V,
      fragmentShader: GTAO_HALF_F,
      depthTest: false,
      depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        tAo: { value: this.aoRT.texture },
        uHalfInvRes: { value: new THREE.Vector2(1 / 640, 1 / 360) },
        uNear: { value: 0.75 },
        uFar: { value: 50000 },
      },
      vertexShader: FULLSCREEN_V,
      fragmentShader: GTAO_COMP_F,
      depthTest: false,
      depthWrite: false,
    });
    this.aoQuad = new FullScreenQuad(this.material);
    this.compQuad = new FullScreenQuad(this.compMat);
  }

  syncCamera(cam: THREE.PerspectiveCamera) {
    const u = this.material.uniforms;
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    u.uTanHalfFov.value = Math.tan((cam.fov * Math.PI) / 360);
    u.uAspect.value = cam.aspect;
    this.compMat.uniforms.uNear.value = cam.near;
    this.compMat.uniforms.uFar.value = cam.far;
  }

  setSize(width: number, height: number) {
    const hw = Math.max(1, width >> 1), hh = Math.max(1, height >> 1);
    this.aoRT.setSize(hw, hh);
    this.material.uniforms.uInvRes.value.set(1 / hw, 1 / hh);
    this.compMat.uniforms.uHalfInvRes.value.set(1 / hw, 1 / hh);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    if (!this.aoEnabled || !readBuffer.depthTexture || this.material.uniforms.uStrength.value < 0.01) {
      this.needsSwap = false;
      return;
    }
    this.needsSwap = true;
    this.material.uniforms.tDepth.value = readBuffer.depthTexture;
    renderer.setRenderTarget(this.aoRT);
    this.aoQuad.render(renderer);
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.tDepth.value = readBuffer.depthTexture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.compQuad.render(renderer);
  }

  dispose() {
    this.aoRT.dispose();
    this.material.dispose();
    this.compMat.dispose();
    this.aoQuad.dispose();
    this.compQuad.dispose();
  }
}

export class GradingPass extends Pass {
  private fsQuad: FullScreenQuad;
  material: THREE.ShaderMaterial;

  constructor() {
    super();
    this.needsSwap = true;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uInvRes: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uExposure: { value: 1.0 },
        uNight: { value: 0 },
        uWarmth: { value: 0 },
        uOvercast: { value: 0 },
        uSharpen: { value: 0.28 },
        uFxaa: { value: 1 },
        uVignette: { value: 0.18 },
        uBoost: { value: 0 },
      },
      vertexShader: FULLSCREEN_V,
      fragmentShader: GRADING_F,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  setSize(width: number, height: number) {
    this.material.uniforms.uInvRes.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
