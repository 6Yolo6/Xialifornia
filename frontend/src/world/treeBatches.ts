import * as THREE from "three";

const swapMatrix = new Float32Array(16);

function swapInstances(matrices: Float32Array, first: number, second: number) {
  if (first === second) return;
  swapMatrix.set(matrices.subarray(first * 16, first * 16 + 16));
  matrices.copyWithin(first * 16, second * 16, second * 16 + 16);
  matrices.set(swapMatrix, second * 16);
}

function distanceSquared(matrices: Float32Array, index: number, camera: THREE.Vector3) {
  const offset = index * 16 + 12;
  const east = matrices[offset] - camera.x;
  const height = matrices[offset + 1] + 5 - camera.y;
  const south = matrices[offset + 2] - camera.z;
  return east * east + height * height + south * south;
}

export class TreeBatch {
  readonly far: THREE.InstancedMesh;
  private near?: THREE.InstancedMesh;
  private readonly lastCamera = new THREE.Vector3(Infinity, Infinity, Infinity);
  private readonly count: number;

  constructor(private detail: THREE.BufferGeometry, proxy: THREE.BufferGeometry, material: THREE.Material, count: number) {
    this.count = count;
    this.far = new THREE.InstancedMesh(proxy, material, count);
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  update(camera: THREE.Vector3, shadows: boolean) {
    if (this.near) this.near.castShadow = shadows;
    if (this.lastCamera.distanceToSquared(camera) < 12 * 12) return;
    this.lastCamera.copy(camera);
    const far = this.far;
    const bounds = far.boundingSphere!;
    if (far.count === this.count && bounds.center.distanceToSquared(camera) > (bounds.radius + 280) ** 2) return;
    const matrices = far.instanceMatrix.array as Float32Array;
    let changed = false;
    for (let index = far.count; index < this.count; index++) {
      if (distanceSquared(matrices, index, camera) <= 330 * 330) continue;
      swapInstances(matrices, index, far.count++);
      changed = true;
    }
    for (let index = far.count - 1; index >= 0; index--) {
      if (distanceSquared(matrices, index, camera) >= 270 * 270) continue;
      swapInstances(matrices, index, --far.count);
      changed = true;
    }
    if (!changed) return;
    far.visible = far.count > 0;
    far.instanceMatrix.needsUpdate = true;
    if (!this.near) {
      this.near = new THREE.InstancedMesh(this.detail, far.material, this.count);
      this.near.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      far.parent!.add(this.near);
    }
    const near = this.near;
    near.count = this.count - far.count;
    near.visible = near.count > 0;
    near.castShadow = shadows;
    if (!near.visible) return;
    near.instanceMatrix.array.set(matrices.subarray(far.count * 16));
    near.instanceMatrix.clearUpdateRanges();
    near.instanceMatrix.addUpdateRange(0, near.count * 16);
    near.instanceMatrix.needsUpdate = true;
    near.computeBoundingSphere();
    near.boundingSphere!.radius += 2;
  }
}

export function plantTrees(data: Float32Array, detail: THREE.BufferGeometry[], proxy: THREE.BufferGeometry[], material: THREE.Material, group: THREE.Group) {
  const counts = new Uint32Array(detail.length);
  for (let offset = 5; offset < data.length; offset += 6) counts[data[offset]]++;
  const batches = detail.map((geometry, kind) => counts[kind] ? new TreeBatch(geometry, proxy[kind], material, counts[kind]) : null);
  const matrix = new THREE.Matrix4();
  const size = new THREE.Vector3();
  for (let offset = 0; offset < data.length; offset += 6) {
    const kind = data[offset + 5];
    const scale = data[offset + 3];
    matrix.makeRotationY(data[offset + 4]);
    matrix.scale(size.setScalar(scale));
    matrix.setPosition(data[offset], data[offset + 1], data[offset + 2]);
    batches[kind]!.far.setMatrixAt(--counts[kind], matrix);
  }
  const active = batches.filter((batch): batch is TreeBatch => batch !== null);
  for (const { far } of active) {
    far.computeBoundingSphere();
    far.boundingSphere!.radius += 2;
    group.add(far);
  }
  return active;
}
