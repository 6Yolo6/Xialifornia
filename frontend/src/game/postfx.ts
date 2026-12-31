// 次世代模块化后处理管线：半分辨率深度驱动 GTAO + 深度感知双边合成 + 合并 HDR ACESFilmic 电影调色 / CAS 锐化 / FXAA 抗锯齿。
import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

export class BloomPass extends UnrealBloomPass {
  constructor() {
    super(new THREE.Vector2(4, 4), 0.18, 0.38, 1.12);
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
  float distFade = 1.0 - smoothstep(65.0, 210.0, z0);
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
    float rScale = 0.075 + 0.925 * frac * frac;
    vec2 suv = clamp(vUv + vec2(cos(ang), sin(ang)) * screenR * rScale, uInvRes, 1.0 - uInvRes);
    float ds = texture2D(tDepth, suv).r;
    if (ds >= 0.99992) continue;
    float zs = linearDepth(ds);
    vec3 V = viewPosAt(suv, zs) - P;
    float len = length(V);
    if (len < 1e-4) continue;
    float ndv = dot(N, V / len) - 0.14;
    float rangeW = 1.0 - smoothstep(worldR * 0.30, worldR * 2.1, len);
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
uniform float uFocus;
uniform vec2 uViewScale;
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

// Trace the reflected view ray in screen space. Interpolate reciprocal depth
// along the projected segment, then refine the first crossing against scene depth.
vec3 wetAsphalt(vec3 surface, float weight, vec3 pos, vec3 normal) {
  float z = -pos.z;
  if (weight < 0.018 || z > 48.0) return surface;
  vec3 ray = reflect(normalize(pos), normal);
  if (ray.z > -0.05) return surface;
  vec3 endPoint = pos + ray * 36.0;
  vec2 span = 0.5 - endPoint.xy / (2.0 * endPoint.z * uViewScale) - vUv;
  if (length(span) < 0.004) return surface;
  float startInv = 1.0 / z;
  float endInv = -1.0 / endPoint.z;
  float lo = 0.0;
  for (int i = 1; i <= 24; ++i) {
    float t = float(i) / 24.0;
    float hi = t * (0.32 + 0.68 * t);
    vec2 uv = vUv + span * hi;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) break;
    float sceneZ = linearDepth(texture2D(tDepth, uv).r);
    float rayZ = 1.0 / mix(startInv, endInv, hi);
    if (rayZ < sceneZ) {
      lo = hi;
      continue;
    }
    for (int j = 0; j < 5; ++j) {
      float mid = (lo + hi) * 0.5;
      float testZ = linearDepth(texture2D(tDepth, vUv + span * mid).r);
      if (testZ * mix(startInv, endInv, mid) > 1.0) lo = mid;
      else hi = mid;
    }
    uv = vUv + span * hi;
    sceneZ = linearDepth(texture2D(tDepth, uv).r);
    rayZ = 1.0 / mix(startInv, endInv, hi);
    float error = rayZ - sceneZ;
    float thickness = 0.24 + 0.045 * rayZ;
    float confidence = 1.0 - smoothstep(0.5 * thickness, thickness, error);
    vec2 border = min(uv, 1.0 - uv);
    confidence *= smoothstep(0.0, 0.04, min(border.x, border.y));
    confidence *= 1.0 - smoothstep(24.0, 48.0, rayZ);
    vec2 blur = uHalfInvRes * min(3.2, 0.4 + 4.0 * hi) * (1.0 - 0.62 * weight);
    vec3 reflected = texture2D(tDiffuse, uv).rgb * 2.0;
    reflected += texture2D(tDiffuse, uv + blur).rgb + texture2D(tDiffuse, uv - blur).rgb;
    blur.x = -blur.x;
    reflected += texture2D(tDiffuse, uv + blur).rgb + texture2D(tDiffuse, uv - blur).rgb;
    return mix(surface, min(reflected / 6.0, vec3(3.5)), confidence * weight);
  }
  return surface;
}

// Only defocus distant surfaces on close shots. Reject taps from the in-focus silhouette.
vec3 backgroundLens(vec3 center, float z) {
  if (uFocus <= 0.0 || z < uFocus * 1.45) return center;
  float coc = max(0.0, 1.0 / uFocus - 1.45 / z);
  float radius = min(8.0, 12.0 * coc) * (1.0 - smoothstep(4.0, 7.0, uFocus));
  if (radius < 0.5) return center;
  vec2 extent = uHalfInvRes * 0.5 * radius;
  float rotation = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 axis = vec2(cos(rotation), sin(rotation));
  vec3 sum = center;
  float weight = 1.0;
  for (int i = 0; i < 16; ++i) {
    vec2 tap = vUv + axis * extent * sqrt((float(i) + 0.5) / 16.0);
    float sampleZ = linearDepth(texture2D(tDepth, tap).r);
    float valid = smoothstep(1.36, 1.75, sampleZ / uFocus);
    sum += texture2D(tDiffuse, tap).rgb * valid;
    weight += valid;
    axis = mat2(-0.737369, 0.675490, -0.675490, -0.737369) * axis;
  }
  return mix(center, sum / weight, smoothstep(0.5, 1.5, radius));
}

void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  float z0 = linearDepth(texture2D(tDepth, vUv).r);
  vec3 pos = vec3((vUv * 2.0 - 1.0) * uViewScale, -1.0) * z0;
  vec3 normal = normalize(cross(dFdx(pos), dFdy(pos)));
  base.rgb = wetAsphalt(base.rgb, 1.0 - base.a, pos, normal);
  base.a = 1.0;
  base.rgb = backgroundLens(base.rgb, z0);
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
  vec3 tinted = mix(base.rgb * vec3(0.66, 0.73, 0.82), base.rgb, ao);
  gl_FragColor = vec4(tinted * mix(0.54, 1.0, ao), base.a);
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

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// 轻量感知亮度（用于 FXAA/CAS 边缘检测，避免每采样点重复执行完整 ACES + pow）
float perceptualLuma(vec3 hdr) {
  float y = max(luma(hdr * uExposure), 0.0);
  return sqrt(y / (1.0 + y));
}

// Karis 能量压缩权重：在 HDR 空间混合时防止高亮海面日耀/太阳圆盘向暗边溢出
float karisWeight(vec3 hdr) {
  float m = max(max(hdr.r, hdr.g), hdr.b) * uExposure;
  return 1.0 / (1.0 + max(m, 0.0));
}

// 与 Three.js ACESFilmicToneMapping 同源的 Stephen Hill RRT+ODT 拟合（保证开/关后处理曝光与色相一致）
vec3 rrtAndOdtFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

vec3 tonemapACES_SRGB(vec3 hdr) {
  // Three.js ACESFilmicToneMapping 内部使用 exposure / 0.6
  vec3 c = max(hdr * (uExposure / 0.6), vec3(0.0));
  const mat3 ACESInputMat = mat3(
    vec3(0.59719, 0.07600, 0.02840),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777)
  );
  const mat3 ACESOutputMat = mat3(
    vec3( 1.60475, -0.10208, -0.00327),
    vec3(-0.53108,  1.10813, -0.07276),
    vec3(-0.07367, -0.00605,  1.07602)
  );
  vec3 mapped = clamp(ACESOutputMat * rrtAndOdtFit(ACESInputMat * c), 0.0, 1.0);
  return mix(mapped * 12.92, 1.055 * pow(max(mapped, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), mapped));
}

