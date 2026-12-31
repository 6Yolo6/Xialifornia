// 程序化低多边形模型（第一阶段不依赖外部资产）：角色、车辆、轮渡、地铁列车、客机。模型朝向 +Z。
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const matCache = new Map<string, THREE.MeshLambertMaterial>();
export function M(color: number, emissive = 0, opts: Partial<THREE.MeshLambertMaterialParameters> = {}): THREE.MeshLambertMaterial {
  const k = `${color}|${emissive}|${JSON.stringify(opts)}`;
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshLambertMaterial({ color, emissive, flatShading: true, ...opts }); matCache.set(k, m); }
  return m;
}

// 全局共享几何体与 PBR 载具材质缓存：消除全城 900+ 重复 Box/Cylinder/PlaneGeometry 与重复载具材质分配
const boxGeoCache = new Map<string, THREE.BoxGeometry>();
const cylGeoCache = new Map<string, THREE.CylinderGeometry>();
const planeGeoCache = new Map<string, THREE.PlaneGeometry>();
let sharedCarbon: THREE.MeshStandardMaterial | null = null;
let sharedChrome: THREE.MeshStandardMaterial | null = null;
let sharedRubber: THREE.MeshStandardMaterial | null = null;
let sharedTeakTex: THREE.CanvasTexture | null = null;
const glassCache = new Map<string, THREE.MeshPhysicalMaterial>();
const stdCache = new Map<string, THREE.MeshStandardMaterial>();
function stdMat(color: number, roughness = 0.65, metalness = 0.06, emissive = 0): THREE.MeshStandardMaterial {
  const k = `${color}|${roughness}|${metalness}|${emissive}`;
  let m = stdCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: emissive ? 0.85 : 0 });
    stdCache.set(k, m);
  }
  return m;
}

// 按材质原地合并静态子网格（保留动画/交互命名节点），单车 DrawCall 从 ~80 压缩至 ~8-12
export function bakeStaticGroup(root: THREE.Group, preserveNames?: Set<string>): THREE.Group {
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const byMat = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; castShadow: boolean }>();
  const toRemove: THREE.Mesh[] = [];

  const walk = (node: THREE.Object3D) => {
    if (node !== root && preserveNames && node.name && preserveNames.has(node.name)) return;
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && mesh.geometry) {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      rel.multiplyMatrices(invRoot, mesh.matrixWorld);
      g.applyMatrix4(rel);
      if (!g.getAttribute("normal")) g.computeVertexNormals();
      if (!g.getAttribute("uv")) {
        const cnt = g.getAttribute("position").count;
        g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
      }
      for (const k of Object.keys(g.attributes)) {
        if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
      }
      let entry = byMat.get(mesh.material);
      if (!entry) { entry = { geos: [], castShadow: false }; byMat.set(mesh.material, entry); }
      entry.geos.push(g);
      if (mesh.castShadow) entry.castShadow = true;
      toRemove.push(mesh);
      return;
    }
    for (let i = 0; i < node.children.length; i++) walk(node.children[i]);
  };
  walk(root);
  if (toRemove.length <= byMat.size) {
    for (const entry of byMat.values()) entry.geos.forEach((g) => g.dispose());
    return root;
  }
  for (const m of toRemove) m.parent?.remove(m);
  // 清理变空的非保留中间 Group
  const prune = (node: THREE.Object3D) => {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const ch = node.children[i];
      if (preserveNames && ch.name && preserveNames.has(ch.name)) continue;
      prune(ch);
      if (ch.type === "Group" && ch.children.length === 0) node.remove(ch);
    }
  };
  prune(root);
  for (const [mat, entry] of byMat) {
    const mg = entry.geos.length === 1 ? entry.geos[0] : mergeGeometries(entry.geos, false);
    if (entry.geos.length > 1) entry.geos.forEach((g) => g.dispose());
    if (!mg) continue;
    mg.computeBoundingSphere();
    const mm = new THREE.Mesh(mg, mat);
    mm.castShadow = entry.castShadow;
    mm.receiveShadow = true;
    root.add(mm);
  }
  return root;
}

// 雕塑载具共享 PBR 材质工具
function carPaint(color: number, roughness = 0.16, metalness = 0.76): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.12,
  });
  m.name = "body_paint";
  return m;
}
function tintedGlass(opacity = 0.72, color = 0x0b1622): THREE.MeshPhysicalMaterial {
  const k = `${opacity}|${color}`;
  let m = glassCache.get(k);
  if (m) return m;
  m = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.19,
    metalness: 0.02,
    clearcoat: 0.34,
    clearcoatRoughness: 0.16,
    reflectivity: 0.46,
    envMapIntensity: 1.25,
    transparent: true,
    opacity,
  });
  glassCache.set(k, m);
  return m;
}
function carbonMat(): THREE.MeshStandardMaterial {
  return sharedCarbon ?? (sharedCarbon = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.36, metalness: 0.42, envMapIntensity: 1.15 }));
}
function chromeMat(): THREE.MeshStandardMaterial {
  return sharedChrome ?? (sharedChrome = new THREE.MeshStandardMaterial({ color: 0xdce4ec, roughness: 0.12, metalness: 0.96, envMapIntensity: 1.6 }));
}
function rubberMat(): THREE.MeshStandardMaterial {
  return sharedRubber ?? (sharedRubber = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.86, metalness: 0.05 }));
}

// 沿车辆侧面轮廓(z, y)挤压并带倒角 + 可选 3D 截面收腰/溜背/V型船首曲面雕塑，自动对齐车头朝向 +Z
export function sculptProfile(
  pts: [number, number][],
  width: number,
  bevel = 0.08,
  bevelSeg = 3,
  taper?: (z: number, y: number, x: number) => number,
  keelLift?: (z: number, y: number, x: number) => number
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const innerW = Math.max(0.08, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: innerW,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: bevelSeg,
    curveSegments: 8,
  });
  geo.translate(0, 0, -innerW / 2);
  geo.rotateY(-Math.PI / 2);
  if (taper || keelLift) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const nx = taper ? vx * taper(vz, vy, vx) : vx;
      const ny = keelLift ? vy + keelLift(vz, vy, nx) : vy;
      pos.setXYZ(i, nx, ny, vz);
    }
    pos.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

const wheelGeometryCache = new Map<string, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry; disc: THREE.BufferGeometry; caliper: THREE.BufferGeometry }>();
const rimMaterials = new Map<number, THREE.MeshStandardMaterial>();
const caliperMaterials = new Map<number, THREE.MeshStandardMaterial>();
const brakeSteel = new THREE.MeshStandardMaterial({ color: 0x707780, roughness: 0.42, metalness: 0.67 });

function wheelGeometries(radius: number, width: number, spokes: number) {
  const key = `${radius}|${width}|${spokes}`;
  const cached = wheelGeometryCache.get(key);
  if (cached) return cached;

  const half = width * 0.5;
  const segments = width < 0.28 ? 16 : 28;
  const lathe = (profile: [number, number][], sides = segments) => new THREE.LatheGeometry(
    profile.map(([radial, axial]) => new THREE.Vector2(radial * radius, axial * half)), sides
  ).rotateZ(-Math.PI / 2);
  const tire = lathe([
    [0.73, -0.83], [0.83, -0.96], [0.91, -1], [0.975, -0.83],
    [1, -0.55], [1, 0.55], [0.975, 0.83], [0.91, 1],
    [0.83, 0.96], [0.73, 0.83], [0.73, -0.83],
  ]);
  const rimParts: THREE.BufferGeometry[] = [
    lathe([[0.73, -0.83], [0.743, 0.83], [0.723, 0.94], [0.683, 0.92], [0.66, 0.68], [0.66, -0.83]]),
    new THREE.CylinderGeometry(radius * 0.22, radius * 0.25, half * 0.32, 16).rotateZ(-Math.PI / 2).translate(half * 0.79, 0, 0),
  ];
  for (let index = 0; index < spokes; index++) {
    const angle = index * Math.PI * 2 / spokes;
    for (const branch of [-1, 1]) {
      const inner = angle + branch * 0.10;
      const outer = angle + branch * 0.23;
      const innerY = Math.cos(inner) * radius * 0.18, innerZ = Math.sin(inner) * radius * 0.18;
      const outerY = Math.cos(outer) * radius * 0.69, outerZ = Math.sin(outer) * radius * 0.69;
      rimParts.push(new THREE.BoxGeometry(0.022, Math.hypot(outerY - innerY, outerZ - innerZ), radius * 0.078)
        .rotateX(Math.atan2(outerZ - innerZ, outerY - innerY))
        .translate(half * 0.76, (innerY + outerY) * 0.5, (innerZ + outerZ) * 0.5));
    }
    rimParts.push(new THREE.CylinderGeometry(radius * 0.026, radius * 0.026, 0.012, 6)
      .rotateZ(-Math.PI / 2).translate(half * 0.96, Math.cos(angle) * radius * 0.14, Math.sin(angle) * radius * 0.14));
  }
  const rim = mergeGeometries(rimParts)!;
  for (const geometry of rimParts) geometry.dispose();

  const disc = lathe([[0.23, 0.38], [0.60, 0.38], [0.60, 0.54], [0.57, 0.58], [0.23, 0.58]], 16);
  const caliper = new THREE.BoxGeometry(width * 0.58, radius * 0.20, radius * 0.36)
    .rotateX(-0.64).translate(half * 0.24, radius * 0.46, -radius * 0.34);
  const result = { tire, rim, disc, caliper };
  wheelGeometryCache.set(key, result);
  return result;
}

