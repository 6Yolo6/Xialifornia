import * as THREE from "three";

export function palmFrond(length: number, halfWidth: number, lift: number, drop: number, sections = 7) {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const indices: number[] = [];
  const sample = (progress: number, side: number, width = 0) => {
    const envelope = Math.sin(Math.pow(progress, 0.76) * Math.PI);
    const spread = halfWidth * width * envelope;
    const height = lift * Math.sin(progress * 1.84) - drop * progress ** 2.15 - spread * (side < 0 ? 0.48 : 0.36);
    const forward = length * progress * (1 - 0.09 * progress) + spread * 0.64;
    positions.push(side * spread + halfWidth * 0.08 * Math.sin(progress * Math.PI), height, forward);
    return positions.length / 3 - 1;
  };
  let root = sample(0, 0);
  for (let section = 0; section < sections; section++) {
    const end = sample((section + 1) / sections, 0);
    for (const side of [-1, 1]) {
      const inner = sample((section + 0.09) / sections, side, 0.83);
      const outer = sample((section + 0.84) / sections, side, 1);
      if (side > 0) indices.push(root, end, outer, root, outer, inner);
      else indices.push(root, outer, end, root, inner, outer);
    }
    root = end;
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
