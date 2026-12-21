import * as THREE from 'three';
import { ATMOSPHERE } from './constants';

export interface SkySystem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    // Direction vector in dome-local space keeps sky infinite regardless of camera position.
    vWorldDir = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec4 clipPos = projectionMatrix * viewMatrix * wp;
    // Pin sky to exact far depth (z/w = 1.0) for hardware Early-Z culling behind opaque geometry.
    gl_Position = clipPos.xyww;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform vec3 uZenith;
  uniform vec3 uMidSky;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uCloudLit;
  uniform vec3 uCloudShadow;
  uniform vec3 uAntiSolarColor;
  uniform float uTwilightFactor;
  uniform float uNightFactor;
  uniform float uEclipseFactor;
  uniform float uAuroraFactor;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float hash31(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // Fast 3-octave FBM (mobile-friendly: zero raymarching loops).
  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.54;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * valueNoise(p);
      p = rot * p * 2.06 + vec2(11.3, 7.1);
      a *= 0.48;
    }
    return v;
  }

  // Henyey-Greenstein phase approximation for crisp, natural Mie sun glow.
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(0.08, 1.0 + g2 - 2.0 * g * cosTheta);
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);

    float rawY = dir.y;
    float h = clamp(rawY, 0.0, 1.0);
    float sunDot = dot(dir, sunDir);
    float sunFwd = max(sunDot, 0.0);

    float hSafe = max(h, 0.0001);
    float sunFwdSafe = max(sunFwd, 0.0001);

    // ------------------------------------------------------------------
    // 1. 3-Band Art-Directed Sky Gradient (Horizon -> Mid Sky -> Zenith)
    // ------------------------------------------------------------------
    float horizonToMid = smoothstep(0.0, 0.34, pow(hSafe, 0.78));
    float midToZenith = smoothstep(0.18, 0.92, pow(hSafe, 0.82));
    vec3 skyCol = mix(uHorizon, uMidSky, horizonToMid);
    skyCol = mix(skyCol, uZenith, midToZenith);

    // Atmospheric horizon band softening (subtle Rayleigh thickening near horizon)
    float horizonBelt = pow(max(1.0 - h, 0.0001), 4.2);

    // ------------------------------------------------------------------
    // 2. Directional Rayleigh/Mie Scattering + Belt of Venus (Dawn/Sunset)
    // ------------------------------------------------------------------
    float mieWide = hgPhase(sunDot, 0.62) * 0.42;
    float mieTight = hgPhase(sunDot, 0.88) * 0.14;
    float dayVis = 1.0 - uNightFactor * 0.72;

    // Warm golden-coral horizon blaze concentrated on the sun side
    float sunAzimuthGlow = pow(sunFwdSafe, 2.4) * horizonBelt;
    skyCol += uSunColor * sunAzimuthGlow * mix(0.28, 0.72, uTwilightFactor) * dayVis;

    // Subtle Belt of Venus rose-lavender glow directly opposite the sun at dawn/sunset
    if (uTwilightFactor > 0.01) {
      float antiSun = max(-sunDot, 0.0);
      float beltArc = smoothstep(0.0, 0.16, h) * smoothstep(0.42, 0.09, h);
      skyCol = mix(skyCol, uAntiSolarColor, antiSun * beltArc * uTwilightFactor * 0.42);
    }

    // Soft Mie scattering aura around the sun (or cool halo around the moon at night)
    skyCol += uSunColor * (mieWide * mix(0.22, 0.55, uTwilightFactor) + mieTight * 0.42) * mix(1.0, 0.36, uNightFactor);

    // Soft painterly golden-hour zenith warmth bleed near top edge of sun scatter
    float broadGlow = pow(sunFwdSafe, 7.0) * smoothstep(0.0, 0.55, h + 0.1);
    skyCol += uSunColor * broadGlow * mix(0.09, 0.24, uTwilightFactor) * (1.0 - uNightFactor * 0.65);

    // ------------------------------------------------------------------
    // 3. Night Sky: Subtle Milky Way Band, Twinkling Stars & Glowing Moon
    // ------------------------------------------------------------------
    float starVis = clamp(max(uNightFactor, uEclipseFactor * 0.35), 0.0, 1.0) * (1.0 - uAuroraFactor * 0.65);
    if (starVis > 0.01 && rawY > 0.01) {
      float nightElev = smoothstep(0.01, 0.22, rawY);

      // Diagonal Milky Way stardust nebula ribbon
      float mwCoord = dir.x * 0.72 + dir.z * 0.54 - dir.y * 0.38;
      float mwMask = exp(-mwCoord * mwCoord * 11.0) * nightElev;
      if (mwMask > 0.01) {
        vec2 mwUV = vec2(atan(dir.z, dir.x) * 2.2, rawY * 4.0);
        float mwCloud = fbm3(mwUV + vec2(3.4, 1.2));
        float mwDust = smoothstep(0.32, 0.78, mwCloud);
        vec3 mwCol = mix(vec3(0.18, 0.30, 0.58), vec3(0.56, 0.48, 0.86), mwCloud);
        skyCol += mwCol * mwMask * mwDust * starVis * 0.38;
      }

      // Layer A: crisp twinkling hero stars
      vec3 g1 = floor(dir * 155.0);
      float r1 = hash31(g1);
      if (r1 > 0.9905) {
        vec3 c1 = normalize(g1 + 0.5);
        float d1 = length(dir - c1) * 155.0;
        float s1 = smoothstep(0.34, 0.03, d1);
        float tw1 = 0.62 + 0.38 * sin(uTime * (2.0 + fract(r1 * 41.0) * 3.2) + r1 * 88.0);
        vec3 starTint = mix(vec3(1.0, 0.92, 0.78), vec3(0.76, 0.90, 1.0), fract(r1 * 19.7));
        skyCol += starTint * s1 * tw1 * nightElev * starVis * 1.08;
      }

      // Layer B: dense delicate stardust layer
      vec3 g2 = floor(dir * 265.0);
      float r2 = hash31(g2);
      if (r2 > 0.9925) {
        vec3 c2 = normalize(g2 + 0.5);
        float d2 = length(dir - c2) * 265.0;
        float s2 = smoothstep(0.28, 0.05, d2);
        skyCol += vec3(0.84, 0.91, 1.0) * s2 * nightElev * starVis * 0.58;
      }
    }

    // Sun Disc (Day/Dawn/Sunset) OR Luminous Stylized Moon (Night)
    float disc = smoothstep(0.9974, 0.9987, sunDot);
    if (uNightFactor > 0.45) {
      float moonMask = smoothstep(0.9969, 0.9982, sunDot);
      float moonGlow = pow(sunFwdSafe, 22.0) * 0.30 + pow(sunFwdSafe, 120.0) * 0.42;
      // Soft lunar maria shading inside the moon disc
      vec2 moonP = (dir - sunDir).xy * 26.0;
      float maria = fbm3(moonP + vec2(4.2, 2.7));
      vec3 moonCol = mix(vec3(0.76, 0.85, 0.98), vec3(0.98, 0.99, 1.0), smoothstep(0.28, 0.75, maria));
      skyCol += vec3(0.68, 0.82, 1.0) * moonGlow * (1.0 - uEclipseFactor * 0.45);
      skyCol = mix(skyCol, moonCol, moonMask * smoothstep(0.02, 0.08, rawY + 0.04));
    } else {
      // Crisp bright anime sun core with warm corona feather
      float sunCorona = pow(sunFwdSafe, 68.0) * 0.72 + pow(sunFwdSafe, 18.0) * mix(0.22, 0.38, uTwilightFactor);
      skyCol += uSunColor * sunCorona;
      vec3 coreColor = mix(uSunColor, vec3(1.0, 0.99, 0.94), 0.72);
      skyCol += coreColor * disc * mix(1.35, 1.15, uTwilightFactor);
    }

    // ------------------------------------------------------------------
    // 4. Restoration Aurora Curtains (ending cinematic only)
    // ------------------------------------------------------------------
    if (uAuroraFactor > 0.01 && rawY > 0.05) {
      vec2 aUV = dir.xz / (rawY + 0.35);
      float wave = sin(aUV.x * 2.4 + uTime * 0.45 + fbm3(aUV * 1.4 + uTime * 0.05) * 3.0);
      float ribbon = smoothstep(0.45, 0.95, 1.0 - abs(wave - 0.1));
      float vertFade = smoothstep(0.05, 0.25, rawY) * smoothstep(0.88, 0.30, rawY);
      vec3 auroraCol = mix(vec3(0.22, 0.95, 0.72), vec3(0.98, 0.84, 0.42), smoothstep(0.15, 0.65, rawY));
      skyCol += auroraCol * ribbon * vertFade * uAuroraFactor * 0.42;
    }

    // ------------------------------------------------------------------
    // 5. 2-Layer Painterly Drifting Anime Clouds with Silver-Lining Glow
    // ------------------------------------------------------------------
    if (rawY > 0.015) {
      float cloudFade = smoothstep(0.015, 0.20, rawY);
      float invY = 1.0 / (rawY + 0.16);

      // Layer 1: High wispy cirrus streaks
      vec2 uvCirrus = dir.xz * invY * 0.62 + vec2(uTime * 0.0055, -uTime * 0.0028);
      float c1 = fbm3(uvCirrus * vec2(1.45, 0.82) + vec2(2.1, 4.7));
      float cirrusAlpha = smoothstep(0.50, 0.78, c1) * 0.38 * cloudFade;

      // Layer 2: Sculpted painterly cumulus cloud banks
      vec2 uvMain = dir.xz * invY * 0.36 + vec2(uTime * 0.009, uTime * 0.0022);
      float cBase = fbm3(uvMain);
      float cumulusAlpha = smoothstep(0.46, 0.72, cBase) * mix(0.86, 0.56, uNightFactor) * cloudFade;

      // Warm lit cloud tops & edges vs cool atmospheric cloud bellies
      vec3 litCol = mix(uCloudLit, uSunColor, mix(0.18, 0.62, uTwilightFactor));

      // Composite cirrus behind cumulus
      if (cirrusAlpha > 0.002) {
        vec3 cirrusColor = mix(uCloudShadow, litCol, 0.72 + 0.28 * sunFwd) + uSunColor * pow(sunFwdSafe, 4.0) * 0.18;
        skyCol = mix(skyCol, cirrusColor, cirrusAlpha);
      }

      // Skip secondary directional FBM completely in clear-sky pixels (saves ~40% cloud ALU)
      if (cumulusAlpha > 0.002) {
        vec2 sunOffset = normalize(sunDir.xz + vec2(0.0001)) * 0.14;
        float cSun = fbm3(uvMain + sunOffset);
        float rimLight = clamp((cBase - cSun) * 2.4 + 0.45, 0.0, 1.0);
        float silverLining = pow(sunFwdSafe, 5.5) * (1.0 - smoothstep(0.55, 0.90, cBase)) * 1.15;

        vec3 cloudColor = mix(uCloudShadow, litCol, clamp(rimLight * 0.85 + 0.12, 0.0, 1.0));
        cloudColor += uSunColor * silverLining * mix(0.42, 0.95, uTwilightFactor) * mix(1.0, 0.25, uNightFactor);
        // Gentle peach/gold horizon mist fusion on distant cloud bases
        cloudColor = mix(uHorizon, cloudColor, smoothstep(0.02, 0.26, rawY));
        skyCol = mix(skyCol, cloudColor, cumulusAlpha);
      }
    }

    // Smooth atmospheric haze below horizon so distant valley edges blend seamlessly
    if (rawY < 0.0) {
      float below = smoothstep(0.0, -0.26, rawY);
      skyCol = mix(skyCol, uHorizon * mix(0.86, 0.72, uNightFactor), below);
    }

    gl_FragColor = vec4(skyCol, 1.0);
  }
