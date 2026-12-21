import * as THREE from 'three';

export interface CombatFXSystem {
  setSize: (w: number, h: number, dpr: number) => void;
  triggerDash: (
    playerPos: THREE.Vector3,
    playerYaw: number,
    dashDir: THREE.Vector3,
    playerBody: THREE.Object3D,
  ) => void;
  triggerPerfectDodge: (
    playerPos: THREE.Vector3,
    playerYaw: number,
    playerBody: THREE.Object3D,
  ) => void;
  triggerImpactPulse: (
    strength: number,
    worldPos?: THREE.Vector3,
    colorHex?: number,
    spawnRing?: boolean,
  ) => void;
  triggerCounterFlash: (
    playerPos: THREE.Vector3,
    playerYaw: number,
    playerBody: THREE.Object3D,
    isHeavy?: boolean,
  ) => void;
  update: (
    rawDt: number,
    playerPos: THREE.Vector3,
    playerYaw: number,
    dashTimer: number,
    dashDuration: number,
    perfectDodgeSlowMo: number,
    playerBody: THREE.Object3D,
  ) => void;
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    playerFocusPos: THREE.Vector3,
  ) => void;
  reset: () => void;
  dispose: () => void;
}

const POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Mobile-friendly single-pass 4-tap radial motion blur + chromatic aberration
// + slow-mo cool cinema grade + procedural anime radial speed lines.
// Only executed when combat FX intensity > 0.002 (zero cost during normal exploration).
const POST_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform vec2 uCenter;
  uniform float uBlur;
  uniform float uChroma;
  uniform float uSlowMo;
  uniform float uSpeedLines;
  uniform float uFlash;
  uniform vec3 uFlashColor;
  uniform float uTime;

  varying vec2 vUv;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  void main() {
    vec2 dir = vUv - uCenter;
    float dist = length(dir);
    float edgeMask = smoothstep(0.12, 0.76, dist);

    // 4-tap radial motion blur anchored on player focal point so center stays crisp.
    // Samples already-tonemapped sRGB framebuffer bytes directly -> zero color/light shift.
    vec3 col;
    float blurAmt = uBlur * edgeMask;
    if (blurAmt > 0.0003 || uChroma > 0.0001) {
      vec2 stepDir = dir * blurAmt;
      vec2 chromaOff = dir * uChroma * edgeMask;

      // Tap 0 (sharpest, with directional RGB chromatic split)
      float r0 = texture2D(tDiffuse, clamp(vUv - chromaOff, 0.001, 0.999)).r;
      float g0 = texture2D(tDiffuse, clamp(vUv, 0.001, 0.999)).g;
      float b0 = texture2D(tDiffuse, clamp(vUv + chromaOff, 0.001, 0.999)).b;
      col = vec3(r0, g0, b0) * 0.36;

      // Taps 1..3 (radial motion streak pulling outward from focal center)
      col += texture2D(tDiffuse, clamp(vUv - stepDir * 0.33, 0.001, 0.999)).rgb * 0.26;
      col += texture2D(tDiffuse, clamp(vUv - stepDir * 0.66, 0.001, 0.999)).rgb * 0.22;
      col += texture2D(tDiffuse, clamp(vUv - stepDir * 1.00, 0.001, 0.999)).rgb * 0.16;
    } else {
      col = texture2D(tDiffuse, vUv).rgb;
    }

    // Time-dilation cool cinema color grade (smoothly blends in & out with uSlowMo)
    if (uSlowMo > 0.001) {
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float desat = uSlowMo * 0.30 * mix(0.38, 1.0, edgeMask);
      col = mix(col, vec3(lum) * vec3(0.88, 0.97, 1.10), desat);
      // Soft focus vignette framing Kael in the center
      float vig = smoothstep(0.34, 0.94, dist) * uSlowMo;
      col = mix(col, col * vec3(0.62, 0.78, 0.98), vig * 0.38);
    }

    // Procedural anime radial speed lines around viewport perimeter
    if (uSpeedLines > 0.002) {
      float angle = atan(dir.y, dir.x);
      float sector = floor((angle + 3.14159265) * 14.0);
      float flicker = floor(uTime * 18.0);
      float h1 = hash11(sector + flicker * 7.13);
      float h2 = hash11(sector * 2.31 + flicker * 3.71);
      float spike = smoothstep(0.76, 0.985, h1);
      float radialStart = mix(0.48, 0.68, h2);
      float lineMask = smoothstep(radialStart, 0.94, dist) * spike;
      vec3 lineColor = mix(vec3(0.68, 0.92, 1.0), vec3(1.0, 0.97, 0.80), smoothstep(0.55, 1.0, uSlowMo));
      col += lineColor * lineMask * uSpeedLines * 0.34;
    }

    // Gentle soft glow wash on perfect dodge launch / counter impact (never harsh blink)
    if (uFlash > 0.001) {
      col = mix(col, col + uFlashColor * 0.42, clamp(uFlash * (0.35 + 0.45 * (1.0 - edgeMask)), 0.0, 0.55));
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Fresnel silhouette shader for Kael's glowing anime ghost afterimages
const GHOST_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const GHOST_FRAG = /* glsl */ `
  precision mediump float;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec3 n = normalize(vNormalView);
    vec3 v = normalize(vViewPos);
    float ndv = abs(dot(n, v));
    float fresnel = pow(max(1.0 - ndv, 0.0001), 2.1);
    float alpha = (0.14 + fresnel * 0.86) * uOpacity;
    vec3 col = mix(uColor * 0.72, uColor * 1.45 + vec3(0.28), fresnel);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Shockwave ring shader for perfect dodge / counter ground burst
const RING_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAG = /* glsl */ `
  precision mediump float;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uProgress;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float radius = mix(0.18, 0.94, uProgress);
    float width = mix(0.16, 0.045, uProgress);
    float ring = smoothstep(radius - width, radius, r) * (1.0 - smoothstep(radius, radius + width * 0.65, r));
    float innerGlow = (1.0 - smoothstep(0.0, radius, r)) * (1.0 - uProgress) * 0.24;
    vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), smoothstep(0.5, 1.0, ring));
    float alpha = (ring + innerGlow) * uOpacity;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

