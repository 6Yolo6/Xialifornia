// GPU 雨丝粒子：顶点着色器内循环下落，随风倾斜，数量随降雨强度变化。
import * as THREE from "three";
import { env } from "../game/env";

export class Rain {
  points: THREE.LineSegments; private mat: THREE.ShaderMaterial; private count = 0;
  constructor(count: number) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: env.uTime, uWind: env.uWind, uCam: { value: new THREE.Vector3() }, uAmbSky: env.uAmbSky, uSunColor: env.uSunColor, uSunDir: env.uSunDir, uAmt: { value: 0 } },
      vertexShader: `attribute vec3 seed; attribute float end; uniform float uTime, uAmt; uniform vec3 uWind, uCam, uSunDir; varying float vA; varying float vGlint;
        void main() { vec3 box = vec3(48.0, 36.0, 48.0); float sp = 17.5 + seed.y * 9.5;
          vec3 drift = vec3(uWind.x, 0.0, uWind.y) * min(uWind.z, 26.0) * 0.55;
          vec3 p = seed * box; p.y -= uTime * sp; p.xz += drift.xz * uTime;
          p = mod(p - uCam, box) - box * 0.5 + uCam;
          vec3 dir = normalize(vec3(drift.x, -sp, drift.z));
          float len = (0.48 + seed.x * 0.32 + uAmt * 0.55);
          p += dir * end * len;
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          vec3 vDir = normalize(p - uCam + vec3(1e-5));
          float g = max(dot(vDir, uSunDir), 0.0);
          float g2 = g * g;
          vGlint = g2 * g2 * g2;
          vA = (1.0 - end * 0.65) * smoothstep(28.0, 5.5, -mv.z) * (0.34 + 0.24 * seed.z) * clamp(uAmt * 1.15, 0.2, 1.0); }`,
      fragmentShader: `precision highp float; varying float vA; varying float vGlint; uniform vec3 uAmbSky, uSunColor;
        void main() {
          vec3 col = vec3(0.76, 0.84, 0.94) * (0.32 + uAmbSky * 1.15) + uSunColor * vGlint * 0.42;
          gl_FragColor = vec4(min(col, vec3(6.0)), vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.LineSegments(new THREE.BufferGeometry(), this.mat); this.points.frustumCulled = false; this.points.renderOrder = 20;
    this.setCount(count);
  }
  setCount(n: number) {
    this.count = n; const seed = new Float32Array(n * 6), end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const a = Math.random(), b = Math.random(), c = Math.random(); seed.set([a, b, c, a, b, c], i * 6); end[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setAttribute("seed", new THREE.BufferAttribute(seed, 3)); g.setAttribute("end", new THREE.BufferAttribute(end, 1));
    this.points.geometry.dispose(); this.points.geometry = g;
  }
  update(dt: number, cam: THREE.Camera, amt: number) {
    this.points.visible = amt > 0.02; (this.mat.uniforms.uCam.value as THREE.Vector3).copy(cam.position); this.mat.uniforms.uAmt.value = amt;
    this.points.geometry.setDrawRange(0, Math.floor(this.count * Math.min(1, amt * 1.1)) * 2);
  }
}
