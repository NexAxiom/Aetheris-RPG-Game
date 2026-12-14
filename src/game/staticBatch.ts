import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _box = new THREE.Box3();
const _sphere = new THREE.Sphere();
const _worldScale = new THREE.Vector3();

/**
 * Marks an Object3D (and all of its children) as dynamically animated so the static
 * geometry batcher and static matrix freezer never touch it.
 */
export function markDynamic<T extends THREE.Object3D>(obj: T | null | undefined): T | null | undefined {
  if (!obj) return obj;
  obj.userData.dynamic = true;
  return obj;
}

function isObjectOrAncestorDynamic(obj: THREE.Object3D, skipSet?: Set<THREE.Object3D>): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr.userData?.dynamic === true) return true;
    if (skipSet && skipSet.has(curr)) return true;
    curr = curr.parent;
  }
  return false;
}

/**
 * Safely merges static non-animated THREE.Mesh instances under `roots` into material-grouped,
 * spatially bucketed BufferGeometries so draw calls drop dramatically with zero visual change.
 *
 * - Never touches objects marked `userData.dynamic = true` or listed in `skipSet`.
 * - Never touches `InstancedMesh`, `SkinnedMesh`, `Points`, `Line`, `ShaderMaterial`, or multi-material meshes.
 * - Trims `castShadow` on tiny sub-details (world bounding sphere radius < `minShadowRadius`)
 *   while preserving crisp shadows on all main silhouettes.
 * - Freezes `matrixAutoUpdate = false` on all created static merged meshes.
 */
