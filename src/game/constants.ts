import * as THREE from 'three';

export const CONFIG = {
  WORLD_SIZE: 320,
  WORLD_HALF: 160,
  TERRAIN_SEGMENTS: 184,
  LAKE_WATER_Y: -0.8,
  GRAVITY: -29.0,
  WALK_SPEED: 6.9,
  SPRINT_SPEED: 11.9,
  DASH_SPEED: 21.8,
  DASH_DURATION: 0.34,
  DASH_COOLDOWN: 0.85,
  IFRAME_DURATION: 0.38,
  SKILL_COOLDOWN: 5.0,
  JUMP_VELOCITY: 11.9,
  COYOTE_TIME: 0.12,
  PLAYER_RADIUS: 0.52,
  BASE_FOV: 52,
  DASH_FOV: 59,
  CAMERA_DEFAULT_DIST: 5.6,
  CAMERA_MIN_DIST: 3.8,
  CAMERA_MAX_DIST: 9.5,
  CAMERA_BOSS_DIST_BONUS: 1.6,
  CAMERA_DEFAULT_PITCH: 0.2,
  CAMERA_LOOK_Y: 1.35,
  MAX_PIXEL_RATIO: 1.5,
} as const;

export const SHRINE_ARENA = {
  x: 0,
  z: -82,
  plateauY: 12.0,
  radius: 26.0,
  bossMaxDist: 22.0,
  engageDist: 26.0,
  leashDist: 31.0,
} as const;

export const WATER_ARENA = {
  x: 82,
  z: 68,
  floorY: -0.35,
  waterY: 0.12,
  radius: 26.0,
  bossMaxDist: 22.0,
  engageDist: 26.0,
  leashDist: 31.0,
} as const;

export const ECLIPSE_ARENA = {
  x: -74,
  z: -62,
  floorY: 3.4,
  radius: 26.0,
  bossMaxDist: 22.0,
  engageDist: 25.0,
  leashDist: 31.0,
} as const;

export const VILLAGE_ZONE = {
  x: -56,
  z: 68,
  floorY: 1.55,
  radius: 42.0,
  squareRadius: 16.5,
} as const;

export const LANDMARK_ZONES = {
  neRuins: { x: 68, z: -56, radius: 18.5, floorY: 3.2 },
  eastCamp: { x: 88, z: 6, radius: 16.0, floorY: 2.1 },
  southGlade: { x: 16, z: 88, radius: 17.0, floorY: 1.45 },
  westStones: { x: -96, z: 8, radius: 16.5, floorY: 2.4 },
} as const;

export const BRIDGE = {
  startX: 23,
  startZ: 24,
  endX: 47,
  endZ: 36,
  width: 4.5,
  archHeight: 2.35,
  startY: 0,
  endY: 0,
};

export const PATH_POLYLINES: [number, number][][] = [
  [[0, 0], [0, -18], [0, -38], [0, -56]],
  [[0, 0], [-18, -11], [-36, -24], [-55, -42]],
  [[0, 0], [10, 10], [17, 17], [23, 24]],
  [[47, 36], [56, 44], [64, 52], [71, 58]],
  [[0, 0], [-12, 17], [-27, 35], [-42, 52], [-56, 68]],
  // Scenic trails leading to the new valley landmarks
  [[0, 0], [22, -14], [46, -34], [68, -56]],
  [[47, 36], [68, 22], [88, 6]],
  [[-12, 17], [4, 48], [16, 88]],
];

export const DAY_CYCLE_DURATION_SEC = 480; // 8 real minutes for a full natural Day -> Sunset -> Night -> Dawn cycle

