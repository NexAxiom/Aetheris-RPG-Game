import * as THREE from 'three';

export const CONFIG = {
  WORLD_SIZE: 320,
  WORLD_HALF: 160,
  TERRAIN_SEGMENTS: 184,
  LAKE_WATER_Y: -0.8,
  GRAVITY: -29.0,
  NORMAL_WALK_SPEED: 4.1,
  WALK_SPEED: 8.3,
  SPRINT_SPEED: 12.6,
  DASH_SPEED: 22.0,
  DASH_DURATION: 0.36,
  DASH_COOLDOWN: 0.85,
  IFRAME_DURATION: 0.38,
  STAMINA_DASH_COST: 18,
  STAMINA_SPRINT_DRAIN: 19,
  STAMINA_REGEN_RATE: 26,
  STAMINA_REGEN_DELAY: 0.3,
  SKILL_COOLDOWN: 5.0,
  JUMP_VELOCITY: 11.9,
  COYOTE_TIME: 0.12,
  PLAYER_RADIUS: 0.52,
  BASE_FOV: 52,
  SPRINT_FOV: 55.2,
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

export const WATERFALL_ZONE = {
  x: 116,
  z: 106,
  poolX: 115,
  poolZ: 105,
  cliffX: 132,
  cliffZ: 120,
  poolRadius: 14.5,
  sanctuaryRadius: 29.0,
  floorY: -0.28,
  waterY: 0.22,
} as const;

export const LANDMARK_ZONES = {
  neRuins: { x: 68, z: -56, radius: 18.5, floorY: 3.2 },
  eastCamp: { x: 88, z: 6, radius: 16.0, floorY: 2.1 },
  southGlade: { x: 16, z: 88, radius: 17.0, floorY: 1.45 },
  westStones: { x: -96, z: 8, radius: 16.5, floorY: 2.4 },
  neHighlandArch: { x: 110, z: -102, radius: 15.0, floorY: 3.6 },
  nwTimberMill: { x: -42, z: -112, radius: 15.0, floorY: 3.1 },
  swOrchardWell: { x: -116, z: 112, radius: 15.0, floorY: 1.85 },
  eastCrystalCavern: { x: 126, z: -30, radius: 14.0, floorY: 2.8 },
  southWaystone: { x: 60, z: 114, radius: 12.0, floorY: 1.45 },
} as const;

export const SAMURAI_CAMP_ZONE = {
  x: 60,
  z: -12,
  floorY: 2.35,
  radius: 18.5,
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
  // Scenic trails leading to the valley landmarks & Emerald Waterfall Sanctuary
  [[0, 0], [22, -14], [46, -34], [68, -56]],
  [[47, 36], [68, 22], [88, 6]],
  [[-12, 17], [4, 48], [16, 88]],
  [[16, 88], [38, 104], [60, 114], [86, 112], [103, 101]],
  [[68, -56], [90, -79], [110, -102]],
  [[88, 6], [108, -12], [126, -30]],
  [[-86, 86], [-102, 100], [-116, 112]],
  // Scenic dirt turnoff branching off the Starlight road and stopping cleanly at the Ronin Camp entrance
  [[28, -19], [39, -16], [48, -13]],
];

export const DAY_CYCLE_DURATION_SEC = 1320; // 22 real minutes for a relaxed, natural Day -> Sunset -> Night -> Dawn cycle

export const ATMOSPHERE = {
  dawn: {
    zenith: new THREE.Color(0x283a78),
    midSky: new THREE.Color(0x7c689d),
    horizon: new THREE.Color(0xffb596),
    sunColor: new THREE.Color(0xffe0a3),
    cloudLit: new THREE.Color(0xffdcc0),
    cloudShadow: new THREE.Color(0x6b5f8c),
    antiSolar: new THREE.Color(0xc88db0),
    fogColor: new THREE.Color(0xdda59a),
    hemiSky: new THREE.Color(0xfbc7a4),
    hemiGround: new THREE.Color(0x3a474f),
    dirColor: new THREE.Color(0xffc994),
    dirIntensity: 1.28,
    sunDir: new THREE.Vector3(0.84, 0.21, 0.50).normalize(),
    mtnNear: new THREE.Color(0x4b4a78),
    mtnFar: new THREE.Color(0x7f688f),
  },
  day: {
    zenith: new THREE.Color(0x165cd4),
    midSky: new THREE.Color(0x4397ee),
    horizon: new THREE.Color(0x9bdcff),
    sunColor: new THREE.Color(0xfff4cf),
    cloudLit: new THREE.Color(0xffffff),
    cloudShadow: new THREE.Color(0x88b4e3),
    antiSolar: new THREE.Color(0x8ec8f8),
    fogColor: new THREE.Color(0x8cd2fa),
    hemiSky: new THREE.Color(0x7dd3fc),
    hemiGround: new THREE.Color(0x3a7a34),
    dirColor: new THREE.Color(0xfff1c9),
    dirIntensity: 1.54,
    sunDir: new THREE.Vector3(0.55, 0.72, 0.42).normalize(),
    mtnNear: new THREE.Color(0x3f6c94),
    mtnFar: new THREE.Color(0x5c8eb8),
  },
  sunset: {
    zenith: new THREE.Color(0x281e5c),
    midSky: new THREE.Color(0x9d4e77),
    horizon: new THREE.Color(0xff8e58),
    sunColor: new THREE.Color(0xffcb6e),
    cloudLit: new THREE.Color(0xffca8a),
    cloudShadow: new THREE.Color(0x573a69),
    antiSolar: new THREE.Color(0x7b5e99),
    fogColor: new THREE.Color(0xe68964),
    hemiSky: new THREE.Color(0xfba677),
    hemiGround: new THREE.Color(0x4b3048),
    dirColor: new THREE.Color(0xff9f52),
    dirIntensity: 1.52,
    sunDir: new THREE.Vector3(-0.82, 0.19, -0.54).normalize(),
    mtnNear: new THREE.Color(0x442f5e),
    mtnFar: new THREE.Color(0x73446a),
  },
  night: {
    zenith: new THREE.Color(0x060b1d),
    midSky: new THREE.Color(0x101f44),
    horizon: new THREE.Color(0x1f3664),
    sunColor: new THREE.Color(0xdbeafe),
    cloudLit: new THREE.Color(0x466294),
    cloudShadow: new THREE.Color(0x0c162e),
    antiSolar: new THREE.Color(0x1a2c54),
    fogColor: new THREE.Color(0x152546),
    hemiSky: new THREE.Color(0x5b7db8),
    hemiGround: new THREE.Color(0x18263b),
    dirColor: new THREE.Color(0xc4dcff),
    dirIntensity: 0.98,
    sunDir: new THREE.Vector3(-0.36, 0.64, -0.68).normalize(),
    mtnNear: new THREE.Color(0x182848),
    mtnFar: new THREE.Color(0x243b63),
  },
  eclipse: {
    zenith: new THREE.Color(0x110524),
    midSky: new THREE.Color(0x321059),
    horizon: new THREE.Color(0x63208f),
    sunColor: new THREE.Color(0xf085ff),
    cloudLit: new THREE.Color(0x8838b5),
    cloudShadow: new THREE.Color(0x18092d),
    antiSolar: new THREE.Color(0x2b0d4c),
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
    zenith: new THREE.Color(0x13204a),
    midSky: new THREE.Color(0x2c4b78),
    horizon: new THREE.Color(0xf7a428),
    sunColor: new THREE.Color(0xfff49e),
    cloudLit: new THREE.Color(0xfff0b3),
    cloudShadow: new THREE.Color(0x294466),
    antiSolar: new THREE.Color(0x3f7b78),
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

  // Level additional scenic landmark clearings across outer valley zones
  const distNeArch = Math.hypot(x - LANDMARK_ZONES.neHighlandArch.x, z - LANDMARK_ZONES.neHighlandArch.z);
  h = lerp(h, LANDMARK_ZONES.neHighlandArch.floorY, 1.0 - smoothstep(10.0, 18.5, distNeArch));

  const distNwMill = Math.hypot(x - LANDMARK_ZONES.nwTimberMill.x, z - LANDMARK_ZONES.nwTimberMill.z);
  h = lerp(h, LANDMARK_ZONES.nwTimberMill.floorY, 1.0 - smoothstep(10.5, 18.5, distNwMill));

  const distSwWell = Math.hypot(x - LANDMARK_ZONES.swOrchardWell.x, z - LANDMARK_ZONES.swOrchardWell.z);
  h = lerp(h, LANDMARK_ZONES.swOrchardWell.floorY, 1.0 - smoothstep(10.5, 18.5, distSwWell));

  const distEastCavern = Math.hypot(
    x - LANDMARK_ZONES.eastCrystalCavern.x,
    z - LANDMARK_ZONES.eastCrystalCavern.z,
  );
  h = lerp(h, LANDMARK_ZONES.eastCrystalCavern.floorY, 1.0 - smoothstep(9.5, 17.5, distEastCavern));

  const distSouthWaystone = Math.hypot(
    x - LANDMARK_ZONES.southWaystone.x,
    z - LANDMARK_ZONES.southWaystone.z,
  );
  h = lerp(h, LANDMARK_ZONES.southWaystone.floorY, 1.0 - smoothstep(8.5, 16.0, distSouthWaystone));

  // Level the Samurai Encampment clearing so the shelter, banners, and patrol paths sit flush
  const distSamuraiCamp = Math.hypot(x - SAMURAI_CAMP_ZONE.x, z - SAMURAI_CAMP_ZONE.z);
  h = lerp(h, SAMURAI_CAMP_ZONE.floorY, 1.0 - smoothstep(13.0, 22.0, distSamuraiCamp));

  // Emerald Cascade Waterfall Sanctuary (South-East behind/beside Mizuchi's Water Sanctum)
  const distWfShore = Math.hypot(x - 102, z - 98);
  h = lerp(h, 0.85, 1.0 - smoothstep(8.5, 17.0, distWfShore));

  const distWfPool = Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ);
  const wfPoolMask = 1.0 - smoothstep(WATERFALL_ZONE.poolRadius * 0.72, WATERFALL_ZONE.poolRadius + 4.5, distWfPool);
  h = lerp(h, WATERFALL_ZONE.floorY, wfPoolMask);

  // Rising stepped rocky cliff shelf backing the waterfall cascade on the SE side
  const distWfCliff = Math.hypot(
    (x - WATERFALL_ZONE.cliffX) / 17.0,
    (z - WATERFALL_ZONE.cliffZ) / 15.0,
  );
  const wfCliffMask = 1.0 - smoothstep(0.45, 1.15, distWfCliff);
  if (wfCliffMask > 0.005) {
    h = lerp(h, 13.8, wfCliffMask * wfCliffMask);
  }

  const dApproach = Math.sqrt(distToSegmentSq(x, z, 47, 36, 65, 53));
  const approachMask = 1.0 - smoothstep(4.0, 9.5, dApproach);
  if (approachMask > 0.01 && distWater > 24) {
    h = lerp(h, 0.45, approachMask * 0.75);
  }

  // Organic jagged perimeter mountain foothills & broken alpine skyline
  // Replaces a uniform smooth rim wall with irregular spurs, passes, and craggy peaks
  const edgeRaw = Math.max(Math.abs(x), Math.abs(z));
  if (edgeRaw > 124) {
    const angle = Math.atan2(z, x);
    // Warp the ridge start line organically (±8.5m) so borders never look straight or bowl-like
    const edgeWarp =
      fbm2D(x * 0.026 + 5.3, z * 0.026 - 3.7, 3) * 8.5 +
      Math.sin(angle * 11.0 + 0.7) * 2.8 +
      Math.cos(angle * 19.0 - 1.4) * 1.9;
    const warpedEdge = edgeRaw + edgeWarp;
    const ridgeBase = smoothstep(134, 160, warpedEdge);

    if (ridgeBase > 0.001) {
      // Ridged multifractal crags + dramatic peak-and-saddle skyline variation
      const crag1 = 1.0 - Math.abs(fbm2D(x * 0.028 - 11.4, z * 0.028 + 7.9, 3));
      const crag2 = 1.0 - Math.abs(fbm2D(x * 0.068 + 19.2, z * 0.068 - 14.5, 2));
      const skylineWave =
        Math.sin(angle * 7.0 + 1.1) * 0.34 +
        Math.cos(angle * 13.0 - 0.6) * 0.28 +
        Math.sin(angle * 23.0 + 2.3) * 0.22 +
        Math.cos(angle * 37.0 - 1.9) * 0.16;
      const peakProfile = clamp(0.32 + (skylineWave * 0.5 + 0.5) * 0.78, 0.25, 1.25);

      // Vary from natural lower valley passes (~6m) to dramatic sharp alpine peaks (~31m)
      const peakHeight = (7.0 + crag1 * crag1 * 17.5 + crag2 * 6.5) * peakProfile;
      // Add subtle rocky stepping terraces on steep upper slopes
      const rawLift = Math.pow(ridgeBase, 1.55) * peakHeight;
      const terrace = Math.sin(rawLift * 0.65) * 0.42 * ridgeBase;
      h += rawLift + terrace;
    }
  }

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
  if (
    Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ) < WATERFALL_ZONE.poolRadius - 0.5 &&
    y < WATERFALL_ZONE.waterY + 0.14
  ) {
    return 'water';
  }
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
