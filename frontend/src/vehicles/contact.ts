import * as THREE from "three";

// One shared soft occlusion footprint, aligned with the road independently of suspension travel.
export const contactPlane = new THREE.PlaneGeometry(3.2, 5.8).rotateX(-Math.PI / 2);
export const bikePlane = new THREE.PlaneGeometry(1.16, 2.1).rotateX(-Math.PI / 2);
export const contactShade = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
  vertexShader: `
    varying vec2 ground;
    void main() {
      ground = position.xz;
      vec4 local = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        local.y += 0.02;
        local = instanceMatrix * local;
      #endif
      gl_Position = projectionMatrix * modelViewMatrix * local;
    }`,
  fragmentShader: `
    varying vec2 ground;
    void main() {
      vec2 p = abs(ground);
      #ifdef BIKE
        float frame = 1.0 - smoothstep(0.08, 0.54, length(p * vec2(1.0, 0.57)));
        float wheels = 1.0 - smoothstep(0.02, 0.22, length((p - vec2(0, 0.57)) * vec2(1.35, 0.88)));
        gl_FragColor = vec4(0.003, 0.006, 0.01, max(0.43 * frame, 0.86 * wheels));
      #else
        float chassis = 1.0 - smoothstep(0.0, 0.74, length(max(p - vec2(0.68, 1.72), 0.0)));
        float tire = 1.0 - smoothstep(0.06, 0.38, length((p - vec2(0.86, 1.35)) * vec2(1.18, 0.84)));
        gl_FragColor = vec4(0.002, 0.003, 0.005, max(0.75 * chassis, 0.94 * tire));
      #endif
    }`,
});

export const bikeShade = contactShade.clone();
bikeShade.defines = { BIKE: 1 };
