import * as THREE from 'three';
import { AudioEngine } from './audio';
import {
  ECLIPSE_ARENA,
  SHRINE_ARENA,
  WATER_ARENA,
  clamp,
  createToonMat,
  lerp,
} from './constants';
import { VFXManager } from './vfx';
import {
  EclipseBeamVfx,
  EclipseMeteorVfx,
  EclipsePillarVfx,
  EmberPillarVfx,
  HydroSpearVfx,
  ShockwaveVfx,
  TidalRingVfx,
  VaelorBeamShieldVfx,
  VaelorGiantBeamVfx,
  VaelorRedShockVfx,
  VaelorSkyBeamVfx,
  WaterGeyserVfx,
  WaterVortexVfx,
  createEclipseBeamVfx,
  createEclipseMeteorVfx,
  createEclipsePillarVfx,
  createEmberPillarVfx,
  createHydroSpearVfx,
  createShockwaveVfx,
  createTelegraphMaterial,
  createTidalRingVfx,
  createVaelorBeamShieldVfx,
  createVaelorGiantBeamVfx,
  createVaelorRedShockVfx,
  createVaelorSkyBeamVfx,
  createWaterGeyserVfx,
  createWaterVortexVfx,
  disposeObject3D,
  updateEclipseBeamVfx,
  updateEclipseMeteorVfx,
  updateEclipsePillarVfx,
  updateEmberPillarVfx,
  updateHydroSpearVfx,
  updateShockwaveVfx,
  updateTidalRingVfx,
  updateVaelorBeamShieldVfx,
  updateVaelorGiantBeamVfx,
  updateVaelorRedShockVfx,
  updateVaelorSkyBeamVfx,
  updateWaterGeyserVfx,
  updateWaterVortexVfx,
} from './bossAttackVfx';

export type BossId = 'kurogane' | 'mizuchi' | 'vaelor';

export interface BaseBoss {
  id: BossId;
  title: string;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  hitFlashMat: THREE.MeshToonMaterial[];
  pos: THREE.Vector3;
  homePos: THREE.Vector3;
  homeYaw: number;
  yaw: number;
  hp: number;
  maxHp: number;
  phase: number;
  engaged: boolean;
  dead: boolean;
  state: string;
  stateTimer: number;
  attackCooldown: number;
  hitFlashTimer: number;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export interface KuroganeBoss extends BaseBoss {
  id: 'kurogane';
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  headGroup: THREE.Group;
  coreMesh: THREE.Mesh;
  coreRing: THREE.Mesh;
  capeSegments: THREE.Group[];
  odachi: THREE.Group;
  guardAuraMesh: THREE.Mesh;
  parryCooldown: number;
  swingDuration: number;
  swingHitDone: boolean;
  targetPos: THREE.Vector3;
  leapStartPos: THREE.Vector3;
  chargeDir: THREE.Vector3;
  telegraphs: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; age: number; duration: number }[];
  shockwaves: ShockwaveVfx[];
  pillars: EmberPillarVfx[];
}

export interface MizuchiBoss extends BaseBoss {
  id: 'mizuchi';
  haloMesh: THREE.Group;
  coreMesh: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  headGroup: THREE.Group;
  vortexBaseRing: THREE.Mesh;
  hairRibbons: THREE.Group[];
  orbs: THREE.Group[];
  subTimer: number;
  subCount: number;
  castArmSide: number;
  castPulse: number;
  orbRadiusFactor: number;
  glideDir: THREE.Vector3;
  vortexMesh: WaterVortexVfx | null;
  spears: HydroSpearVfx[];
  geysers: WaterGeyserVfx[];
  tidalRings: TidalRingVfx[];
}

export interface VaelorBoss extends BaseBoss {
  id: 'vaelor';
  haloMesh: THREE.Group;
  innerHalo: THREE.Group;
  coreRing: THREE.Mesh;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  headGroup: THREE.Group;
  capeSegments: THREE.Group[];
  subTimer: number;
  subCount: number;
  wingSpread: number;
  castSide: number;
  castPulse: number;
  swingHitDone: boolean;
  beamMesh: EclipseBeamVfx | null;
  beamShield: VaelorBeamShieldVfx | null;
  redShockVfx: VaelorRedShockVfx | null;
  skyBeams: VaelorSkyBeamVfx[];
  giantBeam: VaelorGiantBeamVfx | null;
  shieldHp: number;
  shieldMaxHp: number;
  shieldHitFlash: number;
  shieldStage: 0 | 1 | 2 | 3;
  ultCineTimer: number;
  ultCineDuration: number;
  ultTargetPos: THREE.Vector3;
  ultThrown: boolean;
  ultDetonated: boolean;
  beamSequenceCooldown: number;
  otherAttacksSinceBeam: number;
  beamWindupDuration: number;
  beamAngle: number;
  beamHitCooldown: number;
  meteors: EclipseMeteorVfx[];
  geysers: EclipsePillarVfx[];
  shockwaves: ShockwaveVfx[];
  telegraphs: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; age: number; duration: number }[];
}

export interface BossContext {
  scene: THREE.Scene;
  audio: AudioEngine;
  vfx: VFXManager;
  playerPos: THREE.Vector3;
  playerYaw: number;
  playerDead: boolean;
  playerDashTimer: number;
  tideSealBroken: boolean;
  sealBroken: boolean;
  endingActive: boolean;
  bossIntroActive: boolean;
  monsoonRain: THREE.Points;
  damagePlayer: (amount: number, ignoreIFrames?: boolean) => void;
  showBossHUD: (boss: BaseBoss, theme: 'theme-crimson' | 'theme-aqua' | 'theme-violet') => void;
  hideBossHUD: () => void;
  anyOtherBossEngaged: (excludeId: BossId) => boolean;
  tryStartBossIntro: (bossId: BossId) => boolean;
}

// =========================================================================
// BOSS 1 — KUROGANE, SHRINE WARDEN (Demonic Samurai Shogun ~4.3m)
// =========================================================================
export function buildKurogane(scene: THREE.Scene, toonGradientMap: THREE.DataTexture): KuroganeBoss {
  const toonMat = (hex: number, side: THREE.Side = THREE.FrontSide) => {
    const m = createToonMat(hex, toonGradientMap);
    m.side = side;
    return m;
  };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Rich samurai lacquer, crimson armor, metallic gold trim & molten core materials
  const obsidianMat = toonMat(0x1b172b);
  const crimsonArmorMat = toonMat(0x9b1c24);
  const darkHakamaMat = toonMat(0x281421);
  const capeMat = toonMat(0x6d1124, THREE.DoubleSide);
  const goldMetalMat = new THREE.MeshStandardMaterial({
    color: 0xf7be45,
    metalness: 0.85,
    roughness: 0.22,
  });
  const forgedSteelMat = new THREE.MeshStandardMaterial({
    color: 0x3b3850,
    metalness: 0.8,
    roughness: 0.26,
  });
  const crimsonGlowMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
  const emberHotMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  // --- Articulated Armored Samurai Legs (planted at y = 0) ---
  const makeSamuraiLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.44, 1.38, 0);

    // Wide Hakama thigh
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.68, 8), darkHakamaMat);
    thigh.position.y = -0.3;
    thigh.castShadow = true;
    leg.add(thigh);

    // Gold-trimmed knee guard (tateage)
    const knee = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.22), crimsonArmorMat);
    knee.position.set(0, -0.66, 0.24);
    knee.rotation.x = -0.15;
    leg.add(knee);
    const kneeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.07, 0.24), goldMetalMat);
    kneeTrim.position.set(0, -0.53, 0.25);
    leg.add(kneeTrim);

    // Armored shin greave (suneate)
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.66, 8), obsidianMat);
    shin.position.y = -0.96;
    shin.castShadow = true;
    leg.add(shin);

    // Gold shin straps
    for (const sy of [-0.82, -1.08]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 6, 14), goldMetalMat);
      strap.rotation.x = Math.PI * 0.5;
      strap.position.y = sy;
      leg.add(strap);
    }

    // Heavy iron samurai war boot (sabaton)
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.62), obsidianMat);
    boot.position.set(0, -1.26, 0.11);
    boot.castShadow = true;
    leg.add(boot);
    const toeCap = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.26, 4), goldMetalMat);
    toeCap.rotation.x = Math.PI * 0.5;
    toeCap.rotation.y = Math.PI * 0.25;
    toeCap.position.set(0, -1.28, 0.44);
    leg.add(toeCap);

    return leg;
  };
  const leftLeg = makeSamuraiLeg(-1);
  const rightLeg = makeSamuraiLeg(1);
  body.add(leftLeg, rightLeg);

  // --- Waist Obi Sash & 6-Panel Lamellar Hip Tassets (Kusazuri) ---
  const waistCore = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.68, 0.42, 10), crimsonArmorMat);
  waistCore.position.y = 1.48;
  waistCore.castShadow = true;
  body.add(waistCore);

  const obiBelt = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.085, 8, 20), goldMetalMat);
  obiBelt.rotation.x = Math.PI * 0.5;
  obiBelt.position.y = 1.54;
  body.add(obiBelt);

  const beltBuckle = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), crimsonGlowMat);
  beltBuckle.position.set(0, 1.54, 0.78);
  beltBuckle.scale.set(1.1, 0.9, 0.45);
  body.add(beltBuckle);

  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const tasset = new THREE.Group();
    tasset.position.set(Math.sin(ang) * 0.74, 1.46, Math.cos(ang) * 0.74);
    tasset.rotation.y = ang;
    tasset.rotation.x = -0.18;

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.1), obsidianMat);
    plate.position.y = -0.34;
    plate.castShadow = true;
    tasset.add(plate);

    const crimsonBand = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.18, 0.12), crimsonArmorMat);
    crimsonBand.position.y = -0.34;
    tasset.add(crimsonBand);

    const goldHem = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.07, 0.13), goldMetalMat);
    goldHem.position.y = -0.68;
    tasset.add(goldHem);

    body.add(tasset);
  }

  // --- Sculpted Samurai Cuirass (LatheGeometry Do) ---
  const torsoPts = [
    new THREE.Vector2(0.66, 0.0),
    new THREE.Vector2(0.76, 0.35),
    new THREE.Vector2(0.96, 0.85),
    new THREE.Vector2(1.06, 1.25),
    new THREE.Vector2(0.84, 1.48),
    new THREE.Vector2(0.45, 1.52),
  ];
  const cuirass = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 10), obsidianMat);
  cuirass.position.y = 1.55;
  cuirass.scale.set(1.08, 1.0, 0.84);
  cuirass.castShadow = true;
  body.add(cuirass);

  // Horizontal crimson lamellar chest bands
  for (let i = 0; i < 3; i++) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.82 + i * 0.08, 0.055, 6, 12),
      i === 1 ? goldMetalMat : crimsonArmorMat,
    );
    band.rotation.x = Math.PI * 0.5;
    band.scale.set(1.08, 0.84, 1.0);
    band.position.y = 1.88 + i * 0.34;
    body.add(band);
  }

  // Heavy flared Samurai Neck Guard Collar (Nodowa)
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.56, 0.34, 10, 1, true), crimsonArmorMat);
  collar.position.y = 3.04;
  collar.material = toonMat(0x9b1c24, THREE.DoubleSide);
  body.add(collar);
  const collarTrim = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.04, 6, 16), goldMetalMat);
  collarTrim.rotation.x = Math.PI * 0.5;
  collarTrim.position.y = 3.21;
  body.add(collarTrim);

  // Molten Ember Chest Core + Rotating Gold Containment Ring
  const coreSocket = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.075, 8, 16), goldMetalMat);
  coreSocket.position.set(0, 2.38, 0.8);
  body.add(coreSocket);

  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.032, 6, 6), emberHotMat);
  coreRing.position.set(0, 2.38, 0.86);
  body.add(coreRing);

  const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), crimsonGlowMat);
  coreMesh.position.set(0, 2.38, 0.86);
  body.add(coreMesh);

  // --- Multi-Tiered Samurai Shoulder Pauldrons (Sode) ---
  for (const side of [-1, 1]) {
    const sode = new THREE.Group();
    sode.position.set(side * 1.24, 2.86, 0);
    sode.rotation.z = -side * 0.32;

    for (let tier = 0; tier < 3; tier++) {
      const plateW = 0.92 - tier * 0.07;
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(plateW, 0.26, 1.06 - tier * 0.06),
        tier % 2 === 0 ? crimsonArmorMat : obsidianMat,
      );
      plate.position.set(side * tier * 0.14, -tier * 0.24, 0);
      plate.rotation.z = -side * (0.1 + tier * 0.08);
      plate.castShadow = true;
      sode.add(plate);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(plateW + 0.04, 0.055, 1.1 - tier * 0.06),
        goldMetalMat,
      );
      trim.position.set(side * tier * 0.14, -tier * 0.24 - 0.12, 0);
      trim.rotation.z = plate.rotation.z;
      sode.add(trim);
    }

    // Swept demon shoulder horn spike
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.62, 6), goldMetalMat);
    spike.position.set(side * 0.25, 0.36, 0);
    spike.rotation.z = -side * 0.55;
    sode.add(spike);

    body.add(sode);
  }

  // --- Sculpted Kabuto Helmet & Fierce Oni Demon Faceplate ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.38, 0.02);

  // Ribbed domed Kabuto helmet bowl (LatheGeometry)
  const kabutoPts = [
    new THREE.Vector2(0.52, -0.05),
    new THREE.Vector2(0.58, 0.12),
    new THREE.Vector2(0.54, 0.38),
    new THREE.Vector2(0.36, 0.56),
    new THREE.Vector2(0.12, 0.64),
    new THREE.Vector2(0.0, 0.66),
  ];
  const kabutoBowl = new THREE.Mesh(new THREE.LatheGeometry(kabutoPts, 12), obsidianMat);
  kabutoBowl.position.y = 0.02;
  kabutoBowl.castShadow = true;
  headGroup.add(kabutoBowl);

  // Flared Samurai Neck-Guard (Shikoro) wrapping ONLY back & sides (leaves front Oni face wide open!)
  const shikoro = new THREE.Mesh(
    new THREE.CylinderGeometry(0.52, 0.78, 0.42, 10, 1, true, Math.PI * 0.45, Math.PI * 1.1),
    toonMat(0x9b1c24, THREE.DoubleSide),
  );
  shikoro.position.y = -0.06;
  headGroup.add(shikoro);

  // Sculpted Oni Demon Faceplate (Menpo)
  const facePlate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.58), obsidianMat);
  facePlate.position.set(0, -0.04, 0.16);
  headGroup.add(facePlate);

  // Glowing Fierce Crimson Slit Eyes
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.085, 0.08), crimsonGlowMat);
    eye.position.set(side * 0.18, 0.05, 0.46);
    eye.rotation.z = side * 0.24;
    headGroup.add(eye);

    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.09), emberHotMat);
    pupil.position.set(side * 0.17, 0.05, 0.47);
    pupil.rotation.z = side * 0.24;
    headGroup.add(pupil);

    // Oni golden tusks / fangs
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.19, 5), goldMetalMat);
    fang.position.set(side * 0.19, -0.18, 0.46);
    fang.rotation.x = 0.22;
    fang.rotation.z = -side * 0.15;
    headGroup.add(fang);
  }

  // Fierce crimson jaw grill
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.14), crimsonArmorMat);
  jaw.position.set(0, -0.22, 0.42);
  headGroup.add(jaw);

  // Grand Golden Crescent Moon Maedate Crest
  const crescent = new THREE.Mesh(
    new THREE.TorusGeometry(0.54, 0.065, 8, 22, Math.PI * 1.15),
    goldMetalMat,
  );
  crescent.position.set(0, 0.68, 0.42);
  crescent.rotation.z = Math.PI * 0.92;
  headGroup.add(crescent);

  const crestGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), crimsonGlowMat);
  crestGem.position.set(0, 0.3, 0.56);
  headGroup.add(crestGem);

  // Massive Twin Swept Oni Horns
  for (const side of [-1, 1]) {
    const hornCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.34, 0.36, 0.18),
      new THREE.Vector3(side * 0.72, 0.72, 0.26),
      new THREE.Vector3(side * 0.92, 1.24, 0.12),
    ]);
    const hornGeo = new THREE.TubeGeometry(hornCurve, 10, 0.075, 7, false);
    const horn = new THREE.Mesh(hornGeo, goldMetalMat);
    horn.castShadow = true;
    headGroup.add(horn);

    const hornTip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.28, 6), goldMetalMat);
    hornTip.position.set(side * 0.94, 1.34, 0.08);
    hornTip.rotation.z = -side * 0.26;
    headGroup.add(hornTip);
  }
  body.add(headGroup);

  // --- Flowing Segmented Crimson War Cape ---
  const capeSegments: THREE.Group[] = [];
  let capeParent: THREE.Object3D = body;
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Group();
    if (i === 0) seg.position.set(0, 2.95, -0.68);
    else seg.position.set(0, -0.58, -0.04);

    const wTop = 1.48 + i * 0.16;
    const wBot = 1.62 + i * 0.18;
    const cloth = new THREE.Mesh(new THREE.CylinderGeometry(wTop * 0.5, wBot * 0.5, 0.62, 4, 1, true, Math.PI * 0.75, Math.PI * 0.5), capeMat);
    cloth.scale.set(1.6, 1, 0.25);
    cloth.position.y = -0.3;
    seg.add(cloth);

    if (i === 3) {
      const hem = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.06), goldMetalMat);
      hem.position.set(0, -0.6, -0.15);
      seg.add(hem);
    }

    capeParent.add(seg);
    capeSegments.push(seg);
    capeParent = seg;
  }

  // --- Articulated Right Arm + Masterwork Curved Obsidian-Crimson Odachi ---
  const rightArm = new THREE.Group();
  rightArm.position.set(1.25, 2.66, 0.05);

  const rUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.72, 8), obsidianMat);
  rUpper.position.y = -0.34;
  rUpper.castShadow = true;
  rightArm.add(rUpper);

  const rElbow = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), goldMetalMat);
  rElbow.position.set(0.08, -0.7, -0.06);
  rightArm.add(rElbow);

  const rGauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.19, 0.68, 8), forgedSteelMat);
  rGauntlet.position.set(0, -1.04, 0.08);
  rGauntlet.rotation.x = -0.18;
  rGauntlet.castShadow = true;
  rightArm.add(rGauntlet);

  const rFist = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.28), obsidianMat);
  rFist.position.set(0, -1.38, 0.16);
  rightArm.add(rFist);

  // Masterwork Curved Great Odachi Katana
  const odachi = new THREE.Group();
  odachi.position.set(0, -1.36, 0.24);
  odachi.rotation.x = Math.PI * 0.44;

  // Long two-handed wrapped hilt (tsuka) & pommel (kashira)
  const oHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.072, 1.05, 8), crimsonArmorMat);
  oHilt.position.y = -0.18;
  odachi.add(oHilt);
  for (let w = 0; w < 5; w++) {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.016, 5, 10), goldMetalMat);
    wrap.rotation.x = Math.PI * 0.5;
    wrap.position.y = -0.58 + w * 0.2;
    odachi.add(wrap);
  }
  const oPommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), goldMetalMat);
  oPommel.position.y = -0.74;
  odachi.add(oPommel);

  // Ornate Golden Tsuba Handguard
  const oTsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.065, 10), goldMetalMat);
  oTsuba.position.y = 0.36;
  odachi.add(oTsuba);
  const oCollar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.11), goldMetalMat);
  oCollar.position.y = 0.45;
  odachi.add(oCollar);

  // Multi-segment gently curved Forged Obsidian Blade + Molten Crimson Edge
  const bladeSegs = [
    { y: 1.05, z: 0.0, len: 1.18, w: 0.21, tilt: 0.02 },
    { y: 2.18, z: -0.05, len: 1.15, w: 0.19, tilt: 0.06 },
    { y: 3.22, z: -0.14, len: 1.02, w: 0.16, tilt: 0.11 },
  ];
  for (const s of bladeSegs) {
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.075, s.len, s.w), forgedSteelMat);
    spine.position.set(0, s.y, s.z - 0.02);
    spine.rotation.x = s.tilt;
    spine.castShadow = true;
    odachi.add(spine);

    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.04, s.len + 0.02, 0.08), crimsonGlowMat);
    edge.position.set(0, s.y, s.z + s.w * 0.52);
    edge.rotation.x = s.tilt;
    odachi.add(edge);

    const hotLine = new THREE.Mesh(new THREE.BoxGeometry(0.082, s.len * 0.9, 0.028), emberHotMat);
    hotLine.position.set(0, s.y, s.z + 0.02);
    hotLine.rotation.x = s.tilt;
    odachi.add(hotLine);
  }
  const bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.48, 4), crimsonGlowMat);
  bladeTip.position.set(0, 3.92, -0.22);
  bladeTip.rotation.x = 0.16;
  bladeTip.scale.set(0.45, 1.0, 1.0);
  odachi.add(bladeTip);

  rightArm.add(odachi);
  body.add(rightArm);

  // --- Articulated Left Arm with Armored Vambrace ---
  const leftArm = new THREE.Group();
  leftArm.position.set(-1.25, 2.66, 0.05);

  const lUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.72, 8), obsidianMat);
  lUpper.position.y = -0.34;
  lUpper.castShadow = true;
  leftArm.add(lUpper);

  const lElbow = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), goldMetalMat);
  lElbow.position.set(-0.08, -0.7, -0.06);
  leftArm.add(lElbow);

  const lGauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.19, 0.68, 8), forgedSteelMat);
  lGauntlet.position.set(0, -1.04, 0.1);
  lGauntlet.rotation.x = -0.22;
  lGauntlet.castShadow = true;
  leftArm.add(lGauntlet);

  const lBuckler = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.56, 0.34), crimsonArmorMat);
  lBuckler.position.set(-0.19, -1.02, 0.12);
  leftArm.add(lBuckler);

  const lFist = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.28), obsidianMat);
  lFist.position.set(0, -1.38, 0.18);
  leftArm.add(lFist);
  body.add(leftArm);

  // --- Subtle Samurai Parry Guard Glint Arc (visible only while actively guarding/parrying) ---
  const guardAuraMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const guardAuraMesh = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.48, 24, 1, -Math.PI * 0.42, Math.PI * 0.84),
    guardAuraMat,
  );
  guardAuraMesh.position.set(0, 2.22, 1.32);
  guardAuraMesh.visible = false;
  body.add(guardAuraMesh);

  const pos = new THREE.Vector3(SHRINE_ARENA.x, SHRINE_ARENA.plateauY, SHRINE_ARENA.z);
  const homeYaw = Math.atan2(-SHRINE_ARENA.x, -SHRINE_ARENA.z);
  root.position.copy(pos);
  root.rotation.y = homeYaw;
  scene.add(root);

  return {
    id: 'kurogane',
    title: 'KUROGANE · SHRINE WARDEN',
    group: root,
    bodyGroup: body,
    rightArm,
    leftArm,
    leftLeg,
    rightLeg,
    headGroup,
    coreMesh,
    coreRing,
    capeSegments,
    odachi,
    guardAuraMesh,
    parryCooldown: 1.8,
    swingDuration: 0.36,
    swingHitDone: false,
    hitFlashMat: [obsidianMat, crimsonArmorMat],
    pos,
    homePos: pos.clone(),
    homeYaw,
    yaw: homeYaw,
    hp: 820,
    maxHp: 820,
    phase: 1,
    engaged: false,
    dead: false,
    state: 'IDLE',
    stateTimer: 0,
    attackCooldown: 1.2,
    targetPos: new THREE.Vector3(),
    leapStartPos: new THREE.Vector3(),
    chargeDir: new THREE.Vector3(),
    hitFlashTimer: 0,
    telegraphs: [],
    shockwaves: [],
    pillars: [],
  };
}

