import {
  BRIDGE,
  CONFIG,
  ECLIPSE_ARENA,
  LANDMARK_ZONES,
  PATH_POLYLINES,
  SAMURAI_CAMP_ZONE,
  SHRINE_ARENA,
  VILLAGE_ZONE,
  WATER_ARENA,
  WATERFALL_ZONE,
  clamp,
  createRNG,
  getPathFactor,
  getTerrainHeight,
  getTerrainSlope,
  lerp,
  smoothstep,
  valueNoise2D,
} from './constants';

let cachedMapCanvas: HTMLCanvasElement | null = null;

export const WORLD_MAP_TEX_SIZE = 768;

/** Convert world X/Z [-160, 160] into normalized [0, 1] map UV coordinates */
export function worldToMapUV(x: number, z: number): { u: number; v: number } {
  return {
    u: (x + CONFIG.WORLD_HALF) / CONFIG.WORLD_SIZE,
    v: (z + CONFIG.WORLD_HALF) / CONFIG.WORLD_SIZE,
  };
}

/**
 * Generates and caches a crisp Genshin Impact-inspired topographic fantasy map
 * directly from Aetheris's real terrain heightmap, lakes, roads, village,
 * landmarks, boss arenas, and forest distribution so every pixel aligns 1:1.
 */