export const ATMOSPHERE = {
  dawn: {
    zenith: new THREE.Color(0x28366e),
    horizon: new THREE.Color(0xf6ad8e),
    sunColor: new THREE.Color(0xffe1a8),
    fogColor: new THREE.Color(0xdba49b),
    hemiSky: new THREE.Color(0xfbc7a4),
    hemiGround: new THREE.Color(0x3a474f),
    dirColor: new THREE.Color(0xffc994),
    dirIntensity: 1.24,
    sunDir: new THREE.Vector3(0.76, 0.24, 0.6).normalize(),
    mtnNear: new THREE.Color(0x4b4a78),
    mtnFar: new THREE.Color(0x76648c),
  },
  day: {
    zenith: new THREE.Color(0x165cd4),
    horizon: new THREE.Color(0x88d4ff),
    sunColor: new THREE.Color(0xfff4cf),
    fogColor: new THREE.Color(0x8cd2fa),
    hemiSky: new THREE.Color(0x7dd3fc),
    hemiGround: new THREE.Color(0x3a7a34),
    dirColor: new THREE.Color(0xfff1c9),
    dirIntensity: 1.52,
    sunDir: new THREE.Vector3(0.55, 0.72, 0.42).normalize(),
    mtnNear: new THREE.Color(0x3f6c94),
    mtnFar: new THREE.Color(0x5c8eb8),
  },
  sunset: {
    zenith: new THREE.Color(0x2d1f5e),
    horizon: new THREE.Color(0xf4845f),
    sunColor: new THREE.Color(0xffd07a),
    fogColor: new THREE.Color(0xe58663),
    hemiSky: new THREE.Color(0xfba677),
    hemiGround: new THREE.Color(0x4b3048),
    dirColor: new THREE.Color(0xff9f52),
    dirIntensity: 1.48,
    sunDir: new THREE.Vector3(-0.72, 0.23, -0.65).normalize(),
    mtnNear: new THREE.Color(0x442f5e),
    mtnFar: new THREE.Color(0x6c4268),
  },
  night: {
    zenith: new THREE.Color(0x070d20),
    horizon: new THREE.Color(0x1b2e56),
    sunColor: new THREE.Color(0xdbeafe),
    fogColor: new THREE.Color(0x152546),
    hemiSky: new THREE.Color(0x5b7db8),
    hemiGround: new THREE.Color(0x18263b),
    dirColor: new THREE.Color(0xc4dcff),
    dirIntensity: 0.96,
    sunDir: new THREE.Vector3(-0.36, 0.68, -0.64).normalize(),
    mtnNear: new THREE.Color(0x182848),
    mtnFar: new THREE.Color(0x243b63),
  },
  eclipse: {
    zenith: new THREE.Color(0x110524),
    horizon: new THREE.Color(0x541b80),
    sunColor: new THREE.Color(0xf085ff),
    fogColor: new THREE.Color(0x311052),
    hemiSky: new THREE.Color(0xb35cff),
    hemiGround: new THREE.Color(0x1d0f36),
    dirColor: new THREE.Color(0xe2beff),
    dirIntensity: 1.32,
    sunDir: new THREE.Vector3(-0.4, 0.55, -0.65).normalize(),
    mtnNear: new THREE.Color(0x261242),
    mtnFar: new THREE.Color(0x3e1a63),
  },
  aurora: {
    zenith: new THREE.Color(0x1a1c54),
    horizon: new THREE.Color(0xf7a428),
    sunColor: new THREE.Color(0xfff49e),
    fogColor: new THREE.Color(0xe08046),
    hemiSky: new THREE.Color(0xffe98f),
    hemiGround: new THREE.Color(0x3e5c45),
    dirColor: new THREE.Color(0xfff29c),
    dirIntensity: 1.62,
    sunDir: new THREE.Vector3(0.3, 0.35, -0.85).normalize(),
    mtnNear: new THREE.Color(0x3d3670),
    mtnFar: new THREE.Color(0x6e4f85),
  },
};

export function createRNG(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, octaves = 3): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    val += amp * (valueNoise2D(x * freq, z * freq) * 2 - 1);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function distToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let t = 0;
  if (lenSq > 0.0001) {
    t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  }
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

