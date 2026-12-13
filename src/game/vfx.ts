import * as THREE from 'three';
import { clamp, lerp } from './constants';

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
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
  cameraShake = 0;
  hitStopTimer = 0;

  private sharedBurstGeo = new THREE.SphereGeometry(0.11, 5, 5);
  private projVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, damageLayer: HTMLElement | null) {
    this.scene = scene;
    this.camera = camera;
    this.damageLayer = damageLayer;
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

    const viewW = this.damageLayer.clientWidth || window.innerWidth;
    const viewH = this.damageLayer.clientHeight || window.innerHeight;
    const sx = (this.projVec.x * 0.5 + 0.5) * viewW + (Math.random() - 0.5) * 26;
    const sy = (-this.projVec.y * 0.5 + 0.5) * viewH + (Math.random() - 0.5) * 16;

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

    const viewW = this.damageLayer.clientWidth || window.innerWidth;
    const viewH = this.damageLayer.clientHeight || window.innerHeight;
    const sx = (this.projVec.x * 0.5 + 0.5) * viewW;
    const sy = (-this.projVec.y * 0.5 + 0.5) * viewH;

    const el = document.createElement('div');
    el.className = `dmg-num ${variant}`;
    el.textContent = label;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    this.damageLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 980);
  }

  spawnParryClash(pos: THREE.Vector3, colorHex = 0xfef08a, isGuardBreak = false) {
    // Camera-facing vertical clash shock ring + spark explosion
    const ringGeo = new THREE.RingGeometry(0.18, isGuardBreak ? 0.42 : 0.34, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(pos.x, pos.y + 1.35, pos.z);
    ring.lookAt(this.camera.position);
    this.scene.add(ring);
    this.clashRings.push({
      mesh: ring,
      life: isGuardBreak ? 0.34 : 0.26,
      maxLife: isGuardBreak ? 0.34 : 0.26,
      maxScale: isGuardBreak ? 5.6 : 4.2,
    });

    // Cross flare spikes (pure white steel clash spark)
    this.spawnBurst(pos, colorHex, isGuardBreak ? 22 : 16, isGuardBreak ? 3.0 : 2.3);
    this.spawnBurst(pos, 0xffffff, isGuardBreak ? 14 : 10, isGuardBreak ? 2.4 : 1.8);
  }

  spawnBurst(pos: THREE.Vector3, colorHex: number, count = 10, spread = 1.6) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 });
      const m = new THREE.Mesh(this.sharedBurstGeo, mat);
      m.position.copy(pos);
      m.position.y += 0.4 + Math.random() * 0.7;
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * spread * 2.8;
      this.scene.add(m);
      this.burstParticles.push({
        mesh: m,
        vx: Math.cos(angle) * speed,
        vy: 0.8 + Math.random() * 2.2,
        vz: Math.sin(angle) * speed,
        life: 0.34 + Math.random() * 0.22,
        maxLife: 0.54,
      });
    }
  }

  spawnWaterRipple(x: number, y: number, z: number, maxScale = 2.6) {
    const geo = new THREE.RingGeometry(0.22, 0.34, 20);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + 0.04, z);
    this.scene.add(m);
    this.waterRipples.push({ mesh: m, life: 0.55, maxLife: 0.55, maxScale });
  }

  /**
   * FIXED forward-facing sword slash arc!
   * Centered along +Z in local space and oriented to `yaw`, sweeping cleanly across the FRONT
   * of both the player and bosses (Kurogane & Vaelor).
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
    // Place slightly in front of the attacker so the crescent clearly projects forward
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

    // Outer colored energy crescent
    const outerGeo = createForwardCrescentGeometry(radius * 0.44, radius, Math.PI * 0.88, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const outerMesh = new THREE.Mesh(outerGeo, mat);
    group.add(outerMesh);

    // Bright white-hot leading core edge for crisp anime slash read
    const coreGeo = createForwardCrescentGeometry(radius * 0.80, radius * 1.03, Math.PI * 0.78, 20);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = 0.015;
    group.add(coreMesh);

    this.scene.add(group);
    this.slashEffects.push({
      group,
      mat,
      coreMat,
      life: duration,
      maxLife: duration,
      baseYaw: yaw,
      sweepStart,
      sweepEnd,
      forwardX,
      forwardZ,
    });
  }

  /**
   * FIXED forward-facing energy crescent projectile for Player Skill!
   */
  spawnSkillWave(pos: THREE.Vector3, yaw: number) {
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);

    const waveGeo = createForwardCrescentGeometry(1.0, 2.2, Math.PI * 0.84, 22);
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const waveMesh = new THREE.Mesh(waveGeo, waveMat);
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
    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const p = this.burstParticles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.burstParticles.splice(i, 1);
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = clamp(p.life / p.maxLife, 0, 1);
      p.mesh.scale.setScalar(0.5 + (p.life / p.maxLife) * 0.8);
    }

    for (let i = this.waterRipples.length - 1; i >= 0; i--) {
      const r = this.waterRipples[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.waterRipples.splice(i, 1);
        continue;
      }
      const t = 1.0 - r.life / r.maxLife;
      r.mesh.scale.setScalar(1.0 + t * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1.0 - t) * 0.75;
    }

    for (let i = this.clashRings.length - 1; i >= 0; i--) {
      const c = this.clashRings[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.scene.remove(c.mesh);
        c.mesh.geometry.dispose();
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

    for (let i = this.slashEffects.length - 1; i >= 0; i--) {
      const s = this.slashEffects[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.group);
        s.group.traverse((obj) => {
          if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        });
        s.mat.dispose();
        s.coreMat.dispose();
        this.slashEffects.splice(i, 1);
        continue;
      }
      const progress = clamp(1.0 - s.life / s.maxLife, 0, 1);
      const easeOut = 1.0 - Math.pow(1.0 - progress, 2.2);
      // Sweep smoothly across the front arc and drift slightly forward
      s.group.rotation.y = s.baseYaw + lerp(s.sweepStart, s.sweepEnd, easeOut);
      s.group.position.x += s.forwardX * dt * 2.2;
      s.group.position.z += s.forwardZ * dt * 2.2;
      const scale = 0.88 + easeOut * 0.24;
      s.group.scale.setScalar(scale);

      const alpha = clamp(1.0 - Math.pow(progress, 1.5), 0, 1);
      s.mat.opacity = alpha * 0.92;
      s.coreMat.opacity = alpha * 0.88;
    }

    for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
      const pr = this.activeProjectiles[i];
      pr.life -= dt;
      pr.mesh.position.x += pr.vx * dt;
      pr.mesh.position.z += pr.vz * dt;
      pr.mesh.scale.addScalar(dt * 1.4);
      onProjectileCheck(pr);
      if (pr.life <= 0) {
        this.scene.remove(pr.mesh);
        pr.mesh.geometry.dispose();
        (pr.mesh.material as THREE.Material).dispose();
        this.activeProjectiles.splice(i, 1);
      }
    }
  }

  dispose() {
    this.sharedBurstGeo.dispose();
  }
}
