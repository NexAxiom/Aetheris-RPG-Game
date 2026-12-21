import * as THREE from 'three';
import {
  ATMOSPHERE,
  BRIDGE,
  CONFIG,
  ECLIPSE_ARENA,
  LANDMARK_ZONES,
  SAMURAI_CAMP_ZONE,
  SHRINE_ARENA,
  VILLAGE_ZONE,
  WATER_ARENA,
  WATERFALL_ZONE,
  clamp,
  createToonMat,
  getPathFactor,
  getTerrainHeight,
  getTerrainSlope,
  lerp,
  smoothstep,
  valueNoise2D,
} from './constants';
import { buildInstancedFoliage } from './foliage';
import { BossArenaEngagement, buildBossArenas } from './bossArenas';
import { buildValleyLandmarks } from './landmarks';
import { VillageHandles, buildSolaceHavenVillage } from './village';
import { batchStaticMeshes, freezeStaticMatrices, markDynamic } from './staticBatch';
import { createRealisticTerrainMaterial } from './terrainMaterial';
import { buildWaterfallSanctuary } from './waterfallSanctuary';
import { TreeVariantKey, buildAnimeTreeVariants } from './animeTrees';
import { buildLivingWorldWildlife } from './wildlife';
import { TELEPORT_WAYPOINTS } from './waypoints';
import { buildSamuraiCamp } from './samuraiCamp';

export interface Collider {
  x: number;
  z: number;
  r: number;
}

interface TreeInstanceRef {
  mesh: THREE.InstancedMesh;
  index: number;
  localX: number;
  localY: number;
  localZ: number;
  localScale: number;
  localScaleY: number;
}

export interface WorldTree {
  x: number;
  y: number;
  z: number;
  r: number;
  yaw: number;
  scale: number;
  scaleY: number;
  blossom: boolean;
  variant: TreeVariantKey;
  trunkRef: TreeInstanceRef | null;
  leafRefs: TreeInstanceRef[];
  hitShake: number;
  shakePhase: number;
  hitDirX: number;
  hitDirZ: number;
}

export interface WorldHandles {
  colliders: Collider[];
  trees: WorldTree[];
  clouds: THREE.Group[];
  cloudMat: THREE.MeshBasicMaterial;
  monolithGroup: THREE.Group;
  monolithRings: THREE.Group[];
  monolithButtresses: THREE.Mesh[];
  monolithInnerCore: THREE.Mesh;
  monolithBeacon: THREE.Mesh;
  monolithShardMeshes: Record<'ember' | 'tide' | 'eclipse', THREE.Mesh>;
  monolithCrystalMesh: THREE.Mesh;
  shrineRuneRing: THREE.Group;
  waterRuneRing: THREE.Group;
  eclipseRuneRing: THREE.Group;
  waterBarrierMesh: THREE.Mesh;
  eclipseBarrierMesh: THREE.Mesh;
  skyBeams: THREE.Group[];
  sakuraPetals: THREE.Points;
  monsoonRain: THREE.Points;
  eclipseMist: THREE.Points;
  goldenFireflies: THREE.Points;
  ambientParticles: THREE.Points;
  lakeWaterMat: THREE.ShaderMaterial;
  sanctumWaterMat: THREE.ShaderMaterial;
  grassMat: THREE.ShaderMaterial;
  mountainMatNear: THREE.MeshLambertMaterial;
  mountainMatFar: THREE.MeshLambertMaterial;
  village: VillageHandles;
  updateLandmarks: (dt: number, elapsed: number) => void;
  updateWaterfall: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    skyColor: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
  ) => void;
  updateBossArenas: (dt: number, elapsed: number, engaged: BossArenaEngagement) => void;
  updateWildlife: (dt: number, elapsed: number, playerPos: THREE.Vector3, nightFactor: number) => void;
  triggerTreeHit: (tree: WorldTree, dirX: number, dirZ: number) => void;
  updateTrees: (dt: number) => void;
  spawnSkyBeam: (fromX: number, fromY: number, fromZ: number, colorHex: number) => void;
  clearSkyBeams: () => void;
}

