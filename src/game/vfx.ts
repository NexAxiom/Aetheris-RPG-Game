import * as THREE from 'three';
import { clamp, lerp } from './constants';
import { acquirePooledLight, releasePooledLight } from './lightPool';

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
}

interface WaterRipple {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface ClashRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface SlashEffect {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  baseRadius: number;
  baseYaw: number;
  sweepStart: number;
  sweepEnd: number;
  forwardX: number;
  forwardZ: number;
}

export interface PlayerProjectile {
  mesh: THREE.Mesh;
  vx: number;
  vz: number;
  life: number;
  hitBoss: boolean;
}

interface RespawnMote {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  baseY: number;
  speedY: number;
  spin: number;
}

interface RespawnGlowEffect {
  group: THREE.Group;
  outerBeam: THREE.Mesh;
  outerBeamMat: THREE.MeshBasicMaterial;
  innerBeam: THREE.Mesh;
  innerBeamMat: THREE.MeshBasicMaterial;
  haloRing: THREE.Mesh;
  haloRingMat: THREE.MeshBasicMaterial;
  floorRingA: THREE.Mesh;
  floorRingAMat: THREE.MeshBasicMaterial;
  floorRingB: THREE.Mesh;
  floorRingBMat: THREE.MeshBasicMaterial;
  auraShell: THREE.Mesh;
  auraShellMat: THREE.MeshBasicMaterial;
  light: THREE.PointLight | null;
  originX: number;
  originY: number;
  originZ: number;
  motes: RespawnMote[];
  life: number;
  maxLife: number;
}

const MAX_BURST_PARTICLES = 280;

/**
 * Creates a tapered crescent slash ribbon in the local XZ plane centered around +Z (0, 0, +1).
 * Because every character and boss faces (+sin(yaw), 0, +cos(yaw)), rotating this geometry by
 * `rotation.y = yaw` guarantees the slash arc is ALWAYS cleanly in FRONT of the attacker!
 */
export function createForwardCrescentGeometry(
  innerRadius: number,
  outerRadius: number,
  arcAngle: number,
  segments = 24,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const theta = lerp(-arcAngle * 0.5, arcAngle * 0.5, t);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    // Taper smoothly to sharp points at both ends of the crescent
    const widthProfile = Math.sin(t * Math.PI);
    const rOut = outerRadius;
    const rIn = lerp(outerRadius, innerRadius, Math.pow(widthProfile, 0.72));

    positions.push(rIn * sinT, 0, rIn * cosT);
    positions.push(rOut * sinT, 0, rOut * cosT);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class VFXManager {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private damageLayer: HTMLElement | null;

  burstParticles: BurstParticle[] = [];
  waterRipples: WaterRipple[] = [];
  clashRings: ClashRing[] = [];
  slashEffects: SlashEffect[] = [];
  activeProjectiles: PlayerProjectile[] = [];
  respawnGlows: RespawnGlowEffect[] = [];
  cameraShake = 0;
  hitStopTimer = 0;

  private sharedBurstGeo = new THREE.SphereGeometry(0.11, 5, 5);
  private burstMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  private burstInstancedMesh: THREE.InstancedMesh;

  // Cached immutable geometries (zero runtime BufferGeometry creation/disposal on combat hits!)
  private sharedWaterRippleGeo: THREE.RingGeometry;
  private sharedClashRingGeo = new THREE.RingGeometry(0.18, 0.36, 24);
  private sharedSlashOuterGeo = createForwardCrescentGeometry(0.44, 1.0, Math.PI * 0.88, 24);
  private sharedSlashCoreGeo = createForwardCrescentGeometry(0.8, 1.03, Math.PI * 0.78, 20);
  private sharedSkillWaveGeo = createForwardCrescentGeometry(1.0, 2.2, Math.PI * 0.84, 22);

  private projVec = new THREE.Vector3();
  private tempColor = new THREE.Color();
  private tempMat4 = new THREE.Matrix4();
  private tempPos = new THREE.Vector3();
  private tempQuat = new THREE.Quaternion();
  private tempScale = new THREE.Vector3();
  private viewportW = window.innerWidth;
  private viewportH = window.innerHeight;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, damageLayer: HTMLElement | null) {
    this.scene = scene;
    this.camera = camera;
    this.damageLayer = damageLayer;

    this.sharedWaterRippleGeo = new THREE.RingGeometry(0.22, 0.34, 20);
    this.sharedWaterRippleGeo.rotateX(-Math.PI / 2);

    // Single pre-allocated InstancedMesh pool renders all combat burst particles in 1 draw call
    this.burstInstancedMesh = new THREE.InstancedMesh(
      this.sharedBurstGeo,
      this.burstMat,
      MAX_BURST_PARTICLES,
    );
    this.burstInstancedMesh.count = 0;
    this.burstInstancedMesh.frustumCulled = false;
    this.burstInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Initialize instanceColor buffer once up front
    const initColor = new THREE.Color(0xffffff);
    for (let i = 0; i < MAX_BURST_PARTICLES; i++) {
      this.burstInstancedMesh.setColorAt(i, initColor);
    }
    if (this.burstInstancedMesh.instanceColor) {
      this.burstInstancedMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.scene.add(this.burstInstancedMesh);
  }

  setViewportSize(w: number, h: number) {
    this.viewportW = Math.max(1, w);
    this.viewportH = Math.max(1, h);
  }

  triggerShake(amount: number) {
    this.cameraShake = Math.max(this.cameraShake, amount);
  }

  spawnDamageNumber(worldPos: THREE.Vector3, amount: number, type: 'normal' | 'crit' | 'player-hit' = 'normal') {
    if (!this.damageLayer) return;
    this.projVec.copy(worldPos);
    this.projVec.y += 1.6;
    this.projVec.project(this.camera);
    if (this.projVec.z > 1.0) return;

    const sx = (this.projVec.x * 0.5 + 0.5) * this.viewportW + (Math.random() - 0.5) * 26;
    const sy = (-this.projVec.y * 0.5 + 0.5) * this.viewportH + (Math.random() - 0.5) * 16;

    const el = document.createElement('div');
    el.className = `dmg-num ${type}`;
    el.textContent = type === 'player-hit' ? `-${amount}` : `${amount}`;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    this.damageLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 860);
  }

  spawnCombatCallout(worldPos: THREE.Vector3, label: string, variant: 'parry' | 'guard-break') {
    if (!this.damageLayer) return;
    this.projVec.copy(worldPos);
    this.projVec.y += 2.35;
    this.projVec.project(this.camera);
    if (this.projVec.z > 1.0) return;

    const sx = (this.projVec.x * 0.5 + 0.5) * this.viewportW;
    const sy = (-this.projVec.y * 0.5 + 0.5) * this.viewportH;

    const el = document.createElement('div');
    el.className = `dmg-num ${variant}`;
    el.textContent = label;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    this.damageLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 980);
  }

