import * as THREE from 'three';
import { WATERFALL_ZONE, createToonMat, getTerrainHeight } from './constants';
import { markDynamic } from './staticBatch';

export interface WaterfallSanctuaryHandles {
  lagoonWaterMat: THREE.ShaderMaterial;
  waterfallMat: THREE.ShaderMaterial;
  update: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    skyColor: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
  ) => void;
}

function createSoftMistTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0.0, 'rgba(235, 252, 255, 0.72)');
  grad.addColorStop(0.45, 'rgba(186, 242, 250, 0.36)');
  grad.addColorStop(0.8, 'rgba(148, 224, 240, 0.1)');
  grad.addColorStop(1.0, 'rgba(148, 224, 240, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a curved parabolic 3D waterfall ribbon plunging forward off a cliff ledge. */
function createWaterfallRibbonGeometry(
  width: number,
  height: number,
  forwardArc: number,
  segsX = 12,
  segsY = 26,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segsX, segsY);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // t = 0 at top crest, 1 at bottom plunge
    const t = 0.5 - y / height;
    const xNorm = x / (width * 0.5);
    // Natural gravity arc leaping out over the lip and plunging steeply
    const arcZ = Math.pow(Math.max(0, t), 0.55) * forwardArc;
    // Slight convex volume across width + organic wave ripple
    const bulgeZ = Math.cos(xNorm * Math.PI * 0.5) * 0.55 + Math.sin(t * 9.0 + xNorm * 3.2) * 0.14;
    // Narrow slightly at lip, widen subtly with aerated spray near plunge
    const spreadX = x * (0.88 + t * 0.24);
    pos.setXYZ(i, spreadX, height * (1.0 - t), arcZ + bulgeZ);
  }
  geo.computeVertexNormals();
  return geo;
}