vec3 fetchHDR(vec2 uv) { return max(texture2D(tDiffuse, uv).rgb, vec3(0.0)); }

vec3 sampleFXAA_HDR(vec2 uv) {
  vec3 rgbM = fetchHDR(uv);
  if (uFxaa < 0.5) return rgbM;
  vec3 rgbNW = fetchHDR(uv + vec2(-uInvRes.x, -uInvRes.y));
  vec3 rgbNE = fetchHDR(uv + vec2( uInvRes.x, -uInvRes.y));
  vec3 rgbSW = fetchHDR(uv + vec2(-uInvRes.x,  uInvRes.y));
  vec3 rgbSE = fetchHDR(uv + vec2( uInvRes.x,  uInvRes.y));
  float lumaM = perceptualLuma(rgbM);
  float lumaNW = perceptualLuma(rgbNW), lumaNE = perceptualLuma(rgbNE);
  float lumaSW = perceptualLuma(rgbSW), lumaSE = perceptualLuma(rgbSE);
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
  vec3 a0 = fetchHDR(uv + dir * (1.0 / 3.0 - 0.5));
  vec3 a1 = fetchHDR(uv + dir * (2.0 / 3.0 - 0.5));
  float wa0 = karisWeight(a0), wa1 = karisWeight(a1);
  vec3 rgbA = (a0 * wa0 + a1 * wa1) / max(wa0 + wa1, 1e-4);
  vec3 b0 = fetchHDR(uv + dir * -0.5);
  vec3 b1 = fetchHDR(uv + dir *  0.5);
  float wb0 = karisWeight(b0), wb1 = karisWeight(b1), wA = karisWeight(rgbA) * 2.0;
  vec3 rgbB = (rgbA * wA + b0 * wb0 + b1 * wb1) / max(wA + wb0 + wb1, 1e-4);
  float lumaB = perceptualLuma(rgbB);
  return (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
}

void main() {
  vec3 hdr = sampleFXAA_HDR(vUv);
  // 氮气加速 / 极速冲刺：屏幕边缘轻微径向色散营造次时代速度感（HDR 空间直接采样 R/B）
  if (uBoost > 0.02) {
    vec2 radial = vUv - 0.5;
    float r2 = dot(radial, radial);
    vec2 caOff = radial * (uBoost * 0.0085 * smoothstep(0.06, 0.48, r2));
    float rCh = fetchHDR(clamp(vUv + caOff, uInvRes, 1.0 - uInvRes)).r;
    float bCh = fetchHDR(clamp(vUv - caOff, uInvRes, 1.0 - uInvRes)).b;
    hdr.r = mix(hdr.r, rCh, 0.72);
    hdr.b = mix(hdr.b, bCh, 0.72);
  }
  // 对比度自适应 CAS 锐化（HDR 亮度差驱动，高对比边缘自动衰减以消除棕榈叶/塔楼白边振铃）
  if (uSharpen > 0.01) {
    float lC = perceptualLuma(hdr);
    float lN = perceptualLuma(fetchHDR(vUv + vec2(0.0, uInvRes.y)));
    float lS = perceptualLuma(fetchHDR(vUv - vec2(0.0, uInvRes.y)));
    float lE = perceptualLuma(fetchHDR(vUv + vec2(uInvRes.x, 0.0)));
    float lW = perceptualLuma(fetchHDR(vUv - vec2(uInvRes.x, 0.0)));
    float lMin = min(lC, min(min(lN, lS), min(lE, lW)));
    float lMax = max(lC, max(max(lN, lS), max(lE, lW)));
    float blurL = (lN + lS + lE + lW) * 0.25;
    float ringGuard = 1.0 - smoothstep(0.18, 0.52, lMax - lMin);
    float boost = clamp((lC - blurL) * uSharpen * 1.45 * ringGuard, -0.14, 0.14);
    hdr = max(hdr * (1.0 + boost), vec3(0.0));
  }
  // 每像素仅执行一次完整 Stephen Hill ACES Filmic 色调映射与 sRGB 编码
  vec3 col = tonemapACES_SRGB(hdr);
  // 厦利福尼亚电影化昼夜氛围调色（冷海风暗部 + 暖黄金高光 + 柔和 S 曲线 + 自然饱和度）
  float lum = luma(col);
  vec3 shadowTint = mix(vec3(0.955, 0.992, 1.045), vec3(0.89, 0.94, 1.09), uNight);
  vec3 highTint = mix(vec3(1.03, 1.005, 0.965), vec3(1.095, 0.975, 0.885), uWarmth);
  col *= mix(shadowTint, highTint, smoothstep(0.16, 0.82, lum));
  // 轻微胶片 S 曲线提升立体感，同时保护暗部与云层高光细节
  vec3 scurve = col * col * (3.0 - 2.0 * col);
  col = mix(col, scurve, 0.14 * (1.0 - uOvercast * 0.45));
  float sat = mix(0.93, 0.89, uOvercast) + uWarmth * 0.025;
  col = mix(vec3(luma(col)), col, sat);
  // 柔和电影暗角
  vec2 p = (vUv - 0.5) * vec2(1.18, 1.0);
  float vig = 1.0 - dot(p, p) * (uVignette + uBoost * 0.14);
  col *= clamp(vig, 0.74, 1.0);
  // 1-LSB IGN 抖动：彻底消除 8-bit 落日天空与海面远景的色带断层
  col += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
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
        uFocus: { value: 0 },
        uViewScale: { value: new THREE.Vector2() },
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

  syncCamera(cam: THREE.PerspectiveCamera, focus: number) {
    this.compMat.uniforms.uFocus.value = focus > 0.75 && focus < 7 ? focus : 0;
    const u = this.material.uniforms;
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    u.uTanHalfFov.value = Math.tan((cam.fov * Math.PI) / 360);
    u.uAspect.value = cam.aspect;
    this.compMat.uniforms.uViewScale.value.set(1 / cam.projectionMatrix.elements[0], 1 / cam.projectionMatrix.elements[5]);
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