interface PosePair {
  src: THREE.Object3D;
  dst: THREE.Object3D;
}

interface GhostSlot {
  group: THREE.Group;
  mat: THREE.ShaderMaterial;
  pairs: PosePair[];
  active: boolean;
  age: number;
  duration: number;
  baseOpacity: number;
}

interface ShockRingSlot {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  duration: number;
  maxScale: number;
}

interface WindStreakSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  active: boolean;
  age: number;
  duration: number;
}

const GHOST_POOL_SIZE = 5;
const RING_POOL_SIZE = 4;
const WIND_POOL_SIZE = 10;

const _proj = new THREE.Vector3();
const _rightTmp = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _lookTarget = new THREE.Vector3();

function cloneGhostHierarchy(
  src: THREE.Object3D,
  sharedMat: THREE.ShaderMaterial,
  pairs: PosePair[],
): THREE.Object3D | null {
  if ((src as THREE.Mesh).isMesh) {
    const srcMesh = src as THREE.Mesh;
    const geom = srcMesh.geometry;
    if (!geom.boundingSphere) geom.computeBoundingSphere();
    const maxScale = Math.max(
      Math.abs(srcMesh.scale.x),
      Math.abs(srcMesh.scale.y),
      Math.abs(srcMesh.scale.z),
    );
    const radius = (geom.boundingSphere?.radius ?? 0.2) * maxScale;
    // Skip tiny micro-accents (rivets, eye highlights, buckle trims) invisible inside additive Fresnel ghosts.
    if (radius < 0.068) return null;

    const clone = new THREE.Mesh(geom, sharedMat);
    clone.position.copy(srcMesh.position);
    clone.rotation.copy(srcMesh.rotation);
    clone.scale.copy(srcMesh.scale);
    clone.castShadow = false;
    clone.receiveShadow = false;
    clone.renderOrder = 4;
    pairs.push({ src: srcMesh, dst: clone });
    return clone;
  }

  const group = new THREE.Group();
  group.position.copy(src.position);
  group.rotation.copy(src.rotation);
  group.scale.copy(src.scale);
  for (let i = 0; i < src.children.length; i++) {
    const childClone = cloneGhostHierarchy(src.children[i], sharedMat, pairs);
    if (childClone) group.add(childClone);
  }
  pairs.push({ src, dst: group });
  return group;
}

