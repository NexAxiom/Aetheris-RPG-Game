import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type TreeVariantKey = 'sunlitOak' | 'meadowElm' | 'alpineCedar' | 'sunMaple' | 'sakura';

export interface AnimeTreeVariantAssets {
  trunkGeo: THREE.BufferGeometry;
  trunkMat: THREE.MeshToonMaterial;
  lowerCanopyGeo: THREE.BufferGeometry;
  lowerCanopyMat: THREE.MeshToonMaterial;
  crownCanopyGeo: THREE.BufferGeometry;
  crownCanopyMat: THREE.MeshToonMaterial;
}

/** Deterministic lightweight pseudo-random generator for crisp procedural textures & geometry. */
function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/** Normalizes any BufferGeometry to non-indexed pos+normal+uv so mergeGeometries always succeeds. */
function normalizeGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Keep only position, normal, uv so attributes match across merged parts
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = geos.map(normalizeGeo);
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge anime tree geometry parts');
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds an organic tapered curved trunk or limb along a 3D spline with optional root flare.
 */
function createOrganicLimbGeo(
  points: THREE.Vector3[],
  radiusBottom: number,
  radiusTop: number,
  radialSegs = 8,
  tubularSegs = 8,
  rootFlare = 0,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    // Smooth taper + subtle organic root buttress flare near base
    const baseR = radiusBottom + (radiusTop - radiusBottom) * Math.pow(t, 0.85);
    const flareFactor = rootFlare > 0 ? Math.pow(Math.max(0, 1 - t * 3.8), 2.0) * rootFlare : 0;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Gentle 4-lobe root buttress ridges at the very bottom of the trunk
      const buttress = flareFactor > 0 ? 1 + flareFactor * (0.65 + 0.35 * Math.cos(theta * 4.0 + 0.4)) : 1;
      const r = baseR * buttress;

      v.copy(pt)
        .addScaledVector(N, cosT * r)
        .addScaledVector(B, sinT * r);
      positions.push(v.x, v.y, v.z);
      uvs.push(u * 2.0, t * 2.5);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a ruffled, organic anime foliage puff (never a plain faceted sphere)
 * with spherical UVs for crisp painted anime leaf-dapple texturing.
 */
function createAnimeCanopyPuff(
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  ruffle = 0.14,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    // Multi-frequency harmonic leaf-cluster scalloping for Ghibli/Genshin painterly silhouette
    const w1 = Math.sin(x * 3.8 + seed) * Math.cos(y * 3.4 - seed * 0.7) * Math.sin(z * 3.6 + seed * 1.3);
    const w2 = Math.cos((x - z) * 5.2 + seed * 1.9) * Math.sin(y * 4.8 + seed * 0.4);
    const disp = 1.0 + w1 * ruffle + w2 * (ruffle * 0.45);

    // Slight gentle flattening underneath like real sunlit tree boughs
    const underside = y < 0 ? 0.84 : 1.04;

    pos.setXYZ(
      i,
      cx + x * rx * disp,
      cy + y * ry * disp * underside,
      cz + z * rz * disp,
    );

    // Clean triplanar-ish spherical UV mapping so anime leaf strokes wrap smoothly
    const u = 0.5 + Math.atan2(z, x) / (Math.PI * 2);
    const v = 0.5 + Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI;
    uv.setXY(i, u * 2.2, v * 2.2);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a scalloped, drooping multi-frond tier for stylized Alpine Anime Cedars / Breeze-Pines.
 */
function createAnimePineTier(
  cy: number,
  outerRadius: number,
  height: number,
  lobes: number,
  seed: number,
): THREE.BufferGeometry {
  const radialSegs = lobes * 3;
  const ringSegs = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let rIdx = 0; rIdx <= ringSegs; rIdx++) {
    const t = rIdx / ringSegs; // 0 = apex, 1 = outer scalloped fringe
    const ringR = outerRadius * Math.pow(t, 0.88);
    // Gentle curved pagoda-like droop as boughs fan outward
    const baseY = cy + height * (1.0 - Math.pow(t, 1.12));

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const lobeWave = Math.sin(theta * lobes + seed) * 0.5 + 0.5;
      const subWave = Math.cos(theta * (lobes * 2) - seed * 1.7) * 0.5 + 0.5;

      const rScale = t < 0.05 ? 1.0 : 0.78 + lobeWave * 0.28 + subWave * 0.08;
      const r = ringR * rScale;
      const yLift = t > 0.35 ? (lobeWave - 0.35) * height * 0.22 * t : 0;

      positions.push(Math.cos(theta) * r, baseY + yLift, Math.sin(theta) * r);
      uvs.push(u * 2.5, t * 1.8);
    }
  }

  // Add subtle underside rim tuck so looking up from below still looks thick & lush
  const bottomCenterIdx = positions.length / 3;
  positions.push(0, cy + height * 0.14, 0);
  uvs.push(0.5, 0.5);

  const stride = radialSegs + 1;
  for (let i = 0; i < ringSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Close underside smoothly to bottom center
  const outerRow = ringSegs * stride;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(outerRow + j, outerRow + j + 1, bottomCenterIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Procedural Painterly Anime Bark CanvasTexture (warm sunlit wood, never dark/muddy).
 */
function createAnimeBarkTexture(style: 'cedar' | 'birch' | 'cherry'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = makeSeededRng(style === 'cedar' ? 1041 : style === 'birch' ? 2083 : 3097);

  // Warm, well-lit base tone (keeps trunks readable and natural in anime daylight)
  const palette =
    style === 'birch'
      ? { base: '#d6bea0', mid: '#c4a682', groove: '#8f7254', highlight: '#ecd9bf', moss: '#8cc468' }
      : style === 'cherry'
        ? { base: '#b27f64', mid: '#9c6a50', groove: '#754b38', highlight: '#cfa085', moss: '#7dc062' }
        : { base: '#ba885c', mid: '#a47248', groove: '#784f30', highlight: '#d6a678', moss: '#7ec25e' };

  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, size, size);

  // Vertical painterly bark strips
  for (let i = 0; i < 64; i++) {
    const x = rng() * size;
    const w = 3 + rng() * 10;
    ctx.fillStyle = rng() > 0.45 ? palette.mid : palette.highlight;
    ctx.globalAlpha = 0.35 + rng() * 0.3;
    ctx.fillRect(x, 0, w, size);
  }

  // Stylized bark crevices & ridges
  for (let i = 0; i < 42; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const h = 38 + rng() * 110;
    const w = 1.5 + rng() * 3.0;
    ctx.fillStyle = palette.groove;
    ctx.globalAlpha = 0.48;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 2);
    ctx.fill();

    // Paired sunlit ridge highlight right beside each groove
    ctx.fillStyle = palette.highlight;
    ctx.globalAlpha = 0.38;
    ctx.fillRect(x + w + 0.5, y + 4, 1.8, h * 0.78);
  }

  // Birch horizontal lenticel flecks for realistic light-bark charm
  if (style === 'birch') {
    for (let i = 0; i < 55; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const w = 10 + rng() * 24;
      ctx.fillStyle = palette.groove;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(x, y, w, 2.2);
    }
  }

  // Subtle sunlit green moss accents near trunk base
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = palette.moss;
  for (let i = 0; i < 24; i++) {
    const x = rng() * size;
    const y = size * (0.72 + rng() * 0.28);
    ctx.beginPath();
    ctx.ellipse(x, y, 6 + rng() * 12, 4 + rng() * 7, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1.0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural High-Key Painterly Anime Foliage CanvasTexture.
 * Kept high-luminance (0.78–1.0) so multiplying with vibrant anime greens/pinks
 * gives rich Ghibli leaf brushwork without EVER darkening the trees!
 */
function createAnimeFoliageTexture(style: 'broadleaf' | 'pine' | 'blossom'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = makeSeededRng(style === 'broadleaf' ? 5119 : style === 'pine' ? 6221 : 7333);

  // High-key luminous base so material color stays bright & crisp
  ctx.fillStyle = style === 'blossom' ? '#f5e4ec' : '#d6eccd';
  ctx.fillRect(0, 0, size, size);

  if (style === 'pine') {
    // Stylized anime pine needle sprays & bright frond highlights
    for (let i = 0; i < 210; i++) {
      const cx = rng() * size;
      const cy = rng() * size;
      const len = 10 + rng() * 18;
      const ang = (rng() - 0.5) * 1.1 + Math.PI * 0.5;
      const bright = rng();
      ctx.strokeStyle = bright > 0.62 ? '#ffffff' : bright > 0.28 ? '#e2f5dc' : '#b4d8b6';
      ctx.lineWidth = 2.0 + rng() * 2.2;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      ctx.stroke();
    }
  } else if (style === 'blossom') {
    // Painterly sakura petal clusters with sunlit cream centers
    for (let i = 0; i < 165; i++) {
      const cx = rng() * size;
      const cy = rng() * size;
      const r = 6 + rng() * 13;
      const tone = rng();
      ctx.fillStyle = tone > 0.6 ? '#ffffff' : tone > 0.25 ? '#ffeef6' : '#e8c4d6';
      ctx.globalAlpha = 0.68;
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2 + rng() * 0.3;
        ctx.beginPath();
        ctx.ellipse(
          cx + Math.cos(a) * (r * 0.45),
          cy + Math.sin(a) * (r * 0.45),
          r * 0.46,
          r * 0.28,
          a,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  } else {
    // Lush Ghibli/Genshin painterly broadleaf clusters (soft depth + crisp sunlit dapple)
    for (let i = 0; i < 190; i++) {
      const cx = rng() * size;
      const cy = rng() * size;
      const rx = 8 + rng() * 16;
      const ry = 5 + rng() * 10;
      const rot = rng() * Math.PI;
      const tone = rng();
      // Subtle lower leaf depth -> mid sunlit leaf -> crisp bright highlight tips
      ctx.fillStyle = tone > 0.66 ? '#fbfff4' : tone > 0.28 ? '#e3f7d8' : '#b7dca9';
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Tile wrap softness pass: stamp a few highlight leaves near edges for seamless UV wrap
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 36; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 5 + rng() * 9, 3.5 + rng() * 5.5, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1.0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds all 5 distinct stylized realistic anime tree variants with bright luminous
 * anime palettes, organic multi-limb trunks, and crisp procedural bark/foliage textures.
 */
export function buildAnimeTreeVariants(
  toonGradientMap: THREE.DataTexture,
): Record<TreeVariantKey, AnimeTreeVariantAssets> {
  const cedarBarkTex = createAnimeBarkTexture('cedar');
  const birchBarkTex = createAnimeBarkTexture('birch');
  const cherryBarkTex = createAnimeBarkTexture('cherry');

  const broadleafTex = createAnimeFoliageTexture('broadleaf');
  const pineTex = createAnimeFoliageTexture('pine');
  const blossomTex = createAnimeFoliageTexture('blossom');

  const makeMat = (hex: number, map: THREE.CanvasTexture) =>
    new THREE.MeshToonMaterial({
      color: hex,
      map,
      gradientMap: toonGradientMap,
    });

  // =========================================================================
  // VARIANT 0: SUNLIT VALLEY OAK (Broad organic canopy, sturdy curved limbs)
  // =========================================================================
  const oakTrunkGeo = safeMerge([
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0, -0.22, 0),
        new THREE.Vector3(0.06, 0.9, 0.04),
        new THREE.Vector3(-0.08, 2.05, -0.05),
        new THREE.Vector3(0.02, 3.1, 0.02),
      ],
      0.38,
      0.19,
      8,
      8,
      0.42,
    ),
    // Limb 1 (spreading right-front)
    createOrganicLimbGeo(
      [
        new THREE.Vector3(-0.02, 2.25, 0.0),
        new THREE.Vector3(0.58, 2.85, 0.34),
        new THREE.Vector3(1.18, 3.35, 0.62),
      ],
      0.16,
      0.075,
      6,
      5,
    ),
    // Limb 2 (spreading left-back)
    createOrganicLimbGeo(
      [
        new THREE.Vector3(-0.04, 2.45, -0.04),
        new THREE.Vector3(-0.62, 3.0, -0.4),
        new THREE.Vector3(-1.12, 3.45, -0.68),
      ],
      0.15,
      0.07,
      6,
      5,
    ),
    // Limb 3 (upper rear-right support)
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0.0, 2.6, 0.0),
        new THREE.Vector3(-0.22, 3.25, 0.56),
        new THREE.Vector3(-0.42, 3.72, 0.95),
      ],
      0.13,
      0.065,
      6,
      5,
    ),
  ]);

  const oakLowerGeo = safeMerge([
    createAnimeCanopyPuff(1.12, 3.45, 0.55, 1.48, 1.15, 1.38, 1.1, 0.14),
    createAnimeCanopyPuff(-1.05, 3.55, -0.58, 1.46, 1.18, 1.42, 2.4, 0.15),
    createAnimeCanopyPuff(-0.35, 3.75, 0.95, 1.35, 1.08, 1.28, 3.7, 0.13),
    createAnimeCanopyPuff(0.45, 3.62, -0.92, 1.32, 1.06, 1.25, 4.9, 0.14),
  ]);

  const oakCrownGeo = safeMerge([
    createAnimeCanopyPuff(0.0, 4.55, 0.04, 1.82, 1.38, 1.75, 6.2, 0.15),
    createAnimeCanopyPuff(0.75, 4.2, 0.42, 1.18, 0.95, 1.12, 7.5, 0.14),
    createAnimeCanopyPuff(-0.72, 4.28, -0.35, 1.16, 0.96, 1.15, 8.8, 0.14),
  ]);

  // =========================================================================
  // VARIANT 1: GRACEFUL TWIN-TIER MEADOW ELM (Slender warm birch-toned trunk)
  // =========================================================================
  const elmTrunkGeo = safeMerge([
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0, -0.22, 0),
        new THREE.Vector3(-0.1, 1.15, 0.08),
        new THREE.Vector3(0.08, 2.45, -0.06),
        new THREE.Vector3(0.18, 3.85, 0.05),
      ],
      0.3,
      0.13,
      8,
      9,
      0.34,
    ),
    // Lower airy side bough
    createOrganicLimbGeo(
      [
        new THREE.Vector3(-0.02, 1.95, 0.02),
        new THREE.Vector3(-0.68, 2.45, 0.42),
        new THREE.Vector3(-1.26, 2.82, 0.72),
      ],
      0.13,
      0.06,
      6,
      5,
    ),
    // Upper fork bough
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0.1, 3.1, -0.02),
        new THREE.Vector3(0.68, 3.72, -0.45),
        new THREE.Vector3(1.12, 4.22, -0.78),
      ],
      0.12,
      0.055,
      6,
      5,
    ),
  ]);

  const elmLowerGeo = safeMerge([
    createAnimeCanopyPuff(-1.25, 3.05, 0.72, 1.32, 0.92, 1.24, 11.2, 0.16),
    createAnimeCanopyPuff(-0.55, 3.35, 0.35, 1.1, 0.85, 1.05, 12.6, 0.15),
    createAnimeCanopyPuff(0.95, 4.2, -0.68, 1.38, 1.02, 1.28, 13.9, 0.15),
    createAnimeCanopyPuff(-0.32, 4.35, -0.48, 1.24, 0.96, 1.2, 15.1, 0.14),
  ]);

  const elmCrownGeo = safeMerge([
    createAnimeCanopyPuff(0.24, 5.05, 0.05, 1.56, 1.14, 1.48, 16.4, 0.16),
    createAnimeCanopyPuff(0.82, 4.78, -0.48, 1.08, 0.86, 1.04, 17.8, 0.15),
    createAnimeCanopyPuff(-0.58, 3.45, 0.65, 0.96, 0.74, 0.92, 19.2, 0.15),
  ]);

  // =========================================================================
  // VARIANT 2: ALPINE ANIME BREEZE-CEDAR (Tall, scalloped multi-tier bright pine)
  // =========================================================================
  const cedarTrunkGeo = safeMerge([
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0, -0.22, 0),
        new THREE.Vector3(0.03, 1.4, -0.02),
        new THREE.Vector3(-0.04, 2.9, 0.03),
        new THREE.Vector3(0.0, 4.6, 0.0),
      ],
      0.34,
      0.09,
      8,
      8,
      0.38,
    ),
    // Subtle lower branch stubs visible beneath bottom pine boughs
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0, 1.72, 0),
        new THREE.Vector3(0.72, 1.86, 0.25),
      ],
      0.1,
      0.04,
      5,
      3,
    ),
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0, 1.92, 0),
        new THREE.Vector3(-0.62, 2.08, -0.4),
      ],
      0.09,
      0.04,
      5,
      3,
    ),
  ]);

  const cedarLowerGeo = safeMerge([
    createAnimePineTier(1.78, 2.25, 1.42, 8, 1.3),
    createAnimePineTier(2.85, 1.82, 1.32, 7, 2.8),
  ]);

  const cedarCrownGeo = safeMerge([
    createAnimePineTier(3.88, 1.38, 1.24, 7, 4.1),
    createAnimePineTier(4.82, 0.88, 1.15, 6, 5.6),
  ]);

  // =========================================================================
  // VARIANT 3: SWEEPING SUN-MAPLE (Warm chartreuse-gold anime sunlight accent)
  // =========================================================================
  const mapleTrunkGeo = safeMerge([
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0, -0.22, 0),
        new THREE.Vector3(0.18, 0.92, 0.1),
        new THREE.Vector3(0.32, 1.95, 0.14),
        new THREE.Vector3(0.12, 2.95, 0.02),
      ],
      0.36,
      0.17,
      8,
      8,
      0.44,
    ),
    // Sweeping wide limb left
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0.24, 2.05, 0.1),
        new THREE.Vector3(-0.48, 2.58, -0.22),
        new THREE.Vector3(-1.28, 2.98, -0.45),
      ],
      0.16,
      0.07,
      6,
      5,
    ),
    // Sweeping wide limb right
    createOrganicLimbGeo(
      [
        new THREE.Vector3(0.22, 2.25, 0.08),
        new THREE.Vector3(0.88, 2.75, 0.44),
        new THREE.Vector3(1.48, 3.12, 0.68),
      ],
      0.15,
      0.068,
      6,
      5,
    ),
  ]);

  const mapleLowerGeo = safeMerge([
    createAnimeCanopyPuff(-1.32, 3.18, -0.42, 1.54, 0.96, 1.38, 21.1, 0.16),
    createAnimeCanopyPuff(1.42, 3.3, 0.62, 1.48, 0.94, 1.34, 22.5, 0.15),
    createAnimeCanopyPuff(0.18, 3.45, -0.82, 1.32, 0.92, 1.24, 23.9, 0.14),
    createAnimeCanopyPuff(-0.12, 3.38, 0.88, 1.28, 0.88, 1.22, 25.3, 0.15),
  ]);

  const mapleCrownGeo = safeMerge([
    createAnimeCanopyPuff(0.08, 4.18, 0.06, 1.86, 1.12, 1.72, 26.7, 0.16),
    createAnimeCanopyPuff(-0.88, 3.82, -0.25, 1.18, 0.82, 1.1, 28.1, 0.15),
    createAnimeCanopyPuff(0.95, 3.88, 0.36, 1.15, 0.8, 1.08, 29.4, 0.15),
  ]);

  // =========================================================================
  // VARIANT 4: SAKURA BLOSSOM TREE (Graceful sweeping cherry-blossom silhouette)
  // =========================================================================
  const sakuraTrunkGeo = mapleTrunkGeo.clone();
  const sakuraLowerGeo = mapleLowerGeo.clone();
  const sakuraCrownGeo = mapleCrownGeo.clone();

  return {
    sunlitOak: {
      trunkGeo: oakTrunkGeo,
      trunkMat: makeMat(0x9a6d48, cedarBarkTex),
      lowerCanopyGeo: oakLowerGeo,
      lowerCanopyMat: makeMat(0x4bc858, broadleafTex),
      crownCanopyGeo: oakCrownGeo,
      crownCanopyMat: makeMat(0x7ee65d, broadleafTex),
    },
    meadowElm: {
      trunkGeo: elmTrunkGeo,
      trunkMat: makeMat(0xb89674, birchBarkTex),
      lowerCanopyGeo: elmLowerGeo,
      lowerCanopyMat: makeMat(0x47cc6b, broadleafTex),
      crownCanopyGeo: elmCrownGeo,
      crownCanopyMat: makeMat(0x88eb63, broadleafTex),
    },
    alpineCedar: {
      trunkGeo: cedarTrunkGeo,
      trunkMat: makeMat(0x986946, cedarBarkTex),
      lowerCanopyGeo: cedarLowerGeo,
      lowerCanopyMat: makeMat(0x3ec47c, pineTex),
      crownCanopyGeo: cedarCrownGeo,
      crownCanopyMat: makeMat(0x6be092, pineTex),
    },
    sunMaple: {
      trunkGeo: mapleTrunkGeo,
      trunkMat: makeMat(0xa3744d, cedarBarkTex),
      lowerCanopyGeo: mapleLowerGeo,
      lowerCanopyMat: makeMat(0x7ad44c, broadleafTex),
      crownCanopyGeo: mapleCrownGeo,
      crownCanopyMat: makeMat(0xbef054, broadleafTex),
    },
    sakura: {
      trunkGeo: sakuraTrunkGeo,
      trunkMat: makeMat(0x966752, cherryBarkTex),
      lowerCanopyGeo: sakuraLowerGeo,
      lowerCanopyMat: makeMat(0xf79bc6, blossomTex),
      crownCanopyGeo: sakuraCrownGeo,
      crownCanopyMat: makeMat(0xffd2e9, blossomTex),
    },
  };
}