function makeWheelAssembly(
  r: number,
  w: number,
  x: number,
  y: number,
  z: number,
  opts: { caliperColor?: number; spokes?: number; rimColor?: number; name?: string; steerName?: string } = {}
): THREE.Group {
  const steerGrp = new THREE.Group();
  steerGrp.position.set(x, y, z);
  if (opts.steerName) steerGrp.name = opts.steerName;

  const spinGrp = new THREE.Group();
  if (opts.name) spinGrp.name = opts.name;
  steerGrp.add(spinGrp);

  const geometry = wheelGeometries(r, w, opts.spokes ?? 5);
  const rimColor = opts.rimColor ?? 0xd0d8e0;
  let rimMaterial = rimMaterials.get(rimColor);
  if (!rimMaterial) {
    rimMaterial = new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.26, metalness: 0.72, envMapIntensity: 1.1 });
    rimMaterials.set(rimColor, rimMaterial);
  }
  const sideRotation = x < 0 ? Math.PI : 0;
  const tire = new THREE.Mesh(geometry.tire, rubberMat());
  tire.castShadow = true;
  spinGrp.add(tire);
  const rim = new THREE.Mesh(geometry.rim, rimMaterial);
  rim.rotation.y = sideRotation;
  spinGrp.add(rim);
  const disc = new THREE.Mesh(geometry.disc, brakeSteel);
  disc.rotation.y = sideRotation;
  steerGrp.add(disc);
  if (opts.caliperColor !== undefined) {
    let caliperMaterial = caliperMaterials.get(opts.caliperColor);
    if (!caliperMaterial) {
      caliperMaterial = new THREE.MeshStandardMaterial({ color: opts.caliperColor, roughness: 0.32, metalness: 0.24 });
      caliperMaterials.set(opts.caliperColor, caliperMaterial);
    }
    const caliper = new THREE.Mesh(geometry.caliper, caliperMaterial);
    caliper.rotation.y = sideRotation;
    steerGrp.add(caliper);
  }
  return steerGrp;
}

function wheelArch(centerZ: number, centerY: number, radius: number, sillY: number): [number, number][] {
  const edgeAngle = Math.asin((sillY - centerY) / radius);
  const sweep = Math.PI - 2 * edgeAngle;
  return Array.from({ length: 15 }, (_, index) => {
    const angle = Math.PI - edgeAngle - sweep * index / 14;
    return [centerZ + radius * Math.cos(angle), centerY + radius * Math.sin(angle)];
  });
}

