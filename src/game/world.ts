import * as THREE from 'three';
import {
  ATMOSPHERE,
  BRIDGE,
  CONFIG,
  ECLIPSE_ARENA,
  LANDMARK_ZONES,
  SHRINE_ARENA,
  VILLAGE_ZONE,
  WATER_ARENA,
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
import { buildValleyLandmarks } from './landmarks';
import { VillageHandles, buildSolaceHavenVillage } from './village';

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface WorldHandles {
  colliders: Collider[];
  clouds: THREE.Group[];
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
  spawnSkyBeam: (fromX: number, fromY: number, fromZ: number, colorHex: number) => void;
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
): WorldHandles {
  const colliders: Collider[] = [];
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
  ) {
    const geo = new THREE.CylinderGeometry(radiusMin, radiusMax, 1, segments, 1, true);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const angle = Math.atan2(z, x);
        const ridge =
          Math.sin(angle * 7 + 0.5) * 0.45 +
          Math.sin(angle * 13 - 1.2) * 0.3 +
          Math.cos(angle * 23 + 2.1) * 0.18 +
          Math.sin(angle * 37) * 0.08;
        pos.setY(i, lerp(heightMin, heightMax, clamp(ridge * 0.5 + 0.5, 0, 1)));
      } else {
        pos.setY(i, -12);
      }
    }
    geo.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    scene.add(new THREE.Mesh(geo, mat));
  }

  createRidgeRing(225, 270, 26, 62, 96, mountainMatNear);
  createRidgeRing(285, 345, 45, 98, 96, mountainMatFar);

  // =========================================================================
  // 2. HYBRID TERRAIN (320x320)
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

    const cMeadow1 = new THREE.Color(0x52a83c);
    const cMeadow2 = new THREE.Color(0x6ec246);
    const cMeadowDeep = new THREE.Color(0x3a8532);
    const cForestFloor = new THREE.Color(0x286631);
    const cPath = new THREE.Color(0xbd9862);
    const cRock = new THREE.Color(0x6f7c8a);
    const cPlazaStone = new THREE.Color(0xaab6c6);
    const cArenaStone = new THREE.Color(0x828ea0);
    const cSanctumBed = new THREE.Color(0x2f8f99);
    const cEclipseSlate = new THREE.Color(0x35254d);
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

      tempCol.copy(cMeadow1).lerp(cMeadow2, n1 * 0.75).lerp(cMeadowDeep, n2 * 0.35);

      const distForest = Math.hypot(x + 55, z + 35);
      tempCol.lerp(cForestFloor, (1.0 - smoothstep(16, 42, distForest)) * 0.72);

      tempCol.lerp(cPath, pathF * 0.88);
      tempCol.lerp(cPlazaStone, (1.0 - smoothstep(10.5, 13.5, Math.hypot(x, z))) * 0.78);
      tempCol.lerp(
        cArenaStone,
        (1.0 - smoothstep(22.0, 26.5, Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z))) * 0.85,
      );

      const distWater = Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z);
      tempCol.lerp(cSanctumBed, (1.0 - smoothstep(22.0, 29.0, distWater)) * 0.85);

      const distEclipse = Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z);
      tempCol.lerp(cEclipseSlate, (1.0 - smoothstep(22.0, 28.5, distEclipse)) * 0.9);

      const distVillage = Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z);
      tempCol.lerp(cPath, (1.0 - smoothstep(16.0, 38.0, distVillage)) * 0.38);

      const distNeRuins = Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z);
      tempCol.lerp(cArenaStone, (1.0 - smoothstep(9.0, 16.0, distNeRuins)) * 0.55);

      const distEastCamp = Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z);
      tempCol.lerp(cPath, (1.0 - smoothstep(7.0, 14.5, distEastCamp)) * 0.52);

      const distWestStones = Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z);
      tempCol.lerp(cForestFloor, (1.0 - smoothstep(9.5, 17.5, distWestStones)) * 0.62);

      if (slope > 0.42) {
        tempCol.lerp(cRock, smoothstep(0.42, 0.85, slope) * 0.9);
      }

      colors[i * 3] = tempCol.r;
      colors[i * 3 + 1] = tempCol.g;
      colors[i * 3 + 2] = tempCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradientMap }),
    );
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // =========================================================================
  // 3. CLOUDS
  // =========================================================================
  {
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xf4f8fc, transparent: true, opacity: 0.85 });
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
  // 6. EXACT ORIGINAL ANIME TREE BUILDER (UNTOUCHED AS REQUESTED!)
  // =========================================================================
  const treeCache: {
    trunkGeo?: THREE.CylinderGeometry;
    leafGeo?: THREE.IcosahedronGeometry;
    trunkMat?: THREE.MeshToonMaterial;
    leafMats?: THREE.MeshToonMaterial[];
    blossomMats?: THREE.MeshToonMaterial[];
  } = {};

  function createAnimeTree(x: number, z: number, scale: number, blossom: boolean) {
    if (!treeCache.trunkGeo) {
      treeCache.trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 3.2, 7);
      treeCache.leafGeo = new THREE.IcosahedronGeometry(1, 1);
      treeCache.trunkMat = toonMat(0x6b4426);
      treeCache.leafMats = [toonMat(0x3f9a45), toonMat(0x4caf50), toonMat(0x2f7d3a)];
      treeCache.blossomMats = [toonMat(0xf9a8d4), toonMat(0xfbcfe8), toonMat(0xf472b6)];
    }
    const group = new THREE.Group();
    group.position.set(x, getTerrainHeight(x, z), z);
    group.rotation.y = rng() * Math.PI * 2;

    const trunk = new THREE.Mesh(treeCache.trunkGeo, treeCache.trunkMat);
    trunk.position.y = 1.6 * scale;
    trunk.scale.setScalar(scale);
    trunk.castShadow = true;
    group.add(trunk);

    const mats = blossom ? treeCache.blossomMats! : treeCache.leafMats!;
    const puffs = [
      { x: 0.0, y: 4.1, z: 0.0, r: 1.85 },
      { x: 0.95, y: 3.5, z: 0.35, r: 1.35 },
      { x: -0.85, y: 3.6, z: -0.4, r: 1.4 },
    ];
    puffs.forEach((pf, i) => {
      const m = new THREE.Mesh(treeCache.leafGeo, mats[i % mats.length]);
      m.position.set(pf.x * scale, pf.y * scale, pf.z * scale);
      m.scale.setScalar(pf.r * scale);
      m.castShadow = true;
      group.add(m);
    });

    scene.add(group);
    addCollider(x, z, 0.58 * scale);
  }

  // =========================================================================
  // 7. BOSS 1 ARENA — SHRINE MOUNTAIN PLATEAU
  // =========================================================================
  let shrineRuneRing: THREE.Group;
  let sakuraPetals: THREE.Points;
  {
    const ay = SHRINE_ARENA.plateauY;
    const stoneFloorMat = toonMat(0x7c8594);
    const darkShrineMat = toonMat(0x525b69);
    const shrineRedMat = toonMat(0xc83232);
    const fireMat = new THREE.MeshBasicMaterial({ color: 0xff8c38 });

    const arenaDisk = new THREE.Mesh(new THREE.CylinderGeometry(23.5, 24.4, 0.4, 36), stoneFloorMat);
    arenaDisk.position.set(SHRINE_ARENA.x, ay - 0.15, SHRINE_ARENA.z);
    arenaDisk.receiveShadow = true;
    scene.add(arenaDisk);

    shrineRuneRing = new THREE.Group();
    shrineRuneRing.position.set(SHRINE_ARENA.x, ay + 0.08, SHRINE_ARENA.z);
    const runeMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
    });
    const rOuter = new THREE.Mesh(new THREE.RingGeometry(21.4, 22.0, 48), runeMat);
    rOuter.rotation.x = -Math.PI / 2;
    const rInner = new THREE.Mesh(new THREE.RingGeometry(6.8, 7.2, 32), runeMat);
    rInner.rotation.x = -Math.PI / 2;
    shrineRuneRing.add(rOuter, rInner);
    scene.add(shrineRuneRing);

    const torii = new THREE.Group();
    torii.position.set(SHRINE_ARENA.x, ay, SHRINE_ARENA.z + 25.5);
    const colGeo = new THREE.CylinderGeometry(0.36, 0.44, 6.8, 10);
    const leftCol = new THREE.Mesh(colGeo, shrineRedMat);
    leftCol.position.set(-3.4, 3.4, 0);
    leftCol.castShadow = true;
    const rightCol = leftCol.clone();
    rightCol.position.x = 3.4;

    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.62, 0.85), shrineRedMat);
    topBeam.position.set(0, 6.65, 0);
    topBeam.castShadow = true;
    const subBeam = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.42, 0.56), shrineRedMat);
    subBeam.position.set(0, 5.4, 0);
    torii.add(leftCol, rightCol, topBeam, subBeam);
    scene.add(torii);
    addCollider(SHRINE_ARENA.x - 3.4, SHRINE_ARENA.z + 25.5, 0.7);
    addCollider(SHRINE_ARENA.x + 3.4, SHRINE_ARENA.z + 25.5, 0.7);

    const pillarCount = 12;
    for (let i = 0; i < pillarCount; i++) {
      const angle = (i / pillarCount) * Math.PI * 2;
      if (Math.abs(angle - Math.PI * 0.5) < 0.42) continue;
      const px = SHRINE_ARENA.x + Math.cos(angle) * 23.2;
      const pz = SHRINE_ARENA.z + Math.sin(angle) * 23.2;
      const h = i % 2 === 0 ? 4.4 : 2.6;
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, h, 8), darkShrineMat);
      pil.position.set(px, ay + h * 0.5, pz);
      pil.castShadow = true;
      scene.add(pil);
      addCollider(px, pz, 0.75);

      if (i % 2 === 1) {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.35, 0.45, 8), darkShrineMat);
        bowl.position.set(px, ay + h + 0.15, pz);
        const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), fireMat);
        flame.position.set(px, ay + h + 0.65, pz);
        scene.add(bowl, flame);
      }
    }

    createAnimeTree(SHRINE_ARENA.x, SHRINE_ARENA.z - 25.5, 1.9, true);

    const pCount = 85;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = SHRINE_ARENA.x + (rng() - 0.5) * 44;
      pPos[i * 3 + 1] = ay + 1 + rng() * 14;
      pPos[i * 3 + 2] = SHRINE_ARENA.z + (rng() - 0.5) * 44;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    sakuraPetals = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: 0xf9a8d4, size: 0.34, transparent: true, opacity: 0.88 }),
    );
    scene.add(sakuraPetals);
  }

  // =========================================================================
  // 8. BOSS 2 ARENA — SUNKEN TIDE SANCTUM
  // =========================================================================
  let sanctumWaterMat: THREE.ShaderMaterial;
  let waterRuneRing: THREE.Group;
  let monsoonRain: THREE.Points;
  {
    const cx = WATER_ARENA.x;
    const cz = WATER_ARENA.z;
    const fy = WATER_ARENA.floorY;
    const wy = WATER_ARENA.waterY;

    const mossyStoneMat = toonMat(0x5b7c82);
    const archStoneMat = toonMat(0x7c939e);
    const hydroCrystalMat = new THREE.MeshToonMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.78,
      gradientMap: toonGradientMap,
    });
    const lotusPadMat = toonMat(0x2d8a56);
    const lotusFlowerMat = toonMat(0xf9a8d4);

    const waterDiskGeo = new THREE.CircleGeometry(WATER_ARENA.radius + 3.2, 64);
    waterDiskGeo.rotateX(-Math.PI / 2);
    sanctumWaterMat = createWaterShaderMat(0x0284c7, 0x2de0d0, 0.54, 0.92);
    const waterDisk = new THREE.Mesh(waterDiskGeo, sanctumWaterMat);
    waterDisk.position.set(cx, wy, cz);
    scene.add(waterDisk);

    const floorDisk = new THREE.Mesh(new THREE.CylinderGeometry(22.5, 23.2, 0.32, 36), mossyStoneMat);
    floorDisk.position.set(cx, fy - 0.08, cz);
    floorDisk.receiveShadow = true;
    scene.add(floorDisk);

    waterRuneRing = new THREE.Group();
    waterRuneRing.position.set(cx, fy + 0.11, cz);
    const runeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.62,
    });
    const rOuter = new THREE.Mesh(new THREE.RingGeometry(20.6, 21.3, 48), runeMat);
    rOuter.rotation.x = -Math.PI / 2;
    const rInner = new THREE.Mesh(new THREE.RingGeometry(7.0, 7.5, 36), runeMat);
    rInner.rotation.x = -Math.PI / 2;
    waterRuneRing.add(rOuter, rInner);
    scene.add(waterRuneRing);

    const stepMat = toonMat(0x8899a6);
    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      const sx = lerp(49, 63, t) + Math.sin(i * 1.4) * 0.6;
      const sz = lerp(38, 51, t) - Math.cos(i * 1.4) * 0.5;
      const sy = getTerrainHeight(sx, sz);
      const step = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.3, 0.25, 7), stepMat);
      step.position.set(sx, sy + 0.05, sz);
      step.receiveShadow = true;
      scene.add(step);
    }

    const entryAngle = Math.atan2(36 - cz, 47 - cx);
    const ax = cx + Math.cos(entryAngle) * 24.5;
    const az = cz + Math.sin(entryAngle) * 24.5;
    const archGroup = new THREE.Group();
    archGroup.position.set(ax, getTerrainHeight(ax, az), az);
    archGroup.rotation.y = -entryAngle + Math.PI * 0.5;

    const aColGeo = new THREE.CylinderGeometry(0.55, 0.72, 6.8, 8);
    const aL = new THREE.Mesh(aColGeo, archStoneMat);
    aL.position.set(-4.0, 3.4, 0);
    aL.castShadow = true;
    const aR = aL.clone();
    aR.position.x = 4.0;
    const aTop = new THREE.Mesh(new THREE.TorusGeometry(4.0, 0.52, 8, 20, Math.PI), archStoneMat);
    aTop.position.set(0, 6.6, 0);
    aTop.castShadow = true;
    const archCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), hydroCrystalMat);
    archCrystal.position.set(0, 10.6, 0);
    archCrystal.scale.set(0.7, 1.4, 0.7);
    archGroup.add(aL, aR, aTop, archCrystal);
    scene.add(archGroup);

    const perimCount = 12;
    for (let i = 0; i < perimCount; i++) {
      const ang = (i / perimCount) * Math.PI * 2;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.48) continue;

      const px = cx + Math.cos(ang) * 24.2;
      const pz = cz + Math.sin(ang) * 24.2;
      const py = getTerrainHeight(px, pz);

      if (i % 2 === 0) {
        const crys = new THREE.Mesh(new THREE.ConeGeometry(0.85, 4.6, 6), hydroCrystalMat);
        crys.position.set(px, py + 2.1, pz);
        crys.rotation.z = (rng() - 0.5) * 0.25;
        crys.castShadow = true;
        scene.add(crys);
        addCollider(px, pz, 0.9);
      } else {
        const h = 3.6 + (i % 3) * 1.1;
        const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.65, h, 8), archStoneMat);
        pil.position.set(px, py + h * 0.5, pz);
        pil.castShadow = true;
        scene.add(pil);
        addCollider(px, pz, 0.8);
      }
    }

    const padGeo = new THREE.CylinderGeometry(0.9, 0.9, 0.06, 12, 1, false, 0, Math.PI * 1.85);
    const blossomGeo = new THREE.ConeGeometry(0.28, 0.32, 6);
    for (let i = 0; i < 16; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 14 + rng() * 9;
      const lx = cx + Math.cos(ang) * rad;
      const lz = cz + Math.sin(ang) * rad;
      const pad = new THREE.Mesh(padGeo, lotusPadMat);
      pad.position.set(lx, wy + 0.04, lz);
      pad.rotation.y = rng() * Math.PI * 2;
      scene.add(pad);
      if (i % 2 === 0) {
        const fl = new THREE.Mesh(blossomGeo, lotusFlowerMat);
        fl.position.set(lx, wy + 0.2, lz);
        fl.rotation.x = Math.PI;
        scene.add(fl);
      }
    }

    const rCount = 180;
    const rGeo = new THREE.BufferGeometry();
    const rPos = new Float32Array(rCount * 3);
    for (let i = 0; i < rCount; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = rng() * 25;
      rPos[i * 3] = cx + Math.cos(ang) * rad;
      rPos[i * 3 + 1] = wy + rng() * 18;
      rPos[i * 3 + 2] = cz + Math.sin(ang) * rad;
    }
    rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
    monsoonRain = new THREE.Points(
      rGeo,
      new THREE.PointsMaterial({ color: 0xbae6fd, size: 0.28, transparent: true, opacity: 0.82 }),
    );
    monsoonRain.visible = false;
    scene.add(monsoonRain);
  }

  // =========================================================================
  // 9. BOSS 3 ARENA — HOLLOW ECLIPSE SANCTUM
  // =========================================================================
  let eclipseRuneRing: THREE.Group;
  let eclipseBarrierMesh: THREE.Mesh;
  let eclipseMist: THREE.Points;
  let goldenFireflies: THREE.Points;
  {
    const cx = ECLIPSE_ARENA.x;
    const cz = ECLIPSE_ARENA.z;
    const fy = ECLIPSE_ARENA.floorY;

    const obsidianMat = toonMat(0x261d38);
    const darkSlateMat = toonMat(0x3a2e52);
    const violetGlowMat = new THREE.MeshBasicMaterial({ color: 0xc084fc });

    const floorDisk = new THREE.Mesh(new THREE.CylinderGeometry(23.0, 23.8, 0.4, 36), darkSlateMat);
    floorDisk.position.set(cx, fy - 0.16, cz);
    floorDisk.receiveShadow = true;
    scene.add(floorDisk);

    eclipseRuneRing = new THREE.Group();
    eclipseRuneRing.position.set(cx, fy + 0.08, cz);
    const runeMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    });
    const rOuter = new THREE.Mesh(new THREE.RingGeometry(21.0, 21.7, 48), runeMat);
    rOuter.rotation.x = -Math.PI / 2;
    const rInner = new THREE.Mesh(new THREE.RingGeometry(7.2, 7.6, 36), runeMat);
    rInner.rotation.x = -Math.PI / 2;
    eclipseRuneRing.add(rOuter, rInner);
    scene.add(eclipseRuneRing);

    const entryAngle = Math.atan2(0 - cz, 0 - cx);
    const ax = cx + Math.cos(entryAngle) * 24.5;
    const az = cz + Math.sin(entryAngle) * 24.5;
    const arch = new THREE.Group();
    arch.position.set(ax, fy, az);
    arch.rotation.y = -entryAngle + Math.PI * 0.5;
    const colGeo = new THREE.CylinderGeometry(0.55, 0.72, 7.5, 6);
    const cL = new THREE.Mesh(colGeo, obsidianMat);
    cL.position.set(-4.2, 3.75, 0);
    cL.castShadow = true;
    const cR = cL.clone();
    cR.position.x = 4.2;
    const haloTop = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.22, 8, 24), violetGlowMat);
    haloTop.position.set(0, 8.2, 0);
    arch.add(cL, cR, haloTop);
    scene.add(arch);

    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.45) continue;

      const px = cx + Math.cos(ang) * 23.8;
      const pz = cz + Math.sin(ang) * 23.8;
      const h = 4.2 + (i % 3) * 1.4;
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, h, 6), obsidianMat);
      pil.position.set(px, fy + h * 0.5 + 0.6, pz);
      pil.castShadow = true;
      scene.add(pil);
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), violetGlowMat);
      cap.position.set(px, fy + h + 1.4, pz);
      scene.add(cap);
      addCollider(px, pz, 0.85);
    }

    const barrierGeo = new THREE.CylinderGeometry(
      ECLIPSE_ARENA.radius + 0.4,
      ECLIPSE_ARENA.radius + 0.4,
      18.0,
      42,
      1,
      true,
    );
    const barrierMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    eclipseBarrierMesh = new THREE.Mesh(barrierGeo, barrierMat);
    eclipseBarrierMesh.position.set(cx, fy + 8.5, cz);
    scene.add(eclipseBarrierMesh);

    const mCount = 110;
    const mGeo = new THREE.BufferGeometry();
    const mPos = new Float32Array(mCount * 3);
    for (let i = 0; i < mCount; i++) {
      const a = rng() * Math.PI * 2;
      const r = rng() * 23;
      mPos[i * 3] = cx + Math.cos(a) * r;
      mPos[i * 3 + 1] = fy + 0.5 + rng() * 12;
      mPos[i * 3 + 2] = cz + Math.sin(a) * r;
    }
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    eclipseMist = new THREE.Points(
      mGeo,
      new THREE.PointsMaterial({ color: 0xd8b4fe, size: 0.34, transparent: true, opacity: 0.72 }),
    );
    scene.add(eclipseMist);

    const fCount = 320;
    const fGeo = new THREE.BufferGeometry();
    const fPos = new Float32Array(fCount * 3);
    for (let i = 0; i < fCount; i++) {
      fPos[i * 3] = (rng() - 0.5) * 240;
      fPos[i * 3 + 1] = 1.5 + rng() * 22;
      fPos[i * 3 + 2] = (rng() - 0.5) * 240;
    }
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    goldenFireflies = new THREE.Points(
      fGeo,
      new THREE.PointsMaterial({ color: 0xfef08a, size: 0.45, transparent: true, opacity: 0.92 }),
    );
    goldenFireflies.visible = false;
    scene.add(goldenFireflies);
  }

  // =========================================================================
  // 10. TREES (EXACT ORIGINAL) & BOULDERS
  // =========================================================================
  {
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = toonMat(0x7b8794);

    const isInsideAnyLandmark = (x: number, z: number, pad = 2.0) =>
      Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z) < LANDMARK_ZONES.neRuins.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.eastCamp.x, z - LANDMARK_ZONES.eastCamp.z) < LANDMARK_ZONES.eastCamp.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.southGlade.x, z - LANDMARK_ZONES.southGlade.z) < LANDMARK_ZONES.southGlade.radius + pad ||
      Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z) < LANDMARK_ZONES.westStones.radius + pad;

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

    // Natural Valley Boulders distributed across the full expanded map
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
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.position.set(x, y + s * 0.32, z);
      rock.scale.set(s * 1.2, s * 0.8, s);
      rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);
      addCollider(x, z, s * 0.95);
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
  scene.add(ambientParticles);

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

  return {
    colliders,
    clouds,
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
    updateLandmarks: landmarks.update,
    spawnSkyBeam,
  };
}
