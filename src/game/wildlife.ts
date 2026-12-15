import * as THREE from 'three';
import {
  CONFIG,
  ECLIPSE_ARENA,
  SHRINE_ARENA,
  VILLAGE_ZONE,
  WATER_ARENA,
  WATERFALL_ZONE,
  clamp,
  getTerrainHeight,
} from './constants';

export interface WildlifeHandles {
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3, nightFactor: number) => void;
}

/**
 * Builds a streamlined 3D soaring bird geometry (sculpted body, forked tail, and twin arched wings)
 * with aWingSpan attribute (0 on body/tail, >0 toward wingtips) for realistic GPU wing flapping.
 */
function create3DBirdGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const wingSpans: number[] = [];
  const shades: number[] = [];
  const indices: number[] = [];
  let vOff = 0;

  const pushTri = (
    a: [number, number, number, number, number],
    b: [number, number, number, number, number],
    c: [number, number, number, number, number],
  ) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    wingSpans.push(a[3], b[3], c[3]);
    shades.push(a[4], b[4], c[4]);
    indices.push(vOff, vOff + 1, vOff + 2);
    vOff += 3;
  };

  // Sculpted aerodynamic body diamond (forward along +Z)
  pushTri([0, 0.04, 0.42, 0, 1.05], [-0.09, 0.0, 0.02, 0, 0.92], [0.09, 0.0, 0.02, 0, 0.92]);
  pushTri([0, 0.04, 0.42, 0, 1.05], [0.09, 0.0, 0.02, 0, 0.92], [0, -0.05, 0.06, 0, 0.78]);
  pushTri([0, 0.04, 0.42, 0, 1.05], [0, -0.05, 0.06, 0, 0.78], [-0.09, 0.0, 0.02, 0, 0.92]);

  // Rear body tapering into swallow-forked tail
  pushTri([-0.09, 0.0, 0.02, 0, 0.9], [0, 0.01, -0.32, 0, 0.85], [0.09, 0.0, 0.02, 0, 0.9]);
  pushTri([-0.06, 0.0, -0.22, 0, 0.82], [-0.14, 0.01, -0.52, 0, 0.76], [0, 0.01, -0.34, 0, 0.84]);
  pushTri([0.06, 0.0, -0.22, 0, 0.82], [0, 0.01, -0.34, 0, 0.84], [0.14, 0.01, -0.52, 0, 0.76]);

  // Twin graceful swept wings (inner segment + outer swept tip for natural gull/swallow bend)
  for (const side of [-1, 1]) {
    // Inner wing
    pushTri(
      [side * 0.07, 0.02, 0.14, 0.06, 0.98],
      [side * 0.56, 0.08, 0.06, 0.55, 1.06],
      [side * 0.07, 0.0, -0.14, 0.06, 0.88],
    );
    pushTri(
      [side * 0.56, 0.08, 0.06, 0.55, 1.06],
      [side * 0.48, 0.04, -0.14, 0.48, 0.94],
      [side * 0.07, 0.0, -0.14, 0.06, 0.88],
    );
    // Outer wingtip
    pushTri(
      [side * 0.56, 0.08, 0.06, 0.55, 1.06],
      [side * 1.12, 0.03, -0.14, 1.0, 1.12],
      [side * 0.48, 0.04, -0.14, 0.48, 0.94],
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aWingSpan', new THREE.Float32BufferAttribute(wingSpans, 1));
  geo.setAttribute('aShade', new THREE.Float32BufferAttribute(shades, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a delicate sculpted 3D anime butterfly (slender thorax + twin forewings & hindwings)
 * with aWingSide (-1 left, +1 right) and aWingMask (0 body, 1 wing) for brisk realistic wing flutter.
 */
function create3DButterflyGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const wingSides: number[] = [];
  const wingMasks: number[] = [];
  const shades: number[] = [];
  const indices: number[] = [];
  let vOff = 0;

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    side: number,
    mask: number,
    s0: number,
    s1: number,
  ) => {
    positions.push(...p0, ...p1, ...p2, ...p3);
    wingSides.push(side, side, side, side);
    wingMasks.push(0, mask, mask, mask * 0.55);
    shades.push(s0, s1, s1 * 1.05, s0 * 0.95);
    indices.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
    vOff += 4;
  };

  for (const side of [-1, 1]) {
    // Graceful broad upper forewing
    pushQuad(
      [side * 0.012, 0.0, 0.04],
      [side * 0.16, 0.03, 0.12],
      [side * 0.18, 0.02, -0.02],
      [side * 0.012, 0.0, -0.02],
      side,
      1.0,
      0.88,
      1.12,
    );
    // Scalloped lower hindwing
    pushQuad(
      [side * 0.012, 0.0, -0.01],
      [side * 0.13, 0.01, -0.03],
      [side * 0.1, 0.0, -0.14],
      [side * 0.012, 0.0, -0.09],
      side,
      0.88,
      0.82,
      1.02,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aWingSide', new THREE.Float32BufferAttribute(wingSides, 1));
  geo.setAttribute('aWingMask', new THREE.Float32BufferAttribute(wingMasks, 1));
  geo.setAttribute('aShade', new THREE.Float32BufferAttribute(shades, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek miniature jumping lake fish geometry.
 */
function createLakeFishGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    // Nose (+Z), Dorsal, Belly, Left, Right, Tail base, Upper tail fin, Lower tail fin
    0, 0, 0.32,
    0, 0.085, 0.04,
    0, -0.075, 0.04,
    -0.06, 0, 0.04,
    0.06, 0, 0.04,
    0, 0, -0.22,
    0, 0.095, -0.36,
    0, -0.085, -0.36,
  ]);
  const indices = [
    0, 1, 4, 0, 4, 2, 0, 2, 3, 0, 3, 1,
    1, 5, 4, 4, 5, 2, 2, 5, 3, 3, 5, 1,
    5, 6, 7, 5, 7, 6,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildLivingWorldWildlife(
  scene: THREE.Scene,
  rng: () => number,
): WildlifeHandles {
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // =========================================================================
  // 1. SOARING SKY BIRDS (4 scenic flocks circling high over Aetheris)
  // =========================================================================
  interface SkyBird {
    centerX: number;
    centerZ: number;
    radiusX: number;
    radiusZ: number;
    baseY: number;
    speed: number;
    phase: number;
    bobAmp: number;
    scale: number;
    dir: number;
  }

  const flockAnchors = [
    { x: 0, z: 0, r: 44, y: 26, count: 6 },
    { x: VILLAGE_ZONE.x + 10, z: VILLAGE_ZONE.z, r: 34, y: 23, count: 6 },
    { x: 46, z: 24, r: 38, y: 21, count: 5 }, // Over Emerald Lake
    { x: WATERFALL_ZONE.poolX - 18, z: WATERFALL_ZONE.poolZ - 14, r: 32, y: 31, count: 5 },
  ];

  const birds: SkyBird[] = [];
  for (const fl of flockAnchors) {
    const flockDir = rng() > 0.5 ? 1 : -1;
    const baseSpeed = 0.14 + rng() * 0.06;
    for (let i = 0; i < fl.count; i++) {
      birds.push({
        centerX: fl.x + (rng() - 0.5) * 14,
        centerZ: fl.z + (rng() - 0.5) * 14,
        radiusX: fl.r * (0.78 + rng() * 0.42),
        radiusZ: fl.r * (0.75 + rng() * 0.45),
        baseY: fl.y + (rng() - 0.5) * 7.5,
        speed: baseSpeed * (0.9 + rng() * 0.22),
        phase: (i / fl.count) * Math.PI * 2 + (rng() - 0.5) * 0.45,
        bobAmp: 1.1 + rng() * 1.4,
        scale: 0.72 + rng() * 0.42,
        dir: flockDir,
      });
    }
  }

  const birdGeo = create3DBirdGeometry();
  const birdMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: `
      attribute float aWingSpan;
      attribute float aShade;
      uniform float uTime;
      varying float vShade;
      varying vec3 vColor;

      void main() {
        vShade = aShade;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(0.95);
        #endif

        vec3 p = position;
        vec4 worldOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float seed = fract(sin(dot(worldOrigin.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        // Natural soaring rhythm: periodic bursts of wingbeats alternating with serene glides
        float glideMask = smoothstep(-0.15, 0.45, sin(uTime * 0.85 + seed));
        float flap = sin(uTime * 8.2 + seed * 3.0) * (0.22 + glideMask * 0.52);
        p.y += flap * aWingSpan * aWingSpan * 0.65;
        p.x *= 1.0 - abs(flap) * aWingSpan * 0.14;

        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying float vShade;
      varying vec3 vColor;

      void main() {
        if (uOpacity < 0.02) discard;
        gl_FragColor = vec4(vColor * vShade, uOpacity);
      }
    `,
  });

  const birdInst = new THREE.InstancedMesh(birdGeo, birdMat, birds.length);
  const birdPalette = [0xf8fafc, 0xf1f5f9, 0xe0f2fe, 0xfef3c7, 0xe2e8f0];
  for (let i = 0; i < birds.length; i++) {
    tmpColor.setHex(birdPalette[i % birdPalette.length]);
    birdInst.setColorAt(i, tmpColor);
  }
  if (birdInst.instanceColor) birdInst.instanceColor.needsUpdate = true;
  birdInst.frustumCulled = false;
  scene.add(birdInst);

  // =========================================================================
  // 2. FLUTTERING 3D BUTTERFLIES (Around wildflower glades & Solace Haven)
  // =========================================================================
  interface Butterfly {
    anchorX: number;
    anchorZ: number;
    baseY: number;
    orbitR: number;
    speed: number;
    phase: number;
    heightOffset: number;
    scale: number;
    posX: number;
    posY: number;
    posZ: number;
    spookLift: number;
  }

  // Anchored cleanly near scenic wildflower glades, village gardens & sunlit clearings (never in boss arenas)
  const butterflyAnchors: [number, number][] = [
    [VILLAGE_ZONE.x + 26, VILLAGE_ZONE.z - 8],
    [VILLAGE_ZONE.x - 16, VILLAGE_ZONE.z + 24],
    [VILLAGE_ZONE.x + 20, VILLAGE_ZONE.z + 24],
    [VILLAGE_ZONE.x - 26, VILLAGE_ZONE.z - 14],
    [VILLAGE_ZONE.x + 6, VILLAGE_ZONE.z + 10],
    [18, -18],
    [-20, -22],
    [-24, 14],
    [16, 24],
    [32, -6],
    [-12, 36],
    [42, 16],
    [52, -38],
    [-34, -48],
    [-46, 32],
    [14, 68],
  ];

  const butterflies: Butterfly[] = [];
  for (let aIdx = 0; aIdx < butterflyAnchors.length; aIdx++) {
    const [ax, az] = butterflyAnchors[aIdx];
    const perGlade = 3;
    for (let k = 0; k < perGlade; k++) {
      const gx = ax + (rng() - 0.5) * 4.5;
      const gz = az + (rng() - 0.5) * 4.5;
      const groundY = Math.max(CONFIG.LAKE_WATER_Y + 0.7, getTerrainHeight(gx, gz));
      butterflies.push({
        anchorX: gx,
        anchorZ: gz,
        baseY: groundY,
        orbitR: 1.4 + rng() * 2.4,
        speed: 0.75 + rng() * 0.65,
        phase: rng() * Math.PI * 2,
        heightOffset: 0.75 + rng() * 1.15,
        scale: 0.85 + rng() * 0.45,
        posX: gx,
        posY: groundY + 1.0,
        posZ: gz,
        spookLift: 0,
      });
    }
  }

  const butterflyGeo = create3DButterflyGeometry();
  const butterflyMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: `
      attribute float aWingSide;
      attribute float aWingMask;
      attribute float aShade;
      uniform float uTime;
      varying float vShade;
      varying vec3 vColor;

      void main() {
        vShade = aShade;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif

        vec3 p = position;
        float seed = float(gl_InstanceID) * 1.732;
        float flapAngle = sin(uTime * 16.5 + seed) * 1.12 * aWingMask;
        float c = cos(flapAngle);
        float s = sin(flapAngle);
        float rx = abs(p.x);
        // Fold wing cleanly around body hinge
        p.x = aWingSide * (rx * c);
        p.y += rx * s;

        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying float vShade;
      varying vec3 vColor;

      void main() {
        if (uOpacity < 0.02) discard;
        gl_FragColor = vec4(vColor * vShade, uOpacity);
      }
    `,
  });

  const butterflyInst = new THREE.InstancedMesh(butterflyGeo, butterflyMat, butterflies.length);
  const butterflyPalette = [
    0xffc83d, // Monarch Amber-Gold
    0x6be6ff, // Azure Morpho Blue
    0xfff8dc, // Sunlit Cream White
    0xff9ed2, // Meadow Sakura Pink
    0xd4a5ff, // Soft Lavender
  ];
  for (let i = 0; i < butterflies.length; i++) {
    tmpColor.setHex(butterflyPalette[i % butterflyPalette.length]);
    butterflyInst.setColorAt(i, tmpColor);
  }
  if (butterflyInst.instanceColor) butterflyInst.instanceColor.needsUpdate = true;
  butterflyInst.frustumCulled = false;
  scene.add(butterflyInst);

  // =========================================================================
  // 3. WARM NIGHT FIREFLIES (GPU-Animated Bioluminescent Meadow & Village Glow)
  // =========================================================================
  const fireflyCount = 140;
  const ffPositions = new Float32Array(fireflyCount * 3);
  const ffSeeds = new Float32Array(fireflyCount * 3);
  let ffPlaced = 0;

  for (let attempt = 0; attempt < fireflyCount * 4 && ffPlaced < fireflyCount; attempt++) {
    // Bias 35% of fireflies warmly around Solace Haven & central meadows, rest across the valley
    const nearVillage = attempt % 3 === 0;
    const x = nearVillage
      ? VILLAGE_ZONE.x + (rng() - 0.5) * 68
      : (rng() - 0.5) * 240;
    const z = nearVillage
      ? VILLAGE_ZONE.z + (rng() - 0.5) * 68
      : (rng() - 0.5) * 240;
    if (
      Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < 26 ||
      Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < 27 ||
      Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 27
    ) {
      continue;
    }
    const y = Math.max(CONFIG.LAKE_WATER_Y + 0.6, getTerrainHeight(x, z)) + 0.8 + rng() * 2.8;
    ffPositions[ffPlaced * 3] = x;
    ffPositions[ffPlaced * 3 + 1] = y;
    ffPositions[ffPlaced * 3 + 2] = z;
    ffSeeds[ffPlaced * 3] = rng() * Math.PI * 2;
    ffSeeds[ffPlaced * 3 + 1] = 0.65 + rng() * 0.85;
    ffSeeds[ffPlaced * 3 + 2] = 0.6 + rng() * 0.8;
    ffPlaced++;
  }

  const fireflyGeo = new THREE.BufferGeometry();
  fireflyGeo.setAttribute('position', new THREE.BufferAttribute(ffPositions.subarray(0, ffPlaced * 3), 3));
  fireflyGeo.setAttribute('aSeed', new THREE.BufferAttribute(ffSeeds.subarray(0, ffPlaced * 3), 3));

  const fireflyMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uVisibility: { value: 0 },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uVisibility;
      varying float vPulse;

      void main() {
        vec3 p = position;
        float ph = aSeed.x;
        float spd = aSeed.y;
        p.x += sin(uTime * 0.65 * spd + ph) * 1.45;
        p.y += sin(uTime * 1.15 * spd + ph * 1.7) * 0.55;
        p.z += cos(uTime * 0.58 * spd + ph * 0.8) * 1.45;

        // Warm natural bioluminescent pulse (gentle firefly glow-fade)
        float rawPulse = sin(uTime * 1.85 * aSeed.z + ph * 2.3) * 0.5 + 0.5;
        vPulse = smoothstep(0.18, 0.92, rawPulse) * uVisibility;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((28.0 + vPulse * 24.0) / max(1.0, -mvPos.z), 2.5, 14.0) * (0.4 + 0.6 * vPulse);
      }
    `,
    fragmentShader: `
      varying float vPulse;

      void main() {
        if (vPulse < 0.02) discard;
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d);
        if (r > 0.5) discard;
        float glow = smoothstep(0.5, 0.0, r);
        glow = glow * glow;
        vec3 coreCol = mix(vec3(0.85, 0.98, 0.42), vec3(1.0, 0.94, 0.68), glow);
        gl_FragColor = vec4(coreCol, glow * vPulse * 0.92);
      }
    `,
  });

  const nightFireflies = new THREE.Points(fireflyGeo, fireflyMat);
  nightFireflies.frustumCulled = false;
  scene.add(nightFireflies);

  // =========================================================================
  // 4. JUMPING EMERALD LAKE FISH + EXPANDING SPLASH RIPPLES
  // =========================================================================
  interface LakeFish {
    mesh: THREE.Mesh;
    ripple: THREE.Mesh;
    baseX: number;
    baseZ: number;
    angle: number;
    cooldown: number;
    jumpTime: number;
    jumpDur: number;
    rippleAge: number;
  }

  const fishGeo = createLakeFishGeometry();
  const fishMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    roughness: 0.25,
    metalness: 0.45,
  });
  const rippleGeo = new THREE.RingGeometry(0.18, 0.28, 24);
  rippleGeo.rotateX(-Math.PI * 0.5);

  const lakeSpots: [number, number][] = [
    [34, 18],
    [42, 26],
    [28, 30],
    [48, 20],
    [38, 12],
  ];

  const lakeFish: LakeFish[] = [];
  for (let i = 0; i < lakeSpots.length; i++) {
    const [fx, fz] = lakeSpots[i];
    // Confirm spot is actually submerged lake water before adding fish
    if (getTerrainHeight(fx, fz) > CONFIG.LAKE_WATER_Y - 0.15) continue;
    const mesh = new THREE.Mesh(fishGeo, fishMat);
    mesh.visible = false;
    scene.add(mesh);

    const rMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ripple = new THREE.Mesh(rippleGeo, rMat);
    ripple.position.set(fx, CONFIG.LAKE_WATER_Y + 0.04, fz);
    ripple.visible = false;
    scene.add(ripple);

    lakeFish.push({
      mesh,
      ripple,
      baseX: fx,
      baseZ: fz,
      angle: rng() * Math.PI * 2,
      cooldown: 1.5 + rng() * 6.5,
      jumpTime: -1,
      jumpDur: 0.85,
      rippleAge: 99,
    });
  }

  function update(dt: number, elapsed: number, playerPos: THREE.Vector3, nightFactor: number) {
    // 1. Update Soaring Sky Birds (graceful daytime/sunset flight, fade out gently in deep night)
    const dayVisibility = clamp(1.0 - (nightFactor - 0.35) / 0.45, 0, 1);
    birdMat.uniforms.uTime.value = elapsed;
    birdMat.uniforms.uOpacity.value = dayVisibility;
    birdInst.visible = dayVisibility > 0.02;

    if (birdInst.visible) {
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const a = b.phase + elapsed * b.speed * b.dir;
        const x = b.centerX + Math.cos(a) * b.radiusX;
        const z = b.centerZ + Math.sin(a) * b.radiusZ;
        const y = b.baseY + Math.sin(elapsed * 0.7 + b.phase) * b.bobAmp;

        // Analytic tangent direction for smooth banking yaw & subtle inward wing bank
        const vx = -Math.sin(a) * b.radiusX * b.dir;
        const vz = Math.cos(a) * b.radiusZ * b.dir;
        const yaw = Math.atan2(vx, vz);

        dummy.position.set(x, y, z);
        dummy.rotation.set(Math.cos(elapsed * 0.7 + b.phase) * 0.08, yaw, -b.dir * 0.22);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        birdInst.setMatrixAt(i, dummy.matrix);
      }
      birdInst.instanceMatrix.needsUpdate = true;
    }

    // 2. Update Fluttering 3D Butterflies (day & golden hour, gently react when Kael approaches)
    const butterflyVis = clamp(1.0 - (nightFactor - 0.28) / 0.42, 0, 1);
    butterflyMat.uniforms.uTime.value = elapsed;
    butterflyMat.uniforms.uOpacity.value = butterflyVis;
    butterflyInst.visible = butterflyVis > 0.02;

    if (butterflyInst.visible) {
      for (let i = 0; i < butterflies.length; i++) {
        const bf = butterflies[i];
        const t = elapsed * bf.speed + bf.phase;
        // Organic figure-8 meadow drift around flower glade anchor
        const targetX = bf.anchorX + Math.sin(t) * bf.orbitR;
        const targetZ = bf.anchorZ + Math.sin(t * 2.0) * (bf.orbitR * 0.62);

        // Gentle reactive lift when Kael walks right beside a butterfly
        const distP = Math.hypot(playerPos.x - bf.posX, playerPos.z - bf.posZ);
        const wantsSpook = distP < 2.6 ? 1.0 : 0.0;
        bf.spookLift += (wantsSpook - bf.spookLift) * Math.min(1, dt * 4.5);

        const targetY =
          bf.baseY +
          bf.heightOffset +
          Math.sin(t * 2.6) * 0.34 +
          bf.spookLift * 1.15;

        const dx = targetX - bf.posX;
        const dz = targetZ - bf.posZ;
        bf.posX += dx * Math.min(1, dt * 3.8);
        bf.posY += (targetY - bf.posY) * Math.min(1, dt * 4.5);
        bf.posZ += dz * Math.min(1, dt * 3.8);

        const yaw = Math.atan2(dx, dz);
        dummy.position.set(bf.posX, bf.posY, bf.posZ);
        dummy.rotation.set(0.18 + Math.sin(t * 3.1) * 0.14, yaw, Math.sin(t * 2.3) * 0.18);
        dummy.scale.setScalar(bf.scale);
        dummy.updateMatrix();
        butterflyInst.setMatrixAt(i, dummy.matrix);
      }
      butterflyInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Warm Night Fireflies (smoothly emerge from sunset dusk into starlit night)
    const fireflyVis = clamp((nightFactor - 0.14) / 0.42, 0, 1);
    fireflyMat.uniforms.uTime.value = elapsed;
    fireflyMat.uniforms.uVisibility.value = fireflyVis;
    nightFireflies.visible = fireflyVis > 0.02;

    // 4. Occasional Jumping Emerald Lake Fish (only when player is near the lake)
    const nearLake = Math.hypot(playerPos.x - 38, playerPos.z - 22) < 82;
    for (let i = 0; i < lakeFish.length; i++) {
      const f = lakeFish[i];
      if (!nearLake) {
        f.mesh.visible = false;
        f.ripple.visible = false;
        continue;
      }

      if (f.jumpTime >= 0) {
        f.jumpTime += dt;
        const p = f.jumpTime / f.jumpDur;
        if (p >= 1.0) {
          f.jumpTime = -1;
          f.mesh.visible = false;
          f.cooldown = 4.5 + rng() * 9.0;
          // Trigger splashdown water ripple
          const endX = f.baseX + Math.sin(f.angle) * 1.65;
          const endZ = f.baseZ + Math.cos(f.angle) * 1.65;
          f.ripple.position.set(endX, CONFIG.LAKE_WATER_Y + 0.04, endZ);
          f.rippleAge = 0;
          f.ripple.visible = true;
        } else {
          const arcY = Math.sin(p * Math.PI) * 1.15;
          const fwd = p * 1.65;
          f.mesh.position.set(
            f.baseX + Math.sin(f.angle) * fwd,
            CONFIG.LAKE_WATER_Y - 0.12 + arcY,
            f.baseZ + Math.cos(f.angle) * fwd,
          );
          const pitch = -(0.5 - p) * 1.65;
          f.mesh.rotation.set(pitch, f.angle, 0);
          f.mesh.visible = true;
        }
      } else {
        f.cooldown -= dt;
        if (f.cooldown <= 0) {
          f.angle = rng() * Math.PI * 2;
          f.jumpTime = 0;
          f.ripple.position.set(f.baseX, CONFIG.LAKE_WATER_Y + 0.04, f.baseZ);
          f.rippleAge = 0;
          f.ripple.visible = true;
        }
      }

      if (f.rippleAge < 1.1) {
        f.rippleAge += dt;
        const rp = clamp(f.rippleAge / 1.1, 0, 1);
        f.ripple.scale.setScalar(1.0 + rp * 5.2);
        (f.ripple.material as THREE.MeshBasicMaterial).opacity = (1.0 - rp) * 0.55;
        f.ripple.visible = rp < 1.0;
      }
    }
  }

  return { update };
}
