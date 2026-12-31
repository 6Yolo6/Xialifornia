import * as THREE from "three";

const swapMatrix = new Float32Array(16);
const swapColor = new Float32Array(3);

function hash2(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function swapInstances(matrices: Float32Array, colors: Float32Array | null, first: number, second: number) {
  if (first === second) return;
  swapMatrix.set(matrices.subarray(first * 16, first * 16 + 16));
  matrices.copyWithin(first * 16, second * 16, second * 16 + 16);
  matrices.set(swapMatrix, second * 16);
  if (colors) {
    swapColor.set(colors.subarray(first * 3, first * 3 + 3));
    colors.copyWithin(first * 3, second * 3, second * 3 + 3);
    colors.set(swapColor, second * 3);
  }
}

const instanceMatrix = new THREE.Matrix4();
const instanceBounds = new THREE.Sphere();

// Lamp and far-tree batches use world-space transforms and never cast shadows.
// Partition only the eligible prefix: the tail can hold detailed trees for the next LOD update.
export function cullInstances(mesh: THREE.InstancedMesh, frustum?: THREE.Frustum, count = mesh.instanceMatrix.count) {
  mesh.count = count;
  mesh.visible = count > 0;
  if (!count || !frustum) return;
  if (mesh.boundingSphere && !frustum.intersectsSphere(mesh.boundingSphere)) {
    mesh.count = 0;
    mesh.visible = false;
    return;
  }
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  const localBounds = mesh.geometry.boundingSphere!;
  const matrices = mesh.instanceMatrix.array as Float32Array;
  const colors = mesh.instanceColor ? mesh.instanceColor.array as Float32Array : null;
  const inView = (index: number) => {
    mesh.getMatrixAt(index, instanceMatrix);
    instanceBounds.copy(localBounds).applyMatrix4(instanceMatrix);
    // TREE_V displaces the proxy crowns by up to 1.13 m at 31 m/s. Leave room for rounding.
    instanceBounds.radius += 2;
    return frustum.intersectsSphere(instanceBounds);
  };
  let changed = false;
  for (let first = 0; first < mesh.count; first++) {
    if (inView(first)) continue;
    do { mesh.count--; } while (mesh.count > first && !inView(mesh.count));
    if (mesh.count === first) break;
    swapInstances(matrices, colors, first, mesh.count);
    changed = true;
  }
  mesh.visible = mesh.count > 0;
  if (changed) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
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
  private farCount: number;

  constructor(private detail: THREE.BufferGeometry, proxy: THREE.BufferGeometry, material: THREE.Material, count: number) {
    this.count = count;
    this.farCount = count;
    this.far = new THREE.InstancedMesh(proxy, material, count);
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Pre-allocate instanceColor so far & near LODs share synced per-tree subtropical tinting
    this.far.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    this.far.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }

  update(camera: THREE.Vector3, shadows: boolean, frustum?: THREE.Frustum) {
    if (this.near) this.near.castShadow = shadows;
    if (this.lastCamera.distanceToSquared(camera) >= 12 * 12) {
      this.lastCamera.copy(camera);
      this.updateLod(camera, shadows);
    }
    // A stationary camera can still turn or zoom. Visibility is independent of LOD hysteresis.
    cullInstances(this.far, frustum, this.farCount);
  }

  private updateLod(camera: THREE.Vector3, shadows: boolean) {
    const far = this.far;
    const bounds = far.boundingSphere!;
    if (this.farCount === this.count && bounds.center.distanceToSquared(camera) > (bounds.radius + 280) ** 2) return;
    const matrices = far.instanceMatrix.array as Float32Array;
    const colors = far.instanceColor ? (far.instanceColor.array as Float32Array) : null;
    let changed = false;
    for (let index = this.farCount; index < this.count; index++) {
      if (distanceSquared(matrices, index, camera) <= 330 * 330) continue;
      swapInstances(matrices, colors, index, this.farCount++);
      changed = true;
    }
    for (let index = this.farCount - 1; index >= 0; index--) {
      if (distanceSquared(matrices, index, camera) >= 270 * 270) continue;
      swapInstances(matrices, colors, index, --this.farCount);
      changed = true;
    }
    if (!changed) return;
    far.instanceMatrix.needsUpdate = true;
    if (far.instanceColor) far.instanceColor.needsUpdate = true;
    if (!this.near) {
      this.near = new THREE.InstancedMesh(this.detail, far.material, this.count);
      this.near.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (colors) {
        this.near.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.count * 3).fill(1), 3);
        this.near.instanceColor.setUsage(THREE.DynamicDrawUsage);
      }
      far.parent!.add(this.near);
    }
    const near = this.near;
    near.count = this.count - this.farCount;
    near.visible = near.count > 0;
    near.castShadow = shadows;
    if (!near.visible) return;
    near.instanceMatrix.array.set(matrices.subarray(this.farCount * 16));
    near.instanceMatrix.clearUpdateRanges();
    near.instanceMatrix.addUpdateRange(0, near.count * 16);
    near.instanceMatrix.needsUpdate = true;
    if (colors && near.instanceColor) {
      near.instanceColor.array.set(colors.subarray(this.farCount * 3));
      near.instanceColor.clearUpdateRanges();
      near.instanceColor.addUpdateRange(0, near.count * 3);
      near.instanceColor.needsUpdate = true;
    }
    near.computeBoundingSphere();
    near.boundingSphere!.radius += 2;
  }
}