export function batchStaticMeshes(
  scene: THREE.Scene,
  roots: THREE.Object3D[],
  options?: {
    skipSet?: Set<THREE.Object3D>;
    cellSize?: number;
    minShadowRadius?: number;
  },
): THREE.Mesh[] {
  const skipSet = options?.skipSet;
  const cellSize = options?.cellSize ?? 52;
  const minShadowRadius = options?.minShadowRadius ?? 0.42;

  const materialIds = new Map<THREE.Material, number>();
  let nextMatId = 1;

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    meshes: THREE.Mesh[];
  }

  const buckets = new Map<string, Bucket>();

  // Ensure world matrices are completely up-to-date before baking
  for (let i = 0; i < roots.length; i++) {
    roots[i].updateMatrixWorld(true);
  }

  const collect = (root: THREE.Object3D) => {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj instanceof THREE.InstancedMesh || obj instanceof THREE.SkinnedMesh) return;
      if (!obj.visible) return;
      if (isObjectOrAncestorDynamic(obj, skipSet)) return;
      if (Array.isArray(obj.material)) return;
      if (obj.material instanceof THREE.ShaderMaterial) return;
      if (!obj.geometry || !obj.geometry.attributes.position) return;

      // Skip huge terrain/sky meshes or already-merged batches
      if (obj.userData?.skipStaticBatch === true) return;

      // Compute world bounding sphere for spatial bucketing & micro-shadow trimming
      if (!obj.geometry.boundingSphere) {
        obj.geometry.computeBoundingSphere();
      }
      const localSphere = obj.geometry.boundingSphere;
      if (!localSphere) return;
      _sphere.copy(localSphere).applyMatrix4(obj.matrixWorld);

      // Avoid merging gigantic terrain-spanning surfaces with small props
      if (_sphere.radius > 44) return;

      // Trim shadows only on tiny decorative details (e.g. door handles, thin window trims)
      let castShadow = obj.castShadow;
      if (castShadow && _sphere.radius < minShadowRadius) {
        castShadow = false;
      }

      // Skip meshes with non-uniform negative scale (which flips triangle winding)
      obj.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), _worldScale);
      if (_worldScale.x * _worldScale.y * _worldScale.z < 0) return;

      const mat = obj.material;
      let matId = materialIds.get(mat);
      if (!matId) {
        matId = nextMatId++;
        materialIds.set(mat, matId);
      }

      const cx = Math.floor(_sphere.center.x / cellSize);
      const cz = Math.floor(_sphere.center.z / cellSize);
      const attrs = obj.geometry.attributes;
      const attrSig = `${attrs.normal ? 1 : 0}${attrs.uv ? 1 : 0}${attrs.color ? 1 : 0}`;
      const key = `${cx}_${cz}_${matId}_${castShadow ? 1 : 0}_${obj.receiveShadow ? 1 : 0}_${attrSig}`;

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          material: mat,
          castShadow,
          receiveShadow: obj.receiveShadow,
          meshes: [],
        };
        buckets.set(key, bucket);
      }
      bucket.meshes.push(obj);
    });
  };

  for (let i = 0; i < roots.length; i++) {
    collect(roots[i]);
  }

  const created: THREE.Mesh[] = [];
  const geoRefCounts = new Map<THREE.BufferGeometry, number>();
  for (let i = 0; i < roots.length; i++) {
    roots[i].traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        geoRefCounts.set(obj.geometry, (geoRefCounts.get(obj.geometry) ?? 0) + 1);
      }
    });
  }

  buckets.forEach((bucket) => {
    // No benefit merging a single standalone mesh; just freeze its static matrix
    if (bucket.meshes.length < 2) {
      const m = bucket.meshes[0];
      m.castShadow = bucket.castShadow;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      return;
    }

    const bakedGeos: THREE.BufferGeometry[] = [];
    const expectedAttrs = Object.keys(bucket.meshes[0].geometry.attributes).sort();

    let valid = true;
    for (let i = 0; i < bucket.meshes.length; i++) {
      const mesh = bucket.meshes[i];
      const src = mesh.geometry;
      const srcKeys = Object.keys(src.attributes).sort();
      if (srcKeys.length !== expectedAttrs.length) {
        valid = false;
        break;
      }
      for (let k = 0; k < expectedAttrs.length; k++) {
        if (srcKeys[k] !== expectedAttrs[k]) {
          valid = false;
          break;
        }
      }
      if (!valid) break;

      const cloned = src.index ? src.toNonIndexed() : src.clone();
      // Remove morphAttributes if empty/unused so mergeGeometries never rejects
      cloned.morphAttributes = {};
      cloned.applyMatrix4(mesh.matrixWorld);
      bakedGeos.push(cloned);
    }

    if (!valid || bakedGeos.length < 2) {
      for (let i = 0; i < bakedGeos.length; i++) bakedGeos[i].dispose();
      return;
    }

    const merged = mergeGeometries(bakedGeos, false);
    for (let i = 0; i < bakedGeos.length; i++) bakedGeos[i].dispose();

    if (!merged) return;

    merged.computeBoundingBox();
    merged.computeBoundingSphere();

    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.frustumCulled = true;
    mergedMesh.matrixAutoUpdate = false;
    mergedMesh.updateMatrix();
    mergedMesh.userData.skipStaticBatch = true;
    scene.add(mergedMesh);
    created.push(mergedMesh);

    // Detach original static meshes and dispose geometries only when zero refs remain
    for (let i = 0; i < bucket.meshes.length; i++) {
      const m = bucket.meshes[i];
      if (m.parent) m.parent.remove(m);
      const rem = (geoRefCounts.get(m.geometry) ?? 1) - 1;
      geoRefCounts.set(m.geometry, rem);
      if (rem <= 0 && !m.userData?.sharedGeo) {
        m.geometry.dispose();
      }
    }
  });

  return created;
}

/**
 * Freezes `matrixAutoUpdate = false` on every static (non-dynamic) Mesh under `root`
 * so Three.js doesn't waste CPU recomputing thousands of static transforms every frame.
 * Never freezes lights, cameras, light targets, or dynamically animated objects.
 */
export function freezeStaticMatrices(root: THREE.Object3D, skipSet?: Set<THREE.Object3D>): void {
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (obj === root) return;
    if (!(obj instanceof THREE.Mesh)) return;
    if (isObjectOrAncestorDynamic(obj, skipSet)) return;
    obj.matrixAutoUpdate = false;
  });
}

/**
 * Computes tight world-space bounds for a set of points (with padding) and assigns them
 * directly to a BufferGeometry so InstancedMesh chunks get accurate frustum culling.
 */
export function applyChunkBounds(
  geometry: THREE.BufferGeometry,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  padding = 1.6,
): void {
  _box.min.set(minX - padding, minY - padding, minZ - padding);
  _box.max.set(maxX + padding, maxY + padding, maxZ + padding);
  geometry.boundingBox = _box.clone();
  geometry.boundingSphere = new THREE.Sphere();
  _box.getBoundingSphere(geometry.boundingSphere);
}
