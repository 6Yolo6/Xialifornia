// Blender 导出的 GLB 真实 3D 模型加载器、PBR 环境反射贴图、夜间灯光联动与替换区域定义。
import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mergeGroup } from "../game/kit";

export interface LandmarkAssetSpec {
  id: string;
  name: string;
  file: string;
  x?: number;
  z?: number;
  yOffset?: number;
  groundMode?: "terrain" | "sea";
  rotY?: number;
  visRadius?: number;
  replaceZones?: [number, number, number][];
  reusable?: boolean;
  airportAttach?: boolean;
  source?: string;
}

export interface CloneOpts {
  paint?: number;
  hide?: string[];
  keep?: THREE.Object3D[];
  mergeStatic?: boolean;
  skipNightRegister?: boolean;
}

// 已被 Blender 重点地标模型替换的 OSM 简易棱柱区域 [x, z, r]，传给 chunk.worker 避免重影
export const HERO_REPLACE_ZONES: [number, number, number][] = [
  [-1697, 8995, 38],   // 世茂海峡大厦 A 塔
  [-1591, 9104, 38],   // 世茂海峡大厦 B 塔
  [-1653, 9056, 34],   // 世茂海峡大厦裙房
  [-3721, 7738, 38],   // 鼓浪屿八卦楼（风琴博物馆）
  [-892, 8511, 16],    // 南普陀寺万寿塔
  [-832, 8483, 24],    // 南普陀寺主殿旁原灰盒
  [-170, -5290, 36],   // 集美学村南薰楼
  [160, 9798, 40],     // 胡里山炮台（克虏伯海岸大炮）
  [-2984, 5811, 36],   // 厦门绿发新时代广场
  [7953, 5569, 95],    // 厦门国际会展中心主馆
  [-972, 8934, 48],    // 厦门大学嘉庚主楼群（颂恩楼）
  [-2442, 7014, 30],   // 中山路步行街南洋骑楼群
  [2037, 10180, 22],   // 曾厝垵村口（清理原高层占位盒，还原渔村文创牌坊视野）
  [-3578, 7441, 78],   // 鼓浪屿三丘田码头（清理覆盖码头的超宽 OSM 占位体）
  [1094, 5459, 65],    // 厦门火车站（清理站前旧 OSM 矮墙多边形）
  [-3139, -13177, 130], // 厦门北站（清理旧 OSM 矮平站房多边形露边）
  [-2058, 3964, 24],   // 山海健康步道云海线·狐尾山螺旋观景塔（清理原 OSM 圆柱占位体）
  [-3827, 8348, 16],   // 鼓浪屿日光岩顶亭
  [-520, -5248, 26],   // 集美龙舟池水榭
  [-6539, 4788, 34],   // 海沧湾公园·海岸双帆广场
  [5405, -24675, 42],  // 同安梵天寺
  [5948, -24668, 46],  // 同安影视城太和殿
  [-3042, 4138, 36],   // 东渡邮轮中心厦鼓码头
  [-3622, 8692, 34],   // 鼓浪屿菽庄花园
  [-3186, -6990, 32],  // 集美园博苑杏林阁
  [6505, 7745, 28],    // 环岛路椰风寨风帆广场
  [7960, 70, 34],      // 五缘湾湿地公园水上迷宫
  [3237, 10383, 22],   // 山海健康步道林海线·盼归塔
  [2892, 8696, 28],    // 山海健康步道林海线·万石沧海（大面筋）
];

const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Group | null>>();
const nightMats: { mat: THREE.MeshStandardMaterial; base: number }[] = [];
let loadedCount = 0;

export function assetsLoadedCount() {
  return loadedCount;
}

export function assetStats() {
  return { glbs: loadedCount, cachedUrls: cache.size, nightMats: nightMats.length };
}

export function disposeObject3D(root: THREE.Object3D, disposeTextures = true) {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.geometry) geos.add(m.geometry);
    const ml = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mt of ml) {
      mats.add(mt);
      if (disposeTextures) {
        const std = mt as any;
        for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap", "bumpMap", "alphaMap"]) {
          if (std[k] && std[k].isTexture) texs.add(std[k]);
        }
      }
    }
  });
  if (mats.size > 0 && nightMats.length > 0) {
    let w = 0;
    for (let i = 0; i < nightMats.length; i++) {
      if (!mats.has(nightMats[i].mat)) nightMats[w++] = nightMats[i];
    }
    nightMats.length = w;
  }
  geos.forEach((g) => g.dispose());
  texs.forEach((t) => t.dispose());
  mats.forEach((mt) => mt.dispose());
}

