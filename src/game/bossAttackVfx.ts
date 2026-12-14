import * as THREE from 'three';
import { clamp } from './constants';
import { acquirePooledLight, releasePooledLight } from './lightPool';

// =========================================================================
// SHARED GPU DISPOSAL HELPER (Prevents WebGL memory leaks on boss resets)
// =========================================================================
export function disposeObject3D(obj: THREE.Object3D | null | undefined) {
  if (!obj) return;
  if (obj.userData?.pooledLight) {
    releasePooledLight(obj.userData.pooledLight as THREE.PointLight);
    obj.userData.pooledLight = null;
  }
  obj.traverse((child) => {
    if (child.userData?.pooledLight) {
      releasePooledLight(child.userData.pooledLight as THREE.PointLight);
      child.userData.pooledLight = null;
    }
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
      if (child.geometry && !child.geometry.userData?.sharedGeo) {
        child.geometry.dispose();
      }
      const mat = child.material;
      if (Array.isArray(mat)) {
        for (let i = 0; i < mat.length; i++) mat[i].dispose();
      } else if (mat) {
        mat.dispose();
      }
    }
  });
}

// =========================================================================
// COMMON GLSL NOISE / ENERGY SHADER CHUNKS
// =========================================================================
const GLSL_NOISE_HELPERS = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 3; i++) {
    v += amp * vnoise(p);
    p = p * 2.05 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}
`;

// =========================================================================
// 1. ANIMATED RUNE / DANGER TELEGRAPH MATERIALS
// =========================================================================
export type TelegraphStyle = 'crimson' | 'aqua' | 'eclipse';

export function createTelegraphMaterial(style: TelegraphStyle, isRadial = true): THREE.ShaderMaterial {
  const palette =
    style === 'crimson'
      ? { base: 0xef4444, hot: 0xfde047, deep: 0x7f1d1d }
      : style === 'aqua'
        ? { base: 0x0ea5e9, hot: 0xe0f2fe, deep: 0x0c4a6e }
        : { base: 0xc084fc, hot: 0xfde047, deep: 0x3b0764 };

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 0.72 },
      uColorBase: { value: new THREE.Color(palette.base) },
      uColorHot: { value: new THREE.Color(palette.hot) },
      uColorDeep: { value: new THREE.Color(palette.deep) },
      uIsRadial: { value: isRadial ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uColorBase;
      uniform vec3 uColorHot;
      uniform vec3 uColorDeep;
      uniform float uIsRadial;
      varying vec2 vUv;
      ${GLSL_NOISE_HELPERS}

      void main() {
        float edgeGlow = 0.0;
        float fillGlow = 0.0;
        float pattern = 0.0;

        if (uIsRadial > 0.5) {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float ang = atan(p.y, p.x);

          // Outer warning ring
          float outerRim = smoothstep(0.84, 0.96, r) * (1.0 - smoothstep(0.97, 1.0, r));
          // Inner rising charge ring synced with uProgress
          float chargeR = clamp(uProgress, 0.05, 0.96);
          float chargeRing = smoothstep(0.06, 0.0, abs(r - chargeR));
          float innerFill = smoothstep(chargeR + 0.04, chargeR - 0.14, r) * (0.28 + uProgress * 0.34);

          // Rotating runic notches / swirling water arcs
          float spin = ang * 6.0 - uTime * 3.8 + r * 5.0;
          float swirl = 0.5 + 0.5 * sin(spin);
          float n = fbm(vec2(r * 4.0 - uTime * 1.6, ang * 2.0));

          edgeGlow = outerRim * 1.15 + chargeRing * 0.95;
          fillGlow = innerFill * (0.65 + 0.35 * swirl);
          pattern = (0.35 + 0.65 * n) * (1.0 - smoothstep(0.95, 1.0, r));
        } else {
          // Rectangular charge lane telegraph
          float edgeX = smoothstep(0.42, 0.49, abs(vUv.x - 0.5));
          float edgeY = smoothstep(0.45, 0.5, abs(vUv.y - 0.5));
          float chevron = sin((vUv.y * 16.0 - uTime * 9.0) - abs(vUv.x - 0.5) * 14.0);
          float chevBand = smoothstep(0.45, 0.95, chevron) * 0.45;
          float sweep = smoothstep(0.18, 0.0, abs(vUv.y - uProgress));
          edgeGlow = max(edgeX, edgeY) * 1.1 + sweep * 0.7;
          fillGlow = 0.24 + chevBand + uProgress * 0.25;
          pattern = 1.0;
        }

        float pulse = 0.85 + 0.15 * sin(uTime * 11.0);
        vec3 col = mix(uColorDeep, uColorBase, clamp(fillGlow + pattern * 0.45, 0.0, 1.0));
        col = mix(col, uColorHot, clamp(edgeGlow * 0.78, 0.0, 1.0));

        float alpha = clamp((fillGlow + edgeGlow) * uOpacity * pulse, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// =========================================================================
// 2. KUROGANE — MOLTEN EMBER PILLAR & 3D MAGMA SHOCKWAVE
// =========================================================================
export interface EmberPillarVfx {
  group: THREE.Group;
  outerMat: THREE.ShaderMaterial;
  coreMat: THREE.ShaderMaterial;
  ringA: THREE.Mesh;
  ringB: THREE.Mesh;
  rockCrown: THREE.Group;
  light: THREE.PointLight | null;
  baseY: number;
  x: number;
  z: number;
  timer: number;
  maxTimer: number;
  erupted: boolean;
  eruptAge: number;
  fade: number;
  maxFade: number;
}

export function createEmberPillarVfx(x: number, baseY: number, z: number, delay = 1.05): EmberPillarVfx {
  const group = new THREE.Group();
  group.position.set(x, baseY, z);
  group.visible = false;

  // 1. Sculpted outer molten flame column with turbulent rising GLSL fire shader
  const outerGeo = new THREE.CylinderGeometry(1.45, 2.25, 11.5, 22, 8, true);
  outerGeo.translate(0, 5.75, 0);
  const outerMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float wave = sin(uv.y * 12.0 - uTime * 14.0 + position.x * 2.0) * 0.14 * uv.y;
        pos.x += normal.x * wave;
        pos.z += normal.z * wave;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        vViewPos = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      ${GLSL_NOISE_HELPERS}
      void main() {
        vec2 flowUv = vec2(vUv.x * 5.0 + sin(vUv.y * 5.0 - uTime * 4.5) * 0.35, vUv.y * 3.6 - uTime * 4.2);
        float n1 = fbm(flowUv);
        float n2 = fbm(flowUv * 2.1 - vec2(0.0, uTime * 2.8));
        float flame = clamp(n1 * 0.65 + n2 * 0.55, 0.0, 1.0);

        vec3 viewDir = normalize(-vViewPos);
        float fresnel = pow(1.0 - abs(dot(viewDir, normalize(vNormal))), 1.7);

        float topFade = 1.0 - smoothstep(0.68, 1.0, vUv.y);
        float botBoost = 1.0 - smoothstep(0.0, 0.25, vUv.y);

        vec3 deepCrimson = vec3(0.75, 0.07, 0.15);
        vec3 moltenOrange = vec3(1.0, 0.36, 0.08);
        vec3 goldHot = vec3(1.0, 0.92, 0.45);

        vec3 col = mix(deepCrimson, moltenOrange, smoothstep(0.25, 0.72, flame + botBoost * 0.35));
        col = mix(col, goldHot, smoothstep(0.68, 0.95, flame + fresnel * 0.45));

        float alpha = clamp((flame * 0.85 + fresnel * 0.55 + botBoost * 0.35) * topFade * uOpacity, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  group.add(outerMesh);

  // 2. White-gold blinding core thermal jet
  const coreGeo = new THREE.CylinderGeometry(0.45, 0.98, 11.0, 16, 1, true);
  coreGeo.translate(0, 5.5, 0);
  const coreMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      ${GLSL_NOISE_HELPERS}
      void main() {
        float streak = fbm(vec2(vUv.x * 6.0, vUv.y * 4.5 - uTime * 7.5));
        float topFade = 1.0 - smoothstep(0.55, 1.0, vUv.y);
        vec3 col = mix(vec3(1.0, 0.55, 0.15), vec3(1.0, 0.97, 0.82), smoothstep(0.2, 0.8, streak));
        gl_FragColor = vec4(col, clamp((0.65 + streak * 0.45) * topFade * uOpacity, 0.0, 1.0));
      }
    `,
  });
  group.add(new THREE.Mesh(coreGeo, coreMat));

  // 3. Jagged obsidian-lava basalt shards bursting out of the shrine floor
  const rockCrown = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x231720,
    emissive: 0xdc2626,
    emissiveIntensity: 0.72,
    roughness: 0.65,
    metalness: 0.25,
    flatShading: true,
    transparent: true,
    opacity: 1.0,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2) * 0.22;
    const h = 1.55 + (i % 3) * 0.48;
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.42, h, 5), rockMat);
    shard.position.set(Math.cos(a) * 1.55, h * 0.36, Math.sin(a) * 1.55);
    shard.rotation.z = -Math.cos(a) * 0.36;
    shard.rotation.x = Math.sin(a) * 0.36;
    rockCrown.add(shard);
  }
  group.add(rockCrown);

  // 4. Twin ascending molten rings
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.11, 8, 28), ringMat);
  ringA.rotation.x = Math.PI * 0.5;
  ringA.position.y = 0.6;
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.085, 8, 24), ringMat.clone());
  ringB.rotation.x = Math.PI * 0.5;
  ringB.position.y = 1.8;
  group.add(ringA, ringB);

  // 5. Dynamic molten eruption point light (pooled — zero shader recompile!)
  const light = acquirePooledLight(0xff4d2a, 0, 14, 1.8);
  if (light) {
    light.position.set(x, baseY + 2.2, z);
    group.userData.pooledLight = light;
  }

  return {
    group,
    outerMat,
    coreMat,
    ringA,
    ringB,
    rockCrown,
    light,
    baseY,
    x,
    z,
    timer: delay,
    maxTimer: delay,
    erupted: false,
    eruptAge: 0,
    fade: 0.55,
    maxFade: 0.55,
  };
}