function fascia(points: [number, number][], depth: number, front: number, material: THREE.Material, side = 1) {
  const outline = new THREE.Shape(points.map(([width, height]) => new THREE.Vector2(width * side, height)));
  const geometry = new THREE.ExtrudeGeometry(outline, { depth, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  geometry.translate(0, 0, front - depth);
  return new THREE.Mesh(geometry, material);
}

function makeTeakDeckTexture(): THREE.CanvasTexture {
  if (sharedTeakTex) return sharedTeakTex;
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 256;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#b88248";
  c.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 24) {
    c.fillStyle = x % 48 === 0 ? "#c58e52" : "#ad763f";
    c.fillRect(x, 0, 21, 256);
    c.fillStyle = "#2b1c0e";
    c.fillRect(x + 21, 0, 3, 256);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedTeakTex = tex;
  return tex;
}
export function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const k = `${w}|${h}|${d}`;
  let g = boxGeoCache.get(k);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); boxGeoCache.set(k, g); }
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); return m;
}
export function cyl(r: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 10, axis: "x" | "y" | "z" = "y"): THREE.Mesh {
  const k = `${r}|${h}|${seg}|${axis}`;
  let g = cylGeoCache.get(k);
  if (!g) { g = new THREE.CylinderGeometry(r, r, h, seg); if (axis === "x") g.rotateZ(Math.PI / 2); if (axis === "z") g.rotateX(Math.PI / 2); cylGeoCache.set(k, g); }
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); return m;
}
export function label(text: string, w: number, h: number, opts: { bg?: string; fg?: string; font?: number; emissive?: boolean; sub?: string } = {}): THREE.Mesh {
  const cw = w >= 6 ? 384 : 256;
  const cv = document.createElement("canvas"); cv.width = cw; cv.height = Math.max(32, Math.round((cw * h) / w));
  const c = cv.getContext("2d")!; c.fillStyle = opts.bg ?? "#0b2a4a"; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = opts.fg ?? "#ffffff"; c.textAlign = "center"; c.textBaseline = "middle";
  const fs = opts.font ?? Math.min(cv.height * 0.5, (cv.width / Math.max(4, text.length)) * 1.5);
  c.font = `700 ${fs}px "Microsoft YaHei", "PingFang SC", sans-serif`; c.fillText(text, cv.width / 2, cv.height * (opts.sub ? 0.38 : 0.5), cv.width * 0.93);
  if (opts.sub) { c.font = `500 ${fs * 0.45}px "Segoe UI", sans-serif`; c.fillText(opts.sub, cv.width / 2, cv.height * 0.76, cv.width * 0.93); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = opts.emissive === false ? new THREE.MeshLambertMaterial({ map: t }) : new THREE.MeshBasicMaterial({ map: t, toneMapped: true });
  const pk = `${w}|${h}`;
  let pg = planeGeoCache.get(pk);
  if (!pg) { pg = new THREE.PlaneGeometry(w, h); planeGeoCache.set(pk, pg); }
  return new THREE.Mesh(pg, mat);
}

export interface PersonRig { root: THREE.Group; legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group; body: THREE.Group }
let sharedHeadGeo: THREE.SphereGeometry | null = null;
let sharedHairGeo: THREE.SphereGeometry | null = null;
let sharedTorsoGeo: THREE.CylinderGeometry | null = null;
export function makePerson(shirt = 0xf4a03a, pants = 0x2c3e50, skin = 0xe8b88f): PersonRig {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const shirtMat = stdMat(shirt, 0.78, 0.02);
  const pantsMat = stdMat(pants, 0.82, 0.02);
  const skinMat = stdMat(skin, 0.62, 0.02);
  const hairMat = stdMat(0x261d17, 0.72, 0.04);
  const shoeMat = stdMat(0xf2f4f7, 0.45, 0.05);
  const soleMat = stdMat(0x2a3038, 0.85, 0.02);
  const packMat = stdMat(0x253545, 0.74, 0.08);
  const shadesMat = stdMat(0x111820, 0.14, 0.65);

  if (!sharedTorsoGeo) {
    sharedTorsoGeo = new THREE.CylinderGeometry(0.18, 0.16, 0.52, 8);
    sharedTorsoGeo.scale(1.22, 1, 0.72);
  }
  if (!sharedHeadGeo) sharedHeadGeo = new THREE.SphereGeometry(0.132, 12, 10);
  if (!sharedHairGeo) {
    sharedHairGeo = new THREE.SphereGeometry(0.142, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
  }

  // Sculpted torso, collar, waist belt & compact coastal daypack
  const torso = new THREE.Mesh(sharedTorsoGeo, shirtMat);
  torso.position.set(0, 1.15, 0); torso.castShadow = true; body.add(torso);
  body.add(box(0.36, 0.08, 0.22, pantsMat, 0, 0.88, 0));
  body.add(box(0.26, 0.34, 0.12, packMat, 0, 1.16, -0.15));
  body.add(box(0.22, 0.08, 0.04, stdMat(0xe89b3c, 0.55, 0.05), 0, 1.24, -0.21));
  // Neck, head, layered hair & coastal sunglasses
  body.add(cyl(0.052, 0.11, skinMat, 0, 1.46, 0, 8));
  const head = new THREE.Mesh(sharedHeadGeo, skinMat);
  head.position.set(0, 1.60, 0); head.castShadow = true; body.add(head);
  const hair = new THREE.Mesh(sharedHairGeo, hairMat);
  hair.position.set(0, 1.62, -0.015); body.add(hair);
  body.add(box(0.18, 0.055, 0.05, shadesMat, 0, 1.615, 0.118));

  // Multi-part limbs preserving exact pivot hierarchy for poseWalk / poseSit
  const makeLeg = (x: number) => {
    const g = new THREE.Group(); g.position.set(x, 0.86, 0);
    g.add(cyl(0.072, 0.40, pantsMat, 0, -0.20, 0, 8));
    g.add(cyl(0.060, 0.36, pantsMat, 0, -0.56, 0, 8));
    // Coastal sneakers with dark tread & white upper (sole bottom strictly at y = 0)
    g.add(box(0.13, 0.09, 0.23, shoeMat, 0, -0.795, 0.04));
    g.add(box(0.136, 0.03, 0.24, soleMat, 0, -0.845, 0.04));
    body.add(g);
    return g;
  };
  const makeArm = (x: number) => {
    const g = new THREE.Group(); g.position.set(x, 1.38, 0);
    g.add(cyl(0.054, 0.22, shirtMat, 0, -0.11, 0, 7));
    g.add(cyl(0.042, 0.28, skinMat, 0, -0.35, 0, 7));
    g.add(box(0.068, 0.085, 0.072, skinMat, 0, -0.52, 0.01));
    body.add(g);
    return g;
  };
  const legL = makeLeg(-0.105), legR = makeLeg(0.105);
  const armL = makeArm(-0.265), armR = makeArm(0.265);
  return { root, legL, legR, armL, armR, body };
}
export function poseWalk(r: PersonRig, phase: number, amp: number) {
  const s = Math.sin(phase) * amp; r.legL.rotation.x = s; r.legR.rotation.x = -s; r.armL.rotation.x = -s * 0.8; r.armR.rotation.x = s * 0.8; r.body.position.y = Math.abs(Math.cos(phase)) * 0.04 * amp;
}
export function poseSit(r: PersonRig, ride = false) {
  r.legL.rotation.x = r.legR.rotation.x = ride ? -0.44 : -1.45; r.armL.rotation.x = r.armR.rotation.x = ride ? -0.78 : -0.4; r.body.position.y = ride ? -0.22 : -0.45;
}

function wheel(r: number, w: number, x: number, y: number, z: number) { return cyl(r, w, M(0x15171a), x, y, z, 12, "x"); }
export type VehicleKind = "bicycle" | "ebike" | "van" | "car" | "sports" | "suv" | "boat" | "heli";
export function makeVehicle(kind: VehicleKind, color?: number): THREE.Group {
  const g = new THREE.Group();
  if (kind === "sports") {
    const paint = color ?? 0xe62b22;
    const bodyMat = carPaint(paint, 0.22, 0.48);
    const carbon = carbonMat();
    const chrome = chromeMat();
    const glass = tintedGlass(0.76, 0x0a1622);
    const interiorMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.72, metalness: 0.12 });

    // 3D 锥形收腰楔形超跑主车体雕塑（低趴尖鼻 + 收紧侧腰 + 饱满宽体后肩 + 倾角收顶）
    const mainGeo = sculptProfile([
      [-2.24, 0.30], ...wheelArch(-1.36, 0.352, 0.435, 0.30),
      ...wheelArch(1.38, 0.334, 0.418, 0.27), [2.22, 0.27], [2.30, 0.44], [2.12, 0.66],
      [1.35, 0.82], [0.72, 0.88], [-0.55, 0.92], [-1.62, 0.94],
      [-2.22, 0.86], [-2.28, 0.56],
    ], 1.96, 0.045, 3, (z, y) => {
      const nose = z > 1.2 ? 1.0 - ((z - 1.2) / 1.15) * 0.14 : 1.0;
      const waist = Math.exp(-Math.pow((z - 0.15) / 0.85, 2)) * 0.06;
      const rear = z < -1.85 ? 1.0 - ((-1.85 - z) / 0.55) * 0.07 : 1.0;
      const topSlope = y > 0.72 ? 1.0 - ((y - 0.72) / 0.32) * 0.09 : 1.0;
      return nose * (1.0 - waist) * rear * topSlope;
    });
    const body = new THREE.Mesh(mainGeo, bodyMat); body.name = "body_paint"; body.castShadow = true; body.receiveShadow = true; g.add(body);

    // 宽体前后轮拱肩部强化（双侧肌肉线条）
    const fenderGeo = sculptProfile([
      [-2.08, 0.36], ...wheelArch(-1.36, 0.352, 0.437, 0.36),
      ...wheelArch(1.38, 0.334, 0.420, 0.34), [2.04, 0.34], [1.96, 0.72], [1.18, 0.84],
      [0.45, 0.76], [-0.55, 0.80], [-1.38, 0.96], [-2.12, 0.86],
    ], 2.08, 0.034, 2, (z, y) => {
      const haunch = z < -0.7 ? 1.04 : (z > 0.9 ? 0.98 : 0.92);
      const topSlope = y > 0.74 ? 1.0 - ((y - 0.74) / 0.32) * 0.12 : 1.0;
      return haunch * topSlope;
    });
    const fenders = new THREE.Mesh(fenderGeo, bodyMat); fenders.name = "body_paint_fender"; fenders.castShadow = true; g.add(fenders);
    g.add(box(1.46, 0.15, 4.22, carbon, 0, 0.31, 0));

    // 溜背水滴型 3D 收顶座舱玻璃（真实超跑 Tumblehome 内倾角）+ 弧顶
    const canopyGeo = sculptProfile([
      [-1.48, 0.85], [0.92, 0.80], [0.34, 1.24], [-0.52, 1.25], [-1.22, 1.00],
    ], 1.54, 0.06, 2, (z, y) => {
      const hFrac = Math.max(0, (y - 0.80) / 0.48);
      const rearTaper = z < -0.4 ? 1.0 - ((-0.4 - z) / 1.2) * 0.24 : 1.0;
      const frontTaper = z > 0.35 ? 1.0 - ((z - 0.35) / 0.75) * 0.14 : 1.0;
      return (1.0 - hFrac * 0.24) * rearTaper * frontTaper;
    });
    const canopy = new THREE.Mesh(canopyGeo, glass); canopy.castShadow = true; g.add(canopy);
    for (const side of [-1, 1]) {
      const windowRail = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.696 * side, 0.879, 0.86),
        new THREE.Vector3(0.635 * side, 1.187, 0.452),
        new THREE.Vector3(0.589 * side, 1.269, 0.286),
        new THREE.Vector3(0.582 * side, 1.273, -0.48),
        new THREE.Vector3(0.592 * side, 1.215, -0.74),
        new THREE.Vector3(0.603 * side, 0.951, -1.411),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(windowRail, 17, 0.029, 5, false), carbon));
      const pillar = box(0.047, 0.38, 0.082, carbon, side * 0.66, 1.083, -0.42);
      pillar.rotation.z = side * 0.39;
      pillar.rotation.x = -0.16;
      g.add(pillar);
    }
    const windshield = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.635, 1.187, 0.452),
      new THREE.Vector3(-0.34, 1.229, 0.36),
      new THREE.Vector3(0, 1.238, 0.33),
      new THREE.Vector3(0.34, 1.229, 0.36),
      new THREE.Vector3(0.635, 1.187, 0.452),
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(windshield, 12, 0.028, 5, false), carbon));

    const roofGeo = sculptProfile([
      [-0.68, 1.21], [0.30, 1.21], [0.18, 1.28], [-0.56, 1.28],
    ], 1.16, 0.03, 2, (z) => z < -0.2 ? 1.0 - ((-0.2 - z) / 0.65) * 0.12 : 1.0);
    const roof = new THREE.Mesh(roofGeo, bodyMat); roof.name = "body_paint_roof"; g.add(roof);

    // 驾驶舱座椅与中控（透过半透明玻璃隐约可见）
    for (const sx of [-0.34, 0.34]) {
      const seat = box(0.42, 0.48, 0.42, interiorMat, sx, 0.86, -0.25);
      seat.rotation.x = -0.24; g.add(seat);
      g.add(box(0.24, 0.20, 0.12, interiorMat, sx, 1.14, -0.44)); // 桶椅头枕
    }
    g.add(box(1.18, 0.22, 0.38, interiorMat, 0, 0.84, 0.42));
    const steerW = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.024, 8, 16), carbon);
    steerW.position.set(-0.34, 0.94, 0.26); steerW.rotation.x = -0.42; g.add(steerW);
    // 前机盖空气动力导流散热口（双对称碳纤 NACA 风道）
    for (const sx of [-0.38, 0.38]) {
      const vent = box(0.22, 0.018, 0.44, carbon, sx, 0.865, 1.36);
      vent.rotation.x = 0.15; g.add(vent);
      for (let index = 0; index < 4; index++) {
        const rib = box(0.19, 0.018, 0.043, bodyMat, sx, 0.904 - index * 0.014, 1.22 + index * 0.093);
        rib.rotation.x = 0.42;
        g.add(rib);
      }
    }
    // 发动机舱百叶格栅（中置超跑特色）
    for (let i = 0; i < 4; i++) {
      const louver = box(0.94 - i * 0.055, 0.027, 0.13, carbon, 0, 1.016 - i * 0.013, -1.30 - i * 0.175);
      louver.rotation.x = -0.23; g.add(louver);
    }
    // 空气动力学套件：碳纤前铲、侧裙风刀、双支柱鹅颈GT尾翼、后扩散器导流鳍
    const splitter = sculptProfile([[-1.01, 1.92], [-1.04, 2.24], [-0.75, 2.385], [0, 2.42], [0.75, 2.385], [1.04, 2.24], [1.01, 1.92]], 0.066, 0.009, 1);
    splitter.rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0.23, 0);
    g.add(new THREE.Mesh(splitter, carbon));
    for (const sx of [-0.98, 0.98]) {
      const canard = box(0.06, 0.14, 0.36, carbon, sx * 1.02, 0.32, 2.04);
      canard.rotation.x = -0.18; g.add(canard); // 前唇碳纤风刀
    }
    for (const sx of [-0.98, 0.98]) {
      g.add(box(0.12, 0.077, 1.98, carbon, sx, 0.26, 0));
      const intake = sculptProfile([[-0.88, 0.35], [-0.59, 0.36], [0.07, 0.69], [-0.72, 0.735]], 0.062, 0.014, 2,
        undefined, undefined);
      intake.rotateY(sx * -0.11).translate(sx * 1.018, 0, 0);
      g.add(new THREE.Mesh(intake, carbon));
      const blade = sculptProfile([[-0.84, 0.32], [-0.57, 0.34], [0.19, 0.66], [-0.47, 0.49]], 0.077, 0.01, 1);
      blade.rotateY(sx * -0.11).translate(sx * 1.036, 0, 0);
      g.add(new THREE.Mesh(blade, bodyMat));
      g.add(box(0.032, 0.027, 0.18, carbon, sx * 0.997, 0.795, -0.12));
      // 空气动力外后视镜 + 细支臂
      g.add(box(0.14, 0.04, 0.06, carbon, sx * 0.86, 0.92, 0.56));
      const mirror = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), bodyMat);
      mirror.scale.set(0.136, 0.063, 0.084);
      mirror.position.set(sx * 0.99, 0.97, 0.56);
      g.add(mirror, box(0.175, 0.064, 0.013, chrome, sx * 0.99, 0.972, 0.497));
    }
    // 主动式鹅颈碳纤维 GT 尾翼（支持高速/急刹/氮气动态仰角偏转）+ 双支柱
    const activeWing = new THREE.Group();
    activeWing.name = "active_wing";
    activeWing.position.set(0, 1.16, -2.06);
    activeWing.add(box(1.92, 0.045, 0.32, carbon, 0, 0.02, 0));
    activeWing.add(box(1.88, 0.02, 0.06, bodyMat, 0, 0.048, -0.13));
    for (const sx of [-0.96, 0.96]) activeWing.add(box(0.04, 0.22, 0.36, carbon, sx, -0.02, 0));
    g.add(activeWing);
    for (const sx of [-0.52, 0.52]) {
      const strut = box(0.05, 0.32, 0.16, carbon, sx, 1.02, -2.00);
      strut.rotation.x = -0.16; g.add(strut);
    }
    // 内凹熏黑车尾格栅腔体 + 贯穿式碳纤灯槽（告别平直红盒背影）
    g.add(fascia([[-0.92, 0.86], [-0.85, 0.63], [-0.59, 0.54], [0.59, 0.54], [0.85, 0.63], [0.92, 0.86]], 0.108, -2.26, carbon));
    for (let index = -7; index <= 7; index++) {
      const fin = box(0.014, 0.116, 0.021, interiorMat, index * 0.06, 0.657, -2.374);
      fin.rotation.z = -0.32;
      g.add(fin);
    }
    // 后扩散器与四出镀铬排气 + 氮气尾焰挂点
    g.add(box(1.90, 0.22, 0.28, carbon, 0, 0.32, -2.27));
    for (const fx of [-0.62, -0.22, 0.22, 0.62]) g.add(box(0.04, 0.18, 0.34, carbon, fx, 0.28, -2.32));
    for (const ex of [-0.54, -0.36, 0.36, 0.54]) {
      g.add(cyl(0.069, 0.22, chrome, ex, 0.33, -2.36, 16, "z"));
      g.add(cyl(0.056, 0.012, interiorMat, ex, 0.33, -2.47, 16, "z"));
    }
    const flameGrp = new THREE.Group(); flameGrp.name = "nitro_flames"; flameGrp.visible = false;
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x38d9ff, transparent: true, opacity: 0.9 });
    const flameCore = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 });
    for (const ex of [-0.45, 0.45]) {
      const outer = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.85, 8), flameMat);
      outer.rotation.x = -Math.PI / 2; outer.position.set(ex, 0.33, -2.72); flameGrp.add(outer);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.48, 8), flameCore);
      inner.rotation.x = -Math.PI / 2; inner.position.set(ex, 0.33, -2.55); flameGrp.add(inner);
    }
    g.add(flameGrp);

    // 前脸进气口 + 犀利 LED 日行灯眉 + 贯穿式立体发光尾灯
    g.add(fascia([[-0.52, 0.286], [-0.405, 0.482], [0.405, 0.482], [0.52, 0.286]], 0.14, 2.352, carbon));
    for (let index = -6; index <= 6; index++) {
      g.add(box(0.013, 0.147, 0.016, interiorMat, index * 0.062, 0.38, 2.361));
    }
    const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.96, 2.15) });
    for (const side of [-1, 1]) {
      g.add(fascia([[0.43, 0.48], [0.8, 0.495], [0.868, 0.30], [0.565, 0.286]], 0.14, 2.343, carbon, side));
      for (const height of [0.34, 0.399, 0.458]) {
        g.add(box(0.239, 0.013, 0.033, interiorMat, side * 0.678, height, 2.35));
      }
      g.add(fascia([[0.275, 0.646], [0.871, 0.72], [0.862, 0.56], [0.45, 0.553]], 0.165, 2.281, carbon, side));
      g.add(fascia([[0.331, 0.635], [0.848, 0.695], [0.819, 0.667], [0.42, 0.61]], 0.012, 2.294, headMat, side));
      for (const offset of [0.57, 0.68, 0.79]) {
        g.add(box(0.072, 0.024, 0.01, headMat, side * offset, 0.595, 2.293));
      }
    }
    g.add(fascia([[-0.067, 0.612], [0.067, 0.612], [0, 0.541]], 0.07, 2.304, chrome));
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2228 });
    const tailGrp = new THREE.Group(); tailGrp.name = "brake_lights";
    tailGrp.add(box(1.70, 0.027, 0.038, tailMat, 0, 0.819, -2.37));
    for (const sx of [-0.66, 0.66]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.014, 6, 20), tailMat);
      ring.position.set(sx, 0.709, -2.386); tailGrp.add(ring);
    }
    g.add(tailGrp);

    // 四组多辐运动轮毂 + 红色大卡钳（前轮可转向，四轮可滚动）
    for (const w of [
      makeWheelAssembly(0.36, 0.29, -0.95, 0.36, 1.38, { caliperColor: 0xe62020, spokes: 5, rimColor: 0xd8e0e8, name: "wheel_fl", steerName: "steer_fl" }),
      makeWheelAssembly(0.36, 0.29,  0.95, 0.36, 1.38, { caliperColor: 0xe62020, spokes: 5, rimColor: 0xd8e0e8, name: "wheel_fr", steerName: "steer_fr" }),
      makeWheelAssembly(0.38, 0.32, -0.97, 0.38, -1.36, { caliperColor: 0xe62020, spokes: 5, rimColor: 0xd8e0e8, name: "wheel_rl" }),
      makeWheelAssembly(0.38, 0.32,  0.97, 0.38, -1.36, { caliperColor: 0xe62020, spokes: 5, rimColor: 0xd8e0e8, name: "wheel_rr" }),
    ]) g.add(w);
    bakeStaticGroup(activeWing);
    bakeStaticGroup(g, new Set(["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr", "steer_fl", "steer_fr", "brake_lights", "active_wing", "nitro_flames"]));
  } else if (kind === "suv") {
    const paint = color ?? 0x224c68;
    const bodyMat = carPaint(paint, 0.24, 0.62);
    const trim = carbonMat();
    const chrome = chromeMat();
    const glass = tintedGlass(0.74, 0x0e1c28);

    // 硬派越野雕塑车身
    const bodyGeo = sculptProfile([
      [-2.36, 0.46], ...wheelArch(-1.50, 0.45, 0.535, 0.46), ...wheelArch(1.54, 0.45, 0.535, 0.46), [2.36, 0.46], [2.42, 0.78], [2.34, 1.18],
      [1.18, 1.26], [0.70, 1.88], [-2.12, 1.88], [-2.38, 1.42],
    ], 1.98, 0.048, 2);
    const b1 = new THREE.Mesh(bodyGeo, bodyMat); b1.name = "body_paint"; b1.castShadow = true; b1.receiveShadow = true; g.add(b1);

    // 环绕玻璃窗带（A/B/C 柱层次）
    const winGeo = sculptProfile([
      [-2.06, 1.28], [1.14, 1.24], [0.72, 1.80], [-2.02, 1.80],
    ], 2.02, 0.02, 1);
    g.add(new THREE.Mesh(winGeo, glass));
    // 黑化越野保险杠 + 银色底盘护板 + 红色拖车钩 + 宽体轮眉 + 踏板
    g.add(box(2.08, 0.24, 0.42, trim, 0, 0.50, 2.34));
    g.add(box(2.08, 0.24, 0.36, trim, 0, 0.50, -2.32));
    g.add(box(1.36, 0.18, 0.26, chrome, 0, 0.36, 2.42));
    for (const sx of [-0.56, 0.56]) g.add(box(0.10, 0.09, 0.18, M(0xd92525), sx, 0.42, 2.54));
    for (const sx of [-1.02, 1.02]) {
      g.add(box(0.14, 0.08, 2.1, trim, sx, 0.44, 0)); // 侧踏板
      for (const center of [1.54, -1.50]) {
        const lip = sculptProfile([...wheelArch(center, 0.45, 0.503, 0.45), ...wheelArch(center, 0.45, 0.582, 0.45).reverse()], 0.136, 0.012, 1);
        lip.translate(sx, 0, 0);
        g.add(new THREE.Mesh(lip, trim));
      }
      g.add(box(0.22, 0.16, 0.16, trim, sx * 1.02, 1.38, 0.88)); // 越野后视镜
    }
    // 车顶铝合金行李架 + 前置 4 颗越野 LED 射灯排
    for (const sx of [-0.74, 0.74]) g.add(box(0.08, 0.09, 2.55, chrome, sx, 1.96, -0.58));
    for (const sz of [-1.65, -0.65, 0.42]) g.add(box(1.54, 0.05, 0.08, trim, 0, 1.98, sz));
    g.add(box(1.32, 0.10, 0.14, trim, 0, 1.98, 0.62));
    const spotMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    for (const lx of [-0.45, -0.15, 0.15, 0.45]) g.add(box(0.22, 0.08, 0.06, spotMat, lx, 1.98, 0.70));
    // 尾门外挂全尺寸备胎
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 18), rubberMat());
    spare.rotation.x = Math.PI / 2; spare.position.set(0, 1.08, -2.52); g.add(spare);
    const spareCover = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.30, 16), bodyMat);
    spareCover.rotation.x = Math.PI / 2; spareCover.position.set(0, 1.08, -2.52); spareCover.name = "body_paint_spare"; g.add(spareCover);

    // 进气格栅 + 矩阵大灯 + 尾灯
    g.add(box(1.26, 0.34, 0.10, trim, 0, 0.96, 2.38));
    for (let i = -2; i <= 2; i++) g.add(box(0.06, 0.30, 0.12, chrome, i * 0.22, 0.96, 2.40));
    for (const sx of [-0.74, 0.74]) g.add(box(0.32, 0.20, 0.10, spotMat, sx, 0.98, 2.38));
    const tail = box(1.86, 0.16, 0.08, new THREE.MeshBasicMaterial({ color: 0xff2222 }), 0, 1.02, -2.38);
    tail.name = "brake_lights"; g.add(tail);

    // 氮气尾焰挂点
    const flameGrp = new THREE.Group(); flameGrp.name = "nitro_flames"; flameGrp.visible = false;
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x38d9ff, transparent: true, opacity: 0.88 });
    for (const ex of [-0.62, 0.62]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.75, 8), flameMat);
      cone.rotation.x = -Math.PI / 2; cone.position.set(ex, 0.46, -2.72); flameGrp.add(cone);
    }
    g.add(flameGrp);

    // 6 辐越野轮毂 + 橙色卡钳
    for (const w of [
      makeWheelAssembly(0.45, 0.32, -0.96, 0.45, 1.54, { caliperColor: 0xff7b20, spokes: 6, rimColor: 0x9aa4ae, name: "wheel_fl", steerName: "steer_fl" }),
      makeWheelAssembly(0.45, 0.32,  0.96, 0.45, 1.54, { caliperColor: 0xff7b20, spokes: 6, rimColor: 0x9aa4ae, name: "wheel_fr", steerName: "steer_fr" }),
      makeWheelAssembly(0.45, 0.32, -0.96, 0.45, -1.50, { caliperColor: 0xff7b20, spokes: 6, rimColor: 0x9aa4ae, name: "wheel_rl" }),
      makeWheelAssembly(0.45, 0.32,  0.96, 0.45, -1.50, { caliperColor: 0xff7b20, spokes: 6, rimColor: 0x9aa4ae, name: "wheel_rr" }),
    ]) g.add(w);
    bakeStaticGroup(g, new Set(["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr", "steer_fl", "steer_fr", "brake_lights", "nitro_flames"]));
  } else if (kind === "boat") {
    const paint = color ?? 0xf4f7fa;
    const stripe = color ? 0x1a2634 : 0x1572c4;
    const hullMat = carPaint(paint, 0.18, 0.25);
    const stripeMat = new THREE.MeshStandardMaterial({ color: stripe, roughness: 0.25, metalness: 0.55 });
    const chrome = chromeMat();
    const glass = tintedGlass(0.78, 0x0b2238);
    const teakMat = new THREE.MeshStandardMaterial({ map: makeTeakDeckTexture(), roughness: 0.58, metalness: 0.05 });
    const leather = new THREE.MeshStandardMaterial({ color: 0xf4eee4, roughness: 0.48, metalness: 0.06 });

    // 真·3D 深 V 尖艏滑行艇身（船首流体力学尖锐收窄 + 龙骨底斜度）
    const hullGeo = sculptProfile([
      [-3.15, 0.05], [1.95, 0.02], [4.15, 0.52], [4.35, 0.82],
      [2.10, 0.94], [-3.10, 0.88], [-3.22, 0.45],
    ], 2.38, 0.10, 3, (z, y) => {
      const bow = z > 1.2 ? Math.max(0.04, 1.0 - Math.pow((z - 1.2) / 3.25, 1.35)) : 1.0;
      const chine = y < 0.42 ? 0.74 + (y / 0.42) * 0.26 : 1.0;
      return bow * chine;
    }, (_z, y, x) => y < 0.30 ? Math.abs(x) * 0.18 : 0);
    const hull = new THREE.Mesh(hullGeo, hullMat); hull.name = "body_paint"; hull.castShadow = true; g.add(hull);

    // 船舷蓝/深灰流线腰带 + 不锈钢防撞护舷
    const beltGeo = sculptProfile([
      [-3.08, 0.56], [2.45, 0.62], [3.95, 0.72], [3.70, 0.84], [-3.08, 0.78],
    ], 2.44, 0.03, 1, (z) => z > 1.2 ? Math.max(0.08, 1.0 - Math.pow((z - 1.2) / 3.15, 1.35)) : 1.0);
    g.add(new THREE.Mesh(beltGeo, stripeMat));

    // 柚木拼花甲板 + 前甲板日光浴软垫
    g.add(box(1.96, 0.08, 4.95, teakMat, 0, 0.86, -0.35));
    g.add(box(1.52, 0.10, 1.65, leather, 0, 0.96, 2.15));

    // 弧形后掠游艇风挡 + 镀铬边框
    const ws = box(1.94, 0.56, 1.15, glass, 0, 1.18, 0.78); ws.rotation.x = -0.48; g.add(ws);
    for (const sx of [-0.98, 0.98]) {
      const sideW = box(0.06, 0.44, 1.38, glass, sx, 1.12, 0.25);
      g.add(sideW);
    }
    // 驾驶台、方向盘与双排真皮沙发
    g.add(box(1.66, 0.52, 0.68, carbonMat(), 0, 1.10, 0.58));
    const sw = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.028, 8, 16), chrome);
    sw.position.set(0.42, 1.28, 0.22); sw.rotation.x = -0.45; g.add(sw);
    g.add(box(1.72, 0.44, 0.68, leather, 0, 1.08, -0.45));
    g.add(box(1.82, 0.48, 0.72, leather, 0, 1.10, -1.78));

    // 流线型雷达运动拱架 + 航行灯
    for (const sx of [-0.98, 0.98]) {
      const leg = box(0.10, 1.18, 0.28, hullMat, sx, 1.44, -1.35);
      leg.rotation.x = 0.26; g.add(leg);
    }
    g.add(box(2.08, 0.12, 0.34, hullMat, 0, 2.02, -1.50));
    g.add(cyl(0.05, 0.32, chrome, 0, 2.22, -1.50, 8));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })).translateY(2.40).translateZ(-1.50));
    g.add(box(0.18, 0.12, 0.22, new THREE.MeshBasicMaterial({ color: 0x20ff66 }), 1.06, 1.00, 1.35));
    g.add(box(0.18, 0.12, 0.22, new THREE.MeshBasicMaterial({ color: 0xff2820 }), -1.06, 1.00, 1.35));

    // 双台大马力 V8 舷外推进机
    for (const sx of [-0.48, 0.48]) {
      const cowling = box(0.36, 0.94, 0.56, carbonMat(), sx, 0.68, -3.45); cowling.castShadow = true; g.add(cowling);
      g.add(box(0.38, 0.14, 0.58, stripeMat, sx, 0.98, -3.45));
      g.add(cyl(0.12, 0.28, chrome, sx, 0.16, -3.55, 10, "z"));
    }
    bakeStaticGroup(g);
  } else if (kind === "heli") {
    const paint = color ?? 0x1f5ca8;
    const bodyMat = carPaint(paint, 0.20, 0.68);
    const accent = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.28, metalness: 0.35 });
    const carbon = carbonMat();
    const chrome = chromeMat();
    const glass = tintedGlass(0.72, 0x0a1c2e);

    // 3D 泪滴型航空机身雕塑（机首流线收圆 + 尾梁收窄）
    const fuseGeo = sculptProfile([
      [-2.10, 1.15], [1.95, 0.88], [3.15, 1.18], [3.35, 1.48],
      [2.10, 2.26], [0.85, 2.56], [-1.35, 2.50], [-2.25, 2.02],
    ], 2.10, 0.22, 3, (z, y) => {
      const front = z > 1.3 ? Math.max(0.28, 1.0 - Math.pow((z - 1.3) / 2.25, 1.5) * 0.72) : 1.0;
      const back = z < -1.1 ? Math.max(0.32, 1.0 - Math.pow((-1.1 - z) / 1.35, 1.3) * 0.68) : 1.0;
      const roof = y > 2.05 ? 1.0 - ((y - 2.05) / 0.65) * 0.22 : 1.0;
      return front * back * roof;
    });
    const cabin = new THREE.Mesh(fuseGeo, bodyMat); cabin.name = "body_paint"; cabin.castShadow = true; g.add(cabin);

    // 机身银白航涂饰带
    const stripeGeo = sculptProfile([
      [-2.05, 1.38], [2.65, 1.18], [2.50, 1.34], [-2.05, 1.54],
    ], 2.16, 0.04, 1);
    g.add(new THREE.Mesh(stripeGeo, accent));

    // 全景流线风挡与双侧观景窗
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.06, 18, 14), glass);
    nose.scale.set(0.98, 0.72, 1.42); nose.position.set(0, 1.62, 2.12); g.add(nose);
    g.add(box(2.18, 0.72, 2.28, glass, 0, 1.78, 0.72));
    // 双涡轴引擎排气口
    for (const sx of [-0.42, 0.42]) g.add(cyl(0.18, 0.62, chrome, sx, 2.42, -1.42, 12, "z"));
    // 机腹高空探照灯
    g.add(cyl(0.16, 0.24, carbon, 0, 0.82, 2.18, 10, "z"));
    g.add(new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), new THREE.MeshBasicMaterial({ color: 0xeaf8ff })).translateY(0.82).translateZ(2.31));

    // 锥形尾梁 + H-135 标志性 Fenestron 涵道式尾桨护罩 + 端板水平尾翼
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.46, 4.9, 14), bodyMat);
    boom.rotation.x = Math.PI / 2; boom.position.set(0, 1.98, -4.15); boom.name = "body_paint_boom"; boom.castShadow = true; g.add(boom);
    const finGeo = sculptProfile([
      [-6.88, 1.52], [-5.88, 1.62], [-6.28, 3.25], [-7.06, 3.18],
    ], 0.22, 0.04, 2);
    const fin = new THREE.Mesh(finGeo, bodyMat); fin.name = "body_paint_fin"; g.add(fin);
    const duct = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.11, 10, 22), bodyMat);
    duct.rotation.y = Math.PI / 2; duct.position.set(0, 2.18, -6.38); duct.name = "body_paint_duct"; g.add(duct);
    g.add(box(2.18, 0.09, 0.48, accent, 0, 1.96, -4.68));
    for (const sx of [-1.08, 1.08]) g.add(box(0.06, 0.48, 0.52, bodyMat, sx, 1.98, -4.68));

    // 航空滑橇起落架 + 登机踏板（滑橇底面严格贴合 y = 0）
    for (const sx of [-1.14, 1.14]) {
      g.add(cyl(0.065, 4.1, carbon, sx, 0.065, 0.42, 10, "z"));
      g.add(box(0.22, 0.04, 1.45, chrome, sx * 0.94, 0.54, 0.65));
      for (const sz of [-0.65, 1.25]) {
        const strut = cyl(0.05, 1.10, carbon, sx * 0.86, 0.52, sz, 8);
        strut.rotation.z = sx > 0 ? 0.30 : -0.30; g.add(strut);
      }
    }

    // 旋翼毂 + 四片翼型主旋翼桨叶 + 高速动态模糊旋翼盘 + 涵道尾桨
    g.add(cyl(0.20, 0.58, carbon, 0, 2.72, 0.35, 12));
    g.add(cyl(0.32, 0.16, chrome, 0, 2.98, 0.35, 12));
    const mainRotor = new THREE.Group(); mainRotor.name = "main_rotor"; mainRotor.position.set(0, 3.04, 0.35);
    for (let k = 0; k < 4; k++) {
      const blade = box(0.22, 0.04, 4.85, carbon, 0, 0, 2.48);
      const tip = box(0.22, 0.042, 0.36, new THREE.MeshBasicMaterial({ color: 0xffd23a }), 0, 0, 4.74);
      const holder = new THREE.Group(); holder.rotation.y = (k * Math.PI) / 2; holder.add(blade, tip);
      mainRotor.add(holder);
    }
    const blurDisc = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 4.95, 36),
      new THREE.MeshBasicMaterial({ color: 0x222a34, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })
    );
    blurDisc.rotation.x = -Math.PI / 2; blurDisc.name = "main_rotor_disc";
    mainRotor.add(blurDisc);
    g.add(mainRotor);
    const tailRotor = new THREE.Group(); tailRotor.name = "tail_rotor"; tailRotor.position.set(0, 2.18, -6.38);
    for (let k = 0; k < 4; k++) {
      const b = box(0.06, 0.96, 0.09, carbon, 0, 0, 0); b.rotation.x = (k * Math.PI) / 4; tailRotor.add(b);
    }
    g.add(tailRotor);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2222 })).translateY(3.32).translateZ(-6.62));
    bakeStaticGroup(mainRotor, new Set(["main_rotor_disc"]));
    bakeStaticGroup(tailRotor);
    bakeStaticGroup(g, new Set(["main_rotor", "tail_rotor", "main_rotor_disc"]));
  } else if (kind === "car" || kind === "van") {
    const van = kind === "van";
    const paint = color ?? (van ? 0xf2c230 : 0xd9412f);
    const bodyMat = carPaint(paint, van ? 0.26 : 0.18, van ? 0.45 : 0.68);
    const trim = carbonMat();
    const chrome = chromeMat();
    const glass = tintedGlass(0.75, 0x0e1d2b);
    if (van) {
      const hullGeo = sculptProfile([
        [-2.38, 0.36], [2.36, 0.36], [2.42, 0.84], [2.24, 1.22],
        [1.72, 1.98], [-2.32, 1.98], [-2.42, 1.56],
      ], 1.88, 0.08, 2, (z, y) => (z > 1.75 ? 0.94 : 1.0) * (y > 1.7 ? 0.94 : 1.0));
      const hull = new THREE.Mesh(hullGeo, bodyMat); hull.name = "body_paint"; hull.castShadow = true; hull.receiveShadow = true; g.add(hull);
      const cabWin = sculptProfile([
        [0.55, 1.22], [2.18, 1.20], [1.74, 1.88], [0.55, 1.88],
      ], 1.90, 0.02, 1);
      g.add(new THREE.Mesh(cabWin, glass));
      g.add(box(1.94, 0.22, 0.34, trim, 0, 0.44, 2.34));
      g.add(box(1.94, 0.22, 0.28, trim, 0, 0.44, -2.32));
      g.add(box(1.92, 0.50, 2.55, new THREE.MeshStandardMaterial({ color: 0x1f4e79, roughness: 0.35, metalness: 0.35 }), 0, 1.18, -0.78));
      const lb = label("XL 快递 · EXPRESS", 2.35, 0.46, { bg: "#1f4e79" });
      lb.position.set(0.97, 1.18, -0.78); lb.rotation.y = Math.PI / 2; g.add(lb);
      const lb2 = lb.clone(); lb2.position.x = -0.97; lb2.rotation.y = -Math.PI / 2; g.add(lb2);
      for (const sx of [-0.96, 0.96]) g.add(box(0.16, 0.16, 0.12, trim, sx, 1.32, 1.65));
      for (const sx of [-0.66, 0.66]) g.add(box(0.38, 0.16, 0.08, new THREE.MeshBasicMaterial({ color: 0xfff6dc }), sx, 0.88, 2.38));
      const tail = box(1.74, 0.16, 0.08, new THREE.MeshBasicMaterial({ color: 0xff2226 }), 0, 0.88, -2.40);
      tail.name = "brake_lights"; g.add(tail);
      for (const w of [
        makeWheelAssembly(0.36, 0.25, -0.88, 0.36, 1.52, { spokes: 5, rimColor: 0x9aa4ae, name: "wheel_fl", steerName: "steer_fl" }),
        makeWheelAssembly(0.36, 0.25,  0.88, 0.36, 1.52, { spokes: 5, rimColor: 0x9aa4ae, name: "wheel_fr", steerName: "steer_fr" }),
        makeWheelAssembly(0.36, 0.25, -0.88, 0.36, -1.48, { spokes: 5, rimColor: 0x9aa4ae, name: "wheel_rl" }),
        makeWheelAssembly(0.36, 0.25,  0.88, 0.36, -1.48, { spokes: 5, rimColor: 0x9aa4ae, name: "wheel_rr" }),
      ]) g.add(w);
    } else {
      const hullGeo = sculptProfile([
        [-2.20, 0.32], [2.20, 0.30], [2.26, 0.56], [2.06, 0.82],
        [1.04, 0.94], [0.54, 1.44], [-0.92, 1.44], [-1.54, 0.98], [-2.22, 0.86],
      ], 1.84, 0.08, 2, (z, y) => {
        const nose = z > 1.3 ? 1 - ((z - 1.3) / 1.1) * 0.10 : 1;
        const top = y > 0.95 ? 1 - ((y - 0.95) / 0.55) * 0.14 : 1;
        return nose * top;
      });
      const hull = new THREE.Mesh(hullGeo, bodyMat); hull.name = "body_paint"; hull.castShadow = true; hull.receiveShadow = true; g.add(hull);
      const winGeo = sculptProfile([
        [-1.38, 0.96], [0.98, 0.92], [0.52, 1.38], [-0.88, 1.38],
      ], 1.66, 0.03, 1, (_z, y) => 1 - Math.max(0, (y - 0.92) / 0.5) * 0.16);
      g.add(new THREE.Mesh(winGeo, glass));
      g.add(box(1.24, 0.22, 0.10, trim, 0, 0.52, 2.22));
      g.add(box(1.30, 0.04, 0.12, chrome, 0, 0.64, 2.23));
      for (const sx of [-0.92, 0.92]) g.add(box(0.18, 0.10, 0.14, bodyMat, sx, 0.98, 0.66));
      for (const sx of [-0.66, 0.66]) g.add(box(0.40, 0.10, 0.10, new THREE.MeshBasicMaterial({ color: 0xfff6dc }), sx, 0.72, 2.20));
      const tail = box(1.68, 0.09, 0.08, new THREE.MeshBasicMaterial({ color: 0xff2226 }), 0, 0.78, -2.22);
      tail.name = "brake_lights"; g.add(tail);
      for (const w of [
        makeWheelAssembly(0.34, 0.24, -0.86, 0.34, 1.38, { spokes: 5, rimColor: 0xcfd6de, name: "wheel_fl", steerName: "steer_fl" }),
        makeWheelAssembly(0.34, 0.24,  0.86, 0.34, 1.38, { spokes: 5, rimColor: 0xcfd6de, name: "wheel_fr", steerName: "steer_fr" }),
        makeWheelAssembly(0.34, 0.24, -0.86, 0.34, -1.36, { spokes: 5, rimColor: 0xcfd6de, name: "wheel_rl" }),
        makeWheelAssembly(0.34, 0.24,  0.86, 0.34, -1.36, { spokes: 5, rimColor: 0xcfd6de, name: "wheel_rr" }),
      ]) g.add(w);
    }
    bakeStaticGroup(g, new Set(["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr", "steer_fl", "steer_fr", "brake_lights"]));
  } else {
    const eb = kind === "ebike";
    const frameMat = carPaint(color ?? (eb ? 0x1f7ae0 : 0x12c4a4), 0.28, 0.55);
    const dark = carbonMat();
    const chrome = chromeMat();
    const tireMat = rubberMat();
    const tube = eb ? 0.055 : 0.036;
    const r = eb ? 0.24 : 0.33, wy = r + tube;
    const mkW = (z: number) => {
      const grp = new THREE.Group();
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 18), tireMat);
      t.rotation.y = Math.PI / 2; t.position.set(0, wy, z); grp.add(t);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r - 0.03, 0.014, 6, 16), chrome);
      rim.rotation.y = Math.PI / 2; rim.position.set(0, wy, z); grp.add(rim);
      grp.add(cyl(0.045, 0.10, chrome, 0, wy, z, 8, "x"));
      return grp;
    };
    g.add(mkW(0.58), mkW(-0.58));
    if (eb) {
      // Sculpted step-through e-bike / delivery scooter
      g.add(box(0.32, 0.14, 0.96, frameMat, 0, 0.34, 0));
      g.add(box(0.28, 0.18, 0.52, dark, 0, 0.54, -0.34));
      g.add(box(0.32, 0.11, 0.58, dark, 0, 0.80, -0.26));
      const shield = box(0.32, 0.58, 0.14, frameMat, 0, 0.68, 0.44); shield.rotation.x = -0.18; g.add(shield);
      g.add(cyl(0.025, 0.52, chrome, 0, 0.72, 0.50, 8));
      // Insulated delivery cargo box with reflective safety band
      g.add(box(0.46, 0.42, 0.44, stdMat(0xf6c21c, 0.38, 0.12), 0, 1.08, -0.70));
      g.add(box(0.47, 0.06, 0.45, stdMat(0xf5f7fa, 0.2, 0.1, 0x444444), 0, 1.08, -0.70));
      g.add(box(0.20, 0.10, 0.06, new THREE.MeshBasicMaterial({ color: 0xfff4d0 }), 0, 0.90, 0.52));
      g.add(box(0.16, 0.06, 0.05, new THREE.MeshBasicMaterial({ color: 0xff2828 }), 0, 0.78, -0.93));
    } else {
      // Iconic Xiamen coastal shared bicycle: step-through tubular frame + front basket + mudguards
      const downTube = cyl(0.024, 0.78, frameMat, 0, 0.56, 0.12, 8); downTube.rotation.x = 0.86; g.add(downTube);
      const seatTube = cyl(0.022, 0.62, frameMat, 0, 0.66, -0.22, 8); seatTube.rotation.x = -0.22; g.add(seatTube);
      const chainStay = cyl(0.016, 0.48, frameMat, 0, 0.38, -0.38, 6); chainStay.rotation.x = Math.PI / 2; g.add(chainStay);
      const fork = cyl(0.020, 0.62, frameMat, 0, 0.68, 0.50, 8); fork.rotation.x = -0.20; g.add(fork);
      g.add(box(0.18, 0.06, 0.25, dark, 0, 0.98, -0.26));
      // Front wire basket (classic shared bike silhouette)
      g.add(box(0.30, 0.20, 0.24, dark, 0, 0.88, 0.62));
      g.add(box(0.31, 0.025, 0.25, frameMat, 0, 0.98, 0.62));
    }
    // Handlebars + rubber grips
    g.add(cyl(0.016, 0.56, chrome, 0, eb ? 1.02 : 1.06, 0.48, 8, "x"));
    for (const sx of [-0.24, 0.24]) g.add(cyl(0.022, 0.12, dark, sx, eb ? 1.02 : 1.06, 0.48, 6, "x"));
    bakeStaticGroup(g);
  }
  return g;
}

