import * as THREE from 'three';
import {
  CONFIG,
  ECLIPSE_ARENA,
  LANDMARK_ZONES,
  SHRINE_ARENA,
  VILLAGE_ZONE,
  WATER_ARENA,
  WATERFALL_ZONE,
  getPathFactor,
  getTerrainHeight,
  getTerrainNormal,
  getTerrainSlope,
  valueNoise2D,
} from './constants';

/**
 * Builds an organic multi-blade grass tuft geometry:
 * 4 distinct curved, tapered blades fanning out at varied angles, heights, and natural bends
 * so grass looks lively and natural instead of straight vertical spikes.
 */
function createOrganicGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const bladeHeights: number[] = [];
  const bladeShade: number[] = [];
  const indices: number[] = [];

  // 4 curved blades per instanced tuft with asymmetric angles, offsets, widths, heights & droop
  const bladeSpecs = [
    { angle: 0.18, offsetX: 0.0, offsetZ: 0.0, width: 0.115, height: 0.88, lean: 0.24, shade: 1.0 },
    { angle: 1.72, offsetX: 0.07, offsetZ: -0.05, width: 0.10, height: 0.72, lean: 0.32, shade: 0.90 },
    { angle: 3.45, offsetX: -0.08, offsetZ: 0.04, width: 0.105, height: 0.64, lean: 0.28, shade: 0.84 },
    { angle: 5.02, offsetX: 0.03, offsetZ: 0.08, width: 0.085, height: 0.52, lean: 0.35, shade: 0.95 },
  ];

  const segments = 3;
  let vertOffset = 0;

  for (const b of bladeSpecs) {
    const cosA = Math.cos(b.angle);
    const sinA = Math.sin(b.angle);
    // Blade tangent (width direction) & outward bend direction
    const rightX = cosA;
    const rightZ = -sinA;
    const bendX = sinA;
    const bendZ = cosA;

    for (let s = 0; s < segments; s++) {
      const t = s / segments; // 0, 0.33, 0.66
      const w = b.width * (1.0 - t * 0.68) * 0.5;
      const y = b.height * t;
      const curveOut = b.lean * t * t;

      const cx = b.offsetX + bendX * curveOut;
      const cz = b.offsetZ + bendZ * curveOut;

      // Left vertex
      positions.push(cx - rightX * w, y, cz - rightZ * w);
      uvs.push(0, t);
      bladeHeights.push(t);
      bladeShade.push(b.shade);

      // Right vertex
      positions.push(cx + rightX * w, y, cz + rightZ * w);
      uvs.push(1, t);
      bladeHeights.push(t);
      bladeShade.push(b.shade);
    }

    // Pointed tip vertex (t = 1.0)
    const tipCurve = b.lean * 1.15;
    positions.push(
      b.offsetX + bendX * tipCurve,
      b.height,
      b.offsetZ + bendZ * tipCurve,
    );
    uvs.push(0.5, 1.0);
    bladeHeights.push(1.0);
    bladeShade.push(b.shade * 1.06);

    // Lower quad strips (segments - 1 quads)
    for (let s = 0; s < segments - 1; s++) {
      const row0 = vertOffset + s * 2;
      const row1 = vertOffset + (s + 1) * 2;
      indices.push(row0, row0 + 1, row1);
      indices.push(row0 + 1, row1 + 1, row1);
    }

    // Top triangle to sharp blade tip
    const lastRow = vertOffset + (segments - 1) * 2;
    const tipIdx = vertOffset + segments * 2;
    indices.push(lastRow, lastRow + 1, tipIdx);

    vertOffset += segments * 2 + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aBladeHeight', new THREE.Float32BufferAttribute(bladeHeights, 1));
  geo.setAttribute('aBladeShade', new THREE.Float32BufferAttribute(bladeShade, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildInstancedFoliage(
  scene: THREE.Scene,
  rng: () => number,
): { grassMat: THREE.ShaderMaterial } {
  const grassCount = 10500;
  const tuftGeo = createOrganicGrassTuftGeometry();

  const grassMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color(0x2c6e26) },
      uTipColor: { value: new THREE.Color(0x9be64c) },
      uSunColor: { value: new THREE.Color(0xfff4c2) },
    },
    vertexShader: `
      attribute float aBladeHeight;
      attribute float aBladeShade;
      uniform float uTime;
      varying float vHeight;
      varying float vShade;
      varying float vGust;
      varying vec3 vInstColor;

      void main() {
        vHeight = aBladeHeight;
        vShade = aBladeShade;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(1.0);
        #endif

        vec4 worldBase = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 worldInst = instanceMatrix * vec4(position, 1.0);

        // Per-tuft spatial hash so neighboring grass tufts sway organically out of phase
        float tuftPhase = fract(sin(dot(worldBase.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;

        // Rolling wind gust wave across the meadow + local flutter
        float gust = sin(worldBase.x * 0.075 + worldBase.z * 0.055 - uTime * 1.95) * 0.5 + 0.5;
        vGust = gust;
        float swayX = sin(worldBase.x * 0.16 + worldBase.z * 0.11 + uTime * 2.4 + tuftPhase) * (0.16 + gust * 0.22);
        float swayZ = cos(worldBase.x * 0.12 - worldBase.z * 0.15 + uTime * 2.0 + tuftPhase * 0.7) * (0.10 + gust * 0.14);

        float bendFactor = vHeight * vHeight;
        worldInst.x += swayX * bendFactor;
        worldInst.z += swayZ * bendFactor;
        worldInst.y -= (abs(swayX) + abs(swayZ)) * 0.14 * bendFactor;

        gl_Position = projectionMatrix * viewMatrix * worldInst;
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uTipColor;
      uniform vec3 uSunColor;
      varying float vHeight;
      varying float vShade;
      varying float vGust;
      varying vec3 vInstColor;

      void main() {
        vec3 grad = mix(uBaseColor, uTipColor, smoothstep(0.05, 0.94, vHeight));
        // Blend cleanly with vibrant per-tuft tint without muddy double-multiplication
        vec3 col = mix(grad, grad * vInstColor * 1.45, 0.55) * vShade;
        // Sunlit warm translucency & gust shimmer near blade tips
        float tipMask = smoothstep(0.55, 1.0, vHeight);
        col += uSunColor * (0.11 + vGust * 0.08) * tipMask;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const dummy = new THREE.Object3D();
  const upVec = new THREE.Vector3(0, 1, 0);
  const slopeNormal = new THREE.Vector3();
  const alignQuat = new THREE.Quaternion();
  const randQuat = new THREE.Quaternion();
  const randEuler = new THREE.Euler();

  // Bright anime painter's tint palette around luminous meadow greens
  const meadowTints = [
    new THREE.Color(0xc2ff78), // bright sunlit chartreuse-green
    new THREE.Color(0x9ef06c), // vivid anime meadow green
    new THREE.Color(0xd6f570), // warm sunlit golden-meadow tip
    new THREE.Color(0x7be06c), // rich emerald green
    new THREE.Color(0xa6f27e), // crisp spring green
  ];
  const forestTint = new THREE.Color(0x63b366);
  const tempColor = new THREE.Color();

  // 4x4 spatial chunks across [-140, 140] -> GPU frustum culling automatically skips ~65-70% of grass!
  const GRASS_GRID = 4;
  const GRASS_HALF = 140;
  const GRASS_CELL = (GRASS_HALF * 2) / GRASS_GRID;
  interface ChunkBucket {
    matrices: Float32Array;
    colors: Float32Array;
    count: number;
    cap: number;
  }
  const createBucket = (initialCap: number): ChunkBucket => ({
    matrices: new Float32Array(initialCap * 16),
    colors: new Float32Array(initialCap * 3),
    count: 0,
    cap: initialCap,
  });
  const pushToBucket = (b: ChunkBucket, mat: THREE.Matrix4, col: THREE.Color) => {
    if (b.count >= b.cap) {
      const nextCap = b.cap * 2;
      const nextM = new Float32Array(nextCap * 16);
      nextM.set(b.matrices);
      b.matrices = nextM;
      const nextC = new Float32Array(nextCap * 3);
      nextC.set(b.colors);
      b.colors = nextC;
      b.cap = nextCap;
    }
    const idx = b.count;
    mat.toArray(b.matrices, idx * 16);
    b.colors[idx * 3] = col.r;
    b.colors[idx * 3 + 1] = col.g;
    b.colors[idx * 3 + 2] = col.b;
    b.count++;
  };

  const grassBuckets: ChunkBucket[] = [];
  for (let i = 0; i < GRASS_GRID * GRASS_GRID; i++) {
    grassBuckets.push(createBucket(768));
  }

  let placed = 0;
  for (let attempt = 0; attempt < grassCount * 3 && placed < grassCount; attempt++) {
    const x = (rng() - 0.5) * 280;
    const z = (rng() - 0.5) * 280;

    // Natural clumping bias via low-frequency noise (organic dense patches + natural clearings)
    const clumpNoise = valueNoise2D(x * 0.08 + 11.3, z * 0.08 - 7.1);
    if (clumpNoise < 0.24 && rng() > 0.35) continue;

    const y = getTerrainHeight(x, z);
    if (
      y < CONFIG.LAKE_WATER_Y + 0.45 ||
      Math.hypot(x, z) < 12.2 ||
      Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < 25.5 ||
      Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < 27.5 ||
      Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 27.5 ||
      Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < VILLAGE_ZONE.radius + 1.5 ||
      Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ) < WATERFALL_ZONE.poolRadius + 4.5 ||
      Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z) < 11.5 ||
      Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z) < 11.5 ||
      Math.hypot(x - LANDMARK_ZONES.southGlade.x, z - LANDMARK_ZONES.southGlade.z) < 8.5 ||
      Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z) < 10.5 ||
      Math.hypot(x - LANDMARK_ZONES.neHighlandArch.x, z - LANDMARK_ZONES.neHighlandArch.z) < 8.5 ||
      Math.hypot(x - LANDMARK_ZONES.nwTimberMill.x, z - LANDMARK_ZONES.nwTimberMill.z) < 9.0 ||
      Math.hypot(x - LANDMARK_ZONES.swOrchardWell.x, z - LANDMARK_ZONES.swOrchardWell.z) < 9.0 ||
      Math.hypot(x - LANDMARK_ZONES.eastCrystalCavern.x, z - LANDMARK_ZONES.eastCrystalCavern.z) < 8.0 ||
      Math.hypot(x - LANDMARK_ZONES.southWaystone.x, z - LANDMARK_ZONES.southWaystone.z) < 7.5 ||
      getPathFactor(x, z) > 0.32 ||
      getTerrainSlope(x, z) > 0.65
    ) {
      continue;
    }

    // Align subtly to terrain slope + add generous organic random pitch/roll lean & full 360° yaw
    getTerrainNormal(x, z, slopeNormal);
    slopeNormal.lerp(upVec, 0.55).normalize();
    alignQuat.setFromUnitVectors(upVec, slopeNormal);

    randEuler.set(
      (rng() - 0.5) * 0.46, // organic random tilt X
      rng() * Math.PI * 2,  // full 360° random facing
      (rng() - 0.5) * 0.46, // organic random tilt Z
      'YXZ',
    );
    randQuat.setFromEuler(randEuler);

    dummy.position.set(x, y - 0.06, z);
    dummy.quaternion.copy(alignQuat).multiply(randQuat);

    // Rich height & width randomness (short sprouting tufts mixed with tall swaying meadow clumps)
    const widthScale = 0.72 + rng() * 0.78;
    const heightScale = 0.58 + Math.pow(rng(), 0.85) * 1.05;
    dummy.scale.set(widthScale, heightScale, widthScale * (0.85 + rng() * 0.3));
    dummy.updateMatrix();

    // Per-tuft organic color tint (cooler & deeper inside Whispering Forest)
    const baseTint = meadowTints[Math.floor(rng() * meadowTints.length)];
    tempColor.copy(baseTint);
    const distForest = Math.hypot(x + 55, z + 35);
    if (distForest < 42) {
      const fMask = 1.0 - Math.min(1, Math.max(0, (distForest - 16) / 26));
      tempColor.lerp(forestTint, fMask * 0.68);
    }
    // Subtle random lightness jitter
    tempColor.offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.07);

    const gx = Math.min(GRASS_GRID - 1, Math.max(0, Math.floor((x + GRASS_HALF) / GRASS_CELL)));
    const gz = Math.min(GRASS_GRID - 1, Math.max(0, Math.floor((z + GRASS_HALF) / GRASS_CELL)));
    pushToBucket(grassBuckets[gz * GRASS_GRID + gx], dummy.matrix, tempColor);

    placed++;
  }

  const tmpMat = new THREE.Matrix4();
  const tmpCol = new THREE.Color();
  for (let i = 0; i < grassBuckets.length; i++) {
    const b = grassBuckets[i];
    if (b.count === 0) continue;
    const chunkMesh = new THREE.InstancedMesh(tuftGeo, grassMat, b.count);
    for (let k = 0; k < b.count; k++) {
      tmpMat.fromArray(b.matrices, k * 16);
      chunkMesh.setMatrixAt(k, tmpMat);
      tmpCol.setRGB(b.colors[k * 3], b.colors[k * 3 + 1], b.colors[k * 3 + 2]);
      chunkMesh.setColorAt(k, tmpCol);
    }
    chunkMesh.instanceMatrix.needsUpdate = true;
    if (chunkMesh.instanceColor) chunkMesh.instanceColor.needsUpdate = true;
    chunkMesh.computeBoundingSphere();
    if (chunkMesh.boundingSphere) {
      // Pad for blade height & wind sway so edges never clip
      chunkMesh.boundingSphere.radius += 1.8;
    }
    chunkMesh.frustumCulled = true;
    chunkMesh.matrixAutoUpdate = false;
    chunkMesh.updateMatrix();
    scene.add(chunkMesh);
  }

  // Wildflowers (2x2 spatial frustum-culled chunks)
  const flowerCount = 950;
  const flowerGeo = new THREE.OctahedronGeometry(0.15, 0);
  const flowerMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const FLOWER_GRID = 2;
  const FLOWER_HALF = 136;
  const FLOWER_CELL = (FLOWER_HALF * 2) / FLOWER_GRID;
  const flowerBuckets: ChunkBucket[] = [];
  for (let i = 0; i < FLOWER_GRID * FLOWER_GRID; i++) {
    flowerBuckets.push(createBucket(300));
  }

  const palette = [
    new THREE.Color(0xf5d042),
    new THREE.Color(0xf1f5f9),
    new THREE.Color(0xf472b6),
    new THREE.Color(0x7dd3fc),
  ];

  let fPlaced = 0;
  for (let attempt = 0; attempt < flowerCount * 2 && fPlaced < flowerCount; attempt++) {
    const x = (rng() - 0.5) * 272;
    const z = (rng() - 0.5) * 272;
    const y = getTerrainHeight(x, z);
    if (
      y < CONFIG.LAKE_WATER_Y + 0.65 ||
      Math.hypot(x, z) < 13 ||
      Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < 27 ||
      Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < 28 ||
      Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 28 ||
      Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < VILLAGE_ZONE.radius + 1.5 ||
      Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ) < WATERFALL_ZONE.poolRadius + 6.5 ||
      Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z) < 11.5 ||
      Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z) < 11.5 ||
      Math.hypot(x - LANDMARK_ZONES.southGlade.x, z - LANDMARK_ZONES.southGlade.z) < 8.5 ||
      Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z) < 10.5 ||
      Math.hypot(x - LANDMARK_ZONES.neHighlandArch.x, z - LANDMARK_ZONES.neHighlandArch.z) < 8.5 ||
      Math.hypot(x - LANDMARK_ZONES.nwTimberMill.x, z - LANDMARK_ZONES.nwTimberMill.z) < 9.0 ||
      Math.hypot(x - LANDMARK_ZONES.swOrchardWell.x, z - LANDMARK_ZONES.swOrchardWell.z) < 9.0 ||
      Math.hypot(x - LANDMARK_ZONES.eastCrystalCavern.x, z - LANDMARK_ZONES.eastCrystalCavern.z) < 8.0 ||
      Math.hypot(x - LANDMARK_ZONES.southWaystone.x, z - LANDMARK_ZONES.southWaystone.z) < 7.5 ||
      getPathFactor(x, z) > 0.3
    ) {
      continue;
    }

    dummy.position.set(x, y + 0.26 + rng() * 0.14, z);
    dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    dummy.scale.setScalar(0.7 + rng() * 0.65);
    dummy.updateMatrix();
    const col = palette[Math.floor(rng() * palette.length)];

    const fx = Math.min(FLOWER_GRID - 1, Math.max(0, Math.floor((x + FLOWER_HALF) / FLOWER_CELL)));
    const fz = Math.min(FLOWER_GRID - 1, Math.max(0, Math.floor((z + FLOWER_HALF) / FLOWER_CELL)));
    pushToBucket(flowerBuckets[fz * FLOWER_GRID + fx], dummy.matrix, col);
    fPlaced++;
  }

  for (let i = 0; i < flowerBuckets.length; i++) {
    const b = flowerBuckets[i];
    if (b.count === 0) continue;
    const fChunk = new THREE.InstancedMesh(flowerGeo, flowerMat, b.count);
    for (let k = 0; k < b.count; k++) {
      tmpMat.fromArray(b.matrices, k * 16);
      fChunk.setMatrixAt(k, tmpMat);
      tmpCol.setRGB(b.colors[k * 3], b.colors[k * 3 + 1], b.colors[k * 3 + 2]);
      fChunk.setColorAt(k, tmpCol);
    }
    fChunk.instanceMatrix.needsUpdate = true;
    if (fChunk.instanceColor) fChunk.instanceColor.needsUpdate = true;
    fChunk.computeBoundingSphere();
    if (fChunk.boundingSphere) fChunk.boundingSphere.radius += 0.8;
    fChunk.frustumCulled = true;
    fChunk.matrixAutoUpdate = false;
    fChunk.updateMatrix();
    scene.add(fChunk);
  }

  return { grassMat };
}