export function updateEmberPillarVfx(pil: EmberPillarVfx, dt: number, elapsed: number) {
  if (!pil.erupted) return;
  pil.eruptAge += dt;
  pil.fade -= dt;

  const punch = clamp(pil.eruptAge / 0.14, 0, 1);
  const easePunch = 1.0 - Math.pow(1.0 - punch, 3.0);
  const fadeAlpha = clamp(pil.fade / pil.maxFade, 0, 1);

  pil.group.scale.set(0.75 + easePunch * 0.32, 0.15 + easePunch * 0.92, 0.75 + easePunch * 0.32);
  pil.outerMat.uniforms.uTime.value = elapsed;
  pil.outerMat.uniforms.uOpacity.value = fadeAlpha;
  pil.coreMat.uniforms.uTime.value = elapsed;
  pil.coreMat.uniforms.uOpacity.value = fadeAlpha;

  pil.ringA.position.y = 0.5 + pil.eruptAge * 10.5;
  pil.ringA.scale.setScalar(1.0 + pil.eruptAge * 1.15);
  (pil.ringA.material as THREE.MeshBasicMaterial).opacity = fadeAlpha * 0.85;

  pil.ringB.position.y = 1.4 + pil.eruptAge * 13.5;
  pil.ringB.scale.setScalar(0.85 + pil.eruptAge * 0.95);
  (pil.ringB.material as THREE.MeshBasicMaterial).opacity = fadeAlpha * 0.75;

  pil.rockCrown.scale.setScalar(0.4 + easePunch * 0.65);
  const firstRock = pil.rockCrown.children[0] as THREE.Mesh | undefined;
  if (firstRock) {
    (firstRock.material as THREE.MeshStandardMaterial).opacity = fadeAlpha;
  }
  if (pil.light) {
    pil.light.position.set(pil.x, pil.baseY + 2.2, pil.z);
    pil.light.intensity = fadeAlpha * 5.2;
  }
}

// =========================================================================
// 3. 3D SCULPTED SHOCKWAVE CREST (Kurogane Molten / Vaelor Eclipse)
// =========================================================================
export interface ShockwaveVfx {
  group: THREE.Group;
  crestMat: THREE.ShaderMaterial;
  glowMat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  radius: number;
  hitPlayer: boolean;
}

export function createShockwaveVfx(
  x: number,
  y: number,
  z: number,
  theme: 'crimson' | 'eclipse',
): ShockwaveVfx {
  const group = new THREE.Group();
  group.position.set(x, y, z);

  // Sculpted 3D raised wave ring (normalized around radius = 1.0)
  const crestPts = [
    new THREE.Vector2(0.76, 0.0),
    new THREE.Vector2(0.86, 0.09),
    new THREE.Vector2(0.95, 0.24),
    new THREE.Vector2(1.0, 0.29),
    new THREE.Vector2(1.03, 0.14),
    new THREE.Vector2(1.04, 0.0),
  ];
  const crestGeo = new THREE.LatheGeometry(crestPts, 40);

  const cCore = theme === 'crimson' ? 0xfef08a : 0xfde047;
  const cMid = theme === 'crimson' ? 0xf43f5e : 0xc084fc;
  const cDeep = theme === 'crimson' ? 0x7f1d1d : 0x581c87;

  const crestMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.92 },
      uColorCore: { value: new THREE.Color(cCore) },
      uColorMid: { value: new THREE.Color(cMid) },
      uColorDeep: { value: new THREE.Color(cDeep) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vHeight;
      void main() {
        vUv = uv;
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColorCore;
      uniform vec3 uColorMid;
      uniform vec3 uColorDeep;
      varying vec2 vUv;
      varying float vHeight;
      ${GLSL_NOISE_HELPERS}
      void main() {
        float n = fbm(vec2(vUv.x * 14.0 + uTime * 3.5, vUv.y * 4.0 - uTime * 6.0));
        float ridge = smoothstep(0.08, 0.28, vHeight);
        vec3 col = mix(uColorDeep, uColorMid, clamp(n * 0.9 + ridge * 0.4, 0.0, 1.0));
        col = mix(col, uColorCore, smoothstep(0.55, 0.95, ridge + n * 0.35));
        float alpha = clamp((0.45 + ridge * 0.55) * (0.65 + 0.35 * n) * uOpacity, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const crestMesh = new THREE.Mesh(crestGeo, crestMat);
  group.add(crestMesh);

  // Ground additive glow ribbon hugging the arena stone
  const glowGeo = new THREE.RingGeometry(0.7, 1.08, 40);
  glowGeo.rotateX(-Math.PI * 0.5);
  const glowMat = new THREE.MeshBasicMaterial({
    color: cMid,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glowMesh = new THREE.Mesh(glowGeo, glowMat);
  glowMesh.position.y = 0.02;
  group.add(glowMesh);

  return { group, crestMat, glowMat, x, z, radius: 1.0, hitPlayer: false };
}

export function updateShockwaveVfx(sw: ShockwaveVfx, maxRadius: number, elapsed: number) {
  const heightScale = clamp(1.1 + sw.radius * 0.14, 1.0, 3.4);
  sw.group.scale.set(sw.radius, heightScale, sw.radius);
  const alpha = clamp(1.0 - sw.radius / maxRadius, 0, 0.95);
  sw.crestMat.uniforms.uTime.value = elapsed;
  sw.crestMat.uniforms.uOpacity.value = alpha;
  sw.glowMat.opacity = alpha * 0.55;
}

// =========================================================================
// 4. MIZUCHI — REALISTIC CRYSTALLINE HYDRO SPEAR (WATER SPIKE LANCE)
// =========================================================================
export interface HydroSpearVfx {
  group: THREE.Group;
  helix: THREE.Mesh;
  sheathMat: THREE.ShaderMaterial;
  dir: THREE.Vector3;
  speed: number;
  life: number;
  trailTimer: number;
  hit: boolean;
}

export function createHydroSpearVfx(startPos: THREE.Vector3, dir: THREE.Vector3): HydroSpearVfx {
  const group = new THREE.Group();
  group.position.copy(startPos);

  // 1. Sculpted fluid hydrodynamic spear body (LatheGeometry rotated to point along +Z)
  const spearPts = [
    new THREE.Vector2(0.0, -1.35),
    new THREE.Vector2(0.08, -0.95),
    new THREE.Vector2(0.22, -0.35),
    new THREE.Vector2(0.27, 0.18),
    new THREE.Vector2(0.18, 0.72),
    new THREE.Vector2(0.07, 1.18),
    new THREE.Vector2(0.0, 1.48),
  ];
  const coreGeo = new THREE.LatheGeometry(spearPts, 14);
  coreGeo.rotateX(Math.PI * 0.5);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.65,
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.92,
  });
  group.add(new THREE.Mesh(coreGeo, coreMat));

  // 2. Translucent glistening Fresnel water-sheath shell
  const sheathGeo = new THREE.LatheGeometry(spearPts, 14);
  sheathGeo.rotateX(Math.PI * 0.5);
  sheathGeo.scale(1.24, 1.24, 1.06);
  const sheathMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      ${GLSL_NOISE_HELPERS}
      void main() {
        vec3 viewDir = normalize(-vViewPos);
        float fresnel = pow(1.0 - abs(dot(viewDir, normalize(vNormal))), 1.8);
        float streak = fbm(vec2(vUv.x * 6.0, vUv.y * 5.0 - uTime * 11.0));
        vec3 col = mix(vec3(0.18, 0.78, 1.0), vec3(0.92, 0.99, 1.0), clamp(fresnel * 0.8 + streak * 0.4, 0.0, 1.0));
        float alpha = clamp(fresnel * 0.85 + streak * 0.35, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  group.add(new THREE.Mesh(sheathGeo, sheathMat));

  // 3. Three swept crystalline aqua fins near the rear shaft
  const finMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.7,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.85,
  });
  const finGeo = new THREE.ConeGeometry(0.12, 0.88, 4);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const fin = new THREE.Mesh(finGeo, finMat);
    fin.position.set(Math.cos(a) * 0.24, Math.sin(a) * 0.24, -0.42);
    fin.rotation.z = a - Math.PI * 0.5;
    fin.rotation.x = -Math.PI * 0.36;
    fin.scale.set(0.32, 1.0, 1.0);
    group.add(fin);
  }

  // 4. Rapidly spinning helical water-stream ribbon wrapping the lance
  const helixPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const z = -1.35 + t * 2.6;
    const ang = t * Math.PI * 4.5;
    const r = (1.0 - Math.abs(t - 0.55) * 1.45) * 0.38;
    helixPts.push(new THREE.Vector3(Math.cos(ang) * Math.max(0.06, r), Math.sin(ang) * Math.max(0.06, r), z));
  }
  const helixGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts), 24, 0.036, 5, false);
  const helixMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const helix = new THREE.Mesh(helixGeo, helixMat);
  group.add(helix);

  // Orient cleanly along flight direction
  group.lookAt(startPos.x + dir.x, startPos.y + dir.y, startPos.z + dir.z);

  return {
    group,
    helix,
    sheathMat,
    dir: dir.clone(),
    speed: 24.0,
    life: 2.2,
    trailTimer: 0,
    hit: false,
  };
}

export function updateHydroSpearVfx(spear: HydroSpearVfx, dt: number, elapsed: number) {
  spear.group.position.addScaledVector(spear.dir, spear.speed * dt);
  spear.helix.rotation.z += dt * 16.0;
  spear.sheathMat.uniforms.uTime.value = elapsed;
}

// =========================================================================
// 5. MIZUCHI — REALISTIC WATER GEYSER & CRYSTALLINE WATER SPIKES ERUPTION
// =========================================================================
export interface WaterGeyserVfx {
  ring: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
  pillar: THREE.Group;
  columnMat: THREE.ShaderMaterial;
  helixGroup: THREE.Group;
  spikesGroup: THREE.Group;
  splashCollar: THREE.Mesh;
  light: THREE.PointLight | null;
  x: number;
  z: number;
  waterY: number;
  timer: number;
  maxTimer: number;
  erupted: boolean;
  eruptAge: number;
  fade: number;
  maxFade: number;
}