export function clearKuroganeHazards(scene: THREE.Scene, kurogane: KuroganeBoss) {
  kurogane.telegraphs.forEach((t) => {
    scene.remove(t.mesh);
    disposeObject3D(t.mesh);
  });
  kurogane.telegraphs = [];
  kurogane.shockwaves.forEach((s) => {
    scene.remove(s.group);
    disposeObject3D(s.group);
  });
  kurogane.shockwaves = [];
  kurogane.pillars.forEach((p) => {
    scene.remove(p.group);
    disposeObject3D(p.group);
  });
  kurogane.pillars = [];
  kurogane.guardAuraMesh.visible = false;
}

export function resetKurogane(kurogane: KuroganeBoss, ctx: BossContext) {
  clearKuroganeHazards(ctx.scene, kurogane);
  kurogane.engaged = false;
  kurogane.hp = kurogane.maxHp;
  kurogane.phase = 1;
  kurogane.state = 'RETURNING';
  kurogane.attackCooldown = 1.0;
  kurogane.parryCooldown = 1.8;
  kurogane.swingHitDone = false;
  kurogane.bodyGroup.rotation.set(0, 0, 0);
  kurogane.bodyGroup.position.set(0, 0, 0);
  kurogane.odachi.rotation.set(Math.PI * 0.44, 0, 0);
  ctx.hideBossHUD();
  if (!ctx.anyOtherBossEngaged('kurogane')) ctx.audio.setMusicTrack('explore');
}

const _parryClashMid = new THREE.Vector3();

/**
 * Evaluates Kurogane's Samurai Parry / Shield-Deflect mechanic against incoming player strikes.
 * - Light strikes against GUARD_STANCE (or reactive deflect when facing player) -> 'parried' + counter-riposte!
 * - Heavy finisher (Combo 3) or E-Skill Wave against GUARD_STANCE -> 'guard_break' + STAGGER punish window!
 */
export function tryKuroganeParry(
  kurogane: KuroganeBoss,
  isHeavyOrSkill: boolean,
  ctx: BossContext,
): 'parried' | 'guard_break' | 'hit' {
  if (kurogane.dead || !kurogane.engaged) return 'hit';
  if (kurogane.state === 'STAGGER') return 'hit';

  const toPX = ctx.playerPos.x - kurogane.pos.x;
  const toPZ = ctx.playerPos.z - kurogane.pos.z;
  let angleDiff = Math.atan2(toPX, toPZ) - kurogane.yaw;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

  const isGuarding = kurogane.state === 'GUARD_STANCE';
  const canReactiveParry =
    !isHeavyOrSkill &&
    (kurogane.state === 'CHASE' || kurogane.state === 'RECOVER') &&
    kurogane.parryCooldown <= 0 &&
    Math.abs(angleDiff) < 1.95 &&
    Math.random() < (kurogane.phase === 2 ? 0.46 : 0.36);

  // Heavy combo finisher or E-Skill shatters Kurogane's active Samurai Guard Stance!
  if (isGuarding && isHeavyOrSkill) {
    kurogane.guardAuraMesh.visible = false;
    kurogane.state = 'STAGGER';
    kurogane.stateTimer = 1.25;
    kurogane.parryCooldown = 5.2;
    kurogane.attackCooldown = 1.1;
    _parryClashMid.lerpVectors(kurogane.pos, ctx.playerPos, 0.48);
    ctx.audio.playGuardBreak();
    ctx.vfx.spawnParryClash(_parryClashMid, 0x67e8f9, true);
    ctx.vfx.spawnCombatCallout(kurogane.pos, 'GUARD BREAK!', 'guard-break');
    ctx.vfx.hitStopTimer = 0.08;
    ctx.vfx.triggerShake(0.38);
    return 'guard_break';
  }

  // Samurai Odachi Parry Deflect!
  if (isGuarding || canReactiveParry) {
    kurogane.yaw = Math.atan2(toPX, toPZ);
    kurogane.guardAuraMesh.visible = true;
    kurogane.parryCooldown = kurogane.phase === 2 ? 2.8 : 4.0;
    kurogane.state = 'PARRY_RIPOSTE_WINDUP';
    kurogane.stateTimer = kurogane.phase === 2 ? 0.34 : 0.40;
    kurogane.swingHitDone = false;

    // Immediate defensive steel-clash pose snapshot (damps smoothly into coiled riposte)
    kurogane.rightArm.rotation.set(-1.18, 0.42, 0.65);
    kurogane.leftArm.rotation.set(-1.12, -0.35, -0.58);
    kurogane.odachi.rotation.set(Math.PI * 0.22, 0.15, -0.95);

    _parryClashMid.lerpVectors(kurogane.pos, ctx.playerPos, 0.52);
    ctx.audio.playBossParry();
    ctx.vfx.spawnParryClash(_parryClashMid, 0xfef08a, false);
    ctx.vfx.spawnCombatCallout(kurogane.pos, 'PARRIED!', 'parry');
    ctx.vfx.hitStopTimer = 0.068;
    ctx.vfx.triggerShake(0.26);

    // Animated molten-gold telegraph for his incoming counter-riposte so the player can dash!
    const ripGeo = new THREE.CircleGeometry(6.1, 24, -Math.PI * 0.36 + Math.PI * 0.5, Math.PI * 0.72);
    const ripMat = createTelegraphMaterial('crimson', true);
    ripMat.uniforms.uColorBase.value.setHex(0xf59e0b);
    ripMat.uniforms.uColorHot.value.setHex(0xfef08a);
    const ripTele = new THREE.Mesh(ripGeo, ripMat);
    ripTele.position.set(kurogane.pos.x, SHRINE_ARENA.plateauY + 0.13, kurogane.pos.z);
    ripTele.rotation.order = 'YXZ';
    ripTele.rotation.y = kurogane.yaw;
    ripTele.rotation.x = Math.PI / 2;
    ctx.scene.add(ripTele);
    kurogane.telegraphs.push({ mesh: ripTele, mat: ripMat, age: 0, duration: kurogane.stateTimer });
    return 'parried';
  }

  return 'hit';
}

export function animateKuroganeAmbient(kurogane: KuroganeBoss, elapsed: number, strideAmt = 0) {
  kurogane.coreMesh.rotation.y = elapsed * 2.6;
  kurogane.coreRing.rotation.z = -elapsed * 2.2;
  if (strideAmt > 0.02) {
    const stride = Math.sin(elapsed * 7.6) * strideAmt;
    kurogane.leftLeg.rotation.x = stride * 0.46;
    kurogane.rightLeg.rotation.x = -stride * 0.46;
  } else {
    kurogane.leftLeg.rotation.x *= 0.85;
    kurogane.rightLeg.rotation.x *= 0.85;
  }
  for (let i = 0; i < kurogane.capeSegments.length; i++) {
    const wave = Math.sin(elapsed * (3.6 + strideAmt * 3.5) - i * 0.75) * (0.07 + strideAmt * 0.14);
    kurogane.capeSegments[i].rotation.x = (i === 0 ? 0.18 : 0.04) + strideAmt * 0.14 + wave;
  }
}