function fetchGlbRaw(url: string): Promise<THREE.Group | null> {
  return new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => {
        loadedCount++;
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        console.warn("[assets] GLB load failed, keeping fallback:", url, err);
        resolve(null);
      }
    );
  });
}

export function loadGlb(url: string): Promise<THREE.Group | null> {
  let promise = cache.get(url);
  if (!promise) {
    promise = fetchGlbRaw(url);
    cache.set(url, promise);
  }
  return promise;
}

function isHiddenByAncestor(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return true;
    cur = cur.parent;
  }
  return false;
}

function finalizeGlbScene(root: THREE.Group, opts: CloneOpts, inPlace: boolean): THREE.Group {
  const hideSet = opts.hide ? new Set(opts.hide) : null;
  const matMap = new Map<THREE.Material, THREE.Material>();

  root.traverse((node) => {
    if (hideSet && hideSet.has(node.name)) node.visible = false;
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const oldMat = mesh.material;
    const processMat = (m: THREE.Material): THREE.Material => {
      const existing = matMap.get(m);
      if (existing) return existing;
      const out = inPlace ? m : m.clone();
      matMap.set(m, out);
      const std = out as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial) {
        if (std.map) std.map.anisotropy = Math.max(std.map.anisotropy || 1, 4);
        if (std.normalMap) std.normalMap.anisotropy = Math.max(std.normalMap.anisotropy || 1, 4);
        // Enhance PBR material separation on hero GLBs (Twin Towers sail glass, steel bridges vs stone/brick)
        if (std.metalness > 0.35 || std.roughness < 0.34) {
          std.envMapIntensity = Math.max(std.envMapIntensity || 1.0, 1.18);
        } else if (std.roughness > 0.72 && std.metalness < 0.12) {
          std.envMapIntensity = Math.min(std.envMapIntensity || 1.0, 0.78);
        }
        if (std.name === "cabin_glass" || std.name === "optic_cover") {
          std.depthWrite = false;
          std.side = THREE.DoubleSide;
        }
        if (opts.paint !== undefined && std.name.startsWith("body_paint")) {
          std.color.setHex(opts.paint);
        }
        if (!opts.skipNightRegister && std.name.startsWith("emit_night")) {
          const base = std.emissiveIntensity || 1.5;
          nightMats.push({ mat: std, base });
        }
      }
      return out;
    };
    mesh.material = Array.isArray(oldMat) ? oldMat.map(processMat) : processMat(oldMat);
  });

  if (opts.mergeStatic) {
    root.updateMatrixWorld(true);
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const srcGeos = new Set<THREE.BufferGeometry>();
    const keepNodes: THREE.Object3D[] = [];
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || isHiddenByAncestor(mesh)) return;
      if (Array.isArray(mesh.material) || !mesh.geometry) { keepNodes.push(mesh); return; }
      srcGeos.add(mesh.geometry);
      let g = mesh.geometry.clone();
      if (g.index) g = g.toNonIndexed();
      g.applyMatrix4(mesh.matrixWorld);
      if (!g.getAttribute("normal")) g.computeVertexNormals();
      if (!g.getAttribute("uv")) {
        const cnt = g.getAttribute("position").count;
        g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
      }
      for (const k of Object.keys(g.attributes)) {
        if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
      }
      let list = byMat.get(mesh.material);
      if (!list) { list = []; byMat.set(mesh.material, list); }
      list.push(g);
    });
    if (byMat.size > 0 && keepNodes.length === 0) {
      const merged = new THREE.Group();
      merged.name = root.name || "MergedHero";
      for (const [mat, geos] of byMat) {
        const mg = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
        if (mg) {
          mg.computeBoundingSphere();
          const mm = new THREE.Mesh(mg, mat);
          mm.castShadow = mat.name !== "cabin_glass" && mat.name !== "optic_cover";
          mm.receiveShadow = true;
          mm.frustumCulled = true;
          merged.add(mm);
        }
        if (geos.length > 1) geos.forEach((gg) => gg.dispose());
      }
      // 一次性加载路径直接释放原始未合并子几何，彻底杜绝双份显存驻留
      if (inPlace) srcGeos.forEach((sg) => sg.dispose());
      return merged;
    }
  }
  return root;
}