`;

export function createAtmosphericSky(scene: THREE.Scene): SkySystem {
  const geo = new THREE.SphereGeometry(540, 24, 16);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: ATMOSPHERE.day.zenith.clone() },
      uMidSky: { value: ATMOSPHERE.day.midSky.clone() },
      uHorizon: { value: ATMOSPHERE.day.horizon.clone() },
      uSunColor: { value: ATMOSPHERE.day.sunColor.clone() },
      uSunDir: { value: ATMOSPHERE.day.sunDir.clone() },
      uCloudLit: { value: ATMOSPHERE.day.cloudLit.clone() },
      uCloudShadow: { value: ATMOSPHERE.day.cloudShadow.clone() },
      uAntiSolarColor: { value: ATMOSPHERE.sunset.antiSolar.clone() },
      uTwilightFactor: { value: 0.0 },
      uNightFactor: { value: 0.0 },
      uEclipseFactor: { value: 0.0 },
      uAuroraFactor: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
  });

  const mesh = new THREE.Mesh(geo, material);
  // Render after opaque terrain/trees/actors (renderOrder 0) so Early-Z skips occluded sky pixels,
  // while still staying strictly before transparent objects (clouds, water, VFX, ghosts).
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  scene.add(mesh);

  return {
    mesh,
    material,
    dispose: () => {
      scene.remove(mesh);
      geo.dispose();
      material.dispose();
    },
  };
}