export function getGenshinStyleWorldMapCanvas(): HTMLCanvasElement {
  if (cachedMapCanvas) return cachedMapCanvas;

  const size = WORLD_MAP_TEX_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Pre-sample terrain heights for fast analytic hillshading & elevation contours
  const heights = new Float32Array(size * size);
  const step = CONFIG.WORLD_SIZE / size;

  for (let py = 0; py < size; py++) {
    const wz = -CONFIG.WORLD_HALF + (py + 0.5) * step;
    const rowOff = py * size;
    for (let px = 0; px < size; px++) {
      const wx = -CONFIG.WORLD_HALF + (px + 0.5) * step;
      heights[rowOff + px] = getTerrainHeight(wx, wz);
    }
  }

  // Helper to blend RGB channels cleanly
  const mixRGB = (
    r0: number,
    g0: number,
    b0: number,
    r1: number,
    g1: number,
    b1: number,
    t: number,
  ): [number, number, number] => [
    r0 + (r1 - r0) * t,
    g0 + (g1 - g0) * t,
    b0 + (b1 - b0) * t,
  ];

  // Light direction from North-West for authentic cartographic relief shading
  const lx = -0.62;
  const ly = 0.56;
  const lz = -0.55;

  for (let py = 0; py < size; py++) {
    const wz = -CONFIG.WORLD_HALF + (py + 0.5) * step;
    const rowOff = py * size;
    const pyUp = Math.max(0, py - 1) * size;
    const pyDn = Math.min(size - 1, py + 1) * size;

    for (let px = 0; px < size; px++) {
      const wx = -CONFIG.WORLD_HALF + (px + 0.5) * step;
      const idx = rowOff + px;
      const h = heights[idx];

      const hL = heights[rowOff + Math.max(0, px - 1)];
      const hR = heights[rowOff + Math.min(size - 1, px + 1)];
      const hU = heights[pyUp + px];
      const hD = heights[pyDn + px];

      const dx = (hR - hL) / (2 * step);
      const dz = (hD - hU) / (2 * step);
      const invLen = 1 / Math.hypot(dx, 1.0, dz);
      const nx = -dx * invLen;
      const ny = invLen;
      const nz = -dz * invLen;
      const shade = nx * lx + ny * ly + nz * lz;
      const slope = Math.hypot(dx, dz);

      const nSoft = valueNoise2D(wx * 0.048, wz * 0.048);
      const nPaper = valueNoise2D(wx * 0.22 + 11.4, wz * 0.22 - 7.8);

      // Base Genshin Teyvat painterly meadow-parchment palette (warm sage, celadon, golden earth)
      const elevT = smoothstep(-0.5, 11.5, h);
      let [r, g, b] = mixRGB(145, 184, 116, 180, 198, 134, clamp(elevT * 0.72 + nSoft * 0.28, 0, 1));

      // Deeper emerald-pine whisper forest tint in NW woods
      const distForest = Math.hypot(wx + 55, wz + 35);
      const forestMask = 1.0 - smoothstep(14, 44, distForest);
      if (forestMask > 0.01) {
        [r, g, b] = mixRGB(r, g, b, 102, 146, 98, forestMask * 0.65);
      }

      // Soft moss-jade glow around Emerald Waterfall Sanctuary
      const distWfPool = Math.hypot(wx - WATERFALL_ZONE.poolX, wz - WATERFALL_ZONE.poolZ);
      const wfSanct = 1.0 - smoothstep(WATERFALL_ZONE.poolRadius + 1, WATERFALL_ZONE.sanctuaryRadius + 6, distWfPool);
      if (wfSanct > 0.01) {
        [r, g, b] = mixRGB(r, g, b, 108, 168, 132, wfSanct * 0.52);
      }

      // Warm parchment pasture in Solace Haven village meadow
      const distVillage = Math.hypot(wx - VILLAGE_ZONE.x, wz - VILLAGE_ZONE.z);
      const vilMask = 1.0 - smoothstep(18, 42, distVillage);
      if (vilMask > 0.01) {
        [r, g, b] = mixRGB(r, g, b, 186, 194, 142, vilMask * 0.55);
      }

      // Rocky mountain slopes & jagged alpine frontier rim
      const edgeRaw = Math.max(Math.abs(wx), Math.abs(wz));
      const borderMask = smoothstep(126, 152, edgeRaw);
      const rockMask = Math.max(
        smoothstep(0.32, 0.85, slope),
        borderMask * smoothstep(4.5, 15.0, h),
      );
      if (borderMask > 0.01) {
        [r, g, b] = mixRGB(r, g, b, 128, 138, 114, borderMask * 0.48);
      }
      if (rockMask > 0.01) {
        const rockShade = smoothstep(8.0, 24.0, h);
        const [rr, rg, rb] = mixRGB(154, 149, 134, 198, 192, 178, rockShade);
        [r, g, b] = mixRGB(r, g, b, rr, rg, rb, rockMask * 0.86);
      }

      // Boss Arena terrain footprints
      const distShrine = Math.hypot(wx - SHRINE_ARENA.x, wz - SHRINE_ARENA.z);
      if (distShrine < SHRINE_ARENA.radius + 3.5) {
        const sm = 1.0 - smoothstep(SHRINE_ARENA.radius - 1.5, SHRINE_ARENA.radius + 3.5, distShrine);
        [r, g, b] = mixRGB(r, g, b, 196, 188, 174, sm * 0.82);
      }

      const distEclipse = Math.hypot(wx - ECLIPSE_ARENA.x, wz - ECLIPSE_ARENA.z);
      if (distEclipse < ECLIPSE_ARENA.radius + 4.0) {
        const em = 1.0 - smoothstep(ECLIPSE_ARENA.radius - 1.5, ECLIPSE_ARENA.radius + 4.0, distEclipse);
        [r, g, b] = mixRGB(r, g, b, 122, 114, 148, em * 0.84);
      }

      // Awakening Plaza stone dais
      const distPlaza = Math.hypot(wx, wz);
      if (distPlaza < 13.5) {
        const pm = 1.0 - smoothstep(10.5, 13.5, distPlaza);
        [r, g, b] = mixRGB(r, g, b, 214, 206, 186, pm * 0.9);
      }

      // Directional hillshade relief (strong enough to look 3D, gentle enough to stay painterly)
      const hillFactor = clamp(0.84 + (shade - 0.5) * 0.56, 0.64, 1.18);
      r *= hillFactor;
      g *= hillFactor;
      b *= hillFactor;

      // Signature Genshin Impact topographic elevation contour lines
      if (h > CONFIG.LAKE_WATER_Y + 0.35) {
        const contourInterval = h > 9 ? 3.2 : 2.3;
        const cPhase = h / contourInterval;
        const cDist = Math.abs(cPhase - Math.round(cPhase));
        const contourThickness = clamp(0.055 + slope * 0.05, 0.05, 0.14);
        if (cDist < contourThickness) {
          const lineStrength = (1 - cDist / contourThickness) * (h > 10 ? 0.24 : 0.15);
          [r, g, b] = mixRGB(r, g, b, 78, 76, 58, lineStrength);
        }
      }

      // Water bodies: Crystal Lake, Mizuchi Sunken Tide Sanctum, Emerald Cascade Pool
      const isNearLake = Math.hypot(wx - 35, wz - 30) < 35;
      const inLake = isNearLake && h < CONFIG.LAKE_WATER_Y + 0.08;
      const distWaterArena = Math.hypot(wx - WATER_ARENA.x, wz - WATER_ARENA.z);
      const inSanctumWater = distWaterArena < WATER_ARENA.radius + 0.8;
      const inWaterfallPool =
        distWfPool < WATERFALL_ZONE.poolRadius + 0.4 && h < WATERFALL_ZONE.waterY + 0.12;

      if (inLake || inSanctumWater || inWaterfallPool) {
        let depth = 0.6;
        if (inLake) {
          depth = clamp((CONFIG.LAKE_WATER_Y - h) / 3.4, 0, 1);
        } else if (inSanctumWater) {
          depth = clamp(1 - distWaterArena / (WATER_ARENA.radius + 1.2), 0.15, 0.72);
        } else {
          depth = clamp(1 - distWfPool / (WATERFALL_ZONE.poolRadius + 0.8), 0.12, 0.82);
        }
        // Layered Genshin aqua-cerulean water with gentle depth banding
        [r, g, b] = mixRGB(134, 206, 214, 72, 152, 182, smoothstep(0.05, 0.88, depth));

        // Soft foam/ripple band near shoreline
        if (depth < 0.18) {
          const foam = 1 - depth / 0.18;
          [r, g, b] = mixRGB(r, g, b, 214, 240, 238, foam * 0.65);
        }
        // Subtle cartographic coastline ink ring
        if (depth < 0.055) {
          [r, g, b] = mixRGB(r, g, b, 68, 114, 128, 0.48);
        }
        // Delicate water ripple waves
        const ripple = Math.sin(wx * 0.65 + wz * 0.25) * 0.5 + 0.5;
        if (ripple > 0.86 && depth > 0.2) {
          [r, g, b] = mixRGB(r, g, b, 188, 232, 238, 0.22);
        }
      } else if (isNearLake && h < CONFIG.LAKE_WATER_Y + 0.95) {
        // Sandy warm shoreline rim around Crystal Lake
        const sandT = 1.0 - smoothstep(CONFIG.LAKE_WATER_Y + 0.05, CONFIG.LAKE_WATER_Y + 0.95, h);
        [r, g, b] = mixRGB(r, g, b, 214, 201, 166, sandT * 0.72);
      }

      // Subtle warm parchment grain across the map
      const paperGrain = (nPaper - 0.5) * 8;
      r = clamp(r + paperGrain, 0, 255);
      g = clamp(g + paperGrain * 0.95, 0, 255);
      b = clamp(b + paperGrain * 0.82, 0, 255);

      // Gentle cartographic border darkening at very outer rim
      const outerVignette = smoothstep(145, 160, edgeRaw);
      if (outerVignette > 0.005) {
        [r, g, b] = mixRGB(r, g, b, 74, 82, 74, outerVignette * 0.5);
      }

      const o = idx * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Helper: convert world X/Z to pixel coordinates on the map canvas
  const toPx = (x: number, z: number): [number, number] => [
    ((x + CONFIG.WORLD_HALF) / CONFIG.WORLD_SIZE) * size,
    ((z + CONFIG.WORLD_HALF) / CONFIG.WORLD_SIZE) * size,
  ];
  const scaleR = (worldMeters: number) => (worldMeters / CONFIG.WORLD_SIZE) * size;

  // =========================================================================
  // 2. WINDING ROADS & FOOTPATHS (WARM PARCHMENT WITH INK CASING)
  // =========================================================================
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawPaths = (strokeStyle: string, widthMeters: number) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = scaleR(widthMeters);
    for (const poly of PATH_POLYLINES) {
      ctx.beginPath();
      for (let i = 0; i < poly.length; i++) {
        const [px, py] = toPx(poly[i][0], poly[i][1]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  };
  drawPaths('rgba(122, 102, 72, 0.55)', 6.2);
  drawPaths('#e7d8b5', 4.3);
  ctx.restore();

  // =========================================================================
  // 3. CRYSTAL LAKE ARCHED WOODEN BRIDGE
  // =========================================================================
  {
    const [bx0, by0] = toPx(BRIDGE.startX, BRIDGE.startZ);
    const [bx1, by1] = toPx(BRIDGE.endX, BRIDGE.endZ);
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#6c492c';
    ctx.lineWidth = scaleR(BRIDGE.width + 1.8);
    ctx.beginPath();
    ctx.moveTo(bx0, by0);
    ctx.lineTo(bx1, by1);
    ctx.stroke();

    ctx.strokeStyle = '#d7b27c';
    ctx.lineWidth = scaleR(BRIDGE.width);
    ctx.beginPath();
    ctx.moveTo(bx0, by0);
    ctx.lineTo(bx1, by1);
    ctx.stroke();
    ctx.restore();
  }

  // =========================================================================
  // 4. ARCHITECTURAL FOOTPRINTS (PLAZA, VILLAGE, BOSS ARENAS, LANDMARKS)
  // =========================================================================
  // Awakening Plaza octagonal dais + golden ring
  {
    const [px, py] = toPx(0, 0);
    ctx.save();
    ctx.fillStyle = '#ddd3ba';
    ctx.strokeStyle = 'rgba(116, 104, 82, 0.68)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(px, py, scaleR(11.6), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(218, 178, 86, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(px, py, scaleR(7.2), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Solace Haven Village plaza & miniature top-down cottage rooftops
  {
    const [vx, vy] = toPx(VILLAGE_ZONE.x, VILLAGE_ZONE.z);
    ctx.save();
    ctx.fillStyle = 'rgba(222, 212, 186, 0.88)';
    ctx.strokeStyle = 'rgba(128, 114, 90, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(vx, vy, scaleR(16.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Miniature top-down roofs matching village cottages around the square
    const cottages: [number, number, number, number, number, string][] = [
      [-17, -15, 8.5, 6.2, 0.42, '#c8684e'],
      [-23, 2, 7.6, 5.8, 0.08, '#4a6486'],
      [-16, 19, 8.2, 6.0, -0.45, '#c8684e'],
      [3, 22, 7.8, 5.6, 0.14, '#548262'],
      [21, 13, 8.0, 5.8, -0.52, '#c89242'],
      [18, -14, 7.4, 5.5, 0.56, '#4a6486'],
      [-2, -23, 8.8, 6.4, -0.05, '#c8684e'],
    ];
    for (const [ox, oz, w, d, rot, roofCol] of cottages) {
      const [cx, cy] = toPx(VILLAGE_ZONE.x + ox, VILLAGE_ZONE.z + oz);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = 'rgba(42, 34, 26, 0.24)';
      ctx.fillRect(-scaleR(w) * 0.5 + 1.5, -scaleR(d) * 0.5 + 1.8, scaleR(w), scaleR(d));
      ctx.fillStyle = roofCol;
      ctx.strokeStyle = 'rgba(72, 48, 34, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.fillRect(-scaleR(w) * 0.5, -scaleR(d) * 0.5, scaleR(w), scaleR(d));
      ctx.strokeRect(-scaleR(w) * 0.5, -scaleR(d) * 0.5, scaleR(w), scaleR(d));
      // Roof ridge highlight
      ctx.strokeStyle = 'rgba(255, 244, 222, 0.45)';
      ctx.beginPath();
      ctx.moveTo(-scaleR(w) * 0.46, 0);
      ctx.lineTo(scaleR(w) * 0.46, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // Three Elemental Boss Arena rings (architectural cartographic style)
  const drawArenaCircle = (
    x: number,
    z: number,
    radius: number,
    outerStroke: string,
    innerStroke: string,
  ) => {
    const [ax, ay] = toPx(x, z);
    ctx.save();
    ctx.strokeStyle = outerStroke;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(ax, ay, scaleR(radius), 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = innerStroke;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(ax, ay, scaleR(radius * 0.62), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  drawArenaCircle(
    SHRINE_ARENA.x,
    SHRINE_ARENA.z,
    SHRINE_ARENA.radius,
    'rgba(182, 64, 62, 0.65)',
    'rgba(196, 128, 72, 0.52)',
  );
  drawArenaCircle(
    WATER_ARENA.x,
    WATER_ARENA.z,
    WATER_ARENA.radius,
    'rgba(52, 134, 168, 0.7)',
    'rgba(218, 246, 250, 0.62)',
  );
  drawArenaCircle(
    ECLIPSE_ARENA.x,
    ECLIPSE_ARENA.z,
    ECLIPSE_ARENA.radius,
    'rgba(136, 86, 188, 0.72)',
    'rgba(210, 174, 245, 0.56)',
  );

  // Subtle architectural stone circles for valley landmarks
  const drawStoneCircle = (x: number, z: number, r: number, color = 'rgba(132, 124, 108, 0.55)') => {
    const [lx, ly] = toPx(x, z);
    ctx.save();
    ctx.fillStyle = 'rgba(214, 208, 190, 0.62)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(lx, ly, scaleR(r), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  drawStoneCircle(LANDMARK_ZONES.neRuins.x, LANDMARK_ZONES.neRuins.z, 10.2);
  drawStoneCircle(LANDMARK_ZONES.westStones.x, LANDMARK_ZONES.westStones.z, 9.2, 'rgba(128, 96, 168, 0.55)');
  drawStoneCircle(LANDMARK_ZONES.southGlade.x, LANDMARK_ZONES.southGlade.z, 7.0, 'rgba(188, 86, 86, 0.52)');
  drawStoneCircle(LANDMARK_ZONES.neHighlandArch.x, LANDMARK_ZONES.neHighlandArch.z, 6.8);

  // Ronin Samurai Encampment footprint (earthen courtyard + timber shelter roof + rear palisade)
  {
    const [scx, scy] = toPx(SAMURAI_CAMP_ZONE.x, SAMURAI_CAMP_ZONE.z);
    ctx.save();
    ctx.fillStyle = 'rgba(218, 198, 158, 0.84)';
    ctx.strokeStyle = 'rgba(148, 62, 54, 0.62)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(scx, scy, scaleR(11.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Main Jinya shelter tiled roof footprint
    const [rx, ry] = toPx(SAMURAI_CAMP_ZONE.x - 1.6, SAMURAI_CAMP_ZONE.z - 5.2);
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(-0.34);
    ctx.fillStyle = 'rgba(34, 28, 24, 0.25)';
    ctx.fillRect(-scaleR(3.6) + 1.4, -scaleR(2.6) + 1.6, scaleR(7.2), scaleR(5.2));
    ctx.fillStyle = '#474f5e';
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-scaleR(3.6), -scaleR(2.6), scaleR(7.2), scaleR(5.2));
    ctx.strokeRect(-scaleR(3.6), -scaleR(2.6), scaleR(7.2), scaleR(5.2));
    ctx.restore();

    // Central campfire amber dot
    const [fx, fy] = toPx(SAMURAI_CAMP_ZONE.x + 1.2, SAMURAI_CAMP_ZONE.z + 1.4);
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.arc(fx, fy, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // =========================================================================
  // 5. WATERCOLOR TREE CANOPY CLUSTERS & SAKURA BLOSSOM GROVES
  // =========================================================================
  {
    const rng = createRNG(88421);
    const drawCanopy = (wx: number, wz: number, radMeters: number, blossom: boolean) => {
      const [tx, ty] = toPx(wx, wz);
      const rPx = scaleR(radMeters);
      ctx.fillStyle = 'rgba(44, 58, 38, 0.16)';
      ctx.beginPath();
      ctx.arc(tx + 1.2, ty + 1.5, rPx, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = blossom
        ? 'rgba(232, 152, 178, 0.78)'
        : rng() > 0.45
          ? 'rgba(98, 146, 86, 0.68)'
          : 'rgba(78, 128, 76, 0.66)';
      ctx.beginPath();
      ctx.arc(tx, ty, rPx, 0, Math.PI * 2);
      ctx.fill();
    };

    // Whispering Forest dense canopy
    for (let i = 0; i < 62; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 5 + rng() * 38;
      const wx = -50 + Math.cos(ang) * rad;
      const wz = -28 + Math.sin(ang) * rad;
      if (
        Math.hypot(wx - ECLIPSE_ARENA.x, wz - ECLIPSE_ARENA.z) < 30 ||
        Math.hypot(wx - VILLAGE_ZONE.x, wz - VILLAGE_ZONE.z) < 42 ||
        getPathFactor(wx, wz) > 0.25
      ) {
        continue;
      }
      drawCanopy(wx, wz, 2.5 + rng() * 1.8, false);
    }

    // Sakura Blossom groves around Solace Haven & South Glade
    for (let i = 0; i < 34; i++) {
      const ang = (i / 34) * Math.PI * 2 + (rng() - 0.5) * 0.16;
      const rad = 40 + rng() * 16;
      const wx = VILLAGE_ZONE.x + Math.cos(ang) * rad;
      const wz = VILLAGE_ZONE.z + Math.sin(ang) * rad;
      if (Math.abs(wx) > 142 || Math.abs(wz) > 142 || getPathFactor(wx, wz) > 0.25) continue;
      drawCanopy(wx, wz, 2.6 + rng() * 1.6, rng() < 0.34);
    }
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const wx = LANDMARK_ZONES.southGlade.x + Math.cos(ang) * (11.5 + rng() * 5.5);
      const wz = LANDMARK_ZONES.southGlade.z + Math.sin(ang) * (11.5 + rng() * 5.5);
      drawCanopy(wx, wz, 2.7 + rng() * 1.3, true);
    }

    // Scattered meadow & hillside woods across the entire valley
    for (let i = 0; i < 130; i++) {
      const wx = (rng() - 0.5) * 274;
      const wz = (rng() - 0.5) * 274;
      const y = getTerrainHeight(wx, wz);
      if (
        y < CONFIG.LAKE_WATER_Y + 0.95 ||
        Math.hypot(wx, wz) < 18 ||
        Math.hypot(wx - SHRINE_ARENA.x, wz - SHRINE_ARENA.z) < 33 ||
        Math.hypot(wx - WATER_ARENA.x, wz - WATER_ARENA.z) < 32 ||
        Math.hypot(wx - ECLIPSE_ARENA.x, wz - ECLIPSE_ARENA.z) < 32 ||
        Math.hypot(wx - VILLAGE_ZONE.x, wz - VILLAGE_ZONE.z) < 42 ||
        Math.hypot(wx - WATERFALL_ZONE.poolX, wz - WATERFALL_ZONE.poolZ) < 22 ||
        Math.hypot(wx - SAMURAI_CAMP_ZONE.x, wz - SAMURAI_CAMP_ZONE.z) < 20 ||
        getPathFactor(wx, wz) > 0.22 ||
        getTerrainSlope(wx, wz) > 0.52
      ) {
        continue;
      }
      drawCanopy(wx, wz, 2.4 + rng() * 1.7, rng() < 0.14);
    }
  }

  // =========================================================================
  // 6. SUBTLE CARTOGRAPHIC COMPASS GRIDLINES (VERY DELICATE)
  // =========================================================================
  ctx.save();
  ctx.strokeStyle = 'rgba(92, 82, 62, 0.08)';
  ctx.lineWidth = 1;
  const gridDivs = 6;
  for (let i = 1; i < gridDivs; i++) {
    const pos = (i / gridDivs) * size;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }
  ctx.restore();

  cachedMapCanvas = canvas;
  return canvas;
}