export function makePoliceCar(): THREE.Group {
  const g = new THREE.Group();
  const white = carPaint(0xf2f5f8, 0.20, 0.55);
  const navy = carPaint(0x132c54, 0.22, 0.62);
  const glass = tintedGlass(0.76, 0x0b1724);
  const carbon = carbonMat();
  const bodyGeo = sculptProfile([
    [-2.24, 0.34], [2.24, 0.34], [2.30, 0.62], [2.12, 0.88],
    [1.06, 0.98], [0.58, 1.48], [-0.95, 1.48], [-1.58, 1.02], [-2.26, 0.92],
  ], 1.88, 0.07, 2);
  const body = new THREE.Mesh(bodyGeo, white); body.castShadow = true; g.add(body);
  g.add(box(1.92, 0.28, 4.46, navy, 0, 0.52, 0));
  const winGeo = sculptProfile([
    [-1.42, 0.98], [1.02, 0.96], [0.56, 1.42], [-0.92, 1.42],
  ], 1.72, 0.03, 1);
  g.add(new THREE.Mesh(winGeo, glass));
  // 前警用防撞推杆
  g.add(box(1.08, 0.34, 0.12, carbon, 0, 0.64, 2.34));
  for (const sx of [-0.46, 0.46]) g.add(box(0.08, 0.44, 0.24, carbon, sx, 0.66, 2.30));
  for (const sx of [-0.90, 0.90]) for (const sz of [1.40, -1.38]) {
    g.add(makeWheelAssembly(0.35, 0.26, sx, 0.35, sz, { spokes: 5, rimColor: 0x353b44 }));
  }
  for (const sx of [-0.66, 0.66]) g.add(box(0.38, 0.11, 0.08, new THREE.MeshBasicMaterial({ color: 0xfff8e0 }), sx, 0.76, 2.26));
  g.add(box(1.66, 0.10, 0.07, new THREE.MeshBasicMaterial({ color: 0xff1e24 }), 0, 0.80, -2.26));
  // 低风阻 LED 红蓝警灯排
  g.add(box(1.22, 0.06, 0.26, carbon, 0, 1.52, -0.15));
  const red = box(0.50, 0.14, 0.24, new THREE.MeshBasicMaterial({ color: 0xff1e24 }), -0.32, 1.60, -0.15); red.name = "siren_red"; g.add(red);
  const blue = box(0.50, 0.14, 0.24, new THREE.MeshBasicMaterial({ color: 0x1e6cff }), 0.32, 1.60, -0.15); blue.name = "siren_blue"; g.add(blue);
  return bakeStaticGroup(g, new Set(["siren_red", "siren_blue"]));
}