export function updateKurogane(kurogane: KuroganeBoss, dt: number, elapsed: number, ctx: BossContext) {
  if (kurogane.dead) return;

  if (kurogane.parryCooldown > 0) {
    kurogane.parryCooldown = Math.max(0, kurogane.parryCooldown - dt);
  }

  if (kurogane.hitFlashTimer > 0) {
    kurogane.hitFlashTimer -= dt;
    kurogane.hitFlashMat[0].emissive.setHex(kurogane.hitFlashTimer > 0 ? 0xffffff : 0x000000);
    kurogane.hitFlashMat[0].emissiveIntensity = kurogane.hitFlashTimer > 0 ? 0.55 : 0;
  }

  if (ctx.bossIntroActive) {
    kurogane.guardAuraMesh.visible = false;
    animateKuroganeAmbient(kurogane, elapsed, 0.25);
    return;
  }

  const pDist = Math.hypot(ctx.playerPos.x - SHRINE_ARENA.x, ctx.playerPos.z - SHRINE_ARENA.z);
  const inArena = pDist < SHRINE_ARENA.engageDist && ctx.playerPos.y > 9.5 && !ctx.playerDead;
  const leftArena = pDist > SHRINE_ARENA.leashDist || ctx.playerPos.y < 8.0 || ctx.playerDead;

  if (!kurogane.engaged && inArena) {
    if (ctx.tryStartBossIntro('kurogane')) return;
    kurogane.engaged = true;
    kurogane.state = 'CHASE';
    kurogane.attackCooldown = 0.8;
    kurogane.parryCooldown = 1.6;
    ctx.showBossHUD(kurogane, 'theme-crimson');
    ctx.audio.setMusicTrack('kurogane');
    ctx.audio.playBossRoar();
  } else if (kurogane.engaged && leftArena) {
    resetKurogane(kurogane, ctx);
  }

  const addKuroTelegraph = (
    geo: THREE.BufferGeometry,
    x: number,
    z: number,
    rotY = 0,
    duration = 0.65,
    isRadial = true,
  ) => {
    const mat = createTelegraphMaterial('crimson', isRadial);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, SHRINE_ARENA.plateauY + 0.12, z);
    m.rotation.order = 'YXZ';
    m.rotation.y = rotY;
    m.rotation.x = Math.PI / 2;
    ctx.scene.add(m);
    kurogane.telegraphs.push({ mesh: m, mat, age: 0, duration });
    return m;
  };

  for (let i = 0; i < kurogane.telegraphs.length; i++) {
    const t = kurogane.telegraphs[i];
    t.age += dt;
    t.mat.uniforms.uTime.value = elapsed;
    t.mat.uniforms.uProgress.value = clamp(t.age / Math.max(0.1, t.duration), 0, 1);
  }

  for (let i = kurogane.shockwaves.length - 1; i >= 0; i--) {
    const sw = kurogane.shockwaves[i];
    sw.radius += 16.0 * dt;
    updateShockwaveVfx(sw, 19.0, elapsed);
    const pd = Math.hypot(ctx.playerPos.x - sw.x, ctx.playerPos.z - sw.z);
    if (!sw.hitPlayer && Math.abs(pd - sw.radius) < 1.15 && ctx.playerPos.y < SHRINE_ARENA.plateauY + 1.1) {
      sw.hitPlayer = true;
      ctx.damagePlayer(18);
    }
    if (sw.radius > 19.0) {
      ctx.scene.remove(sw.group);
      disposeObject3D(sw.group);
      kurogane.shockwaves.splice(i, 1);
    }
  }

  for (let i = kurogane.pillars.length - 1; i >= 0; i--) {
    const pil = kurogane.pillars[i];
    pil.timer -= dt;
    if (pil.timer <= 0 && !pil.erupted) {
      pil.erupted = true;
      pil.group.visible = true;
      pil.group.scale.set(0.6, 0.15, 0.6);
      ctx.audio.playBossSlam();
      ctx.vfx.triggerShake(0.28);
      ctx.vfx.spawnBurst(new THREE.Vector3(pil.x, SHRINE_ARENA.plateauY + 0.8, pil.z), 0xfbbf24, 14, 2.5);
      ctx.vfx.spawnBurst(new THREE.Vector3(pil.x, SHRINE_ARENA.plateauY + 1.2, pil.z), 0xf43f5e, 10, 2.0);
      if (Math.hypot(ctx.playerPos.x - pil.x, ctx.playerPos.z - pil.z) < 2.6) ctx.damagePlayer(22);
    }
    if (pil.erupted) {
      updateEmberPillarVfx(pil, dt, elapsed);
      if (pil.fade <= 0) {
        ctx.scene.remove(pil.group);
        disposeObject3D(pil.group);
        kurogane.pillars.splice(i, 1);
      }
    }
  }

  const toPX = ctx.playerPos.x - kurogane.pos.x;
  const toPZ = ctx.playerPos.z - kurogane.pos.z;
  const distP = Math.hypot(toPX, toPZ);
  const speedMult = kurogane.phase === 2 ? 1.32 : 1.0;
  let strideAmt = 0;

  // Target bone angles smoothed each frame for authentic weighted samurai combat
  let tBodyY = 0;
  let tBodyPitch = 0;
  let tBodyTwist = 0;
  let tBodyRoll = 0;
  let tHeadPitch = 0;
  let tHeadYaw = 0;
  let tRArmX = 0.16;
  let tRArmY = 0;
  let tRArmZ = -0.1;
  let tLArmX = -0.14;
  let tLArmY = 0;
  let tLArmZ = 0.12;
  let tOdachiX = Math.PI * 0.44;
  let tOdachiY = 0;
  let tOdachiZ = 0;
  let dampRate = 10;

  const showGuardVisual = kurogane.state === 'GUARD_STANCE';
  kurogane.guardAuraMesh.visible = showGuardVisual;
  if (showGuardVisual) {
    kurogane.guardAuraMesh.rotation.z = Math.sin(elapsed * 6.5) * 0.12;
    const gMat = kurogane.guardAuraMesh.material as THREE.MeshBasicMaterial;
    gMat.opacity = 0.34 + Math.sin(elapsed * 9.0) * 0.12;
  }

  if (kurogane.state === 'IDLE') {
    const breath = Math.sin(elapsed * 2.2);
    tBodyY = breath * 0.055;
    tBodyTwist = -0.16;
    tRArmX = 0.16 + breath * 0.04;
    tRArmZ = -0.14;
    tLArmX = -0.16 - breath * 0.03;
    tLArmZ = 0.12;
    tOdachiX = Math.PI * 0.44;
    tOdachiZ = -0.12;
    const targetIdleYaw = distP < 72 ? Math.atan2(toPX, toPZ) : kurogane.homeYaw;
    kurogane.yaw = dampAngle(kurogane.yaw, targetIdleYaw, 3.8, dt);
    dampRate = 7;
  } else if (kurogane.state === 'RETURNING') {
    const dx = kurogane.homePos.x - kurogane.pos.x;
    const dz = kurogane.homePos.z - kurogane.pos.z;
    const d = Math.hypot(dx, dz);
    strideAmt = 0.85;
    tBodyPitch = 0.09;
    tBodyY = Math.abs(Math.sin(elapsed * 7.6)) * 0.09;
    if (d < 0.4) {
      kurogane.pos.copy(kurogane.homePos);
      kurogane.yaw = kurogane.homeYaw;
      kurogane.state = 'IDLE';
    } else {
      kurogane.pos.x += (dx / d) * 8.0 * dt;
      kurogane.pos.z += (dz / d) * 8.0 * dt;
      kurogane.yaw = dampAngle(kurogane.yaw, Math.atan2(dx, dz), 8, dt);
    }
  } else if (kurogane.state === 'CHASE') {
    kurogane.yaw = dampAngle(kurogane.yaw, Math.atan2(toPX, toPZ), 9.5, dt);
    if (distP > 4.2) {
      kurogane.pos.x += (toPX / distP) * (4.7 * speedMult) * dt;
      kurogane.pos.z += (toPZ / distP) * (4.7 * speedMult) * dt;
      strideAmt = 1.0;
    }
    const walkOsc = Math.sin(elapsed * 7.6) * strideAmt;
    tBodyY = Math.abs(walkOsc) * 0.11 - 0.05;
    tBodyPitch = 0.12 * strideAmt + 0.04;
    tBodyTwist = -0.22 + walkOsc * 0.14;
    tBodyRoll = -walkOsc * 0.05;
    // Waki-gamae poised samurai battle stance
    tRArmX = 0.28 - walkOsc * 0.12;
    tRArmY = -0.24;
    tRArmZ = -0.22;
    tLArmX = -0.42 + walkOsc * 0.18;
    tLArmZ = 0.18;
    tOdachiX = Math.PI * 0.36;
    tOdachiZ = -0.24;
    dampRate = 11;

    kurogane.attackCooldown -= dt * speedMult;
    if (kurogane.attackCooldown <= 0) {
      const roll = Math.random();
      if (distP < 7.8 && kurogane.parryCooldown <= 0 && roll < (kurogane.phase === 2 ? 0.28 : 0.24)) {
        // Intentional Samurai Guard / Parry Stance!
        kurogane.state = 'GUARD_STANCE';
        kurogane.stateTimer = kurogane.phase === 2 ? 1.05 : 1.25;
        ctx.audio.playKatanaDraw();
      } else if (kurogane.phase === 2 && roll < 0.46) {
        kurogane.state = 'PILLAR_CAST';
        kurogane.stateTimer = 1.25;
        ctx.audio.playBossWindup();
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * Math.PI * 2 + Math.random() * 0.6;
          const rad = k === 0 ? 0 : 6 + Math.random() * 9;
          const px =
            k === 0
              ? clamp(ctx.playerPos.x, SHRINE_ARENA.x - 18, SHRINE_ARENA.x + 18)
              : SHRINE_ARENA.x + Math.cos(ang) * rad;
          const pz =
            k === 0
              ? clamp(ctx.playerPos.z, SHRINE_ARENA.z - 18, SHRINE_ARENA.z + 18)
              : SHRINE_ARENA.z + Math.sin(ang) * rad;
          addKuroTelegraph(new THREE.CircleGeometry(2.55, 28), px, pz, 0, 1.05, true);
          const pilVfx = createEmberPillarVfx(px, SHRINE_ARENA.plateauY, pz, 1.05);
          ctx.scene.add(pilVfx.group);
          kurogane.pillars.push(pilVfx);
        }
      } else if (distP < 6.4 || roll < 0.52) {
        kurogane.state = 'CLEAVE_WINDUP';
        kurogane.stateTimer = 0.54;
        kurogane.swingHitDone = false;
        ctx.audio.playBossWindup();
        addKuroTelegraph(
          new THREE.CircleGeometry(6.0, 24, -Math.PI * 0.35 + Math.PI * 0.5, Math.PI * 0.7),
          kurogane.pos.x,
          kurogane.pos.z,
          kurogane.yaw,
          0.54,
          true,
        );
      } else if (roll < 0.78) {
        kurogane.state = 'LEAP_WINDUP';
        kurogane.stateTimer = 0.52;
        kurogane.targetPos.set(ctx.playerPos.x, SHRINE_ARENA.plateauY, ctx.playerPos.z);
        const tdx = kurogane.targetPos.x - SHRINE_ARENA.x;
        const tdz = kurogane.targetPos.z - SHRINE_ARENA.z;
        const td = Math.hypot(tdx, tdz);
        if (td > SHRINE_ARENA.bossMaxDist) {
          kurogane.targetPos.x = SHRINE_ARENA.x + (tdx / td) * SHRINE_ARENA.bossMaxDist;
          kurogane.targetPos.z = SHRINE_ARENA.z + (tdz / td) * SHRINE_ARENA.bossMaxDist;
        }
        kurogane.leapStartPos.copy(kurogane.pos);
        ctx.audio.playBossWindup();
        addKuroTelegraph(new THREE.CircleGeometry(3.8, 28), kurogane.targetPos.x, kurogane.targetPos.z, 0, 1.12, true);
      } else {
        kurogane.state = 'CHARGE_WINDUP';
        kurogane.stateTimer = 0.68;
        kurogane.swingHitDone = false;
        kurogane.chargeDir.set(toPX, 0, toPZ).normalize();
        kurogane.yaw = Math.atan2(kurogane.chargeDir.x, kurogane.chargeDir.z);
        ctx.audio.playBossWindup();
        const rect = new THREE.PlaneGeometry(3.2, 14.0);
        rect.translate(0, 7.0, 0);
        addKuroTelegraph(rect, kurogane.pos.x, kurogane.pos.z, kurogane.yaw, 0.68, false);
      }
    }
  } else if (kurogane.state === 'GUARD_STANCE') {
    // Grounded samurai defensive guard — tracks player with blade diagonally shielded across chest
    kurogane.yaw = dampAngle(kurogane.yaw, Math.atan2(toPX, toPZ), 11, dt);
    tBodyY = -0.22;
    tBodyPitch = 0.14;
    tBodyTwist = -0.34;
    tHeadYaw = 0.28;
    tRArmX = -1.16;
    tRArmY = 0.36;
    tRArmZ = 0.56;
    tLArmX = -1.04;
    tLArmY = -0.32;
    tLArmZ = -0.44;
    tOdachiX = Math.PI * 0.22;
    tOdachiY = 0.14;
    tOdachiZ = -0.92;
    dampRate = 16;

    kurogane.stateTimer -= dt;
    if (kurogane.stateTimer <= 0) {
      kurogane.parryCooldown = 2.6;
      if (distP < 6.4) {
        // Transition smoothly from guard into an aggressive cleave if player hovered nearby
        kurogane.state = 'CLEAVE_WINDUP';
        kurogane.stateTimer = 0.48;
        kurogane.swingHitDone = false;
        ctx.audio.playBossWindup();
        addKuroTelegraph(
          new THREE.CircleGeometry(6.0, 24, -Math.PI * 0.35 + Math.PI * 0.5, Math.PI * 0.7),
          kurogane.pos.x,
          kurogane.pos.z,
          kurogane.yaw,
          0.48,
          true,
        );
      } else {
        kurogane.state = 'CHASE';
        kurogane.attackCooldown = 0.55;
      }
    }
  } else if (kurogane.state === 'PARRY_RIPOSTE_WINDUP') {
    // Tight coiled Iaijutsu counter-stance immediately after deflecting the player's blade
    kurogane.yaw = dampAngle(kurogane.yaw, Math.atan2(toPX, toPZ), 10, dt);
    tBodyY = -0.28;
    tBodyPitch = 0.18;
    tBodyTwist = -0.72;
    tHeadYaw = 0.52;
    tRArmX = -1.78;
    tRArmY = -0.42;
    tRArmZ = -0.48;
    tLArmX = -0.82;
    tLArmZ = 0.42;
    tOdachiX = Math.PI * 0.54;
    tOdachiZ = -0.36;
    dampRate = 18;

    kurogane.stateTimer -= dt;
    if (kurogane.stateTimer <= 0) {
      clearKuroganeHazards(ctx.scene, kurogane);
      kurogane.state = 'PARRY_RIPOSTE_SLASH';
      kurogane.swingDuration = 0.34;
      kurogane.stateTimer = kurogane.swingDuration;
      kurogane.swingHitDone = false;
      ctx.audio.playSwordSwing(3);
    }
  } else if (kurogane.state === 'PARRY_RIPOSTE_SLASH') {
    kurogane.stateTimer -= dt;
    const p = clamp(1.0 - kurogane.stateTimer / kurogane.swingDuration, 0, 1);
    const whip = 1.0 - Math.pow(1.0 - p, 3.0);

    // Explosive forward samurai counter-step during the first half of the slash
    if (p < 0.52) {
      const fwdX = Math.sin(kurogane.yaw);
      const fwdZ = Math.cos(kurogane.yaw);
      const stepSpeed = (1.0 - p / 0.52) * 14.5;
      kurogane.pos.x += fwdX * stepSpeed * dt;
      kurogane.pos.z += fwdZ * stepSpeed * dt;
      strideAmt = 1.25;
    }

    tBodyY = lerp(-0.26, -0.06, whip);
    tBodyPitch = lerp(0.16, 0.28, whip);
    tBodyTwist = lerp(-0.72, 0.86, whip);
    tHeadYaw = -tBodyTwist * 0.65;
    tRArmX = lerp(-1.78, 1.08, whip);
    tRArmY = lerp(-0.42, 0.58, whip);
    tRArmZ = lerp(-0.48, 0.62, whip);
    tLArmX = lerp(-0.82, 0.45, whip);
    tLArmZ = lerp(0.42, -0.38, whip);
    tOdachiX = lerp(Math.PI * 0.54, Math.PI * 0.28, whip);
    tOdachiZ = lerp(-0.36, 0.55, whip);
    dampRate = 28;

    if (!kurogane.swingHitDone && p >= 0.24) {
      kurogane.swingHitDone = true;
      ctx.audio.playBossRoar();
      ctx.vfx.spawnSlashArc(kurogane.pos, kurogane.yaw, 6.4, 0xfacc15, 0.16, 0.34, 0.28, 1, 1.85);
      ctx.vfx.spawnSlashArc(kurogane.pos, kurogane.yaw, 5.9, 0xf43f5e, -0.1, -0.22, 0.26, -1, 1.7);
      ctx.vfx.triggerShake(0.32);
      if (distP < 6.4) {
        let diff = Math.atan2(toPX, toPZ) - kurogane.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) < 1.25) ctx.damagePlayer(22);
      }
    }

    if (kurogane.stateTimer <= 0) {
      kurogane.state = 'RECOVER';
      kurogane.stateTimer = 0.62;
      kurogane.attackCooldown = 1.05;
    }
  } else if (kurogane.state === 'CLEAVE_WINDUP') {
    // Deep martial arts coil: weight shifts back, torso twists right, odachi lifted over right shoulder
    kurogane.yaw = dampAngle(kurogane.yaw, Math.atan2(toPX, toPZ), 4.2, dt);
    tBodyY = -0.16;
    tBodyPitch = -0.09;
    tBodyTwist = -0.64;
    tHeadYaw = 0.44;
    tRArmX = -2.18;
    tRArmY = -0.26;
    tRArmZ = -0.38;
    tLArmX = -0.92;
    tLArmZ = 0.32;
    tOdachiX = Math.PI * 0.56;
    tOdachiZ = -0.28;
    dampRate = 12;

    kurogane.stateTimer -= dt;
    if (kurogane.stateTimer <= 0) {
      clearKuroganeHazards(ctx.scene, kurogane);
      kurogane.state = 'CLEAVE_SWING';
      kurogane.swingDuration = 0.36;
      kurogane.stateTimer = kurogane.swingDuration;
      kurogane.swingHitDone = false;
      ctx.audio.playSwordSwing(3);
    }
  } else if (kurogane.state === 'CLEAVE_SWING') {
    kurogane.stateTimer -= dt;
    const p = clamp(1.0 - kurogane.stateTimer / kurogane.swingDuration, 0, 1);
    const whip = 1.0 - Math.pow(1.0 - p, 2.8);

    // Weighted forward step-in lunge as the great odachi whips through the cleave
    if (p < 0.48) {
      const fwdX = Math.sin(kurogane.yaw);
      const fwdZ = Math.cos(kurogane.yaw);
      const stepSpeed = (1.0 - p / 0.48) * 9.5;
      kurogane.pos.x += fwdX * stepSpeed * dt;
      kurogane.pos.z += fwdZ * stepSpeed * dt;
      strideAmt = 0.9;
    }

    tBodyY = lerp(-0.16, -0.08, whip);
    tBodyPitch = lerp(-0.09, 0.24, whip);
    tBodyTwist = lerp(-0.64, 0.78, whip);
    tHeadYaw = -tBodyTwist * 0.58;
    tRArmX = lerp(-2.18, 1.06, whip);
    tRArmY = lerp(-0.26, 0.52, whip);
    tRArmZ = lerp(-0.38, 0.58, whip);
    tLArmX = lerp(-0.92, 0.34, whip);
    tLArmZ = lerp(0.32, -0.26, whip);
    tOdachiX = lerp(Math.PI * 0.56, Math.PI * 0.26, whip);
    tOdachiZ = lerp(-0.28, 0.46, whip);
    dampRate = 26;

    if (!kurogane.swingHitDone && p >= 0.24) {
      kurogane.swingHitDone = true;
      ctx.audio.playBossRoar();
      ctx.vfx.spawnSlashArc(kurogane.pos, kurogane.yaw, 6.2, 0xf43f5e, 0.09, 0.22, 0.30, 1, 1.85);
      ctx.vfx.triggerShake(0.28);
      if (distP < 6.2) {
        let diff = Math.atan2(toPX, toPZ) - kurogane.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) < 1.15) ctx.damagePlayer(20);
      }
    }

    if (kurogane.stateTimer <= 0) {
      kurogane.state = 'RECOVER';
      kurogane.stateTimer = 0.65;
      kurogane.attackCooldown = 1.25;
    }
  } else if (kurogane.state === 'LEAP_WINDUP') {
    // Heavy crouched coil before vaulting skyward
    kurogane.yaw = dampAngle(kurogane.yaw, Math.atan2(kurogane.targetPos.x - kurogane.pos.x, kurogane.targetPos.z - kurogane.pos.z), 10, dt);
    tBodyY = -0.44;
    tBodyPitch = 0.34;
    tHeadPitch = -0.26;
    tRArmX = -1.65;
    tRArmZ = -0.28;
    tLArmX = -1.15;
    tLArmZ = 0.28;
    tOdachiX = Math.PI * 0.52;
    dampRate = 13;

    kurogane.stateTimer -= dt;
    if (kurogane.stateTimer <= 0) {
      kurogane.state = 'LEAP_AIR';
      kurogane.stateTimer = 0.60;
      ctx.audio.playJump();
    }
  } else if (kurogane.state === 'LEAP_AIR') {
    kurogane.stateTimer -= dt;
    const t = clamp(1.0 - kurogane.stateTimer / 0.60, 0, 1);
    kurogane.pos.x = lerp(kurogane.leapStartPos.x, kurogane.targetPos.x, t);
    kurogane.pos.z = lerp(kurogane.leapStartPos.z, kurogane.targetPos.z, t);
    kurogane.pos.y = SHRINE_ARENA.plateauY + Math.sin(t * Math.PI) * 8.5;

    // Two-stage aerial katana plunge: raise high at apex, then slam down vertically on final descent!
    if (t < 0.64) {
      tBodyPitch = -0.18;
      tRArmX = -2.68;
      tRArmZ = 0.14;
      tLArmX = -2.32;
      tLArmZ = -0.14;
      tOdachiX = Math.PI * 0.58;
      kurogane.leftLeg.rotation.x = -0.58;
      kurogane.rightLeg.rotation.x = 0.42;
      dampRate = 14;
    } else {
      const plunge = clamp((t - 0.64) / 0.36, 0, 1);
      tBodyPitch = lerp(-0.18, 0.44, plunge);
      tRArmX = lerp(-2.68, 0.95, plunge);
      tLArmX = lerp(-2.32, 0.58, plunge);
      tOdachiX = lerp(Math.PI * 0.58, Math.PI * 0.22, plunge);
      dampRate = 24;
    }

    if (kurogane.stateTimer <= 0) {
      kurogane.pos.y = SHRINE_ARENA.plateauY;
      kurogane.bodyGroup.position.y = -0.38; // weighted landing shock compression
      clearKuroganeHazards(ctx.scene, kurogane);
      ctx.audio.playBossSlam();
      ctx.vfx.triggerShake(0.44);
      ctx.vfx.spawnBurst(kurogane.pos, 0xf43f5e, 20, 3.0);
      ctx.vfx.spawnBurst(kurogane.pos, 0xfef08a, 12, 2.2);
      if (Math.hypot(ctx.playerPos.x - kurogane.pos.x, ctx.playerPos.z - kurogane.pos.z) < 4.0) {
        ctx.damagePlayer(24);
      }
      const swVfx = createShockwaveVfx(kurogane.pos.x, SHRINE_ARENA.plateauY + 0.1, kurogane.pos.z, 'crimson');
      ctx.scene.add(swVfx.group);
      kurogane.shockwaves.push(swVfx);
      kurogane.state = 'RECOVER';
      kurogane.stateTimer = 0.85;
      kurogane.attackCooldown = 1.5;
    }
  } else if (kurogane.state === 'CHARGE_WINDUP') {
    // Low Iaijutsu samurai draw-crouch before explosive forward dash
    tBodyY = -0.38;
    tBodyPitch = 0.34;
    tBodyTwist = -0.52;
    tHeadYaw = 0.42;
    tHeadPitch = -0.22;
    tRArmX = 0.88;
    tRArmY = -0.35;
    tRArmZ = -0.26;
    tLArmX = -0.78;
    tLArmZ = 0.36;
    tOdachiX = Math.PI * 0.62;
    dampRate = 13;

    kurogane.stateTimer -= dt;
    if (kurogane.stateTimer <= 0) {
      clearKuroganeHazards(ctx.scene, kurogane);
      kurogane.state = 'CHARGE_RUSH';
      kurogane.stateTimer = 0.45;
      kurogane.swingHitDone = false;
      ctx.audio.playDash();
    }
  } else if (kurogane.state === 'CHARGE_RUSH') {
    kurogane.pos.x += kurogane.chargeDir.x * 28.0 * dt;
    kurogane.pos.z += kurogane.chargeDir.z * 28.0 * dt;
    strideAmt = 1.45;
    kurogane.stateTimer -= dt;
    const p = clamp(1.0 - kurogane.stateTimer / 0.45, 0, 1);

    // Lean deeply forward while charging, then sweep blade across at the finish!
    tBodyY = -0.22;
    tBodyPitch = 0.36;
    tBodyTwist = lerp(-0.52, 0.72, Math.pow(p, 2.2));
    tRArmX = lerp(0.88, -0.35, Math.pow(p, 2.0));
    tRArmZ = lerp(-0.26, 0.52, Math.pow(p, 2.0));
    tLArmX = -0.55;
    tOdachiX = Math.PI * 0.48;
    dampRate = 20;

    if (!kurogane.swingHitDone && Math.hypot(ctx.playerPos.x - kurogane.pos.x, ctx.playerPos.z - kurogane.pos.z) < 2.35) {
      kurogane.swingHitDone = true;
      ctx.damagePlayer(22);
    }
    if (kurogane.stateTimer <= 0) {
      ctx.vfx.spawnSlashArc(kurogane.pos, kurogane.yaw, 5.2, 0xf43f5e, 0.14, -0.26, 0.24, -1, 1.6);
      kurogane.state = 'RECOVER';
      kurogane.stateTimer = 0.7;
      kurogane.attackCooldown = 1.3;
    }
  } else if (kurogane.state === 'PILLAR_CAST') {
    kurogane.stateTimer -= dt;
    const p = clamp(1.0 - kurogane.stateTimer / 1.25, 0, 1);
    if (p < 0.56) {
      // Raise odachi skyward channeling crimson energy
      tBodyY = 0.06;
      tBodyPitch = -0.14;
      tRArmX = -2.65;
      tRArmZ = 0.16;
      tLArmX = -2.15;
      tLArmZ = -0.18;
      tOdachiX = Math.PI * 0.52;
    } else {
      // Drive blade downward into the shrine floor as molten pillars erupt!
      tBodyY = -0.34;
      tBodyPitch = 0.36;
      tRArmX = 0.65;
      tRArmZ = 0.28;
      tLArmX = 0.42;
      tOdachiX = Math.PI * 0.92;
    }
    dampRate = 12;

    if (kurogane.stateTimer <= 0) {
      kurogane.telegraphs.forEach((t) => {
        ctx.scene.remove(t.mesh);
        disposeObject3D(t.mesh);
      });
      kurogane.telegraphs = [];
      kurogane.state = 'RECOVER';
      kurogane.stateTimer = 0.6;
      kurogane.attackCooldown = 1.4;
    }
  } else if (kurogane.state === 'STAGGER') {
    // Guard-broken stagger posture — wide-open chest, reeling back!
    const wobble = Math.sin(elapsed * 14.0) * 0.08;
    tBodyY = -0.18;
    tBodyPitch = -0.28;
    tBodyTwist = 0.36 + wobble;
    tBodyRoll = wobble * 0.8;
    tHeadPitch = -0.32;
    tRArmX = -0.45;
    tRArmZ = -0.95;
    tLArmX = -0.35;
    tLArmZ = 0.92;
    tOdachiX = Math.PI * 0.32;
    dampRate = 12;

    kurogane.stateTimer -= dt;
    if (kurogane.stateTimer <= 0) {
      kurogane.state = 'CHASE';
      kurogane.attackCooldown = 0.65;
    }
  } else if (kurogane.state === 'RECOVER') {
    tBodyY = 0;
    tBodyPitch = 0.04;
    tBodyTwist = -0.12;
    tRArmX = 0.2;
    tRArmZ = -0.14;
    tLArmX = -0.18;
    tLArmZ = 0.12;
    tOdachiX = Math.PI * 0.42;
    dampRate = 7.5;

    kurogane.stateTimer -= dt;
    if (kurogane.stateTimer <= 0) kurogane.state = 'CHASE';
  }

  // Smooth exponential damping across every Kurogane joint
  kurogane.bodyGroup.position.y = damp(kurogane.bodyGroup.position.y, tBodyY, dampRate, dt);
  kurogane.bodyGroup.rotation.x = damp(kurogane.bodyGroup.rotation.x, tBodyPitch, dampRate, dt);
  kurogane.bodyGroup.rotation.y = damp(kurogane.bodyGroup.rotation.y, tBodyTwist, dampRate, dt);
  kurogane.bodyGroup.rotation.z = damp(kurogane.bodyGroup.rotation.z, tBodyRoll, dampRate, dt);
  kurogane.headGroup.rotation.x = damp(kurogane.headGroup.rotation.x, tHeadPitch, dampRate, dt);
  kurogane.headGroup.rotation.y = damp(kurogane.headGroup.rotation.y, tHeadYaw, dampRate, dt);
  kurogane.rightArm.rotation.x = damp(kurogane.rightArm.rotation.x, tRArmX, dampRate, dt);
  kurogane.rightArm.rotation.y = damp(kurogane.rightArm.rotation.y, tRArmY, dampRate, dt);
  kurogane.rightArm.rotation.z = damp(kurogane.rightArm.rotation.z, tRArmZ, dampRate, dt);
  kurogane.leftArm.rotation.x = damp(kurogane.leftArm.rotation.x, tLArmX, dampRate, dt);
  kurogane.leftArm.rotation.y = damp(kurogane.leftArm.rotation.y, tLArmY, dampRate, dt);
  kurogane.leftArm.rotation.z = damp(kurogane.leftArm.rotation.z, tLArmZ, dampRate, dt);
  kurogane.odachi.rotation.x = damp(kurogane.odachi.rotation.x, tOdachiX, dampRate, dt);
  kurogane.odachi.rotation.y = damp(kurogane.odachi.rotation.y, tOdachiY, dampRate, dt);
  kurogane.odachi.rotation.z = damp(kurogane.odachi.rotation.z, tOdachiZ, dampRate, dt);

  const dx = kurogane.pos.x - SHRINE_ARENA.x;
  const dz = kurogane.pos.z - SHRINE_ARENA.z;
  const dist = Math.hypot(dx, dz);
  if (dist > SHRINE_ARENA.bossMaxDist) {
    kurogane.pos.x = SHRINE_ARENA.x + (dx / dist) * SHRINE_ARENA.bossMaxDist;
    kurogane.pos.z = SHRINE_ARENA.z + (dz / dist) * SHRINE_ARENA.bossMaxDist;
  }
  if (kurogane.state !== 'LEAP_AIR') kurogane.pos.y = SHRINE_ARENA.plateauY;
  kurogane.group.position.copy(kurogane.pos);
  kurogane.group.rotation.y = kurogane.yaw;
  if (kurogane.state !== 'LEAP_AIR') {
    animateKuroganeAmbient(kurogane, elapsed, strideAmt);
  }
}