export function getPathFactor(x: number, z: number): number {
  let minDistSq = 99999;
  for (let p = 0; p < PATH_POLYLINES.length; p++) {
    const pts = PATH_POLYLINES[p];
    for (let i = 0; i < pts.length - 1; i++) {
      const dSq = distToSegmentSq(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (dSq < minDistSq) minDistSq = dSq;
    }
  }
  return 1.0 - smoothstep(2.2, 4.4, Math.sqrt(minDistSq));
}

export function getTerrainHeight(x: number, z: number): number {
  let h =
    1.2 +
    fbm2D(x * 0.014, z * 0.014, 3) * 3.0 +
    fbm2D(x * 0.038, z * 0.038, 2) * 0.6;

  const distPlaza = Math.hypot(x, z);
  h = lerp(h, 0.8, 1.0 - smoothstep(13.0, 23.0, distPlaza));

  const distForest = Math.hypot(x + 55, z + 35);
  const forestMask = 1.0 - smoothstep(16, 44, distForest);
  h += forestMask * (1.5 + fbm2D(x * 0.04, z * 0.04, 2) * 1.1);

  const dLobeA = Math.hypot((x - 31) / 16, (z - 42) / 13);
  const dLobeB = Math.hypot((x - 39) / 16, (z - 18) / 13);
  const dChannel = Math.hypot((x - 35) / 10, (z - 30) / 13);
  const lakeCarve = Math.max(
    1.0 - smoothstep(0.45, 1.08, dLobeA),
    1.0 - smoothstep(0.45, 1.08, dLobeB),
    1.0 - smoothstep(0.42, 1.05, dChannel),
  );
  h -= lakeCarve * 5.0;

  const startPad = 1.0 - smoothstep(2.8, 7.2, Math.hypot(x - BRIDGE.startX, z - BRIDGE.startZ));
  const endPad = 1.0 - smoothstep(2.8, 7.2, Math.hypot(x - BRIDGE.endX, z - BRIDGE.endZ));
  if (startPad > 0.01) h = lerp(h, 0.2, startPad);
  if (endPad > 0.01) h = lerp(h, 0.2, endPad);

  const distShrine = Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z);
  const mountainBase = 1.0 - smoothstep(26.0, 52.0, distShrine);
  const plateauFlat = 1.0 - smoothstep(23.5, 29.0, distShrine);
  h = lerp(h, SHRINE_ARENA.plateauY, mountainBase * 0.85);
  h = lerp(h, SHRINE_ARENA.plateauY, plateauFlat);

  if (z < -12 && z > -59 && Math.abs(x) < 12) {
    const rampWidthMask = 1.0 - smoothstep(4.2, 10.5, Math.abs(x));
    const tRamp = smoothstep(-14, -56, z);
    h = lerp(h, lerp(0.8, SHRINE_ARENA.plateauY, tRamp), rampWidthMask * 0.92);
  }

  const distWater = Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z);
  const basinMask = 1.0 - smoothstep(22.5, 31.0, distWater);
  h = lerp(h, WATER_ARENA.floorY, basinMask);

  const distEclipse = Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z);
  const eclipseMask = 1.0 - smoothstep(22.5, 31.5, distEclipse);
  h = lerp(h, ECLIPSE_ARENA.floorY, eclipseMask);

  const distVillage = Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z);
  const villageMask = 1.0 - smoothstep(37.0, 50.0, distVillage);
  h = lerp(h, VILLAGE_ZONE.floorY, villageMask);

  // Gently level the 4 scenic valley landmark clearings so structures sit flush with zero floating
  const distNeRuins = Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z);
  h = lerp(h, LANDMARK_ZONES.neRuins.floorY, 1.0 - smoothstep(13.0, 22.0, distNeRuins));

  const distEastCamp = Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z);
  h = lerp(h, LANDMARK_ZONES.eastCamp.floorY, 1.0 - smoothstep(11.0, 19.0, distEastCamp));

  const distSouthGlade = Math.hypot(x - LANDMARK_ZONES.southGlade.x, z - LANDMARK_ZONES.southGlade.z);
  h = lerp(h, LANDMARK_ZONES.southGlade.floorY, 1.0 - smoothstep(12.0, 20.0, distSouthGlade));

  const distWestStones = Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z);
  h = lerp(h, LANDMARK_ZONES.westStones.floorY, 1.0 - smoothstep(12.0, 20.0, distWestStones));

  const dApproach = Math.sqrt(distToSegmentSq(x, z, 47, 36, 65, 53));
  const approachMask = 1.0 - smoothstep(4.0, 9.5, dApproach);
  if (approachMask > 0.01 && distWater > 24) {
    h = lerp(h, 0.45, approachMask * 0.75);
  }

  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const ridgeFactor = smoothstep(140, 160, edgeDist);
  h += ridgeFactor * ridgeFactor * 18.0;

  return h;
}