// 唯一静态地标直通加载：不进全局 raw cache，直接原地按材质合并并释放临时未合并子几何，节省 50%+ 显存
export async function loadGlbOneShot(url: string, opts: CloneOpts = {}): Promise<THREE.Group | null> {
  const src = await fetchGlbRaw(url);
  if (!src) return null;
  return finalizeGlbScene(src, opts, true);
}

export async function cloneGlb(url: string, opts: CloneOpts = {}): Promise<THREE.Group | null> {
  const src = await loadGlb(url);
  if (!src) return null;
  return finalizeGlbScene(src.clone(true), opts, false);
}

export function upgradeGroup(holder: THREE.Group, url: string, opts: CloneOpts = {}): Promise<boolean> {
  const keepSet = new Set(opts.keep ?? []);
  const placeholders = holder.children.filter((c) => !keepSet.has(c));
  return cloneGlb(url, opts).then((model) => {
    if (!model) return false;
    for (const old of placeholders) holder.remove(old);
    holder.add(model);
    return true;
  });
}

export function upgradeInstanced(mesh: THREE.InstancedMesh, url: string, opts: CloneOpts = {}): Promise<boolean> {
  return loadGlbOneShot(url, { ...opts, skipNightRegister: true }).then((model) => {
    if (!model) return false;
    // Strip hidden branches before merging into vertex-colored BufferGeometry
    const toRemove: THREE.Object3D[] = [];
    model.traverse((o) => {
      if (o !== model && isHiddenByAncestor(o) && o.parent && !isHiddenByAncestor(o.parent)) toRemove.push(o);
    });
    for (const o of toRemove) o.parent?.remove(o);
    const oldGeo = mesh.geometry;
    mesh.geometry = mergeGroup(model);
    oldGeo.dispose();
    // 合并完成后彻底释放临时 GLB 全部几何、材质与贴图，零显存残留
    disposeObject3D(model, true);
    return true;
  });
}

// 随昼夜动态切换 GLB 夜间窗灯/灯带发光强度
export function updateNightMaterials(night: number) {
  const level = Math.max(0.06, Math.min(1.0, night * 1.15));
  for (let i = 0; i < nightMats.length; i++) {
    const item = nightMats[i];
    item.mat.emissiveIntensity = item.base * level;
  }
}

// 为 Blender PBR 金属与玻璃幕墙材质生成轻量级程序化海天反射环境贴图
export function createSkyEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const skyGeo = new THREE.SphereGeometry(50, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec3 vP;
      void main() {
        float y = vP.y;
        vec3 zenith = vec3(0.28, 0.56, 0.92);
        vec3 horizon = vec3(0.95, 0.84, 0.72);
        vec3 sea = vec3(0.18, 0.34, 0.48);
        vec3 col = y >= 0.0 ? mix(horizon, zenith, pow(y, 0.55)) : mix(horizon * 0.75, sea, pow(-y, 0.4));
        float sun = pow(max(dot(vP, normalize(vec3(0.55, 0.32, -0.77))), 0.0), 28.0);
        col += vec3(1.0, 0.85, 0.62) * sun * 2.2;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));
  const rt = pmrem.fromScene(envScene, 0.04);
  skyGeo.dispose();
  skyMat.dispose();
  pmrem.dispose();
  return rt.texture;
}

