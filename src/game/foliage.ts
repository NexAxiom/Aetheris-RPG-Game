import * as THREE from 'three';
import {
  CONFIG,
  ECLIPSE_ARENA,
  LANDMARK_ZONES,
  SAMURAI_CAMP_ZONE,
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

/**
 * Builds a slender gently arched 3D wildflower stem with two sculpted basal leaves.
 */
function create3DFlowerStemGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const swayHeights: number[] = [];
  const shades: number[] = [];
  const indices: number[] = [];
  let vOff = 0;

  // Slender 3-sided curved stem from ground (y=0) to bloom head (y=0.56, slight lean x=0.04)
  const segs = 4;
  const rBase = 0.022;
  const rTop = 0.012;
  const height = 0.56;
  const leanX = 0.04;

  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const y = height * t;
    const cx = leanX * t * t;
    const r = rBase + (rTop - rBase) * t;
    const shade = 0.78 + t * 0.24;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      positions.push(cx + Math.cos(a) * r, y, Math.sin(a) * r);
      swayHeights.push(t);
      shades.push(shade);
    }
  }
  for (let s = 0; s < segs; s++) {
    const row0 = vOff + s * 3;
    const row1 = vOff + (s + 1) * 3;
    for (let k = 0; k < 3; k++) {
      const kn = (k + 1) % 3;
      indices.push(row0 + k, row0 + kn, row1 + k);
      indices.push(row0 + kn, row1 + kn, row1 + k);
    }
  }
  vOff += (segs + 1) * 3;

  // Two sculpted pointed anime basal leaves fanning gracefully from lower stem
  const leaves = [
    { angle: 0.45, startY: 0.09, len: 0.22, lift: 0.12, width: 0.055 },
    { angle: 3.55, startY: 0.16, len: 0.19, lift: 0.11, width: 0.05 },
  ];
  for (const lf of leaves) {
    const dx = Math.cos(lf.angle);
    const dz = Math.sin(lf.angle);
    const rx = -dz;
    const rz = dx;
    const baseT = lf.startY / height;
    const midT = (lf.startY + lf.lift * 0.65) / height;
    const tipT = (lf.startY + lf.lift * 0.85) / height;

    // 4-vertex cupped pointed leaf (base, left-mid, right-mid, arched tip)
    positions.push(
      dx * 0.015, lf.startY, dz * 0.015,
      dx * (lf.len * 0.52) - rx * lf.width, lf.startY + lf.lift * 0.72, dz * (lf.len * 0.52) - rz * lf.width,
      dx * (lf.len * 0.52) + rx * lf.width, lf.startY + lf.lift * 0.72, dz * (lf.len * 0.52) + rz * lf.width,
      dx * lf.len, lf.startY + lf.lift * 0.48, dz * lf.len,
    );
    swayHeights.push(baseT, midT, midT, tipT);
    shades.push(0.84, 1.0, 0.96, 1.08);
    indices.push(vOff, vOff + 1, vOff + 2, vOff + 1, vOff + 3, vOff + 2);
    vOff += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aSwayHeight', new THREE.Float32BufferAttribute(swayHeights, 1));
  geo.setAttribute('aShade', new THREE.Float32BufferAttribute(shades, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sculpted 3D 5-petal cupped wildflower blossom + raised golden pollen bud.
 * Uses aPartFlag (0 = petal tinted by instanceColor, 1 = sunlit golden pollen center).
 */
function create3DFlowerBloomGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const swayHeights: number[] = [];
  const partFlags: number[] = [];
  const shades: number[] = [];
  const indices: number[] = [];
  let vOff = 0;

  const headX = 0.04;
  const headY = 0.56;
  const headZ = 0.0;
  // Slight charming tilt so 3D petals face slightly toward sky & viewer
  const tiltCos = Math.cos(0.22);
  const tiltSin = Math.sin(0.22);

  const pushHeadVert = (lx: number, ly: number, lz: number, partFlag: number, shade: number) => {
    const rx = lx * tiltCos - ly * tiltSin;
    const ry = lx * tiltSin + ly * tiltCos;
    positions.push(headX + rx, headY + ry, headZ + lz);
    swayHeights.push(1.0);
    partFlags.push(partFlag);
    shades.push(shade);
  };

  // 5 sculpted cupped 3D petals radiating around the blossom core
  const petalCount = 5;
  const petalLen = 0.165;
  const petalW = 0.068;
  for (let p = 0; p < petalCount; p++) {
    const a = (p / petalCount) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const rx = -dz;
    const rz = dx;

    // Base near pollen center
    pushHeadVert(dx * 0.022, 0.0, dz * 0.022, 0.0, 0.86);
    // Left & right mid-cup (gently cupped upward)
    pushHeadVert(dx * (petalLen * 0.56) - rx * petalW, 0.036, dz * (petalLen * 0.56) - rz * petalW, 0.0, 1.0);
    pushHeadVert(dx * (petalLen * 0.56) + rx * petalW, 0.036, dz * (petalLen * 0.56) + rz * petalW, 0.0, 0.97);
    // Graceful outer petal tip (subtle upward anime curve)
    pushHeadVert(dx * petalLen, 0.056, dz * petalLen, 0.0, 1.08);

    indices.push(vOff, vOff + 1, vOff + 2, vOff + 1, vOff + 3, vOff + 2);
    vOff += 4;
  }

  // Raised 6-sided sunlit golden pollen center dome
  const centerIdx = vOff;
  pushHeadVert(0, 0.062, 0, 1.0, 1.12);
  vOff += 1;

  const rimCount = 6;
  const rimR = 0.048;
  for (let k = 0; k < rimCount; k++) {
    const a = (k / rimCount) * Math.PI * 2;
    pushHeadVert(Math.cos(a) * rimR, 0.014, Math.sin(a) * rimR, 1.0, 0.9);
  }
  for (let k = 0; k < rimCount; k++) {
    const kn = (k + 1) % rimCount;
    indices.push(centerIdx, vOff + kn, vOff + k);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aSwayHeight', new THREE.Float32BufferAttribute(swayHeights, 1));
  geo.setAttribute('aPartFlag', new THREE.Float32BufferAttribute(partFlags, 1));
  geo.setAttribute('aShade', new THREE.Float32BufferAttribute(shades, 1));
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
  // Shared time uniform so 3D wildflowers sway in perfect breeze sync with the grass
  const sharedTimeUniform = { value: 0 };

  const grassMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: sharedTimeUniform,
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
      Math.hypot(x - SAMURAI_CAMP_ZONE.x, z - SAMURAI_CAMP_ZONE.z) < 13.8 ||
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

  // =========================================================================
  // SCULPTED 3D WILDFLOWERS IN TASTEFUL NATURAL MEADOW CLUSTERS (NO SPAM)
  // =========================================================================
  const flowerStemGeo = create3DFlowerStemGeo();
  const flowerBloomGeo = create3DFlowerBloomGeo();

  const flowerStemMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: sharedTimeUniform,
      uStemBase: { value: new THREE.Color(0x2f8a36) },
      uStemTop: { value: new THREE.Color(0x6fd950) },
    },
    vertexShader: `
      attribute float aSwayHeight;
      attribute float aShade;
      uniform float uTime;
      varying float vH;
      varying float vShade;

      void main() {
        vH = aSwayHeight;
        vShade = aShade;
        vec4 worldBase = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 worldInst = instanceMatrix * vec4(position, 1.0);

        float phase = fract(sin(dot(worldBase.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        float gust = sin(worldBase.x * 0.075 + worldBase.z * 0.055 - uTime * 1.95) * 0.5 + 0.5;
        float swayX = sin(worldBase.x * 0.16 + worldBase.z * 0.11 + uTime * 2.25 + phase) * (0.09 + gust * 0.14);
        float swayZ = cos(worldBase.x * 0.12 - worldBase.z * 0.15 + uTime * 1.9 + phase * 0.7) * (0.06 + gust * 0.09);

        float bend = vH * vH;
        worldInst.x += swayX * bend;
        worldInst.z += swayZ * bend;
        worldInst.y -= (abs(swayX) + abs(swayZ)) * 0.08 * bend;

        gl_Position = projectionMatrix * viewMatrix * worldInst;
      }
    `,
    fragmentShader: `
      uniform vec3 uStemBase;
      uniform vec3 uStemTop;
      varying float vH;
      varying float vShade;

      void main() {
        vec3 col = mix(uStemBase, uStemTop, smoothstep(0.05, 0.95, vH)) * vShade;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const flowerBloomMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: sharedTimeUniform,
      uPollenColor: { value: new THREE.Color(0xffd84d) },
      uSunGlow: { value: new THREE.Color(0xfff6d4) },
    },
    vertexShader: `
      attribute float aSwayHeight;
      attribute float aPartFlag;
      attribute float aShade;
      uniform float uTime;
      varying float vPartFlag;
      varying float vShade;
      varying vec3 vInstColor;

      void main() {
        vPartFlag = aPartFlag;
        vShade = aShade;
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(1.0);
        #endif

        vec4 worldBase = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 worldInst = instanceMatrix * vec4(position, 1.0);

        float phase = fract(sin(dot(worldBase.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        float gust = sin(worldBase.x * 0.075 + worldBase.z * 0.055 - uTime * 1.95) * 0.5 + 0.5;
        float swayX = sin(worldBase.x * 0.16 + worldBase.z * 0.11 + uTime * 2.25 + phase) * (0.09 + gust * 0.14);
        float swayZ = cos(worldBase.x * 0.12 - worldBase.z * 0.15 + uTime * 1.9 + phase * 0.7) * (0.06 + gust * 0.09);

        float bend = aSwayHeight * aSwayHeight;
        worldInst.x += swayX * bend;
        worldInst.z += swayZ * bend;
        worldInst.y -= (abs(swayX) + abs(swayZ)) * 0.08 * bend;

        gl_Position = projectionMatrix * viewMatrix * worldInst;
      }
    `,
    fragmentShader: `
      uniform vec3 uPollenColor;
      uniform vec3 uSunGlow;
      varying float vPartFlag;
      varying float vShade;
      varying vec3 vInstColor;

      void main() {
        vec3 baseCol = mix(vInstColor, uPollenColor, step(0.5, vPartFlag));
        vec3 col = baseCol * vShade + uSunGlow * 0.07;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  // Vibrant anime wildflower harmonies (each natural patch uses 1-2 paired colors)
  const flowerThemes: [THREE.Color, THREE.Color][] = [
    [new THREE.Color(0xfffdf2), new THREE.Color(0xffe14d)], // Sunlit daisy white & buttercup gold
    [new THREE.Color(0x70ceff), new THREE.Color(0xf7fbff)], // Sky forget-me-not & ivory
    [new THREE.Color(0xff92c8), new THREE.Color(0xffe4ee)], // Soft meadow rose & cream blush
    [new THREE.Color(0xc89eff), new THREE.Color(0x9bd7ff)], // Meadow lavender & azure
    [new THREE.Color(0xffd24a), new THREE.Color(0xff9478)], // Sun-marigold & warm coral
  ];

  // Hand-curated scenic meadow glade anchors across the 320x320 valley (tasteful pockets, never spammed)
  const curatedGlades: { x: number; z: number; radius: number; count: number; theme: number }[] = [
    // Around Solace Haven outskirts & sunny hillside clearings
    { x: VILLAGE_ZONE.x + 28, z: VILLAGE_ZONE.z - 8, radius: 3.4, count: 12, theme: 0 },
    { x: VILLAGE_ZONE.x - 16, z: VILLAGE_ZONE.z + 24, radius: 3.2, count: 11, theme: 2 },
    { x: VILLAGE_ZONE.x + 22, z: VILLAGE_ZONE.z + 26, radius: 3.0, count: 10, theme: 4 },
    { x: VILLAGE_ZONE.x - 28, z: VILLAGE_ZONE.z - 14, radius: 3.2, count: 11, theme: 1 },
    // Central Aether Meadow clearings (a short walk from the Monolith plaza)
    { x: 18, z: -18, radius: 3.4, count: 13, theme: 0 },
    { x: -20, z: -22, radius: 3.2, count: 12, theme: 1 },
    { x: -24, z: 14, radius: 3.0, count: 11, theme: 3 },
    { x: 16, z: 24, radius: 3.2, count: 11, theme: 2 },
    { x: 32, z: -6, radius: 2.9, count: 10, theme: 4 },
    { x: -12, z: 36, radius: 3.1, count: 10, theme: 0 },
    // Scenic lakeside & gentle trailside banks
    { x: 42, z: 16, radius: 3.0, count: 10, theme: 1 },
    { x: 64, z: -12, radius: 3.2, count: 11, theme: 0 },
    { x: 52, z: -38, radius: 3.4, count: 12, theme: 2 },
    { x: 26, z: -56, radius: 3.1, count: 10, theme: 3 },
    { x: -34, z: -48, radius: 3.2, count: 11, theme: 0 },
    { x: -58, z: -14, radius: 3.0, count: 10, theme: 1 },
    { x: -46, z: 32, radius: 3.4, count: 12, theme: 4 },
    { x: -28, z: 62, radius: 3.2, count: 11, theme: 2 },
    // Outer highland meadows & Waterfall Sanctuary overlook
    { x: 14, z: 68, radius: 3.2, count: 11, theme: 1 },
    { x: 46, z: 88, radius: 3.4, count: 12, theme: 0 },
    { x: 84, z: 86, radius: 3.0, count: 10, theme: 1 },
    { x: 96, z: 36, radius: 3.2, count: 11, theme: 3 },
    { x: 92, z: -34, radius: 3.1, count: 10, theme: 4 },
    { x: 78, z: -78, radius: 3.2, count: 11, theme: 2 },
    { x: -64, z: -66, radius: 3.2, count: 10, theme: 3 },
    { x: -84, z: -20, radius: 3.4, count: 11, theme: 0 },
    { x: -82, z: 46, radius: 3.2, count: 11, theme: 2 },
    { x: 4, z: -84, radius: 3.0, count: 10, theme: 0 },
  ];

  const isValidFlowerSpot = (x: number, z: number): boolean => {
    const y = getTerrainHeight(x, z);
    return !(
      y < CONFIG.LAKE_WATER_Y + 0.65 ||
      Math.hypot(x, z) < 13.5 ||
      Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < 27.5 ||
      Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < 28.5 ||
      Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 28.5 ||
      Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < VILLAGE_ZONE.radius + 2.0 ||
      Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ) < WATERFALL_ZONE.poolRadius + 6.5 ||
      Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z) < 12.0 ||
      Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z) < 12.0 ||
      Math.hypot(x - LANDMARK_ZONES.southGlade.x, z - LANDMARK_ZONES.southGlade.z) < 9.0 ||
      Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z) < 11.0 ||
      Math.hypot(x - LANDMARK_ZONES.neHighlandArch.x, z - LANDMARK_ZONES.neHighlandArch.z) < 9.0 ||
      Math.hypot(x - LANDMARK_ZONES.nwTimberMill.x, z - LANDMARK_ZONES.nwTimberMill.z) < 9.5 ||
      Math.hypot(x - LANDMARK_ZONES.swOrchardWell.x, z - LANDMARK_ZONES.swOrchardWell.z) < 9.5 ||
      Math.hypot(x - LANDMARK_ZONES.eastCrystalCavern.x, z - LANDMARK_ZONES.eastCrystalCavern.z) < 8.5 ||
      Math.hypot(x - LANDMARK_ZONES.southWaystone.x, z - LANDMARK_ZONES.southWaystone.z) < 8.0 ||
      Math.hypot(x - SAMURAI_CAMP_ZONE.x, z - SAMURAI_CAMP_ZONE.z) < 14.5 ||
      getPathFactor(x, z) > 0.28 ||
      getTerrainSlope(x, z) > 0.55
    );
  };

  const FLOWER_GRID = 2;
  const FLOWER_HALF = 138;
  const FLOWER_CELL = (FLOWER_HALF * 2) / FLOWER_GRID;
  const flowerBuckets: ChunkBucket[] = [];
  for (let i = 0; i < FLOWER_GRID * FLOWER_GRID; i++) {
    flowerBuckets.push(createBucket(128));
  }

  for (let gIdx = 0; gIdx < curatedGlades.length; gIdx++) {
    const glade = curatedGlades[gIdx];
    const [primaryCol, accentCol] = flowerThemes[glade.theme % flowerThemes.length];
    let placedInGlade = 0;

    for (let attempt = 0; attempt < glade.count * 4 && placedInGlade < glade.count; attempt++) {
      // Natural cluster distribution: denser near center, organic wisps toward outer edge
      const ang = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.7) * glade.radius;
      const x = glade.x + Math.cos(ang) * dist;
      const z = glade.z + Math.sin(ang) * dist;
      if (!isValidFlowerSpot(x, z)) continue;

      const y = getTerrainHeight(x, z);
      getTerrainNormal(x, z, slopeNormal);
      slopeNormal.lerp(upVec, 0.72).normalize();
      alignQuat.setFromUnitVectors(upVec, slopeNormal);

      randEuler.set(
        (rng() - 0.5) * 0.24,
        rng() * Math.PI * 2,
        (rng() - 0.5) * 0.24,
        'YXZ',
      );
      randQuat.setFromEuler(randEuler);

      dummy.position.set(x, y - 0.03, z);
      dummy.quaternion.copy(alignQuat).multiply(randQuat);
      const s = 0.85 + rng() * 0.52;
      dummy.scale.set(s, s * (0.88 + rng() * 0.28), s);
      dummy.updateMatrix();

      // 68% primary color + 32% paired accent color with tiny natural hue/lightness variation
      tempColor.copy(rng() < 0.68 ? primaryCol : accentCol);
      tempColor.offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.04);

      const fx = Math.min(FLOWER_GRID - 1, Math.max(0, Math.floor((x + FLOWER_HALF) / FLOWER_CELL)));
      const fz = Math.min(FLOWER_GRID - 1, Math.max(0, Math.floor((z + FLOWER_HALF) / FLOWER_CELL)));
      pushToBucket(flowerBuckets[fz * FLOWER_GRID + fx], dummy.matrix, tempColor);
      placedInGlade++;
    }
  }

  for (let i = 0; i < flowerBuckets.length; i++) {
    const b = flowerBuckets[i];
    if (b.count === 0) continue;

    const stemChunk = new THREE.InstancedMesh(flowerStemGeo, flowerStemMat, b.count);
    const bloomChunk = new THREE.InstancedMesh(flowerBloomGeo, flowerBloomMat, b.count);
    for (let k = 0; k < b.count; k++) {
      tmpMat.fromArray(b.matrices, k * 16);
      stemChunk.setMatrixAt(k, tmpMat);
      bloomChunk.setMatrixAt(k, tmpMat);
      tmpCol.setRGB(b.colors[k * 3], b.colors[k * 3 + 1], b.colors[k * 3 + 2]);
      bloomChunk.setColorAt(k, tmpCol);
    }

    stemChunk.instanceMatrix.needsUpdate = true;
    bloomChunk.instanceMatrix.needsUpdate = true;
    if (bloomChunk.instanceColor) bloomChunk.instanceColor.needsUpdate = true;

    for (const im of [stemChunk, bloomChunk]) {
      im.computeBoundingSphere();
      if (im.boundingSphere) im.boundingSphere.radius += 1.2;
      im.frustumCulled = true;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      scene.add(im);
    }
  }

  return { grassMat };
}
