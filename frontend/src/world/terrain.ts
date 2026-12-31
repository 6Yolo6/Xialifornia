// 地形：GPU 高度图 clipmap（多级同心网格，顶点着色器采样高度纹理），一次只绘制相机周围的几何。
import * as THREE from "three";
import { env, ENV_PARS } from "../game/env";
import { surfaceMaps } from "../city/materials";
import { WorldData } from "./WorldData";

export const worldTex = { uHeight: { value: null as THREE.Texture | null }, uLand: { value: null as THREE.Texture | null }, uGround: { value: null as THREE.Texture | null } };

export const HEIGHT_FN = /* glsl */ `
uniform sampler2D uHeight;
float terrainH(vec2 w) {
  vec2 uv = (w - vec2(-24576.0, -45056.0)) / 61440.0;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return -24.0;
  return texture2D(uHeight, ((w - vec2(-24576.0, -45056.0)) / 32.0 + 0.5) / 1921.0).r;
}
`;

const VERT = /* glsl */ `
uniform float uScale; uniform float uLevel; uniform vec2 uOrigin;
varying vec3 vW;
${ENV_PARS}
${HEIGHT_FN}
void main() {
  vec2 w = position.xz * uScale + uOrigin;
  float h = terrainH(w) - uLevel * 0.04;
  if (h < uSea - 0.15) h -= uLevel * 0.75;
  vW = vec3(w.x, h, w.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vW;
uniform vec4 uInner; uniform sampler2D uLand, uGround;
uniform sampler2D uSand, uSandNormal;
uniform float uSandReady;
${ENV_PARS}
${HEIGHT_FN}
float lcAtUv(vec2 uv) { return floor(texture2D(uLand, clamp(uv, 0.0, 1.0)).r * 255.0 + 0.5); }
vec4 lcWeights(float c) {
  float s = float((c > 5.5 && c < 6.5) || (c > 19.5 && c < 20.5));
  float u = float((c > 0.5 && c < 2.5) || (c > 8.5 && c < 9.5) || (c > 13.5 && c < 14.5) || (c > 15.5 && c < 17.5) || (c > 20.5 && c < 21.5));
  float g = float((c < 0.5) || (c > 2.5 && c < 5.5) || (c > 6.5 && c < 7.5) || (c > 11.5 && c < 13.5) || (c > 14.5 && c < 15.5));
  float o = max(0.0, 1.0 - s - u - g);
  return vec4(s, u, g, o);
}
void main() {
  vec2 w = vW.xz;
  if (uInner.w > 0.5 && abs(w.x - uInner.x) < uInner.z && abs(w.y - uInner.y) < uInner.z) discard;
  vec2 guv = (w - vec2(-24576.0, -45056.0)) / 61440.0;
  if (guv.x < 0.0 || guv.x > 1.0 || guv.y < 0.0 || guv.y > 1.0) discard;
  vec3 toF = vW - cameraPosition; float dist = length(toF);
  float stepH = mix(8.0, 32.0, smoothstep(80.0, 600.0, dist));
  float hL = terrainH(w - vec2(stepH, 0.0)), hR = terrainH(w + vec2(stepH, 0.0)), hD = terrainH(w - vec2(0.0, stepH)), hU = terrainH(w + vec2(0.0, stepH));
  vec3 n = normalize(vec3(hL - hR, stepH * 2.0, hD - hU));
  vec3 baseAlb = texture2D(uGround, guv).rgb;
  float cls = lcAtUv(guv);
  float nearF = 1.0 - smoothstep(45.0, 340.0, dist);
  float midF = 1.0 - smoothstep(180.0, 1200.0, dist);
  float sandRipF = 1.0 - smoothstep(12.0, 42.0, dist);
  float macro = 0.88 + 0.24 * vnoiseG(w * 0.032);
  float med = 0.88 + 0.24 * vnoise(w * 0.35);
  float fine = 0.86 + 0.28 * vnoiseB(w * 2.8);
  float micro = 0.90 + 0.20 * vnoise(w * 9.5);

  // 近中景（< 460 m）启用带双尺度有机域扭曲的 2x2 双线性地表权重混合，彻底消除 32 m 硬直棱与沙滩锯齿；远景走单采样快路径
  vec4 lw;
  float blendF = 1.0 - smoothstep(120.0, 460.0, dist);
  if (blendF > 0.02) {
    vec2 warp = (vec2(fbm3(w * 0.032), fbm3(w * 0.032 + vec2(17.3, 9.1))) - 0.5) * 20.0
              + (vec2(vnoise(w * 0.14), vnoiseG(w * 0.14 + vec2(7.1, 3.3))) - 0.5) * 5.0;
    vec2 cellPos = (w + warp - vec2(-24576.0, -45056.0)) / 32.0 - 0.5;
    vec2 c0 = floor(cellPos);
    vec2 cf = smoothstep(0.0, 1.0, fract(cellPos));
    vec4 w00 = lcWeights(lcAtUv((c0 + vec2(0.5, 0.5)) / 1920.0));
    vec4 w10 = lcWeights(lcAtUv((c0 + vec2(1.5, 0.5)) / 1920.0));
    vec4 w01 = lcWeights(lcAtUv((c0 + vec2(0.5, 1.5)) / 1920.0));
    vec4 w11 = lcWeights(lcAtUv((c0 + vec2(1.5, 1.5)) / 1920.0));
    lw = mix(mix(w00, w10, cf.x), mix(w01, w11, cf.x), cf.y);
  } else {
    lw = lcWeights(cls);
  }
  // 低海拔自然沙滩增强（靠近海平面 < 3.0 m 时柔化过渡，消除低分辨率地表像素块）
  float shoreBlend = smoothstep(3.0, 0.55, vW.y) * float(cls < 7.5 || cls > 8.5) * 0.55;
  lw.x = clamp(lw.x + shoreBlend * lw.y, 0.0, 1.0);
  lw.y *= (1.0 - shoreBlend);
  lw /= max(lw.x + lw.y + lw.z + lw.w, 1e-4);

  vec3 alb = vec3(0.0);
  vec3 detailN = vec3(0.0);
  float roughSpec = 0.0;

  if (lw.x > 0.01) {
    // 厦利福尼亚温暖金色细沙 + 柔和风吹沙纹（近景 40 m 内细腻显现，中远景自然柔化）
    vec3 drySand = vec3(0.79, 0.68, 0.49);
    vec3 warmSand = vec3(0.86, 0.76, 0.58);
    float ripArg = w.x * 1.9 + w.y * 1.1 + fbm3(w * 0.16) * 7.2 + vnoise(w * 0.52) * 2.4;
    float rip = sin(ripArg);
    float ripG = cos(ripArg);
    vec3 sandAlb = mix(drySand, warmSand, smoothstep(-1.0, 2.5, vW.y) * 0.55 + macro * 0.35);
    sandAlb *= mix(1.0, fine * micro, nearF) * (1.0 + 0.03 * rip * sandRipF);
    vec3 sandN = vec3(ripG * 0.065 * sandRipF + (vnoise(w * 7.5) - 0.5) * 0.10 * nearF, 0.0, ripG * 0.045 * sandRipF + (vnoiseG(w * 7.5) - 0.5) * 0.10 * nearF);
    if (dist < 95.0 && uSandReady > 0.5) {
      vec2 uv = w * 0.5 + vec2(vnoise(w * 0.28), vnoiseG(w * 0.23)) * 0.24;
      vec3 grains = texture2D(uSand, uv).rgb;
      vec2 slope = texture2D(uSandNormal, uv).xy * 2.0 - 1.0;
      float detail = 1.0 - smoothstep(28.0, 94.0, dist);
      sandAlb *= mix(vec3(1.0), clamp(grains * vec3(4.25, 5.1, 6.5), .21, 1.17), detail);
      sandN += vec3(slope.x, 0.0, slope.y) * .72 * detail;
    }
    alb += sandAlb * lw.x; detailN += sandN * lw.x; roughSpec += 0.22 * lw.x;
  }
  if (lw.y > 0.01) {
    // 城区广场花岗岩地砖 / 混凝土骨料肌理（告别 32 m 模糊灰块）
    vec3 baseUrb = mix(baseAlb * 0.86, vec3(0.36, 0.35, 0.33), 0.38 * nearF);
    if (cls > 15.5 && cls < 16.5) baseUrb = mix(baseUrb, vec3(0.44, 0.41, 0.37), 0.45 * nearF);
    if (cls > 16.5 && cls < 17.5) baseUrb = mix(baseUrb, vec3(0.38, 0.40, 0.34), 0.35 * nearF);
    if (cls > 20.5) baseUrb = mix(baseUrb, vec3(0.42, 0.40, 0.37), 0.55 * nearF);
    vec2 tileUv = fract(w / 1.5);
    float joint = smoothstep(0.0, 0.045, tileUv.x) * smoothstep(0.0, 0.045, tileUv.y);
    float tileTint = 0.94 + 0.12 * vnoise(floor(w / 1.5) * 1.7);
    vec3 urbAlb = baseUrb * macro * mix(1.0, tileTint * (0.86 + 0.14 * joint) * fine, nearF);
    float jx = (step(0.95, tileUv.x) - step(tileUv.x, 0.05)) * 0.12;
    float jz = (step(0.95, tileUv.y) - step(tileUv.y, 0.05)) * 0.12;
    vec3 urbN = vec3(jx + (vnoise(w * 6.0) - 0.5) * 0.08, 0.0, jz + (vnoiseG(w * 6.0) - 0.5) * 0.08) * nearF;
    alb += urbAlb * lw.y; detailN += urbN * lw.y; roughSpec += 0.18 * lw.y;
  }
  if (lw.z > 0.01) {
    // 公园草坪与亚热带丘陵植被 + 柔和日光色差
    float patchV = fbm3(w * 0.06);
    vec3 lush = mix(vec3(0.14, 0.26, 0.09), vec3(0.24, 0.38, 0.14), patchV);
    if (cls > 3.5 && cls < 4.5) lush *= 0.72;
    vec3 grnAlb = mix(baseAlb * 0.78, lush, 0.55 * midF) * macro * mix(1.0, med * (0.85 + 0.30 * vnoise(w * 5.2)), nearF);
    vec3 grnN = vec3((vnoise(w * 5.5) - 0.5) * 0.24, 0.0, (vnoiseG(w * 5.5) - 0.5) * 0.24) * nearF;
    alb += grnAlb * lw.z; detailN += grnN * lw.z; roughSpec += 0.04 * lw.z;
  }
  if (lw.w > 0.01) {
    vec3 othAlb = baseAlb * macro * mix(1.0, med * fine, nearF) * 0.76;
    vec3 othN = vec3((vnoise(w * 4.0) - 0.5) * 0.16, 0.0, (vnoiseG(w * 4.0) - 0.5) * 0.16) * nearF;
    alb += othAlb * lw.w; detailN += othN * lw.w; roughSpec += 0.08 * lw.w;
  }
  float sandW = lw.x;

  // 陡坡自然露出厦门花岗岩山体纹理（五老峰/云顶岩/鼓浪屿日光岩）
  float rockSlope = smoothstep(0.90, 0.72, n.y) * float(cls < 7.5 || cls > 8.5);
  if (rockSlope > 0.01) {
    float strata = 0.75 + 0.25 * sin(vW.y * 1.4 + fbm3(w * 0.12) * 5.0);
    vec3 granite = vec3(0.36, 0.34, 0.31) * strata * (0.85 + 0.3 * fine);
    alb = mix(alb, granite, rockSlope * 0.85);
    detailN += vec3((vnoise(w * 2.4) - 0.5) * 0.35, 0.0, (vnoiseG(w * 2.4) - 0.5) * 0.35) * rockSlope * nearF;
  }
  n = normalize(n + detailN);

  // 潮间带湿润沙滩与波浪退潮反光带
  float wetBand = smoothstep(uSea + 1.35, uSea + 0.05, vW.y) * float(cls < 7.5 || cls > 8.5);
  alb *= mix(1.0, 0.56, wetBand);
  vec3 V = normalize(-toF);
  vec3 col;
  if (cls > 7.5 && cls < 8.5 && vW.y > uSea + 0.3) {
    // 内陆水体：湖泊、水库、河道
    vec2 rp = w * 0.42 + uWind.xy * uTime * 0.55;
    vec2 rp2 = w * 1.15 - uWind.yx * uTime * 0.35;
    vec3 wn = normalize(vec3((vnoise(rp) - 0.5) * 0.08 + (vnoise(rp2) - 0.5) * 0.04, 1.0, (vnoiseG(rp + 31.0) - 0.5) * 0.08 + (vnoiseG(rp2 + 17.0) - 0.5) * 0.04));
    float fr = 0.04 + 0.96 * powS(1.0 - max(dot(wn, V), 0.0), 4.6);
    vec3 R = reflect(-V, wn); R.y = abs(R.y);
    vec3 jadeWater = mix(vec3(0.025, 0.155, 0.145), vec3(0.055, 0.23, 0.19), smoothstep(45.0, 75.0, vW.y));
    col = mix(jadeWater * (uAmbSky * 1.1 + uSunColor * 0.52), skyBase(R, uSunDir), clamp(fr * 0.88 + 0.10, 0.0, 0.95));
    col += uSunColor * powS(max(dot(R, uLightDir), 0.0), 360.0) * 2.2;
  } else {
    float sh = shadowAt(vW, n);
    col = shadeSh(alb, n, sh);
    vec3 Hh = normalize(uLightDir + V);
    float wetAll = clamp(wetBand + uWet * 0.55, 0.0, 1.0);
    col += uSunColor * powS(max(dot(n, Hh), 0.0), mix(36.0, 96.0, wetAll)) * (roughSpec * 0.35 + wetAll * 0.52) * sh;
    if (sandW > 0.2 && nearF > 0.05) {
      // 干沙滩细微阳光闪光颗粒
      float spark = smoothstep(0.965, 0.995, vnoise(w * 28.0 + floor(V.xz * 8.0) * 0.17));
      col += uSunColor * spark * sandW * (1.0 - wetBand) * nearF * 0.26;
    }
    if (wetAll > 0.1) {
      vec3 R = reflect(-V, n); R.y = abs(R.y);
      float fr = 0.04 + 0.96 * powS(1.0 - max(dot(n, V), 0.0), 4.0);
      col = mix(col, skyBase(R, uSunDir), clamp(fr * wetAll * 0.55, 0.0, 0.65));
    }
    col += alb * headlight(vW, n);
    // 远处城市夜景灯火（近处由真实建筑窗灯取代）
    float urban = float(cls > 0.5 && cls < 2.5) + float(cls > 15.5 && cls < 17.5);
    float sp = step(0.90, vnoise(w * 0.085)) * (0.5 + 0.5 * vnoiseG(w * 0.31));
    col += vec3(1.0, 0.72, 0.38) * urban * sp * uNight * smoothstep(900.0, 3500.0, dist) * 1.5;
  }
  col = applyFog(col, toF);
  gl_FragColor = vec4(safeHDR(col), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface ClipTile { x0: number; z0: number; x1: number; z1: number; start: number; count: number }

function makeClipRing(grid: number) {
  // 外层中空环：剔除中心被内层覆盖的矩形区域（留 2 格搭接防接缝），减少 ~24% 顶点与大部分片元 discard
  const half = grid >> 1;
  const hole = Math.max(0, (grid >> 2) - 2);
  const vRow = grid + 1;
  const pos = new Float32Array(vRow * vRow * 3);
  for (let iz = 0; iz <= grid; iz++) {
    for (let ix = 0; ix <= grid; ix++) {
      const o = (iz * vRow + ix) * 3;
      pos[o] = ix - half;
      pos[o + 1] = 0;
      pos[o + 2] = iz - half;
    }
  }
  const idx: number[] = [], tiles: ClipTile[] = [];
  const cuts = [-half, -hole, hole, grid - half];
  // 沿环依次写入 8 个分区，相邻可见分区可合并成一次绘制。
  for (const [x, z] of [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]]) {
    const x0 = cuts[x], x1 = cuts[x + 1], z0 = cuts[z], z1 = cuts[z + 1];
    const start = idx.length;
    for (let iz = z0; iz < z1; iz++) {
      for (let ix = x0; ix < x1; ix++) {
        const a = (iz + half) * vRow + ix + half, b = a + 1, c = a + vRow, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    if (idx.length > start) tiles.push({ x0, z0, x1, z1, start, count: idx.length - start });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return { geometry: g, tiles };
}

function loadCompactGroundTex(url: string, maxDim: number, maxAniso: number): THREE.Texture {
  // 先返回 1x1 占位纹理，图像加载后自适应降采样至 maxDim（3840->1536 节省 6.2x 显存，近景全靠程序化细节无损画质）
  const tex = new THREE.DataTexture(new Uint8Array([92, 108, 86, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const s = Math.min(1, maxDim / Math.max(img.naturalWidth || maxDim, img.naturalHeight || maxDim));
    const tw = Math.max(256, Math.round((img.naturalWidth || maxDim) * s));
    const th = Math.max(256, Math.round((img.naturalHeight || maxDim) * s));
    const cv = document.createElement("canvas");
    cv.width = tw; cv.height = th;
    const ctx = cv.getContext("2d");
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, tw, th);
      const ct = new THREE.CanvasTexture(cv);
      ct.colorSpace = THREE.SRGBColorSpace;
      ct.anisotropy = Math.min(8, maxAniso);
      ct.flipY = false;
      ct.needsUpdate = true;
      worldTex.uGround.value?.dispose();
      worldTex.uGround.value = ct;
      // 同步所有已构建地形材质 uniform
      if (Terrain.activeInstance) Terrain.activeInstance.syncGroundTex(ct);
    }
  };
  img.src = url;
  return tex;
}

export class Terrain {
  private readonly sand = surfaceMaps("sand_03");
  static activeInstance: Terrain | null = null;
  group = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private tiles: ClipTile[] = [];
  private tileMasks: number[] = [];
  private minHeight = -24;
  private maxHeight = -24;
  private viewProjection = new THREE.Matrix4();
  private frustum = new THREE.Frustum();
  private tileBounds = new THREE.Box3();
  constructor(world: WorldData, levels: number, grid: number, maxAniso: number) {
    Terrain.activeInstance = this;
    // HalfFloat (R16F) 高度图：比 Float32 显存直接减半（7.4MB vs 14.8MB），上传完成后立即释放 CPU 缓冲
    const h16 = new Uint16Array(world.h.length);
    for (let i = 0; i < h16.length; i++) {
      const height = world.h[i] * 0.05;
      this.minHeight = Math.min(this.minHeight, height);
      this.maxHeight = Math.max(this.maxHeight, height);
      h16[i] = THREE.DataUtils.toHalfFloat(height);
    }
    const ht = new THREE.DataTexture(h16, 1921, 1921, THREE.RedFormat, THREE.HalfFloatType);
    ht.magFilter = ht.minFilter = THREE.LinearFilter; ht.wrapS = ht.wrapT = THREE.ClampToEdgeWrapping; ht.needsUpdate = true;
    ht.onUpdate = () => { (ht.image as any).data = null; (ht as any).onUpdate = null; };
    const lt = new THREE.DataTexture(world.lc as any, 1920, 1920, THREE.RedFormat, THREE.UnsignedByteType);
    lt.magFilter = lt.minFilter = THREE.NearestFilter; lt.needsUpdate = true; lt.unpackAlignment = 1;
    const gt = loadCompactGroundTex("/data/ground.jpg", 1536, maxAniso);
    worldTex.uHeight.value = ht; worldTex.uLand.value = lt; worldTex.uGround.value = gt;
    this.build(levels, grid);
  }
  syncGroundTex(tex: THREE.Texture) {
    for (const m of this.mats) m.uniforms.uGround.value = tex;
  }
  build(levels: number, grid: number) {
    // 近景增加 8 m / 16 m 两级细密 clipmap（每 32 m 高度格做 4x4 双线性细分），使渲染地形与 WorldData.heightAt 误差收敛至 1~2 cm
    const totalLevels = levels + 2;
    if (this.mats.length === totalLevels && this.group.children[0]?.userData.grid === grid) return;
    this.group.clear();
    this.mats.forEach((m) => m.dispose()); this.mats = [];
    this.geos.forEach((g) => g.dispose()); this.geos = [];
    const gSolid = new THREE.PlaneGeometry(grid, grid, grid, grid);
    gSolid.rotateX(-Math.PI / 2);
    const { geometry: gRing, tiles } = makeClipRing(grid);
    this.tiles = tiles;
    this.tileMasks = [];
    this.geos.push(gSolid, gRing);
    for (let l = 0; l < totalLevels; l++) {
      const mat = new THREE.ShaderMaterial({ uniforms: { ...env, ...worldTex, uSand: this.sand.diffuse, uSandNormal: this.sand.normal, uSandReady: this.sand.ready, uScale: { value: 8 * 2 ** l }, uLevel: { value: l }, uOrigin: { value: new THREE.Vector2() }, uInner: { value: new THREE.Vector4() } }, vertexShader: VERT, fragmentShader: FRAG });
      let geometry: THREE.BufferGeometry = l === 0 ? gSolid : gRing;
      if (l >= 2) {
        // 每级使用独立绘制范围，所有外圈共享顶点和索引。
        geometry = new THREE.BufferGeometry().setAttribute("position", gRing.attributes.position).setIndex(gRing.index);
        this.geos.push(geometry);
      }
      const mesh = new THREE.Mesh(geometry, l < 2 ? mat : [mat]);
      mesh.frustumCulled = false; mesh.userData.grid = grid;
      this.mats.push(mat); this.group.add(mesh);
    }
  }
  private cullRing(geometry: THREE.BufferGeometry, level: number, cx: number, cz: number, scale: number) {
    // 覆盖半精度高度采样误差和顶点着色器的水下下沉量。
    const minY = this.minHeight - 1 - level * 0.79, maxY = this.maxHeight + 1;
    const box = this.tileBounds;
    let mask = 0;
    for (let i = 0; i < this.tiles.length; i++) {
      const { x0, x1, z0, z1 } = this.tiles[i];
      box.min.set(cx + x0 * scale, minY, cz + z0 * scale);
      box.max.set(cx + x1 * scale, maxY, cz + z1 * scale);
      if (this.frustum.intersectsBox(box)) mask |= 1 << i;
    }
    if (mask === this.tileMasks[level]) return;
    this.tileMasks[level] = mask;
    geometry.clearGroups();
    for (let i = 0; i < this.tiles.length; i++) {
      if (!(mask & (1 << i))) continue;
      const { start, count } = this.tiles[i];
      const previous = geometry.groups[geometry.groups.length - 1];
      if (previous && previous.start + previous.count === start) previous.count += count;
      else geometry.addGroup(start, count, 0);
    }
  }

  update(camera: THREE.PerspectiveCamera) {
    camera.updateWorldMatrix(true, false);
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cam = camera.position;
    let px = 0, pz = 0, ph = 0;
    for (let l = 0; l < this.mats.length; l++) {
      const mesh = this.group.children[l] as THREE.Mesh;
      const s = 8 * 2 ** l, snap = s * 2, u = this.mats[l].uniforms, grid = mesh.userData.grid;
      const cx = Math.round(cam.x / snap) * snap, cz = Math.round(cam.z / snap) * snap;
      u.uOrigin.value.set(cx, cz);
      u.uInner.value.set(px, pz, ph - s * 0.12, l > 0 ? 1 : 0);
      if (l >= 2) this.cullRing(mesh.geometry, l, cx, cz, s);
      px = cx; pz = cz; ph = (grid * s) / 2;
    }
    return this.frustum;
  }
}