export function makeFerry(): THREE.Group {
  const g = new THREE.Group();
  const white = stdMat(0xf4f7fa, 0.34, 0.12);
  const navy = stdMat(0x164d8c, 0.28, 0.26);
  const red = stdMat(0xd63b2f, 0.36, 0.18);
  const deckMat = stdMat(0x7d848d, 0.72, 0.06);
  const teakMat = new THREE.MeshStandardMaterial({ map: makeTeakDeckTexture(), roughness: 0.60, metalness: 0.04 });
  const glass = tintedGlass(0.76, 0x0c243a);
  const chrome = chromeMat();
  const orange = stdMat(0xff6b24, 0.42, 0.08);

  // Sculpted double-deck Gulangyu coastal ferry hull with curved bow flare
  const hullGeo = sculptProfile([
    [-16.8, -0.8], [13.5, -0.8], [19.2, 0.8], [20.4, 1.82],
    [13.8, 1.85], [-16.6, 1.82], [-17.2, 0.6],
  ], 9.2, 0.18, 2, (z, y) => {
    const bow = z > 11.5 ? Math.max(0.12, 1 - Math.pow((z - 11.5) / 9.2, 1.35)) : 1.0;
    const chine = y < 0.3 ? 0.86 + ((y + 0.8) / 1.1) * 0.14 : 1.0;
    return bow * chine;
  });
  g.add(new THREE.Mesh(hullGeo, navy));
  // Red waterline boot-top & crisp white sheerline rubbing strake
  g.add(box(9.35, 0.24, 31.5, white, 0, 1.56, -1.2));
  g.add(box(9.1, 0.26, 33.6, deckMat, 0, 1.74, -0.2)); // Main deck y = 1.85
  // Main passenger cabin with panoramic tinted wraparound windows
  g.add(box(7.8, 2.55, 21.5, white, 0, 3.12, -2.5));
  g.add(box(7.92, 1.05, 19.6, glass, 0, 3.35, -2.5));
  g.add(box(7.96, 0.18, 21.6, navy, 0, 2.38, -2.5));
  // Upper open-air sightseeing deck with teak floor, railings & benches
  g.add(box(8.4, 0.22, 23.0, white, 0, 4.46, -2.5));
  g.add(box(7.6, 0.06, 15.0, teakMat, 0, 4.59, -5.8));
  for (const sx of [-4.05, 4.05]) {
    g.add(box(0.08, 0.95, 22.8, white, sx, 5.02, -2.5));
    g.add(box(0.12, 0.08, 22.8, chrome, sx, 5.50, -2.5));
  }
  for (const sx of [-2.2, 2.2]) g.add(box(0.55, 0.42, 9.5, teakMat, sx, 4.82, -6.5));
  // Wheelhouse bridge with sloped panoramic windshield, radar mast & navigation lights
  g.add(box(5.4, 2.05, 5.8, white, 0, 5.52, 4.6));
  g.add(box(5.52, 0.88, 5.4, glass, 0, 5.72, 4.9));
  g.add(box(5.8, 0.18, 6.2, white, 0, 6.60, 4.6));
  g.add(cyl(0.08, 2.6, chrome, 0, 7.8, 4.2, 8));
  g.add(box(1.9, 0.08, 0.14, chrome, 0, 8.6, 4.2));
  g.add(box(0.24, 0.18, 0.24, new THREE.MeshBasicMaterial({ color: 0x20ff66 }), 2.85, 6.2, 6.8));
  g.add(box(0.24, 0.18, 0.24, new THREE.MeshBasicMaterial({ color: 0xff2820 }), -2.85, 6.2, 6.8));
  // Perimeter main deck railings & orange lifebuoys
  for (const sx of [-4.52, 4.52]) {
    g.add(box(0.08, 0.95, 32.0, white, sx, 2.34, -0.5));
    for (const sz of [-10, -2, 6]) {
      const buoy = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 6, 12), orange);
      buoy.rotation.y = Math.PI / 2; buoy.position.set(sx * 1.01, 2.45, sz); g.add(buoy);
    }
  }
  // Classic red/white funnel stack
  g.add(cyl(0.58, 2.3, red, 0, 6.75, -5.8, 12));
  g.add(cyl(0.60, 0.42, white, 0, 7.35, -5.8, 12));
  return bakeStaticGroup(g);
}