export function createWaterGeyserVfx(x: number, waterY: number, z: number, delay = 0.95): WaterGeyserVfx {
  // 1. Churning whirlpool warning telegraph on the water surface
  const ringGeo = new THREE.CircleGeometry(2.65, 32);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMat = createTelegraphMaterial('aqua', true);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(x, waterY + 0.08, z);

  // 2. Multi-part 3D Water Geyser + Crystalline Water Spikes Eruption Group
  const pillar = new THREE.Group();
  pillar.position.set(x, waterY, z);
  pillar.visible = false;

  // 2a. Sculpted flaring water-jet column (LatheGeometry: wide roaring base -> surging shaft -> spray crown)
  const colPts = [
    new THREE.Vector2(2.35, 0.0),
    new THREE.Vector2(1.75, 0.8),
    new THREE.Vector2(1.38, 2.5),
    new THREE.Vector2(1.22, 6.2),
    new THREE.Vector2(1.48, 9.6),
    new THREE.Vector2(1.95, 11.4),
    new THREE.Vector2(1.3, 12.2),
  ];
  const colGeo = new THREE.LatheGeometry(colPts, 24);
  const columnMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.95 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float surge = sin(uv.y * 14.0 - uTime * 16.0 + atan(pos.z, pos.x) * 3.0) * 0.14;
        pos.x += normal.x * surge;
        pos.z += normal.z * surge;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        vViewPos = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      ${GLSL_NOISE_HELPERS}
      void main() {
        vec2 uvFlow = vec2(vUv.x * 6.0 + vUv.y * 1.4, vUv.y * 4.5 - uTime * 5.2);
        float waterN = fbm(uvFlow);
        float foamStreak = smoothstep(0.56, 0.86, fbm(vec2(vUv.x * 9.0, vUv.y * 6.5 - uTime * 7.8)));

        vec3 viewDir = normalize(-vViewPos);
        float fresnel = pow(1.0 - abs(dot(viewDir, normalize(vNormal))), 1.6);

        float topFoam = smoothstep(0.72, 0.96, vUv.y);
        float topFade = 1.0 - smoothstep(0.86, 1.0, vUv.y);
        float baseFoam = 1.0 - smoothstep(0.0, 0.16, vUv.y);

        vec3 deepOcean = vec3(0.03, 0.32, 0.58);
        vec3 brightAqua = vec3(0.16, 0.78, 0.98);
        vec3 whiteFoam = vec3(0.92, 0.99, 1.0);

        vec3 col = mix(deepOcean, brightAqua, clamp(waterN * 0.9 + fresnel * 0.6, 0.0, 1.0));
        col = mix(col, whiteFoam, clamp(foamStreak * 0.75 + fresnel * 0.55 + baseFoam * 0.7 + topFoam * 0.65, 0.0, 1.0));

        float alpha = clamp((0.52 + waterN * 0.32 + fresnel * 0.45 + foamStreak * 0.3) * topFade * uOpacity, 0.0, 0.94);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  pillar.add(new THREE.Mesh(colGeo, columnMat));

  // 2b. 7 Glossy Crystalline Water Spikes erupting diagonally upward from the geyser base!
  const spikesGroup = new THREE.Group();
  const spikeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.52,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.88,
    flatShading: true,
  });
  const spikeRimMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + (i % 2) * 0.18;
    const h = 3.2 + (i % 3) * 1.45;
    const rad = 0.34 + (i % 2) * 0.12;
    const spikeWrap = new THREE.Group();
    spikeWrap.position.set(Math.cos(ang) * 1.42, 0.0, Math.sin(ang) * 1.42);
    spikeWrap.rotation.y = -ang;
    spikeWrap.rotation.z = -0.26 - (i % 3) * 0.08;

    const spGeo = new THREE.ConeGeometry(rad, h, 5);
    spGeo.translate(0, h * 0.5, 0);
    const spMesh = new THREE.Mesh(spGeo, spikeMat);
    spikeWrap.add(spMesh);

    const glowGeo = new THREE.ConeGeometry(rad * 1.18, h * 0.92, 5, 1, true);
    glowGeo.translate(0, h * 0.48, 0);
    const glowMesh = new THREE.Mesh(glowGeo, spikeRimMat);
    spikeWrap.add(glowMesh);

    spikesGroup.add(spikeWrap);
  }
  pillar.add(spikesGroup);

  // 2c. Twin spiraling helical hydro-streams whipping up the geyser shaft
  const helixGroup = new THREE.Group();
  const helixMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let h = 0; h < 2; h++) {
    const pts: THREE.Vector3[] = [];
    const offset = h * Math.PI;
    for (let s = 0; s <= 24; s++) {
      const t = s / 24;
      const y = t * 11.4;
      const a = offset + t * Math.PI * 5.0;
      const r = 1.45 + Math.sin(t * Math.PI) * 0.42 + (1.0 - t) * 0.55;
      pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.11, 6, false), helixMat);
    helixGroup.add(tube);
  }
  pillar.add(helixGroup);

  // 2d. Flaring seafoam splash collar right at the water line
  const collarPts = [
    new THREE.Vector2(1.4, 0.02),
    new THREE.Vector2(2.3, 0.35),
    new THREE.Vector2(2.85, 0.95),
    new THREE.Vector2(2.55, 1.15),
  ];
  const splashCollar = new THREE.Mesh(
    new THREE.LatheGeometry(collarPts, 24),
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  pillar.add(splashCollar);

  const light = acquirePooledLight(0x38bdf8, 0, 12, 1.8);
  if (light) {
    light.position.set(x, waterY + 2.8, z);
    pillar.userData.pooledLight = light;
  }

  return {
    ring,
    ringMat,
    pillar,
    columnMat,
    helixGroup,
    spikesGroup,
    splashCollar,
    light,
    x,
    z,
    waterY,
    timer: delay,
    maxTimer: delay,
    erupted: false,
    eruptAge: 0,
    fade: 0.58,
    maxFade: 0.58,
  };
}

export function updateWaterGeyserVfx(g: WaterGeyserVfx, dt: number, elapsed: number) {
  if (!g.erupted) {
    g.ringMat.uniforms.uTime.value = elapsed;
    g.ringMat.uniforms.uProgress.value = clamp(1.0 - g.timer / g.maxTimer, 0, 1);
    return;
  }
  g.eruptAge += dt;
  g.fade -= dt;

  const punch = clamp(g.eruptAge / 0.14, 0, 1);
  const easeOut = 1.0 - Math.pow(1.0 - punch, 3.0);
  const fadeAlpha = clamp(g.fade / g.maxFade, 0, 1);

  const scaleXZ = 0.72 + easeOut * 0.34;
  const scaleY = (0.08 + easeOut * 0.98) * (0.55 + fadeAlpha * 0.45);
  g.pillar.scale.set(scaleXZ, scaleY, scaleXZ);
  g.helixGroup.rotation.y += dt * 7.8;

  g.columnMat.uniforms.uTime.value = elapsed;
  g.columnMat.uniforms.uOpacity.value = fadeAlpha * 0.95;

  const firstSpike = g.spikesGroup.children[0] as THREE.Group | undefined;
  if (firstSpike) {
    (firstSpike.children[0] as THREE.Mesh & { material: THREE.MeshStandardMaterial }).material.opacity = fadeAlpha * 0.88;
    (firstSpike.children[1] as THREE.Mesh & { material: THREE.MeshBasicMaterial }).material.opacity = fadeAlpha * 0.72;
  }
  const firstHelix = g.helixGroup.children[0] as THREE.Mesh | undefined;
  if (firstHelix) {
    (firstHelix.material as THREE.MeshBasicMaterial).opacity = fadeAlpha * 0.78;
  }
  g.splashCollar.scale.setScalar(0.85 + g.eruptAge * 0.85);
  (g.splashCollar.material as THREE.MeshBasicMaterial).opacity = fadeAlpha * 0.76;
  if (g.light) {
    g.light.position.set(g.x, g.waterY + 2.8, g.z);
    g.light.intensity = fadeAlpha * 4.2;
  }
}

// =========================================================================
// 6. MIZUCHI — 3D CRESTING TIDAL WAVE RING
// =========================================================================
export interface TidalRingVfx {
  group: THREE.Group;
  waveMat: THREE.ShaderMaterial;
  foamMat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  radius: number;
  hitPlayer: boolean;
}

