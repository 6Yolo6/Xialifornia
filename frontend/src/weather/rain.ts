// GPU 雨丝粒子：顶点着色器内循环下落，随风倾斜，数量随降雨强度变化。
import * as THREE from "three";
import { env } from "../game/env";

export class Rain {
  points: THREE.LineSegments; private mat: THREE.ShaderMaterial; private count = 0;
  constructor(count: number) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: env.uTime, uWind: env.uWind, uCam: { value: new THREE.Vector3() }, uAmbSky: env.uAmbSky, uAmt: { value: 0 } },
      vertexShader: `attribute vec3 seed; attribute float end; uniform float uTime, uAmt; uniform vec3 uWind, uCam; varying float vA;
        void main() { vec3 box = vec3(46.0, 34.0, 46.0); float sp = 17.0 + seed.y * 9.0;
          vec3 drift = vec3(uWind.x, 0.0, uWind.y) * min(uWind.z, 26.0) * 0.55;
          vec3 p = seed * box; p.y -= uTime * sp; p.xz += drift.xz * uTime;
          p = mod(p - uCam, box) - box * 0.5 + uCam;
          vec3 dir = normalize(vec3(drift.x, -sp, drift.z)); p += dir * end * (0.55 + uAmt * 0.6);
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vA = (1.0 - end * 0.6) * smoothstep(26.0, 6.0, -mv.z) * 0.5; }`,
      fragmentShader: `precision highp float; varying float vA; uniform vec3 uAmbSky; void main() { gl_FragColor = vec4(vec3(0.75, 0.82, 0.92) * (0.35 + uAmbSky * 1.2), vA); }`,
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