// =========================================================================
// BOSS 2 — MIZUCHI, TIDE SOVEREIGN (Ethereal Aquatic Celestial Empress ~4.4m)
// =========================================================================
export function buildMizuchi(scene: THREE.Scene, toonGradientMap: THREE.DataTexture): MizuchiBoss {
  const toonMat = (hex: number, side: THREE.Side = THREE.FrontSide) => {
    const m = createToonMat(hex, toonGradientMap);
    m.side = side;
    return m;
  };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const waterBodyMat = new THREE.MeshToonMaterial({
    color: 0x38bdf8,
    emissive: 0x0369a1,
    emissiveIntensity: 0.42,
    transparent: true,
    opacity: 0.88,
    gradientMap: toonGradientMap,
    side: THREE.DoubleSide,
  });
  const royalSilkMat = toonMat(0x0c4a6e, THREE.DoubleSide);
  const spiritSkinMat = toonMat(0xdbf4ff);
  const goldFiligreeMat = new THREE.MeshStandardMaterial({
    color: 0xfcd34d,
    metalness: 0.86,
    roughness: 0.2,
  });
  const brightAquaMat = new THREE.MeshBasicMaterial({ color: 0xbef8ff });
  const aquaVeilMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
  });
  const sapphireOrbMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 0.55,
    metalness: 0.28,
    roughness: 0.14,
  });

  // --- Sculpted Swirling Liquid-Water Lower Gown / Vortex Tail (LatheGeometry) ---
  const gownPts = [
    new THREE.Vector2(0.05, 0.0),
    new THREE.Vector2(0.28, 0.35),
    new THREE.Vector2(0.62, 0.85),
    new THREE.Vector2(0.88, 1.38),
    new THREE.Vector2(0.56, 1.82),
    new THREE.Vector2(0.46, 2.02),
  ];
  const lowerGown = new THREE.Mesh(new THREE.LatheGeometry(gownPts, 16), waterBodyMat);
  lowerGown.castShadow = true;
  body.add(lowerGown);

  // Swirling aquatic vortex spiral base ring
  const vortexBaseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.08, 8, 28),
    aquaVeilMat,
  );
  vortexBaseRing.rotation.x = Math.PI * 0.5;
  vortexBaseRing.position.y = 0.72;
  body.add(vortexBaseRing);

  // 4 Graceful Draped Lotus-Fin Skirt Petals around the waist
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const petal = new THREE.Group();
    petal.position.set(Math.sin(ang) * 0.52, 1.92, Math.cos(ang) * 0.52);
    petal.rotation.y = ang;
    petal.rotation.x = -0.34;
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.25, 4), i % 2 === 0 ? royalSilkMat : aquaVeilMat);
    fin.rotation.x = Math.PI;
    fin.scale.set(1.0, 1.0, 0.22);
    fin.position.y = -0.58;
    petal.add(fin);
    body.add(petal);
  }

  // --- Contoured Celestial Bodice & Golden Filigree ---
  const bodicePts = [
    new THREE.Vector2(0.44, 0.0),
    new THREE.Vector2(0.52, 0.32),
    new THREE.Vector2(0.68, 0.72),
    new THREE.Vector2(0.58, 0.96),
    new THREE.Vector2(0.28, 1.06),
  ];
  const bodice = new THREE.Mesh(new THREE.LatheGeometry(bodicePts, 14), royalSilkMat);
  bodice.position.y = 1.96;
  bodice.scale.set(1.05, 1.0, 0.78);
  bodice.castShadow = true;
  body.add(bodice);

  // Golden Waist Belt & Collarbone Filigree
  const waistRing = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.055, 8, 20), goldFiligreeMat);
  waistRing.rotation.x = Math.PI * 0.5;
  waistRing.position.y = 1.98;
  body.add(waistRing);

  const collarFiligree = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.05, 8, 18), goldFiligreeMat);
  collarFiligree.rotation.x = Math.PI * 0.5;
  collarFiligree.position.y = 2.92;
  body.add(collarFiligree);

  // Floating Lotus-Fin Shoulder Mantle
  for (const side of [-1, 1]) {
    const shFin = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.72, 4), waterBodyMat);
    shFin.position.set(side * 0.82, 2.86, -0.04);
    shFin.rotation.z = -side * 1.15;
    shFin.scale.set(1.0, 1.0, 0.35);
    body.add(shFin);

    const shGold = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 12), goldFiligreeMat);
    shGold.position.set(side * 0.7, 2.82, 0);
    shGold.rotation.y = Math.PI * 0.5;
    body.add(shGold);
  }

  // Radiant Tide Heart Pearl Core cradled in 6 Golden Lotus Petals
  const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 1), brightAquaMat);
  coreMesh.position.set(0, 2.48, 0.58);
  body.add(coreMesh);
  for (let p = 0; p < 6; p++) {
    const pa = (p / 6) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.28, 4), goldFiligreeMat);
    petal.position.set(Math.cos(pa) * 0.32, 2.48 + Math.sin(pa) * 0.32, 0.54);
    petal.rotation.z = pa - Math.PI * 0.5;
    body.add(petal);
  }

  // --- Graceful Articulated Spirit Arms with Flowing Hydro Sleeves ---
  const makeSpiritArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.78, 2.74, 0.02);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.62, 8), spiritSkinMat);
    upper.position.set(side * 0.16, -0.26, 0.06);
    upper.rotation.z = side * 0.45;
    arm.add(upper);

    const bracer = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 12), goldFiligreeMat);
    bracer.position.set(side * 0.32, -0.54, 0.16);
    bracer.rotation.x = Math.PI * 0.45;
    arm.add(bracer);

    // Wide translucent aqua flowing sleeve veil
    const sleeve = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.05, 8, 1, true), aquaVeilMat);
    sleeve.position.set(side * 0.34, -0.78, 0.1);
    sleeve.rotation.z = side * 0.25;
    arm.add(sleeve);

    // Glowing levitating hydro-spark in open palm
    const palmOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), brightAquaMat);
    palmOrb.position.set(side * 0.42, -0.72, 0.36);
    arm.add(palmOrb);

    return arm;
  };
  const leftArm = makeSpiritArm(-1);
  const rightArm = makeSpiritArm(1);
  body.add(leftArm, rightArm);

  // --- Twin Arched Celestial Hagoromo Water-Ribbons ---
  const hagoromoCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.45, 1.35, -0.1),
    new THREE.Vector3(-1.55, 2.65, -0.35),
    new THREE.Vector3(-0.75, 3.65, -0.55),
    new THREE.Vector3(0.0, 3.92, -0.62),
    new THREE.Vector3(0.75, 3.65, -0.55),
    new THREE.Vector3(1.55, 2.65, -0.35),
    new THREE.Vector3(1.45, 1.35, -0.1),
  ]);
  const hagoromoMesh = new THREE.Mesh(
    new THREE.TubeGeometry(hagoromoCurve, 28, 0.085, 6, false),
    aquaVeilMat,
  );
  body.add(hagoromoMesh);

  // --- Sculpted Ethereal Anime Spirit Head + Coral-Lotus Tiara + Liquid Hair ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.36, 0.04);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.34, 8), spiritSkinMat);
  neck.position.y = -0.32;
  headGroup.add(neck);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), spiritSkinMat);
  cranium.scale.set(0.95, 1.08, 0.96);
  headGroup.add(cranium);

  // Luminous glowing cyan anime eyes
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.05), brightAquaMat);
    eye.position.set(side * 0.13, -0.02, 0.33);
    eye.rotation.z = side * 0.12;
    headGroup.add(eye);

    // Translucent aquatic ear-fins
    const earFin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.46, 4), aquaVeilMat);
    earFin.position.set(side * 0.42, 0.04, -0.02);
    earFin.rotation.z = -side * 1.15;
    earFin.rotation.y = -side * 0.25;
    earFin.scale.set(1.0, 1.0, 0.25);
    headGroup.add(earFin);
  }

  // Hair cap
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.39, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65), waterBodyMat);
  hairCap.position.set(0, 0.05, -0.04);
  headGroup.add(hairCap);

  // Golden Coral-Lotus Tiara Crown
  const tiaraBase = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.036, 6, 18), goldFiligreeMat);
  tiaraBase.rotation.x = Math.PI * 0.5;
  tiaraBase.position.y = 0.28;
  headGroup.add(tiaraBase);

  for (let i = -2; i <= 2; i++) {
    const ang = i * 0.42;
    const h = 0.46 - Math.abs(i) * 0.09;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.045, h, 5), goldFiligreeMat);
    spire.position.set(Math.sin(ang) * 0.37, 0.28 + h * 0.5, Math.cos(ang) * 0.37);
    spire.rotation.z = -Math.sin(ang) * 0.22;
    headGroup.add(spire);
  }
  const crownGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), brightAquaMat);
  crownGem.position.set(0, 0.48, 0.4);
  headGroup.add(crownGem);

  // 5 Flowing Liquid-Hair Ribbons streaming behind her
  const hairRibbons: THREE.Group[] = [];
  for (let i = 0; i < 5; i++) {
    const spread = (i - 2) * 0.24;
    const ribGroup = new THREE.Group();
    ribGroup.position.set(spread * 0.85, 0.06, -0.32);
    const ribMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 1.75 - Math.abs(i - 2) * 0.22, 5),
      waterBodyMat,
    );
    ribMesh.rotation.x = Math.PI;
    ribMesh.scale.set(1.0, 1.0, 0.32);
    ribMesh.position.y = -0.82;
    ribGroup.add(ribMesh);
    headGroup.add(ribGroup);
    hairRibbons.push(ribGroup);
  }
  body.add(headGroup);

  // --- Ornate Rotating 8-Spoke Sacred Hydro Halo Wheel ---
  const haloMesh = new THREE.Group();
  haloMesh.position.set(0, 2.75, -0.82);

  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.065, 8, 36), brightAquaMat);
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.045, 8, 32), goldFiligreeMat);
  haloMesh.add(outerRing, innerRing);

  for (let s = 0; s < 8; s++) {
    const sa = (s / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.52, 0.04), goldFiligreeMat);
    spoke.position.set(Math.cos(sa) * 1.65, Math.sin(sa) * 1.65, 0);
    spoke.rotation.z = sa - Math.PI * 0.5;
    haloMesh.add(spoke);

    const pearl = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), brightAquaMat);
    pearl.position.set(Math.cos(sa) * 1.98, Math.sin(sa) * 1.98, 0);
    haloMesh.add(pearl);
  }
  body.add(haloMesh);

  // --- 4 Orbiting Glossy Sapphire Hydro-Orbs with Mini Gold Rings ---
  const orbs: THREE.Group[] = [];
  const orbGeo = new THREE.SphereGeometry(0.24, 12, 12);
  const orbRingGeo = new THREE.TorusGeometry(0.34, 0.026, 6, 16);
  for (let i = 0; i < 4; i++) {
    const og = new THREE.Group();
    const orb = new THREE.Mesh(orbGeo, sapphireOrbMat);
    const oRing = new THREE.Mesh(orbRingGeo, goldFiligreeMat);
    oRing.rotation.x = Math.PI * 0.35;
    og.add(orb, oRing);
    body.add(og);
    orbs.push(og);
  }

  const pos = new THREE.Vector3(WATER_ARENA.x, WATER_ARENA.waterY + 1.6, WATER_ARENA.z);
  const homeYaw = Math.atan2(-WATER_ARENA.x, -WATER_ARENA.z);
  root.position.copy(pos);
  root.rotation.y = homeYaw;
  scene.add(root);

  return {
    id: 'mizuchi',
    title: 'MIZUCHI · TIDE SOVEREIGN',
    group: root,
    bodyGroup: body,
    haloMesh,
    coreMesh,
    leftArm,
    rightArm,
    headGroup,
    vortexBaseRing,
    hairRibbons,
    orbs,
    hitFlashMat: [waterBodyMat, royalSilkMat],
    pos,
    homePos: pos.clone(),
    homeYaw,
    yaw: homeYaw,
    hp: 940,
    maxHp: 940,
    phase: 1,
    engaged: false,
    dead: false,
    state: 'IDLE',
    stateTimer: 0,
    attackCooldown: 1.0,
    subTimer: 0,
    subCount: 0,
    castArmSide: 1,
    castPulse: 0,
    orbRadiusFactor: 1.0,
    glideDir: new THREE.Vector3(),
    vortexMesh: null,
    hitFlashTimer: 0,
    spears: [],
    geysers: [],
    tidalRings: [],
  };
}

export function clearMizuchiHazards(scene: THREE.Scene, mizuchi: MizuchiBoss, monsoonRain: THREE.Points) {
  mizuchi.spears.forEach((s) => {
    scene.remove(s.group);
    disposeObject3D(s.group);
  });
  mizuchi.spears = [];
  mizuchi.geysers.forEach((g) => {
    scene.remove(g.ring);
    disposeObject3D(g.ring);
    scene.remove(g.pillar);
    disposeObject3D(g.pillar);
  });
  mizuchi.geysers = [];
  mizuchi.tidalRings.forEach((r) => {
    scene.remove(r.group);
    disposeObject3D(r.group);
  });
  mizuchi.tidalRings = [];
  if (mizuchi.vortexMesh) {
    scene.remove(mizuchi.vortexMesh.group);
    disposeObject3D(mizuchi.vortexMesh.group);
    mizuchi.vortexMesh = null;
  }
  monsoonRain.visible = false;
}

export function resetMizuchi(mizuchi: MizuchiBoss, ctx: BossContext) {
  clearMizuchiHazards(ctx.scene, mizuchi, ctx.monsoonRain);
  mizuchi.engaged = false;
  mizuchi.hp = mizuchi.maxHp;
  mizuchi.phase = 1;
  mizuchi.state = 'RETURNING';
  mizuchi.attackCooldown = 1.0;
  mizuchi.castPulse = 0;
  mizuchi.orbRadiusFactor = 1.0;
  mizuchi.bodyGroup.rotation.set(0, 0, 0);
  mizuchi.bodyGroup.position.set(0, 0, 0);
  ctx.hideBossHUD();
  if (!ctx.anyOtherBossEngaged('mizuchi')) ctx.audio.setMusicTrack('explore');
}

export function animateMizuchiAmbient(mizuchi: MizuchiBoss, elapsed: number) {
  const orbSpin = mizuchi.state === 'VORTEX_PULL' ? 5.2 : mizuchi.state === 'RING_CHARGE' ? 3.8 : 2.4;
  const orbR = 2.25 * (mizuchi.orbRadiusFactor || 1.0);
  mizuchi.haloMesh.rotation.z = elapsed * (mizuchi.state === 'VORTEX_PULL' ? 3.2 : 1.45);
  mizuchi.coreMesh.rotation.y = elapsed * 2.8;
  mizuchi.vortexBaseRing.rotation.z = -elapsed * (mizuchi.state === 'VORTEX_PULL' ? 5.0 : 2.4);
  mizuchi.vortexBaseRing.scale.setScalar(1.0 + Math.sin(elapsed * 3.0) * 0.08);
  for (let i = 0; i < mizuchi.orbs.length; i++) {
    const a = elapsed * orbSpin + (i / 4) * Math.PI * 2;
    mizuchi.orbs[i].position.set(
      Math.cos(a) * orbR,
      2.35 + Math.sin(elapsed * 3.2 + i) * 0.34,
      Math.sin(a) * orbR,
    );
    mizuchi.orbs[i].rotation.y = elapsed * 2.0 + i;
  }
  const hairLift = mizuchi.state === 'SURGE_GLIDE' ? 0.85 : mizuchi.state === 'VORTEX_PULL' ? 0.55 : 0.28;
  for (let i = 0; i < mizuchi.hairRibbons.length; i++) {
    mizuchi.hairRibbons[i].rotation.x = hairLift + Math.sin(elapsed * 3.2 + i * 0.7) * 0.14;
    mizuchi.hairRibbons[i].rotation.z = Math.cos(elapsed * 2.1 + i) * 0.08;
  }
}

const _spearTargetVec = new THREE.Vector3();