export function makeTrainCar(colour: number, interior: boolean): THREE.Group {
  const g = new THREE.Group(), L = 19, W = 2.9;
  const body = stdMat(0xeef1f5, 0.34, 0.24);
  const stripe = stdMat(colour, 0.30, 0.28);
  const dark = carbonMat();
  const chrome = chromeMat();
  const glass = tintedGlass(0.78, 0x0d1b28);
  g.add(box(W, 0.26, L, dark, 0, 0.13, 0));
  if (!interior) {
    // Sculpted modern Xiamen Metro carbody with roof HVAC pods & tinted window band
    g.add(box(W, 2.45, L, body, 0, 1.56, 0));
    g.add(box(W - 0.34, 0.22, L - 0.4, body, 0, 2.86, 0));
    g.add(box(W + 0.04, 0.92, L - 1.1, glass, 0, 1.98, 0));
    g.add(box(W + 0.06, 0.24, L - 0.1, stripe, 0, 1.18, 0));
    g.add(box(W + 0.05, 0.10, L - 0.1, stripe, 0, 2.66, 0));
    for (const sz of [-5.2, 5.2]) g.add(box(1.55, 0.28, 3.2, stdMat(0xc5ccd4, 0.45, 0.35), 0, 3.04, sz));
    for (const sz of [-6.0, 6.0]) g.add(box(2.3, 0.38, 2.4, dark, 0, 0.19, sz));
    return bakeStaticGroup(g);
  } else {
    g.add(box(W, 0.14, L, body, 0, 2.76, 0));
    const seatMat = stdMat(colour, 0.55, 0.08);
    const floorMat = stdMat(0x525a64, 0.78, 0.06);
    g.add(box(W - 0.14, 0.04, L - 0.2, floorMat, 0, 0.27, 0));
    for (const sx of [-1, 1]) {
      g.add(box(0.08, 1.0, L, body, (sx * W) / 2, 0.75, 0));
      g.add(box(0.08, 0.52, L, body, (sx * W) / 2, 2.50, 0));
      g.add(box(0.06, 0.18, L, stripe, (sx * W) / 2 - sx * 0.05, 2.22, 0));
      for (let z = -L / 2; z <= L / 2; z += L / 6) g.add(box(0.10, 1.15, 0.48, body, (sx * W) / 2, 1.76, z));
      for (let k = 0; k < 4; k++) {
        const cz = -L / 2 + 3 + k * 4.4;
        g.add(box(0.48, 0.40, 3.0, seatMat, sx * (W / 2 - 0.30), 0.46, cz));
        g.add(box(0.08, 0.42, 3.0, seatMat, sx * (W / 2 - 0.10), 0.82, cz));
      }
      // Overhead grab rails
      g.add(cyl(0.018, L - 1.5, chrome, sx * 0.62, 2.18, 0, 6, "z"));
    }
    for (let z = -8; z <= 8; z += 2.6) g.add(cyl(0.024, 2.48, chrome, 0, 1.5, z, 8));
    for (let z = -8; z <= 8; z += 3.6) g.add(box(0.52, 0.05, 2.0, new THREE.MeshBasicMaterial({ color: 0xfff8ea }), 0, 2.68, z));
    for (const sz of [-1, 1]) g.add(box(W, 2.6, 0.08, body, 0, 1.45, (sz * L) / 2));
    return bakeStaticGroup(g);
  }
}

