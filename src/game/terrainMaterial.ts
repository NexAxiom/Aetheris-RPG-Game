import * as THREE from 'three';

function hashInt(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Seamless tileable periodic value noise on [0, period) x [0, period). */
function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const a = hashInt(x0, y0, seed);
  const b = hashInt(x1, y0, seed);
  const c = hashInt(x0, y1, seed);
  const d = hashInt(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise(u, v, p, seed + o * 31) * amp;
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

export interface TerrainMaterialBundle {
  material: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
}

/**
 * Hybrid Anime-PBR terrain material:
 * - Uses MeshStandardMaterial with envMapIntensity = 0 so it retains full realistic
 *   directional sunlight, crisp shadow roll-off, normal-mapped relief, and glistening
 *   wet shorelines WITHOUT reflecting the white studio RoomEnvironment box.
 * - Calibrated matte roughness on dry meadow turf & dirt trails prevents chalky glare
 *   under midday sun while preserving rich, natural anime biome colors.
 */
export function createRealisticTerrainMaterial(maxAnisotropy = 8): TerrainMaterialBundle {
  const size = 512;
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // -------------------------------------------------------------------------
  // 1. RICH ANIME-PBR TURF ALBEDO DETAIL MAP + HEIGHTFIELD
  // -------------------------------------------------------------------------
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = size;
  grassCanvas.height = size;
  const gCtx = grassCanvas.getContext('2d')!;
  const gImg = gCtx.createImageData(size, size);
  const gData = gImg.data;
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = periodicFbm(u, v, 8, 3, 11);
      const mid = periodicFbm(u, v, 24, 3, 47);
      const fine = periodicNoise(u, v, 96, 83);
      const bladeA = periodicNoise(u * 1.0 + v * 0.18, v * 2.2, 48, 127);
      const bladeB = periodicNoise(u * 2.1, v * 1.0 - u * 0.22, 48, 191);
      const fibers = bladeA * 0.52 + bladeB * 0.48;

      const h = macro * 0.36 + mid * 0.3 + fibers * 0.23 + fine * 0.11;
      heightField[y * size + x] = h;

      // Grounded PBR luminance (0.64 .. 0.90 sRGB) so bright sunlight + ACES Filmic
      // stays lush, deeply saturated emerald-green and never washes out to white
      const lum = 0.64 + h * 0.26;
      const r = Math.min(232, Math.max(0, Math.round((lum * 0.92 + (mid - 0.5) * 0.08) * 255)));
      const g = Math.min(242, Math.max(0, Math.round((lum * 1.04 + (fibers - 0.5) * 0.09) * 255)));
      const b = Math.min(212, Math.max(0, Math.round((lum * 0.85 + (macro - 0.5) * 0.05) * 255)));

      const idx = (y * size + x) * 4;
      gData[idx] = r;
      gData[idx + 1] = g;
      gData[idx + 2] = b;
      gData[idx + 3] = 255;
    }
  }
  gCtx.putImageData(gImg, 0, 0);

  // Subtle hand-painted organic turf blades & clover shadows (seamlessly wrapped)
  let rngState = 133791;
  const nextRng = () => {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  };
  gCtx.lineCap = 'round';
  for (let i = 0; i < 1800; i++) {
    const px = nextRng() * size;
    const py = nextRng() * size;
    const len = 3.2 + nextRng() * 7.4;
    const ang = nextRng() * Math.PI * 2;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const bright = nextRng() > 0.55;
    gCtx.strokeStyle = bright ? 'rgba(196, 226, 128, 0.18)' : 'rgba(42, 86, 36, 0.22)';
    gCtx.lineWidth = 0.85 + nextRng() * 1.2;
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const sx = px + ox;
        const sy = py + oy;
        if (sx < -12 || sx > size + 12 || sy < -12 || sy > size + 12) continue;
        gCtx.beginPath();
        gCtx.moveTo(sx, sy);
        gCtx.lineTo(sx + dx, sy + dy);
        gCtx.stroke();
      }
    }
  }

  const grassAlbedoTex = new THREE.CanvasTexture(grassCanvas);
  grassAlbedoTex.colorSpace = THREE.SRGBColorSpace;
  grassAlbedoTex.wrapS = THREE.RepeatWrapping;
  grassAlbedoTex.wrapT = THREE.RepeatWrapping;
  grassAlbedoTex.anisotropy = aniso;
  grassAlbedoTex.needsUpdate = true;

  // -------------------------------------------------------------------------
  // 2. EARTH / PEBBLE TRAIL & CLIFF STRATA DETAIL MAP
  // -------------------------------------------------------------------------
  const earthCanvas = document.createElement('canvas');
  earthCanvas.width = size;
  earthCanvas.height = size;
  const eCtx = earthCanvas.getContext('2d')!;
  const eImg = eCtx.createImageData(size, size);
  const eData = eImg.data;
  const earthHeight = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const base = periodicFbm(u, v, 8, 4, 211);
      const grit = periodicNoise(u, v, 64, 307);
      const micro = periodicNoise(u, v, 128, 409);
      const strata = Math.sin((v * 10 + base * 1.65) * Math.PI * 2) * 0.5 + 0.5;
      const eh = base * 0.48 + grit * 0.25 + micro * 0.15 + strata * 0.12;
      earthHeight[y * size + x] = eh;

      const lum = 0.6 + eh * 0.3;
      const idx = (y * size + x) * 4;
      eData[idx] = Math.min(232, Math.max(0, Math.round(lum * 1.02 * 255)));
      eData[idx + 1] = Math.min(224, Math.max(0, Math.round(lum * 0.96 * 255)));
      eData[idx + 2] = Math.min(208, Math.max(0, Math.round(lum * 0.87 * 255)));
      eData[idx + 3] = 255;
    }
  }
  eCtx.putImageData(eImg, 0, 0);

  // Embedded natural earthy pebbles & mineral flecks (warm grounded shades)
  for (let i = 0; i < 680; i++) {
    const px = nextRng() * size;
    const py = nextRng() * size;
    const rx = 1.6 + nextRng() * 4.4;
    const ry = rx * (0.58 + nextRng() * 0.45);
    const rot = nextRng() * Math.PI;
    const shade = 114 + Math.floor(nextRng() * 64);
    const warm = Math.floor(nextRng() * 16);
    eCtx.fillStyle = `rgba(${Math.min(206, shade + warm)}, ${shade}, ${Math.max(0, shade - warm)}, 0.38)`;
    eCtx.strokeStyle = 'rgba(38, 30, 22, 0.28)';
    eCtx.lineWidth = 0.9;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const sx = px + ox;
        const sy = py + oy;
        if (sx < -10 || sx > size + 10 || sy < -10 || sy > size + 10) continue;
        eCtx.beginPath();
        eCtx.ellipse(sx, sy, rx, ry, rot, 0, Math.PI * 2);
        eCtx.fill();
        eCtx.stroke();
      }
    }
  }

  const earthAlbedoTex = new THREE.CanvasTexture(earthCanvas);
  earthAlbedoTex.colorSpace = THREE.SRGBColorSpace;
  earthAlbedoTex.wrapS = THREE.RepeatWrapping;
  earthAlbedoTex.wrapT = THREE.RepeatWrapping;
  earthAlbedoTex.anisotropy = aniso;
  earthAlbedoTex.needsUpdate = true;

  // -------------------------------------------------------------------------
  // 3. TANGENT-SPACE NORMAL MAP & MATTE-CALIBRATED ROUGHNESS MAP
  // -------------------------------------------------------------------------
  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const strength = 2.6;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const idx = y * size + x;
      const sampleH = (ix: number, iy: number) =>
        heightField[iy * size + ix] * 0.62 + earthHeight[iy * size + ix] * 0.38;

      const hL = sampleH(xm, y);
      const hR = sampleH(xp, y);
      const hD = sampleH(x, ym);
      const hU = sampleH(x, yp);

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const outIdx = idx * 4;
      normalData[outIdx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      normalData[outIdx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      normalData[outIdx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normalData[outIdx + 3] = 255;

      // High-matte roughness (0.86 .. 0.99) keeps dry turf/dirt natural & glare-free
      const rVal = Math.round((0.86 + (1.0 - earthHeight[idx]) * 0.13) * 255);
      roughData[outIdx] = rVal;
      roughData[outIdx + 1] = rVal;
      roughData[outIdx + 2] = rVal;
      roughData[outIdx + 3] = 255;
    }
  }

  const normalTex = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalTex.wrapS = THREE.RepeatWrapping;
  normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.generateMipmaps = true;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.anisotropy = aniso;
  normalTex.needsUpdate = true;

  const roughTex = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.wrapT = THREE.RepeatWrapping;
  roughTex.generateMipmaps = true;
  roughTex.minFilter = THREE.LinearMipmapLinearFilter;
  roughTex.magFilter = THREE.LinearFilter;
  roughTex.needsUpdate = true;

  // -------------------------------------------------------------------------
  // 4. HYBRID ANIME-PBR MATERIAL (NATURAL SUNLIGHT, ZERO WHITE STUDIO WASH)
  // -------------------------------------------------------------------------
  grassAlbedoTex.repeat.set(42, 42);
  normalTex.repeat.set(42, 42);
  roughTex.repeat.set(42, 42);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: grassAlbedoTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.68, 0.68),
    roughnessMap: roughTex,
    roughness: 0.98,
    metalness: 0.0,
    // Crucial: disable white RoomEnvironment studio box reflection on matte outdoor ground
    // so full natural directional sunlight & shadow relief shine without white washout
    envMapIntensity: 0.0,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uEarthMap = { value: earthAlbedoTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aTerrainMask;
        varying vec4 vTerrainMask;
        varying vec3 vTerrainWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainMask = aTerrainMask;
        vec4 tWorldPos = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = tWorldPos.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uEarthMap;
        varying vec4 vTerrainMask;
        varying vec3 vTerrainWorldPos;`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          // Anti-tiling dual-scale meadow turf & packed earth/rock blending
          vec2 uvNear = vTerrainWorldPos.xz * 0.145;
          vec2 uvMacro = vTerrainWorldPos.xz * 0.036 + vec2(0.37, 0.61);

          vec3 grassNear = texture2D(map, uvNear).rgb;
          vec3 grassMacro = texture2D(map, uvMacro).rgb;
          vec3 grassDetail = mix(grassNear, grassMacro, 0.35);

          // Earth / pebble / rock detail (with horizontal geological strata on cliff faces)
          vec2 uvEarth = vTerrainWorldPos.xz * 0.155;
          vec2 uvCliff = vec2((vTerrainWorldPos.x + vTerrainWorldPos.z) * 0.085, vTerrainWorldPos.y * 0.17);
          vec3 earthNear = texture2D(uEarthMap, uvEarth).rgb;
          vec3 cliffDetail = texture2D(uEarthMap, uvCliff).rgb;

          float pathWeight = clamp(vTerrainMask.x, 0.0, 1.0);
          float slopeRock = clamp(vTerrainMask.y, 0.0, 1.0);
          float stoneWeight = clamp(vTerrainMask.z, 0.0, 1.0);
          float wetWeight = clamp(vTerrainMask.w, 0.0, 1.0);

          vec3 groundDetail = mix(grassDetail, earthNear, clamp(pathWeight + stoneWeight * 0.72, 0.0, 1.0));
          groundDetail = mix(groundDetail, cliffDetail * 0.9, slopeRock);

          // Crisp weathered flagstone mortar lines inside stone plazas & ruins
          if (stoneWeight > 0.05) {
            vec2 tile = fract(vTerrainWorldPos.xz * 0.42);
            float seam = 1.0 - smoothstep(0.0, 0.048, min(min(tile.x, 1.0 - tile.x), min(tile.y, 1.0 - tile.y)));
            groundDetail *= (1.0 - seam * 0.17 * stoneWeight);
          }

          // Dramatic geological strata & crevice darkening on rocky hills & perimeter cliffs
          if (slopeRock > 0.08) {
            float strataBand = sin(vTerrainWorldPos.y * 1.75 + sin(vTerrainWorldPos.x * 0.2 + vTerrainWorldPos.z * 0.18) * 1.6) * 0.5 + 0.5;
            groundDetail *= mix(1.0, 0.78 + strataBand * 0.28, slopeRock * 0.88);
          }

          // Rich damp darkened shore & riverbed near lakes & waterfall lagoon
          groundDetail *= mix(1.0, 0.72, wetWeight);

          diffuseColor.rgb *= groundDetail;
        #endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Wet shoreline stones & water edges catch crisp natural sunlight glints
        roughnessFactor = mix(roughnessFactor, 0.28, clamp(vTerrainMask.w, 0.0, 1.0));
        // Exposed rocky cliffs & carved stone plazas get subtle natural sun grazing sheen
        roughnessFactor = mix(roughnessFactor, 0.80, clamp(vTerrainMask.y * 0.55 + vTerrainMask.z * 0.5, 0.0, 0.65));`,
      )
      .replace(
        '#include <dithering_fragment>',
        `// Subtle anime color-richness preservation under bright sunlit PBR shading
        float lumaT = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
        gl_FragColor.rgb = mix(vec3(lumaT), gl_FragColor.rgb, 1.14);
        #include <dithering_fragment>`,
      );
  };

  material.customProgramCacheKey = () => 'aetheris-hybrid-anime-pbr-terrain-v3';

  return {
    material,
    textures: [grassAlbedoTex, earthAlbedoTex, normalTex, roughTex],
  };
}
