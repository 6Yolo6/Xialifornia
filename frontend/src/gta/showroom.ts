import * as THREE from "three";

function studioEnvironment(renderer: THREE.WebGLRenderer, yaw: number) {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0.17, 0.18, 0.21);
  const panels = [
    { position: [-3.3, 3.8, 1.1], size: [6.8, 1.1], color: new THREE.Color(2.15, 1.85, 1.48) },
    { position: [3.9, 2.6, -1.4], size: [6.2, 0.78], color: new THREE.Color(0.92, 1.28, 1.62) },
    { position: [0.3, 5.0, 2.9], size: [3.6, 1.55], color: new THREE.Color(1.48, 1.46, 1.40) },
    { position: [0.0, 2.2, -4.6], size: [5.4, 0.55], color: new THREE.Color(1.65, 1.25, 0.85) },
    { position: [0, -3.3, 0], size: [10, 10], color: new THREE.Color(0.065, 0.059, 0.055) },
  ];
  const up = new THREE.Vector3(0, 1, 0);
  for (const { position, size, color } of panels) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    panel.position.fromArray(position).applyAxisAngle(up, yaw);
    panel.lookAt(0, 0, 0);
    studio.add(panel);
  }
  const generator = new THREE.PMREMGenerator(renderer);
  try {
    return generator.fromScene(studio, 0.03);
  } finally {
    for (const panel of studio.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      panel.geometry.dispose();
      panel.material.dispose();
    }
    generator.dispose();
  }
}

export function lightDisplayCar(car: THREE.Group, renderer: THREE.WebGLRenderer, showroomYaw: number) {
  const gl = renderer.getContext();
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) return () => {};
  const environment = studioEnvironment(renderer, showroomYaw);
  const materials = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const originals = new Map<THREE.Mesh, THREE.MeshStandardMaterial>();
  car.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
    const source = mesh.material;
    let material = materials.get(source);
    if (!material) {
      material = source.clone();
      material.envMap = environment.texture;
      material.envMapIntensity *= 0.8;
      if (material instanceof THREE.MeshPhysicalMaterial && material.transparent) {
        material.roughness = 0.28;
        material.clearcoat = 0.12;
        material.reflectivity = 0.31;
      }
      materials.set(source, material);
    }
    originals.set(mesh, source);
    mesh.material = material;
  });
  return () => {
    for (const [mesh, original] of originals) mesh.material = original;
    for (const [source, material] of materials) {
      if (source.name === "body_paint") source.color.copy(material.color);
      material.dispose();
    }
    environment.dispose();
  };
}

export function displayPlinth(material: THREE.Material, foundation: THREE.Material, trim: THREE.Material) {
  const plinth = new THREE.Group();
  const rings: [THREE.Material, [number, number][]][] = [
    [foundation, [[0, 0.21], [3.24, 0.21], [3.41, 0.247], [3.41, 0.30], [3.32, 0.337]]],
    [trim, [[3.28, 0.337], [3.31, 0.337], [3.31, 0.366], [3.27, 0.38]]],
    [material, [[3.25, 0.375], [3.28, 0.402], [3.16, 0.50], [3.02, 0.551], [0, 0.551]]],
  ];
  for (const [ringMaterial, profile] of rings) {
    plinth.add(new THREE.Mesh(new THREE.LatheGeometry(profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 48), ringMaterial));
  }
  // Subtle recessed showroom turntable LED halo strip
  const ledRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.29, 0.016, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xffe4b8, toneMapped: false })
  );
  ledRing.rotation.x = Math.PI / 2;
  ledRing.position.y = 0.36;
  plinth.add(ledRing);

  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 5.3), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec2 vUv;
      void main() {
        vec2 point = abs(vUv * 2.0 - 1.0);
        float body = (1.0 - smoothstep(0.35, 0.99, point.x)) * (1.0 - smoothstep(0.42, 1.0, point.y));
        float wheels = 1.0 - smoothstep(0.0, 1.0, length((point - vec2(0.65, 0.51)) * vec2(5.5, 7.0)));
        gl_FragColor = vec4(0.025, 0.030, 0.038, body * 0.30 + wheels * 0.45);
      }`,
  }));
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.554;
  plinth.add(contact);
  return { plinth, contact };
}