export function createTidalRingVfx(x: number, waterY: number, z: number): TidalRingVfx {
  const group = new THREE.Group();
  group.position.set(x, waterY + 0.05, z);

  // Sculpted 3D curling ocean wave profile normalized around radius = 1.0
  const wavePts = [
    new THREE.Vector2(0.78, 0.0),
    new THREE.Vector2(0.88, 0.14),
    new THREE.Vector2(0.95, 0.34),
    new THREE.Vector2(1.01, 0.44),
    new THREE.Vector2(1.06, 0.38),
    new THREE.Vector2(1.04, 0.16),
    new THREE.Vector2(1.02, 0.0),
  ];
  const waveGeo = new THREE.LatheGeometry(wavePts, 44);
  const waveMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.92 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vHeight;
      void main() {
        vUv = uv;
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vHeight;
      ${GLSL_NOISE_HELPERS}
      void main() {
        float n = fbm(vec2(vUv.x * 16.0 + uTime * 2.5, vUv.y * 4.0 - uTime * 4.8));
        float crest = smoothstep(0.18, 0.42, vHeight);
        vec3 deepWater = vec3(0.02, 0.38, 0.68);
        vec3 cyanBody = vec3(0.18, 0.80, 0.98);
        vec3 seaFoam = vec3(0.94, 0.99, 1.0);
        vec3 col = mix(deepWater, cyanBody, clamp(n * 0.8 + crest * 0.5, 0.0, 1.0));
        col = mix(col, seaFoam, smoothstep(0.52, 0.92, crest + n * 0.36));
        float alpha = clamp((0.58 + crest * 0.42) * uOpacity, 0.0, 0.94);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  group.add(new THREE.Mesh(waveGeo, waveMat));

  // Frothing base wake ring on water surface
  const foamGeo = new THREE.RingGeometry(0.68, 1.12, 44);
  foamGeo.rotateX(-Math.PI * 0.5);
  const foamMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const foamMesh = new THREE.Mesh(foamGeo, foamMat);
  foamMesh.position.y = 0.02;
  group.add(foamMesh);

  return { group, waveMat, foamMat, x, z, radius: 1.0, hitPlayer: false };
}

export function updateTidalRingVfx(tr: TidalRingVfx, elapsed: number) {
  const heightScale = clamp(1.25 + tr.radius * 0.12, 1.2, 3.2);
  tr.group.scale.set(tr.radius, heightScale, tr.radius);
  const alpha = clamp(1.0 - tr.radius / 24.0, 0, 0.92);
  tr.waveMat.uniforms.uTime.value = elapsed;
  tr.waveMat.uniforms.uOpacity.value = alpha;
  tr.foamMat.opacity = alpha * 0.55;
}

// =========================================================================
// 7. MIZUCHI — REALISTIC 3D WHIRLPOOL MAELSTROM VORTEX
// =========================================================================
export interface WaterVortexVfx {
  group: THREE.Group;
  discMat: THREE.ShaderMaterial;
  funnelMat: THREE.ShaderMaterial;
  tendrils: THREE.Group;
}

export function createWaterVortexVfx(x: number, waterY: number, z: number): WaterVortexVfx {
  const group = new THREE.Group();
  group.position.set(x, waterY + 0.08, z);

  // 1. Swirling logarithmic spiral whirlpool surface disc
  const discGeo = new THREE.RingGeometry(0.6, 9.8, 56, 4);
  discGeo.rotateX(-Math.PI * 0.5);
  const discMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      void main() {
        vPos = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vPos;
      ${GLSL_NOISE_HELPERS}
      void main() {
        float r = length(vPos) / 9.8;
        float ang = atan(vPos.y, vPos.x);
        float spiral = sin(ang * 5.0 + log(max(r, 0.04)) * 11.0 - uTime * 7.5);
        float arms = smoothstep(0.1, 0.92, spiral * 0.5 + 0.5);
        float n = fbm(vec2(r * 6.0 - uTime * 2.2, ang * 2.0));
        float outerRim = smoothstep(0.88, 0.98, r) * (1.0 - smoothstep(0.98, 1.0, r));
        float radialFade = (1.0 - smoothstep(0.86, 1.0, r)) * smoothstep(0.05, 0.18, r);

        vec3 deepAqua = vec3(0.04, 0.45, 0.82);
        vec3 foamWhite = vec3(0.88, 0.98, 1.0);
        vec3 col = mix(deepAqua, foamWhite, clamp(arms * 0.72 + outerRim * 0.9 + n * 0.25, 0.0, 1.0));
        float alpha = clamp((arms * 0.58 + 0.16) * radialFade + outerRim * 0.85, 0.0, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  group.add(new THREE.Mesh(discGeo, discMat));

  // 2. Translucent rising tornado water-funnel wall around Mizuchi
  const funnelGeo = new THREE.CylinderGeometry(5.6, 2.2, 4.4, 32, 4, true);
  funnelGeo.translate(0, 2.2, 0);
  const funnelMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${GLSL_NOISE_HELPERS}
      void main() {
        float streak = fbm(vec2(vUv.x * 8.0 + vUv.y * 3.5 - uTime * 4.2, vUv.y * 4.0 - uTime * 2.5));
        float vFade = smoothstep(0.0, 0.2, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
        vec3 col = mix(vec3(0.08, 0.65, 0.96), vec3(0.88, 0.98, 1.0), smoothstep(0.45, 0.85, streak));
        gl_FragColor = vec4(col, clamp(streak * 0.75 * vFade, 0.0, 0.62));
      }
    `,
  });
  group.add(new THREE.Mesh(funnelGeo, funnelMat));

  // 3. 4 Curved inward-pulling water current ribbons
  const tendrils = new THREE.Group();
  const tendrilMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 4; i++) {
    const baseA = (i / 4) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 16; s++) {
      const t = s / 16;
      const r = 9.0 * (1.0 - t * 0.76);
      const a = baseA + t * Math.PI * 1.45;
      const y = 0.15 + Math.pow(t, 1.6) * 2.6;
      pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    tendrils.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.14, 6, false), tendrilMat));
  }
  group.add(tendrils);

  return { group, discMat, funnelMat, tendrils };
}

export function updateWaterVortexVfx(v: WaterVortexVfx, dt: number, elapsed: number) {
  v.discMat.uniforms.uTime.value = elapsed;
  v.funnelMat.uniforms.uTime.value = elapsed;
  v.tendrils.rotation.y += dt * 4.8;
}

// =========================================================================
// 8. VAELOR — VOLUMETRIC ASTRAL ECLIPSE LIGHT BEAM
// =========================================================================
export interface EclipseBeamVfx {
  group: THREE.Group;
  coreMat: THREE.ShaderMaterial;
  midMat: THREE.ShaderMaterial;
  outerMat: THREE.ShaderMaterial;
  helixGroup: THREE.Group;
  muzzleRings: THREE.Group;
  beamLight: THREE.PointLight | null;
  sparkTimer: number;
}

export function createEclipseBeamVfx(originX: number, originY: number, originZ: number): EclipseBeamVfx {
  const group = new THREE.Group();
  group.position.set(originX, originY, originZ);

  const BEAM_LEN = 24.5;

  // 1. Blinding white-gold plasma core cylinder along +X
  const coreGeo = new THREE.CylinderGeometry(0.18, 0.24, BEAM_LEN, 14, 1, true);
  coreGeo.rotateZ(-Math.PI * 0.5);
  coreGeo.translate(BEAM_LEN * 0.5, 0, 0);
  const coreMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float pulse = 0.88 + 0.12 * sin(vUv.y * 28.0 - uTime * 32.0);
        vec3 col = mix(vec3(1.0, 0.92, 0.55), vec3(1.0, 1.0, 1.0), pulse);
        float tipFade = 1.0 - smoothstep(0.92, 1.0, vUv.y);
        gl_FragColor = vec4(col, 0.96 * tipFade);
      }
    `,
  });
  group.add(new THREE.Mesh(coreGeo, coreMat));

  // 2. Mid volumetric streaming violet-magenta plasma sheath (soft Fresnel edge falloff!)
  const midGeo = new THREE.CylinderGeometry(0.52, 0.68, BEAM_LEN, 18, 1, true);
  midGeo.rotateZ(-Math.PI * 0.5);
  midGeo.translate(BEAM_LEN * 0.5, 0, 0);
  const midMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      ${GLSL_NOISE_HELPERS}
      void main() {
        vec3 viewDir = normalize(-vViewPos);
        // Volumetric light beam is brightest at center along view normal, softly feathers at silhouette edges
        float volCenter = pow(abs(dot(viewDir, normalize(vNormal))), 1.15);
        float energy = fbm(vec2(vUv.x * 5.0, vUv.y * 9.0 - uTime * 15.0));
        float tipFade = (1.0 - smoothstep(0.90, 1.0, vUv.y)) * smoothstep(0.0, 0.04, vUv.y);
        vec3 violet = vec3(0.68, 0.24, 1.0);
        vec3 magenta = vec3(0.96, 0.42, 0.98);
        vec3 gold = vec3(1.0, 0.92, 0.48);
        vec3 col = mix(violet, magenta, energy);
        col = mix(col, gold, smoothstep(0.68, 0.96, energy * volCenter + 0.18));
        float alpha = clamp(volCenter * (0.58 + energy * 0.48) * tipFade, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  group.add(new THREE.Mesh(midGeo, midMat));

  // 3. Wide soft volumetric atmospheric bloom corona
  const outerGeo = new THREE.CylinderGeometry(1.05, 1.42, BEAM_LEN, 16, 1, true);
  outerGeo.rotateZ(-Math.PI * 0.5);
  outerGeo.translate(BEAM_LEN * 0.5, 0, 0);
  const outerMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vec3 viewDir = normalize(-vViewPos);
        float softVol = pow(abs(dot(viewDir, normalize(vNormal))), 2.2);
        float shimmer = 0.8 + 0.2 * sin(vUv.y * 18.0 - uTime * 22.0);
        float tipFade = 1.0 - smoothstep(0.88, 1.0, vUv.y);
        vec3 col = vec3(0.75, 0.36, 1.0);
        gl_FragColor = vec4(col, softVol * 0.42 * shimmer * tipFade);
      }
    `,
  });
  group.add(new THREE.Mesh(outerGeo, outerMat));

  // 4. Double-helix crackling astral energy coils wrapping the entire beam
  const helixGroup = new THREE.Group();
  const helixMats = [
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    new THREE.MeshBasicMaterial({
      color: 0xf0abfc,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  ];
  for (let h = 0; h < 2; h++) {
    const pts: THREE.Vector3[] = [];
    const phase = h * Math.PI;
    for (let s = 0; s <= 40; s++) {
      const t = s / 40;
      const x = 0.4 + t * (BEAM_LEN - 0.8);
      const a = phase + t * Math.PI * 10.0;
      const r = 0.54 + t * 0.28;
      pts.push(new THREE.Vector3(x, Math.cos(a) * r, Math.sin(a) * r));
    }
    helixGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, 0.065, 5, false), helixMats[h]));
  }
  group.add(helixGroup);

  // 5. Origin Muzzle Singularity Core & 3 Focusing Eclipse Rune Rings
  const muzzleRings = new THREE.Group();
  const darkCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0x10051f }),
  );
  const brightCorona = new THREE.Mesh(
    new THREE.SphereGeometry(0.76, 14, 14),
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  muzzleRings.add(darkCore, brightCorona);

  const ringSpec = [
    { x: 0.65, r: 1.05, col: 0xfde047 },
    { x: 1.45, r: 0.82, col: 0xe879f9 },
    { x: 2.35, r: 0.64, col: 0xfef08a },
  ];
  for (const rs of ringSpec) {
    const rMesh = new THREE.Mesh(
      new THREE.TorusGeometry(rs.r, 0.055, 8, 28),
      new THREE.MeshBasicMaterial({
        color: rs.col,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    rMesh.rotation.y = Math.PI * 0.5;
    rMesh.position.x = rs.x;
    muzzleRings.add(rMesh);
  }
  group.add(muzzleRings);

  // 6. Dynamic mid-beam violet-gold light illuminating Eclipse Peak (pooled)
  const beamLight = acquirePooledLight(0xe879f9, 5.5, 18, 1.7);
  if (beamLight) {
    beamLight.position.set(originX + 8.5, originY + 0.8, originZ);
    group.userData.pooledLight = beamLight;
  }

  return {
    group,
    coreMat,
    midMat,
    outerMat,
    helixGroup,
    muzzleRings,
    beamLight,
    sparkTimer: 0,
  };
}

export function updateEclipseBeamVfx(beam: EclipseBeamVfx, dt: number, elapsed: number) {
  beam.coreMat.uniforms.uTime.value = elapsed;
  beam.midMat.uniforms.uTime.value = elapsed;
  beam.outerMat.uniforms.uTime.value = elapsed;
  beam.helixGroup.rotation.x += dt * 11.5;

  const pulse = 0.94 + Math.sin(elapsed * 26.0) * 0.08;
  beam.muzzleRings.children[1].scale.setScalar(pulse);
  for (let i = 2; i < beam.muzzleRings.children.length; i++) {
    beam.muzzleRings.children[i].rotation.x += dt * (i % 2 === 0 ? 5.5 : -6.8);
  }
  if (beam.beamLight) {
    const ry = beam.group.rotation.y;
    beam.beamLight.position.set(
      beam.group.position.x + Math.cos(ry) * 8.5,
      beam.group.position.y + 0.8,
      beam.group.position.z - Math.sin(ry) * 8.5,
    );
  }
}

// =========================================================================
// 8B. VAELOR — BREAKABLE ARCANE BEAM SHIELD DOME & PRE-FIRE AIM LINE
// =========================================================================
export interface VaelorBeamShieldVfx {
  group: THREE.Group;
  domeMat: THREE.ShaderMaterial;
  latticeMesh: THREE.Mesh;
  baseRingOuter: THREE.Mesh;
  baseRingInner: THREE.Mesh;
  chargeCore: THREE.Mesh;
  aimLineGroup: THREE.Group;
  aimLineMat: THREE.MeshBasicMaterial;
  light: THREE.PointLight | null;
}

export function createVaelorBeamShieldVfx(
  x: number,
  floorY: number,
  z: number,
): VaelorBeamShieldVfx {
  const group = new THREE.Group();
  group.position.set(x, floorY, z);

  // 1. Translucent Fresnel + hexagonal arcane energy dome with dynamic crack/damage feedback
  const domeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uCharge: { value: 0 },
      uIntegrity: { value: 1.0 },
      uHitFlash: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uCharge;
      uniform float uIntegrity;
      uniform float uHitFlash;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.1);
        float scan = sin(vLocalPos.y * 8.5 - uTime * 7.2) * 0.5 + 0.5;
        float hexA = abs(sin(vLocalPos.x * 5.2 + vLocalPos.z * 5.2 + uTime * 1.4));
        float hexB = abs(sin(vLocalPos.x * 5.2 - vLocalPos.z * 5.2 - uTime * 1.1));
        float lattice = smoothstep(0.86, 0.99, max(hexA, hexB));

        // Fracture crack intensity grows dramatically as Shield HP drops
        float dmg = 1.0 - clamp(uIntegrity, 0.0, 1.0);
        float crackWave = abs(sin(vLocalPos.x * 7.5 + sin(vLocalPos.y * 6.0) * 1.8) * cos(vLocalPos.z * 7.5 - vLocalPos.y * 5.0));
        float cracks = smoothstep(0.92 - dmg * 0.24, 0.99, 1.0 - crackWave) * dmg;

        vec3 violetCol = vec3(0.76, 0.34, 1.0);
        vec3 goldCol = vec3(1.0, 0.86, 0.32);
        vec3 critCol = vec3(1.0, 0.24, 0.34);
        vec3 col = mix(violetCol, goldCol, clamp(fresnel * 0.65 + lattice * 0.55 + uCharge * 0.25, 0.0, 1.0));
        col = mix(col, critCol, clamp(cracks * 0.95 + dmg * 0.32, 0.0, 0.88));
        col += vec3(1.0, 0.96, 0.82) * (lattice * 0.45 + uHitFlash * 0.95);

        float baseFade = smoothstep(-0.35, 0.45, vLocalPos.y);
        float alpha = (0.14 + fresnel * 0.54 + lattice * 0.22 + scan * 0.08 + cracks * 0.3 + uHitFlash * 0.35) * baseFade;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
      }
    `,
  });

  const domeMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(2.42, 2), domeMat);
  domeMesh.position.y = 1.45;
  group.add(domeMesh);

  // 2. Rotating golden faceted crystalline shield cage (clear breakable visual silhouette)
  const latticeMesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.5, 1),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      wireframe: true,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  latticeMesh.position.y = 1.45;
  group.add(latticeMesh);

  // 3. Anchored ground sigil pedestal rings right underneath the beam & shield
  const baseRingOuter = new THREE.Mesh(
    new THREE.TorusGeometry(2.52, 0.085, 8, 36),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  baseRingOuter.rotation.x = Math.PI * 0.5;
  baseRingOuter.position.y = 0.22;
  group.add(baseRingOuter);

  const baseRingInner = new THREE.Mesh(
    new THREE.TorusGeometry(1.88, 0.06, 8, 28),
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  baseRingInner.rotation.x = Math.PI * 0.5;
  baseRingInner.position.y = 0.28;
  group.add(baseRingInner);

  // 4. Unstable gathering starlight core visible during pre-fire windup
  const chargeCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.52, 14, 14),
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  chargeCore.position.y = 1.15;
  group.add(chargeCore);

  // 5. Crisp pre-fire beam warning line along the initial beam direction
  const aimLineGroup = new THREE.Group();
  aimLineGroup.position.y = 1.15;
  const aimLineMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const aimBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 23.0, 8, 1, true), aimLineMat);
  aimBeam.rotation.z = -Math.PI * 0.5;
  aimBeam.position.x = 11.5;
  aimLineGroup.add(aimBeam);

  // Ground laser warning strip underneath the aim line for instant floor readability
  const aimStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(23.0, 0.65),
    new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  aimStrip.rotation.x = -Math.PI * 0.5;
  aimStrip.position.set(11.5, -0.98, 0);
  aimLineGroup.add(aimStrip);
  group.add(aimLineGroup);

  const light = acquirePooledLight(0xfde047, 4.2, 13, 1.8);
  if (light) {
    light.position.set(x, floorY + 1.8, z);
    group.userData.pooledLight = light;
  }

  return {
    group,
    domeMat,
    latticeMesh,
    baseRingOuter,
    baseRingInner,
    chargeCore,
    aimLineGroup,
    aimLineMat,
    light,
  };
}