function createWaterfallShaderMat(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSkyColor: { value: new THREE.Color(0x88d4ff) },
      uSunColor: { value: new THREE.Color(0xfff4cf) },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec3 p = position;
        float fallT = 1.0 - uv.y;
        // Subtle rushing ripple along falling water sheet
        float wave = sin(uv.x * 14.0 + uTime * 3.6 - fallT * 11.0) * 0.08 * fallT;
        p.z += wave;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        float t = uTime;
        // Fast falling vertical foam ribbons (dual scrolling layers)
        float n1 = noise2(vec2(vUv.x * 9.5, vUv.y * 5.2 + t * 2.45));
        float n2 = noise2(vec2(vUv.x * 18.0 + 3.1, vUv.y * 9.5 + t * 3.85));
        float streaks = smoothstep(0.36, 0.84, n1 * 0.62 + n2 * 0.48);

        // Bright frothy lip at the top crest and aerated misty plunge apron at the bottom
        float topCrest = smoothstep(0.84, 0.99, vUv.y);
        float bottomSplash = smoothstep(0.24, 0.0, vUv.y);
        float centerCore = 1.0 - pow(abs(vUv.x - 0.5) * 2.0, 2.2);

        vec3 deepAqua = vec3(0.08, 0.56, 0.72);
        vec3 brightCyan = vec3(0.45, 0.88, 0.96);
        vec3 foamWhite = vec3(0.95, 0.99, 1.0);

        vec3 col = mix(deepAqua, brightCyan, clamp(n1 * 0.75 + 0.25, 0.0, 1.0));
        col = mix(col, mix(brightCyan, uSkyColor, 0.45), 0.28);
        float foamMask = clamp(streaks * 0.72 + topCrest * 0.85 + bottomSplash * 0.92, 0.0, 1.0);
        col = mix(col, foamWhite, foamMask);
        col += uSunColor * streaks * 0.14 * centerCore;

        // Soft feathered horizontal edges so cascade blends smoothly into cliff rock
        float edgeAlpha = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float topFade = smoothstep(1.0, 0.965, vUv.y);
        float alpha = clamp((0.58 + foamMask * 0.36) * edgeAlpha * (0.45 + 0.55 * topFade), 0.0, 0.94);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createPlungeFoamShaderMat(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 d = (vUv - vec2(0.5)) * 2.0;
        float r = length(d);
        if (r > 1.0) discard;
        float ang = atan(d.y, d.x);
        float ripple1 = sin(r * 16.0 - uTime * 4.4 + sin(ang * 5.0 + uTime * 1.6) * 0.8) * 0.5 + 0.5;
        float ripple2 = cos(r * 10.0 - uTime * 3.1 - ang * 3.0) * 0.5 + 0.5;
        float coreBoil = smoothstep(0.62, 0.05, r);
        float ring = smoothstep(0.35, 0.78, ripple1 * 0.65 + ripple2 * 0.35) * (1.0 - smoothstep(0.55, 1.0, r));
        float foam = clamp(coreBoil * 0.82 + ring * 0.72, 0.0, 1.0);
        vec3 col = mix(vec3(0.52, 0.92, 0.98), vec3(0.96, 0.99, 1.0), clamp(coreBoil + 0.25, 0.0, 1.0));
        float alpha = foam * (1.0 - smoothstep(0.75, 1.0, r)) * 0.85;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Builds the Emerald Cascade Waterfall Sanctuary tucked behind/beside Mizuchi's Water Sanctum.
 * Features a sculpted 3D stepped mossy cliff, 3 animated cascading water curtains, churning plunge
 * foam, drifting mist plumes, emerald lagoon, wooden viewing overlook, and EXCLUSIVE flora
 * (weeping cascade willows, bamboo groves, tropical giant ferns, lotus pads, spirit mushrooms)
 * that appear ONLY in this sanctuary.
 */
export function buildWaterfallSanctuary(
  scene: THREE.Scene,
  toonGradientMap: THREE.DataTexture,
  addCollider: (x: number, z: number, r: number) => void,
  createWaterShaderMat: (
    deepHex: number,
    shallowHex: number,
    opacity: number,
    foamEdge?: number,
  ) => THREE.ShaderMaterial,
  rng: () => number,
): WaterfallSanctuaryHandles {
  const toonMat = (hex: number) => createToonMat(hex, toonGradientMap);

  const poolX = WATERFALL_ZONE.poolX;
  const poolZ = WATERFALL_ZONE.poolZ;
  const waterY = WATERFALL_ZONE.waterY;
  const cliffX = WATERFALL_ZONE.cliffX;
  const cliffZ = WATERFALL_ZONE.cliffZ;

  // Direction pointing from the cliff face into the plunge lagoon (toward NW viewing bank)
  const dirToPoolX = poolX - cliffX;
  const dirToPoolZ = poolZ - cliffZ;
  const faceAngle = Math.atan2(dirToPoolX, dirToPoolZ);

  // =========================================================================
  // 1. EMERALD-TURQUOISE LAGOON WATER
  // =========================================================================
  const lagoonWaterMat = createWaterShaderMat(0x045f7a, 0x22d3bc, 0.84, 0.72);
  const lagoonGeo = new THREE.CircleGeometry(WATERFALL_ZONE.poolRadius + 2.4, 44);
  lagoonGeo.rotateX(-Math.PI / 2);
  const lagoonMesh = new THREE.Mesh(lagoonGeo, lagoonWaterMat);
  lagoonMesh.position.set(poolX, waterY, poolZ);
  markDynamic(lagoonMesh);
  scene.add(lagoonMesh);

  // =========================================================================
  // 2. SCULPTED 3D MOSSY BASALT CLIFF & MULTI-STREAM WATERFALL
  // =========================================================================
  const cliffRockMat = new THREE.MeshStandardMaterial({
    color: 0x4c5a64,
    roughness: 0.86,
    metalness: 0.06,
    flatShading: true,
  });
  const wetRockMat = new THREE.MeshStandardMaterial({
    color: 0x2f3f4a,
    roughness: 0.34,
    metalness: 0.12,
    flatShading: true,
  });
  const mossCapMat = toonMat(0x2f7d4f);
  const mossBrightMat = toonMat(0x469e5c);

  const cliffGroup = new THREE.Group();
  cliffGroup.position.set(poolX - Math.sin(faceAngle) * 11.2, waterY, poolZ - Math.cos(faceAngle) * 11.2);
  cliffGroup.rotation.y = faceAngle;

  const cragGeo = new THREE.DodecahedronGeometry(1, 1);
  const slabGeo = new THREE.CylinderGeometry(1, 1.18, 1, 7);

  // Layered stepped cliff crags backing and framing the 3 waterfall streams
  const cliffBlocks: {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    wet?: boolean;
    moss?: boolean;
    col?: boolean;
  }[] = [
    // Massive central back wall supporting main cascade crest
    { x: 0, y: 6.4, z: -4.2, sx: 8.6, sy: 14.5, sz: 6.2, wet: true, moss: true },
    { x: -7.8, y: 5.8, z: -3.2, sx: 6.4, sy: 13.4, sz: 5.6, moss: true },
    { x: 8.2, y: 5.2, z: -2.8, sx: 6.2, sy: 12.2, sz: 5.4, moss: true },
    // Mid-cliff protruding rocky splash ledges
    { x: -5.4, y: 4.5, z: -0.6, sx: 3.4, sy: 9.6, sz: 3.2, wet: true, moss: true, col: true },
    { x: 5.6, y: 3.8, z: -0.4, sx: 3.3, sy: 8.4, sz: 3.0, wet: true, moss: true, col: true },
    { x: -11.8, y: 3.9, z: 0.8, sx: 4.6, sy: 8.8, sz: 4.2, moss: true, col: true },
    { x: 11.6, y: 3.6, z: 1.0, sx: 4.4, sy: 8.2, sz: 4.0, moss: true, col: true },
    // Lower rocky buttresses stepping into the emerald lagoon
    { x: -8.6, y: 1.6, z: 3.8, sx: 3.2, sy: 3.8, sz: 2.9, wet: true, moss: true, col: true },
    { x: 8.8, y: 1.4, z: 3.9, sx: 3.1, sy: 3.4, sz: 2.8, wet: true, moss: true, col: true },
    { x: -2.9, y: 2.4, z: 0.4, sx: 1.8, sy: 5.2, sz: 1.7, wet: true },
    { x: 3.1, y: 2.1, z: 0.6, sx: 1.7, sy: 4.5, sz: 1.6, wet: true },
    // Mid-splash stepping boulder inside the main stream (splits spray naturally!)
    { x: -1.1, y: 1.0, z: 3.2, sx: 1.45, sy: 2.1, sz: 1.25, wet: true, col: true },
    { x: 4.1, y: 0.9, z: 3.6, sx: 1.55, sy: 1.9, sz: 1.35, wet: true, col: true },
    // Upper river-head flanking cliffs
    { x: -4.2, y: 13.8, z: -3.6, sx: 3.6, sy: 3.4, sz: 3.8, moss: true },
    { x: 4.6, y: 13.4, z: -3.5, sx: 3.8, sy: 3.2, sz: 3.6, moss: true },
  ];

  const _wPos = new THREE.Vector3();
  cliffGroup.updateMatrixWorld(true);

  for (let i = 0; i < cliffBlocks.length; i++) {
    const b = cliffBlocks[i];
    const block = new THREE.Mesh(i % 2 === 0 ? slabGeo : cragGeo, b.wet ? wetRockMat : cliffRockMat);
    block.position.set(b.x, b.y, b.z);
    block.scale.set(b.sx, b.sy, b.sz);
    block.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI, (rng() - 0.5) * 0.14);
    block.castShadow = true;
    block.receiveShadow = true;
    cliffGroup.add(block);

    if (b.moss) {
      const mossCap = new THREE.Mesh(cragGeo, i % 3 === 0 ? mossBrightMat : mossCapMat);
      mossCap.position.set(b.x, b.y + b.sy * 0.45, b.z + 0.15);
      mossCap.scale.set(b.sx * 0.88, Math.max(0.45, b.sy * 0.14), b.sz * 0.86);
      mossCap.receiveShadow = true;
      cliffGroup.add(mossCap);
    }

    if (b.col) {
      _wPos.set(b.x, 0, b.z).applyMatrix4(cliffGroup.matrixWorld);
      addCollider(_wPos.x, _wPos.z, Math.max(b.sx, b.sz) * 0.72);
    }
  }

  // Upper cliff stream bed feeding the waterfall lip
  const upperStream = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 6.2), lagoonWaterMat);
  upperStream.rotation.x = -Math.PI / 2;
  upperStream.position.set(0, 13.15, -4.4);
  markDynamic(upperStream);
  cliffGroup.add(upperStream);

  // --- 3 Animated 3D Cascading Waterfall Curtains ---
  const waterfallMat = createWaterfallShaderMat();

  // Main towering central cascade
  const mainFall = new THREE.Mesh(createWaterfallRibbonGeometry(6.8, 13.4, 3.6, 14, 28), waterfallMat);
  mainFall.position.set(0, -0.1, -0.4);
  markDynamic(mainFall);
  cliffGroup.add(mainFall);

  // Left secondary terraced cascade
  const leftFall = new THREE.Mesh(createWaterfallRibbonGeometry(2.7, 9.6, 2.7, 8, 20), waterfallMat);
  leftFall.position.set(-5.3, -0.1, 0.35);
  leftFall.rotation.y = 0.14;
  markDynamic(leftFall);
  cliffGroup.add(leftFall);

  // Right secondary terraced cascade
  const rightFall = new THREE.Mesh(createWaterfallRibbonGeometry(2.5, 8.2, 2.5, 8, 18), waterfallMat);
  rightFall.position.set(5.4, -0.1, 0.55);
  rightFall.rotation.y = -0.16;
  markDynamic(rightFall);
  cliffGroup.add(rightFall);

  // --- Animated Plunge-Pool Churning Foam Rings ---
  const plungeFoamMat = createPlungeFoamShaderMat();
  const foamSpots: [number, number, number][] = [
    [0.0, 3.35, 5.4],
    [-5.0, 3.1, 3.1],
    [5.1, 3.1, 2.9],
  ];
  for (const [fx, fz, fr] of foamSpots) {
    const fMesh = new THREE.Mesh(new THREE.PlaneGeometry(fr * 2, fr * 2), plungeFoamMat);
    fMesh.rotation.x = -Math.PI / 2;
    fMesh.position.set(fx, 0.08, fz);
    markDynamic(fMesh);
    cliffGroup.add(fMesh);
  }

  scene.add(cliffGroup);

  // =========================================================================
  // 3. RISING WATERFALL MIST PLUMES & GLOWING AZURE MIST FIREFLIES
  // =========================================================================
  const mistTex = createSoftMistTexture();
  const mistCount = 56;
  const mistGeo = new THREE.BufferGeometry();
  const mistPositions = new Float32Array(mistCount * 3);
  const mistData: { baseX: number; baseZ: number; speed: number; maxH: number; phase: number; drift: number }[] = [];

  const plungeWorldCenter = new THREE.Vector3(0, 0, 3.5).applyMatrix4(cliffGroup.matrixWorld);
  const perpX = Math.cos(faceAngle);
  const perpZ = -Math.sin(faceAngle);

  for (let i = 0; i < mistCount; i++) {
    const lateral = (rng() - 0.5) * 12.2;
    const forward = (rng() - 0.35) * 3.8;
    const bx = plungeWorldCenter.x + perpX * lateral + Math.sin(faceAngle) * forward;
    const bz = plungeWorldCenter.z + perpZ * lateral + Math.cos(faceAngle) * forward;
    const phase = rng();
    const maxH = 2.8 + rng() * 4.4;
    mistPositions[i * 3] = bx;
    mistPositions[i * 3 + 1] = waterY + 0.35 + phase * maxH;
    mistPositions[i * 3 + 2] = bz;
    mistData.push({
      baseX: bx,
      baseZ: bz,
      speed: 0.24 + rng() * 0.28,
      maxH,
      phase,
      drift: (rng() - 0.5) * 1.4,
    });
  }
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
  const mistPoints = new THREE.Points(
    mistGeo,
    new THREE.PointsMaterial({
      map: mistTex,
      color: 0xe6fbff,
      size: 3.4,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: THREE.NormalBlending,
    }),
  );
  markDynamic(mistPoints);
  scene.add(mistPoints);

  // Delicate Azure Lagoon Fireflies hovering over the lily pads & weeping willows
  const ffCount = 34;
  const ffGeo = new THREE.BufferGeometry();
  const ffPos = new Float32Array(ffCount * 3);
  const ffData: { ox: number; oy: number; oz: number; rad: number; spd: number; ph: number }[] = [];
  for (let i = 0; i < ffCount; i++) {
    const a = rng() * Math.PI * 2;
    const r = 3.5 + rng() * 14.5;
    const ox = poolX + Math.cos(a) * r;
    const oz = poolZ + Math.sin(a) * r;
    const oy = Math.max(waterY + 0.9, getTerrainHeight(ox, oz) + 1.0) + rng() * 3.2;
    ffPos[i * 3] = ox;
    ffPos[i * 3 + 1] = oy;
    ffPos[i * 3 + 2] = oz;
    ffData.push({ ox, oy, oz, rad: 0.6 + rng() * 1.2, spd: 0.6 + rng() * 1.1, ph: rng() * Math.PI * 2 });
  }
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const lagoonFireflies = new THREE.Points(
    ffGeo,
    new THREE.PointsMaterial({
      color: 0x7ef9ff,
      size: 0.32,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  markDynamic(lagoonFireflies);
  scene.add(lagoonFireflies);

  // =========================================================================
  // 4. RUSTIC MOSSY WOODEN OVERLOOK DECK & STEPPING STONES ON NW SHORE
  // =========================================================================
  {
    const timberMat = toonMat(0x5f3d23);
    const plankMat = toonMat(0x825734);
    const lanternGlowMat = new THREE.MeshBasicMaterial({ color: 0x7ef9ff });
    const stoneStepMat = toonMat(0x7c8e94);

    const deckX = poolX - 11.4;
    const deckZ = poolZ - 9.8;
    const deckY = waterY + 0.56;
    const deck = new THREE.Group();
    deck.position.set(deckX, deckY, deckZ);
    deck.rotation.y = Math.atan2(poolX - deckX, poolZ - deckZ);

    // 10 weathered deck planks jutting gently over the crystal bank
    const pGeo = new THREE.BoxGeometry(3.8, 0.14, 0.36);
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(pGeo, i % 2 === 0 ? plankMat : timberMat);
      p.position.set(0, 0, -1.6 + i * 0.42);
      p.castShadow = true;
      p.receiveShadow = true;
      deck.add(p);
    }

    // Pilings & rustic low side handrails
    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 2.2, 6);
    for (const sx of [-1.72, 1.72]) {
      for (const sz of [-1.4, 0.4, 2.2]) {
        const post = new THREE.Mesh(postGeo, timberMat);
        post.position.set(sx, -0.25, sz);
        post.castShadow = true;
        deck.add(post);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 3.85), plankMat);
      rail.position.set(sx, 0.85, 0.4);
      deck.add(rail);
    }

    // Hanging Spirit-Lantern Post welcoming explorers to the waterfall
    const lPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.8, 6), timberMat);
    lPole.position.set(1.78, 1.4, 2.2);
    const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.09, 0.09), timberMat);
    lArm.position.set(1.42, 2.68, 2.2);
    const lOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), lanternGlowMat);
    lOrb.position.set(1.12, 2.38, 2.2);
    deck.add(lPole, lArm, lOrb);

    scene.add(deck);

    // Natural flat mossy stepping stones arcing gracefully across the shallow western shore
    const stepGeo = new THREE.CylinderGeometry(0.75, 0.9, 0.32, 8);
    const stepCoords: [number, number, number][] = [
      [poolX - 7.8, poolZ - 6.2, 1.05],
      [poolX - 6.1, poolZ - 4.4, 0.92],
      [poolX - 4.4, poolZ - 2.3, 1.1],
      [poolX - 2.9, poolZ - 0.1, 0.95],
      [poolX - 1.7, poolZ + 2.4, 1.0],
    ];
    for (const [sx, sz, sc] of stepCoords) {
      const st = new THREE.Mesh(stepGeo, stoneStepMat);
      st.position.set(sx, waterY + 0.02, sz);
      st.scale.set(sc * 1.15, 1.0, sc * 0.92);
      st.rotation.y = rng() * Math.PI;
      st.receiveShadow = true;
      scene.add(st);
    }
  }

  // =========================================================================
  // 5. EXCLUSIVE WATERFALL-ONLY FLORA & TREES (NOWHERE ELSE ON THE MAP!)
  // =========================================================================

  // --- 5A. 6 Sculpted Weeping Cascade Willow Trees (Curved trunks + draped emerald-teal curtains) ---
  const willowBarkMat = toonMat(0x523e33);
  const willowLeafDarkMat = toonMat(0x1e7a5e);
  const willowLeafMidMat = toonMat(0x2da378);
  const willowLeafTipMat = toonMat(0x6ee7b7);
  const swayingWillowCanopies: { group: THREE.Group; phase: number }[] = [];

  function createWeepingWillow(x: number, z: number, scale: number, leanTowardPool: boolean) {
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const yawToPool = Math.atan2(poolX - x, poolZ - z);
    group.rotation.y = leanTowardPool ? yawToPool : rng() * Math.PI * 2;
    group.scale.setScalar(scale);

    // Flared buttress root base
    for (let r = 0; r < 4; r++) {
      const ra = (r / 4) * Math.PI * 2 + 0.4;
      const root = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 1.35, 6), willowBarkMat);
      root.position.set(Math.cos(ra) * 0.45, 0.42, Math.sin(ra) * 0.45);
      root.rotation.z = -Math.cos(ra) * 0.52;
      root.rotation.x = Math.sin(ra) * 0.52;
      group.add(root);
    }

    // Sweeping organic curved trunk via TubeGeometry
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.12, 1.6, 0.32),
      new THREE.Vector3(0.05, 3.2, 0.85),
      new THREE.Vector3(-0.06, 4.5, 1.35),
    ]);
    const trunkMesh = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 10, 0.32, 7, false), willowBarkMat);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    group.add(trunkMesh);

    // 3 Graceful overarching boughs + draped weeping frond curtains
    const canopyPivot = new THREE.Group();
    canopyPivot.position.set(0, 4.35, 1.25);

    const boughSpecs = [
      { ax: 0.0, az: 1.4, ay: 0.65, rad: 1.75 },
      { ax: -1.55, az: 0.35, ay: 0.4, rad: 1.45 },
      { ax: 1.55, az: 0.45, ay: 0.45, rad: 1.5 },
      { ax: 0.0, az: -1.15, ay: 0.3, rad: 1.3 },
    ];

    const frondGeo = new THREE.ConeGeometry(0.32, 2.55, 6);
    const crownGeo = new THREE.IcosahedronGeometry(1, 1);

    for (let b = 0; b < boughSpecs.length; b++) {
      const sp = boughSpecs[b];
      // Upper lush dome cap
      const crown = new THREE.Mesh(crownGeo, b % 2 === 0 ? willowLeafMidMat : willowLeafDarkMat);
      crown.position.set(sp.ax, sp.ay + 0.35, sp.az);
      crown.scale.set(sp.rad * 1.05, sp.rad * 0.52, sp.rad * 1.05);
      crown.castShadow = true;
      canopyPivot.add(crown);

      // 6 Draped cascading willow curtains hanging downward from each bough
      for (let f = 0; f < 6; f++) {
        const fa = (f / 6) * Math.PI * 2 + b * 0.7;
        const dist = sp.rad * (0.55 + (f % 2) * 0.34);
        const frondLen = 0.85 + (f % 3) * 0.24;
        const frond = new THREE.Mesh(
          frondGeo,
          f % 3 === 0 ? willowLeafTipMat : f % 2 === 0 ? willowLeafMidMat : willowLeafDarkMat,
        );
        frond.position.set(sp.ax + Math.cos(fa) * dist, sp.ay - 0.85 * frondLen, sp.az + Math.sin(fa) * dist);
        frond.scale.set(0.85, frondLen, 0.85);
        frond.rotation.x = Math.PI; // Taper pointing softly downward like weeping tendrils
        frond.castShadow = true;
        canopyPivot.add(frond);
      }
    }

    markDynamic(canopyPivot);
    group.add(canopyPivot);
    swayingWillowCanopies.push({ group: canopyPivot, phase: rng() * Math.PI * 2 });

    scene.add(group);
    addCollider(x, z, 0.72 * scale);
  }

  const willowSpots: [number, number, number, boolean][] = [
    [poolX - 15.2, poolZ - 3.5, 1.22, true],
    [poolX - 12.2, poolZ + 11.2, 1.15, true],
    [poolX - 2.8, poolZ + 16.0, 1.28, true],
    [poolX + 9.2, poolZ - 14.5, 1.18, true],
    [poolX - 4.6, poolZ - 16.5, 1.12, true],
    [poolX + 15.8, poolZ - 4.2, 1.24, true],
  ];
  for (const [wx, wz, ws, lean] of willowSpots) {
    createWeepingWillow(wx, wz, ws, lean);
  }

  // --- 5B. Towering Emerald Bamboo Groves (Segmented Culms + Tufted Leaf Fans) ---
  const bambooCulmMat = toonMat(0x52a84a);
  const bambooNodeMat = toonMat(0x9be27a);
  const bambooLeafMat = toonMat(0x2f8a4c);
  const bambooClusterCenters: [number, number, number][] = [
    [poolX - 18.5, poolZ + 4.8, 9],
    [poolX + 2.5, poolZ - 18.2, 10],
    [poolX + 14.5, poolZ - 10.5, 8],
    [poolX - 9.2, poolZ + 17.5, 9],
    [poolX + 4.8, poolZ + 18.2, 7],
  ];

  const culmGeo = new THREE.CylinderGeometry(0.085, 0.115, 1.0, 6);
  const nodeGeo = new THREE.TorusGeometry(0.105, 0.022, 5, 8);
  const bLeafGeo = new THREE.ConeGeometry(0.55, 1.55, 5);

  for (const [bx, bz, count] of bambooClusterCenters) {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const rad = rng() * 3.2;
      const cx = bx + Math.cos(a) * rad;
      const cz = bz + Math.sin(a) * rad;
      const cy = getTerrainHeight(cx, cz);
      if (cy < waterY + 0.15) continue;

      const h = 4.4 + rng() * 3.8;
      const stalk = new THREE.Group();
      stalk.position.set(cx, cy, cz);
      stalk.rotation.set((rng() - 0.5) * 0.16, rng() * Math.PI * 2, (rng() - 0.5) * 0.16);

      const segs = 4;
      const segH = h / segs;
      for (let s = 0; s < segs; s++) {
        const seg = new THREE.Mesh(culmGeo, bambooCulmMat);
        seg.scale.set(1 - s * 0.11, segH, 1 - s * 0.11);
        seg.position.y = (s + 0.5) * segH;
        seg.castShadow = true;
        stalk.add(seg);

        if (s > 0) {
          const ring = new THREE.Mesh(nodeGeo, bambooNodeMat);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = s * segH;
          stalk.add(ring);
        }
      }

      // Delicate fanning bamboo leaf tufts near upper 2 nodes
      for (let l = 0; l < 4; l++) {
        const la = (l / 4) * Math.PI * 2 + rng() * 0.5;
        const leaf = new THREE.Mesh(bLeafGeo, bambooLeafMat);
        leaf.scale.set(0.45, 0.82, 0.18);
        leaf.position.set(Math.cos(la) * 0.42, h * (0.72 + (l % 2) * 0.2), Math.sin(la) * 0.42);
        leaf.rotation.z = -Math.cos(la) * 1.15;
        leaf.rotation.x = Math.sin(la) * 1.15;
        stalk.add(leaf);
      }

      scene.add(stalk);
    }
    addCollider(bx, bz, 1.35);
  }

  // --- 5C. Exotic Giant Tropical Ferns & Broad-Leaf Monstera Rosettes ---
  const fernShape = new THREE.Shape();
  fernShape.moveTo(0, 0);
  fernShape.quadraticCurveTo(0.28, 0.45, 0.22, 1.05);
  fernShape.quadraticCurveTo(0.1, 1.48, 0, 1.72);
  fernShape.quadraticCurveTo(-0.1, 1.48, -0.22, 1.05);
  fernShape.quadraticCurveTo(-0.28, 0.45, 0, 0);
  const fernBladeGeo = new THREE.ShapeGeometry(fernShape, 5);
  // Arch the blade organically outward so every fern frond curves gracefully
  const fPos = fernBladeGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const fy = fPos.getY(i);
    const t = fy / 1.72;
    fPos.setZ(i, Math.sin(t * Math.PI * 0.72) * 0.62);
    fPos.setY(i, fy * (1.0 - t * 0.24));
  }
  fernBladeGeo.computeVertexNormals();

  const fernMatA = new THREE.MeshToonMaterial({
    color: 0x229954,
    gradientMap: toonGradientMap,
    side: THREE.DoubleSide,
  });
  const fernMatB = new THREE.MeshToonMaterial({
    color: 0x38b86d,
    gradientMap: toonGradientMap,
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < 30; i++) {
    const ang = (i / 30) * Math.PI * 2 + (rng() - 0.5) * 0.16;
    const rad = WATERFALL_ZONE.poolRadius - 0.8 + rng() * 9.5;
    const fx = poolX + Math.cos(ang) * rad;
    const fz = poolZ + Math.sin(ang) * rad;
    const fy = getTerrainHeight(fx, fz);
    if (fy < waterY + 0.05 || fy > 7.0) continue;

    const rosette = new THREE.Group();
    rosette.position.set(fx, fy - 0.06, fz);
    const rScale = 0.75 + rng() * 0.72;
    rosette.scale.setScalar(rScale);
    const frondCount = 6 + (i % 3);
    const mat = i % 2 === 0 ? fernMatA : fernMatB;
    for (let k = 0; k < frondCount; k++) {
      const ka = (k / frondCount) * Math.PI * 2 + rng() * 0.25;
      const frond = new THREE.Mesh(fernBladeGeo, mat);
      frond.rotation.y = ka;
      frond.rotation.x = 0.22 + rng() * 0.25;
      rosette.add(frond);
    }
    scene.add(rosette);
  }

  // --- 5D. Floating Giant Lily Pads & Blooming Pink/White Lotus Blossoms ---
  const lilyPadGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.05, 14, 1, false, 0.25, Math.PI * 1.85);
  const lilyPadMat = toonMat(0x288c52);
  const lotusPetalMat = toonMat(0xf9a8d4);
  const lotusWhiteMat = toonMat(0xf8fafc);
  const lotusCoreMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  const floatingLotuses: { group: THREE.Group; baseY: number; phase: number }[] = [];

  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rng() * 0.3;
    const r = 4.2 + rng() * (WATERFALL_ZONE.poolRadius - 6.2);
    const lx = poolX + Math.cos(a) * r;
    const lz = poolZ + Math.sin(a) * r;
    // Keep directly under the main plunge splash clear of lily pads
    if (Math.hypot(lx - plungeWorldCenter.x, lz - plungeWorldCenter.z) < 6.4) continue;

    const lg = new THREE.Group();
    const padScale = 0.72 + rng() * 0.78;
    lg.position.set(lx, waterY + 0.04, lz);
    lg.rotation.y = rng() * Math.PI * 2;

    const pad = new THREE.Mesh(lilyPadGeo, lilyPadMat);
    pad.scale.setScalar(padScale);
    lg.add(pad);

    if (i % 2 === 0) {
      const petalMat = i % 4 === 0 ? lotusWhiteMat : lotusPetalMat;
      const pGeo = new THREE.ConeGeometry(0.14, 0.34, 4);
      for (let p = 0; p < 6; p++) {
        const pa = (p / 6) * Math.PI * 2;
        const pet = new THREE.Mesh(pGeo, petalMat);
        pet.position.set(Math.cos(pa) * 0.16, 0.14, Math.sin(pa) * 0.16);
        pet.rotation.z = -Math.cos(pa) * 0.65;
        pet.rotation.x = Math.sin(pa) * 0.65;
        lg.add(pet);
      }
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), lotusCoreMat);
      core.position.y = 0.14;
      lg.add(core);
    }

    markDynamic(lg);
    scene.add(lg);
    floatingLotuses.push({ group: lg, baseY: waterY + 0.04, phase: rng() * Math.PI * 2 });
  }

  // --- 5E. Cattail Reeds & Bioluminescent Cyan-Teal Spirit Mushrooms ---
  const reedStemMat = toonMat(0x3f8f45);
  const cattailTopMat = toonMat(0x6b3e26);
  const mushStemMat = toonMat(0xdcfce7);
  const mushCapMat = new THREE.MeshStandardMaterial({
    color: 0x38e8d4,
    emissive: 0x0d9488,
    emissiveIntensity: 0.95,
    roughness: 0.32,
  });

  // Shoreline cattail reed clusters
  for (let c = 0; c < 12; c++) {
    const a = (c / 12) * Math.PI * 2 + 0.2;
    const rx = poolX + Math.cos(a) * (WATERFALL_ZONE.poolRadius - 0.3);
    const rz = poolZ + Math.sin(a) * (WATERFALL_ZONE.poolRadius - 0.3);
    const ry = getTerrainHeight(rx, rz);
    if (ry > 3.2) continue;

    for (let s = 0; s < 5; s++) {
      const sx = rx + (rng() - 0.5) * 1.1;
      const sz = rz + (rng() - 0.5) * 1.1;
      const h = 1.15 + rng() * 0.85;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, h, 5), reedStemMat);
      stem.position.set(sx, ry + h * 0.48, sz);
      stem.rotation.set((rng() - 0.5) * 0.22, 0, (rng() - 0.5) * 0.22);
      scene.add(stem);

      if (s % 2 === 0) {
        const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.24, 4, 6), cattailTopMat);
        head.position.set(sx, ry + h * 0.88, sz);
        scene.add(head);
      }
    }
  }

  // Luminous teal spirit mushroom fairy clusters nestled near mossy bank roots
  for (let m = 0; m < 10; m++) {
    const a = (m / 10) * Math.PI * 2 + 0.5;
    const mx = poolX + Math.cos(a) * (WATERFALL_ZONE.poolRadius + 1.8 + rng() * 3.5);
    const mz = poolZ + Math.sin(a) * (WATERFALL_ZONE.poolRadius + 1.8 + rng() * 3.5);
    const my = getTerrainHeight(mx, mz);
    if (my < waterY + 0.1 || my > 4.8) continue;

    for (let k = 0; k < 3; k++) {
      const sc = 0.55 + rng() * 0.75;
      const ox = mx + (rng() - 0.5) * 0.9;
      const oz = mz + (rng() - 0.5) * 0.9;
      const oy = getTerrainHeight(ox, oz);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * sc, 0.09 * sc, 0.42 * sc, 6), mushStemMat);
      st.position.set(ox, oy + 0.21 * sc, oz);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.28 * sc, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), mushCapMat);
      cap.position.set(ox, oy + 0.38 * sc, oz);
      scene.add(st, cap);
    }
  }

  // =========================================================================
  // 6. DISTANCE-GATED ZERO-GC ANIMATION UPDATE
  // =========================================================================
  function update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    skyColor: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
  ) {
    lagoonWaterMat.uniforms.uTime.value = elapsed;
    lagoonWaterMat.uniforms.uSkyColor.value.copy(skyColor);
    lagoonWaterMat.uniforms.uSunColor.value.copy(sunColor);
    lagoonWaterMat.uniforms.uSunDir.value.copy(sunDir);

    waterfallMat.uniforms.uTime.value = elapsed;
    waterfallMat.uniforms.uSkyColor.value.copy(skyColor);
    waterfallMat.uniforms.uSunColor.value.copy(sunColor);
    plungeFoamMat.uniforms.uTime.value = elapsed;

    // Only animate CPU mist, fireflies, lotuses & willow sway when player is within 95m
    const dist = Math.hypot(playerPos.x - poolX, playerPos.z - poolZ);
    if (dist > 95) return;

    const mAttr = mistPoints.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < mistData.length; i++) {
      const md = mistData[i];
      const life = (md.phase + elapsed * md.speed) % 1.0;
      const y = waterY + 0.35 + life * md.maxH;
      const spread = life * 2.1;
      const x = md.baseX + Math.sin(faceAngle) * spread + Math.sin(elapsed * 0.9 + i) * 0.45 * md.drift;
      const z = md.baseZ + Math.cos(faceAngle) * spread + Math.cos(elapsed * 0.8 + i) * 0.45 * md.drift;
      mAttr.setXYZ(i, x, y, z);
    }
    mAttr.needsUpdate = true;

    const fAttr = lagoonFireflies.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < ffData.length; i++) {
      const fd = ffData[i];
      const t = elapsed * fd.spd + fd.ph;
      fAttr.setXYZ(
        i,
        fd.ox + Math.cos(t) * fd.rad,
        fd.oy + Math.sin(t * 1.4) * 0.55,
        fd.oz + Math.sin(t * 0.85) * fd.rad,
      );
    }
    fAttr.needsUpdate = true;

    for (let i = 0; i < floatingLotuses.length; i++) {
      const fl = floatingLotuses[i];
      fl.group.position.y = fl.baseY + Math.sin(elapsed * 1.7 + fl.phase) * 0.045;
      fl.group.rotation.z = Math.sin(elapsed * 1.2 + fl.phase) * 0.04;
    }

    for (let i = 0; i < swayingWillowCanopies.length; i++) {
      const wc = swayingWillowCanopies[i];
      wc.group.rotation.z = Math.sin(elapsed * 1.35 + wc.phase) * 0.032;
      wc.group.rotation.x = Math.cos(elapsed * 1.05 + wc.phase) * 0.022;
    }
    void dt;
  }

  return {
    lagoonWaterMat,
    waterfallMat,
    update,
  };
}
