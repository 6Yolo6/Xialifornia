// 次时代轻量化载具动态粒子与轮胎印记系统（双 InstancedMesh / 2 Draw Calls）：
// 漂移轮胎白烟、氮气蓝紫尾焰、雨天水雾飞溅、沙滩/越野扬尘、落地尘爆、快艇浪花尾迹、直升机下洗气流与路面胎痕。
import * as THREE from "three";

interface Particle {
  alive: boolean;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  s0: number; s1: number;
  r: number; g: number; b: number;
  drag: number;
  gravity: number;
}

interface SkidMark {
  alive: boolean;
  age: number;
  life: number;
  x: number; y: number; z: number;
  yaw: number;
  len: number;
  width: number;
  shade: number;
}

const MAX_PARTICLES = 260;
const MAX_SKIDS = 220;

const PUFF_VERT = /* glsl */ `
attribute float aAlpha;
varying vec3 vColor;
varying vec3 vNorm;
varying vec3 vViewPos;
varying float vAlpha;
void main() {
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0);
  #endif
  vAlpha = aAlpha;
  vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vViewPos = -mvPos.xyz;
  vNorm = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * mvPos;
}
`;

const PUFF_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec3 vNorm;
varying vec3 vViewPos;
varying float vAlpha;
void main() {
  vec3 N = normalize(vNorm);
  vec3 V = normalize(vViewPos);
  float edge = clamp(abs(dot(N, V)), 0.0, 1.0);
  float soft = pow(edge, 1.45);
  float a = soft * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

function makeSkidTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 64; cv.height = 64;
  const ctx = cv.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    const gradX = ctx.createLinearGradient(0, 0, 64, 0);
    gradX.addColorStop(0.0, "rgba(255,255,255,0)");
    gradX.addColorStop(0.18, "rgba(255,255,255,0.85)");
    gradX.addColorStop(0.45, "rgba(255,255,255,0.55)");
    gradX.addColorStop(0.55, "rgba(255,255,255,0.55)");
    gradX.addColorStop(0.82, "rgba(255,255,255,0.85)");
    gradX.addColorStop(1.0, "rgba(255,255,255,0)");
    ctx.fillStyle = gradX;
    ctx.fillRect(0, 4, 64, 56);
    // Soft longitudinal fade at ends to blend consecutive segments seamlessly
    ctx.globalCompositeOperation = "destination-in";
    const gradY = ctx.createLinearGradient(0, 0, 0, 64);
    gradY.addColorStop(0.0, "rgba(255,255,255,0)");
    gradY.addColorStop(0.18, "rgba(255,255,255,1)");
    gradY.addColorStop(0.82, "rgba(255,255,255,1)");
    gradY.addColorStop(1.0, "rgba(255,255,255,0)");
    ctx.fillStyle = gradY;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.needsUpdate = true;
  return tex;
}