  spawnParryClash(pos: THREE.Vector3, colorHex = 0xfef08a, isGuardBreak = false) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.sharedClashRingGeo, ringMat);
    ring.position.set(pos.x, pos.y + 1.35, pos.z);
    ring.lookAt(this.camera.position);
    this.scene.add(ring);
    this.clashRings.push({
      mesh: ring,
      life: isGuardBreak ? 0.34 : 0.26,
      maxLife: isGuardBreak ? 0.34 : 0.26,
      maxScale: isGuardBreak ? 6.0 : 4.2,
    });

    // Cross flare spikes (pure white steel clash spark)
    this.spawnBurst(pos, colorHex, isGuardBreak ? 20 : 14, isGuardBreak ? 3.0 : 2.3);
    this.spawnBurst(pos, 0xffffff, isGuardBreak ? 12 : 8, isGuardBreak ? 2.4 : 1.8);
  }

  spawnBurst(pos: THREE.Vector3, colorHex: number, count = 10, spread = 1.6) {
    this.tempColor.setHex(colorHex);
    const cr = this.tempColor.r;
    const cg = this.tempColor.g;
    const cb = this.tempColor.b;

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * spread * 2.8;
      const p: BurstParticle = {
        x: pos.x,
        y: pos.y + 0.4 + Math.random() * 0.7,
        z: pos.z,
        vx: Math.cos(angle) * speed,
        vy: 0.8 + Math.random() * 2.2,
        vz: Math.sin(angle) * speed,
        life: 0.34 + Math.random() * 0.22,
        maxLife: 0.54,
        r: cr,
        g: cg,
        b: cb,
      };
      if (this.burstParticles.length >= MAX_BURST_PARTICLES) {
        // Recycle oldest particle slot in O(1)
        this.burstParticles[i % MAX_BURST_PARTICLES] = p;
      } else {
        this.burstParticles.push(p);
      }
    }
  }

  spawnWaterRipple(x: number, y: number, z: number, maxScale = 2.6) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const m = new THREE.Mesh(this.sharedWaterRippleGeo, mat);
    m.position.set(x, y + 0.04, z);
    this.scene.add(m);
    this.waterRipples.push({ mesh: m, life: 0.55, maxLife: 0.55, maxScale });
  }

  /**
   * Wood bark chips & fluttering foliage/sakura petals when Kael slashes a tree trunk.
   */
  spawnTreeHitVfx(pos: THREE.Vector3, blossom: boolean) {
    this.spawnBurst(pos, 0x8c5a32, 7, 1.45);
    this.spawnBurst(pos, blossom ? 0xf9a8d4 : 0x4ade80, 9, 2.05);
    this.spawnBurst(pos, 0xfef3c7, 4, 1.15);
  }

  /**
   * Radiant celestial respawn effect: ascending golden-cyan light pillar, expanding plaza rune rings,
   * rising halo scan ring, luminous hero aura shell, pooled point light, and spiralling aether sparkles.
   */
  spawnRespawnGlow(pos: THREE.Vector3) {
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);

    // 1. Outer ethereal sky-cyan light column
    const outerBeamGeo = new THREE.CylinderGeometry(0.95, 1.4, 9.5, 24, 1, true);
    const outerBeamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outerBeam = new THREE.Mesh(outerBeamGeo, outerBeamMat);
    outerBeam.position.y = 4.75;
    group.add(outerBeam);

    // 2. Inner warm golden-white celestial core beam
    const innerBeamGeo = new THREE.CylinderGeometry(0.32, 0.58, 9.5, 20, 1, true);
    const innerBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const innerBeam = new THREE.Mesh(innerBeamGeo, innerBeamMat);
    innerBeam.position.y = 4.75;
    group.add(innerBeam);

    // 3. Ascending glowing halo ring sweeping upward around Kael
    const haloGeo = new THREE.TorusGeometry(0.88, 0.048, 10, 32);
    haloGeo.rotateX(Math.PI / 2);
    const haloRingMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const haloRing = new THREE.Mesh(haloGeo, haloRingMat);
    haloRing.position.y = 0.12;
    group.add(haloRing);

    // 4. Dual expanding ground sanctuary light rings
    const ringAGeo = new THREE.RingGeometry(0.55, 0.82, 36);
    ringAGeo.rotateX(-Math.PI / 2);
    const floorRingAMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const floorRingA = new THREE.Mesh(ringAGeo, floorRingAMat);
    floorRingA.position.y = 0.08;
    group.add(floorRingA);

    const ringBGeo = new THREE.RingGeometry(0.35, 0.52, 32);
    ringBGeo.rotateX(-Math.PI / 2);
    const floorRingBMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const floorRingB = new THREE.Mesh(ringBGeo, floorRingBMat);
    floorRingB.position.y = 0.1;
    group.add(floorRingB);

    // 5. Soft radiant body-wrap glow shell around Kael
    const auraShellGeo = new THREE.SphereGeometry(1.12, 18, 14);
    const auraShellMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const auraShell = new THREE.Mesh(auraShellGeo, auraShellMat);
    auraShell.position.y = 1.05;
    auraShell.scale.set(0.72, 1.15, 0.72);
    group.add(auraShell);

    // 6. Pooled warm celestial point light illuminating Kael & plaza stones (zero shader recompile!)
    const light = acquirePooledLight(0xbae6fd, 4.0, 12.0, 1.8);
    if (light) {
      light.position.set(pos.x, pos.y + 1.5, pos.z);
    }

    // 7. Spiralling rising aether sparkles (share 3 palette materials instead of 24 separate ones)
    const motes: RespawnMote[] = [];
    const palette = [0xfde047, 0x7dd3fc, 0xffffff];
    const sharedMoteMats = palette.map(
      (hex) =>
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
    );
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(this.sharedBurstGeo, sharedMoteMats[i % sharedMoteMats.length]);
      const angle = (i / 24) * Math.PI * 2 + Math.random() * 0.4;
      const radius = 0.45 + Math.random() * 0.95;
      const baseY = 0.08 + Math.random() * 0.85;
      mesh.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
      mesh.scale.setScalar(0.55 + Math.random() * 0.65);
      group.add(mesh);
      motes.push({
        mesh,
        angle,
        radius,
        baseY,
        speedY: 1.45 + Math.random() * 1.4,
        spin: 2.0 + Math.random() * 1.8,
      });
    }

    this.scene.add(group);
    this.respawnGlows.push({
      group,
      outerBeam,
      outerBeamMat,
      innerBeam,
      innerBeamMat,
      haloRing,
      haloRingMat,
      floorRingA,
      floorRingAMat,
      floorRingB,
      floorRingBMat,
      auraShell,
      auraShellMat,
      light,
      originX: pos.x,
      originY: pos.y,
      originZ: pos.z,
      motes,
      life: 2.15,
      maxLife: 2.15,
    });
  }

  /**
   * Forward-facing sword slash arc using cached unit crescent geometries scaled by `radius`.
   */
  spawnSlashArc(
    pos: THREE.Vector3,
    yaw: number,
    radius: number,
    colorHex: number,
    tiltX = 0.12,
    tiltZ = 0.28,
    duration = 0.22,
    sweepDirection: 1 | -1 = 1,
    heightOffset = 1.15,
  ) {
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);

    const group = new THREE.Group();
    const forwardPush = radius * 0.14;
    group.position.set(
      pos.x + forwardX * forwardPush,
      pos.y + heightOffset,
      pos.z + forwardZ * forwardPush,
    );
    group.rotation.order = 'YXZ';

    const sweepHalf = 0.42 * sweepDirection;
    const sweepStart = -sweepHalf;
    const sweepEnd = sweepHalf;
    group.rotation.y = yaw + sweepStart;
    group.rotation.x = tiltX;
    group.rotation.z = tiltZ;
    group.scale.setScalar(radius * 0.88);

    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const outerMesh = new THREE.Mesh(this.sharedSlashOuterGeo, mat);
    group.add(outerMesh);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(this.sharedSlashCoreGeo, coreMat);
    coreMesh.position.y = 0.015 / Math.max(0.5, radius);
    group.add(coreMesh);

    this.scene.add(group);
    this.slashEffects.push({
      group,
      mat,
      coreMat,
      life: duration,
      maxLife: duration,
      baseRadius: radius,
      baseYaw: yaw,
      sweepStart,
      sweepEnd,
      forwardX,
      forwardZ,
    });
  }

  /**
   * Forward-facing energy crescent projectile for Player Skill (cached geometry).
   */
  spawnSkillWave(pos: THREE.Vector3, yaw: number) {
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);

    const waveMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const waveMesh = new THREE.Mesh(this.sharedSkillWaveGeo, waveMat);
    waveMesh.position.set(pos.x + forwardX * 0.5, pos.y + 1.2, pos.z + forwardZ * 0.5);
    waveMesh.rotation.order = 'YXZ';
    waveMesh.rotation.y = yaw;
    this.scene.add(waveMesh);

    this.activeProjectiles.push({
      mesh: waveMesh,
      vx: forwardX * 24.5,
      vz: forwardZ * 24.5,
      life: 0.78,
      hitBoss: false,
    });
  }

  update(dt: number, onProjectileCheck: (pr: PlayerProjectile) => void) {
    // 1. Update pooled InstancedMesh burst sparks in 1 draw call
    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const p = this.burstParticles[i];
      p.life -= dt;
      if (p.life <= 0) {
        // O(1) swap-remove
        const last = this.burstParticles.length - 1;
        if (i !== last) this.burstParticles[i] = this.burstParticles[last];
        this.burstParticles.pop();
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }

    const activeSparks = this.burstParticles.length;
    this.burstInstancedMesh.count = activeSparks;
    if (activeSparks > 0) {
      for (let i = 0; i < activeSparks; i++) {
        const p = this.burstParticles[i];
        const ratio = clamp(p.life / p.maxLife, 0, 1);
        const s = 0.25 + ratio * 1.05;
        this.tempPos.set(p.x, p.y, p.z);
        this.tempScale.setScalar(s);
        this.tempMat4.compose(this.tempPos, this.tempQuat, this.tempScale);
        this.burstInstancedMesh.setMatrixAt(i, this.tempMat4);
        this.tempColor.setRGB(p.r, p.g, p.b);
        this.burstInstancedMesh.setColorAt(i, this.tempColor);
      }
      this.burstInstancedMesh.instanceMatrix.needsUpdate = true;
      if (this.burstInstancedMesh.instanceColor) {
        this.burstInstancedMesh.instanceColor.needsUpdate = true;
      }
    }

    // 2. Water ripples (shared geometry)
    for (let i = this.waterRipples.length - 1; i >= 0; i--) {
      const r = this.waterRipples[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.waterRipples.splice(i, 1);
        continue;
      }
      const t = 1.0 - r.life / r.maxLife;
      r.mesh.scale.setScalar(1.0 + t * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1.0 - t) * 0.75;
    }

    // 3. Parry clash rings (shared geometry)
    for (let i = this.clashRings.length - 1; i >= 0; i--) {
      const c = this.clashRings[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.scene.remove(c.mesh);
        (c.mesh.material as THREE.Material).dispose();
        this.clashRings.splice(i, 1);
        continue;
      }
      const t = 1.0 - c.life / c.maxLife;
      const easeOut = 1.0 - Math.pow(1.0 - t, 2.4);
      c.mesh.scale.setScalar(0.65 + easeOut * c.maxScale);
      c.mesh.lookAt(this.camera.position);
      (c.mesh.material as THREE.MeshBasicMaterial).opacity = clamp((1.0 - t) * 0.96, 0, 1);
    }

    // 4. Sword slash arcs (shared unit crescent geometry)
    for (let i = this.slashEffects.length - 1; i >= 0; i--) {
      const s = this.slashEffects[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.group);
        s.mat.dispose();
        s.coreMat.dispose();
        this.slashEffects.splice(i, 1);
        continue;
      }
      const progress = clamp(1.0 - s.life / s.maxLife, 0, 1);
      const easeOut = 1.0 - Math.pow(1.0 - progress, 2.2);
      s.group.rotation.y = s.baseYaw + lerp(s.sweepStart, s.sweepEnd, easeOut);
      s.group.position.x += s.forwardX * dt * 2.2;
      s.group.position.z += s.forwardZ * dt * 2.2;
      const scale = s.baseRadius * (0.88 + easeOut * 0.24);
      s.group.scale.setScalar(scale);

      const alpha = clamp(1.0 - Math.pow(progress, 1.5), 0, 1);
      s.mat.opacity = alpha * 0.92;
      s.coreMat.opacity = alpha * 0.88;
    }

    // 5. Skill crescent projectiles (shared geometry)
    for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
      const pr = this.activeProjectiles[i];
      pr.life -= dt;
      pr.mesh.position.x += pr.vx * dt;
      pr.mesh.position.z += pr.vz * dt;
      pr.mesh.scale.addScalar(dt * 1.4);
      onProjectileCheck(pr);
      if (pr.life <= 0) {
        this.scene.remove(pr.mesh);
        (pr.mesh.material as THREE.Material).dispose();
        this.activeProjectiles.splice(i, 1);
      }
    }

    // 6. Respawn celestial glow pillars (using pooled PointLight)
    for (let i = this.respawnGlows.length - 1; i >= 0; i--) {
      const rg = this.respawnGlows[i];
      rg.life -= dt;
      if (rg.life <= 0) {
        this.cleanupRespawnGlow(rg);
        this.respawnGlows.splice(i, 1);
        continue;
      }

      const p = clamp(1.0 - rg.life / rg.maxLife, 0, 1);
      const easeOut = 1.0 - Math.pow(1.0 - p, 2.6);
      const fadeIn = clamp(p / 0.12, 0, 1);
      const fadeOut = clamp(1.0 - Math.pow(p, 1.65), 0, 1);
      const envelope = fadeIn * fadeOut;

      rg.outerBeam.scale.set(0.65 + easeOut * 1.15, 1.0, 0.65 + easeOut * 1.15);
      rg.outerBeamMat.opacity = envelope * 0.42;

      rg.innerBeam.scale.set(1.15 - p * 0.72, 1.0, 1.15 - p * 0.72);
      rg.innerBeamMat.opacity = envelope * 0.68;

      rg.haloRing.position.y = 0.1 + easeOut * 2.45;
      rg.haloRing.scale.setScalar(0.82 + easeOut * 0.85);
      rg.haloRingMat.opacity = envelope * 0.92;

      rg.floorRingA.scale.setScalar(0.75 + easeOut * 4.4);
      rg.floorRingAMat.opacity = clamp(1.0 - p * 1.25, 0, 1) * 0.84;

      const delayedP = clamp((p - 0.12) / 0.88, 0, 1);
      const delayedEase = 1.0 - Math.pow(1.0 - delayedP, 2.2);
      rg.floorRingB.scale.setScalar(0.6 + delayedEase * 3.8);
      rg.floorRingBMat.opacity = clamp(1.0 - delayedP * 1.2, 0, 1) * 0.78;

      const pulse = 1.0 + Math.sin(p * Math.PI * 5.0) * 0.08;
      rg.auraShell.scale.set(0.74 * pulse, 1.16 * pulse, 0.74 * pulse);
      rg.auraShellMat.opacity = envelope * 0.36;

      if (rg.light) {
        rg.light.position.set(rg.originX, rg.originY + 1.5, rg.originZ);
        rg.light.intensity = envelope * 4.2;
      }

      const elapsedLocal = rg.maxLife - rg.life;
      for (let mIdx = 0; mIdx < rg.motes.length; mIdx++) {
        const m = rg.motes[mIdx];
        const ang = m.angle + elapsedLocal * m.spin;
        const rad = m.radius * (1.0 + easeOut * 0.55);
        m.mesh.position.set(
          Math.cos(ang) * rad,
          m.baseY + elapsedLocal * m.speedY,
          Math.sin(ang) * rad,
        );
      }
      // Update the 3 shared mote materials once
      for (let mIdx = 0; mIdx < Math.min(3, rg.motes.length); mIdx++) {
        (rg.motes[mIdx].mesh.material as THREE.MeshBasicMaterial).opacity = envelope * 0.95;
      }
    }
  }

  private cleanupRespawnGlow(rg: RespawnGlowEffect) {
    this.scene.remove(rg.group);
    releasePooledLight(rg.light);
    rg.light = null;
    rg.outerBeam.geometry.dispose();
    rg.outerBeamMat.dispose();
    rg.innerBeam.geometry.dispose();
    rg.innerBeamMat.dispose();
    rg.haloRing.geometry.dispose();
    rg.haloRingMat.dispose();
    rg.floorRingA.geometry.dispose();
    rg.floorRingAMat.dispose();
    rg.floorRingB.geometry.dispose();
    rg.floorRingBMat.dispose();
    rg.auraShell.geometry.dispose();
    rg.auraShellMat.dispose();
    const disposedMats = new Set<THREE.Material>();
    for (let i = 0; i < rg.motes.length; i++) {
      const mat = rg.motes[i].mesh.material as THREE.Material;
      if (!disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose();
      }
    }
  }

  dispose() {
    for (let i = this.respawnGlows.length - 1; i >= 0; i--) {
      this.cleanupRespawnGlow(this.respawnGlows[i]);
    }
    this.respawnGlows.length = 0;
    for (let i = 0; i < this.waterRipples.length; i++) {
      this.scene.remove(this.waterRipples[i].mesh);
      (this.waterRipples[i].mesh.material as THREE.Material).dispose();
    }
    this.waterRipples.length = 0;
    for (let i = 0; i < this.clashRings.length; i++) {
      this.scene.remove(this.clashRings[i].mesh);
      (this.clashRings[i].mesh.material as THREE.Material).dispose();
    }
    this.clashRings.length = 0;
    for (let i = 0; i < this.slashEffects.length; i++) {
      this.scene.remove(this.slashEffects[i].group);
      this.slashEffects[i].mat.dispose();
      this.slashEffects[i].coreMat.dispose();
    }
    this.slashEffects.length = 0;
    for (let i = 0; i < this.activeProjectiles.length; i++) {
      this.scene.remove(this.activeProjectiles[i].mesh);
      (this.activeProjectiles[i].mesh.material as THREE.Material).dispose();
    }
    this.activeProjectiles.length = 0;

    this.scene.remove(this.burstInstancedMesh);
    this.burstInstancedMesh.dispose();
    this.burstMat.dispose();
    this.sharedBurstGeo.dispose();
    this.sharedWaterRippleGeo.dispose();
    this.sharedClashRingGeo.dispose();
    this.sharedSlashOuterGeo.dispose();
    this.sharedSlashCoreGeo.dispose();
    this.sharedSkillWaveGeo.dispose();
  }
}
