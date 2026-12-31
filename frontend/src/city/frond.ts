import * as THREE from "three";

export function palmFrond(length: number, halfWidth: number, lift: number, drop: number, sections = 8) {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const indices: number[] = [];
  const frondUv: number[] = [];
  const sample = (progress: number, side: number, width = 0, ribRidge = 0) => {
    // Graceful royal-palm / coconut-palm silhouette: fuller mid-blade, tapered feathered tip
    const envelope = Math.sin(Math.pow(progress, 0.72) * Math.PI) * (1 - 0.12 * progress);
    const spread = halfWidth * width * envelope;
    // Natural V-trough + slight coastal wind twist along rachis
    const twist = side * spread * 0.14 * Math.sin(progress * Math.PI);
    const height =
      lift * Math.sin(progress * 1.88)
      - drop * progress ** 2.18
      - spread * (side < 0 ? 0.44 : 0.34)
      + ribRidge * (1 - progress * 0.65)
      + twist;
    const forward = length * progress * (1 - 0.08 * progress) + spread * 0.60;
    const swayX = halfWidth * 0.085 * Math.sin(progress * Math.PI);
    positions.push(side * spread + swayX, height, forward);
    frondUv.push(progress, side * width);
    return positions.length / 3 - 1;
  };
  let root = sample(0, 0, 0, 0.055);
  for (let section = 0; section < sections; section++) {
    const p0 = section / sections;
    const p1 = (section + 1) / sections;
    const end = sample(p1, 0, 0, 0.055);
    // Feathered leaflet notches: subtle alternating length/swept-back leaflet tips
    const leafletScale = 0.90 + 0.14 * ((section & 1) ? 1 : 0.35);
    for (const side of [-1, 1]) {
      const inner = sample(p0 + (p1 - p0) * 0.10, side, 0.78 * leafletScale, -0.02);
      const outer = sample(p0 + (p1 - p0) * 0.86, side, 1.02 * leafletScale, -0.035);
      if (side > 0) indices.push(root, end, outer, root, outer, inner);
      else indices.push(root, outer, end, root, inner, outer);
    }
    root = end;
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(frondUv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