// 随太阳高度角、昼夜与云雾动态刷新 PBR 环境反射贴图（复用单个 PMREMGenerator，零显存泄漏）
export class DynamicSkyEnv {
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private skyMat: THREE.ShaderMaterial;
  private rt: THREE.WebGLRenderTarget | null = null;
  private disposed = false;
  private lastEl = 999;
  private lastNight = -1;
  private lastOvercast = -1;
  private cooldown = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    const skyGeo = new THREE.SphereGeometry(50, 24, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uStreet: { value: null },
        uStreetWeight: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.32, -0.77).normalize() },
        uSunCol: { value: new THREE.Color(1.0, 0.86, 0.64) },
        uZenith: { value: new THREE.Color(0.24, 0.54, 0.92) },
        uHorizon: { value: new THREE.Color(0.92, 0.84, 0.74) },
        uSea: { value: new THREE.Color(0.14, 0.28, 0.42) },
        uNight: { value: 0 },
      },
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec3 vP;
        uniform vec3 uSunDir, uSunCol, uZenith, uHorizon, uSea;
        uniform float uNight, uStreetWeight;
        uniform sampler2D uStreet;
        void main() {
          float y = vP.y;
          vec3 col = y >= 0.0
            ? mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.52))
            : mix(uHorizon * 0.72, uSea, pow(clamp(-y, 0.0, 1.0), 0.38));
          // 程序化云霞亮带与金属清漆高光反射条纹（赋予车漆/玻璃真实层次）
          float az = atan(vP.z, vP.x);
          float cloudRibbon = smoothstep(0.04, 0.28, y) * (1.0 - smoothstep(0.32, 0.78, y))
            * (0.5 + 0.5 * sin(az * 3.0 + y * 11.0) * cos(az * 5.0 - y * 7.0));
          col += mix(uHorizon * 0.45, uSunCol * 0.55, 0.5) * cloudRibbon * (1.0 - uNight * 0.75);
          vec3 sDir = normalize(uSunDir);
          float sd = max(dot(vP, sDir), 0.0);
          float sun = pow(sd, 48.0) * 2.6 + pow(sd, 6.0) * 0.32;
          col += uSunCol * sun * (1.0 - uNight * 0.78);
          // 地平线微亮反射锋线（汽车侧面腰线高光的关键）
          float horizonEdge = exp(-abs(y) * 18.0);
          col += mix(uHorizon * 0.38, vec3(0.75, 0.48, 0.22), uNight) * horizonEdge;
          // 夜间城市天际线暖橙+青蓝霓虹反射带
          float cityBand = exp(-pow((y - 0.03) * 9.5, 2.0)) * uNight;
          float neonVar = 0.5 + 0.5 * sin(az * 7.0);
          col += mix(vec3(0.62, 0.38, 0.16), vec3(0.18, 0.52, 0.85), neonVar * 0.42) * cityBand * 1.35;
          // Use measured horizon radiance for glass and paint. Retain the moving sun and night sky.
          vec3 dir = normalize(vP);
          vec2 st = vec2(atan(dir.z, dir.x) * 0.15915494 + 0.5, asin(clamp(dir.y,-1.0,1.0)) * 0.31830989 + 0.5);
          vec3 street = min(texture2D(uStreet, st).rgb, vec3(6.0));
          float city = (1.0 - smoothstep(0.18,0.78,dir.y)) * uStreetWeight;
          col = mix(col, street * 0.78 + col * 0.095, city);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.envScene.add(new THREE.Mesh(skyGeo, this.skyMat));
    void new RGBELoader().loadAsync("/textures/urban_street_02.hdr").then(texture => {
      if (this.disposed) {
        texture.dispose();
        return;
      }
      texture.wrapS = THREE.RepeatWrapping;
      this.skyMat.uniforms.uStreet.value = texture;
      this.lastEl = 999;
      this.cooldown = 0;
    }).catch(() => { /* Keep the weather-driven sky on a failed HDR request. */ });
  }

  update(scene: THREE.Scene, dt: number, sunDir: THREE.Vector3, sunCol: THREE.Color, ambSky: THREE.Color, fogCol: THREE.Color, night: number, overcast: number, force = false) {
    this.cooldown -= dt;
    const el = sunDir.y;
    const changed = force || Math.abs(el - this.lastEl) > 0.06 || Math.abs(night - this.lastNight) > 0.07 || Math.abs(overcast - this.lastOvercast) > 0.12;
    if (!changed || (this.cooldown > 0 && !force)) return;
    this.cooldown = 3.5;
    this.lastEl = el;
    this.lastNight = night;
    this.lastOvercast = overcast;
    const u = this.skyMat.uniforms;
    u.uSunDir.value.copy(sunDir);
    u.uSunCol.value.copy(sunCol).multiplyScalar(0.72);
    u.uZenith.value.copy(ambSky).multiplyScalar(1.58);
    u.uHorizon.value.copy(fogCol).multiplyScalar(1.22);
    u.uSea.value.copy(fogCol).multiplyScalar(0.34).lerp(new THREE.Color(0.09, 0.34, 0.44), (1 - night) * 0.45);
    u.uNight.value = night;
    u.uStreetWeight.value = u.uStreet.value ? 0.91 * (1 - night) * (1 - 0.46 * overcast) : 0;
    const next = this.pmrem.fromScene(this.envScene, 0.008);
    scene.environment = next.texture;
    this.rt?.dispose();
    this.rt = next;
  }

  dispose() {
    this.disposed = true;
    this.skyMat.uniforms.uStreet.value?.dispose();
    this.skyMat.dispose();
    (this.envScene.children[0] as THREE.Mesh).geometry.dispose();
    this.rt?.dispose();
    this.pmrem.dispose();
  }
}