export function updateMizuchi(mizuchi: MizuchiBoss, dt: number, elapsed: number, ctx: BossContext) {
  if (mizuchi.dead) return;

  if (mizuchi.hitFlashTimer > 0) {
    mizuchi.hitFlashTimer -= dt;
    mizuchi.hitFlashMat[0].emissive.setHex(mizuchi.hitFlashTimer > 0 ? 0xffffff : 0x0369a1);
    mizuchi.hitFlashMat[0].emissiveIntensity = mizuchi.hitFlashTimer > 0 ? 0.9 : 0.42;
  }

  animateMizuchiAmbient(mizuchi, elapsed);

  if (ctx.bossIntroActive) return;

  const pDist = Math.hypot(ctx.playerPos.x - WATER_ARENA.x, ctx.playerPos.z - WATER_ARENA.z);
  const inArena = ctx.tideSealBroken && pDist < WATER_ARENA.engageDist && !ctx.playerDead;
  const leftArena = pDist > WATER_ARENA.leashDist || ctx.playerDead;

  if (!mizuchi.engaged && inArena) {
    if (ctx.tryStartBossIntro('mizuchi')) return;
    mizuchi.engaged = true;
    mizuchi.state = 'FLOAT_ORBIT';
    mizuchi.attackCooldown = 0.9;
    ctx.showBossHUD(mizuchi, 'theme-aqua');
    ctx.audio.setMusicTrack('mizuchi');
    ctx.audio.playGeyserBlast();
  } else if (mizuchi.engaged && leftArena) {
    resetMizuchi(mizuchi, ctx);
  }

  const spawnHydroSpear = () => {
    const startPos = mizuchi.pos.clone();
    startPos.y += 2.6;
    startPos.x += (Math.random() - 0.5) * 3.0;
    startPos.z += (Math.random() - 0.5) * 3.0;

    const dir = new THREE.Vector3(
      ctx.playerPos.x - startPos.x,
      ctx.playerPos.y + 1.0 - startPos.y,
      ctx.playerPos.z - startPos.z,
    ).normalize();
    const spearVfx = createHydroSpearVfx(startPos, dir);
    ctx.scene.add(spearVfx.group);

    ctx.audio.playHydroSpear();
    ctx.vfx.spawnBurst(startPos, 0xbae6fd, 5, 1.1);
    mizuchi.spears.push(spearVfx);
  };

  const spawnWaterGeyserAt = (x: number, z: number) => {
    const dx = x - WATER_ARENA.x;
    const dz = z - WATER_ARENA.z;
    const d = Math.hypot(dx, dz);
    if (d > WATER_ARENA.bossMaxDist) {
      x = WATER_ARENA.x + (dx / d) * WATER_ARENA.bossMaxDist;
      z = WATER_ARENA.z + (dz / d) * WATER_ARENA.bossMaxDist;
    }

    const geyserVfx = createWaterGeyserVfx(x, WATER_ARENA.waterY, z, 0.95);
    ctx.scene.add(geyserVfx.ring);
    ctx.scene.add(geyserVfx.pillar);
    mizuchi.geysers.push(geyserVfx);
  };

  _spearTargetVec.set(ctx.playerPos.x, ctx.playerPos.y + 1.0, ctx.playerPos.z);
  for (let i = mizuchi.spears.length - 1; i >= 0; i--) {
    const s = mizuchi.spears[i];
    s.life -= dt;
    s.trailTimer -= dt;
    updateHydroSpearVfx(s, dt, elapsed);
    if (s.trailTimer <= 0) {
      s.trailTimer = 0.065;
      ctx.vfx.spawnBurst(s.group.position, 0x7dd3fc, 2, 0.65);
    }
    if (!s.hit && s.group.position.distanceTo(_spearTargetVec) < 1.35) {
      s.hit = true;
      ctx.vfx.spawnBurst(s.group.position, 0xbae6fd, 12, 2.2);
      ctx.damagePlayer(15);
    }
    if (s.life <= 0 || s.group.position.y < WATER_ARENA.floorY) {
      ctx.vfx.spawnWaterRipple(s.group.position.x, WATER_ARENA.waterY, s.group.position.z, 2.8);
      ctx.vfx.spawnBurst(s.group.position, 0xe0f2fe, 8, 1.8);
      ctx.scene.remove(s.group);
      disposeObject3D(s.group);
      mizuchi.spears.splice(i, 1);
    }
  }

  for (let i = mizuchi.geysers.length - 1; i >= 0; i--) {
    const g = mizuchi.geysers[i];
    g.timer -= dt;
    if (g.timer <= 0 && !g.erupted) {
      g.erupted = true;
      g.pillar.visible = true;
      g.pillar.scale.set(0.65, 0.1, 0.65);
      g.ring.visible = false;
      ctx.audio.playGeyserBlast();
      ctx.vfx.triggerShake(0.25);
      ctx.vfx.spawnWaterRipple(g.x, WATER_ARENA.waterY, g.z, 4.4);
      ctx.vfx.spawnBurst(new THREE.Vector3(g.x, WATER_ARENA.waterY + 1.1, g.z), 0x67e8f9, 14, 2.5);
      ctx.vfx.spawnBurst(new THREE.Vector3(g.x, WATER_ARENA.waterY + 1.8, g.z), 0xe0f2fe, 10, 2.1);
      if (Math.hypot(ctx.playerPos.x - g.x, ctx.playerPos.z - g.z) < 2.65) ctx.damagePlayer(20);
    }
    updateWaterGeyserVfx(g, dt, elapsed);
    if (g.erupted && g.fade <= 0) {
      ctx.scene.remove(g.ring);
      disposeObject3D(g.ring);
      ctx.scene.remove(g.pillar);
      disposeObject3D(g.pillar);
      mizuchi.geysers.splice(i, 1);
    }
  }

  for (let i = mizuchi.tidalRings.length - 1; i >= 0; i--) {
    const tr = mizuchi.tidalRings[i];
    tr.radius += 15.5 * dt;
    updateTidalRingVfx(tr, elapsed);
    const pd = Math.hypot(ctx.playerPos.x - tr.x, ctx.playerPos.z - tr.z);
    if (!tr.hitPlayer && Math.abs(pd - tr.radius) < 1.15 && ctx.playerPos.y < WATER_ARENA.waterY + 1.05) {
      tr.hitPlayer = true;
      ctx.damagePlayer(18);
    }
    if (tr.radius > 24.0) {
      ctx.scene.remove(tr.group);
      disposeObject3D(tr.group);
      mizuchi.tidalRings.splice(i, 1);
    }
  }

  const toPX = ctx.playerPos.x - mizuchi.pos.x;
  const toPZ = ctx.playerPos.z - mizuchi.pos.z;
  const distP = Math.hypot(toPX, toPZ);
  const speedMult = mizuchi.phase === 2 ? 1.3 : 1.0;
  mizuchi.castPulse = Math.max(0, mizuchi.castPulse - dt * 3.2);

  // Smooth damped pose targets for graceful, ethereal aquatic choreography
  let tBodyY = Math.sin(elapsed * 2.8) * 0.22;
  let tBodyPitch = 0;
  let tBodyTwist = 0;
  let tBodyRoll = 0;
  let tHeadPitch = 0;
  let tLArmX = 0;
  let tLArmZ = 0.12;
  let tRArmX = 0;
  let tRArmZ = -0.12;
  let tOrbFactor = 1.0;
  let dampRate = 8.5;

  if (mizuchi.state === 'IDLE') {
    tBodyY = Math.sin(elapsed * 2.4) * 0.28;
    tBodyRoll = Math.sin(elapsed * 1.6) * 0.06;
    tLArmX = Math.sin(elapsed * 2.0) * 0.12;
    tRArmX = -Math.sin(elapsed * 2.0) * 0.12;
    tLArmZ = 0.16 + Math.sin(elapsed * 2.0) * 0.12;
    tRArmZ = -0.16 - Math.sin(elapsed * 2.0) * 0.12;
    const targetIdleYaw = distP < 75 ? Math.atan2(toPX, toPZ) : mizuchi.homeYaw;
    mizuchi.yaw = dampAngle(mizuchi.yaw, targetIdleYaw, 3.6, dt);
    dampRate = 6;
  } else if (mizuchi.state === 'RETURNING') {
    const dx = mizuchi.homePos.x - mizuchi.pos.x;
    const dz = mizuchi.homePos.z - mizuchi.pos.z;
    const d = Math.hypot(dx, dz);
    tBodyPitch = 0.18;
    tLArmX = 0.35;
    tRArmX = 0.35;
    if (d < 0.4) {
      mizuchi.pos.copy(mizuchi.homePos);
      mizuchi.yaw = mizuchi.homeYaw;
      mizuchi.state = 'IDLE';
    } else {
      mizuchi.pos.x += (dx / d) * 9.0 * dt;
      mizuchi.pos.z += (dz / d) * 9.0 * dt;
      mizuchi.yaw = dampAngle(mizuchi.yaw, Math.atan2(dx, dz), 7, dt);
    }
  } else if (mizuchi.state === 'FLOAT_ORBIT') {
    mizuchi.yaw = dampAngle(mizuchi.yaw, Math.atan2(toPX, toPZ), 9, dt);
    const strafeX = -toPZ / (distP || 1);
    const strafeZ = toPX / (distP || 1);
    mizuchi.pos.x += strafeX * 4.2 * speedMult * dt;
    mizuchi.pos.z += strafeZ * 4.2 * speedMult * dt;
    if (distP < 8.5) {
      mizuchi.pos.x -= (toPX / (distP || 1)) * 3.5 * dt;
      mizuchi.pos.z -= (toPZ / (distP || 1)) * 3.5 * dt;
    }

    // Bank gracefully into the orbit direction with flowing ribbon-dancer arms
    tBodyY = Math.sin(elapsed * 3.0) * 0.26;
    tBodyPitch = distP > 10 ? 0.14 : -0.06;
    tBodyRoll = -0.16;
    tBodyTwist = 0.12;
    tLArmX = -0.22 + Math.sin(elapsed * 3.2) * 0.18;
    tRArmX = -0.14 - Math.sin(elapsed * 3.2) * 0.18;
    tLArmZ = 0.26 + Math.cos(elapsed * 2.6) * 0.14;
    tRArmZ = -0.26 - Math.cos(elapsed * 2.6) * 0.14;
    dampRate = 8;

    mizuchi.attackCooldown -= dt * speedMult;
    if (mizuchi.attackCooldown <= 0) {
      const roll = Math.random();
      if (mizuchi.phase === 2 && roll < 0.28) {
        mizuchi.state = 'VORTEX_PULL';
        mizuchi.stateTimer = 1.8;
        ctx.audio.playVortexHum();
        mizuchi.vortexMesh = createWaterVortexVfx(mizuchi.pos.x, WATER_ARENA.waterY, mizuchi.pos.z);
        ctx.scene.add(mizuchi.vortexMesh.group);
      } else if (roll < 0.46) {
        mizuchi.state = 'SPEAR_VOLLEY';
        mizuchi.subCount = mizuchi.phase === 2 ? 5 : 3;
        mizuchi.subTimer = 0.25;
        mizuchi.castArmSide = 1;
        ctx.audio.playBossWindup();
      } else if (roll < 0.68) {
        mizuchi.state = 'SURGE_WINDUP';
        mizuchi.stateTimer = 0.52;
        mizuchi.glideDir.set(toPX, 0, toPZ).normalize();
        mizuchi.yaw = Math.atan2(mizuchi.glideDir.x, mizuchi.glideDir.z);
        ctx.audio.playBossWindup();
      } else if (roll < 0.86) {
        mizuchi.state = 'GEYSER_CAST';
        mizuchi.subCount = mizuchi.phase === 2 ? 4 : 3;
        mizuchi.subTimer = 0.15;
        mizuchi.castArmSide = 1;
        ctx.audio.playBossWindup();
      } else {
        mizuchi.state = 'RING_CHARGE';
        mizuchi.stateTimer = 0.65;
        ctx.audio.playBossWindup();
      }
    }
  } else if (mizuchi.state === 'SPEAR_VOLLEY') {
    mizuchi.yaw = dampAngle(mizuchi.yaw, Math.atan2(toPX, toPZ), 11, dt);
    const pulse = mizuchi.castPulse;
    const side = mizuchi.castArmSide;
    tBodyY = 1.25 + pulse * 0.22;
    tBodyPitch = -0.08 + pulse * 0.18;
    tBodyTwist = side * (0.14 + pulse * 0.34);
    // Alternating conductor-style palm thrust on every hydro spear fired
    tLArmX = side < 0 ? -1.42 - pulse * 0.35 : -0.35;
    tRArmX = side > 0 ? -1.42 - pulse * 0.35 : -0.35;
    tLArmZ = side < 0 ? -0.35 : 0.65;
    tRArmZ = side > 0 ? 0.35 : -0.65;
    tOrbFactor = 1.18;
    dampRate = 15;

    mizuchi.subTimer -= dt;
    if (mizuchi.subTimer <= 0) {
      mizuchi.castArmSide = -mizuchi.castArmSide;
      mizuchi.castPulse = 1.0;
      spawnHydroSpear();
      mizuchi.subCount--;
      mizuchi.subTimer = mizuchi.phase === 2 ? 0.26 : 0.34;
      if (mizuchi.subCount <= 0) {
        mizuchi.state = 'RECOVER';
        mizuchi.stateTimer = 0.85;
        mizuchi.attackCooldown = 1.25;
      }
    }
  } else if (mizuchi.state === 'SURGE_WINDUP') {
    // Coiled backward hydro-gather tightening orbs inward before diving forward
    tBodyY = -0.65;
    tBodyPitch = -0.34;
    tHeadPitch = 0.22;
    tLArmX = -0.85;
    tRArmX = -0.85;
    tLArmZ = -0.45;
    tRArmZ = 0.45;
    tOrbFactor = 0.62;
    dampRate = 12;

    mizuchi.stateTimer -= dt;
    if (mizuchi.stateTimer <= 0) {
      mizuchi.state = 'SURGE_GLIDE';
      mizuchi.stateTimer = 0.65;
      ctx.audio.playGeyserBlast();
    }
  } else if (mizuchi.state === 'SURGE_GLIDE') {
    mizuchi.pos.x += mizuchi.glideDir.x * 26.0 * dt;
    mizuchi.pos.z += mizuchi.glideDir.z * 26.0 * dt;
    // Sleek aerodynamic hydro-lance dive with swept-back wing arms
    tBodyY = -0.48;
    tBodyPitch = 0.62;
    tHeadPitch = -0.42;
    tLArmX = 0.92;
    tRArmX = 0.92;
    tLArmZ = 0.42;
    tRArmZ = -0.42;
    tOrbFactor = 0.72;
    dampRate = 18;

    mizuchi.stateTimer -= dt;
    if (Math.random() < 0.45) ctx.vfx.spawnWaterRipple(mizuchi.pos.x, WATER_ARENA.waterY, mizuchi.pos.z, 3.0);
    if (Math.hypot(ctx.playerPos.x - mizuchi.pos.x, ctx.playerPos.z - mizuchi.pos.z) < 2.2) {
      ctx.damagePlayer(20);
    }
    if (mizuchi.stateTimer <= 0) {
      ctx.vfx.spawnBurst(mizuchi.pos, 0x67e8f9, 14, 2.4);
      mizuchi.state = 'RECOVER';
      mizuchi.stateTimer = 1.5;
      mizuchi.attackCooldown = 1.1;
    }
  } else if (mizuchi.state === 'GEYSER_CAST') {
    mizuchi.yaw = dampAngle(mizuchi.yaw, Math.atan2(toPX, toPZ), 9, dt);
    const pulse = mizuchi.castPulse;
    const side = mizuchi.castArmSide;
    tBodyY = 0.75 + pulse * 0.35;
    tBodyPitch = -0.14;
    tBodyTwist = side * 0.24;
    tLArmX = side < 0 ? -2.25 : -0.75;
    tRArmX = side > 0 ? -2.25 : -0.75;
    tLArmZ = -0.58;
    tRArmZ = 0.58;
    tOrbFactor = 1.15;
    dampRate = 13;

    mizuchi.subTimer -= dt;
    if (mizuchi.subTimer <= 0) {
      mizuchi.castArmSide = -mizuchi.castArmSide;
      mizuchi.castPulse = 1.0;
      spawnWaterGeyserAt(ctx.playerPos.x, ctx.playerPos.z);
      mizuchi.subCount--;
      mizuchi.subTimer = 0.45;
      if (mizuchi.subCount <= 0) {
        mizuchi.state = 'RECOVER';
        mizuchi.stateTimer = 0.9;
        mizuchi.attackCooldown = 1.3;
      }
    }
  } else if (mizuchi.state === 'RING_CHARGE') {
    // Ascend skyward drawing both arms wide overhead
    tBodyY = 1.15;
    tBodyPitch = -0.22;
    tHeadPitch = -0.22;
    tLArmX = -2.35;
    tRArmX = -2.35;
    tLArmZ = -0.82;
    tRArmZ = 0.82;
    tOrbFactor = 0.78;
    dampRate = 10;

    mizuchi.stateTimer -= dt;
    if (mizuchi.stateTimer <= 0) {
      ctx.audio.playGeyserBlast();
      ctx.vfx.triggerShake(0.32);
      const trVfx = createTidalRingVfx(mizuchi.pos.x, WATER_ARENA.waterY, mizuchi.pos.z);
      ctx.scene.add(trVfx.group);
      mizuchi.tidalRings.push(trVfx);
      mizuchi.state = 'RING_RELEASE';
      mizuchi.stateTimer = 0.36;
    }
  } else if (mizuchi.state === 'RING_RELEASE') {
    // Graceful plunging tidal palm-slam follow-through
    tBodyY = -0.45;
    tBodyPitch = 0.34;
    tLArmX = 0.55;
    tRArmX = 0.55;
    tLArmZ = -1.1;
    tRArmZ = 1.1;
    tOrbFactor = 1.48;
    dampRate = 18;

    mizuchi.stateTimer -= dt;
    if (mizuchi.stateTimer <= 0) {
      mizuchi.state = 'RECOVER';
      mizuchi.stateTimer = 0.72;
      mizuchi.attackCooldown = 1.35;
    }
  } else if (mizuchi.state === 'VORTEX_PULL') {
    // Majestic spinning maelstrom empress channeling the whirlpool
    mizuchi.stateTimer -= dt;
    tBodyY = 0.95 + Math.sin(elapsed * 6.0) * 0.16;
    tBodyPitch = -0.18;
    tBodyTwist = Math.sin(elapsed * 4.5) * 0.45;
    tHeadPitch = -0.25;
    tLArmX = -1.55;
    tRArmX = -1.55;
    tLArmZ = -1.22;
    tRArmZ = 1.22;
    tOrbFactor = 1.42;
    dampRate = 11;

    if (mizuchi.vortexMesh) updateWaterVortexVfx(mizuchi.vortexMesh, dt, elapsed);
    if (!ctx.playerDead && ctx.playerDashTimer <= 0 && distP > 1.8 && distP < 18.0) {
      ctx.playerPos.x -= (toPX / distP) * 5.2 * dt;
      ctx.playerPos.z -= (toPZ / distP) * 5.2 * dt;
    }
    if (mizuchi.stateTimer <= 0) {
      if (mizuchi.vortexMesh) {
        ctx.scene.remove(mizuchi.vortexMesh.group);
        disposeObject3D(mizuchi.vortexMesh.group);
        mizuchi.vortexMesh = null;
      }
      ctx.audio.playMizuchiVortexBurst();
      ctx.vfx.triggerShake(0.45);
      ctx.vfx.spawnWaterRipple(mizuchi.pos.x, WATER_ARENA.waterY, mizuchi.pos.z, 7.5);
      ctx.vfx.spawnBurst(mizuchi.pos, 0x38bdf8, 24, 3.8);
      ctx.vfx.spawnBurst(mizuchi.pos, 0xe0f2fe, 16, 3.2);
      if (distP < 9.5) ctx.damagePlayer(26);
      mizuchi.state = 'RECOVER';
      mizuchi.stateTimer = 1.35;
      mizuchi.attackCooldown = 1.4;
    }
  } else if (mizuchi.state === 'RECOVER') {
    tBodyY = 0.08;
    tLArmZ = 0.14;
    tRArmZ = -0.14;
    dampRate = 6.5;

    mizuchi.stateTimer -= dt;
    if (mizuchi.stateTimer <= 0) mizuchi.state = 'FLOAT_ORBIT';
  }

  // Smooth exponential damping across all Mizuchi joints & orb orbit radius
  mizuchi.bodyGroup.position.y = damp(mizuchi.bodyGroup.position.y, tBodyY, dampRate, dt);
  mizuchi.bodyGroup.rotation.x = damp(mizuchi.bodyGroup.rotation.x, tBodyPitch, dampRate, dt);
  mizuchi.bodyGroup.rotation.y = damp(mizuchi.bodyGroup.rotation.y, tBodyTwist, dampRate, dt);
  mizuchi.bodyGroup.rotation.z = damp(mizuchi.bodyGroup.rotation.z, tBodyRoll, dampRate, dt);
  mizuchi.headGroup.rotation.x = damp(mizuchi.headGroup.rotation.x, tHeadPitch, dampRate, dt);
  mizuchi.leftArm.rotation.x = damp(mizuchi.leftArm.rotation.x, tLArmX, dampRate, dt);
  mizuchi.leftArm.rotation.z = damp(mizuchi.leftArm.rotation.z, tLArmZ, dampRate, dt);
  mizuchi.rightArm.rotation.x = damp(mizuchi.rightArm.rotation.x, tRArmX, dampRate, dt);
  mizuchi.rightArm.rotation.z = damp(mizuchi.rightArm.rotation.z, tRArmZ, dampRate, dt);
  mizuchi.orbRadiusFactor = damp(mizuchi.orbRadiusFactor, tOrbFactor, 7, dt);

  const dx = mizuchi.pos.x - WATER_ARENA.x;
  const dz = mizuchi.pos.z - WATER_ARENA.z;
  const dist = Math.hypot(dx, dz);
  if (dist > WATER_ARENA.bossMaxDist) {
    mizuchi.pos.x = WATER_ARENA.x + (dx / dist) * WATER_ARENA.bossMaxDist;
    mizuchi.pos.z = WATER_ARENA.z + (dz / dist) * WATER_ARENA.bossMaxDist;
  }
  mizuchi.pos.y = WATER_ARENA.waterY + 1.6;
  mizuchi.group.position.copy(mizuchi.pos);
  mizuchi.group.rotation.y = mizuchi.yaw;
}

// =========================================================================
// BOSS 3 — VAELOR, THE ECLIPSE SOVEREIGN (Colossal Fallen Celestial Archon ~4.8m)
// =========================================================================
export function buildVaelor(scene: THREE.Scene, toonGradientMap: THREE.DataTexture): VaelorBoss {
  const toonMat = (hex: number, side: THREE.Side = THREE.FrontSide) => {
    const m = createToonMat(hex, toonGradientMap);
    m.side = side;
    return m;
  };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const obsidianArchonMat = toonMat(0x231538);
  const royalRobeMat = toonMat(0x3b185f, THREE.DoubleSide);
  const goldArchonMat = new THREE.MeshStandardMaterial({
    color: 0xf7c552,
    metalness: 0.88,
    roughness: 0.18,
  });
  const blackHoleMat = new THREE.MeshBasicMaterial({ color: 0x090412 });
  const violetEnergyMat = new THREE.MeshBasicMaterial({ color: 0xc084fc });
  const brightGoldMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  // --- Floating Armored Greaves & Regal Split Celestial Mantle ---
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.34, 1.52, side === 1 ? 0.14 : -0.06);
    leg.rotation.x = side === 1 ? -0.18 : 0.12;
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.72, 8), obsidianArchonMat);
    thigh.position.y = -0.34;
    leg.add(thigh);
    const knee = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), goldArchonMat);
    knee.position.set(0, -0.72, 0.12);
    leg.add(knee);
    const greave = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.85, 6), obsidianArchonMat);
    greave.rotation.x = Math.PI;
    greave.position.y = -1.12;
    leg.add(greave);
    body.add(leg);
  }

  // Split Celestial Royal Waist Skirt Panels (Front & Sides)
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const panel = new THREE.Group();
    panel.position.set(Math.sin(ang) * 0.54, 1.72, Math.cos(ang) * 0.54);
    panel.rotation.y = ang;
    panel.rotation.x = -0.22;
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.48, 0.06), royalRobeMat);
    cloth.position.y = -0.72;
    cloth.castShadow = true;
    panel.add(cloth);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.08), goldArchonMat);
    trim.position.y = -1.44;
    panel.add(trim);
    body.add(panel);
  }

  // Flowing Segmented Imperial Rear Mantle
  const capeSegments: THREE.Group[] = [];
  let capeParent: THREE.Object3D = body;
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Group();
    if (i === 0) seg.position.set(0, 3.05, -0.66);
    else seg.position.set(0, -0.68, -0.05);
    const w = 1.38 + i * 0.16;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.72, 0.06), royalRobeMat);
    mesh.position.y = -0.34;
    seg.add(mesh);
    if (i === 3) {
      const goldBorder = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.09, 0.08), goldArchonMat);
      goldBorder.position.y = -0.7;
      seg.add(goldBorder);
    }
    capeParent.add(seg);
    capeSegments.push(seg);
    capeParent = seg;
  }

  // --- V-Tapered Archon Cuirass (LatheGeometry) & High Royal Collar ---
  const chestPts = [
    new THREE.Vector2(0.54, 0.0),
    new THREE.Vector2(0.64, 0.42),
    new THREE.Vector2(0.94, 0.98),
    new THREE.Vector2(1.02, 1.32),
    new THREE.Vector2(0.68, 1.52),
  ];
  const cuirass = new THREE.Mesh(new THREE.LatheGeometry(chestPts, 10), obsidianArchonMat);
  cuirass.position.y = 1.68;
  cuirass.scale.set(1.06, 1.0, 0.78);
  cuirass.castShadow = true;
  body.add(cuirass);

  // Sculpted Gold Filigree Ribbing & Belt
  const goldBelt = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.075, 8, 18), goldArchonMat);
  goldBelt.rotation.x = Math.PI * 0.5;
  goldBelt.position.y = 1.72;
  body.add(goldBelt);

  for (const side of [-1, 1]) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.12), goldArchonMat);
    rib.position.set(side * 0.46, 2.48, 0.68);
    rib.rotation.z = -side * 0.24;
    body.add(rib);

    // Ornate Winged Celestial Pauldrons
    const pauldron = new THREE.Group();
    pauldron.position.set(side * 1.18, 3.02, 0);
    pauldron.rotation.z = -side * 0.28;
    const pMain = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.15, 5), obsidianArchonMat);
    pMain.rotation.z = -side * 1.1;
    pMain.castShadow = true;
    pauldron.add(pMain);
    const pTrim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 6, 12), goldArchonMat);
    pTrim.rotation.y = Math.PI * 0.5;
    pauldron.add(pTrim);
    const pWingTip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.78, 4), goldArchonMat);
    pWingTip.position.set(side * 0.42, 0.48, -0.05);
    pWingTip.rotation.z = -side * 0.62;
    pauldron.add(pWingTip);
    body.add(pauldron);
  }

  // Towering Winged High Imperial Collar behind neck
  const highCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.84, 0.56, 0.75, 10, 1, true, Math.PI * 0.45, Math.PI * 1.1),
    royalRobeMat,
  );
  highCollar.position.set(0, 3.35, -0.14);
  body.add(highCollar);
  const collarGold = new THREE.Mesh(
    new THREE.TorusGeometry(0.82, 0.045, 6, 18, Math.PI * 1.1),
    goldArchonMat,
  );
  collarGold.rotation.x = Math.PI * 0.5;
  collarGold.rotation.z = Math.PI * 0.95;
  collarGold.position.set(0, 3.72, -0.14);
  body.add(collarGold);

  // --- Miniature Black-Hole Eclipse Chest Core + Tilted Accretion Ring ---
  const blackCore = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), blackHoleMat);
  blackCore.position.set(0, 2.58, 0.78);
  body.add(blackCore);

  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 8, 24), brightGoldMat);
  coreRing.position.set(0, 2.58, 0.78);
  coreRing.rotation.x = 0.55;
  coreRing.rotation.y = 0.35;
  body.add(coreRing);

  const coreHalo = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 6, 20), violetEnergyMat);
  coreHalo.position.set(0, 2.58, 0.78);
  body.add(coreHalo);

  // --- Angular Crowned Archon Visor-Helm ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.68, 0.04);

  const helm = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 1), obsidianArchonMat);
  helm.scale.set(0.92, 1.16, 1.05);
  helm.castShadow = true;
  headGroup.add(helm);

  // Blazing Starlight V-Visor
  for (const side of [-1, 1]) {
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.075, 0.1), brightGoldMat);
    vBar.position.set(side * 0.13, 0.02, 0.42);
    vBar.rotation.z = side * 0.25;
    headGroup.add(vBar);

    // Swept Cheek Guards
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.38), goldArchonMat);
    cheek.position.set(side * 0.38, -0.06, 0.12);
    cheek.rotation.z = side * 0.14;
    headGroup.add(cheek);
  }

  // Imperial 5-Spire Golden Eclipse Crown + Floating Violet Star Gem
  const crownBand = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.048, 6, 18), goldArchonMat);
  crownBand.rotation.x = Math.PI * 0.5;
  crownBand.position.y = 0.32;
  headGroup.add(crownBand);

  for (let i = -2; i <= 2; i++) {
    const ang = i * 0.46;
    const spireH = 0.85 - Math.abs(i) * 0.16;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.065, spireH, 4), goldArchonMat);
    spire.position.set(Math.sin(ang) * 0.42, 0.32 + spireH * 0.48, Math.cos(ang) * 0.42);
    spire.rotation.z = -Math.sin(ang) * 0.26;
    spire.rotation.x = Math.cos(ang) * 0.16;
    headGroup.add(spire);
  }
  const crownStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), violetEnergyMat);
  crownStar.position.set(0, 0.78, 0.38);
  headGroup.add(crownStar);
  body.add(headGroup);

  // --- Dual Concentric Celestial Eclipse Halo ---
  const haloMesh = new THREE.Group();
  haloMesh.position.set(0, 3.45, -0.78);

  const outerGoldRing = new THREE.Mesh(new THREE.TorusGeometry(1.98, 0.075, 8, 36), goldArchonMat);
  haloMesh.add(outerGoldRing);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rune = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), brightGoldMat);
    rune.position.set(Math.cos(a) * 2.08, Math.sin(a) * 2.08, 0);
    haloMesh.add(rune);
  }

  const innerHalo = new THREE.Group();
  const innerVioletRing = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.055, 8, 30), violetEnergyMat);
  innerHalo.add(innerVioletRing);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.38, 4), violetEnergyMat);
    shard.position.set(Math.cos(a) * 1.42, Math.sin(a) * 1.42, 0);
    shard.rotation.z = a - Math.PI * 0.5;
    innerHalo.add(shard);
  }
  haloMesh.add(innerHalo);
  body.add(haloMesh);

  // --- 5-Feathered Articulated Seraphic Astral Wings (10 crystalline feathers total) ---
  function makeSeraphicWing(side: number) {
    const wg = new THREE.Group();
    wg.position.set(side * 0.96, 2.95, -0.52);

    // Sculpted Gold Archon Wing Frame Spine
    const frameCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 1.15, 0.92, -0.25),
      new THREE.Vector3(side * 2.45, 1.25, -0.45),
    ]);
    const frameMesh = new THREE.Mesh(
      new THREE.TubeGeometry(frameCurve, 12, 0.075, 6, false),
      goldArchonMat,
    );
    wg.add(frameMesh);

    // 5 Layered Crystalline Violet-and-Gold Feathers fanning out
    for (let i = 0; i < 5; i++) {
      const fLen = 2.45 - i * 0.28;
      const fGroup = new THREE.Group();
      fGroup.position.set(side * (0.45 + i * 0.34), 0.72 - i * 0.34, -0.14 - i * 0.08);
      fGroup.rotation.z = side * (0.42 - i * 0.24);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(fLen, 0.22, 0.06), violetEnergyMat);
      blade.position.x = side * (fLen * 0.5);
      fGroup.add(blade);

      const goldEdge = new THREE.Mesh(new THREE.BoxGeometry(fLen * 0.92, 0.06, 0.08), brightGoldMat);
      goldEdge.position.set(side * (fLen * 0.48), 0.09, 0);
      fGroup.add(goldEdge);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.42, 4), brightGoldMat);
      tip.rotation.z = -side * Math.PI * 0.5;
      tip.position.x = side * (fLen + 0.18);
      fGroup.add(tip);

      wg.add(fGroup);
    }
    return wg;
  }
  const leftWing = makeSeraphicWing(-1);
  const rightWing = makeSeraphicWing(1);
  body.add(leftWing, rightWing);

  // --- Articulated Armored Arms with Twin Split-Prong Celestial Eclipse Greatswords ---
  function makeEclipseBladeArm(side: number) {
    const arm = new THREE.Group();
    arm.position.set(side * 1.22, 2.72, 0.08);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.68, 8), obsidianArchonMat);
    upper.position.y = -0.32;
    arm.add(upper);

    const gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.62, 8), goldArchonMat);
    gauntlet.position.set(0, -0.92, 0.12);
    gauntlet.rotation.x = -0.25;
    arm.add(gauntlet);

    // Split-Prong Celestial Eclipse Greatsword
    const sword = new THREE.Group();
    sword.position.set(0, -1.24, 0.28);
    sword.rotation.x = Math.PI * 0.42;

    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.72, 6), obsidianArchonMat);
    hilt.position.y = -0.05;
    sword.add(hilt);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.14), goldArchonMat);
    guard.position.y = 0.34;
    sword.add(guard);

    const guardGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), violetEnergyMat);
    guardGem.position.set(0, 0.34, 0.08);
    sword.add(guardGem);

    // Twin Outer Obsidian-Gold Prongs framing a blazing starlight plasma core
    for (const pSide of [-1, 1]) {
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.35, 0.09), goldArchonMat);
      prong.position.set(pSide * 0.11, 1.56, 0);
      sword.add(prong);
    }
    const plasmaCore = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.65, 0.05), violetEnergyMat);
    plasmaCore.position.y = 1.72;
    sword.add(plasmaCore);

    const brightTip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.56, 4), brightGoldMat);
    brightTip.position.y = 3.24;
    brightTip.scale.set(1.0, 1.0, 0.45);
    sword.add(brightTip);

    arm.add(sword);
    return arm;
  }
  const leftArm = makeEclipseBladeArm(-1);
  const rightArm = makeEclipseBladeArm(1);
  body.add(leftArm, rightArm);

  const pos = new THREE.Vector3(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 1.8, ECLIPSE_ARENA.z);
  const homeYaw = Math.atan2(-ECLIPSE_ARENA.x, -ECLIPSE_ARENA.z);
  root.position.copy(pos);
  root.rotation.y = homeYaw;
  scene.add(root);

  return {
    id: 'vaelor',
    title: 'VAELOR · THE ECLIPSE SOVEREIGN',
    group: root,
    bodyGroup: body,
    haloMesh,
    innerHalo,
    coreRing,
    leftWing,
    rightWing,
    leftArm,
    rightArm,
    headGroup,
    capeSegments,
    hitFlashMat: [obsidianArchonMat, royalRobeMat],
    pos,
    homePos: pos.clone(),
    homeYaw,
    yaw: homeYaw,
    hp: 1250,
    maxHp: 1250,
    phase: 1,
    engaged: false,
    dead: false,
    state: 'IDLE',
    stateTimer: 0,
    attackCooldown: 1.0,
    subTimer: 0,
    subCount: 0,
    wingSpread: 0,
    castSide: 1,
    castPulse: 0,
    swingHitDone: false,
    beamMesh: null,
    beamShield: null,
    redShockVfx: null,
    skyBeams: [],
    giantBeam: null,
    shieldHp: 0,
    shieldMaxHp: 0,
    shieldHitFlash: 0,
    shieldStage: 0,
    ultCineTimer: 0,
    ultCineDuration: 3.3,
    ultTargetPos: new THREE.Vector3(),
    ultThrown: false,
    ultDetonated: false,
    beamSequenceCooldown: 8.5,
    otherAttacksSinceBeam: 0,
    beamWindupDuration: 0.95,
    beamAngle: 0,
    beamHitCooldown: 0,
    hitFlashTimer: 0,
    meteors: [],
    geysers: [],
    shockwaves: [],
    telegraphs: [],
  };
}