function syncGhostPairs(pairs: PosePair[]): void {
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    p.dst.position.copy(p.src.position);
    p.dst.rotation.copy(p.src.rotation);
    p.dst.scale.copy(p.src.scale);
  }
}

export function createCombatFX(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  playerBody: THREE.Object3D,
): CombatFXSystem {
  // Copy the exact already-rendered, tone-mapped, sRGB drawing buffer on demand.
  // Guarantees 100% pixel parity with direct rendering (zero sky/lighting shift on dash start/end)
  // AND avoids a full second 3D scene render pass on mobile GPUs!
  const _bufSize = new THREE.Vector2();
  const _zeroPos = new THREE.Vector2(0, 0);
  renderer.getDrawingBufferSize(_bufSize);
  let fbWidth = Math.max(2, Math.floor(_bufSize.x));
  let fbHeight = Math.max(2, Math.floor(_bufSize.y));

  const createFrameTexture = (w: number, h: number) => {
    const tex = new THREE.FramebufferTexture(w, h);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  };
  let frameTex = createFrameTexture(fbWidth, fbHeight);

  const ensureFrameTextureSize = (r: THREE.WebGLRenderer) => {
    r.getDrawingBufferSize(_bufSize);
    const nextW = Math.max(2, Math.floor(_bufSize.x));
    const nextH = Math.max(2, Math.floor(_bufSize.y));
    if (nextW === fbWidth && nextH === fbHeight) return;
    fbWidth = nextW;
    fbHeight = nextH;
    frameTex.dispose();
    frameTex = createFrameTexture(fbWidth, fbHeight);
    postMat.uniforms.tDiffuse.value = frameTex;
  };

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postGeo = new THREE.PlaneGeometry(2, 2);
  const postMat = new THREE.ShaderMaterial({
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      tDiffuse: { value: frameTex },
      uCenter: { value: new THREE.Vector2(0.5, 0.45) },
      uBlur: { value: 0 },
      uChroma: { value: 0 },
      uSlowMo: { value: 0 },
      uSpeedLines: { value: 0 },
      uFlash: { value: 0 },
      uFlashColor: { value: new THREE.Color(0x7dd3fc) },
      uTime: { value: 0 },
    },
  });
  const postQuad = new THREE.Mesh(postGeo, postMat);
  postQuad.frustumCulled = false;
  postScene.add(postQuad);

  // Pool of reusable Fresnel silhouette afterimages sharing Kael's geometries (zero duplicate VBOs)
  const ghosts: GhostSlot[] = [];
  for (let i = 0; i < GHOST_POOL_SIZE; i++) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: GHOST_VERT,
      fragmentShader: GHOST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uColor: { value: new THREE.Color(0x38bdf8) },
        uOpacity: { value: 0 },
      },
    });
    const wrapper = new THREE.Group();
    const pairs: PosePair[] = [];
    const clonedBody = cloneGhostHierarchy(playerBody, mat, pairs);
    if (clonedBody) wrapper.add(clonedBody);
    wrapper.visible = false;
    scene.add(wrapper);
    ghosts.push({
      group: wrapper,
      mat,
      pairs,
      active: false,
      age: 0,
      duration: 0.34,
      baseOpacity: 0.65,
    });
  }

  // Pool of expanding horizontal energy shockwave rings
  const ringGeo = new THREE.PlaneGeometry(2, 2);
  const rings: ShockRingSlot[] = [];
  for (let i = 0; i < RING_POOL_SIZE; i++) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0x7dd3fc) },
        uOpacity: { value: 0 },
        uProgress: { value: 0 },
      },
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
    rings.push({
      mesh,
      mat,
      active: false,
      age: 0,
      duration: 0.42,
      maxScale: 5.5,
    });
  }

  // Pool of crisp tapered wind streak ribbons emitted during dash launch
  const windGeo = new THREE.PlaneGeometry(0.08, 1.35);
  windGeo.rotateX(Math.PI / 2);
  const winds: WindStreakSlot[] = [];
  for (let i = 0; i < WIND_POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xbfeaff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(windGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
    winds.push({
      mesh,
      mat,
      vel: new THREE.Vector3(),
      active: false,
      age: 0,
      duration: 0.28,
    });
  }

  // Smooth attack/release envelopes: target decays continuously, while current smoothly glides up & down
  let blurTarget = 0;
  let chromaTarget = 0;
  let speedLinesTarget = 0;
  let flashTarget = 0;

  let blurIntensity = 0;
  let chromaIntensity = 0;
  let slowMoGrade = 0;
  let speedLinesIntensity = 0;
  let flashIntensity = 0;
  let effectTime = 0;
  let ghostCursor = 0;
  let ringCursor = 0;
  let windCursor = 0;
  let dashGhostAccum = 0;
  let lastDashActive = false;

  const spawnGhost = (
    worldPos: THREE.Vector3,
    worldYaw: number,
    playerBodyObj: THREE.Object3D,
    colorHex: number,
    duration: number,
    baseOpacity: number,
    scaleBoost = 1.015,
  ) => {
    const slot = ghosts[ghostCursor];
    ghostCursor = (ghostCursor + 1) % GHOST_POOL_SIZE;
    if (slot.pairs.length === 0) return;
    void playerBodyObj;
    syncGhostPairs(slot.pairs);
    slot.group.position.copy(worldPos);
    slot.group.rotation.set(0, worldYaw, 0);
    slot.group.scale.setScalar(scaleBoost);
    slot.mat.uniforms.uColor.value.setHex(colorHex);
    slot.mat.uniforms.uOpacity.value = baseOpacity;
    slot.baseOpacity = baseOpacity;
    slot.duration = duration;
    slot.age = 0;
    slot.active = true;
    slot.group.visible = true;
  };

  const spawnShockRing = (
    worldPos: THREE.Vector3,
    colorHex: number,
    maxScale: number,
    duration: number,
    yOffset = 0.22,
  ) => {
    const slot = rings[ringCursor];
    ringCursor = (ringCursor + 1) % RING_POOL_SIZE;
    slot.mesh.position.set(worldPos.x, worldPos.y + yOffset, worldPos.z);
    slot.mesh.scale.setScalar(0.5);
    slot.mat.uniforms.uColor.value.setHex(colorHex);
    slot.mat.uniforms.uOpacity.value = 0.92;
    slot.mat.uniforms.uProgress.value = 0;
    slot.maxScale = maxScale;
    slot.duration = duration;
    slot.age = 0;
    slot.active = true;
    slot.mesh.visible = true;
  };

  const spawnDashWind = (
    worldPos: THREE.Vector3,
    dashDir: THREE.Vector3,
    count: number,
    colorHex = 0xbae6fd,
  ) => {
    _rightTmp.crossVectors(dashDir, _upVec).normalize();
    for (let i = 0; i < count; i++) {
      const slot = winds[windCursor];
      windCursor = (windCursor + 1) % WIND_POOL_SIZE;
      const side = (Math.random() - 0.5) * 1.45;
      const height = 0.35 + Math.random() * 1.18;
      const back = -0.3 + Math.random() * 0.95;
      slot.mesh.position.set(
        worldPos.x + _rightTmp.x * side - dashDir.x * back,
        worldPos.y + height,
        worldPos.z + _rightTmp.z * side - dashDir.z * back,
      );
      _lookTarget.copy(slot.mesh.position).add(dashDir);
      slot.mesh.lookAt(_lookTarget);
      slot.mesh.scale.set(0.75 + Math.random() * 0.85, 1, 0.75 + Math.random() * 0.95);
      slot.vel.copy(dashDir).multiplyScalar(-(5.5 + Math.random() * 4.5));
      slot.mat.color.setHex(colorHex);
      slot.mat.opacity = 0.72;
      slot.duration = 0.22 + Math.random() * 0.14;
      slot.age = 0;
      slot.active = true;
      slot.mesh.visible = true;
    }
  };

  const setSize = (_w: number, _h: number, _dpr: number) => {
    ensureFrameTextureSize(renderer);
  };

  const triggerDash = (
    playerPos: THREE.Vector3,
    playerYaw: number,
    dashDir: THREE.Vector3,
    playerBodyObj: THREE.Object3D,
  ) => {
    blurTarget = Math.max(blurTarget, 0.044);
    chromaTarget = Math.max(chromaTarget, 0.0085);
    speedLinesTarget = Math.max(speedLinesTarget, 0.36);
    dashGhostAccum = 0.045;
    lastDashActive = true;
    spawnGhost(playerPos, playerYaw, playerBodyObj, 0x38bdf8, 0.26, 0.56, 1.02);
    spawnDashWind(playerPos, dashDir, 5, 0xbae6fd);
  };

  const triggerPerfectDodge = (
    playerPos: THREE.Vector3,
    playerYaw: number,
    playerBodyObj: THREE.Object3D,
  ) => {
    blurTarget = Math.max(blurTarget, 0.078);
    chromaTarget = Math.max(chromaTarget, 0.018);
    speedLinesTarget = Math.max(speedLinesTarget, 0.85);
    flashTarget = Math.max(flashTarget, 0.48);
    postMat.uniforms.uFlashColor.value.setHex(0x7dd3fc);

    spawnGhost(playerPos, playerYaw, playerBodyObj, 0xfef08a, 0.52, 0.82, 1.05);
    spawnShockRing(playerPos, 0x38bdf8, 6.2, 0.48, 0.20);
    spawnShockRing(playerPos, 0xfde047, 4.4, 0.34, 0.85);
  };

  const triggerImpactPulse = (
    strength: number,
    worldPos?: THREE.Vector3,
    colorHex = 0xfef08a,
    spawnRing = false,
  ) => {
    const s = THREE.MathUtils.clamp(strength, 0.15, 1.0);
    blurTarget = Math.max(blurTarget, 0.022 + s * 0.036);
    chromaTarget = Math.max(chromaTarget, 0.006 + s * 0.010);
    flashTarget = Math.max(flashTarget, s * 0.26);
    speedLinesTarget = Math.max(speedLinesTarget, s * 0.42);
    postMat.uniforms.uFlashColor.value.setHex(colorHex);
    if (spawnRing && worldPos) {
      spawnShockRing(worldPos, colorHex, 2.8 + s * 2.8, 0.32, 0.55);
    }
  };

  const triggerCounterFlash = (
    playerPos: THREE.Vector3,
    playerYaw: number,
    playerBodyObj: THREE.Object3D,
    isHeavy = false,
  ) => {
    blurTarget = Math.max(blurTarget, isHeavy ? 0.062 : 0.044);
    chromaTarget = Math.max(chromaTarget, isHeavy ? 0.015 : 0.010);
    speedLinesTarget = Math.max(speedLinesTarget, isHeavy ? 0.72 : 0.48);
    flashTarget = Math.max(flashTarget, isHeavy ? 0.36 : 0.22);
    postMat.uniforms.uFlashColor.value.setHex(0xfde047);
    spawnGhost(playerPos, playerYaw, playerBodyObj, 0xfde047, 0.32, 0.72, 1.04);
    spawnShockRing(playerPos, 0xfde047, isHeavy ? 5.6 : 4.2, 0.36, 0.42);
  };

  const update = (
    rawDt: number,
    playerPos: THREE.Vector3,
    playerYaw: number,
    dashTimer: number,
    dashDuration: number,
    perfectDodgeSlowMo: number,
    playerBodyObj: THREE.Object3D,
  ) => {
    effectTime += rawDt;

    // Emit extra mid-dash afterimages for smooth anime speed trail
    const isDashing = dashTimer > 0;
    if (isDashing) {
      dashGhostAccum -= rawDt;
      if (dashGhostAccum <= 0) {
        const dashProg = 1 - Math.min(1, dashTimer / Math.max(0.01, dashDuration));
        const col = perfectDodgeSlowMo > 0 ? 0xfef08a : 0x38bdf8;
        spawnGhost(
          playerPos,
          playerYaw,
          playerBodyObj,
          col,
          perfectDodgeSlowMo > 0 ? 0.38 : 0.24,
          dashProg < 0.7 ? 0.46 : 0.30,
          1.01,
        );
        dashGhostAccum = 0.068;
      }
      blurTarget = Math.max(blurTarget, 0.024);
    } else if (lastDashActive) {
      lastDashActive = false;
    }

    // Decay targets smoothly, then glide current values toward targets (silky ease-in & ease-out!)
    blurTarget *= Math.exp(-5.8 * rawDt);
    chromaTarget *= Math.exp(-6.8 * rawDt);
    speedLinesTarget *= Math.exp(-5.4 * rawDt);
    flashTarget *= Math.exp(-6.8 * rawDt);

    const targetSlowMo =
      perfectDodgeSlowMo > 0 ? THREE.MathUtils.clamp(perfectDodgeSlowMo / 0.32, 0, 1) : 0;
    const effectiveSpeedLinesTarget = Math.max(speedLinesTarget, 0.24 * targetSlowMo);
    const effectiveBlurTarget = Math.max(blurTarget, 0.014 * targetSlowMo);

    blurIntensity = THREE.MathUtils.lerp(
      blurIntensity,
      effectiveBlurTarget,
      1 - Math.exp(-(effectiveBlurTarget > blurIntensity ? 24.0 : 8.5) * rawDt),
    );
    chromaIntensity = THREE.MathUtils.lerp(
      chromaIntensity,
      chromaTarget,
      1 - Math.exp(-(chromaTarget > chromaIntensity ? 24.0 : 9.0) * rawDt),
    );
    speedLinesIntensity = THREE.MathUtils.lerp(
      speedLinesIntensity,
      effectiveSpeedLinesTarget,
      1 - Math.exp(-(effectiveSpeedLinesTarget > speedLinesIntensity ? 20.0 : 7.5) * rawDt),
    );
    flashIntensity = THREE.MathUtils.lerp(
      flashIntensity,
      flashTarget,
      1 - Math.exp(-(flashTarget > flashIntensity ? 18.0 : 6.2) * rawDt),
    );
    slowMoGrade = THREE.MathUtils.lerp(
      slowMoGrade,
      targetSlowMo,
      1 - Math.exp(-(targetSlowMo > slowMoGrade ? 11.0 : 4.2) * rawDt),
    );

    // Update ghost afterimages
    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const slot = ghosts[i];
      if (!slot.active) continue;
      slot.age += rawDt;
      const p = slot.age / slot.duration;
      if (p >= 1) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }
      const easeOut = 1 - p;
      slot.mat.uniforms.uOpacity.value = slot.baseOpacity * easeOut * easeOut;
    }

    // Update expanding shockwave rings
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      const slot = rings[i];
      if (!slot.active) continue;
      slot.age += rawDt;
      const p = slot.age / slot.duration;
      if (p >= 1) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const ease = 1 - (1 - p) * (1 - p);
      slot.mesh.scale.setScalar(THREE.MathUtils.lerp(0.65, slot.maxScale, ease));
      slot.mat.uniforms.uProgress.value = ease;
      slot.mat.uniforms.uOpacity.value = (1 - p) * 0.92;
    }

    // Update dash wind ribbons
    for (let i = 0; i < WIND_POOL_SIZE; i++) {
      const slot = winds[i];
      if (!slot.active) continue;
      slot.age += rawDt;
      const p = slot.age / slot.duration;
      if (p >= 1) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      slot.mesh.position.addScaledVector(slot.vel, rawDt);
      slot.mat.opacity = (1 - p) * 0.68;
    }
  };

  const render = (
    r: THREE.WebGLRenderer,
    s: THREE.Scene,
    cam: THREE.PerspectiveCamera,
    playerFocusPos: THREE.Vector3,
  ) => {
    // 1. Always render the 3D scene directly to screen first:
    // preserves exact sky shader, lighting, tone mapping, gamma, and MSAA 100% identically!
    r.render(s, cam);

    // Snap sub-perceptual residuals to exact 0 so copyFramebufferToTexture exits immediately
    if (blurTarget < 0.0008) blurTarget = 0;
    if (chromaTarget < 0.0003) chromaTarget = 0;
    if (speedLinesTarget < 0.002) speedLinesTarget = 0;
    if (flashTarget < 0.002) flashTarget = 0;

    const active =
      !isSoftwareGl &&
      (blurIntensity > 0.003 ||
        chromaIntensity > 0.001 ||
        slowMoGrade > 0.012 ||
        speedLinesIntensity > 0.016 ||
        flashIntensity > 0.008);

    if (!active) return;

    // 2. Copy the finished framebuffer bytes & composite our smooth radial blur/FX pass.
    ensureFrameTextureSize(r);
    r.copyFramebufferToTexture(frameTex, _zeroPos);

    // Project Kael's torso position to UV space so radial blur keeps him razor-sharp
    _proj.copy(playerFocusPos);
    _proj.y += 1.05;
    _proj.project(cam);
    const u = THREE.MathUtils.clamp(_proj.x * 0.5 + 0.5, 0.25, 0.75);
    const v = THREE.MathUtils.clamp(_proj.y * 0.5 + 0.5, 0.22, 0.78);
    postMat.uniforms.uCenter.value.set(u, v);
    postMat.uniforms.uBlur.value = blurIntensity;
    postMat.uniforms.uChroma.value = chromaIntensity;
    postMat.uniforms.uSlowMo.value = slowMoGrade;
    postMat.uniforms.uSpeedLines.value = speedLinesIntensity;
    postMat.uniforms.uFlash.value = flashIntensity;
    postMat.uniforms.uTime.value = effectTime;

    const prevAutoClear = r.autoClear;
    r.autoClear = false;
    r.render(postScene, postCamera);
    r.autoClear = prevAutoClear;
  };

  const reset = () => {
    blurTarget = 0;
    chromaTarget = 0;
    speedLinesTarget = 0;
    flashTarget = 0;
    blurIntensity = 0;
    chromaIntensity = 0;
    slowMoGrade = 0;
    speedLinesIntensity = 0;
    flashIntensity = 0;
    dashGhostAccum = 0;
    lastDashActive = false;
    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      ghosts[i].active = false;
      ghosts[i].group.visible = false;
    }
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      rings[i].active = false;
      rings[i].mesh.visible = false;
    }
    for (let i = 0; i < WIND_POOL_SIZE; i++) {
      winds[i].active = false;
      winds[i].mesh.visible = false;
    }
  };

  const dispose = () => {
    reset();
    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      scene.remove(ghosts[i].group);
      ghosts[i].mat.dispose();
    }
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      scene.remove(rings[i].mesh);
      rings[i].mat.dispose();
    }
    ringGeo.dispose();
    for (let i = 0; i < WIND_POOL_SIZE; i++) {
      scene.remove(winds[i].mesh);
      winds[i].mat.dispose();
    }
    windGeo.dispose();
    postGeo.dispose();
    postMat.dispose();
    frameTex.dispose();
  };

  return {
    setSize,
    triggerDash,
    triggerPerfectDodge,
    triggerImpactPulse,
    triggerCounterFlash,
    update,
    render,
    reset,
    dispose,
  };
}