export function createWaterShaderMat(
  deepHex: number,
  shallowHex: number,
  opacity: number,
  foamEdge = 0.0,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(deepHex) },
      uShallow: { value: new THREE.Color(shallowHex) },
      uSkyColor: { value: new THREE.Color(0x88d4ff) },
      uSunColor: { value: new THREE.Color(0xfff4cf) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uOpacity: { value: opacity },
      uFoamEdge: { value: foamEdge },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec2 vUv;
      varying vec3 vNormalW;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);

        float w1 = sin(wp.x * 0.42 + uTime * 1.45) * 0.045;
        float w2 = cos(wp.z * 0.48 - uTime * 1.25) * 0.042;
        float w3 = sin((wp.x * 0.31 - wp.z * 0.27) + uTime * 1.85) * 0.025;
        wp.y += w1 + w2 + w3;

        // Analytic perturbed normal for crisp Fresnel and sun specular sparkles
        float dx = cos(wp.x * 0.42 + uTime * 1.45) * 0.045 * 0.42
                 + cos((wp.x * 0.31 - wp.z * 0.27) + uTime * 1.85) * 0.025 * 0.31;
        float dz = -sin(wp.z * 0.48 - uTime * 1.25) * 0.042 * 0.48
                 - cos((wp.x * 0.31 - wp.z * 0.27) + uTime * 1.85) * 0.025 * 0.27;
        vNormalW = normalize(vec3(-dx * 2.8, 1.0, -dz * 2.8));

        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uOpacity;
      uniform float uFoamEdge;
      varying vec3 vWorld;
      varying vec2 vUv;
      varying vec3 vNormalW;

      float causticPattern(vec2 p, float t) {
        vec2 p1 = p * 0.65 + vec2(t * 0.24, -t * 0.19);
        vec2 p2 = p * 0.85 + vec2(-t * 0.18, t * 0.28);
        float a = sin(p1.x * 2.4 + sin(p1.y * 2.1 + t)) * cos(p1.y * 2.2 - cos(p1.x * 1.9));
        float b = sin(p2.x * 2.1 - cos(p2.y * 2.5 - t * 0.9)) * cos(p2.y * 2.3 + sin(p2.x * 2.0));
        float c = abs(a + b) * 0.5;
        return smoothstep(0.52, 0.92, 1.0 - c);
      }

      void main() {
        // Fine animated micro-ripple normal perturbation
        float microX = sin(vWorld.x * 2.3 + uTime * 2.2) * cos(vWorld.z * 1.9 - uTime * 1.6);
        float microZ = cos(vWorld.x * 1.8 - uTime * 1.9) * sin(vWorld.z * 2.4 + uTime * 2.1);
        vec3 N = normalize(vNormalW + vec3(microX * 0.085, 0.0, microZ * 0.085));
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 L = normalize(uSunDir);

        // Fresnel sky reflection (rich cobalt looking down, luminous sky aqua at grazing angles)
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        fresnel = clamp(fresnel * 0.85 + 0.08, 0.0, 0.92);

        // Stylized multi-band depth & wave color blend
        float waveBand = sin(vWorld.x * 0.9 + uTime * 1.3) * cos(vWorld.z * 0.85 - uTime * 1.1) * 0.5 + 0.5;
        vec3 waterBase = mix(uDeep, uShallow, clamp(waveBand * 0.65 + 0.2, 0.0, 1.0));

        // Dual-layer animated underwater caustics
        float caustics = causticPattern(vWorld.xz, uTime);
        waterBase += vec3(0.24, 0.52, 0.58) * caustics * 0.52;

        // Sky reflection mix
        vec3 col = mix(waterBase, mix(uShallow, uSkyColor, 0.72), fresnel * 0.68);

        // Crisp anime sun specular shimmer on wave crests
        vec3 H = normalize(L + V);
        float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.32;
        float specGlint = smoothstep(0.955, 0.992, max(dot(N, H), 0.0)) * 1.15;
        col += uSunColor * (specBroad + specGlint);

        // Stylized foaming rim near shoreline edges (for Sanctum basin or Lake edge)
        float radial = length(vUv - vec2(0.5)) * 2.0;
        float foamWave = sin(radial * 18.0 - uTime * 2.8 + microX * 2.0) * 0.5 + 0.5;
        float edgeFoam = smoothstep(0.76, 0.97, radial) * smoothstep(0.35, 0.82, foamWave) * uFoamEdge;
        col = mix(col, vec3(0.92, 0.98, 1.0), edgeFoam * 0.72);

        float alpha = clamp(uOpacity + fresnel * 0.22 + edgeFoam * 0.22, 0.42, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function buildWorld(
  scene: THREE.Scene,
  toonGradientMap: THREE.DataTexture,
  rng: () => number,
  maxAnisotropy = 8,
): WorldHandles {
  const colliders: Collider[] = [];
  const trees: WorldTree[] = [];
  const shakingTrees: WorldTree[] = [];
  const clouds: THREE.Group[] = [];
  const monolithRings: THREE.Group[] = [];
  const monolithButtresses: THREE.Mesh[] = [];
  const skyBeams: THREE.Group[] = [];

  const toonMat = (hex: number) => createToonMat(hex, toonGradientMap);
  const addCollider = (x: number, z: number, r: number) => colliders.push({ x, z, r });

  // =========================================================================
  // 1. DISTANT MOUNTAIN RIDGES
  // =========================================================================
  const mountainMatNear = new THREE.MeshLambertMaterial({ color: ATMOSPHERE.day.mtnNear.clone() });
  const mountainMatFar = new THREE.MeshLambertMaterial({ color: ATMOSPHERE.day.mtnFar.clone() });

  function createRidgeRing(
    radiusMin: number,
    radiusMax: number,
    heightMin: number,
    heightMax: number,
    segments: number,
    mat: THREE.MeshLambertMaterial,
    phaseOffset = 0,
  ) {
    const geo = new THREE.CylinderGeometry(radiusMin, radiusMax, 1, segments, 1, true);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const angle = Math.atan2(z, x) + phaseOffset;
        // Sharp alpine ridge peaks using folded absolute-sine harmonics
        const peakA = 1.0 - Math.abs(Math.sin(angle * 6.0 + 0.4));
        const peakB = 1.0 - Math.abs(Math.sin(angle * 11.0 - 1.3));
        const peakC = Math.cos(angle * 21.0 + 2.0) * 0.5 + 0.5;
        const peakD = Math.sin(angle * 35.0 - 0.7) * 0.5 + 0.5;
        const ridge = peakA * 0.44 + peakB * 0.3 + peakC * 0.16 + peakD * 0.1;
        pos.setY(i, lerp(heightMin, heightMax, clamp(ridge, 0, 1)));
      } else {
        pos.setY(i, -16);
      }
    }
    geo.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    scene.add(new THREE.Mesh(geo, mat));
  }

  createRidgeRing(194, 255, 22, 68, 128, mountainMatNear, 0.0);
  createRidgeRing(265, 340, 44, 106, 128, mountainMatFar, 0.75);

  // =========================================================================
  // 2. HYBRID REALISTIC PBR TERRAIN (320x320, MULTI-SCALE TURF/EARTH/CLIFF/WET)
  // =========================================================================
  {
    const geo = new THREE.PlaneGeometry(
      CONFIG.WORLD_SIZE,
      CONFIG.WORLD_SIZE,
      CONFIG.TERRAIN_SEGMENTS,
      CONFIG.TERRAIN_SEGMENTS,
    );
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    // Per-vertex biome shader mask: x=path, y=rockSlope, z=stonePlaza, w=wetShore
    const terrainMasks = new Float32Array(pos.count * 4);

    const cMeadow1 = new THREE.Color(0x499d34);
    const cMeadow2 = new THREE.Color(0x6bb83e);
    const cMeadowDeep = new THREE.Color(0x317529);
    const cForestFloor = new THREE.Color(0x245929);
    const cWaterfallMoss = new THREE.Color(0x1f7652);
    const cWaterfallBed = new THREE.Color(0x1c6975);
    const cPath = new THREE.Color(0xb2894f);
    const cPathWarm = new THREE.Color(0x946d3d);
    const cLakeSand = new THREE.Color(0x988964);
    const cRock = new THREE.Color(0x616e7c);
    const cPlazaStone = new THREE.Color(0x929fb0);
    const cArenaStone = new THREE.Color(0x738092);
    const cSanctumBed = new THREE.Color(0x298591);
    const cEclipseSlate = new THREE.Color(0x33234a);
    const tempCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      const slope = getTerrainSlope(x, z);
      const pathF = getPathFactor(x, z);
      const n1 = valueNoise2D(x * 0.055, z * 0.055);
      const n2 = valueNoise2D(x * 0.025 + 17, z * 0.025 - 9);
      const n3 = valueNoise2D(x * 0.13 - 23, z * 0.13 + 31);

      tempCol.copy(cMeadow1).lerp(cMeadow2, n1 * 0.72).lerp(cMeadowDeep, n2 * 0.38);

      const distForest = Math.hypot(x + 55, z + 35);
      tempCol.lerp(cForestFloor, (1.0 - smoothstep(16, 42, distForest)) * 0.72);

      // Natural sandy pebble shore transition around Crystal Lake
      const lakeShore = 1.0 - smoothstep(CONFIG.LAKE_WATER_Y - 0.3, CONFIG.LAKE_WATER_Y + 0.95, y);
      const isNearLake = Math.hypot(x - 35, z - 30) < 34 ? 1.0 : 0.0;
      const lakeWet = lakeShore * isNearLake;
      if (lakeWet > 0.01) {
        tempCol.lerp(cLakeSand, lakeWet * 0.72);
      }

      // Rich emerald mossy ground & teal pool bed inside the Waterfall Sanctuary
      const distWfPool = Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ);
      const wfSanctuaryMask = 1.0 - smoothstep(WATERFALL_ZONE.poolRadius + 2.0, WATERFALL_ZONE.sanctuaryRadius + 4.0, distWfPool);
      const wfBedMask = 1.0 - smoothstep(WATERFALL_ZONE.poolRadius * 0.72, WATERFALL_ZONE.poolRadius + 2.8, distWfPool);
      if (wfSanctuaryMask > 0.01) {
        tempCol.lerp(cWaterfallMoss, wfSanctuaryMask * 0.74);
      }
      if (wfBedMask > 0.01) {
        tempCol.lerp(cWaterfallBed, wfBedMask * 0.85);
      }

      // Packed dirt trails with subtle organic earth mottling
      if (pathF > 0.01) {
        tempCol.lerp(n3 > 0.5 ? cPath : cPathWarm, pathF * 0.88);
      }

      const plazaMask = 1.0 - smoothstep(10.5, 13.5, Math.hypot(x, z));
      tempCol.lerp(cPlazaStone, plazaMask * 0.78);

      const shrineMask = 1.0 - smoothstep(22.0, 26.5, Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z));
      tempCol.lerp(cArenaStone, shrineMask * 0.85);

      const distWater = Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z);
      const sanctumMask = 1.0 - smoothstep(22.0, 29.0, distWater);
      tempCol.lerp(cSanctumBed, sanctumMask * 0.85);

      const distEclipse = Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z);
      const eclipseMask = 1.0 - smoothstep(22.0, 28.5, distEclipse);
      tempCol.lerp(cEclipseSlate, eclipseMask * 0.9);

      const distVillage = Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z);
      const villageSquareMask = 1.0 - smoothstep(13.5, 19.0, distVillage);
      tempCol.lerp(cPath, (1.0 - smoothstep(16.0, 38.0, distVillage)) * 0.38);

      const distNeRuins = Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z);
      const neRuinsMask = 1.0 - smoothstep(9.0, 16.0, distNeRuins);
      tempCol.lerp(cArenaStone, neRuinsMask * 0.55);

      const distEastCamp = Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z);
      tempCol.lerp(cPath, (1.0 - smoothstep(7.0, 14.5, distEastCamp)) * 0.52);

      const distSamuraiCamp = Math.hypot(x - SAMURAI_CAMP_ZONE.x, z - SAMURAI_CAMP_ZONE.z);
      tempCol.lerp(cPath, (1.0 - smoothstep(8.5, 16.5, distSamuraiCamp)) * 0.66);

      const distWestStones = Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z);
      tempCol.lerp(cForestFloor, (1.0 - smoothstep(9.5, 17.5, distWestStones)) * 0.62);

      const distSwWell = Math.hypot(x - LANDMARK_ZONES.swOrchardWell.x, z - LANDMARK_ZONES.swOrchardWell.z);
      tempCol.lerp(cPath, (1.0 - smoothstep(6.5, 13.0, distSwWell)) * 0.42);

      const slopeRockMask = slope > 0.34 ? smoothstep(0.34, 0.78, slope) : 0.0;
      const borderEdge = Math.max(Math.abs(x), Math.abs(z));
      const borderFoothill = smoothstep(128, 152, borderEdge);
      const borderAlpineRock = borderFoothill * smoothstep(5.5, 16.5, y);
      const finalRockMask = Math.max(slopeRockMask, borderAlpineRock * 0.88);

      if (borderFoothill > 0.01) {
        // Deeper pine-moss alpine foothills along outer mountain perimeter
        tempCol.lerp(cForestFloor, borderFoothill * 0.52);
      }
      if (finalRockMask > 0.01) {
        tempCol.lerp(cRock, finalRockMask * 0.92);
      }

      colors[i * 3] = tempCol.r;
      colors[i * 3 + 1] = tempCol.g;
      colors[i * 3 + 2] = tempCol.b;

      const stoneMask = Math.max(plazaMask, shrineMask, eclipseMask * 0.85, villageSquareMask * 0.7, neRuinsMask * 0.65);
      const wfShoreWet =
        distWfPool < WATERFALL_ZONE.poolRadius + 4.0
          ? 1.0 - smoothstep(WATERFALL_ZONE.waterY - 0.2, WATERFALL_ZONE.waterY + 1.05, y)
          : 0.0;
      const wetMask = Math.max(lakeWet, sanctumMask * 0.9, wfShoreWet);

      terrainMasks[i * 4] = pathF;
      terrainMasks[i * 4 + 1] = finalRockMask;
      terrainMasks[i * 4 + 2] = stoneMask;
      terrainMasks[i * 4 + 3] = wetMask;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aTerrainMask', new THREE.BufferAttribute(terrainMasks, 4));
    geo.computeVertexNormals();

    const { material: terrainMat } = createRealisticTerrainMaterial(maxAnisotropy);
    const mesh = new THREE.Mesh(geo, terrainMat);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // =========================================================================
  // 3. CLOUDS
  // =========================================================================
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xf4f8fc, transparent: true, opacity: 0.52 });
  {
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < 26; i++) {
      const group = new THREE.Group();
      const puffs = 3 + Math.floor(rng() * 3);
      for (let j = 0; j < puffs; j++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const s = 4.0 + rng() * 4.5;
        m.scale.set(s * 1.45, s * 0.68, s);
        m.position.set((j - puffs * 0.5) * 4.4, (rng() - 0.5) * 1.6, (rng() - 0.5) * 2.4);
        group.add(m);
      }
      group.position.set((rng() - 0.5) * 380, 54 + rng() * 26, (rng() - 0.5) * 380);
      group.userData.speed = 0.6 + rng() * 1.1;
      markDynamic(group);
      scene.add(group);
      clouds.push(group);
    }
  }

  // =========================================================================
  // 4. AWAKENING PLAZA & UPGRADED CELESTIAL AETHER MONOLITH
  // =========================================================================
  const plazaY = getTerrainHeight(0, 0);
  const stoneMat = toonMat(0x9ca8b8);
  const darkStoneMat = toonMat(0x748294);
  const monolithGoldMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    roughness: 0.2,
    metalness: 0.88,
    emissive: 0x7c5300,
    emissiveIntensity: 0.25,
  });

  const dais = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 12.2, 0.36, 24), stoneMat);
  dais.position.set(0, plazaY + 0.02, 0);
  dais.receiveShadow = true;
  scene.add(dais);

  // Sculpted Two-Tier Octagonal Sanctum Pedestal beneath the floating spire
  const pedTier1 = new THREE.Mesh(new THREE.CylinderGeometry(3.55, 4.15, 0.56, 8), darkStoneMat);
  pedTier1.position.set(0, plazaY + 0.42, 0);
  pedTier1.castShadow = true;
  pedTier1.receiveShadow = true;
  scene.add(pedTier1);

  const pedTier2 = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.85, 0.52, 8), stoneMat);
  pedTier2.position.set(0, plazaY + 0.92, 0);
  pedTier2.castShadow = true;
  pedTier2.receiveShadow = true;
  scene.add(pedTier2);

  const pedGoldRim = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.08, 6, 8), monolithGoldMat);
  pedGoldRim.rotation.x = Math.PI / 2;
  pedGoldRim.position.set(0, plazaY + 1.18, 0);
  scene.add(pedGoldRim);

  // 4 Curved Obsidian & Gold Levitation Pylons cradling the crystal from below
  const pylonMat = toonMat(0x3a4860);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const pylon = new THREE.Group();
    pylon.position.set(Math.cos(a) * 2.85, plazaY + 1.0, Math.sin(a) * 2.85);
    pylon.rotation.y = -a;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.35, 0.58), pylonMat);
    arm.position.set(-0.35, 0.95, 0);
    arm.rotation.z = 0.28;
    arm.castShadow = true;
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), monolithGoldMat);
    cap.position.set(-0.68, 2.15, 0);
    pylon.add(arm, cap);
    scene.add(pylon);
  }
  addCollider(0, 0, 2.65);

  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(4.35, 4.95, 32),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.65 }),
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.set(0, plazaY + 0.21, 0);
  scene.add(innerRing);

  const outerRuneRingFloor = new THREE.Mesh(
    new THREE.RingGeometry(6.8, 7.1, 48),
    new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.36 }),
  );
  outerRuneRingFloor.rotation.x = -Math.PI / 2;
  outerRuneRingFloor.position.set(0, plazaY + 0.22, 0);
  scene.add(outerRuneRingFloor);

  for (let i = 0; i < 8; i++) {
    if (i === 2 || i === 6) continue;
    const angle = (i / 8) * Math.PI * 2;
    const px = Math.cos(angle) * 10.2;
    const pz = Math.sin(angle) * 10.2;
    const h = i % 2 === 0 ? 4.8 : 3.2;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, h, 8), stoneMat);
    pillar.position.set(px, plazaY + h * 0.5, pz);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    scene.add(pillar);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 1.5), darkStoneMat);
    cap.position.set(px, plazaY + h + 0.15, pz);
    cap.castShadow = true;
    scene.add(cap);
    addCollider(px, pz, 0.85);
  }

  // --- Floating Multi-Tiered Celestial Crystal Spire ---
  const monolithGroup = new THREE.Group();
  monolithGroup.position.set(0, plazaY + 4.4, 0);

  // Faceted 8-sided Celestial Crystal Lathe Profile (sharp elongated spire)
  const spirePts = [
    new THREE.Vector2(0.0, -2.55),
    new THREE.Vector2(0.72, -1.25),
    new THREE.Vector2(1.18, -0.15),
    new THREE.Vector2(0.95, 1.35),
    new THREE.Vector2(0.0, 2.95),
  ];
  const crystalGeo = new THREE.LatheGeometry(spirePts, 8);
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.78,
    roughness: 0.14,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    flatShading: true,
    transparent: true,
    opacity: 0.9,
  });
  const monolithCrystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
  monolithCrystalMesh.castShadow = true;
  monolithGroup.add(monolithCrystalMesh);

  // Luminous Inner Starlight Core pulsing inside the faceted crystal
  const innerCoreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const monolithInnerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), innerCoreMat);
  monolithInnerCore.scale.set(0.7, 1.85, 0.7);
  monolithGroup.add(monolithInnerCore);

  // Upper Floating Celestial Crown Spire & Lower Inverted Anchor Shard
  const crownSpire = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), crystalMat);
  crownSpire.scale.set(0.72, 1.65, 0.72);
  crownSpire.position.y = 3.95;
  monolithGroup.add(crownSpire);

  const crownHalo = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 6, 20), monolithGoldMat);
  crownHalo.rotation.x = Math.PI / 2;
  crownHalo.position.y = 3.35;
  monolithGroup.add(crownHalo);

  const anchorSpire = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.15, 6), monolithGoldMat);
  anchorSpire.rotation.x = Math.PI;
  anchorSpire.position.y = -2.85;
  monolithGroup.add(anchorSpire);

  // 4 Orbiting Floating Buttress Prisms framing the main spire
  const buttressGeo = new THREE.OctahedronGeometry(0.46, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const bp = new THREE.Mesh(buttressGeo, crystalMat);
    bp.scale.set(0.56, 2.25, 0.56);
    bp.position.set(Math.cos(a) * 1.65, (i % 2 === 0 ? 0.35 : -0.35), Math.sin(a) * 1.65);
    bp.rotation.z = -Math.cos(a) * 0.22;
    bp.rotation.x = Math.sin(a) * 0.22;
    bp.userData = { baseAngle: a, baseY: bp.position.y };
    monolithGroup.add(bp);
    monolithButtresses.push(bp);
  }

  // Dynamic Vertical Aether Beacon Beam (intensifies with each reclaimed shard!)
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const monolithBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.15, 42, 14, 1, true), beaconMat);
  monolithBeacon.position.y = 21.0;
  monolithGroup.add(monolithBeacon);

  // Upgraded Elemental Shard Cradles (each shard wears a sleek golden mini-halo)
  const shardGeo = new THREE.OctahedronGeometry(0.46, 0);
  const shardDefs: { key: 'ember' | 'tide' | 'eclipse'; color: number; angle: number }[] = [
    { key: 'ember', color: 0xef4444, angle: 0 },
    { key: 'tide', color: 0x38bdf8, angle: (Math.PI * 2) / 3 },
    { key: 'eclipse', color: 0xc084fc, angle: (Math.PI * 4) / 3 },
  ];
  const monolithShardMeshes = {} as Record<'ember' | 'tide' | 'eclipse', THREE.Mesh>;
  shardDefs.forEach((def) => {
    const sMat = new THREE.MeshBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.4 });
    const sm = new THREE.Mesh(shardGeo, sMat);
    sm.scale.set(0.82, 1.32, 0.82);
    const miniHalo = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.032, 6, 18), monolithGoldMat);
    miniHalo.rotation.x = Math.PI * 0.45;
    sm.add(miniHalo);
    sm.userData = { litColor: def.color, baseAngle: def.angle };
    monolithGroup.add(sm);
    monolithShardMeshes[def.key] = sm;
  });

  // 3 Concentric Gyroscopic Glowing Rune Rings with Faceted Cardinal Rune Pips
  const ringCyanMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.88 });
  const ringGoldGlowMat = new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 });

  const makeRuneRingGroup = (
    radius: number,
    tube: number,
    mat: THREE.Material,
    pipCount: number,
    pipMat: THREE.Material,
  ) => {
    const rg = new THREE.Group();
    rg.add(new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 56), mat));
    for (let i = 0; i < pipCount; i++) {
      const a = (i / pipCount) * Math.PI * 2;
      const pip = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), pipMat);
      pip.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      rg.add(pip);
    }
    return rg;
  };

  const ringA = makeRuneRingGroup(2.28, 0.065, monolithGoldMat, 8, ringCyanMat);
  ringA.rotation.x = Math.PI / 2;

  const ringB = makeRuneRingGroup(3.05, 0.055, ringCyanMat, 10, ringGoldGlowMat);
  ringB.rotation.y = Math.PI / 3;
  ringB.rotation.x = 0.42;

  const ringC = makeRuneRingGroup(3.85, 0.048, ringGoldGlowMat, 12, ringCyanMat);
  ringC.rotation.x = -0.58;
  ringC.rotation.y = -Math.PI / 4;

  monolithGroup.add(ringA, ringB, ringC);
  monolithRings.push(ringA, ringB, ringC);
  markDynamic(monolithGroup);
  scene.add(monolithGroup);

  // =========================================================================
  // 5. CRYSTAL LAKE & ARCHED BRIDGE
  // =========================================================================
  const waterGeo = new THREE.PlaneGeometry(62, 60, 40, 40);
  waterGeo.rotateX(-Math.PI / 2);
  const lakeWaterMat = createWaterShaderMat(0x066fb8, 0x26d9cf, 0.78, 0.45);
  const waterMesh = new THREE.Mesh(waterGeo, lakeWaterMat);
  waterMesh.position.set(35, CONFIG.LAKE_WATER_Y, 30);
  scene.add(waterMesh);

  {
    const woodMat = toonMat(0x8c5832);
    const postMat = toonMat(0x5e381d);
    const stoneAbutMat = toonMat(0x8894a3);
    const lanternGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdf73 });

    const dx = BRIDGE.endX - BRIDGE.startX;
    const dz = BRIDGE.endZ - BRIDGE.startZ;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const angle = Math.atan2(dx, dz);

    const abutGeo = new THREE.BoxGeometry(BRIDGE.width + 0.8, 2.2, 2.6);
    for (const [ax, az, ay] of [
      [BRIDGE.startX - ux * 0.6, BRIDGE.startZ - uz * 0.6, BRIDGE.startY],
      [BRIDGE.endX + ux * 0.6, BRIDGE.endZ + uz * 0.6, BRIDGE.endY],
    ]) {
      const abut = new THREE.Mesh(abutGeo, stoneAbutMat);
      abut.position.set(ax, ay - 1.05, az);
      abut.rotation.y = angle;
      abut.castShadow = true;
      abut.receiveShadow = true;
      scene.add(abut);
    }

    const planks = 26;
    const plankGeo = new THREE.BoxGeometry(BRIDGE.width, 0.24, (len / planks) * 0.94);
    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.35, 6);
    const pillarGeo = new THREE.CylinderGeometry(0.24, 0.28, 6.5, 7);

    for (let i = 0; i <= planks; i++) {
      const t = i / planks;
      const px = lerp(BRIDGE.startX, BRIDGE.endX, t);
      const pz = lerp(BRIDGE.startZ, BRIDGE.endZ, t);
      const py = lerp(BRIDGE.startY, BRIDGE.endY, t) + Math.sin(t * Math.PI) * BRIDGE.archHeight;

      const plank = new THREE.Mesh(plankGeo, woodMat);
      plank.position.set(px, py - 0.12, pz);
      plank.rotation.y = angle;
      plank.rotation.x = -Math.cos(t * Math.PI) * ((BRIDGE.archHeight * Math.PI) / len);
      plank.castShadow = true;
      plank.receiveShadow = true;
      scene.add(plank);

      if (i % 5 === 0 || i === planks) {
        for (const side of [-1, 1]) {
          const sx = px + nx * side * (BRIDGE.width * 0.46);
          const sz = pz + nz * side * (BRIDGE.width * 0.46);
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(sx, py + 0.58, sz);
          post.castShadow = true;
          scene.add(post);

          if (i === 0 || i === 13 || i === planks) {
            const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.32), lanternGlowMat);
            lantern.position.set(sx, py + 1.38, sz);
            scene.add(lantern);
          }
          if (i > 0 && i < planks) {
            const pillar = new THREE.Mesh(pillarGeo, postMat);
            pillar.position.set(sx, py - 3.3, sz);
            scene.add(pillar);
          }
        }
      }
    }
  }

  // =========================================================================
  // 6. INSTANCED MULTI-VARIANT ANIME TREE REGISTRY (REALISTIC LIMBS & TEXTURES)
  // =========================================================================
  const treeVariants = buildAnimeTreeVariants(toonGradientMap);
  const TREE_VARIANT_KEYS: TreeVariantKey[] = [
    'sunlitOak',
    'meadowElm',
    'alpineCedar',
    'sunMaple',
    'sakura',
  ];

  function pickTreeVariant(x: number, z: number, treeY: number, blossom: boolean): TreeVariantKey {
    if (blossom) return 'sakura';
    const r = rng();
    // Higher ridges & northern slopes lean toward graceful alpine anime cedars
    if (treeY > 7.5 || z < -62) {
      if (r < 0.44) return 'alpineCedar';
      if (r < 0.72) return 'sunlitOak';
      if (r < 0.9) return 'meadowElm';
      return 'sunMaple';
    }
    // Gentle rolling meadows & village woods get a lush sunlit mix of all 4 green variants
    if (r < 0.34) return 'sunlitOak';
    if (r < 0.62) return 'meadowElm';
    if (r < 0.84) return 'alpineCedar';
    return 'sunMaple';
  }

  function createAnimeTree(x: number, z: number, scale: number, blossom: boolean) {
    const treeY = getTerrainHeight(x, z);
    const yaw = rng() * Math.PI * 2;
    const variant = pickTreeVariant(x, z, treeY, blossom);
    const scaleY = scale * (0.91 + rng() * 0.2);
    const colRadius = 0.58 * scale;
    addCollider(x, z, colRadius);
    trees.push({
      x,
      y: treeY,
      z,
      r: colRadius,
      yaw,
      scale,
      scaleY,
      blossom,
      variant,
      trunkRef: null,
      leafRefs: [],
      hitShake: 0,
      shakePhase: 0,
      hitDirX: 0,
      hitDirZ: 1,
    });
  }

  // Reusable scratch math objects for zero-GC tree instancing & hit-shake updates
  const _treeRootMat = new THREE.Matrix4();
  const _treeChildMat = new THREE.Matrix4();
  const _treeWorldMat = new THREE.Matrix4();
  const _treePos = new THREE.Vector3();
  const _treeQuat = new THREE.Quaternion();
  const _treeEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const _treeUnitScale = new THREE.Vector3(1, 1, 1);
  const _treeIdQuat = new THREE.Quaternion();
  const _treeLocalPos = new THREE.Vector3();
  const _treeLocalScale = new THREE.Vector3();

  function applyTreeTransform(tree: WorldTree, rotX: number, rotZ: number, markNeedsUpdate: boolean) {
    _treePos.set(tree.x, tree.y, tree.z);
    _treeEuler.set(rotX, tree.yaw, rotZ, 'XYZ');
    _treeQuat.setFromEuler(_treeEuler);
    _treeRootMat.compose(_treePos, _treeQuat, _treeUnitScale);

    if (tree.trunkRef) {
      const ref = tree.trunkRef;
      _treeLocalPos.set(ref.localX, ref.localY, ref.localZ);
      _treeLocalScale.set(ref.localScale, ref.localScaleY, ref.localScale);
      _treeChildMat.compose(_treeLocalPos, _treeIdQuat, _treeLocalScale);
      _treeWorldMat.multiplyMatrices(_treeRootMat, _treeChildMat);
      ref.mesh.setMatrixAt(ref.index, _treeWorldMat);
      if (markNeedsUpdate) ref.mesh.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < tree.leafRefs.length; i++) {
      const ref = tree.leafRefs[i];
      _treeLocalPos.set(ref.localX, ref.localY, ref.localZ);
      _treeLocalScale.set(ref.localScale, ref.localScaleY, ref.localScale);
      _treeChildMat.compose(_treeLocalPos, _treeIdQuat, _treeLocalScale);
      _treeWorldMat.multiplyMatrices(_treeRootMat, _treeChildMat);
      ref.mesh.setMatrixAt(ref.index, _treeWorldMat);
      if (markNeedsUpdate) ref.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function finalizeInstancedTrees() {
    // 2x2 spatial quadrant buckets so GPU frustum-culls off-screen forest quadrants
    const quadrants: WorldTree[][] = [[], [], [], []];
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      const qx = tr.x >= 0 ? 1 : 0;
      const qz = tr.z >= 0 ? 1 : 0;
      quadrants[qz * 2 + qx].push(tr);
    }

    for (let q = 0; q < quadrants.length; q++) {
      const qTrees = quadrants[q];
      if (qTrees.length === 0) continue;

      const byVariant: Record<TreeVariantKey, WorldTree[]> = {
        sunlitOak: [],
        meadowElm: [],
        alpineCedar: [],
        sunMaple: [],
        sakura: [],
      };
      for (let i = 0; i < qTrees.length; i++) {
        byVariant[qTrees[i].variant].push(qTrees[i]);
      }

      const allInsts: THREE.InstancedMesh[] = [];

      for (let v = 0; v < TREE_VARIANT_KEYS.length; v++) {
        const key = TREE_VARIANT_KEYS[v];
        const list = byVariant[key];
        if (list.length === 0) continue;
        const assets = treeVariants[key];

        const trunkInst = new THREE.InstancedMesh(assets.trunkGeo, assets.trunkMat, list.length);
        trunkInst.castShadow = true;
        trunkInst.receiveShadow = false;

        const lowerInst = new THREE.InstancedMesh(
          assets.lowerCanopyGeo,
          assets.lowerCanopyMat,
          list.length,
        );
        lowerInst.castShadow = true;
        lowerInst.receiveShadow = false;

        const crownInst = new THREE.InstancedMesh(
          assets.crownCanopyGeo,
          assets.crownCanopyMat,
          list.length,
        );
        crownInst.castShadow = true;
        crownInst.receiveShadow = false;

        for (let i = 0; i < list.length; i++) {
          const tr = list[i];
          tr.trunkRef = {
            mesh: trunkInst,
            index: i,
            localX: 0,
            localY: 0,
            localZ: 0,
            localScale: tr.scale,
            localScaleY: tr.scaleY,
          };
          tr.leafRefs = [
            {
              mesh: lowerInst,
              index: i,
              localX: 0,
              localY: 0,
              localZ: 0,
              localScale: tr.scale,
              localScaleY: tr.scaleY,
            },
            {
              mesh: crownInst,
              index: i,
              localX: 0,
              localY: 0,
              localZ: 0,
              localScale: tr.scale,
              localScaleY: tr.scaleY,
            },
          ];
          applyTreeTransform(tr, 0, 0, false);
        }

        allInsts.push(trunkInst, lowerInst, crownInst);
      }

      for (let m = 0; m < allInsts.length; m++) {
        const im = allInsts[m];
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        if (im.boundingSphere) im.boundingSphere.radius += 3.5;
        im.frustumCulled = true;
        im.matrixAutoUpdate = false;
        im.updateMatrix();
        scene.add(im);
      }
    }
  }

  // =========================================================================
  // 7–9. UPGRADED 3D BOSS FIGHT ARENAS (SHRINE, SUNKEN TIDE & ECLIPSE SANCTUM)
  // =========================================================================
  const bossArenas = buildBossArenas(
    scene,
    toonGradientMap,
    addCollider,
    createAnimeTree,
    createWaterShaderMat,
    rng,
  );
  const {
    shrineRuneRing,
    waterRuneRing,
    eclipseRuneRing,
    waterBarrierMesh,
    eclipseBarrierMesh,
    sanctumWaterMat,
    sakuraPetals,
    monsoonRain,
    eclipseMist,
    goldenFireflies,
  } = bossArenas;

  // =========================================================================
  // 10. TREES (EXACT ORIGINAL) & BOULDERS
  // =========================================================================
  {
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = toonMat(0x7b8794);

    const isInsideAnyLandmark = (x: number, z: number, pad = 2.0) =>
      Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ) < WATERFALL_ZONE.sanctuaryRadius + pad ||
      Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z) < LANDMARK_ZONES.neRuins.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z) < LANDMARK_ZONES.eastCamp.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.southGlade.x, z - LANDMARK_ZONES.southGlade.z) < LANDMARK_ZONES.southGlade.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z) < LANDMARK_ZONES.westStones.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.neHighlandArch.x, z - LANDMARK_ZONES.neHighlandArch.z) < LANDMARK_ZONES.neHighlandArch.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.nwTimberMill.x, z - LANDMARK_ZONES.nwTimberMill.z) < LANDMARK_ZONES.nwTimberMill.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.swOrchardWell.x, z - LANDMARK_ZONES.swOrchardWell.z) < LANDMARK_ZONES.swOrchardWell.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.eastCrystalCavern.x, z - LANDMARK_ZONES.eastCrystalCavern.z) < LANDMARK_ZONES.eastCrystalCavern.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.southWaystone.x, z - LANDMARK_ZONES.southWaystone.z) < LANDMARK_ZONES.southWaystone.radius + pad ||
      Math.hypot(x - SAMURAI_CAMP_ZONE.x, z - SAMURAI_CAMP_ZONE.z) < SAMURAI_CAMP_ZONE.radius + pad;

    // Expanded Whispering Forest density
    for (let i = 0; i < 48; i++) {
      const angle = rng() * Math.PI * 2;
      const rad = 4 + rng() * 36;
      const x = -50 + Math.cos(angle) * rad;
      const z = -28 + Math.sin(angle) * rad;
      if (
        Math.abs(x) > 136 ||
        Math.abs(z) > 136 ||
        Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 31 ||
        Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < VILLAGE_ZONE.radius + 2 ||
        isInsideAnyLandmark(x, z, 2.5) ||
        getPathFactor(x, z) > 0.25 ||
        getTerrainSlope(x, z) > 0.55
      ) {
        continue;
      }
      createAnimeTree(x, z, 0.85 + rng() * 0.65, false);
    }

    // Lush Multi-Ring Forest Surrounding Solace Haven Village on ALL Sides (using untouched createAnimeTree!)
    {
      const vx = VILLAGE_ZONE.x;
      const vz = VILLAGE_ZONE.z;
      const entryAngle = Math.atan2(0 - vz, 0 - vx); // main NE road from Central Plaza

      const rings: { count: number; rMin: number; rMax: number; blossomChance: number }[] = [
        { count: 24, rMin: 39.0, rMax: 44.5, blossomChance: 0.28 },
        { count: 26, rMin: 48.0, rMax: 60.0, blossomChance: 0.14 },
      ];
      for (const ring of rings) {
        for (let i = 0; i < ring.count; i++) {
          const baseAng = (i / ring.count) * Math.PI * 2 + (rng() - 0.5) * 0.14;
          let diff = baseAng - entryAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          // Keep the main NE entrance road clear and inviting
          if (Math.abs(diff) < 0.24) continue;

          const rad = lerp(ring.rMin, ring.rMax, rng());
          const tx = vx + Math.cos(baseAng) * rad;
          const tz = vz + Math.sin(baseAng) * rad;
          if (
            Math.abs(tx) > 142 ||
            Math.abs(tz) > 142 ||
            getTerrainHeight(tx, tz) < CONFIG.LAKE_WATER_Y + 0.9 ||
            isInsideAnyLandmark(tx, tz, 1.5) ||
            getPathFactor(tx, tz) > 0.25
          ) {
            continue;
          }
          createAnimeTree(tx, tz, 0.95 + rng() * 0.58, rng() < ring.blossomChance);
        }
      }
    }

    // Wide Valley-Wide Trees filling every outer meadow & hillside across the 320x320 map
    for (let i = 0; i < 105; i++) {
      const x = (rng() - 0.5) * 278;
      const z = (rng() - 0.5) * 278;
      const y = getTerrainHeight(x, z);
      if (
        y < CONFIG.LAKE_WATER_Y + 0.9 ||
        Math.hypot(x, z) < 18 ||
        Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < 35 ||
        Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < 33 ||
        Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 33 ||
        Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < VILLAGE_ZONE.radius + 4 ||
        isInsideAnyLandmark(x, z, 2.0) ||
        getPathFactor(x, z) > 0.22 ||
        getTerrainSlope(x, z) > 0.52
      ) {
        continue;
      }
      createAnimeTree(x, z, 0.85 + rng() * 0.6, rng() < 0.12);
    }

    // Natural Valley Boulders instanced into a single GPU draw call
    const boulderMats: THREE.Matrix4[] = [];
    const boulderDummy = new THREE.Object3D();
    for (let i = 0; i < 52; i++) {
      const x = (rng() - 0.5) * 272;
      const z = (rng() - 0.5) * 272;
      const y = getTerrainHeight(x, z);
      if (
        Math.hypot(x, z) < 16 ||
        Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < 32 ||
        Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < 32 ||
        Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 32 ||
        Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < VILLAGE_ZONE.radius + 3 ||
        isInsideAnyLandmark(x, z, 1.0) ||
        getPathFactor(x, z) > 0.3 ||
        y < CONFIG.LAKE_WATER_Y - 0.2
      ) {
        continue;
      }
      const s = 0.8 + rng() * 1.5;
      boulderDummy.position.set(x, y + s * 0.32, z);
      boulderDummy.scale.set(s * 1.2, s * 0.8, s);
      boulderDummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      boulderDummy.updateMatrix();
      boulderMats.push(boulderDummy.matrix.clone());
      addCollider(x, z, s * 0.95);
    }
    if (boulderMats.length > 0) {
      const boulderInst = new THREE.InstancedMesh(rockGeo, rockMat, boulderMats.length);
      for (let i = 0; i < boulderMats.length; i++) {
        boulderInst.setMatrixAt(i, boulderMats[i]);
      }
      boulderInst.instanceMatrix.needsUpdate = true;
      boulderInst.castShadow = true;
      boulderInst.receiveShadow = true;
      boulderInst.computeBoundingSphere();
      boulderInst.frustumCulled = true;
      boulderInst.matrixAutoUpdate = false;
      boulderInst.updateMatrix();
      scene.add(boulderInst);
    }
  }

  // =========================================================================
  // 10B. EXPANDED SOLACE HAVEN SANCTUARY VILLAGE (SOUTH-WEST MEADOW)
  // =========================================================================
  const village = buildSolaceHavenVillage(scene, toonGradientMap, addCollider, rng);
  // Frame Solace Haven's grand entrance road with untouched original sakura blossom trees!
  createAnimeTree(VILLAGE_ZONE.x + 27.5, VILLAGE_ZONE.z - 19.5, 1.4, true);
  createAnimeTree(VILLAGE_ZONE.x + 15.2, VILLAGE_ZONE.z - 31.0, 1.32, true);
  createAnimeTree(VILLAGE_ZONE.x - 10.5, VILLAGE_ZONE.z + 25.5, 1.25, true);
  createAnimeTree(VILLAGE_ZONE.x + 25.5, VILLAGE_ZONE.z + 21.0, 1.28, true);

  // =========================================================================
  // 10C. HANDCRAFTED SCENIC VALLEY LANDMARKS FILLING ALL OUTER QUADRANTS
  // =========================================================================
  const landmarks = buildValleyLandmarks(scene, toonGradientMap, addCollider, createAnimeTree, rng);

  // =========================================================================
  // 10D. EMERALD CASCADE 3D WATERFALL SANCTUARY & EXCLUSIVE EXOTIC FLORA
  // =========================================================================
  const waterfallSanctuary = buildWaterfallSanctuary(
    scene,
    toonGradientMap,
    addCollider,
    createWaterShaderMat,
    rng,
  );

  // =========================================================================
  // 10E. NATURAL PERIMETER CLIFF CRAGS & ALPINE PINE BORDER
  // Breaks up the distant horizon silhouette into organic rocky mountain spurs
  // while framing the ±144 playable valley frontier naturally (static-batched).
  // =========================================================================
  {
    const cragMatDark = toonMat(0x525e6c);
    const cragMatMid = toonMat(0x647282);
    const cragMossCapMat = toonMat(0x2e643a);
    const alpineTrunkMat = toonMat(0x5b3d28);
    const alpinePineDeepMat = toonMat(0x1f5531);
    const alpinePineMidMat = toonMat(0x2a6c3c);

    const cragGeoA = new THREE.DodecahedronGeometry(1.0, 0);
    const cragGeoB = new THREE.ConeGeometry(1.0, 2.2, 6);
    const pineTrunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 2.2, 6);
    const pineTierLowGeo = new THREE.ConeGeometry(2.1, 3.6, 7);
    const pineTierMidGeo = new THREE.ConeGeometry(1.62, 3.1, 7);
    const pineTierTopGeo = new THREE.ConeGeometry(1.08, 2.6, 6);

    const addBorderCrag = (bx: number, bz: number, scaleXZ: number, scaleY: number, isSpire: boolean) => {
      // Keep the Emerald Waterfall cliff face open & unobstructed
      if (Math.hypot(bx - WATERFALL_ZONE.cliffX, bz - WATERFALL_ZONE.cliffZ) < 17.5) return;
      const by = getTerrainHeight(bx, bz);
      const mesh = new THREE.Mesh(
        isSpire ? cragGeoB : cragGeoA,
        rng() > 0.45 ? cragMatMid : cragMatDark,
      );
      mesh.scale.set(
        scaleXZ * (0.85 + rng() * 0.4),
        scaleY,
        scaleXZ * (0.85 + rng() * 0.4),
      );
      mesh.position.set(bx, by + (isSpire ? scaleY * 0.42 : scaleY * 0.28) - 1.4, bz);
      mesh.rotation.set((rng() - 0.5) * 0.28, rng() * Math.PI * 2, (rng() - 0.5) * 0.28);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      scene.add(mesh);

      // Occasional mossy granite shoulder boulder beside larger spires
      if (rng() > 0.52) {
        const cap = new THREE.Mesh(cragGeoA, rng() > 0.5 ? cragMossCapMat : cragMatDark);
        const capS = scaleXZ * (0.48 + rng() * 0.28);
        cap.scale.set(capS * 1.15, capS * 0.7, capS);
        cap.position.set(
          bx + (rng() - 0.5) * scaleXZ * 1.2,
          by + capS * 0.25 - 0.6,
          bz + (rng() - 0.5) * scaleXZ * 1.2,
        );
        cap.rotation.set(rng() * 0.5, rng() * Math.PI * 2, rng() * 0.5);
        scene.add(cap);
      }
    };

    const addAlpinePine = (px: number, pz: number, s: number) => {
      if (Math.hypot(px - WATERFALL_ZONE.poolX, pz - WATERFALL_ZONE.poolZ) < 28.0) return;
      const py = getTerrainHeight(px, pz);
      const g = new THREE.Group();
      g.position.set(px, py - 0.35, pz);
      g.rotation.set((rng() - 0.5) * 0.08, rng() * Math.PI * 2, (rng() - 0.5) * 0.08);
      g.scale.setScalar(s);

      const trunk = new THREE.Mesh(pineTrunkGeo, alpineTrunkMat);
      trunk.position.y = 1.05;
      g.add(trunk);

      const leafMat = rng() > 0.48 ? alpinePineDeepMat : alpinePineMidMat;
      const t1 = new THREE.Mesh(pineTierLowGeo, leafMat);
      t1.position.y = 3.1;
      g.add(t1);

      const t2 = new THREE.Mesh(pineTierMidGeo, leafMat);
      t2.position.y = 5.0;
      t2.rotation.y = 0.45;
      g.add(t2);

      const t3 = new THREE.Mesh(pineTierTopGeo, alpinePineMidMat);
      t3.position.y = 6.75;
      t3.rotation.y = 0.9;
      g.add(t3);

      scene.add(g);
    };

    // Walk all 4 perimeter edges with irregular spacing, varied crags, and alpine pines
    const sides: Array<{ axis: 'x' | 'z'; sign: 1 | -1 }> = [
      { axis: 'z', sign: -1 },
      { axis: 'z', sign: 1 },
      { axis: 'x', sign: -1 },
      { axis: 'x', sign: 1 },
    ];

    for (const side of sides) {
      // Sculpted rocky cliff buttresses & crag spires along 146..158
      for (let t = -152; t <= 152; t += 14.5) {
        const along = clamp(t + (rng() - 0.5) * 8.0, -157, 157);
        const depth = 146.5 + rng() * 11.5;
        const bx = side.axis === 'x' ? side.sign * depth : along;
        const bz = side.axis === 'z' ? side.sign * depth : along;
        const isSpire = rng() > 0.42;
        const sXZ = 3.8 + rng() * 4.8;
        const sY = isSpire ? 5.5 + rng() * 8.5 : 3.2 + rng() * 5.2;
        addBorderCrag(bx, bz, sXZ, sY, isSpire);
      }

      // Layered foothill alpine pines softening the border transition (139..154)
      for (let t = -148; t <= 148; t += 12.2) {
        const along = clamp(t + (rng() - 0.5) * 7.5, -154, 154);
        const depth = 139.5 + rng() * 14.5;
        const px = side.axis === 'x' ? side.sign * depth : along;
        const pz = side.axis === 'z' ? side.sign * depth : along;
        // Avoid placing pines inside distant landmarks near the edges
        if (Math.hypot(px - LANDMARK_ZONES.eastCrystalCavern.x, pz - LANDMARK_ZONES.eastCrystalCavern.z) < 16) continue;
        if (Math.hypot(px - LANDMARK_ZONES.swOrchardWell.x, pz - LANDMARK_ZONES.swOrchardWell.z) < 16) continue;
        if (Math.hypot(px - LANDMARK_ZONES.nwTimberMill.x, pz - LANDMARK_ZONES.nwTimberMill.z) < 16) continue;
        if (Math.hypot(px - LANDMARK_ZONES.neHighlandArch.x, pz - LANDMARK_ZONES.neHighlandArch.z) < 16) continue;
        addAlpinePine(px, pz, 0.85 + rng() * 0.72);
      }
    }
  }

  // Finalize all registered trees (forest, village, landmarks, arenas) into 2x2 instanced quadrants
  finalizeInstancedTrees();

  // =========================================================================
  // 11. UPGRADED RANDOMIZED ORGANIC GRASS & WILDFLOWERS
  // =========================================================================
  const { grassMat } = buildInstancedFoliage(scene, rng);

  // =========================================================================
  // 12. AMBIENT VALLEY PARTICLES
  // =========================================================================
  const pCount = 210;
  const pGeo = new THREE.BufferGeometry();
  const positions = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    positions[i * 3] = (rng() - 0.5) * 220;
    positions[i * 3 + 1] = 2 + rng() * 18;
    positions[i * 3 + 2] = (rng() - 0.5) * 220;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const ambientParticles = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({ color: 0xffe8a3, size: 0.26, transparent: true, opacity: 0.72 }),
  );
  markDynamic(ambientParticles);
  scene.add(ambientParticles);

  // =========================================================================
  // 12A. SAMURAI GROUP ENCAMPMENT & TIMBER SHELTER
  // =========================================================================
  const samuraiCamp = buildSamuraiCamp(scene, toonGradientMap, addCollider, rng);

  // =========================================================================
  // 12B. STATIC ARCHITECTURE BATCHING & MATRIX FREEZE (MASSIVE DRAW-CALL CUT!)
  // =========================================================================
  batchStaticMeshes(scene, [scene], { cellSize: 56, minShadowRadius: 0.42 });
  freezeStaticMatrices(scene);

  // =========================================================================
  // 12C. LIVING WORLD & WILDLIFE (BIRDS, BUTTERFLIES, NIGHT FIREFLIES, FISH)
  // =========================================================================
  const wildlife = buildLivingWorldWildlife(scene, rng);

  // =========================================================================
  // 12D. 3D TELEPORT WAYPOINT CRYSTALS (GENSHIN-STYLE FLOATING AETHER SPIRES)
  // =========================================================================
  const waypointSpireRefs: { spire: THREE.Mesh; ring: THREE.Mesh; baseY: number; phase: number }[] = [];
  {
    const wpPedestalGeo = new THREE.CylinderGeometry(0.68, 0.92, 0.42, 8);
    const wpRimGeo = new THREE.TorusGeometry(0.76, 0.045, 6, 16);
    const wpSpireGeo = new THREE.OctahedronGeometry(0.44, 0);
    const wpHaloGeo = new THREE.TorusGeometry(0.68, 0.032, 6, 24);
    const wpPedMat = toonMat(0x7c8a9b);
    const wpGoldMat = new THREE.MeshStandardMaterial({
      color: 0xf5c542,
      roughness: 0.24,
      metalness: 0.85,
      emissive: 0x6b4700,
      emissiveIntensity: 0.22,
    });
    const wpCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.88,
      roughness: 0.14,
      metalness: 0.18,
      clearcoat: 1.0,
      flatShading: true,
    });
    const wpHaloMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.82,
    });

    TELEPORT_WAYPOINTS.forEach((wp, idx) => {
      if (!wp.needs3DCrystal) return;
      const wy = getTerrainHeight(wp.x, wp.z);

      const base = new THREE.Mesh(wpPedestalGeo, wpPedMat);
      base.position.set(wp.x, wy + 0.18, wp.z);
      base.castShadow = true;
      base.receiveShadow = true;
      base.matrixAutoUpdate = false;
      base.updateMatrix();
      scene.add(base);

      const rim = new THREE.Mesh(wpRimGeo, wpGoldMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(wp.x, wy + 0.4, wp.z);
      rim.matrixAutoUpdate = false;
      rim.updateMatrix();
      scene.add(rim);

      const spire = new THREE.Mesh(wpSpireGeo, wpCrystalMat);
      spire.scale.set(0.62, 1.95, 0.62);
      spire.position.set(wp.x, wy + 1.85, wp.z);
      spire.castShadow = true;
      scene.add(spire);

      const halo = new THREE.Mesh(wpHaloGeo, wpHaloMat);
      halo.rotation.x = Math.PI * 0.44;
      halo.position.set(wp.x, wy + 1.85, wp.z);
      scene.add(halo);

      addCollider(wp.x, wp.z, 0.85);
      waypointSpireRefs.push({ spire, ring: halo, baseY: wy + 1.85, phase: idx * 1.4 });
    });
  }

  const updateLandmarksAndWaypoints = (dt: number, elapsed: number) => {
    landmarks.update(dt, elapsed);
    samuraiCamp.update(dt, elapsed);
    for (let i = 0; i < waypointSpireRefs.length; i++) {
      const ref = waypointSpireRefs[i];
      const bob = Math.sin(elapsed * 2.1 + ref.phase) * 0.16;
      ref.spire.position.y = ref.baseY + bob;
      ref.spire.rotation.y = elapsed * 1.15 + ref.phase;
      ref.ring.position.y = ref.baseY + bob;
      ref.ring.rotation.z = -elapsed * 1.45 + ref.phase;
    }
  };

  // =========================================================================
  // 13. LIVE WORLD SKY BEAMS
  // =========================================================================
  function spawnSkyBeam(fromX: number, fromY: number, fromZ: number, colorHex: number) {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.1, 48, 12, 1, true), mat);
    pillar.position.set(fromX, fromY + 24, fromZ);
    group.add(pillar);

    const pY = getTerrainHeight(0, 0) + 3.4;
    const p0 = new THREE.Vector3(fromX, fromY + 2.5, fromZ);
    const p1 = new THREE.Vector3(fromX * 0.5, Math.max(fromY, pY) + 38, fromZ * 0.5);
    const p2 = new THREE.Vector3(0, pY, 0);
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    const arcGeo = new THREE.TubeGeometry(curve, 32, 0.42, 8, false);
    const arcMesh = new THREE.Mesh(arcGeo, mat);
    group.add(arcMesh);

    scene.add(group);
    skyBeams.push(group);
  }

  function clearSkyBeams() {
    for (let i = 0; i < skyBeams.length; i++) {
      const grp = skyBeams[i];
      grp.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      scene.remove(grp);
    }
    skyBeams.length = 0;
  }

  function triggerTreeHit(tree: WorldTree, dirX: number, dirZ: number) {
    const len = Math.hypot(dirX, dirZ) || 1;
    tree.hitDirX = dirX / len;
    tree.hitDirZ = dirZ / len;
    tree.hitShake = 1.0;
    tree.shakePhase = 0;
    if (!shakingTrees.includes(tree)) {
      shakingTrees.push(tree);
    }
  }

  function updateTrees(dt: number) {
    for (let i = shakingTrees.length - 1; i >= 0; i--) {
      const tree = shakingTrees[i];
      tree.shakePhase += dt * 28.0;
      tree.hitShake = Math.max(0, tree.hitShake - dt * 2.5);
      if (tree.hitShake <= 0.001) {
        applyTreeTransform(tree, 0, 0, true);
        tree.hitShake = 0;
        shakingTrees.splice(i, 1);
      } else {
        const amp = Math.sin(tree.shakePhase) * tree.hitShake * tree.hitShake * 0.075;
        applyTreeTransform(tree, tree.hitDirZ * amp, -tree.hitDirX * amp, true);
      }
    }
  }

  return {
    colliders,
    trees,
    clouds,
    cloudMat,
    monolithGroup,
    monolithRings,
    monolithButtresses,
    monolithInnerCore,
    monolithBeacon,
    monolithShardMeshes,
    monolithCrystalMesh,
    shrineRuneRing,
    waterRuneRing,
    eclipseRuneRing,
    waterBarrierMesh,
    eclipseBarrierMesh,
    skyBeams,
    sakuraPetals,
    monsoonRain,
    eclipseMist,
    goldenFireflies,
    ambientParticles,
    lakeWaterMat,
    sanctumWaterMat,
    grassMat,
    mountainMatNear,
    mountainMatFar,
    village,
    updateLandmarks: updateLandmarksAndWaypoints,
    updateWaterfall: waterfallSanctuary.update,
    updateBossArenas: bossArenas.update,
    updateWildlife: wildlife.update,
    triggerTreeHit,
    updateTrees,
    spawnSkyBeam,
    clearSkyBeams,
  };
}