export class VehicleVFX {
  mesh: THREE.InstancedMesh;
  skidMesh: THREE.InstancedMesh;
  private pool: Particle[] = [];
  private cursor = 0;
  private skids: SkidMark[] = [];
  private skidCursor = 0;
  private alphaArr = new Float32Array(MAX_PARTICLES);
  private alphaAttr: THREE.InstancedBufferAttribute;
  private skidTex: THREE.CanvasTexture;
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.IcosahedronGeometry(0.48, 2);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaArr, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aAlpha", this.alphaAttr);
    const mat = new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.setColorAt(0, this.col.setRGB(1, 1, 1));
    this.mesh.count = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        alive: false, age: 0, life: 1,
        x: 0, y: -999, z: 0,
        vx: 0, vy: 0, vz: 0,
        s0: 0.3, s1: 1.2,
        r: 1, g: 1, b: 1, drag: 2.2, gravity: 0,
      });
    }
    scene.add(this.mesh);

    const skidGeo = new THREE.PlaneGeometry(1, 1);
    skidGeo.rotateX(-Math.PI / 2);
    this.skidTex = makeSkidTexture();
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.skidTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 4;
    this.skidMesh.setColorAt(0, this.col.setRGB(0.08, 0.08, 0.08));
    this.skidMesh.count = 0;
    for (let i = 0; i < MAX_SKIDS; i++) {
      this.skids.push({
        alive: false, age: 0, life: 10,
        x: 0, y: -999, z: 0,
        yaw: 0, len: 1.2, width: 0.28, shade: 0.08,
      });
    }
    scene.add(this.skidMesh);
  }

  spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, s0: number, s1: number,
    r: number, g: number, b: number,
    drag = 2.4,
    gravity = 0
  ) {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.s0 = s0; p.s1 = s1;
    p.r = r; p.g = g; p.b = b;
    p.drag = drag;
    p.gravity = gravity;
  }

  emitSkidMark(
    wx: number, wy: number, wz: number,
    yaw: number, travelYaw: number,
    intensity = 1, wet = false,
    trackHalf = 0.86, rearOffset = 1.34
  ) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    const len = 0.85 + Math.min(1.1, intensity * 0.65);
    const width = 0.24 + Math.min(0.10, intensity * 0.06);
    const shade = wet ? 0.16 : 0.06;
    const life = wet ? 5.5 : 11.0;
    for (const side of [-trackHalf, trackHalf]) {
      const s = this.skids[this.skidCursor];
      this.skidCursor = (this.skidCursor + 1) % MAX_SKIDS;
      s.alive = true;
      s.age = 0;
      s.life = life;
      s.x = wx - fx * rearOffset + rx * side;
      s.y = wy + 0.05;
      s.z = wz - fz * rearOffset + rz * side;
      s.yaw = travelYaw;
      s.len = len;
      s.width = width;
      s.shade = shade;
    }
  }

  emitDriftSmoke(wx: number, wy: number, wz: number, yaw: number, speed: number, intensity = 1, trackHalf = 0.9) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    const scale = 0.75 + Math.min(0.65, intensity * 0.45);
    for (const side of [-trackHalf, trackHalf]) {
      const px = wx - fx * 1.38 + rx * side + (Math.random() - 0.5) * 0.22;
      const pz = wz - fz * 1.38 + rz * side + (Math.random() - 0.5) * 0.22;
      const g = 0.84 + Math.random() * 0.12;
      this.spawn(
        px, wy + 0.16, pz,
        -fx * speed * 0.12 + (Math.random() - 0.5) * 1.6,
        0.75 + Math.random() * 0.85,
        -fz * speed * 0.12 + (Math.random() - 0.5) * 1.6,
        0.70 + Math.random() * 0.45,
        0.26 * scale, (1.45 + Math.random() * 0.45) * scale,
        g, g, g * 1.03,
        2.2,
        -0.35
      );
    }
  }

  emitWetSpray(wx: number, wy: number, wz: number, yaw: number, speed: number, wetness: number, trackHalf = 0.86) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    const spdK = Math.min(1.4, speed / 26);
    for (const side of [-trackHalf, trackHalf]) {
      const px = wx - fx * 1.48 + rx * side + (Math.random() - 0.5) * 0.18;
      const pz = wz - fz * 1.48 + rz * side + (Math.random() - 0.5) * 0.18;
      this.spawn(
        px, wy + 0.18, pz,
        -fx * (speed * 0.22 + 2.0) + rx * side * 0.85 + (Math.random() - 0.5) * 0.8,
        1.1 + spdK * 1.25 + Math.random() * 0.45,
        -fz * (speed * 0.22 + 2.0) + rz * side * 0.85 + (Math.random() - 0.5) * 0.8,
        0.38 + Math.random() * 0.22,
        0.16 + wetness * 0.08, 0.72 + spdK * 0.35,
        0.82, 0.90, 0.96,
        2.0,
        4.2
      );
    }
  }

  emitOffroadDust(wx: number, wy: number, wz: number, yaw: number, speed: number, isSand: boolean, trackHalf = 0.86) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    const r = isSand ? 0.85 : 0.56;
    const g = isSand ? 0.74 : 0.48;
    const b = isSand ? 0.54 : 0.36;
    for (const side of [-trackHalf, trackHalf]) {
      const px = wx - fx * 1.42 + rx * side + (Math.random() - 0.5) * 0.24;
      const pz = wz - fz * 1.42 + rz * side + (Math.random() - 0.5) * 0.24;
      this.spawn(
        px, wy + 0.16, pz,
        -fx * speed * 0.16 + (Math.random() - 0.5) * 1.4,
        0.95 + Math.min(1.6, speed * 0.06) + Math.random() * 0.55,
        -fz * speed * 0.16 + (Math.random() - 0.5) * 1.4,
        0.55 + Math.random() * 0.35,
        0.22, 1.15 + Math.random() * 0.38,
        r, g, b,
        2.1,
        1.8
      );
    }
  }

  emitLandingBurst(wx: number, wy: number, wz: number, impactSpeed: number) {
    const count = Math.min(14, Math.max(6, Math.round(impactSpeed * 0.8)));
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.35;
      const spd = 2.6 + Math.random() * Math.min(5.5, impactSpeed * 0.35);
      const isSpark = impactSpeed > 12 && i % 3 === 0;
      this.spawn(
        wx + Math.cos(ang) * 0.9, wy + 0.18, wz + Math.sin(ang) * 0.9,
        Math.cos(ang) * spd,
        (isSpark ? 2.8 : 1.3) + Math.random() * 1.5,
        Math.sin(ang) * spd,
        isSpark ? 0.28 + Math.random() * 0.16 : 0.55 + Math.random() * 0.35,
        isSpark ? 0.12 : 0.28,
        isSpark ? 0.18 : 1.35,
        isSpark ? 1.0 : 0.78, isSpark ? 0.76 : 0.75, isSpark ? 0.32 : 0.70,
        isSpark ? 1.6 : 2.5,
        isSpark ? 9.5 : 1.2
      );
    }
  }

  emitNitro(wx: number, wy: number, wz: number, yaw: number, speed: number) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    for (const side of [-0.45, 0.45]) {
      const px = wx - fx * 2.38 + rx * side;
      const pz = wz - fz * 2.38 + rz * side;
      const blue = Math.random() > 0.28;
      this.spawn(
        px, wy + 0.34, pz,
        -fx * (speed * 0.25 + 6.5) + (Math.random() - 0.5) * 0.8,
        0.15 + Math.random() * 0.35,
        -fz * (speed * 0.25 + 6.5) + (Math.random() - 0.5) * 0.8,
        0.18 + Math.random() * 0.10,
        0.22, 0.55,
        blue ? 0.25 : 1.0, blue ? 0.86 : 0.62, blue ? 1.0 : 0.22,
        3.5,
        0
      );
    }
  }

  emitBoatWake(wx: number, wy: number, wz: number, yaw: number, speed: number) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    for (const side of [-1.05, 1.05]) {
      const px = wx - fx * 3.1 + rx * side;
      const pz = wz - fz * 3.1 + rz * side;
      this.spawn(
        px, wy + 0.12, pz,
        rx * side * (1.8 + speed * 0.10) - fx * speed * 0.18 + (Math.random() - 0.5) * 1.0,
        0.75 + Math.min(2.2, speed * 0.08) + Math.random() * 0.6,
        rz * side * (1.8 + speed * 0.10) - fz * speed * 0.18 + (Math.random() - 0.5) * 1.0,
        0.65 + Math.random() * 0.4,
        0.34, 1.7 + Math.random() * 0.5,
        0.86, 0.95, 1.0,
        1.8,
        3.6
      );
    }
  }

  emitHeliDownwash(wx: number, groundY: number, wz: number, intensity: number) {
    const ang = Math.random() * Math.PI * 2;
    const r = 1.6 + Math.random() * 2.2;
    const cx = Math.cos(ang), cz = Math.sin(ang);
    const spd = (5.5 + Math.random() * 4.0) * intensity;
    this.spawn(
      wx + cx * r, groundY + 0.18, wz + cz * r,
      cx * spd, 0.6 + Math.random() * 0.7, cz * spd,
      0.55 + Math.random() * 0.35,
      0.35, 1.85,
      0.86, 0.88, 0.90,
      2.6,
      0
    );
  }

  update(dt: number) {
    if (dt <= 0) return;
    let active = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) { p.alive = false; continue; }
      const t = p.age / p.life;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp; p.vy = (p.vy - p.gravity * dt) * damp; p.vz *= damp;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const fade = Math.sin(Math.min(1, t * 4.0) * Math.PI * 0.5) * (1 - t);
      const s = p.s0 + (p.s1 - p.s0) * Math.sqrt(t);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(Math.max(0.05, s));
      this.dummy.rotation.set(p.age * 1.4, p.age * 1.1, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(active, this.dummy.matrix);
      this.col.setRGB(p.r, p.g, p.b);
      this.mesh.setColorAt(active, this.col);
      this.alphaArr[active] = Math.min(0.82, fade * 0.85);
      active++;
    }
    this.mesh.count = active;
    if (active > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }

    let skidActive = 0;
    for (let i = 0; i < MAX_SKIDS; i++) {
      const s = this.skids[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) { s.alive = false; continue; }
      const t = s.age / s.life;
      const fade = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.yaw, 0);
      this.dummy.scale.set(s.width * (0.4 + 0.6 * fade), 1, s.len);
      this.dummy.updateMatrix();
      this.skidMesh.setMatrixAt(skidActive, this.dummy.matrix);
      const c = s.shade + (1 - fade) * 0.25;
      this.col.setRGB(c, c, c);
      this.skidMesh.setColorAt(skidActive, this.col);
      skidActive++;
    }
    this.skidMesh.count = skidActive;
    if (skidActive > 0) {
      this.skidMesh.instanceMatrix.needsUpdate = true;
      if (this.skidMesh.instanceColor) this.skidMesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.skidTex.dispose();
  }
}
