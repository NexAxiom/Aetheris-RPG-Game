import * as THREE from 'three';
import {
  ECLIPSE_ARENA,
  SHRINE_ARENA,
  WATER_ARENA,
  createToonMat,
  getTerrainHeight,
  lerp,
} from './constants';
import { markDynamic } from './staticBatch';

export interface BossArenaEngagement {
  kurogane: boolean;
  mizuchi: boolean;
  vaelor: boolean;
}

export interface BossArenasResult {
  shrineRuneRing: THREE.Group;
  waterRuneRing: THREE.Group;
  eclipseRuneRing: THREE.Group;
  waterBarrierMesh: THREE.Mesh;
  eclipseBarrierMesh: THREE.Mesh;
  sanctumWaterMat: THREE.ShaderMaterial;
  sakuraPetals: THREE.Points;
  monsoonRain: THREE.Points;
  eclipseMist: THREE.Points;
  goldenFireflies: THREE.Points;
  update: (dt: number, elapsed: number, engaged: BossArenaEngagement) => void;
}

// ============================================================================
// PROCEDURAL HIGH-RES ARENA FLOOR CANVAS TEXTURES (ZERO EXTERNAL ASSETS)
// ============================================================================

function createShrineFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rMax = size * 0.49;

  // Base weathered mountain slate gradient
  const baseGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, rMax);
  baseGrad.addColorStop(0, '#929aa8');
  baseGrad.addColorStop(0.55, '#7c8594');
  baseGrad.addColorStop(0.88, '#66707f');
  baseGrad.addColorStop(1, '#525b68');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic stone speckle & moss around outer edge
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1900; i++) {
    const a = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * rMax;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    const s = 1.2 + rand() * 3.2;
    const v = Math.floor(96 + rand() * 58);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 12}, 0.22)`;
    ctx.fillRect(x, y, s, s);
  }

  // Moss patches near the outer mountain stone rim
  for (let i = 0; i < 120; i++) {
    const a = rand() * Math.PI * 2;
    const rad = rMax * (0.78 + rand() * 0.2);
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    const mr = 4 + rand() * 11;
    const mg = ctx.createRadialGradient(x, y, 1, x, y, mr);
    mg.addColorStop(0, 'rgba(68, 114, 64, 0.42)');
    mg.addColorStop(1, 'rgba(68, 114, 64, 0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(x, y, mr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Concentric carved Japanese dojo flagstones & radial mortar joints
  const rings = [42, 86, 134, 182, 224, 246];
  const segments = [12, 18, 24, 30, 36];

  for (let ri = 0; ri < rings.length - 1; ri++) {
    const r0 = rings[ri];
    const r1 = rings[ri + 1];
    const segCount = segments[ri];
    const rotOff = ri * 0.14;
    for (let s = 0; s < segCount; s++) {
      const a0 = (s / segCount) * Math.PI * 2 + rotOff;
      const a1 = ((s + 1) / segCount) * Math.PI * 2 + rotOff;
      // Subtle individual stone slab tint variation
      const shade = Math.floor((rand() - 0.5) * 24);
      ctx.fillStyle =
        shade > 0 ? `rgba(225, 232, 242, ${shade * 0.0045})` : `rgba(34, 40, 50, ${-shade * 0.005})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r1, a0, a1);
      ctx.arc(cx, cy, r0, a1, a0, true);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Mortar grooves (dark recessed seams + subtle top highlight)
  ctx.strokeStyle = 'rgba(34, 40, 52, 0.72)';
  ctx.lineWidth = 2.4;
  for (const r of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const r0 = rings[ri];
    const r1 = rings[ri + 1];
    const segCount = segments[ri];
    const rotOff = ri * 0.14;
    for (let s = 0; s < segCount; s++) {
      const a = (s / segCount) * Math.PI * 2 + rotOff;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  }

  // Engraved crimson-gold samurai duel border & center mon emblem
  ctx.strokeStyle = 'rgba(185, 58, 62, 0.62)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(218, 174, 82, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 40, 0, Math.PI * 2);
  ctx.stroke();

  // Crossed-diamond samurai crest in center
  ctx.strokeStyle = 'rgba(168, 46, 52, 0.58)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
    ctx.lineTo(cx + Math.cos(a) * 68, cy + Math.sin(a) * 68);
    ctx.stroke();
  }

  // Battle-scarred blade & impact cracks radiating across slabs
  ctx.strokeStyle = 'rgba(24, 28, 36, 0.62)';
  ctx.lineWidth = 1.6;
  for (let c = 0; c < 18; c++) {
    const a = rand() * Math.PI * 2;
    let rad = 30 + rand() * 165;
    let x = cx + Math.cos(a) * rad;
    let y = cy + Math.sin(a) * rad;
    ctx.beginPath();
    ctx.moveTo(x, y);
    let ang = a + (rand() - 0.5) * 1.4;
    for (let step = 0; step < 5; step++) {
      const len = 8 + rand() * 14;
      ang += (rand() - 0.5) * 0.9;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createWaterSanctumFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rMax = size * 0.49;

  // Deep jade-teal submerged temple limestone
  const baseGrad = ctx.createRadialGradient(cx, cy, 16, cx, cy, rMax);
  baseGrad.addColorStop(0, '#5a949e');
  baseGrad.addColorStop(0.55, '#467d87');
  baseGrad.addColorStop(0.85, '#356670');
  baseGrad.addColorStop(1, '#294f59');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  let seed = 8821;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Concentric temple mosaic tiles with turquoise & pale-limestone variation
  const rings = [38, 82, 128, 178, 224, 246];
  const segments = [8, 16, 24, 32, 36];
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const r0 = rings[ri];
    const r1 = rings[ri + 1];
    const segCount = segments[ri];
    for (let s = 0; s < segCount; s++) {
      const a0 = (s / segCount) * Math.PI * 2;
      const a1 = ((s + 1) / segCount) * Math.PI * 2;
      const alt = (s + ri) % 2 === 0;
      ctx.fillStyle = alt ? 'rgba(130, 224, 232, 0.14)' : 'rgba(22, 56, 66, 0.18)';
      ctx.beginPath();
      ctx.arc(cx, cy, r1, a0, a1);
      ctx.arc(cx, cy, r0, a1, a0, true);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Carved stone joints
  ctx.strokeStyle = 'rgba(18, 44, 54, 0.72)';
  ctx.lineWidth = 2.6;
  for (const r of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const r0 = rings[ri];
    const r1 = rings[ri + 1];
    const segCount = segments[ri];
    for (let s = 0; s < segCount; s++) {
      const a = (s / segCount) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  }

  // Luminous aqua temple mandala inlay (8-point tidal compass)
  ctx.strokeStyle = 'rgba(103, 232, 249, 0.56)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 105, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.moveTo(cx + Math.cos(a) * 38, cy + Math.sin(a) * 38);
    ctx.lineTo(cx + Math.cos(a) * 176, cy + Math.sin(a) * 176);
  }
  ctx.stroke();

  // Sea-moss & silt mottling near outer basin walls
  for (let i = 0; i < 140; i++) {
    const a = rand() * Math.PI * 2;
    const rad = rMax * (0.68 + rand() * 0.3);
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    const mr = 5 + rand() * 14;
    const mg = ctx.createRadialGradient(x, y, 1, x, y, mr);
    mg.addColorStop(0, 'rgba(38, 108, 88, 0.42)');
    mg.addColorStop(1, 'rgba(38, 108, 88, 0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(x, y, mr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createEclipseFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rMax = size * 0.49;

  // Deep obsidian-basalt celestial sanctuary floor
  const baseGrad = ctx.createRadialGradient(cx, cy, 14, cx, cy, rMax);
  baseGrad.addColorStop(0, '#463766');
  baseGrad.addColorStop(0.45, '#33274d');
  baseGrad.addColorStop(0.84, '#241b38');
  baseGrad.addColorStop(1, '#191228');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  let seed = 9943;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Concentric fractured basalt blocks
  const rings = [44, 92, 144, 196, 232, 248];
  const segments = [12, 18, 24, 30, 36];
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const r0 = rings[ri];
    const r1 = rings[ri + 1];
    const segCount = segments[ri];
    const off = ri * 0.18;
    for (let s = 0; s < segCount; s++) {
      const a0 = (s / segCount) * Math.PI * 2 + off;
      const a1 = ((s + 1) / segCount) * Math.PI * 2 + off;
      const d = (rand() - 0.5) * 26;
      ctx.fillStyle = d > 0 ? `rgba(170, 140, 235, ${d * 0.004})` : `rgba(8, 5, 16, ${-d * 0.007})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r1, a0, a1);
      ctx.arc(cx, cy, r0, a1, a0, true);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Deep carved obsidian masonry lines
  ctx.strokeStyle = 'rgba(10, 6, 20, 0.84)';
  ctx.lineWidth = 2.8;
  for (const r of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const r0 = rings[ri];
    const r1 = rings[ri + 1];
    const segCount = segments[ri];
    const off = ri * 0.18;
    for (let s = 0; s < segCount; s++) {
      const a = (s / segCount) * Math.PI * 2 + off;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  }

  // Metallic gold-silver celestial astrolabe rings & eclipse crescent inlay
  ctx.strokeStyle = 'rgba(226, 198, 128, 0.52)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 170, 0, Math.PI * 2);
  ctx.stroke();

  // 12 zodiacal astrolabe rays + phase dots
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(216, 180, 254, 0.52)' : 'rgba(196, 165, 110, 0.34)';
    ctx.lineWidth = i % 3 === 0 ? 2.8 : 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
    ctx.lineTo(cx + Math.cos(a) * 224, cy + Math.sin(a) * 224);
    ctx.stroke();

    // Small eclipsed moon phase medallions around r=144
    const mx = cx + Math.cos(a) * 144;
    const my = cy + Math.sin(a) * 144;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(192, 132, 252, 0.58)' : 'rgba(250, 204, 21, 0.48)';
    ctx.beginPath();
    ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glowing amethyst void fractures radiating outward from the shattered center
  for (let f = 0; f < 14; f++) {
    const a = (f / 14) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    let x = cx + Math.cos(a) * (24 + rand() * 35);
    let y = cy + Math.sin(a) * (24 + rand() * 35);
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.55)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(x, y);
    let ang = a;
    for (let st = 0; st < 6; st++) {
      ang += (rand() - 0.5) * 0.72;
      const len = 12 + rand() * 18;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Helper for crisp, Z-fighting-free arcane rune rings
function createLayeredRuneRing(
  outerR: number,
  innerR: number,
  primaryHex: number,
  accentHex: number,
  glyphCount: number,
): { group: THREE.Group; primaryMat: THREE.MeshBasicMaterial; accentMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const primaryMat = new THREE.MeshBasicMaterial({
    color: primaryHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const accentMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  // Main outer & inner boundary bands
  const rOuter = new THREE.Mesh(new THREE.RingGeometry(outerR - 0.34, outerR, 64), primaryMat);
  rOuter.rotation.x = -Math.PI / 2;
  const rOuterTrim = new THREE.Mesh(new THREE.RingGeometry(outerR - 0.92, outerR - 0.76, 64), accentMat);
  rOuterTrim.rotation.x = -Math.PI / 2;

  const rInner = new THREE.Mesh(new THREE.RingGeometry(innerR - 0.28, innerR, 48), primaryMat);
  rInner.rotation.x = -Math.PI / 2;
  const rInnerTrim = new THREE.Mesh(new THREE.RingGeometry(innerR + 0.45, innerR + 0.58, 48), accentMat);
  rInnerTrim.rotation.x = -Math.PI / 2;

  group.add(rOuter, rOuterTrim, rInner, rInnerTrim);

  // Cardinal & intercardinal diamond rune pips along both rings
  const diamondGeo = new THREE.CircleGeometry(0.46, 4);
  diamondGeo.rotateX(-Math.PI / 2);
  const smallDiamondGeo = new THREE.CircleGeometry(0.28, 4);
  smallDiamondGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < glyphCount; i++) {
    const a = (i / glyphCount) * Math.PI * 2;
    const isMajor = i % 2 === 0;
    const glyph = new THREE.Mesh(isMajor ? diamondGeo : smallDiamondGeo, isMajor ? accentMat : primaryMat);
    const rad = outerR - 0.48;
    glyph.position.set(Math.cos(a) * rad, 0.01, Math.sin(a) * rad);
    glyph.rotation.y = -a;
    group.add(glyph);

    if (isMajor) {
      const innerGlyph = new THREE.Mesh(smallDiamondGeo, accentMat);
      innerGlyph.position.set(Math.cos(a) * (innerR + 0.2), 0.01, Math.sin(a) * (innerR + 0.2));
      innerGlyph.rotation.y = -a + Math.PI * 0.25;
      group.add(innerGlyph);
    }
  }

  return { group, primaryMat, accentMat };
}

// ============================================================================
// MAIN BUILDER FOR ALL 3 UPGRADED BOSS ARENAS
// ============================================================================

export function buildBossArenas(
  scene: THREE.Scene,
  toonGradientMap: THREE.DataTexture,
  addCollider: (x: number, z: number, r: number) => void,
  createAnimeTree: (x: number, z: number, scale: number, blossom: boolean) => void,
  createWaterShaderMat: (
    deepHex: number,
    shallowHex: number,
    opacity: number,
    foamEdge?: number,
  ) => THREE.ShaderMaterial,
  rng: () => number,
): BossArenasResult {
  const toonMat = (hex: number) => createToonMat(hex, toonGradientMap);

  // Animated handles collected across all 3 arenas (updated with zero GC allocations)
  const shrineFlames: { outer: THREE.Mesh; inner: THREE.Mesh; baseY: number; phase: number }[] = [];
  const shrineBanners: { cloth: THREE.Mesh; baseRotZ: number; phase: number }[] = [];
  const tideWaterfalls: { stream: THREE.Mesh; foam: THREE.Mesh; phase: number }[] = [];
  let tidePortalCrystal: THREE.Mesh | null = null;
  let tidePortalCrystalBaseY = 0;
  const tideFloatingLotuses: { group: THREE.Group; baseY: number; phase: number }[] = [];
  const eclipseFloaters: {
    obj: THREE.Object3D;
    baseY: number;
    amp: number;
    speed: number;
    phase: number;
    spinY: number;
  }[] = [];
  let eclipseArchRingA: THREE.Mesh | null = null;
  let eclipseArchRingB: THREE.Mesh | null = null;

  // Shared high-craft PBR accent materials
  const forgedIronMat = new THREE.MeshStandardMaterial({
    color: 0x2a313c,
    roughness: 0.42,
    metalness: 0.78,
  });
  const antiqueGoldMat = new THREE.MeshStandardMaterial({
    color: 0xeab949,
    roughness: 0.24,
    metalness: 0.88,
    emissive: 0x5c3e04,
    emissiveIntensity: 0.2,
  });
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff6b24,
    transparent: true,
    opacity: 0.92,
  });
  const flameInnerMat = new THREE.MeshBasicMaterial({ color: 0xfff3a8 });
  const coalBedMat = new THREE.MeshBasicMaterial({ color: 0xd9381e });
  const violetFlameOuterMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.88,
  });
  const violetFlameInnerMat = new THREE.MeshBasicMaterial({ color: 0xf5d0fe });

  const rockGeo = new THREE.DodecahedronGeometry(1, 0);

  // =========================================================================
  // 1. BOSS 1 ARENA — SHRINE MOUNTAIN PLATEAU (KUROGANE)
  // =========================================================================
  let shrineRuneRing: THREE.Group;
  let shrineRunePrimaryMat: THREE.MeshBasicMaterial;
  let shrineRuneAccentMat: THREE.MeshBasicMaterial;
  let sakuraPetals: THREE.Points;
  {
    const cx = SHRINE_ARENA.x;
    const cz = SHRINE_ARENA.z;
    const ay = SHRINE_ARENA.plateauY;

    const shrineFloorTex = createShrineFloorTexture();
    const shrineFloorMat = new THREE.MeshStandardMaterial({
      map: shrineFloorTex,
      roughness: 0.84,
      metalness: 0.08,
    });
    const carvedStoneMat = new THREE.MeshStandardMaterial({
      color: 0x7a8494,
      roughness: 0.86,
      metalness: 0.06,
    });
    const darkShrineStoneMat = new THREE.MeshStandardMaterial({
      color: 0x4b5463,
      roughness: 0.88,
      metalness: 0.08,
    });
    const paleCurbMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b4,
      roughness: 0.78,
      metalness: 0.05,
    });
    const shrineVermilionMat = new THREE.MeshStandardMaterial({
      color: 0xc22b2b,
      roughness: 0.44,
      metalness: 0.14,
    });
    const darkRoofTileMat = new THREE.MeshStandardMaterial({
      color: 0x262d38,
      roughness: 0.62,
      metalness: 0.24,
    });
    const bannerClothMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.78,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const darkWoodMat = toonMat(0x52341d);
    const paperShideMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });
    const lanternPaperMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
    const cliffRockMat = toonMat(0x5f6a78);

    // Tiered Stone Arena Platform (stepped outer plinth + textured flagstone main combat disk)
    const lowerPlinth = new THREE.Mesh(new THREE.CylinderGeometry(24.7, 25.9, 0.56, 48), darkShrineStoneMat);
    lowerPlinth.position.set(cx, ay - 0.36, cz);
    lowerPlinth.receiveShadow = true;
    scene.add(lowerPlinth);

    const arenaDisk = new THREE.Mesh(new THREE.CylinderGeometry(23.5, 24.0, 0.38, 48), shrineFloorMat);
    arenaDisk.position.set(cx, ay - 0.16, cz);
    arenaDisk.receiveShadow = true;
    scene.add(arenaDisk);

    // Carved outer curb ring stones & low weathered parapet walls (open cleanly at south entrance)
    const curbSegments = 36;
    const curbBlockGeo = new THREE.BoxGeometry(3.85, 0.46, 0.92);
    const parapetGeo = new THREE.BoxGeometry(3.65, 1.05, 0.62);
    const parapetCapGeo = new THREE.BoxGeometry(3.85, 0.18, 0.78);
    for (let i = 0; i < curbSegments; i++) {
      const ang = (i / curbSegments) * Math.PI * 2;
      let diffSouth = ang - Math.PI * 0.5;
      while (diffSouth > Math.PI) diffSouth -= Math.PI * 2;
      while (diffSouth < -Math.PI) diffSouth += Math.PI * 2;
      if (Math.abs(diffSouth) < 0.24) continue; // Keep south Torii entry corridor wide open

      const rx = cx + Math.cos(ang) * 23.6;
      const rz = cz + Math.sin(ang) * 23.6;
      const curb = new THREE.Mesh(curbBlockGeo, paleCurbMat);
      curb.position.set(rx, ay + 0.18, rz);
      curb.rotation.y = -ang + Math.PI * 0.5;
      curb.castShadow = true;
      curb.receiveShadow = true;
      scene.add(curb);

      // Add low weathered parapet segments between perimeter pillars (skipping north altar gap)
      let diffNorth = ang + Math.PI * 0.5;
      while (diffNorth > Math.PI) diffNorth -= Math.PI * 2;
      while (diffNorth < -Math.PI) diffNorth += Math.PI * 2;
      if (i % 3 !== 0 && Math.abs(diffSouth) > 0.36 && Math.abs(diffNorth) > 0.32) {
        const wallH = i % 2 === 0 ? 1.0 : 0.76;
        const wall = new THREE.Mesh(parapetGeo, carvedStoneMat);
        wall.scale.y = wallH;
        wall.position.set(cx + Math.cos(ang) * 24.05, ay + 0.22 + wallH * 0.5, cz + Math.sin(ang) * 24.05);
        wall.rotation.y = -ang + Math.PI * 0.5;
        wall.castShadow = true;
        wall.receiveShadow = true;
        scene.add(wall);

        const cap = new THREE.Mesh(parapetCapGeo, darkShrineStoneMat);
        cap.position.set(cx + Math.cos(ang) * 24.05, ay + 0.22 + wallH + 0.08, cz + Math.sin(ang) * 24.05);
        cap.rotation.y = -ang + Math.PI * 0.5;
        cap.castShadow = true;
        scene.add(cap);
      }
    }

    // Stepped stone threshold stairs leading from the south ramp into the Torii entrance
    for (let s = 0; s < 4; s++) {
      const stepZ = cz + 24.0 + s * 1.15;
      const stepY = ay - 0.08 - s * 0.14;
      const step = new THREE.Mesh(new THREE.BoxGeometry(7.6 + s * 0.4, 0.28, 1.18), paleCurbMat);
      step.position.set(cx, stepY, stepZ);
      step.receiveShadow = true;
      step.castShadow = true;
      scene.add(step);
    }

    // Upgraded Layered Crimson-Gold Samurai Duel Rune Ring
    const shrineRing = createLayeredRuneRing(21.7, 7.1, 0xf43f5e, 0xfbbf24, 16);
    shrineRuneRing = shrineRing.group;
    shrineRunePrimaryMat = shrineRing.primaryMat;
    shrineRuneAccentMat = shrineRing.accentMat;
    shrineRuneRing.position.set(cx, ay + 0.06, cz);
    scene.add(shrineRuneRing);

    // --- GRAND MULTI-PART CURVED KASAGI TORII GATE (South Entrance) ---
    {
      const torii = new THREE.Group();
      torii.position.set(cx, ay - 0.12, cz + 25.4);

      const baseGeo = new THREE.CylinderGeometry(0.58, 0.78, 0.95, 10);
      const collarGeo = new THREE.CylinderGeometry(0.49, 0.54, 0.34, 10);
      const colGeo = new THREE.CylinderGeometry(0.36, 0.48, 7.2, 12);

      for (const side of [-1, 1]) {
        const px = side * 3.85;
        const base = new THREE.Mesh(baseGeo, darkShrineStoneMat);
        base.position.set(px, 0.48, 0);
        base.castShadow = true;
        base.receiveShadow = true;

        const collar = new THREE.Mesh(collarGeo, forgedIronMat);
        collar.position.set(px, 1.05, 0);

        const col = new THREE.Mesh(colGeo, shrineVermilionMat);
        col.position.set(px, 4.25, 0);
        col.rotation.z = side * 0.045; // Authentic subtle inward batter of Japanese Torii pillars
        col.castShadow = true;
        col.receiveShadow = true;

        const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.28, 10), forgedIronMat);
        topCap.position.set(px - side * 0.14, 7.65, 0);

        torii.add(base, collar, col, topCap);
      }

      // Lower tie-beam (Nuki) with projecting wedge blocks (Kusabi)
      const nuki = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.46, 0.56), shrineVermilionMat);
      nuki.position.set(0, 5.95, 0);
      nuki.castShadow = true;
      torii.add(nuki);

      for (const side of [-1, 1]) {
        const wedge = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.68, 0.66), forgedIronMat);
        wedge.position.set(side * 4.55, 5.95, 0);
        torii.add(wedge);
      }

      // Upper lintel (Shimaki) + sculpted upturned Kasagi roof beam (center + flared wings)
      const shimaki = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.44, 0.78), shrineVermilionMat);
      shimaki.position.set(0, 7.55, 0);
      shimaki.castShadow = true;
      torii.add(shimaki);

      const kasagiCenter = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.46, 1.08), darkRoofTileMat);
      kasagiCenter.position.set(0, 7.98, 0);
      kasagiCenter.castShadow = true;
      torii.add(kasagiCenter);

      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.42, 1.06), darkRoofTileMat);
        wing.position.set(side * 4.62, 8.24, 0);
        wing.rotation.z = side * 0.22;
        wing.castShadow = true;
        const endCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.48, 1.12), antiqueGoldMat);
        endCap.position.set(side * 5.88, 8.52, 0);
        endCap.rotation.z = side * 0.22;
        torii.add(wing, endCap);
      }

      // Central Gakuzuka Plaque with golden border
      const plaqueFrame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.56, 0.28), antiqueGoldMat);
      plaqueFrame.position.set(0, 6.76, 0.14);
      const plaqueFace = new THREE.Mesh(new THREE.BoxGeometry(0.94, 1.3, 0.32), darkRoofTileMat);
      plaqueFace.position.set(0, 6.76, 0.15);
      const crestDiamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), antiqueGoldMat);
      crestDiamond.scale.set(1, 1.35, 0.4);
      crestDiamond.position.set(0, 6.76, 0.34);
      torii.add(plaqueFrame, plaqueFace, crestDiamond);

      // Sacred Shimenawa rope & hanging white paper Shide zig-zags
      const ropeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-3.65, 5.7, 0.34),
        new THREE.Vector3(-1.8, 5.25, 0.38),
        new THREE.Vector3(0, 5.05, 0.4),
        new THREE.Vector3(1.8, 5.25, 0.38),
        new THREE.Vector3(3.65, 5.7, 0.34),
      ]);
      const ropeMesh = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 18, 0.12, 7, false), toonMat(0xd6b57c));
      torii.add(ropeMesh);
      for (const sx of [-2.0, -0.75, 0.75, 2.0]) {
        const shide = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.64), paperShideMat);
        shide.position.set(sx, 4.9 - Math.abs(sx) * -0.11, 0.42);
        shide.rotation.z = sx > 0 ? -0.14 : 0.14;
        torii.add(shide);
      }

      scene.add(torii);
      addCollider(cx - 3.85, cz + 25.4, 0.85);
      addCollider(cx + 3.85, cz + 25.4, 0.85);

      // Flanking Carved Stone Tōrō Lanterns at the entrance
      for (const side of [-1, 1]) {
        const lx = cx + side * 6.35;
        const lz = cz + 25.8;
        const ly = getTerrainHeight(lx, lz);
        const toro = new THREE.Group();
        toro.position.set(lx, ly, lz);

        const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.84, 0.45, 6), darkShrineStoneMat);
        tBase.position.y = 0.22;
        const tShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.55, 6), carvedStoneMat);
        tShaft.position.y = 1.2;
        const tPlatform = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.44, 0.28, 6), darkShrineStoneMat);
        tPlatform.position.y = 2.08;
        const tFirebox = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.62, 6), lanternPaperMat);
        tFirebox.position.y = 2.52;
        const tRoof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.68, 6), darkRoofTileMat);
        tRoof.position.y = 3.12;
        const tFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), antiqueGoldMat);
        tFinial.position.y = 3.56;
        toro.add(tBase, tShaft, tPlatform, tFirebox, tRoof, tFinial);
        toro.traverse((c) => {
          if (c instanceof THREE.Mesh && c.material !== lanternPaperMat) {
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        scene.add(toro);
        addCollider(lx, lz, 0.85);
      }
    }

    // --- SCULPTED PERIMETER RING: BRAZIER MONOLITHS & SAMURAI WAR-BANNER POSTS ---
    const pillarCount = 12;
    for (let i = 0; i < pillarCount; i++) {
      const angle = (i / pillarCount) * Math.PI * 2;
      let diffSouth = angle - Math.PI * 0.5;
      while (diffSouth > Math.PI) diffSouth -= Math.PI * 2;
      while (diffSouth < -Math.PI) diffSouth += Math.PI * 2;
      if (Math.abs(diffSouth) < 0.38) continue; // Keep south entrance clear

      let diffNorth = angle + Math.PI * 0.5;
      while (diffNorth > Math.PI) diffNorth -= Math.PI * 2;
      while (diffNorth < -Math.PI) diffNorth += Math.PI * 2;
      if (Math.abs(diffNorth) < 0.28) continue; // Leave north center open for Ancestral Shrine backdrop

      const px = cx + Math.cos(angle) * 23.45;
      const pz = cz + Math.sin(angle) * 23.45;

      const unit = new THREE.Group();
      unit.position.set(px, ay, pz);
      unit.rotation.y = -angle - Math.PI * 0.5; // Local +Z faces inward toward arena center

      if (i % 2 === 1) {
        // Composite Stone & Forged-Iron Brazier Pillar with Animated Multi-Layer Flame
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.56, 1.55), darkShrineStoneMat);
        plinth.position.y = 0.28;
        plinth.castShadow = true;
        plinth.receiveShadow = true;

        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, 2.35, 8), carvedStoneMat);
        shaft.position.y = 1.72;
        shaft.castShadow = true;
        shaft.receiveShadow = true;

        const ironRing = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.07, 6, 12), forgedIronMat);
        ironRing.rotation.x = Math.PI / 2;
        ironRing.position.y = 2.86;

        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.44, 0.58, 8), forgedIronMat);
        bowl.position.y = 3.18;
        bowl.castShadow = true;

        const coals = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.62, 0.16, 8), coalBedMat);
        coals.position.y = 3.44;

        const fOuter = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.18, 7), flameOuterMat);
        fOuter.position.y = 4.02;
        const fInner = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 6), flameInnerMat);
        fInner.position.y = 3.85;

        unit.add(plinth, shaft, ironRing, bowl, coals, fOuter, fInner);
        shrineFlames.push({ outer: fOuter, inner: fInner, baseY: 4.02, phase: i * 1.17 });
      } else {
        // Tall Sculpted Samurai Shrine Pillar with Waving Crimson Battle Banner
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.68, 1.68), darkShrineStoneMat);
        plinth.position.y = 0.34;
        plinth.castShadow = true;
        plinth.receiveShadow = true;

        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.6, 4.35, 8), carvedStoneMat);
        shaft.position.y = 2.82;
        shaft.castShadow = true;
        shaft.receiveShadow = true;

        const capBase = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.34, 1.5), darkShrineStoneMat);
        capBase.position.y = 5.1;
        capBase.castShadow = true;

        const capRoof = new THREE.Mesh(new THREE.ConeGeometry(1.18, 0.66, 4), darkRoofTileMat);
        capRoof.rotation.y = Math.PI * 0.25;
        capRoof.position.y = 5.58;
        capRoof.castShadow = true;

        const goldBand = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.055, 6, 12), antiqueGoldMat);
        goldBand.rotation.x = Math.PI / 2;
        goldBand.position.y = 4.38;

        // Projecting iron banner pole facing slightly inward with waving crimson war-banner
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.65, 6), forgedIronMat);
        pole.rotation.x = Math.PI / 2;
        pole.position.set(0, 4.58, 0.78);

        const bannerPivot = new THREE.Group();
        bannerPivot.position.set(0, 4.52, 1.05);
        const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 2.35), bannerClothMat);
        cloth.position.y = -1.18;
        cloth.castShadow = true;
        const goldHem = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.12, 0.06), antiqueGoldMat);
        goldHem.position.y = -2.32;
        const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), antiqueGoldMat);
        emblem.scale.set(1, 1.35, 0.25);
        emblem.position.set(0, -0.9, 0.03);
        bannerPivot.add(cloth, goldHem, emblem);

        unit.add(plinth, shaft, capBase, capRoof, goldBand, pole, bannerPivot);
        shrineBanners.push({ cloth: bannerPivot as unknown as THREE.Mesh, baseRotZ: 0, phase: i * 0.93 });
      }

      scene.add(unit);
      addCollider(px, pz, 0.92);
    }

    // --- ANCESTRAL NORTH SHRINE SANCTUARY (Framing Kurogane's Arena) ---
    {
      const shrine = new THREE.Group();
      shrine.position.set(cx, ay, cz - 25.8);

      const base = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.05, 4.8), darkShrineStoneMat);
      base.position.y = 0.52;
      base.castShadow = true;
      base.receiveShadow = true;

      const step1 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.36, 1.0), paleCurbMat);
      step1.position.set(0, 0.18, 2.75);
      const step2 = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.36, 0.8), paleCurbMat);
      step2.position.set(0, 0.54, 2.38);

      const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.3, 3.4), darkWoodMat);
      body.position.y = 2.65;
      body.castShadow = true;
      body.receiveShadow = true;

      const doorway = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.3, 0.18), lanternPaperMat);
      doorway.position.set(0, 2.25, 1.72);

      // 4 vermilion porch columns
      const pColGeo = new THREE.CylinderGeometry(0.18, 0.22, 3.35, 8);
      for (const sx of [-2.95, -1.15, 1.15, 2.95]) {
        const pc = new THREE.Mesh(pColGeo, shrineVermilionMat);
        pc.position.set(sx, 2.7, 1.98);
        pc.castShadow = true;
        shrine.add(pc);
      }

      // Sweeping two-tier curved Japanese kawara roof
      const mainRoof = new THREE.Mesh(new THREE.ConeGeometry(5.85, 2.45, 4), darkRoofTileMat);
      mainRoof.rotation.y = Math.PI * 0.25;
      mainRoof.scale.set(1.22, 1.0, 0.86);
      mainRoof.position.y = 5.45;
      mainRoof.castShadow = true;

      const ridge = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.36, 0.48), darkRoofTileMat);
      ridge.position.y = 6.58;
      const ridgeGoldL = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), antiqueGoldMat);
      ridgeGoldL.position.set(-3.2, 6.72, 0);
      const ridgeGoldR = ridgeGoldL.clone();
      ridgeGoldR.position.x = 3.2;

      // Ceremonial Katana Offering Stand in front of sanctuary
      const rackStand = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.72, 0.42), darkWoodMat);
      rackStand.position.set(0, 1.38, 2.02);
      const bladeDisplay = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.08, 0.08), antiqueGoldMat);
      bladeDisplay.position.set(0, 1.82, 2.05);

      shrine.add(base, step1, step2, body, doorway, mainRoof, ridge, ridgeGoldL, ridgeGoldR, rackStand, bladeDisplay);
      scene.add(shrine);
      addCollider(cx, cz - 25.8, 3.6);
    }

    // Twin Giant Sacred Sakura Trees framing the Ancestral Sanctuary (using untouched createAnimeTree!)
    createAnimeTree(cx - 10.5, cz - 26.2, 1.85, true);
    createAnimeTree(cx + 10.5, cz - 26.2, 1.85, true);

    // Rugged mountain cliff boulders hugging the outer plateau rim
    for (let b = 0; b < 14; b++) {
      const ang = (b / 14) * Math.PI * 2 + 0.22;
      let diffSouth = ang - Math.PI * 0.5;
      while (diffSouth > Math.PI) diffSouth -= Math.PI * 2;
      while (diffSouth < -Math.PI) diffSouth += Math.PI * 2;
      if (Math.abs(diffSouth) < 0.45) continue;
      const rad = 26.2 + (b % 3) * 1.1;
      const bx = cx + Math.cos(ang) * rad;
      const bz = cz + Math.sin(ang) * rad;
      const by = getTerrainHeight(bx, bz);
      const s = 1.2 + (b % 3) * 0.55;
      const rock = new THREE.Mesh(rockGeo, cliffRockMat);
      rock.position.set(bx, by + s * 0.35, bz);
      rock.scale.set(s * 1.4, s * 0.9, s * 1.15);
      rock.rotation.set(b * 0.7, b * 1.3, b * 0.4);
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);
    }

    // Drifting Sakura Petals across Shrine Plateau
    const pCount = 95;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = cx + (rng() - 0.5) * 46;
      pPos[i * 3 + 1] = ay + 1 + rng() * 14;
      pPos[i * 3 + 2] = cz + (rng() - 0.5) * 46;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    sakuraPetals = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: 0xf9a8d4, size: 0.34, transparent: true, opacity: 0.88 }),
    );
    scene.add(sakuraPetals);
  }

  // =========================================================================
  // 2. BOSS 2 ARENA — SUNKEN TIDE SANCTUM (MIZUCHI)
  // =========================================================================
  let sanctumWaterMat: THREE.ShaderMaterial;
  let waterRuneRing: THREE.Group;
  let waterRunePrimaryMat: THREE.MeshBasicMaterial;
  const createSealBarrierTexture = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const sCtx = c.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createLinearGradient(0, 256, 0, 0);
      grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.22, 'rgba(255,255,255,0.52)');
      grad.addColorStop(0.62, 'rgba(255,255,255,0.22)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 256, 256);

      sCtx.fillStyle = 'rgba(255,255,255,0.34)';
      for (let x = 0; x < 256; x += 32) {
        sCtx.fillRect(x, 0, 2, 256);
      }
      sCtx.fillStyle = 'rgba(255,255,255,0.45)';
      sCtx.fillRect(0, 238, 256, 6);
      sCtx.fillRect(0, 204, 256, 2);
      sCtx.fillRect(0, 148, 256, 1.5);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(4, 1);
    return tex;
  };

  let waterRuneAccentMat: THREE.MeshBasicMaterial;
  let waterBarrierMesh: THREE.Mesh;
  let monsoonRain: THREE.Points;
  {
    const cx = WATER_ARENA.x;
    const cz = WATER_ARENA.z;
    const fy = WATER_ARENA.floorY;
    const wy = WATER_ARENA.waterY;

    const waterFloorTex = createWaterSanctumFloorTexture();
    const sanctumFloorMat = new THREE.MeshStandardMaterial({
      map: waterFloorTex,
      roughness: 0.72,
      metalness: 0.12,
    });
    const templeStoneMat = new THREE.MeshStandardMaterial({
      color: 0x768f99,
      roughness: 0.82,
      metalness: 0.08,
    });
    const darkMossStoneMat = new THREE.MeshStandardMaterial({
      color: 0x45666e,
      roughness: 0.88,
      metalness: 0.06,
    });
    const mossDrapeMat = toonMat(0x2e7d54);
    const hydroCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.82,
      roughness: 0.14,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      flatShading: true,
    });
    const hydroCoreGlowMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd });
    const waterfallMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const lotusPadMat = toonMat(0x2d8a56);
    const lotusPetalOuterMat = toonMat(0xf472b6);
    const lotusPetalInnerMat = toonMat(0xfbcfe8);
    const lotusStamenMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const reedMat = toonMat(0x3a854b);

    // Shimmering animated water surface
    const waterDiskGeo = new THREE.CircleGeometry(WATER_ARENA.radius + 3.2, 64);
    waterDiskGeo.rotateX(-Math.PI / 2);
    sanctumWaterMat = createWaterShaderMat(0x0284c7, 0x2de0d0, 0.52, 0.92);
    const waterDisk = new THREE.Mesh(waterDiskGeo, sanctumWaterMat);
    waterDisk.position.set(cx, wy, cz);
    scene.add(waterDisk);

    // Textured submerged temple mosaic floor
    const floorDisk = new THREE.Mesh(new THREE.CylinderGeometry(23.1, 23.8, 0.34, 48), sanctumFloorMat);
    floorDisk.position.set(cx, fy - 0.1, cz);
    floorDisk.receiveShadow = true;
    scene.add(floorDisk);

    // Upgraded Layered Tidal Sigil Ring beneath the water surface
    const wRing = createLayeredRuneRing(21.1, 7.3, 0x38bdf8, 0xa5f3fc, 16);
    waterRuneRing = wRing.group;
    waterRunePrimaryMat = wRing.primaryMat;
    waterRuneAccentMat = wRing.accentMat;
    waterRuneRing.position.set(cx, fy + 0.12, cz);
    scene.add(waterRuneRing);

    const entryAngle = Math.atan2(36 - cz, 47 - cx);

    // Raised Sunken Basin Retaining Curb & Mossy Aqueduct Wall Segments around perimeter
    const wallSegs = 32;
    const basinCurbGeo = new THREE.BoxGeometry(4.45, 0.95, 1.05);
    const basinCapGeo = new THREE.BoxGeometry(4.6, 0.22, 1.2);
    for (let i = 0; i < wallSegs; i++) {
      const ang = (i / wallSegs) * Math.PI * 2;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.32) continue;

      const rx = cx + Math.cos(ang) * 24.4;
      const rz = cz + Math.sin(ang) * 24.4;
      const ry = Math.max(fy + 0.2, getTerrainHeight(rx, rz) - 0.25);

      const block = new THREE.Mesh(basinCurbGeo, darkMossStoneMat);
      block.position.set(rx, ry + 0.35, rz);
      block.rotation.y = -ang + Math.PI * 0.5;
      block.castShadow = true;
      block.receiveShadow = true;
      scene.add(block);

      const cap = new THREE.Mesh(basinCapGeo, templeStoneMat);
      cap.position.set(rx, ry + 0.92, rz);
      cap.rotation.y = -ang + Math.PI * 0.5;
      cap.receiveShadow = true;
      scene.add(cap);
    }

    // Carved Stepping-Stone Causeway leading from Bridge to Sanctum Portal
    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      const sx = lerp(49, 63, t) + Math.sin(i * 1.4) * 0.55;
      const sz = lerp(38, 51, t) - Math.cos(i * 1.4) * 0.45;
      const sy = getTerrainHeight(sx, sz);
      const stepOuter = new THREE.Mesh(new THREE.CylinderGeometry(1.26, 1.44, 0.26, 8), darkMossStoneMat);
      stepOuter.position.set(sx, sy + 0.04, sz);
      stepOuter.receiveShadow = true;
      const stepTop = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.14, 0.12, 8), templeStoneMat);
      stepTop.position.set(sx, sy + 0.16, sz);
      stepTop.receiveShadow = true;
      scene.add(stepOuter, stepTop);
    }

    // --- GRAND SUNKEN TEMPLE PORTAL ARCH (NW Entrance) ---
    {
      const ax = cx + Math.cos(entryAngle) * 24.5;
      const az = cz + Math.sin(entryAngle) * 24.5;
      const archGroup = new THREE.Group();
      archGroup.position.set(ax, getTerrainHeight(ax, az), az);
      archGroup.rotation.y = -entryAngle + Math.PI * 0.5;

      for (const side of [-1, 1]) {
        const px = side * 4.25;
        const pBase = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.85, 1.95), darkMossStoneMat);
        pBase.position.set(px, 0.42, 0);
        pBase.castShadow = true;
        pBase.receiveShadow = true;

        const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.72, 6.8, 12), templeStoneMat);
        pCol.position.set(px, 4.15, 0);
        pCol.castShadow = true;
        pCol.receiveShadow = true;

        const pCap = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.55, 1.75), darkMossStoneMat);
        pCap.position.set(px, 7.65, 0);
        pCap.castShadow = true;

        const glowBand = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.06, 6, 16), hydroCoreGlowMat);
        glowBand.rotation.x = Math.PI / 2;
        glowBand.position.set(px, 5.85, 0);

        // Side hydro-crystal brazier pedestal flanking the entrance arch
        const sidePed = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.85, 1.45, 8), darkMossStoneMat);
        sidePed.position.set(side * 6.3, 0.72, 0.65);
        sidePed.castShadow = true;
        const sideCrys = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), hydroCrystalMat);
        sideCrys.scale.set(0.75, 1.45, 0.75);
        sideCrys.position.set(side * 6.3, 2.05, 0.65);

        archGroup.add(pBase, pCol, pCap, glowBand, sidePed, sideCrys);
      }

      // Ribbed semicircular temple arch + keystone medallion + levitating hydro crystal
      const aMain = new THREE.Mesh(new THREE.TorusGeometry(4.25, 0.56, 10, 28, Math.PI), templeStoneMat);
      aMain.position.set(0, 7.6, 0);
      aMain.castShadow = true;
      const aInnerRim = new THREE.Mesh(new THREE.TorusGeometry(3.72, 0.16, 8, 24, Math.PI), antiqueGoldMat);
      aInnerRim.position.set(0, 7.6, 0);
      const keystone = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.45, 1.35), darkMossStoneMat);
      keystone.position.set(0, 11.85, 0);
      keystone.castShadow = true;

      tidePortalCrystalBaseY = 13.45;
      tidePortalCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.88, 0), hydroCrystalMat);
      tidePortalCrystal.scale.set(0.68, 1.5, 0.68);
      tidePortalCrystal.position.set(0, tidePortalCrystalBaseY, 0);

      archGroup.add(aMain, aInnerRim, keystone, tidePortalCrystal);
      scene.add(archGroup);
    }

    // --- SCULPTED PERIMETER: RUINED AQUEDUCT COLUMNS, CRYSTAL CLUSTERS & WATERFALL SPOUTS ---
    const perimCount = 12;
    const intactArchPositions: { x: number; y: number; z: number; idx: number }[] = [];

    for (let i = 0; i < perimCount; i++) {
      const ang = (i / perimCount) * Math.PI * 2;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.48) continue;

      const px = cx + Math.cos(ang) * 24.1;
      const pz = cz + Math.sin(ang) * 24.1;
      const py = Math.max(fy + 0.1, getTerrainHeight(px, pz) - 0.15);

      const unit = new THREE.Group();
      unit.position.set(px, py, pz);
      unit.rotation.y = -ang - Math.PI * 0.5; // Local +Z faces inward so waterfalls pour into the basin

      if (i % 2 === 0) {
        // Multi-Shard Hydro Crystal Outcrop erupting from mossy bedrock
        const rockBase = new THREE.Mesh(rockGeo, darkMossStoneMat);
        rockBase.scale.set(1.85, 1.05, 1.55);
        rockBase.position.y = 0.55;
        rockBase.castShadow = true;
        rockBase.receiveShadow = true;
        unit.add(rockBase);

        const shardSpecs = [
          { x: 0, y: 2.55, z: 0, r: 0.78, h: 4.8, rx: 0.08, rz: -0.06 },
          { x: -0.82, y: 1.75, z: 0.35, r: 0.48, h: 3.1, rx: 0.24, rz: 0.36 },
          { x: 0.78, y: 1.95, z: -0.25, r: 0.52, h: 3.4, rx: -0.22, rz: -0.32 },
          { x: 0.15, y: 1.3, z: 0.72, r: 0.38, h: 2.2, rx: 0.42, rz: 0.12 },
        ];
        shardSpecs.forEach((sh) => {
          const crys = new THREE.Mesh(new THREE.ConeGeometry(sh.r, sh.h, 6), hydroCrystalMat);
          crys.position.set(sh.x, sh.y, sh.z);
          crys.rotation.set(sh.rx, 0.3, sh.rz);
          crys.castShadow = true;
          unit.add(crys);
        });

        addCollider(px, pz, 1.25);
      } else {
        // Sculpted Ruined Aqueduct Temple Column with moss drapes & glowing hydro ring
        const h = 4.6 + (i % 3) * 1.15;
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.72, 1.65), darkMossStoneMat);
        base.position.y = 0.36;
        base.castShadow = true;
        base.receiveShadow = true;

        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.64, h, 10), templeStoneMat);
        shaft.position.y = 0.72 + h * 0.5;
        shaft.castShadow = true;
        shaft.receiveShadow = true;

        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.42, 1.55), darkMossStoneMat);
        cap.position.y = 0.72 + h + 0.18;
        cap.castShadow = true;

        const glowBand = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.055, 6, 16), hydroCoreGlowMat);
        glowBand.rotation.x = Math.PI / 2;
        glowBand.position.y = 0.72 + h * 0.72;

        // Hanging moss curtain on column flank
        const moss = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.45, 0.18), mossDrapeMat);
        moss.position.set(0.32, 0.72 + h - 0.55, 0.54);
        unit.add(base, shaft, cap, glowBand, moss);

        // Every other aqueduct column has a sculpted Water-Spout Gargoyle pouring a shimmering cascade!
        if (i % 4 === 1) {
          const spoutY = 2.65;
          const spoutHead = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.72, 1.15), darkMossStoneMat);
          spoutHead.position.set(0, spoutY, 0.72);
          spoutHead.castShadow = true;
          const spoutLip = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.24, 0.68), templeStoneMat);
          spoutLip.position.set(0, spoutY - 0.18, 1.25);

          const fallH = Math.max(1.4, py + spoutY - 0.2 - wy);
          const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, fallH, 8, 1, true), waterfallMat);
          stream.position.set(0, spoutY - 0.25 - fallH * 0.5, 1.55);

          const foam = new THREE.Mesh(new THREE.RingGeometry(0.45, 1.25, 18), foamMat);
          foam.rotation.x = -Math.PI / 2;
          foam.position.set(0, wy - py + 0.08, 1.65);

          unit.add(spoutHead, spoutLip, stream, foam);
          tideWaterfalls.push({ stream, foam, phase: i * 1.4 });
        }

        intactArchPositions.push({ x: px, y: py + 0.72 + h + 0.42, z: pz, idx: i });
        addCollider(px, pz, 0.95);
      }

      scene.add(unit);
    }

    // Add 2 weathered broken aqueduct lintel beams bridging outer rear columns for monumental silhouette
    for (let k = 0; k < intactArchPositions.length - 1; k += 2) {
      const a = intactArchPositions[k];
      const b = intactArchPositions[k + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 6 && dist < 16) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.58, dist * 0.46), templeStoneMat);
        beam.position.set(lerp(a.x, b.x, 0.22), Math.min(a.y, b.y) + 0.15, lerp(a.z, b.z, 0.22));
        beam.lookAt(b.x, Math.min(a.y, b.y) + 0.15, b.z);
        beam.castShadow = true;
        scene.add(beam);
      }
    }

    // Upgraded 3D Multi-Petal Floating Lotus Blossoms & Outer Shoreline Reeds
    const padGeo = new THREE.CylinderGeometry(0.95, 0.95, 0.06, 14, 1, false, 0, Math.PI * 1.84);
    const outerPetalGeo = new THREE.ConeGeometry(0.22, 0.46, 5);
    const innerPetalGeo = new THREE.ConeGeometry(0.15, 0.34, 5);
    const stamenGeo = new THREE.SphereGeometry(0.12, 8, 6);

    for (let i = 0; i < 18; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 16.5 + rng() * 6.2; // Keep center clear for Mizuchi's sweeps
      const lx = cx + Math.cos(ang) * rad;
      const lz = cz + Math.sin(ang) * rad;
      const lotusGroup = new THREE.Group();
      lotusGroup.position.set(lx, wy + 0.04, lz);
      lotusGroup.rotation.y = rng() * Math.PI * 2;

      const s = 0.85 + rng() * 0.4;
      const pad = new THREE.Mesh(padGeo, lotusPadMat);
      pad.scale.setScalar(s);
      lotusGroup.add(pad);

      if (i % 2 === 0) {
        for (let p = 0; p < 6; p++) {
          const pa = (p / 6) * Math.PI * 2;
          const op = new THREE.Mesh(outerPetalGeo, lotusPetalOuterMat);
          op.position.set(Math.cos(pa) * 0.22, 0.16, Math.sin(pa) * 0.22);
          op.rotation.z = -Math.cos(pa) * 0.72;
          op.rotation.x = Math.sin(pa) * 0.72;
          lotusGroup.add(op);

          const ip = new THREE.Mesh(innerPetalGeo, lotusPetalInnerMat);
          ip.position.set(Math.cos(pa + 0.5) * 0.12, 0.2, Math.sin(pa + 0.5) * 0.12);
          ip.rotation.z = -Math.cos(pa + 0.5) * 0.42;
          ip.rotation.x = Math.sin(pa + 0.5) * 0.42;
          lotusGroup.add(ip);
        }
        const stamen = new THREE.Mesh(stamenGeo, lotusStamenMat);
        stamen.position.y = 0.22;
        lotusGroup.add(stamen);
      }

      scene.add(lotusGroup);
      tideFloatingLotuses.push({ group: lotusGroup, baseY: wy + 0.04, phase: rng() * Math.PI * 2 });
    }

    // Shoreline reeds & mossy boulders outside the retaining wall
    const reedGeo = new THREE.CylinderGeometry(0.03, 0.055, 1.9, 5);
    for (let r = 0; r < 14; r++) {
      const ang = (r / 14) * Math.PI * 2 + 0.15;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.42) continue;

      const rx = cx + Math.cos(ang) * 26.2;
      const rz = cz + Math.sin(ang) * 26.2;
      const ry = getTerrainHeight(rx, rz);

      const boulder = new THREE.Mesh(rockGeo, darkMossStoneMat);
      boulder.position.set(rx, ry + 0.55, rz);
      boulder.scale.set(1.5, 0.9, 1.3);
      boulder.rotation.set(r, r * 0.7, 0);
      boulder.castShadow = true;
      boulder.receiveShadow = true;
      scene.add(boulder);

      for (let k = 0; k < 4; k++) {
        const reed = new THREE.Mesh(reedGeo, reedMat);
        reed.position.set(rx + (k - 1.5) * 0.42, ry + 0.85, rz + ((k % 2) - 0.5) * 0.45);
        reed.rotation.z = (k - 1.5) * 0.12;
        scene.add(reed);
      }
    }

    // Falling Monsoon Rain particles (activated during Mizuchi Phase 2)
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

    // Tide Seal Barrier Cylinder (shares subtle rune-band texture with Eclipse Seal)
    const wBarrierGeo = new THREE.CylinderGeometry(
      WATER_ARENA.radius + 0.4,
      WATER_ARENA.radius + 0.4,
      18.0,
      48,
      1,
      true,
    );
    const wBarrierMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      map: createSealBarrierTexture(),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    waterBarrierMesh = new THREE.Mesh(wBarrierGeo, wBarrierMat);
    waterBarrierMesh.position.set(cx, wy + 8.6, cz);
    scene.add(waterBarrierMesh);
  }

  // =========================================================================
  // 3. BOSS 3 ARENA — HOLLOW ECLIPSE SANCTUM (VAELOR)
  // =========================================================================
  let eclipseRuneRing: THREE.Group;
  let eclipseRunePrimaryMat: THREE.MeshBasicMaterial;
  let eclipseRuneAccentMat: THREE.MeshBasicMaterial;
  let eclipseBarrierMesh: THREE.Mesh;
  let eclipseMist: THREE.Points;
  let goldenFireflies: THREE.Points;
  {
    const cx = ECLIPSE_ARENA.x;
    const cz = ECLIPSE_ARENA.z;
    const fy = ECLIPSE_ARENA.floorY;

    const eclipseFloorTex = createEclipseFloorTexture();
    const eclipseFloorMat = new THREE.MeshStandardMaterial({
      map: eclipseFloorTex,
      roughness: 0.72,
      metalness: 0.18,
    });
    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x201730,
      roughness: 0.42,
      metalness: 0.34,
    });
    const darkBasaltMat = new THREE.MeshStandardMaterial({
      color: 0x32264a,
      roughness: 0.76,
      metalness: 0.14,
    });
    const eclipseCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0xa855f7,
      emissive: 0x6b21a8,
      emissiveIntensity: 0.9,
      roughness: 0.14,
      metalness: 0.26,
      clearcoat: 1.0,
      flatShading: true,
    });
    const violetGlowMat = new THREE.MeshBasicMaterial({ color: 0xd8b4fe });
    const voidSunMat = new THREE.MeshBasicMaterial({ color: 0x090512 });

    // Multi-tiered Obsidian Sanctum Dais
    const lowerBasalt = new THREE.Mesh(new THREE.CylinderGeometry(24.3, 25.5, 0.56, 48), obsidianMat);
    lowerBasalt.position.set(cx, fy - 0.36, cz);
    lowerBasalt.receiveShadow = true;
    scene.add(lowerBasalt);

    const floorDisk = new THREE.Mesh(new THREE.CylinderGeometry(23.1, 23.6, 0.4, 48), eclipseFloorMat);
    floorDisk.position.set(cx, fy - 0.15, cz);
    floorDisk.receiveShadow = true;
    scene.add(floorDisk);

    const entryAngle = Math.atan2(0 - cz, 0 - cx);

    // Beveled Basalt Curb Ring & Outer Shattered Floating Stone Rim
    const rimCount = 32;
    const basaltCurbGeo = new THREE.BoxGeometry(4.1, 0.52, 1.05);
    const basaltShardGeo = new THREE.DodecahedronGeometry(0.95, 0);
    for (let i = 0; i < rimCount; i++) {
      const ang = (i / rimCount) * Math.PI * 2;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.28) continue;

      const rx = cx + Math.cos(ang) * 23.5;
      const rz = cz + Math.sin(ang) * 23.5;
      const curb = new THREE.Mesh(basaltCurbGeo, darkBasaltMat);
      curb.position.set(rx, fy + 0.16, rz);
      curb.rotation.y = -ang + Math.PI * 0.5;
      curb.castShadow = true;
      curb.receiveShadow = true;
      scene.add(curb);

      // Levitating shattered basalt fragments orbiting subtly beyond the curb
      if (i % 3 === 0) {
        const sx = cx + Math.cos(ang) * (26.0 + (i % 2) * 1.4);
        const sz = cz + Math.sin(ang) * (26.0 + (i % 2) * 1.4);
        const shard = new THREE.Mesh(basaltShardGeo, obsidianMat);
        const baseY = fy + 2.2 + (i % 4) * 1.15;
        shard.position.set(sx, baseY, sz);
        shard.scale.set(1.25, 0.72, 1.1);
        shard.rotation.set(i * 0.5, i * 1.1, i * 0.3);
        shard.castShadow = true;
        scene.add(shard);
        eclipseFloaters.push({
          obj: shard,
          baseY,
          amp: 0.34 + (i % 3) * 0.08,
          speed: 1.15 + (i % 3) * 0.22,
          phase: i * 0.9,
          spinY: (i % 2 === 0 ? 1 : -1) * 0.24,
        });
      }
    }

    // Upgraded Layered Eclipse Astrolabe Combat Rune Ring
    const eRing = createLayeredRuneRing(21.4, 7.4, 0xc084fc, 0xfde047, 16);
    eclipseRuneRing = eRing.group;
    eclipseRunePrimaryMat = eRing.primaryMat;
    eclipseRuneAccentMat = eRing.accentMat;
    eclipseRuneRing.position.set(cx, fy + 0.08, cz);
    scene.add(eclipseRuneRing);

    // --- GRAND ECLIPSE OBSERVATORY PORTAL (SE Entrance) ---
    {
      const ax = cx + Math.cos(entryAngle) * 24.5;
      const az = cz + Math.sin(entryAngle) * 24.5;
      const arch = new THREE.Group();
      arch.position.set(ax, fy, az);
      arch.rotation.y = -entryAngle + Math.PI * 0.5;

      for (const side of [-1, 1]) {
        const px = side * 4.45;
        const pBase = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.45, 0.95, 6), darkBasaltMat);
        pBase.position.set(px, 0.48, 0);
        pBase.castShadow = true;
        pBase.receiveShadow = true;

        const pShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.84, 7.8, 6), obsidianMat);
        pShaft.position.set(px, 4.75, 0);
        pShaft.castShadow = true;
        pShaft.receiveShadow = true;

        const ironRib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 7.6, 1.35), forgedIronMat);
        ironRib.position.set(px, 4.75, 0);

        const runeBand = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.06, 6, 6), violetGlowMat);
        runeBand.rotation.x = Math.PI / 2;
        runeBand.position.set(px, 6.2, 0);

        const pCrown = new THREE.Mesh(new THREE.ConeGeometry(0.66, 1.65, 6), obsidianMat);
        pCrown.position.set(px, 9.48, 0);
        pCrown.castShadow = true;

        // Flanking Void Brazier Pedestals
        const bPed = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.78, 1.65, 6), darkBasaltMat);
        bPed.position.set(side * 6.5, 0.82, 0.55);
        bPed.castShadow = true;
        const bBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.42, 0.46, 6), forgedIronMat);
        bBowl.position.set(side * 6.5, 1.82, 0.55);
        const bFlame = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), violetFlameOuterMat);
        bFlame.scale.set(0.8, 1.55, 0.8);
        bFlame.position.set(side * 6.5, 2.52, 0.55);

        arch.add(pBase, pShaft, ironRib, runeBand, pCrown, bPed, bBowl, bFlame);
      }

      // Dual Counter-Rotating Astrolabe Eclipse Halo crowning the Portal
      const eclipseCore = new THREE.Mesh(new THREE.CircleGeometry(1.55, 28), voidSunMat);
      eclipseCore.position.set(0, 8.8, 0);
      const eclipseCoreBack = eclipseCore.clone();
      eclipseCoreBack.rotation.y = Math.PI;
      const coronaRing = new THREE.Mesh(new THREE.RingGeometry(1.52, 1.98, 32), violetGlowMat);
      coronaRing.position.set(0, 8.8, 0);
      coronaRing.material.side = THREE.DoubleSide;

      eclipseArchRingA = new THREE.Mesh(new THREE.TorusGeometry(2.75, 0.16, 8, 36), antiqueGoldMat);
      eclipseArchRingA.position.set(0, 8.8, 0);
      eclipseArchRingB = new THREE.Mesh(new THREE.TorusGeometry(3.35, 0.12, 8, 36), violetGlowMat);
      eclipseArchRingB.position.set(0, 8.8, 0);

      arch.add(eclipseCore, eclipseCoreBack, coronaRing, eclipseArchRingA, eclipseArchRingB);
      scene.add(arch);
      addCollider(ax - Math.sin(entryAngle) * 4.45, az + Math.cos(entryAngle) * 4.45, 1.05);
      addCollider(ax + Math.sin(entryAngle) * 4.45, az - Math.cos(entryAngle) * 4.45, 1.05);
    }

    // --- SCULPTED PERIMETER: SHATTERED LEVITATING MONOLITHS & CELESTIAL ARMILLARY BRAZIERS ---
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.45) continue;

      const px = cx + Math.cos(ang) * 23.8;
      const pz = cz + Math.sin(ang) * 23.8;

      const unit = new THREE.Group();
      unit.position.set(px, fy, pz);
      unit.rotation.y = -ang + Math.PI * 0.5;

      if (i % 2 === 0) {
        // Shattered Obsidian Obelisk with Levitating Fractured Crown & Violet Energy Seam
        const hLower = 3.2 + (i % 3) * 0.85;
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.28, 0.72, 6), darkBasaltMat);
        plinth.position.y = 0.36;
        plinth.castShadow = true;
        plinth.receiveShadow = true;

        const lowerShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.76, hLower, 6), obsidianMat);
        lowerShaft.position.y = 0.72 + hLower * 0.5;
        lowerShaft.castShadow = true;
        lowerShaft.receiveShadow = true;

        const energyCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), eclipseCrystalMat);
        energyCore.scale.set(0.85, 1.5, 0.85);
        const coreY = 0.72 + hLower + 0.68;
        energyCore.position.y = coreY;

        // Levitating broken upper monolith crown floating above the energy seam!
        const crownGroup = new THREE.Group();
        const crownBaseY = 0.72 + hLower + 2.05;
        crownGroup.position.y = crownBaseY;
        const upperShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 1.65, 6), obsidianMat);
        upperShaft.castShadow = true;
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.85, 6), antiqueGoldMat);
        tip.position.y = 1.25;
        const crownHalo = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 6, 18), violetGlowMat);
        crownHalo.rotation.x = Math.PI * 0.42;
        crownGroup.add(upperShaft, tip, crownHalo);

        unit.add(plinth, lowerShaft, energyCore, crownGroup);

        eclipseFloaters.push({
          obj: energyCore,
          baseY: coreY,
          amp: 0.14,
          speed: 2.2,
          phase: i * 1.1,
          spinY: 0.9,
        });
        eclipseFloaters.push({
          obj: crownGroup,
          baseY: crownBaseY,
          amp: 0.24,
          speed: 1.45,
          phase: i * 1.1 + 0.6,
          spinY: -0.35,
        });
      } else {
        // Celestial Armillary Void Brazier (dark iron cradle + rotating eclipse sphere + violet fire)
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.12, 0.64, 6), darkBasaltMat);
        plinth.position.y = 0.32;
        plinth.castShadow = true;
        plinth.receiveShadow = true;

        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.56, 2.45, 6), obsidianMat);
        ped.position.y = 1.85;
        ped.castShadow = true;

        const cradleRing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.075, 6, 18), forgedIronMat);
        cradleRing.rotation.x = Math.PI / 2;
        cradleRing.position.y = 3.15;

        const orbGroup = new THREE.Group();
        const orbY = 3.95;
        orbGroup.position.y = orbY;
        const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 1), eclipseCrystalMat);
        const orbHalo = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.045, 6, 20), antiqueGoldMat);
        orbHalo.rotation.x = 0.62;
        const innerFlame = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), violetFlameInnerMat);
        innerFlame.position.y = 0.52;
        orbGroup.add(orb, orbHalo, innerFlame);

        unit.add(plinth, ped, cradleRing, orbGroup);

        eclipseFloaters.push({
          obj: orbGroup,
          baseY: orbY,
          amp: 0.18,
          speed: 1.85,
          phase: i * 1.35,
          spinY: 0.72,
        });
      }

      scene.add(unit);
      addCollider(px, pz, 0.95);
    }

    // Jagged Obsidian Crystal Ridges framing the outer Eclipse Crater
    for (let k = 0; k < 12; k++) {
      const ang = (k / 12) * Math.PI * 2 + 0.25;
      let diff = ang - entryAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.42) continue;

      const ox = cx + Math.cos(ang) * 26.8;
      const oz = cz + Math.sin(ang) * 26.8;
      const oy = getTerrainHeight(ox, oz);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.8 + (k % 3) * 1.2, 5), obsidianMat);
      spire.position.set(ox, oy + 1.5, oz);
      spire.rotation.set((k % 2 === 0 ? 1 : -1) * 0.22, k, 0.18);
      spire.castShadow = true;
      scene.add(spire);
    }

    // Seal Barrier Cylinder (keeps MeshBasicMaterial for engine.ts animation compatibility!)
    const barrierGeo = new THREE.CylinderGeometry(
      ECLIPSE_ARENA.radius + 0.4,
      ECLIPSE_ARENA.radius + 0.4,
      18.0,
      48,
      1,
      true,
    );
    const barrierMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      map: createSealBarrierTexture(),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    eclipseBarrierMesh = new THREE.Mesh(barrierGeo, barrierMat);
    eclipseBarrierMesh.position.set(cx, fy + 8.5, cz);
    scene.add(eclipseBarrierMesh);

    // Floating Eclipse Void Mist
    const mCount = 120;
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

    // Valley-wide Golden Fireflies (lit naturally at night & during restoration)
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

  // Mark all animated arena objects dynamic so static arena structures batch safely
  markDynamic(shrineRuneRing);
  markDynamic(waterRuneRing);
  markDynamic(eclipseRuneRing);
  markDynamic(waterBarrierMesh);
  markDynamic(eclipseBarrierMesh);
  markDynamic(sakuraPetals);
  markDynamic(monsoonRain);
  markDynamic(eclipseMist);
  markDynamic(goldenFireflies);
  markDynamic(tidePortalCrystal);
  markDynamic(eclipseArchRingA);
  markDynamic(eclipseArchRingB);
  for (let i = 0; i < shrineFlames.length; i++) {
    markDynamic(shrineFlames[i].outer);
    markDynamic(shrineFlames[i].inner);
  }
  for (let i = 0; i < shrineBanners.length; i++) {
    markDynamic(shrineBanners[i].cloth);
  }
  for (let i = 0; i < tideWaterfalls.length; i++) {
    markDynamic(tideWaterfalls[i].stream);
    markDynamic(tideWaterfalls[i].foam);
  }
  for (let i = 0; i < tideFloatingLotuses.length; i++) {
    markDynamic(tideFloatingLotuses[i].group);
  }
  for (let i = 0; i < eclipseFloaters.length; i++) {
    markDynamic(eclipseFloaters[i].obj);
  }

  // =========================================================================
  // ZERO-ALLOCATION LIVE ARENA ANIMATION LOOP
  // =========================================================================
  function update(dt: number, elapsed: number, engaged: BossArenaEngagement) {
    // 1. Shrine Brazier Flames flicker & Samurai War Banners sway in mountain breeze
    const shrineHeat = engaged.kurogane ? 1.24 : 1.0;
    for (let i = 0; i < shrineFlames.length; i++) {
      const f = shrineFlames[i];
      const pulse = 0.88 + Math.sin(elapsed * 11.5 + f.phase) * 0.14 + Math.cos(elapsed * 17.2 + f.phase) * 0.08;
      f.outer.scale.set(0.94 + (pulse - 0.88) * 0.5, pulse * shrineHeat, 0.94 + (pulse - 0.88) * 0.5);
      f.inner.scale.set(0.95, (0.9 + Math.sin(elapsed * 15.0 + f.phase) * 0.15) * shrineHeat, 0.95);
      f.outer.rotation.y = elapsed * 1.4 + f.phase;
    }
    for (let i = 0; i < shrineBanners.length; i++) {
      const b = shrineBanners[i];
      const gust = engaged.kurogane ? 1.55 : 1.0;
      b.cloth.rotation.x = Math.sin(elapsed * 2.4 * gust + b.phase) * 0.12 * gust + 0.05;
      b.cloth.rotation.z = Math.cos(elapsed * 1.7 + b.phase) * 0.05;
    }
    shrineRunePrimaryMat.opacity = (engaged.kurogane ? 0.68 : 0.42) + Math.sin(elapsed * 3.2) * 0.06;
    shrineRuneAccentMat.opacity = (engaged.kurogane ? 0.62 : 0.34) + Math.cos(elapsed * 2.8) * 0.06;

    // 2. Sunken Tide Waterfalls shimmer, Portal Crystal rotates, Lotuses bob gently
    const tideSurge = engaged.mizuchi ? 1.4 : 1.0;
    for (let i = 0; i < tideWaterfalls.length; i++) {
      const wf = tideWaterfalls[i];
      const shimmer = 0.92 + Math.sin(elapsed * 9.0 + wf.phase) * 0.1;
      wf.stream.scale.set(shimmer, 1.0, shimmer);
      const foamPulse = 0.88 + Math.sin(elapsed * 4.5 * tideSurge + wf.phase) * 0.16;
      wf.foam.scale.set(foamPulse, foamPulse, 1.0);
    }
    if (tidePortalCrystal) {
      tidePortalCrystal.position.y = tidePortalCrystalBaseY + Math.sin(elapsed * 2.1) * 0.28;
      tidePortalCrystal.rotation.y = elapsed * (engaged.mizuchi ? 1.5 : 0.55);
    }
    for (let i = 0; i < tideFloatingLotuses.length; i++) {
      const l = tideFloatingLotuses[i];
      l.group.position.y = l.baseY + Math.sin(elapsed * 1.85 + l.phase) * 0.045;
      l.group.rotation.z = Math.sin(elapsed * 1.2 + l.phase) * 0.04;
    }
    waterRunePrimaryMat.opacity = (engaged.mizuchi ? 0.72 : 0.48) + Math.sin(elapsed * 3.0) * 0.06;
    waterRuneAccentMat.opacity = (engaged.mizuchi ? 0.62 : 0.38) + Math.cos(elapsed * 2.5) * 0.06;

    // 3. Eclipse Sanctum Levitating Monolith Crowns, Shattered Shards & Portal Astrolabe Halos
    const voidSpeed = engaged.vaelor ? 1.75 : 1.0;
    for (let i = 0; i < eclipseFloaters.length; i++) {
      const fl = eclipseFloaters[i];
      fl.obj.position.y = fl.baseY + Math.sin(elapsed * fl.speed * voidSpeed + fl.phase) * fl.amp;
      fl.obj.rotation.y += dt * fl.spinY * voidSpeed;
    }
    if (eclipseArchRingA && eclipseArchRingB) {
      eclipseArchRingA.rotation.z = elapsed * 0.45 * voidSpeed;
      eclipseArchRingA.rotation.x = Math.sin(elapsed * 0.6) * 0.22;
      eclipseArchRingB.rotation.z = -elapsed * 0.34 * voidSpeed;
      eclipseArchRingB.rotation.y = Math.cos(elapsed * 0.55) * 0.26;
    }
    eclipseRunePrimaryMat.opacity = (engaged.vaelor ? 0.74 : 0.48) + Math.sin(elapsed * 3.6) * 0.07;
    eclipseRuneAccentMat.opacity = (engaged.vaelor ? 0.65 : 0.4) + Math.cos(elapsed * 3.1) * 0.06;
  }

  return {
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
    update,
  };
}