export function updateVaelorBeamShieldVfx(
  shield: VaelorBeamShieldVfx,
  dt: number,
  elapsed: number,
  chargeProgress: number,
  showAimLine: boolean,
  beamAngle: number,
  integrity = 1.0,
  hitFlash = 0.0,
) {
  shield.domeMat.uniforms.uTime.value = elapsed;
  shield.domeMat.uniforms.uCharge.value = chargeProgress;
  shield.domeMat.uniforms.uIntegrity.value = integrity;
  shield.domeMat.uniforms.uHitFlash.value = hitFlash;

  const spinBoost = 1.0 + (1.0 - integrity) * 1.4;
  shield.latticeMesh.rotation.y += dt * 1.45 * spinBoost;
  shield.latticeMesh.rotation.x += dt * 0.62 * spinBoost;
  shield.baseRingOuter.rotation.z += dt * 2.2 * spinBoost;
  shield.baseRingInner.rotation.z -= dt * 3.4 * spinBoost;

  const pulse = 1.0 + Math.sin(elapsed * (14.0 + (1.0 - integrity) * 14.0)) * 0.035 + hitFlash * 0.06;
  shield.latticeMesh.scale.setScalar(pulse);
  (shield.latticeMesh.material as THREE.MeshBasicMaterial).color.setHex(
    hitFlash > 0.1 ? 0xffffff : integrity < 0.35 ? 0xfb7185 : 0xfde047,
  );

  shield.chargeCore.visible = showAimLine;
  shield.aimLineGroup.visible = showAimLine;
  if (showAimLine) {
    const coreScale = 0.45 + chargeProgress * 1.15 + Math.sin(elapsed * 28.0) * 0.09;
    shield.chargeCore.scale.setScalar(coreScale);
    shield.aimLineGroup.rotation.y = -beamAngle;
    const flicker = 0.45 + chargeProgress * 0.5 + Math.sin(elapsed * 34.0) * 0.14;
    shield.aimLineMat.opacity = Math.min(0.95, flicker);
    const strip = shield.aimLineGroup.children[1] as THREE.Mesh;
    (strip.material as THREE.MeshBasicMaterial).opacity = 0.28 + chargeProgress * 0.42;
  }

  if (shield.light) {
    shield.light.intensity = 3.4 + chargeProgress * 2.6 + hitFlash * 3.2 + Math.sin(elapsed * 18.0) * 0.6;
  }
}

// =========================================================================
// 8D. VAELOR — STAGE 2 SKY-FALLING LIGHT BEAM BARRAGE
// =========================================================================
export interface VaelorSkyBeamVfx {
  ring: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
  beamGroup: THREE.Group;
  coreMesh: THREE.Mesh;
  outerMesh: THREE.Mesh;
  impactRing: THREE.Mesh;
  x: number;
  z: number;
  floorY: number;
  timer: number;
  duration: number;
  struck: boolean;
  fade: number;
  strikeAge: number;
}

export function createVaelorSkyBeamVfx(
  x: number,
  floorY: number,
  z: number,
  delay = 0.68,
): VaelorSkyBeamVfx {
  const ringMat = createTelegraphMaterial('eclipse', true);
  const ring = new THREE.Mesh(new THREE.CircleGeometry(2.45, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, floorY + 0.14, z);

  const beamGroup = new THREE.Group();
  beamGroup.position.set(x, floorY, z);
  beamGroup.visible = false;

  const H = 30.0;
  // Blazing white-gold inner celestial beam column dropping straight from the heavens
  const coreMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.58, H, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xfffde6,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  coreMesh.position.y = H * 0.5;

  // Radiant golden-violet plasma outer beam jacket
  const outerMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1.18, 1.52, H, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.64,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  outerMesh.position.y = H * 0.5;

  // Expanding golden impact ring where the sky beam strikes the arena stone
  const impactRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.15, 0.14, 8, 28),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  impactRing.rotation.x = Math.PI * 0.5;
  impactRing.position.y = 0.26;

  beamGroup.add(outerMesh, coreMesh, impactRing);

  return {
    ring,
    ringMat,
    beamGroup,
    coreMesh,
    outerMesh,
    impactRing,
    x,
    z,
    floorY,
    timer: delay,
    duration: delay,
    struck: false,
    fade: 0.58,
    strikeAge: 0,
  };
}

