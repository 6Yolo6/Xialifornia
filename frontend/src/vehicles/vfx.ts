// 次时代轻量化载具动态粒子系统（单 InstancedMesh / 1 Draw Call）：
// 漂移轮胎白烟、氮气蓝紫尾焰、快艇浪花尾迹、直升机低空下洗气流雾环。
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
}

const MAX_PARTICLES = 180;

export class VehicleVFX {
  mesh: THREE.InstancedMesh;
  private pool: Particle[] = [];
  private cursor = 0;
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.IcosahedronGeometry(0.45, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.count = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        alive: false, age: 0, life: 1,
        x: 0, y: -999, z: 0,
        vx: 0, vy: 0, vz: 0,
        s0: 0.3, s1: 1.2,
        r: 1, g: 1, b: 1, drag: 2.2,
      });
    }
    scene.add(this.mesh);
  }

  spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, s0: number, s1: number,
    r: number, g: number, b: number,
    drag = 2.4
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
  }

  emitDriftSmoke(wx: number, wy: number, wz: number, yaw: number, speed: number) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    for (const side of [-0.92, 0.92]) {
      const px = wx - fx * 1.38 + rx * side + (Math.random() - 0.5) * 0.22;
      const pz = wz - fz * 1.38 + rz * side + (Math.random() - 0.5) * 0.22;
      const g = 0.84 + Math.random() * 0.12;
      this.spawn(
        px, wy + 0.16, pz,
        -fx * speed * 0.12 + (Math.random() - 0.5) * 1.6,
        0.8 + Math.random() * 0.9,
        -fz * speed * 0.12 + (Math.random() - 0.5) * 1.6,
        0.75 + Math.random() * 0.45,
        0.28, 1.55 + Math.random() * 0.45,
        g, g, g * 1.03,
        2.2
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
        3.5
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
        1.8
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
      2.6
    );
  }

  update(dt: number) {
    let active = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) { p.alive = false; continue; }
      const t = p.age / p.life;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp; p.vy *= damp; p.vz *= damp;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const fade = Math.sin(Math.min(1, t * 4.0) * Math.PI * 0.5) * (1 - t);
      const s = (p.s0 + (p.s1 - p.s0) * t) * Math.max(0.05, fade);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(s);
      this.dummy.rotation.set(p.age * 1.4, p.age * 1.1, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(active, this.dummy.matrix);
      this.col.setRGB(p.r, p.g, p.b);
      this.mesh.setColorAt(active, this.col);
      active++;
    }
    this.mesh.count = active;
    if (active > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