export function clearVaelorHazards(scene: THREE.Scene, vaelor: VaelorBoss) {
  vaelor.telegraphs.forEach((t) => {
    scene.remove(t.mesh);
    disposeObject3D(t.mesh);
  });
  vaelor.telegraphs = [];
  vaelor.meteors.forEach((m) => {
    scene.remove(m.group);
    disposeObject3D(m.group);
    scene.remove(m.ring);
    disposeObject3D(m.ring);
  });
  vaelor.meteors = [];
  vaelor.geysers.forEach((g) => {
    scene.remove(g.ring);
    disposeObject3D(g.ring);
    scene.remove(g.pillar);
    disposeObject3D(g.pillar);
  });
  vaelor.geysers = [];
  vaelor.shockwaves.forEach((s) => {
    scene.remove(s.group);
    disposeObject3D(s.group);
  });
  vaelor.shockwaves = [];
  vaelor.skyBeams.forEach((sb) => {
    scene.remove(sb.ring);
    disposeObject3D(sb.ring);
    scene.remove(sb.beamGroup);
    disposeObject3D(sb.beamGroup);
  });
  vaelor.skyBeams = [];
  if (vaelor.giantBeam) {
    scene.remove(vaelor.giantBeam.group);
    disposeObject3D(vaelor.giantBeam.group);
    vaelor.giantBeam = null;
  }
  if (vaelor.beamMesh) {
    scene.remove(vaelor.beamMesh.group);
    disposeObject3D(vaelor.beamMesh.group);
    vaelor.beamMesh = null;
  }
  if (vaelor.beamShield) {
    scene.remove(vaelor.beamShield.group);
    disposeObject3D(vaelor.beamShield.group);
    vaelor.beamShield = null;
  }
  if (vaelor.redShockVfx) {
    scene.remove(vaelor.redShockVfx.group);
    disposeObject3D(vaelor.redShockVfx.group);
    vaelor.redShockVfx = null;
  }
  vaelor.shieldHp = 0;
  vaelor.shieldMaxHp = 0;
  vaelor.shieldHitFlash = 0;
  vaelor.shieldStage = 0;
  vaelor.ultThrown = false;
  vaelor.ultDetonated = false;
  vaelor.hitFlashMat[0].emissive.setHex(0x000000);
  vaelor.hitFlashMat[0].emissiveIntensity = 0;
}

export function damageVaelorBeamShield(
  vaelor: VaelorBoss,
  rawAmount: number,
  isSkill: boolean,
  ctx: BossContext,
): { absorbedByShield: boolean; broken: boolean; shieldDamage: number; backfireDamage: number } {
  const breakableState =
    vaelor.state === 'BEAM_WINDUP' ||
    vaelor.state === 'BEAM_SWEEP' ||
    vaelor.state === 'BEAM_SKY_BARRAGE' ||
    vaelor.state === 'BEAM_ULTIMATE_CHARGE';

  if (vaelor.dead || !vaelor.engaged || !vaelor.beamShield || vaelor.shieldHp <= 0 || !breakableState) {
    return { absorbedByShield: false, broken: false, shieldDamage: 0, backfireDamage: 0 };
  }

  // Balanced multi-hit shield damage: Skills shred 1.55x (never 1-shot), sword combos deal 0.85x
  const shieldDamage = Math.max(1, Math.round(rawAmount * (isSkill ? 1.55 : 0.85)));
  vaelor.shieldHp = Math.max(0, vaelor.shieldHp - shieldDamage);
  vaelor.shieldHitFlash = 1.0;

  const hitPos = new THREE.Vector3(vaelor.pos.x, vaelor.pos.y + 1.25, vaelor.pos.z);
  ctx.audio.playHitImpact(isSkill);
  ctx.vfx.spawnBurst(hitPos, isSkill ? 0xfde047 : 0x38bdf8, isSkill ? 14 : 8, 2.2);
  ctx.vfx.spawnDamageNumber(hitPos, shieldDamage, isSkill ? 'crit' : 'normal');
  if (isSkill) {
    ctx.vfx.triggerShake(0.18);
  }

  // Shield still stands -> absorbs this hit completely
  if (vaelor.shieldHp > 0) {
    return { absorbedByShield: true, broken: false, shieldDamage, backfireDamage: 0 };
  }

  // Shield HP reached 0 -> SHATTER, cancel all active beam hazards & backfire-stun Vaelor!
  const brokenStage = vaelor.shieldStage;
  ctx.scene.remove(vaelor.beamShield.group);
  disposeObject3D(vaelor.beamShield.group);
  vaelor.beamShield = null;

  if (vaelor.beamMesh) {
    ctx.scene.remove(vaelor.beamMesh.group);
    disposeObject3D(vaelor.beamMesh.group);
    vaelor.beamMesh = null;
  }
  vaelor.skyBeams.forEach((sb) => {
    ctx.scene.remove(sb.ring);
    disposeObject3D(sb.ring);
    ctx.scene.remove(sb.beamGroup);
    disposeObject3D(sb.beamGroup);
  });
  vaelor.skyBeams = [];
  if (vaelor.giantBeam) {
    ctx.scene.remove(vaelor.giantBeam.group);
    disposeObject3D(vaelor.giantBeam.group);
    vaelor.giantBeam = null;
  }

  vaelor.shieldHp = 0;
  vaelor.shieldMaxHp = 0;
  vaelor.shieldHitFlash = 0;
  vaelor.shieldStage = 0;

  const blastCenter = vaelor.pos.clone();
  ctx.audio.stopVaelorChargeSfx();
  ctx.audio.playSealShatter();
  ctx.audio.playGuardBreak();
  ctx.audio.playEclipseBurst(true);
  ctx.audio.playElectricShock(true);

  ctx.vfx.hitStopTimer = 0.068;
  ctx.vfx.triggerShake(0.5);
  ctx.vfx.spawnParryClash(blastCenter, 0xfde047, true);
  ctx.vfx.spawnBurst(blastCenter, 0xff1e2d, 28, 4.4);
  ctx.vfx.spawnBurst(blastCenter, 0xfde047, 24, 3.8);
  ctx.vfx.spawnBurst(blastCenter, 0xe879f9, 18, 3.2);
  ctx.vfx.spawnCombatCallout(blastCenter, 'SHIELD SHATTERED · BACKFIRE!', 'guard-break');

  if (vaelor.redShockVfx) {
    ctx.scene.remove(vaelor.redShockVfx.group);
    disposeObject3D(vaelor.redShockVfx.group);
  }
  vaelor.redShockVfx = createVaelorRedShockVfx(vaelor.pos.x, vaelor.pos.y, vaelor.pos.z);
  ctx.scene.add(vaelor.redShockVfx.group);

  vaelor.state = 'BEAM_STUNNED';
  vaelor.stateTimer = 3.8;
  vaelor.beamHitCooldown = 0;

  return {
    absorbedByShield: true,
    broken: true,
    shieldDamage,
    backfireDamage: Math.round(vaelor.maxHp * (brokenStage === 3 ? 0.15 : 0.13)),
  };
}

export function resetVaelor(vaelor: VaelorBoss, ctx: BossContext) {
  ctx.audio.stopVaelorChargeSfx();
  clearVaelorHazards(ctx.scene, vaelor);
  vaelor.engaged = false;
  vaelor.hp = vaelor.maxHp;
  vaelor.phase = 1;
  vaelor.state = 'RETURNING';
  vaelor.attackCooldown = 1.0;
  vaelor.beamSequenceCooldown = 8.5;
  vaelor.otherAttacksSinceBeam = 0;
  vaelor.wingSpread = 0;
  vaelor.castPulse = 0;
  vaelor.swingHitDone = false;
  vaelor.bodyGroup.rotation.set(0, 0, 0);
  vaelor.bodyGroup.position.set(0, 0, 0);
  ctx.hideBossHUD();
  if (!ctx.anyOtherBossEngaged('vaelor') && !ctx.endingActive) {
    ctx.audio.setMusicTrack('explore');
  }
}

export function animateVaelorAmbient(vaelor: VaelorBoss, elapsed: number, wingSpreadBoost = 0) {
  vaelor.haloMesh.rotation.z = elapsed * 1.15;
  vaelor.innerHalo.rotation.z = -elapsed * 2.4;
  vaelor.coreRing.rotation.z = elapsed * 2.8;
  const flap = Math.sin(elapsed * 3.0) * 0.16;
  vaelor.leftWing.rotation.y = 0.24 - wingSpreadBoost + flap;
  vaelor.rightWing.rotation.y = -0.24 + wingSpreadBoost - flap;
  for (let i = 0; i < vaelor.capeSegments.length; i++) {
    vaelor.capeSegments[i].rotation.x = 0.14 + Math.sin(elapsed * 3.1 - i * 0.7) * 0.1;
  }
}