export function plantTrees(data: Float32Array, detail: THREE.BufferGeometry[], proxy: THREE.BufferGeometry[], material: THREE.Material, group: THREE.Group) {
  const counts = new Uint32Array(detail.length);
  for (let offset = 5; offset < data.length; offset += 6) counts[data[offset]]++;
  const batches = detail.map((geometry, kind) => counts[kind] ? new TreeBatch(geometry, proxy[kind], material, counts[kind]) : null);
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const size = new THREE.Vector3();
  const tint = new THREE.Color();
  for (let offset = 0; offset < data.length; offset += 6) {
    const x = data[offset];
    const y = data[offset + 1];
    const z = data[offset + 2];
    const scale = data[offset + 3];
    const yaw = data[offset + 4];
    const kind = data[offset + 5];
    const h1 = hash2(x * 0.13, z * 0.13);
    const h2 = hash2(z * 0.19 + 11.3, x * 0.17 - 5.7);
    const h3 = hash2(x * 0.07 - 3.1, z * 0.11 + 19.4);
    // Subtle natural coastal wind-lean & organic aspect-ratio variation (zero extra draw calls)
    const leanAmp = kind === 0 ? 0.085 : 0.055;
    euler.set((h1 - 0.5) * leanAmp, yaw, (h2 - 0.5) * leanAmp, "YXZ");
    quat.setFromEuler(euler);
    const xzVar = 0.92 + h2 * 0.18;
    const yVar = 0.90 + h1 * 0.22;
    size.set(scale * xzVar, scale * yVar, scale * xzVar);
    pos.set(x, y, z);
    matrix.compose(pos, quat, size);

    const slot = --counts[kind];
    const far = batches[kind]!.far;
    far.setMatrixAt(slot, matrix);
    // Per-instance subtropical foliage palette variation:
    // 0 = palm (sunlit olive to rich tropical emerald), 1 = banyan (deep shade green + occasional warm sunlit crown),
    // 2 = mountain forest (varied pine/acacia hues), 3 = phoenix / bougainvillea-accented street canopy
    if (kind === 0) {
      tint.setRGB(0.88 + h1 * 0.22, 0.92 + h2 * 0.18, 0.80 + h3 * 0.20);
    } else if (kind === 1) {
      tint.setRGB(0.84 + h1 * 0.22, 0.88 + h2 * 0.20, 0.82 + h3 * 0.16);
    } else if (kind === 2) {
      tint.setRGB(0.80 + h1 * 0.26, 0.86 + h2 * 0.22, 0.78 + h3 * 0.20);
    } else {
      // Phoenix trees & occasional Xiamen Bougainvillea (三角梅) crimson-magenta canopy accents
      if (h3 > 0.74) {
        tint.setRGB(1.16, 0.78 + h1 * 0.14, 0.96 + h2 * 0.16);
      } else {
        tint.setRGB(0.92 + h1 * 0.18, 0.88 + h2 * 0.16, 0.84 + h3 * 0.14);
      }
    }
    far.setColorAt(slot, tint);
  }
  const active = batches.filter((batch): batch is TreeBatch => batch !== null);
  for (const { far } of active) {
    if (far.instanceColor) far.instanceColor.needsUpdate = true;
    far.computeBoundingSphere();
    far.boundingSphere!.radius += 2;
    group.add(far);
  }
  return active;
}