export function updateVaelorSkyBeamVfx(b: VaelorSkyBeamVfx, dt: number, elapsed: number) {
  if (!b.struck) {
    b.ringMat.uniforms.uTime.value = elapsed;
    b.ringMat.uniforms.uProgress.value = Math.min(1, Math.max(0, 1 - b.timer / Math.max(0.05, b.duration)));
    return;
  }

  b.strikeAge += dt;
  b.fade = Math.max(0, b.fade - dt);
  const alpha = Math.min(1, b.fade / 0.44);

  // Rapid downward slam from sky (0 -> 0.11s) then crisp radiant flare & dissolve
  const dropT = Math.min(1, b.strikeAge / 0.11);
  const startY = (1 - dropT) * 26.0;
  b.beamGroup.position.y = b.floorY + startY;
  const widthScale = 0.72 + Math.sin(dropT * Math.PI * 0.5) * 0.48 * alpha;
  b.coreMesh.scale.set(widthScale, 1, widthScale);
  b.outerMesh.scale.set(widthScale * 1.08, 1, widthScale * 1.08);
  b.outerMesh.rotation.y += dt * 7.5;

  (b.coreMesh.material as THREE.MeshBasicMaterial).opacity = alpha * 0.96;
  (b.outerMesh.material as THREE.MeshBasicMaterial).opacity = alpha * 0.62;

  b.impactRing.position.y = 0.26 - startY;
  b.impactRing.visible = dropT > 0.75;
  b.impactRing.scale.setScalar(1.0 + b.strikeAge * 3.8);
  (b.impactRing.material as THREE.MeshBasicMaterial).opacity = alpha * 0.9;
}

// =========================================================================
// 8E. VAELOR — STAGE 3 ELEVATED CELESTIAL ECLIPSE ENERGY ORB & CATACLYSM
// =========================================================================
export interface VaelorGiantBeamVfx {
  group: THREE.Group;
  lanceGroup: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  plasmaMat: THREE.ShaderMaterial;
  haloRings: THREE.Mesh[];
  cometTail: THREE.Mesh;
  tetherMesh: THREE.Mesh;
  blastGroup: THREE.Group;
  blastDome: THREE.Mesh;
  blastRingA: THREE.Mesh;
  blastRingB: THREE.Mesh;
  light: THREE.PointLight | null;
  blastAge: number;
  detonated: boolean;
}