export function updateVaelor(vaelor: VaelorBoss, dt: number, elapsed: number, ctx: BossContext) {
  if (vaelor.dead) return;

  if (vaelor.hitFlashTimer > 0) {
    vaelor.hitFlashTimer -= dt;
    vaelor.hitFlashMat[0].emissive.setHex(vaelor.hitFlashTimer > 0 ? 0xffffff : 0x000000);
    vaelor.hitFlashMat[0].emissiveIntensity = vaelor.hitFlashTimer > 0 ? 0.65 : 0;
  }

  if (ctx.bossIntroActive) {
    animateVaelorAmbient(vaelor, elapsed, 0.22);
    return;
  }

  const pDist = Math.hypot(ctx.playerPos.x - ECLIPSE_ARENA.x, ctx.playerPos.z - ECLIPSE_ARENA.z);
  const inArena = ctx.sealBroken && pDist < ECLIPSE_ARENA.engageDist && !ctx.playerDead;
  const leftArena = pDist > ECLIPSE_ARENA.leashDist || ctx.playerDead;

  if (!vaelor.engaged && inArena) {
    if (ctx.tryStartBossIntro('vaelor')) return;
    vaelor.engaged = true;
    vaelor.state = 'HOVER_STALK';
    vaelor.attackCooldown = 0.85;
    vaelor.beamSequenceCooldown = 8.5;
    vaelor.otherAttacksSinceBeam = 0;
    ctx.showBossHUD(vaelor, 'theme-violet');
    ctx.audio.setMusicTrack('vaelor');
    ctx.audio.playBossRoar();
  } else if (vaelor.engaged && leftArena) {
    resetVaelor(vaelor, ctx);
  }

  const spawnVaelorMeteor = (tx: number, tz: number) => {
    const dx = tx - ECLIPSE_ARENA.x;
    const dz = tz - ECLIPSE_ARENA.z;
    const d = Math.hypot(dx, dz);
    if (d > ECLIPSE_ARENA.bossMaxDist) {
      tx = ECLIPSE_ARENA.x + (dx / d) * ECLIPSE_ARENA.bossMaxDist;
      tz = ECLIPSE_ARENA.z + (dz / d) * ECLIPSE_ARENA.bossMaxDist;
    }
    const meteorVfx = createEclipseMeteorVfx(tx, ECLIPSE_ARENA.floorY, tz);
    ctx.scene.add(meteorVfx.ring);
    ctx.scene.add(meteorVfx.group);
    vaelor.meteors.push(meteorVfx);
  };

  const spawnEclipseGeyser = (tx: number, tz: number) => {
    const dx = tx - ECLIPSE_ARENA.x;
    const dz = tz - ECLIPSE_ARENA.z;
    const d = Math.hypot(dx, dz);
    if (d > ECLIPSE_ARENA.bossMaxDist) {
      tx = ECLIPSE_ARENA.x + (dx / d) * ECLIPSE_ARENA.bossMaxDist;
      tz = ECLIPSE_ARENA.z + (dz / d) * ECLIPSE_ARENA.bossMaxDist;
    }
    const pillarVfx = createEclipsePillarVfx(tx, ECLIPSE_ARENA.floorY, tz, 0.85);
    ctx.scene.add(pillarVfx.ring);
    ctx.scene.add(pillarVfx.pillar);
    vaelor.geysers.push(pillarVfx);
  };

  const spawnSkyBeam = (tx: number, tz: number) => {
    let dx = tx - ECLIPSE_ARENA.x;
    let dz = tz - ECLIPSE_ARENA.z;
    let d = Math.hypot(dx, dz);
    // Keep beams within arena ring & slightly outside Vaelor's immediate core so close-range shield-breakers can dodge fairly
    if (d < 2.85) {
      const fallbackAngle = Math.atan2(dz, dx) || Math.random() * Math.PI * 2;
      dx = Math.cos(fallbackAngle) * 2.95;
      dz = Math.sin(fallbackAngle) * 2.95;
      d = 2.95;
    }
    if (d > ECLIPSE_ARENA.bossMaxDist) {
      dx = (dx / d) * ECLIPSE_ARENA.bossMaxDist;
      dz = (dz / d) * ECLIPSE_ARENA.bossMaxDist;
    }
    const sb = createVaelorSkyBeamVfx(ECLIPSE_ARENA.x + dx, ECLIPSE_ARENA.floorY, ECLIPSE_ARENA.z + dz, 0.68);
    ctx.scene.add(sb.ring);
    ctx.scene.add(sb.beamGroup);
    vaelor.skyBeams.push(sb);
  };

  vaelor.shieldHitFlash = Math.max(0, vaelor.shieldHitFlash - dt * 4.6);
  const shieldIntegrity =
    vaelor.shieldMaxHp > 0 ? clamp(vaelor.shieldHp / vaelor.shieldMaxHp, 0, 1) : 1.0;

  for (let i = 0; i < vaelor.telegraphs.length; i++) {
    const t = vaelor.telegraphs[i];
    t.age += dt;
    t.mat.uniforms.uTime.value = elapsed;
    t.mat.uniforms.uProgress.value = clamp(t.age / Math.max(0.1, t.duration), 0, 1);
  }

  for (let i = vaelor.skyBeams.length - 1; i >= 0; i--) {
    const sb = vaelor.skyBeams[i];
    if (!sb.struck) {
      sb.timer -= dt;
      if (sb.timer <= 0) {
        sb.struck = true;
        sb.ring.visible = false;
        sb.beamGroup.visible = true;
        ctx.audio.playVaelorSkyBeamStrike();
        ctx.vfx.triggerShake(0.2);
        ctx.vfx.spawnBurst(new THREE.Vector3(sb.x, ECLIPSE_ARENA.floorY + 0.65, sb.z), 0xfde047, 12, 2.4);
        ctx.vfx.spawnBurst(new THREE.Vector3(sb.x, ECLIPSE_ARENA.floorY + 1.0, sb.z), 0xe879f9, 10, 2.0);
        if (Math.hypot(ctx.playerPos.x - sb.x, ctx.playerPos.z - sb.z) < 2.35) {
          ctx.damagePlayer(18);
        }
      }
    }
    updateVaelorSkyBeamVfx(sb, dt, elapsed);
    if (sb.struck && sb.fade <= 0) {
      ctx.scene.remove(sb.ring);
      disposeObject3D(sb.ring);
      ctx.scene.remove(sb.beamGroup);
      disposeObject3D(sb.beamGroup);
      vaelor.skyBeams.splice(i, 1);
    }
  }

  for (let i = vaelor.meteors.length - 1; i >= 0; i--) {
    const m = vaelor.meteors[i];
    updateEclipseMeteorVfx(m, dt, elapsed);
    if (m.y <= ECLIPSE_ARENA.floorY + 0.6) {
      ctx.audio.playBossSlam();
      ctx.audio.playEclipseBurst(false);
      ctx.vfx.triggerShake(0.28);
      ctx.vfx.spawnBurst(new THREE.Vector3(m.x, ECLIPSE_ARENA.floorY + 0.5, m.z), 0xe879f9, 16, 2.8);
      ctx.vfx.spawnBurst(new THREE.Vector3(m.x, ECLIPSE_ARENA.floorY + 0.8, m.z), 0xfde047, 10, 2.2);
      if (Math.hypot(ctx.playerPos.x - m.x, ctx.playerPos.z - m.z) < 2.85) ctx.damagePlayer(22);
      ctx.scene.remove(m.group);
      disposeObject3D(m.group);
      ctx.scene.remove(m.ring);
      disposeObject3D(m.ring);
      vaelor.meteors.splice(i, 1);
    }
  }

  for (let i = vaelor.geysers.length - 1; i >= 0; i--) {
    const g = vaelor.geysers[i];
    g.timer -= dt;
    if (g.timer <= 0 && !g.erupted) {
      g.erupted = true;
      g.pillar.visible = true;
      g.pillar.scale.set(0.65, 0.12, 0.65);
      g.ring.visible = false;
      ctx.audio.playEclipseBurst(false);
      ctx.vfx.triggerShake(0.25);
      ctx.vfx.spawnBurst(new THREE.Vector3(g.x, ECLIPSE_ARENA.floorY + 1.0, g.z), 0xc084fc, 14, 2.5);
      ctx.vfx.spawnBurst(new THREE.Vector3(g.x, ECLIPSE_ARENA.floorY + 1.4, g.z), 0xfde047, 10, 2.0);
      if (Math.hypot(ctx.playerPos.x - g.x, ctx.playerPos.z - g.z) < 2.65) ctx.damagePlayer(20);
    }
    updateEclipsePillarVfx(g, dt, elapsed);
    if (g.erupted && g.fade <= 0) {
      ctx.scene.remove(g.ring);
      disposeObject3D(g.ring);
      ctx.scene.remove(g.pillar);
      disposeObject3D(g.pillar);
      vaelor.geysers.splice(i, 1);
    }
  }

  for (let i = vaelor.shockwaves.length - 1; i >= 0; i--) {
    const sw = vaelor.shockwaves[i];
    sw.radius += 17.5 * dt;
    updateShockwaveVfx(sw, 23.0, elapsed);
    const pd = Math.hypot(ctx.playerPos.x - sw.x, ctx.playerPos.z - sw.z);
    if (!sw.hitPlayer && Math.abs(pd - sw.radius) < 1.2 && ctx.playerPos.y < ECLIPSE_ARENA.floorY + 1.15) {
      sw.hitPlayer = true;
      ctx.damagePlayer(20);
    }
    if (sw.radius > 23.0) {
      ctx.scene.remove(sw.group);
      disposeObject3D(sw.group);
      vaelor.shockwaves.splice(i, 1);
    }
  }

  const toPX = ctx.playerPos.x - vaelor.pos.x;
  const toPZ = ctx.playerPos.z - vaelor.pos.z;
  const distP = Math.hypot(toPX, toPZ);
  const speedMult = vaelor.phase === 2 ? 1.32 : 1.0;
  vaelor.castPulse = Math.max(0, vaelor.castPulse - dt * 3.2);

  // Tick down dedicated 3-stage Light Beam anti-spam cooldown only while fighting normally
  const inBeamSequence =
    vaelor.state === 'BEAM_WINDUP' ||
    vaelor.state === 'BEAM_SWEEP' ||
    vaelor.state === 'BEAM_SKY_BARRAGE' ||
    vaelor.state === 'BEAM_ULTIMATE_CHARGE' ||
    vaelor.state === 'BEAM_ULTIMATE_CINEMATIC' ||
    vaelor.state === 'BEAM_STUNNED';
  if (vaelor.engaged && !inBeamSequence && vaelor.beamSequenceCooldown > 0) {
    vaelor.beamSequenceCooldown = Math.max(0, vaelor.beamSequenceCooldown - dt);
  }

  // Smooth damped pose targets for commanding Archon combat + dynamic seraphic wings
  let tBodyY = Math.sin(elapsed * 2.8) * 0.22;
  let tBodyPitch = 0;
  let tBodyTwist = 0;
  let tBodyRoll = 0;
  let tHeadPitch = 0;
  let tLArmX = 0.12;
  let tLArmY = 0;
  let tLArmZ = 0.14;
  let tRArmX = 0.12;
  let tRArmY = 0;
  let tRArmZ = -0.14;
  let tWingSpread = 0.08;
  let dampRate = 9;

  if (vaelor.state === 'IDLE') {
    const targetIdleYaw = distP < 80 ? Math.atan2(toPX, toPZ) : vaelor.homeYaw;
    vaelor.yaw = dampAngle(vaelor.yaw, targetIdleYaw, 3.2, dt);
    tBodyY = Math.sin(elapsed * 2.4) * 0.25;
    tLArmX = 0.1;
    tLArmZ = 0.14;
    tRArmX = 0.1;
    tRArmZ = -0.14;
    tWingSpread = 0.04;
    dampRate = 6;
  } else if (vaelor.state === 'RETURNING') {
    const dx = vaelor.homePos.x - vaelor.pos.x;
    const dz = vaelor.homePos.z - vaelor.pos.z;
    const d = Math.hypot(dx, dz);
    tBodyPitch = 0.22;
    tWingSpread = 0.24;
    if (d < 0.4) {
      vaelor.pos.copy(vaelor.homePos);
      vaelor.yaw = vaelor.homeYaw;
      vaelor.state = 'IDLE';
    } else {
      vaelor.pos.x += (dx / d) * 10.0 * dt;
      vaelor.pos.z += (dz / d) * 10.0 * dt;
      vaelor.yaw = dampAngle(vaelor.yaw, Math.atan2(dx, dz), 7, dt);
    }
  } else if (vaelor.state === 'HOVER_STALK') {
    vaelor.yaw = dampAngle(vaelor.yaw, Math.atan2(toPX, toPZ), 9, dt);
    if (distP > 6.5) {
      vaelor.pos.x += (toPX / distP) * 5.6 * speedMult * dt;
      vaelor.pos.z += (toPZ / distP) * 5.6 * speedMult * dt;
    }
    // Menacing Archon predator hover — forward lean with twin greatswords poised wide
    tBodyY = Math.sin(elapsed * 3.0) * 0.24;
    tBodyPitch = distP > 6.8 ? 0.16 : 0.05;
    tLArmX = 0.24 + Math.sin(elapsed * 2.6) * 0.08;
    tRArmX = 0.24 - Math.sin(elapsed * 2.6) * 0.08;
    tLArmZ = 0.26;
    tRArmZ = -0.26;
    tWingSpread = 0.14;
    dampRate = 8.5;

    vaelor.attackCooldown -= dt * speedMult;
    if (vaelor.attackCooldown <= 0) {
      // Anti-spam gate: requires BOTH cooldown (22-26s) AND at least 3 normal moves before repeating Light Beam
      const beamReady =
        vaelor.beamSequenceCooldown <= 0 && vaelor.otherAttacksSinceBeam >= 3;
      const roll = Math.random();
      const triggerBeam =
        beamReady && (vaelor.otherAttacksSinceBeam >= 5 || roll >= 0.72);

      if (triggerBeam) {
        // Teleport to center with a clear fair reaction windup & breakable arcane shield dome!
        ctx.vfx.spawnBurst(vaelor.pos, 0xc084fc, 14, 2.2);
        vaelor.pos.x = ECLIPSE_ARENA.x;
        vaelor.pos.z = ECLIPSE_ARENA.z;
        ctx.vfx.spawnBurst(vaelor.pos, 0xfde047, 16, 2.5);
        ctx.audio.playDash();
        ctx.audio.playVaelorBeamCharge();

        vaelor.state = 'BEAM_WINDUP';
        vaelor.beamWindupDuration = vaelor.phase === 2 ? 0.88 : 0.98;
        vaelor.stateTimer = vaelor.beamWindupDuration;
        vaelor.beamHitCooldown = 0;
        vaelor.shieldMaxHp = vaelor.phase === 2 ? 285 : 220;
        vaelor.shieldHp = vaelor.shieldMaxHp;
        vaelor.shieldHitFlash = 0;
        vaelor.shieldStage = 1;
        vaelor.otherAttacksSinceBeam = 0;
        vaelor.beamSequenceCooldown = vaelor.phase === 2 ? 22.0 : 26.0;
        vaelor.beamAngle =
          Math.atan2(ctx.playerPos.z - ECLIPSE_ARENA.z, ctx.playerPos.x - ECLIPSE_ARENA.x) - 0.98;
        vaelor.yaw = Math.atan2(Math.cos(vaelor.beamAngle), Math.sin(vaelor.beamAngle));

        if (vaelor.beamShield) {
          ctx.scene.remove(vaelor.beamShield.group);
          disposeObject3D(vaelor.beamShield.group);
        }
        vaelor.beamShield = createVaelorBeamShieldVfx(
          ECLIPSE_ARENA.x,
          ECLIPSE_ARENA.floorY,
          ECLIPSE_ARENA.z,
        );
        ctx.scene.add(vaelor.beamShield.group);
      } else if (vaelor.phase === 2 && roll < 0.36) {
        vaelor.otherAttacksSinceBeam++;
        vaelor.state = 'CONVERGENCE';
        vaelor.subCount = 3;
        vaelor.subTimer = 0.15;
        vaelor.castSide = 1;
        ctx.audio.playBossWindup();
      } else if (roll < 0.64) {
        vaelor.otherAttacksSinceBeam++;
        vaelor.state = 'BLINK_WARN';
        vaelor.stateTimer = 0.46;
        vaelor.swingHitDone = false;
        ctx.vfx.spawnBurst(vaelor.pos, 0xc084fc, 14, 2.2);
        ctx.audio.playDash();
        const bx = ctx.playerPos.x - Math.sin(ctx.playerYaw) * 3.2;
        const bz = ctx.playerPos.z - Math.cos(ctx.playerYaw) * 3.2;
        vaelor.pos.x = bx;
        vaelor.pos.z = bz;
        vaelor.yaw = Math.atan2(ctx.playerPos.x - bx, ctx.playerPos.z - bz);
        const warnMat = createTelegraphMaterial('eclipse', true);
        const warnRing = new THREE.Mesh(new THREE.CircleGeometry(4.9, 32), warnMat);
        warnRing.rotation.x = -Math.PI / 2;
        warnRing.position.set(vaelor.pos.x, ECLIPSE_ARENA.floorY + 0.14, vaelor.pos.z);
        ctx.scene.add(warnRing);
        vaelor.telegraphs.push({ mesh: warnRing, mat: warnMat, age: 0, duration: 0.46 });
      } else {
        vaelor.otherAttacksSinceBeam++;
        vaelor.state = 'METEOR_CAST';
        vaelor.subCount = vaelor.phase === 2 ? 6 : 5;
        vaelor.subTimer = 0.15;
        vaelor.castSide = 1;
        ctx.audio.playBossWindup();
      }
    }
  } else if (vaelor.state === 'BEAM_WINDUP') {
    // Stage 1 Windup: Coiled asymmetric duelist draw — left arm aims along beam telegraph, right draws back charging!
    vaelor.stateTimer -= dt;
    const chargeProg = clamp(1.0 - vaelor.stateTimer / Math.max(0.1, vaelor.beamWindupDuration), 0, 1);
    const beamTargetYaw = Math.atan2(Math.cos(vaelor.beamAngle), Math.sin(vaelor.beamAngle));
    vaelor.yaw = dampAngle(vaelor.yaw, beamTargetYaw, 14, dt);

    tBodyY = 0.24 + chargeProg * 0.24;
    tBodyPitch = lerp(-0.18, 0.04, chargeProg);
    tBodyTwist = lerp(-0.52, -0.34, chargeProg);
    tBodyRoll = lerp(0.12, -0.06, chargeProg);
    tHeadPitch = -0.06;
    // Left arm points ahead locking the target angle; Right sword arm coils back then snaps forward!
    tLArmX = lerp(-1.45, 0.18, chargeProg * chargeProg);
    tLArmY = lerp(0.12, -0.34, chargeProg);
    tLArmZ = lerp(0.16, -0.62, chargeProg);
    tRArmX = lerp(-0.55, -1.56, chargeProg);
    tRArmY = lerp(-0.48, 0.04, chargeProg);
    tRArmZ = lerp(-0.42, 0.06, chargeProg);
    tWingSpread = lerp(-0.24, 0.44, chargeProg);
    dampRate = 13;

    if (vaelor.beamShield) {
      updateVaelorBeamShieldVfx(
        vaelor.beamShield,
        dt,
        elapsed,
        chargeProg,
        true,
        vaelor.beamAngle,
        shieldIntegrity,
        vaelor.shieldHitFlash,
      );
    }

    if (vaelor.stateTimer <= 0) {
      vaelor.state = 'BEAM_SWEEP';
      vaelor.stateTimer = 2.85;
      vaelor.beamHitCooldown = 0;
      ctx.audio.playLaserHum();
      vaelor.beamMesh = createEclipseBeamVfx(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 1.15, ECLIPSE_ARENA.z);
      vaelor.beamMesh.group.rotation.y = -vaelor.beamAngle;
      ctx.scene.add(vaelor.beamMesh.group);
    }
  } else if (vaelor.state === 'BLINK_WARN') {
    // Coiled shadow-blink pose: wings folded inward tight, twin greatswords raised crossed overhead
    vaelor.yaw = dampAngle(vaelor.yaw, Math.atan2(toPX, toPZ), 8, dt);
    tBodyY = 0.25;
    tBodyPitch = -0.22;
    tLArmX = -2.12;
    tLArmY = -0.32;
    tLArmZ = 0.45;
    tRArmX = -2.12;
    tRArmY = 0.32;
    tRArmZ = -0.45;
    tWingSpread = -0.34;
    dampRate = 15;

    vaelor.stateTimer -= dt;
    if (vaelor.stateTimer <= 0) {
      vaelor.telegraphs.forEach((t) => {
        ctx.scene.remove(t.mesh);
        disposeObject3D(t.mesh);
      });
      vaelor.telegraphs = [];
      vaelor.state = 'BLINK_SLASH';
      vaelor.stateTimer = 0.38;
      vaelor.swingHitDone = false;
      ctx.audio.playSwordSwing(3);
    }
  } else if (vaelor.state === 'BLINK_SLASH') {
    // Animated twin-blade X-cross cleave with explosive wing flare & torso plunge!
    vaelor.stateTimer -= dt;
    const p = clamp(1.0 - vaelor.stateTimer / 0.38, 0, 1);
    const whip = 1.0 - Math.pow(1.0 - p, 2.8);

    tBodyY = lerp(0.25, -0.32, whip);
    tBodyPitch = lerp(-0.22, 0.38, whip);
    tLArmX = lerp(-2.12, 1.12, whip);
    tRArmX = lerp(-2.12, 1.12, whip);
    tLArmY = lerp(-0.32, 0.48, whip);
    tRArmY = lerp(0.32, -0.48, whip);
    tLArmZ = lerp(0.45, -0.72, whip);
    tRArmZ = lerp(-0.45, 0.72, whip);
    tWingSpread = lerp(-0.34, 0.58, whip);
    dampRate = 28;

    if (!vaelor.swingHitDone && p >= 0.22) {
      vaelor.swingHitDone = true;
      ctx.audio.playEclipseBurst(true);
      ctx.vfx.spawnSlashArc(vaelor.pos, vaelor.yaw, 5.4, 0xe879f9, 0.22, 0.36, 0.28, 1, 1.45);
      ctx.vfx.spawnSlashArc(vaelor.pos, vaelor.yaw, 5.4, 0xfde047, -0.22, -0.36, 0.28, -1, 1.45);
      ctx.vfx.triggerShake(0.30);
      if (Math.hypot(ctx.playerPos.x - vaelor.pos.x, ctx.playerPos.z - vaelor.pos.z) < 5.0) {
        ctx.damagePlayer(22);
      }
    }

    if (vaelor.stateTimer <= 0) {
      vaelor.state = 'RECOVER';
      vaelor.stateTimer = 0.85;
      vaelor.attackCooldown = 1.15;
    }
  } else if (vaelor.state === 'METEOR_CAST') {
    // Imperious elevated invocation with alternating commanding sword-point gestures
    vaelor.yaw = dampAngle(vaelor.yaw, Math.atan2(toPX, toPZ), 9, dt);
    const pulse = vaelor.castPulse;
    const side = vaelor.castSide;
    tBodyY = 1.1 + pulse * 0.2;
    tBodyPitch = -0.14;
    tBodyTwist = side * (0.14 + pulse * 0.24);
    tHeadPitch = -0.18;
    tLArmX = side < 0 ? -2.45 + pulse * 0.75 : -2.15;
    tRArmX = side > 0 ? -2.45 + pulse * 0.75 : -2.15;
    tLArmZ = -0.25;
    tRArmZ = 0.25;
    tWingSpread = 0.36 + pulse * 0.14;
    dampRate = 13;

    vaelor.subTimer -= dt;
    if (vaelor.subTimer <= 0) {
      vaelor.castSide = -vaelor.castSide;
      vaelor.castPulse = 1.0;
      const rx = ctx.playerPos.x + (Math.random() - 0.5) * 9.0;
      const rz = ctx.playerPos.z + (Math.random() - 0.5) * 9.0;
      spawnVaelorMeteor(rx, rz);
      vaelor.subCount--;
      vaelor.subTimer = 0.28;
      if (vaelor.subCount <= 0) {
        vaelor.state = 'RECOVER';
        vaelor.stateTimer = 1.05;
        vaelor.attackCooldown = 1.25;
      }
    }
  } else if (vaelor.state === 'BEAM_SWEEP') {
    // STAGE 1 ANIMATION: Asymmetric One-Handed Solar Channeling Sweep with Dynamic Banking Lean!
    vaelor.stateTimer -= dt;
    vaelor.beamHitCooldown = Math.max(0, vaelor.beamHitCooldown - dt);
    vaelor.beamAngle += (vaelor.phase === 2 ? 2.45 : 2.0) * dt;

    const beamTargetYaw = Math.atan2(Math.cos(vaelor.beamAngle), Math.sin(vaelor.beamAngle));
    vaelor.yaw = dampAngle(vaelor.yaw, beamTargetYaw, 18, dt);
    const recoil = Math.sin(elapsed * 26.0) * 0.032;
    tBodyY = 0.34 + Math.sin(elapsed * 6.5) * 0.08;
    tBodyPitch = 0.14;
    tBodyTwist = -0.34;
    tBodyRoll = -0.15;
    tHeadPitch = 0.06;
    // Right blade thrusts dead-forward focusing the laser; Left arm sweeps wide & back for aerodynamic balance
    tRArmX = -1.58 + recoil;
    tRArmY = 0.06;
    tRArmZ = 0.06;
    tLArmX = 0.32 - recoil * 0.5;
    tLArmY = -0.36;
    tLArmZ = -0.72;
    tWingSpread = 0.52 + Math.sin(elapsed * 9.0) * 0.06;
    dampRate = 15;

    if (vaelor.beamShield) {
      updateVaelorBeamShieldVfx(
        vaelor.beamShield,
        dt,
        elapsed,
        1.0,
        false,
        vaelor.beamAngle,
        shieldIntegrity,
        vaelor.shieldHitFlash,
      );
    }

    if (vaelor.beamMesh) {
      vaelor.beamMesh.group.rotation.y = -vaelor.beamAngle;
      updateEclipseBeamVfx(vaelor.beamMesh, dt, elapsed);
      const bx = Math.cos(vaelor.beamAngle);
      const bz = Math.sin(vaelor.beamAngle);
      vaelor.beamMesh.sparkTimer -= dt;
      if (vaelor.beamMesh.sparkTimer <= 0) {
        vaelor.beamMesh.sparkTimer = 0.08;
        const sparkDist = 5.0 + Math.random() * 14.0;
        ctx.vfx.spawnBurst(
          new THREE.Vector3(ECLIPSE_ARENA.x + bx * sparkDist, ECLIPSE_ARENA.floorY + 0.35, ECLIPSE_ARENA.z + bz * sparkDist),
          Math.random() < 0.5 ? 0xfde047 : 0xe879f9,
          3,
          1.4,
        );
      }
      const px = ctx.playerPos.x - ECLIPSE_ARENA.x;
      const pz = ctx.playerPos.z - ECLIPSE_ARENA.z;
      const proj = px * bx + pz * bz;
      const perp = Math.abs(-px * bz + pz * bx);
      if (
        proj > 0.5 &&
        proj < 23.5 &&
        perp < 1.15 &&
        ctx.playerPos.y < ECLIPSE_ARENA.floorY + 1.4 &&
        vaelor.beamHitCooldown <= 0
      ) {
        vaelor.beamHitCooldown = 0.65;
        ctx.damagePlayer(20);
      }
    }
    if (vaelor.stateTimer <= 0) {
      // Stage 1 finished & shield STILL stands -> Advance to Stage 2: Sky-Falling Light Beam Barrage!
      if (vaelor.beamMesh) {
        ctx.scene.remove(vaelor.beamMesh.group);
        disposeObject3D(vaelor.beamMesh.group);
        vaelor.beamMesh = null;
      }
      vaelor.state = 'BEAM_SKY_BARRAGE';
      vaelor.shieldStage = 2;
      vaelor.subCount = vaelor.phase === 2 ? 13 : 11;
      vaelor.subTimer = 0.22;
      vaelor.stateTimer = 4.25;
      vaelor.castSide = 1;
      ctx.audio.playBossWindup();
      ctx.vfx.spawnBurst(new THREE.Vector3(vaelor.pos.x, vaelor.pos.y + 1.5, vaelor.pos.z), 0xfde047, 18, 3.0);
    }
  } else if (vaelor.state === 'BEAM_SKY_BARRAGE') {
    // STAGE 2 ANIMATION: Imperial Celestial Conductor — alternating overhead sword-strikes conducting sky beams!
    vaelor.stateTimer -= dt;
    vaelor.yaw = dampAngle(vaelor.yaw, Math.atan2(toPX, toPZ), 6.5, dt);
    const pulse = vaelor.castPulse;
    const side = vaelor.castSide;
    tBodyY = 1.15 + Math.sin(elapsed * 4.5) * 0.14 + pulse * 0.24;
    tBodyPitch = -0.24 + pulse * 0.12;
    tBodyTwist = side * (0.24 + pulse * 0.34);
    tBodyRoll = -side * (0.1 + pulse * 0.1);
    tHeadPitch = -0.34;
    // Active conducting arm snaps down from high overhead as each beam drops; off-hand holds skyward
    tLArmX = side < 0 ? lerp(-2.82, -1.38, pulse) : -2.42;
    tRArmX = side > 0 ? lerp(-2.82, -1.38, pulse) : -2.42;
    tLArmY = side < 0 ? -0.24 * pulse : 0.14;
    tRArmY = side > 0 ? 0.24 * pulse : -0.14;
    tLArmZ = side < 0 ? -0.58 : -0.26;
    tRArmZ = side > 0 ? 0.58 : 0.26;
    tWingSpread = 0.3 + pulse * 0.4;
    dampRate = 14;

    if (vaelor.beamShield) {
      updateVaelorBeamShieldVfx(
        vaelor.beamShield,
        dt,
        elapsed,
        1.0,
        false,
        0,
        shieldIntegrity,
        vaelor.shieldHitFlash,
      );
    }

    if (vaelor.subCount > 0) {
      vaelor.subTimer -= dt;
      if (vaelor.subTimer <= 0) {
        vaelor.castPulse = 1.0;
        vaelor.castSide = -vaelor.castSide;
        const idx = vaelor.subCount;
        if (idx % 2 === 1) {
          const sx = ctx.playerPos.x + (Math.random() - 0.5) * 4.2;
          const sz = ctx.playerPos.z + (Math.random() - 0.5) * 4.2;
          spawnSkyBeam(sx, sz);
        } else {
          const ang = elapsed * 2.1 + idx * 1.38 + (Math.random() - 0.5) * 0.45;
          const rad = 5.2 + Math.random() * 12.2;
          spawnSkyBeam(ECLIPSE_ARENA.x + Math.cos(ang) * rad, ECLIPSE_ARENA.z + Math.sin(ang) * rad);
        }
        vaelor.subCount--;
        vaelor.subTimer = vaelor.phase === 2 ? 0.28 : 0.33;
      }
    }

    if (vaelor.subCount <= 0 && vaelor.stateTimer <= 0) {
      // Stage 2 finished & shield STILL intact -> Advance to Stage 3A: Elevated Celestial Energy Orb Summon!
      vaelor.state = 'BEAM_ULTIMATE_CHARGE';
      vaelor.shieldStage = 3;
      vaelor.stateTimer = 2.65;
      ctx.audio.playBossRoar();
      ctx.audio.playVaelorUltimateCharge();
      ctx.vfx.triggerShake(0.28);
      ctx.vfx.spawnBurst(
        new THREE.Vector3(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 11.0, ECLIPSE_ARENA.z),
        0xfde047,
        24,
        3.8,
      );
      if (vaelor.giantBeam) {
        ctx.scene.remove(vaelor.giantBeam.group);
        disposeObject3D(vaelor.giantBeam.group);
      }
      vaelor.giantBeam = createVaelorGiantBeamVfx(
        ECLIPSE_ARENA.x,
        ECLIPSE_ARENA.floorY + 10.6,
        ECLIPSE_ARENA.z,
      );
      ctx.scene.add(vaelor.giantBeam.group);
    }
  } else if (vaelor.state === 'BEAM_ULTIMATE_CHARGE') {
    // STAGE 3A ANIMATION: Messianic Ascension — arms sweep from crucifixion stance up to cradle the HIGH Celestial Orb!
    vaelor.stateTimer -= dt;
    const chargeT = clamp(1.0 - vaelor.stateTimer / 2.65, 0, 1);
    const smoothC = chargeT * chargeT * (3 - 2 * chargeT);
    vaelor.yaw = dampAngle(vaelor.yaw, Math.atan2(toPX, toPZ), 8.5, dt);

    tBodyY = lerp(0.95, 1.65, smoothC) + Math.sin(elapsed * 14.0) * 0.04;
    tBodyPitch = lerp(-0.1, -0.26, smoothC);
    tBodyRoll = Math.sin(elapsed * 5.0) * 0.04;
    tHeadPitch = lerp(-0.22, -0.46, smoothC);
    // Sweep both arms from wide outward embrace UPWARD directly toward the elevated Eclipse Sun Orb!
    tLArmX = lerp(-1.85, -2.86, smoothC);
    tRArmX = lerp(-1.85, -2.86, smoothC);
    tLArmZ = lerp(-0.98, -0.34, smoothC);
    tRArmZ = lerp(0.98, 0.34, smoothC);
    tWingSpread = lerp(0.32, 0.74, smoothC);
    dampRate = 10;

    if (vaelor.beamShield) {
      updateVaelorBeamShieldVfx(
        vaelor.beamShield,
        dt,
        elapsed,
        1.0,
        false,
        0,
        shieldIntegrity,
        vaelor.shieldHitFlash,
      );
    }

    if (vaelor.giantBeam) {
      // Positioned HIGH above Vaelor's outstretched hands (~3.8m air gap above crown!) so body is 100% unobstructed
      const orbY = ECLIPSE_ARENA.floorY + lerp(10.6, 11.8, smoothC);
      const handsTopY = ECLIPSE_ARENA.floorY + 1.8 + vaelor.bodyGroup.position.y + 3.65;
      vaelor.giantBeam.lanceGroup.position.set(ECLIPSE_ARENA.x, orbY, ECLIPSE_ARENA.z);
      vaelor.giantBeam.lanceGroup.lookAt(ctx.playerPos.x, ECLIPSE_ARENA.floorY + 0.9, ctx.playerPos.z);
      updateVaelorGiantBeamVfx(vaelor.giantBeam, dt, elapsed, lerp(0.28, 1.05, smoothC), false, handsTopY);
    }

    if (vaelor.stateTimer <= 0) {
      // Shield was NOT broken in time -> Launch Stage 3B Dramatic 3-Beat Ultimate Cutscene!
      vaelor.state = 'BEAM_ULTIMATE_CINEMATIC';
      vaelor.ultCineTimer = 0;
      vaelor.ultCineDuration = 3.55;
      vaelor.ultTargetPos.set(ctx.playerPos.x, ECLIPSE_ARENA.floorY + 0.55, ctx.playerPos.z);
      vaelor.ultThrown = false;
      vaelor.ultDetonated = false;
      ctx.audio.playBossRoar();
    }
  } else if (vaelor.state === 'BEAM_ULTIMATE_CINEMATIC') {
    // STAGE 3B ANIMATION: 3-Beat Anime Cutscene — Gather High Above Hands -> Arch-Back Windup -> Overhead Hurl -> Cataclysm!
    vaelor.ultCineTimer += dt;
    const t = vaelor.ultCineTimer;
    const targetYaw = Math.atan2(
      vaelor.ultTargetPos.x - vaelor.pos.x,
      vaelor.ultTargetPos.z - vaelor.pos.z,
    );
    vaelor.yaw = dampAngle(vaelor.yaw, targetYaw, 14, dt);

    if (vaelor.beamShield && !vaelor.ultDetonated) {
      updateVaelorBeamShieldVfx(
        vaelor.beamShield,
        dt,
        elapsed,
        1.0,
        false,
        0,
        shieldIntegrity,
        0,
      );
    }

    const handsTopY = ECLIPSE_ARENA.floorY + 1.8 + vaelor.bodyGroup.position.y + 3.7;

    if (t < 0.95) {
      // Beat 1 (0.0 -> 0.95s): Levitate & channel full eclipse power UP into the colossal elevated Energy Orb!
      const p = clamp(t / 0.95, 0, 1);
      tBodyY = lerp(1.65, 1.95, p) + Math.sin(elapsed * 16.0) * 0.04;
      tBodyPitch = -0.22;
      tHeadPitch = -0.46;
      tLArmX = -2.92;
      tRArmX = -2.92;
      tLArmZ = -0.34;
      tRArmZ = 0.34;
      tWingSpread = lerp(0.74, 0.86, p);
      dampRate = 12;

      if (vaelor.giantBeam) {
        vaelor.giantBeam.lanceGroup.position.set(
          ECLIPSE_ARENA.x,
          ECLIPSE_ARENA.floorY + lerp(11.8, 12.4, p),
          ECLIPSE_ARENA.z,
        );
        vaelor.giantBeam.lanceGroup.lookAt(vaelor.ultTargetPos);
        updateVaelorGiantBeamVfx(vaelor.giantBeam, dt, elapsed, lerp(1.05, 1.36, p), false, handsTopY);
      }
    } else if (t < 1.3) {
      // Beat 2 (0.95 -> 1.30s): Dramatic arch-back windup & wing tuck coiling for the colossal overhead hurl!
      const p = clamp((t - 0.95) / 0.35, 0, 1);
      tBodyY = lerp(1.95, 2.15, p);
      tBodyPitch = lerp(-0.22, -0.45, p);
      tHeadPitch = -0.36;
      tLArmX = lerp(-2.92, -3.22, p);
      tRArmX = lerp(-2.92, -3.22, p);
      tLArmZ = lerp(-0.34, -0.16, p);
      tRArmZ = lerp(0.34, 0.16, p);
      tWingSpread = lerp(0.86, -0.18, p);
      dampRate = 16;

      if (vaelor.giantBeam) {
        vaelor.giantBeam.lanceGroup.position.set(
          ECLIPSE_ARENA.x,
          ECLIPSE_ARENA.floorY + lerp(12.4, 12.95, p),
          ECLIPSE_ARENA.z,
        );
        vaelor.giantBeam.lanceGroup.lookAt(vaelor.ultTargetPos);
        updateVaelorGiantBeamVfx(vaelor.giantBeam, dt, elapsed, lerp(1.36, 1.18, p), false, handsTopY);
      }
    } else if (t < 1.82) {
      // Beat 3 (1.30 -> 1.82s): Explosive full-body forward whip & overhead throw hurling the Energy Orb from high sky!
      if (!vaelor.ultThrown) {
        vaelor.ultThrown = true;
        ctx.audio.playVaelorUltimateThrow();
        ctx.audio.playSwordSwing(3);
        ctx.vfx.triggerShake(0.36);
        ctx.vfx.spawnBurst(
          new THREE.Vector3(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 12.9, ECLIPSE_ARENA.z),
          0xfde047,
          24,
          4.2,
        );
      }
      const flyT = clamp((t - 1.3) / 0.52, 0, 1);
      const ease = flyT * flyT;
      const throwPose = clamp(flyT * 2.2, 0, 1);
      tBodyY = lerp(2.15, 1.32, throwPose);
      tBodyPitch = lerp(-0.44, 0.54, throwPose);
      tHeadPitch = lerp(-0.3, 0.24, throwPose);
      tLArmX = lerp(-3.2, -0.78, throwPose);
      tRArmX = lerp(-3.2, -0.78, throwPose);
      tLArmZ = lerp(-0.16, 0.26, throwPose);
      tRArmZ = lerp(0.16, -0.26, throwPose);
      tWingSpread = lerp(-0.18, 0.96, throwPose);
      dampRate = 22;

      if (vaelor.giantBeam) {
        // High sweeping parabolic descent from sky height down directly onto the player!
        const arcLift = Math.sin(flyT * Math.PI) * 1.45;
        vaelor.giantBeam.lanceGroup.position.set(
          lerp(ECLIPSE_ARENA.x, vaelor.ultTargetPos.x, ease),
          lerp(ECLIPSE_ARENA.floorY + 12.95, vaelor.ultTargetPos.y + 0.65, ease) + arcLift,
          lerp(ECLIPSE_ARENA.z, vaelor.ultTargetPos.z, ease),
        );
        vaelor.giantBeam.lanceGroup.lookAt(vaelor.ultTargetPos);
        updateVaelorGiantBeamVfx(vaelor.giantBeam, dt, elapsed, 1.28, true, 0);
      }
    } else {
      // Beat 4 (1.82 -> 3.55s): FULL-RING CATACLYSM BLAST dealing massive 45–50 damage across Eclipse Peak!
      if (!vaelor.ultDetonated) {
        vaelor.ultDetonated = true;
        if (vaelor.beamShield) {
          ctx.scene.remove(vaelor.beamShield.group);
          disposeObject3D(vaelor.beamShield.group);
          vaelor.beamShield = null;
        }
        if (vaelor.giantBeam) {
          vaelor.giantBeam.lanceGroup.visible = false;
          vaelor.giantBeam.tetherMesh.visible = false;
          vaelor.giantBeam.blastGroup.visible = true;
          vaelor.giantBeam.blastGroup.position.set(
            ECLIPSE_ARENA.x,
            ECLIPSE_ARENA.floorY,
            ECLIPSE_ARENA.z,
          );
          vaelor.giantBeam.detonated = true;
          vaelor.giantBeam.blastAge = 0;
        }
        ctx.audio.playSupernovaExplosion();
        ctx.audio.playEclipseBurst(true);
        ctx.vfx.triggerShake(0.85);
        ctx.vfx.spawnBurst(vaelor.ultTargetPos, 0xfde047, 36, 6.2);
        ctx.vfx.spawnBurst(
          new THREE.Vector3(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 1.6, ECLIPSE_ARENA.z),
          0xe879f9,
          44,
          8.5,
        );
        ctx.vfx.spawnBurst(
          new THREE.Vector3(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 2.2, ECLIPSE_ARENA.z),
          0xff2a4a,
          28,
          7.2,
        );
        if (pDist < ECLIPSE_ARENA.leashDist && !ctx.playerDead) {
          ctx.damagePlayer(vaelor.phase === 2 ? 50 : 45, true);
        }
      }

      const settleT = clamp((t - 1.82) / 1.73, 0, 1);
      tBodyY = lerp(1.32, 0.28, settleT);
      tBodyPitch = lerp(0.46, 0.04, settleT);
      tHeadPitch = lerp(0.22, 0, settleT);
      tLArmX = lerp(-0.78, 0.16, settleT);
      tRArmX = lerp(-0.78, 0.16, settleT);
      tLArmZ = lerp(0.26, 0.14, settleT);
      tRArmZ = lerp(-0.26, -0.14, settleT);
      tWingSpread = lerp(0.92, 0.16, settleT);
      dampRate = 8.5;

      if (vaelor.giantBeam) {
        updateVaelorGiantBeamVfx(vaelor.giantBeam, dt, elapsed, 1.0, false, 0);
      }
    }

    if (t >= vaelor.ultCineDuration) {
      if (vaelor.giantBeam) {
        ctx.scene.remove(vaelor.giantBeam.group);
        disposeObject3D(vaelor.giantBeam.group);
        vaelor.giantBeam = null;
      }
      if (vaelor.beamShield) {
        ctx.scene.remove(vaelor.beamShield.group);
        disposeObject3D(vaelor.beamShield.group);
        vaelor.beamShield = null;
      }
      vaelor.shieldHp = 0;
      vaelor.shieldMaxHp = 0;
      vaelor.shieldHitFlash = 0;
      vaelor.shieldStage = 0;
      vaelor.ultThrown = false;
      vaelor.ultDetonated = false;
      vaelor.beamSequenceCooldown = vaelor.phase === 2 ? 22.0 : 26.0;
      vaelor.otherAttacksSinceBeam = 0;
      vaelor.state = 'RECOVER';
      vaelor.stateTimer = 1.45;
      vaelor.attackCooldown = 1.45;
    }
  } else if (vaelor.state === 'BEAM_STUNNED') {
    // Paralyzed by backfired beam overload: hunched, convulsing with crackling RED electric shock arcs
    vaelor.stateTimer -= dt;
    const jolt = Math.sin(elapsed * 46.0);
    const joltAlt = Math.cos(elapsed * 33.0);

    tBodyY = -0.68 + jolt * 0.04;
    tBodyPitch = 0.34 + joltAlt * 0.06;
    tBodyTwist = jolt * 0.14;
    tBodyRoll = joltAlt * 0.08;
    tHeadPitch = 0.42 + jolt * 0.09;
    tLArmX = 0.58 + jolt * 0.12;
    tRArmX = 0.58 - jolt * 0.12;
    tLArmZ = 0.46;
    tRArmZ = -0.46;
    tWingSpread = -0.42 + joltAlt * 0.06;
    dampRate = 18;

    // Pulse red electric overload strobe across Vaelor's obsidian armor
    if (vaelor.hitFlashTimer <= 0) {
      const redPulse = 0.25 + (jolt * 0.5 + 0.5) * 0.55;
      vaelor.hitFlashMat[0].emissive.setHex(0xff1e2d);
      vaelor.hitFlashMat[0].emissiveIntensity = redPulse;
    }

    if (vaelor.redShockVfx) {
      updateVaelorRedShockVfx(vaelor.redShockVfx, vaelor.pos.x, vaelor.pos.y, vaelor.pos.z, dt, elapsed);
      vaelor.redShockVfx.sparkTimer -= dt;
      if (vaelor.redShockVfx.sparkTimer <= 0) {
        vaelor.redShockVfx.sparkTimer = 0.11;
        ctx.vfx.spawnBurst(
          new THREE.Vector3(
            vaelor.pos.x + (Math.random() - 0.5) * 1.4,
            vaelor.pos.y + (Math.random() - 0.2) * 1.6,
            vaelor.pos.z + (Math.random() - 0.5) * 1.4,
          ),
          Math.random() < 0.7 ? 0xff1e2d : 0xff8a95,
          4,
          1.9,
        );
      }
      vaelor.redShockVfx.sfxTimer -= dt;
      if (vaelor.redShockVfx.sfxTimer <= 0) {
        vaelor.redShockVfx.sfxTimer = 0.42 + Math.random() * 0.24;
        ctx.audio.playElectricShock(false);
      }
    }

    if (vaelor.stateTimer <= 0) {
      if (vaelor.redShockVfx) {
        ctx.scene.remove(vaelor.redShockVfx.group);
        disposeObject3D(vaelor.redShockVfx.group);
        vaelor.redShockVfx = null;
      }
      vaelor.hitFlashMat[0].emissive.setHex(0x000000);
      vaelor.hitFlashMat[0].emissiveIntensity = 0;
      ctx.vfx.spawnBurst(vaelor.pos, 0xc084fc, 14, 2.2);
      vaelor.beamSequenceCooldown = vaelor.phase === 2 ? 22.0 : 26.0;
      vaelor.otherAttacksSinceBeam = 0;
      vaelor.state = 'HOVER_STALK';
      vaelor.attackCooldown = 0.9;
    }
  } else if (vaelor.state === 'CONVERGENCE') {
    vaelor.yaw = dampAngle(vaelor.yaw, Math.atan2(toPX, toPZ), 9, dt);
    const pulse = vaelor.castPulse;
    tBodyY = 1.28 + pulse * 0.24;
    tBodyPitch = -0.24;
    tHeadPitch = -0.22;
    tLArmX = -2.25;
    tRArmX = -2.25;
    tLArmZ = -0.68;
    tRArmZ = 0.68;
    tWingSpread = 0.46 + pulse * 0.14;
    dampRate = 12;

    vaelor.subTimer -= dt;
    if (vaelor.subTimer <= 0) {
      vaelor.castPulse = 1.0;
      spawnEclipseGeyser(ctx.playerPos.x, ctx.playerPos.z);
      vaelor.subCount--;
      vaelor.subTimer = 0.42;
      if (vaelor.subCount <= 0) {
        ctx.audio.playBossSlam();
        ctx.audio.playEclipseBurst(true);
        ctx.vfx.triggerShake(0.38);
        const swVfx = createShockwaveVfx(vaelor.pos.x, ECLIPSE_ARENA.floorY + 0.1, vaelor.pos.z, 'eclipse');
        ctx.scene.add(swVfx.group);
        vaelor.shockwaves.push(swVfx);
        vaelor.state = 'CONVERGENCE_SLAM';
        vaelor.stateTimer = 0.38;
      }
    }
  } else if (vaelor.state === 'CONVERGENCE_SLAM') {
    // Dramatic Archon Judgment downward slam accompanying the Convergence shockwave
    tBodyY = -0.42;
    tBodyPitch = 0.42;
    tLArmX = 0.92;
    tRArmX = 0.92;
    tLArmZ = -0.82;
    tRArmZ = 0.82;
    tWingSpread = 0.62;
    dampRate = 22;

    vaelor.stateTimer -= dt;
    if (vaelor.stateTimer <= 0) {
      vaelor.state = 'RECOVER';
      vaelor.stateTimer = 1.05;
      vaelor.attackCooldown = 1.3;
    }
  } else if (vaelor.state === 'RECOVER') {
    tBodyY = 0.08;
    tLArmX = 0.14;
    tLArmZ = 0.16;
    tRArmX = 0.14;
    tRArmZ = -0.16;
    tWingSpread = 0.08;
    dampRate = 6.5;

    vaelor.stateTimer -= dt;
    if (vaelor.stateTimer <= 0) vaelor.state = 'HOVER_STALK';
  }

  // Smooth exponential damping across all Vaelor joints & dynamic seraphic wing spread
  vaelor.bodyGroup.position.y = damp(vaelor.bodyGroup.position.y, tBodyY, dampRate, dt);
  vaelor.bodyGroup.rotation.x = damp(vaelor.bodyGroup.rotation.x, tBodyPitch, dampRate, dt);
  vaelor.bodyGroup.rotation.y = damp(vaelor.bodyGroup.rotation.y, tBodyTwist, dampRate, dt);
  vaelor.bodyGroup.rotation.z = damp(vaelor.bodyGroup.rotation.z, tBodyRoll, dampRate, dt);
  vaelor.headGroup.rotation.x = damp(vaelor.headGroup.rotation.x, tHeadPitch, dampRate, dt);
  vaelor.leftArm.rotation.x = damp(vaelor.leftArm.rotation.x, tLArmX, dampRate, dt);
  vaelor.leftArm.rotation.y = damp(vaelor.leftArm.rotation.y, tLArmY, dampRate, dt);
  vaelor.leftArm.rotation.z = damp(vaelor.leftArm.rotation.z, tLArmZ, dampRate, dt);
  vaelor.rightArm.rotation.x = damp(vaelor.rightArm.rotation.x, tRArmX, dampRate, dt);
  vaelor.rightArm.rotation.y = damp(vaelor.rightArm.rotation.y, tRArmY, dampRate, dt);
  vaelor.rightArm.rotation.z = damp(vaelor.rightArm.rotation.z, tRArmZ, dampRate, dt);
  vaelor.wingSpread = damp(vaelor.wingSpread, tWingSpread, 10, dt);

  animateVaelorAmbient(vaelor, elapsed, vaelor.wingSpread);

  const dx = vaelor.pos.x - ECLIPSE_ARENA.x;
  const dz = vaelor.pos.z - ECLIPSE_ARENA.z;
  const dist = Math.hypot(dx, dz);
  if (dist > ECLIPSE_ARENA.bossMaxDist) {
    vaelor.pos.x = ECLIPSE_ARENA.x + (dx / dist) * ECLIPSE_ARENA.bossMaxDist;
    vaelor.pos.z = ECLIPSE_ARENA.z + (dz / dist) * ECLIPSE_ARENA.bossMaxDist;
  }
  vaelor.pos.y = ECLIPSE_ARENA.floorY + 1.8;
  vaelor.group.position.copy(vaelor.pos);
  vaelor.group.rotation.y = vaelor.yaw;
}