export function makeAirliner(): THREE.Group {
  const g = new THREE.Group();
  const white = stdMat(0xf5f8fb, 0.24, 0.18);
  const blue = stdMat(0x145ea8, 0.24, 0.34);
  const skyAccent = stdMat(0x2d92d8, 0.28, 0.28);
  const grey = stdMat(0xaeb7c2, 0.32, 0.45);
  const dark = carbonMat();
  const chrome = chromeMat();

  // Fuselage, aerodynamic nose cone & tapered tailcone
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 2.02, 30.5, 18), white);
  fus.rotation.x = Math.PI / 2; fus.position.y = 3.6; g.add(fus);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.02, 16, 12), white);
  nose.scale.set(1, 0.96, 2.35); nose.position.set(0, 3.55, 15.2); g.add(nose);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(2.02, 9.6, 16), white);
  tail.rotation.x = -Math.PI / 2; tail.position.set(0, 3.92, -19.8); g.add(tail);
  // XiamenAir-inspired coastal blue lower cheatline & cockpit/cabin window masks
  g.add(box(4.06, 0.44, 29.5, dark, 0, 4.10, 0));
  g.add(box(4.08, 0.26, 29.2, skyAccent, 0, 3.18, 0));
  g.add(box(2.15, 0.52, 1.25, dark, 0, 4.25, 16.5));
  // Swept wings with upturned winglets
  const wing = (sx: number) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0); s.lineTo(sx * 17.4, -9.2); s.lineTo(sx * 17.4, -11.3); s.lineTo(0, -6.5);
    const w = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.34, bevelEnabled: false }), grey);
    w.rotation.x = Math.PI / 2; w.position.set(sx * 1.2, 3.1, 3.5);
    return w;
  };
  g.add(wing(1), wing(-1));
  for (const sx of [-1, 1]) {
    const winglet = box(0.22, 2.25, 2.1, blue, sx * 18.7, 4.05, -6.7);
    winglet.rotation.z = sx * -0.22; g.add(winglet);
  }
  // Tall swept vertical tailfin (XiamenAir ocean blue) & swept horizontal stabilizers
  const fin = new THREE.Shape();
  fin.moveTo(0, 0); fin.lineTo(-5.6, 7.8); fin.lineTo(-8.2, 7.8); fin.lineTo(-6.6, 0);
  const f = new THREE.Mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.32, bevelEnabled: false }), blue);
  f.rotation.y = -Math.PI / 2; f.position.set(0.16, 5.3, -13.8); g.add(f);
  for (const sx of [-1, 1]) {
    const stab = box(6.2, 0.24, 2.6, grey, sx * 4.0, 4.35, -20.6);
    stab.rotation.y = sx * -0.22; g.add(stab);
    // Turbofan nacelles with chrome intake lip & dark fan core
    g.add(cyl(1.08, 3.7, white, sx * 6.2, 2.02, 1.45, 14, "z"));
    g.add(cyl(1.10, 0.36, chrome, sx * 6.2, 2.02, 3.22, 14, "z"));
    g.add(cyl(0.92, 0.16, dark, sx * 6.2, 2.02, 3.36, 12, "z"));
    g.add(cyl(0.74, 0.55, dark, sx * 6.2, 2.02, -0.52, 12, "z"));
  }
  for (const [x, z] of [[0, 12.2], [-2.8, -2.0], [2.8, -2.0]]) {
    g.add(cyl(0.14, 1.85, grey, x, 1.0, z, 8));
    g.add(wheel(0.55, 0.5, x, 0.55, z));
  }
  // Navigation & anti-collision beacons
  g.add(box(0.38, 0.26, 0.38, new THREE.MeshBasicMaterial({ color: 0xff2828 }), 0, 5.75, 0));
  g.add(box(0.28, 0.20, 0.28, new THREE.MeshBasicMaterial({ color: 0x20ff66 }), 18.6, 3.15, -6.5));
  g.add(box(0.28, 0.20, 0.28, new THREE.MeshBasicMaterial({ color: 0xff2820 }), -18.6, 3.15, -6.5));
  return bakeStaticGroup(g);
}