export function createVaelorGiantBeamVfx(x: number, y: number, z: number): VaelorGiantBeamVfx {
  const group = new THREE.Group();

  // 1. Elevated Celestial Eclipse Energy Orb (floats HIGH above Vaelor's raised hands!)
  const lanceGroup = new THREE.Group();
  lanceGroup.position.set(x, y, z);

  // Blazing white-gold inner core star
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfffef2,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const coreSphere = new THREE.Mesh(new THREE.SphereGeometry(1.12, 22, 18), coreMat);
  lanceGroup.add(coreSphere);

  // Swirling turbulent violet-gold-crimson Eclipse Solar Plasma shell
  const plasmaMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      ${GLSL_NOISE_HELPERS}
      void main() {
        vec3 viewDir = normalize(-vViewPos);
        float ndv = abs(dot(normalize(vNormal), viewDir));
        float fresnel = pow(1.0 - ndv, 1.65);

        float swirlA = fbm(vec2(vUv.x * 7.0 + uTime * 1.4, vUv.y * 5.0 - uTime * 2.1));
        float swirlB = fbm(vec2(vUv.x * 11.0 - uTime * 1.8, vUv.y * 8.0 + uTime * 1.5));
        float plasma = clamp(swirlA * 0.65 + swirlB * 0.55, 0.0, 1.0);

        vec3 deepViolet = vec3(0.42, 0.08, 0.85);
        vec3 crimsonArc = vec3(1.0, 0.2, 0.36);
        vec3 solarGold = vec3(1.0, 0.9, 0.44);

        vec3 col = mix(deepViolet, crimsonArc, smoothstep(0.28, 0.72, plasma));
        col = mix(col, solarGold, clamp(fresnel * 1.15 + smoothstep(0.62, 0.95, plasma) * 0.7, 0.0, 1.0));
        float alpha = clamp((0.42 + plasma * 0.42 + fresnel * 0.52) * uIntensity, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const plasmaSphere = new THREE.Mesh(new THREE.SphereGeometry(1.86, 26, 20), plasmaMat);
  lanceGroup.add(plasmaSphere);

  // Soft outer solar corona aura
  const coronaSphere = new THREE.Mesh(
    new THREE.SphereGeometry(2.38, 20, 16),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.24,
      side: THREE.BackSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  lanceGroup.add(coronaSphere);

  // 3 Tilted Gyroscopic Eclipse Astrolabe Rings orbiting the energy orb
  const haloRings: THREE.Mesh[] = [];
  const ringConfigs = [
    { r: 2.55, tube: 0.075, color: 0xfde047, rx: Math.PI * 0.36, ry: 0.2 },
    { r: 2.95, tube: 0.06, color: 0xe879f9, rx: -Math.PI * 0.28, ry: Math.PI * 0.45 },
    { r: 3.35, tube: 0.055, color: 0xff3b5c, rx: Math.PI * 0.62, ry: -Math.PI * 0.32 },
  ];
  for (let i = 0; i < ringConfigs.length; i++) {
    const cfg = ringConfigs[i];
    const rm = new THREE.Mesh(
      new THREE.TorusGeometry(cfg.r, cfg.tube, 8, 36),
      new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    rm.rotation.set(cfg.rx, cfg.ry, 0);
    lanceGroup.add(rm);
    haloRings.push(rm);
  }

  // Blazing meteoric comet tail (hidden while summoning, ignites trailing behind -Z when hurled!)
  const cometGeo = new THREE.ConeGeometry(1.85, 11.5, 16, 1, true);
  cometGeo.rotateX(Math.PI * 0.5);
  cometGeo.translate(0, 0, -6.2);
  const cometTail = new THREE.Mesh(
    cometGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  cometTail.visible = false;
  lanceGroup.add(cometTail);
  group.add(lanceGroup);

  // Slender vertical energy tether connecting Vaelor's outstretched hands UP to the elevated orb (never obscures body!)
  const tetherGeo = new THREE.CylinderGeometry(0.11, 0.28, 1.0, 10, 1, true);
  tetherGeo.translate(0, 0.5, 0);
  const tetherMesh = new THREE.Mesh(
    tetherGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  tetherMesh.visible = false;
  group.add(tetherMesh);

  // 2. Full-Ring Cataclysm Blast Dome + Dual Arena-Wide Shockwave Rings (hidden until impact!)
  const blastGroup = new THREE.Group();
  blastGroup.visible = false;

  const blastDome = new THREE.Mesh(
    new THREE.SphereGeometry(1.0, 24, 18),
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  const blastRingA = new THREE.Mesh(
    new THREE.TorusGeometry(1.0, 0.14, 10, 44),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  blastRingA.rotation.x = Math.PI * 0.5;
  blastRingA.position.y = 0.55;

  const blastRingB = new THREE.Mesh(
    new THREE.TorusGeometry(1.0, 0.22, 10, 44),
    new THREE.MeshBasicMaterial({
      color: 0xff2a4a,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  blastRingB.rotation.x = Math.PI * 0.5;
  blastRingB.position.y = 1.25;

  blastGroup.add(blastDome, blastRingA, blastRingB);
  group.add(blastGroup);

  const light = acquirePooledLight(0xfde047, 7.0, 32, 1.4);
  if (light) {
    light.position.set(x, y, z);
    group.userData.pooledLight = light;
  }

  return {
    group,
    lanceGroup,
    coreMat,
    plasmaMat,
    haloRings,
    cometTail,
    tetherMesh,
    blastGroup,
    blastDome,
    blastRingA,
    blastRingB,
    light,
    blastAge: 0,
    detonated: false,
  };
}

export function updateVaelorGiantBeamVfx(
  gb: VaelorGiantBeamVfx,
  dt: number,
  elapsed: number,
  chargeScale: number,
  isThrown = false,
  tetherStartY = 0,
) {
  if (!gb.detonated) {
    gb.plasmaMat.uniforms.uTime.value = elapsed;
    gb.plasmaMat.uniforms.uIntensity.value = Math.min(1.2, 0.72 + chargeScale * 0.42);
    const pulse = 1.0 + Math.sin(elapsed * 20.0) * 0.045;
    gb.lanceGroup.scale.setScalar(chargeScale * pulse);

    // Spin the 3 astrolabe rings around distinct tilted axes for hypnotic celestial depth
    gb.haloRings[0].rotation.z += dt * 4.8;
    gb.haloRings[0].rotation.x += dt * 1.1;
    gb.haloRings[1].rotation.z -= dt * 6.2;
    gb.haloRings[1].rotation.y += dt * 1.8;
    gb.haloRings[2].rotation.z += dt * 5.4;
    gb.haloRings[2].rotation.x -= dt * 1.4;

    gb.cometTail.visible = isThrown;
    if (isThrown) {
      gb.cometTail.rotation.z += dt * 14.0;
      (gb.cometTail.material as THREE.MeshBasicMaterial).opacity = 0.58 + Math.sin(elapsed * 32.0) * 0.14;
    }

    // Slender energy stream rising from Vaelor's outstretched hands up to the elevated orb while summoning
    const orbBottomY = gb.lanceGroup.position.y - 1.65 * chargeScale;
    const tetherHeight = orbBottomY - tetherStartY;
    if (!isThrown && tetherStartY > 0 && tetherHeight > 0.35) {
      gb.tetherMesh.visible = true;
      gb.tetherMesh.position.set(gb.lanceGroup.position.x, tetherStartY, gb.lanceGroup.position.z);
      const w = 0.55 + chargeScale * 0.45 + Math.sin(elapsed * 28.0) * 0.12;
      gb.tetherMesh.scale.set(w, tetherHeight, w);
      gb.tetherMesh.rotation.y += dt * 6.0;
      (gb.tetherMesh.material as THREE.MeshBasicMaterial).opacity = 0.32 + chargeScale * 0.24;
    } else {
      gb.tetherMesh.visible = false;
    }

    if (gb.light) {
      gb.light.position.copy(gb.lanceGroup.position);
      gb.light.intensity = 4.8 + chargeScale * 5.2;
    }
    return;
  }

  gb.tetherMesh.visible = false;
  gb.cometTail.visible = false;
  gb.blastAge += dt;
  const t = Math.min(1, gb.blastAge / 1.55);
  const expand = 1.0 - Math.pow(1.0 - t, 3.0);
  const fade = Math.max(0, 1.0 - Math.max(0, (t - 0.35) / 0.65));

  const domeRadius = 2.0 + expand * 26.5;
  gb.blastDome.scale.set(domeRadius, domeRadius * 0.72, domeRadius);
  (gb.blastDome.material as THREE.MeshBasicMaterial).opacity = fade * 0.58;

  const ringARad = 2.5 + expand * 27.5;
  gb.blastRingA.scale.set(ringARad, ringARad, 1.0 + expand * 2.4);
  (gb.blastRingA.material as THREE.MeshBasicMaterial).opacity = fade * 0.94;

  const ringBRad = 1.5 + expand * 24.0;
  gb.blastRingB.scale.set(ringBRad, ringBRad, 1.0 + expand * 3.0);
  (gb.blastRingB.material as THREE.MeshBasicMaterial).opacity = fade * 0.85;

  if (gb.light) {
    gb.light.position.copy(gb.blastGroup.position);
    gb.light.position.y += 3.5;
    gb.light.intensity = fade * 12.0;
  }
}

// =========================================================================
// 8C. VAELOR — RED ELECTRIC SHOCK OVERLOAD ARCS (STUN STATE)
// =========================================================================
export interface VaelorRedShockVfx {
  group: THREE.Group;
  outerArcs: THREE.LineSegments;
  coreArcs: THREE.LineSegments;
  overloadRingA: THREE.Mesh;
  overloadRingB: THREE.Mesh;
  light: THREE.PointLight | null;
  arcRebuildTimer: number;
  sparkTimer: number;
  sfxTimer: number;
}

const SHOCK_BOLT_COUNT = 8;
const SHOCK_BOLT_SEGS = 7;

function writeRandomRedShockArcs(outerPos: Float32Array, corePos: Float32Array) {
  let ptr = 0;
  for (let b = 0; b < SHOCK_BOLT_COUNT; b++) {
    const a0 = Math.random() * Math.PI * 2;
    const y0 = -0.75 + Math.random() * 2.4;
    const r0 = 0.52 + Math.random() * 0.55;

    const a1 = a0 + (Math.random() - 0.5) * 2.4;
    const y1 = -0.6 + Math.random() * 2.65;
    const r1 = 0.6 + Math.random() * 0.72;

    let prevX = Math.cos(a0) * r0;
    let prevY = y0;
    let prevZ = Math.sin(a0) * r0;

    for (let s = 1; s <= SHOCK_BOLT_SEGS; s++) {
      const t = s / SHOCK_BOLT_SEGS;
      const a = a0 + (a1 - a0) * t;
      const r = r0 + (r1 - r0) * t + (s < SHOCK_BOLT_SEGS ? (Math.random() - 0.5) * 0.42 : 0);
      const nx = Math.cos(a) * r + (s < SHOCK_BOLT_SEGS ? (Math.random() - 0.5) * 0.24 : 0);
      const ny = y0 + (y1 - y0) * t + (s < SHOCK_BOLT_SEGS ? (Math.random() - 0.5) * 0.28 : 0);
      const nz = Math.sin(a) * r + (s < SHOCK_BOLT_SEGS ? (Math.random() - 0.5) * 0.24 : 0);

      outerPos[ptr] = prevX;
      outerPos[ptr + 1] = prevY;
      outerPos[ptr + 2] = prevZ;
      outerPos[ptr + 3] = nx;
      outerPos[ptr + 4] = ny;
      outerPos[ptr + 5] = nz;

      // Slightly tighter secondary jagged filament for blazing red-white core brilliance
      corePos[ptr] = prevX * 0.96;
      corePos[ptr + 1] = prevY + 0.02;
      corePos[ptr + 2] = prevZ * 0.96;
      corePos[ptr + 3] = nx * 0.96;
      corePos[ptr + 4] = ny - 0.02;
      corePos[ptr + 5] = nz * 0.96;

      ptr += 6;
      prevX = nx;
      prevY = ny;
      prevZ = nz;
    }
  }
}

export function createVaelorRedShockVfx(x: number, y: number, z: number): VaelorRedShockVfx {
  const group = new THREE.Group();
  group.position.set(x, y, z);

  const vertCount = SHOCK_BOLT_COUNT * SHOCK_BOLT_SEGS * 2;
  const outerPos = new Float32Array(vertCount * 3);
  const corePos = new Float32Array(vertCount * 3);
  writeRandomRedShockArcs(outerPos, corePos);

  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.BufferAttribute(outerPos, 3));
  const outerArcs = new THREE.LineSegments(
    outerGeo,
    new THREE.LineBasicMaterial({
      color: 0xff1e2d,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  const coreGeo = new THREE.BufferGeometry();
  coreGeo.setAttribute('position', new THREE.BufferAttribute(corePos, 3));
  const coreArcs = new THREE.LineSegments(
    coreGeo,
    new THREE.LineBasicMaterial({
      color: 0xff9aa2,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  const overloadRingA = new THREE.Mesh(
    new THREE.TorusGeometry(1.38, 0.05, 6, 26),
    new THREE.MeshBasicMaterial({
      color: 0xff1e2d,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  overloadRingA.position.y = 0.65;

  const overloadRingB = new THREE.Mesh(
    new THREE.TorusGeometry(1.08, 0.04, 6, 22),
    new THREE.MeshBasicMaterial({
      color: 0xff5a67,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  overloadRingB.position.y = 0.95;
  overloadRingB.rotation.x = Math.PI * 0.42;

  group.add(outerArcs, coreArcs, overloadRingA, overloadRingB);

  const light = acquirePooledLight(0xff1e2d, 5.5, 13, 1.8);
  if (light) {
    light.position.set(x, y + 0.8, z);
    group.userData.pooledLight = light;
  }

  return {
    group,
    outerArcs,
    coreArcs,
    overloadRingA,
    overloadRingB,
    light,
    arcRebuildTimer: 0,
    sparkTimer: 0,
    sfxTimer: 0.28,
  };
}

export function updateVaelorRedShockVfx(
  shock: VaelorRedShockVfx,
  x: number,
  y: number,
  z: number,
  dt: number,
  elapsed: number,
) {
  shock.group.position.set(x, y, z);
  shock.arcRebuildTimer -= dt;
  if (shock.arcRebuildTimer <= 0) {
    shock.arcRebuildTimer = 0.055;
    const outerAttr = shock.outerArcs.geometry.attributes.position as THREE.BufferAttribute;
    const coreAttr = shock.coreArcs.geometry.attributes.position as THREE.BufferAttribute;
    writeRandomRedShockArcs(outerAttr.array as Float32Array, coreAttr.array as Float32Array);
    outerAttr.needsUpdate = true;
    coreAttr.needsUpdate = true;
  }

  shock.overloadRingA.rotation.x = Math.PI * 0.5 + Math.sin(elapsed * 18.0) * 0.35;
  shock.overloadRingA.rotation.y += dt * 7.5;
  shock.overloadRingB.rotation.y -= dt * 9.2;
  shock.overloadRingB.rotation.z = Math.cos(elapsed * 15.0) * 0.48;

  const flicker = 0.72 + Math.sin(elapsed * 46.0) * 0.28;
  (shock.overloadRingA.material as THREE.MeshBasicMaterial).opacity = 0.68 * flicker;
  (shock.overloadRingB.material as THREE.MeshBasicMaterial).opacity = 0.64 * flicker;

  if (shock.light) {
    shock.light.position.set(x, y + 0.85, z);
    shock.light.intensity = 3.2 + flicker * 3.8;
  }
}

// =========================================================================
// 9. VAELOR — REALISTIC FLAMING ECLIPSE METEOR & ASTRAL RETICLE
// =========================================================================
export interface EclipseMeteorVfx {
  group: THREE.Group;
  rockMesh: THREE.Mesh;
  haloRing: THREE.Mesh;
  tailMat: THREE.ShaderMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
  x: number;
  z: number;
  y: number;
  startY: number;
  floorY: number;
}

export function createEclipseMeteorVfx(tx: number, floorY: number, tz: number): EclipseMeteorVfx {
  const startY = floorY + 28;

  // 1. Animated Astral Target Reticle on Eclipse Peak floor
  const ringGeo = new THREE.CircleGeometry(2.85, 32);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMat = createTelegraphMaterial('eclipse', true);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(tx, floorY + 0.14, tz);

  // 2. Sculpted Multi-Part Flaming Meteor Group
  const group = new THREE.Group();
  group.position.set(tx, startY, tz);

  // 2a. Craggy fractured obsidian-amethyst meteoroid rock (displaced vertices)
  const rockGeo = new THREE.IcosahedronGeometry(1.18, 1);
  const posAttr = rockGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const jag = 0.84 + 0.32 * Math.abs(Math.sin(vx * 3.7 + vy * 5.1 + vz * 2.9));
    posAttr.setXYZ(i, vx * jag, vy * jag, vz * jag);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x1e0e34,
    emissive: 0xc026d3,
    emissiveIntensity: 0.95,
    roughness: 0.52,
    metalness: 0.35,
    flatShading: true,
  });
  const rockMesh = new THREE.Mesh(rockGeo, rockMat);
  group.add(rockMesh);

  // 2b. Glowing plasma shell hugging the meteor belly
  const shellMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.36, 14, 12),
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(shellMesh);

  // 2c. Blazing atmospheric re-entry fire-cone trailing upward behind the falling meteor!
  const tailGeo = new THREE.ConeGeometry(1.65, 7.6, 18, 4, true);
  tailGeo.translate(0, 3.8, 0);
  const tailMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${GLSL_NOISE_HELPERS}
      void main() {
        float flame = fbm(vec2(vUv.x * 5.0, vUv.y * 4.0 - uTime * 11.0));
        float fade = (1.0 - smoothstep(0.12, 1.0, vUv.y));
        vec3 hotGold = vec3(1.0, 0.92, 0.55);
        vec3 violetFire = vec3(0.86, 0.28, 1.0);
        vec3 deepVoid = vec3(0.32, 0.06, 0.58);
        vec3 col = mix(deepVoid, violetFire, clamp(flame * 0.9 + fade * 0.35, 0.0, 1.0));
        col = mix(col, hotGold, smoothstep(0.55, 0.92, fade * 0.8 + flame * 0.45));
        gl_FragColor = vec4(col, clamp(fade * (0.45 + flame * 0.65), 0.0, 0.92));
      }
    `,
  });
  group.add(new THREE.Mesh(tailGeo, tailMat));

  // 2d. Tilted Golden Eclipse Ring spinning around the falling meteor
  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.68, 0.065, 8, 28),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  haloRing.rotation.x = Math.PI * 0.42;
  group.add(haloRing);

  return {
    group,
    rockMesh,
    haloRing,
    tailMat,
    ring,
    ringMat,
    x: tx,
    z: tz,
    y: startY,
    startY,
    floorY,
  };
}

export function updateEclipseMeteorVfx(m: EclipseMeteorVfx, dt: number, elapsed: number) {
  m.y -= 30.0 * dt;
  m.group.position.y = m.y;
  m.rockMesh.rotation.x += dt * 4.5;
  m.rockMesh.rotation.z += dt * 3.4;
  m.haloRing.rotation.z += dt * 6.5;
  m.tailMat.uniforms.uTime.value = elapsed;

  const progress = clamp((m.startY - m.y) / Math.max(1, m.startY - (m.floorY + 0.6)), 0, 1);
  m.ringMat.uniforms.uTime.value = elapsed;
  m.ringMat.uniforms.uProgress.value = progress;
}

// =========================================================================
// 10. VAELOR — ECLIPSE VOID LIGHT PILLAR (CONVERGENCE ERUPTION)
// =========================================================================
export interface EclipsePillarVfx {
  ring: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
  pillar: THREE.Group;
  outerMat: THREE.ShaderMaterial;
  coreMat: THREE.ShaderMaterial;
  ringA: THREE.Mesh;
  ringB: THREE.Mesh;
  shards: THREE.Group;
  light: THREE.PointLight | null;
  x: number;
  z: number;
  floorY: number;
  timer: number;
  maxTimer: number;
  erupted: boolean;
  eruptAge: number;
  fade: number;
  maxFade: number;
}

export function createEclipsePillarVfx(tx: number, floorY: number, tz: number, delay = 0.85): EclipsePillarVfx {
  const ringGeo = new THREE.CircleGeometry(2.65, 32);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMat = createTelegraphMaterial('eclipse', true);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(tx, floorY + 0.12, tz);

  const pillar = new THREE.Group();
  pillar.position.set(tx, floorY, tz);
  pillar.visible = false;

  // 1. Outer volumetric violet-gold astral beam pillar
  const outerGeo = new THREE.CylinderGeometry(1.55, 2.2, 13.0, 22, 4, true);
  outerGeo.translate(0, 6.5, 0);
  const outerMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      ${GLSL_NOISE_HELPERS}
      void main() {
        vec3 viewDir = normalize(-vViewPos);
        float fresnel = pow(1.0 - abs(dot(viewDir, normalize(vNormal))), 1.45);
        float n = fbm(vec2(vUv.x * 6.0 + vUv.y * 1.2, vUv.y * 5.0 - uTime * 6.5));
        float topFade = 1.0 - smoothstep(0.70, 1.0, vUv.y);
        vec3 deepViolet = vec3(0.42, 0.08, 0.85);
        vec3 radiantMagenta = vec3(0.92, 0.42, 1.0);
        vec3 eclipseGold = vec3(1.0, 0.90, 0.42);
        vec3 col = mix(deepViolet, radiantMagenta, n);
        col = mix(col, eclipseGold, clamp(fresnel * 0.78 + n * 0.25, 0.0, 1.0));
        float alpha = clamp((0.35 + n * 0.45 + fresnel * 0.65) * topFade * uOpacity, 0.0, 0.94);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  pillar.add(new THREE.Mesh(outerGeo, outerMat));

  // 2. Blinding starlight core laser
  const coreGeo = new THREE.CylinderGeometry(0.42, 0.72, 12.6, 16, 1, true);
  coreGeo.translate(0, 6.3, 0);
  const coreMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float pulse = 0.82 + 0.18 * sin(vUv.y * 22.0 - uTime * 24.0);
        float topFade = 1.0 - smoothstep(0.65, 1.0, vUv.y);
        vec3 col = mix(vec3(0.95, 0.75, 1.0), vec3(1.0, 0.98, 0.82), pulse);
        gl_FragColor = vec4(col, 0.92 * topFade * uOpacity);
      }
    `,
  });
  pillar.add(new THREE.Mesh(coreGeo, coreMat));

  // 3. Levitating obsidian-gold crystal monolith shards orbiting the base
  const shards = new THREE.Group();
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0x221038,
    emissive: 0xa855f7,
    emissiveIntensity: 0.75,
    roughness: 0.28,
    metalness: 0.65,
    flatShading: true,
    transparent: true,
    opacity: 1.0,
  });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const sh = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), shardMat);
    sh.scale.set(0.65, 2.2, 0.65);
    sh.position.set(Math.cos(a) * 1.72, 1.2 + (i % 2) * 0.65, Math.sin(a) * 1.72);
    shards.add(sh);
  }
  pillar.add(shards);

  // 4. Ascending gold-violet eclipse corona rings
  const ringA = new THREE.Mesh(
    new THREE.TorusGeometry(2.05, 0.09, 8, 28),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  ringA.rotation.x = Math.PI * 0.5;
  const ringB = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.075, 8, 26),
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  ringB.rotation.x = Math.PI * 0.5;
  pillar.add(ringA, ringB);

  const light = acquirePooledLight(0xc084fc, 0, 14, 1.8);
  if (light) {
    light.position.set(tx, floorY + 3.0, tz);
    pillar.userData.pooledLight = light;
  }

  return {
    ring,
    ringMat,
    pillar,
    outerMat,
    coreMat,
    ringA,
    ringB,
    shards,
    light,
    x: tx,
    z: tz,
    floorY,
    timer: delay,
    maxTimer: delay,
    erupted: false,
    eruptAge: 0,
    fade: 0.52,
    maxFade: 0.52,
  };
}

export function updateEclipsePillarVfx(g: EclipsePillarVfx, dt: number, elapsed: number) {
  if (!g.erupted) {
    g.ringMat.uniforms.uTime.value = elapsed;
    g.ringMat.uniforms.uProgress.value = clamp(1.0 - g.timer / g.maxTimer, 0, 1);
    return;
  }
  g.eruptAge += dt;
  g.fade -= dt;

  const punch = clamp(g.eruptAge / 0.13, 0, 1);
  const easePunch = 1.0 - Math.pow(1.0 - punch, 3.0);
  const fadeAlpha = clamp(g.fade / g.maxFade, 0, 1);

  g.pillar.scale.set(0.7 + easePunch * 0.35, 0.12 + easePunch * 0.94, 0.7 + easePunch * 0.35);
  g.outerMat.uniforms.uTime.value = elapsed;
  g.outerMat.uniforms.uOpacity.value = fadeAlpha;
  g.coreMat.uniforms.uTime.value = elapsed;
  g.coreMat.uniforms.uOpacity.value = fadeAlpha;

  g.shards.rotation.y += dt * 4.5;
  g.shards.position.y = g.eruptAge * 3.8;
  const firstShard = g.shards.children[0] as THREE.Mesh | undefined;
  if (firstShard) {
    (firstShard.material as THREE.MeshStandardMaterial).opacity = fadeAlpha;
  }

  g.ringA.position.y = 0.6 + g.eruptAge * 12.0;
  g.ringA.scale.setScalar(1.0 + g.eruptAge * 1.15);
  (g.ringA.material as THREE.MeshBasicMaterial).opacity = fadeAlpha * 0.88;

  g.ringB.position.y = 1.8 + g.eruptAge * 14.5;
  g.ringB.scale.setScalar(0.85 + g.eruptAge * 0.95);
  (g.ringB.material as THREE.MeshBasicMaterial).opacity = fadeAlpha * 0.82;

  if (g.light) {
    g.light.position.set(g.x, g.floorY + 3.0, g.z);
    g.light.intensity = fadeAlpha * 5.0;
  }
}

/**
 * Compiles all custom boss attack GLSL shaders once during initial load so the
 * very first boss attack in combat runs at steady 60fps with zero compile hitch.
 */
export function prewarmBossAttackShaders(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): void {
  const warmGroup = new THREE.Group();
  warmGroup.position.set(0, -120, 0);

  const teleMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    createTelegraphMaterial('crimson', false),
  );
  const ember = createEmberPillarVfx(0, 0, 0, 1);
  ember.group.visible = true;
  const sw = createShockwaveVfx(0, 0, 0, 'crimson');
  const spear = createHydroSpearVfx(new THREE.Vector3(), new THREE.Vector3(0, 0, 1));
  const geyser = createWaterGeyserVfx(0, 0, 0, 1);
  geyser.pillar.visible = true;
  const tidal = createTidalRingVfx(0, 0, 0);
  const vortex = createWaterVortexVfx(0, 0, 0);
  const beam = createEclipseBeamVfx(0, 0, 0);
  const beamShield = createVaelorBeamShieldVfx(0, 0, 0);
  const redShock = createVaelorRedShockVfx(0, 0, 0);
  const skyBeam = createVaelorSkyBeamVfx(0, 0, 0, 0.5);
  skyBeam.beamGroup.visible = true;
  const giantBeam = createVaelorGiantBeamVfx(0, 0, 0);
  giantBeam.blastGroup.visible = true;
  const meteor = createEclipseMeteorVfx(0, 0, 0);
  const eclipsePil = createEclipsePillarVfx(0, 0, 0, 1);
  eclipsePil.pillar.visible = true;

  warmGroup.add(
    teleMesh,
    ember.group,
    sw.group,
    spear.group,
    geyser.ring,
    geyser.pillar,
    tidal.group,
    vortex.group,
    beam.group,
    beamShield.group,
    redShock.group,
    skyBeam.ring,
    skyBeam.beamGroup,
    giantBeam.group,
    meteor.group,
    meteor.ring,
    eclipsePil.ring,
    eclipsePil.pillar,
  );
  warmGroup.traverse((obj) => {
    obj.frustumCulled = false;
  });

  scene.add(warmGroup);
  renderer.compile(scene, camera);
  scene.remove(warmGroup);
  disposeObject3D(warmGroup);
}