BRIDGE.startY = getTerrainHeight(BRIDGE.startX, BRIDGE.startZ) + 0.08;
BRIDGE.endY = getTerrainHeight(BRIDGE.endX, BRIDGE.endZ) + 0.08;

export function getTerrainSlope(x: number, z: number): number {
  const eps = 1.0;
  const hx = getTerrainHeight(x + eps, z) - getTerrainHeight(x - eps, z);
  const hz = getTerrainHeight(x, z + eps) - getTerrainHeight(x, z - eps);
  return Math.hypot(hx, hz) / (2 * eps);
}

export function getTerrainNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.8;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return target.set(hL - hR, 2 * eps, hD - hU).normalize();
}

export function getBridgeHeight(x: number, z: number): number | null {
  const dx = BRIDGE.endX - BRIDGE.startX;
  const dz = BRIDGE.endZ - BRIDGE.startZ;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const rx = x - BRIDGE.startX;
  const rz = z - BRIDGE.startZ;
  const along = rx * ux + rz * uz;
  const across = -rx * uz + rz * ux;
  if (along >= -1.2 && along <= len + 1.2 && Math.abs(across) <= BRIDGE.width * 0.54) {
    const t = clamp(along / len, 0, 1);
    return lerp(BRIDGE.startY, BRIDGE.endY, t) + Math.sin(t * Math.PI) * BRIDGE.archHeight;
  }
  return null;
}

export function getWalkableHeight(x: number, z: number): number {
  const terrainH = getTerrainHeight(x, z);
  const bridgeH = getBridgeHeight(x, z);
  return bridgeH !== null ? Math.max(terrainH, bridgeH) : terrainH;
}

export function isInWaterSanctum(x: number, z: number): boolean {
  return Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < WATER_ARENA.radius + 0.5;
}

export function getSurfaceType(x: number, z: number): 'wood' | 'water' | 'stone' | 'dirt' | 'grass' {
  if (getBridgeHeight(x, z) !== null) return 'wood';
  if (isInWaterSanctum(x, z)) return 'water';
  if (Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < SHRINE_ARENA.radius + 1.0) return 'stone';
  if (Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < ECLIPSE_ARENA.radius + 1.0) return 'stone';
  const y = getTerrainHeight(x, z);
  if (y < CONFIG.LAKE_WATER_Y + 0.15) return 'water';
  if (Math.hypot(x, z) < 12.0) return 'stone';
  if (Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < VILLAGE_ZONE.squareRadius) return 'stone';
  if (getPathFactor(x, z) > 0.45) return 'dirt';
  return 'grass';
}

export function createToonGradientMap(): THREE.DataTexture {
  const data = new Uint8Array([
    108, 108, 108, 255,
    166, 166, 166, 255,
    220, 220, 220, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createToonMat(hex: number, gradientMap: THREE.DataTexture): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color: hex, gradientMap });
}