// NPC 实例化几何：合并的立体行人剪影（上衣、双臂、裤装、鞋履、头发、肤色），上衣由 instanceColor 调制
export function personInstancedGeometry(): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number[]][] = [];
  const add = (g: THREE.BufferGeometry, c: number[]) => parts.push([g.toNonIndexed(), c]);
  const torso = new THREE.CylinderGeometry(0.18, 0.15, 0.54, 6);
  torso.scale(1.2, 1, 0.72); torso.translate(0, 1.15, 0); add(torso, [1, 1, 1]);
  // Arms (sleeves + forearms)
  for (const sx of [-1, 1]) {
    const slv = new THREE.BoxGeometry(0.10, 0.22, 0.10); slv.translate(sx * 0.25, 1.28, 0); add(slv, [0.95, 0.95, 0.95]);
    const arm = new THREE.BoxGeometry(0.085, 0.28, 0.085); arm.translate(sx * 0.25, 1.03, 0.02); add(arm, [1.45, 1.10, 0.90]);
  }
  // Legs + white coastal sneakers
  for (const sx of [-1, 1]) {
    const leg = new THREE.BoxGeometry(0.145, 0.76, 0.15); leg.translate(sx * 0.105, 0.48, 0); add(leg, [0.16, 0.20, 0.27]);
    const shoe = new THREE.BoxGeometry(0.14, 0.10, 0.21); shoe.translate(sx * 0.105, 0.05, 0.03); add(shoe, [0.88, 0.90, 0.92]);
  }
  const head = new THREE.SphereGeometry(0.132, 7, 5); head.translate(0, 1.59, 0); add(head, [1.55, 1.15, 0.95]);
  const hair = new THREE.BoxGeometry(0.24, 0.09, 0.25); hair.translate(0, 1.69, -0.01); add(hair, [0.14, 0.11, 0.09]);
  let n = 0; for (const [g] of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const [g, c] of parts) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < g.attributes.position.count; i++) col.set(c, (o + i) * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return out;
}
