import * as THREE from 'three';

export type SamuraiVariantId = 'captain' | 'ronin' | 'vanguard' | 'scout';

export interface SamuraiPreset {
  id: SamuraiVariantId;
  name: string;
  title: string;
  heightScale: number;
  widthScale: number;
  maxHp: number;
  attackDamage: number;
  goldReward: number;
  slashColor: number;
  armorHex: number;
  armorTrimHex: number;
  lacingHex: number;
  clothHex: number;
  hakamaHex: number;
  sashHex: number;
  skinHex: number;
}

export const DEFAULT_KATANA_X = Math.PI * 0.44;

export const SAMURAI_PRESETS: Record<SamuraiVariantId, SamuraiPreset> = {
  captain: {
    id: 'captain',
    name: 'Kenshin',
    title: 'Crimson Kabuto Captain',
    heightScale: 1.06,
    widthScale: 1.05,
    maxHp: 340,
    attackDamage: 14,
    goldReward: 45,
    slashColor: 0xf43f5e,
    armorHex: 0x1b1d24,
    armorTrimHex: 0xe6b94c,
    lacingHex: 0xb81d2c,
    clothHex: 0x7c1722,
    hakamaHex: 0x1a1f2e,
    sashHex: 0xb91c1c,
    skinHex: 0xe8bfa2,
  },
  ronin: {
    id: 'ronin',
    name: 'Hayato',
    title: 'Kasa Wandering Ronin',
    heightScale: 1.0,
    widthScale: 0.98,
    maxHp: 250,
    attackDamage: 13,
    goldReward: 32,
    slashColor: 0x7dd3fc,
    armorHex: 0x2a323d,
    armorTrimHex: 0xcbd5e1,
    lacingHex: 0x3b6c7a,
    clothHex: 0x244757,
    hakamaHex: 0x1e252f,
    sashHex: 0xc9b38c,
    skinHex: 0xe6be9e,
  },
  vanguard: {
    id: 'vanguard',
    name: 'Takeda',
    title: 'Iron Jingasa Vanguard',
    heightScale: 1.04,
    widthScale: 1.09,
    maxHp: 300,
    attackDamage: 15,
    goldReward: 35,
    slashColor: 0xf59e0b,
    armorHex: 0x26312d,
    armorTrimHex: 0xc2934b,
    lacingHex: 0x8a5a2b,
    clothHex: 0x333c36,
    hakamaHex: 0x222624,
    sashHex: 0xb8863b,
    skinHex: 0xdeb08c,
  },
  scout: {
    id: 'scout',
    name: 'Ren',
    title: 'Shadow Bandana Bladesman',
    heightScale: 0.96,
    widthScale: 0.94,
    maxHp: 215,
    attackDamage: 10,
    goldReward: 28,
    slashColor: 0xe2e8f0,
    armorHex: 0x1e2230,
    armorTrimHex: 0x94a3b8,
    lacingHex: 0x9f1239,
    clothHex: 0x23293d,
    hakamaHex: 0x171a26,
    sashHex: 0xbe123c,
    skinHex: 0xebc5a8,
  },
};

export interface SamuraiRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  katanaGroup: THREE.Group;
  katanaGlint: THREE.Mesh;
  tassets: THREE.Object3D[];
  clothTails: THREE.Object3D[];
  contactShadow: THREE.Mesh;
  flashMaterials: THREE.MeshStandardMaterial[];
  hpBarGroup: THREE.Group;
  hpBarFill: THREE.Mesh;
  hpBarFillMat: THREE.MeshBasicMaterial;
  hpBarScaleWidth: number;
  alertMark: THREE.Mesh;
}

// ===========================================================================
// SHARED PROCEDURAL PBR TEXTURES (Cached once, SRGBColorSpace)
// ===========================================================================
let cachedArmorTex: THREE.CanvasTexture | null = null;
let cachedStrawTex: THREE.CanvasTexture | null = null;
let cachedHakamaTex: THREE.CanvasTexture | null = null;
let cachedTsukaTex: THREE.CanvasTexture | null = null;

function getLamellarArmorTexture(): THREE.CanvasTexture {
  if (cachedArmorTex) return cachedArmorTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8ced6';
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal overlapping kozane lacquer armor tiers with braided odoshi lacing stitches
  const tiers = 6;
  const th = 256 / tiers;
  for (let i = 0; i < tiers; i++) {
    const y = i * th;
    const g = ctx.createLinearGradient(0, y, 0, y + th);
    g.addColorStop(0, '#eef2f6');
    g.addColorStop(0.55, '#b8c0cc');
    g.addColorStop(0.88, '#77808d');
    g.addColorStop(1, '#3c434d');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 256, th);

    // Subtle vertical cord lacing columns
    for (let x = 14; x < 256; x += 28) {
      ctx.fillStyle = 'rgba(30, 34, 42, 0.35)';
      ctx.fillRect(x, y + 6, 8, th - 12);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(x + 2, y + 8, 4, th - 16);
    }
  }
  cachedArmorTex = new THREE.CanvasTexture(c);
  cachedArmorTex.colorSpace = THREE.SRGBColorSpace;
  cachedArmorTex.wrapS = THREE.RepeatWrapping;
  cachedArmorTex.wrapT = THREE.RepeatWrapping;
  cachedArmorTex.needsUpdate = true;
  return cachedArmorTex;
}

function getWovenStrawTexture(): THREE.CanvasTexture {
  if (cachedStrawTex) return cachedStrawTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#bfa065';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? '#a8874c' : '#cfb278';
    ctx.fillRect(0, y, 256, 3);
  }
  for (let x = 0; x < 256; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(72, 50, 22, 0.28)' : 'rgba(255, 240, 200, 0.14)';
    ctx.fillRect(x, 0, 2, 256);
  }
  cachedStrawTex = new THREE.CanvasTexture(c);
  cachedStrawTex.colorSpace = THREE.SRGBColorSpace;
  cachedStrawTex.wrapS = THREE.RepeatWrapping;
  cachedStrawTex.wrapT = THREE.RepeatWrapping;
  cachedStrawTex.repeat.set(3, 2);
  cachedStrawTex.needsUpdate = true;
  return cachedStrawTex;
}

function getHakamaPleatTexture(): THREE.CanvasTexture {
  if (cachedHakamaTex) return cachedHakamaTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d4dae4';
  ctx.fillRect(0, 0, 128, 128);

  for (let x = 0; x < 128; x += 16) {
    const g = ctx.createLinearGradient(x, 0, x + 16, 0);
    g.addColorStop(0, '#969faa');
    g.addColorStop(0.35, '#e8edf4');
    g.addColorStop(0.85, '#c0c7d3');
    g.addColorStop(1, '#7a8391');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 16, 128);
  }
  cachedHakamaTex = new THREE.CanvasTexture(c);
  cachedHakamaTex.colorSpace = THREE.SRGBColorSpace;
  cachedHakamaTex.wrapS = THREE.RepeatWrapping;
  cachedHakamaTex.wrapT = THREE.RepeatWrapping;
  cachedHakamaTex.needsUpdate = true;
  return cachedHakamaTex;
}

function getTsukaWrapTexture(): THREE.CanvasTexture {
  if (cachedTsukaTex) return cachedTsukaTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5e0d4'; // samegawa rayskin base
  ctx.fillRect(0, 0, 64, 128);

  // Criss-cross silk tsuka-ito diamonds
  ctx.strokeStyle = '#1f232c';
  ctx.lineWidth = 7;
  for (let y = -32; y < 160; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y + 28);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(64, y);
    ctx.lineTo(0, y + 28);
    ctx.stroke();
  }
  cachedTsukaTex = new THREE.CanvasTexture(c);
  cachedTsukaTex.colorSpace = THREE.SRGBColorSpace;
  cachedTsukaTex.wrapS = THREE.RepeatWrapping;
  cachedTsukaTex.wrapT = THREE.RepeatWrapping;
  cachedTsukaTex.needsUpdate = true;
  return cachedTsukaTex;
}

/**
 * Builds a realistic curved Japanese Katana (Tsuka diamond hilt, ornate Tsuba handguard,
 * brass Habaki collar, curved forged steel Nagasa blade with bright razor edge & Kissaki tip).
 */
function buildRealisticKatana(
  trimMat: THREE.Material,
  bladeSteelMat: THREE.Material,
  edgeMat: THREE.Material,
  hiltColorHex: number,
  lengthScale = 1.0,
): THREE.Group {
  const katana = new THREE.Group();

  const hiltMat = new THREE.MeshStandardMaterial({
    map: getTsukaWrapTexture(),
    color: hiltColorHex,
    roughness: 0.84,
    metalness: 0.05,
  });

  // Tsuka (wrapped hilt) + Kashira pommel cap
  const tsuka = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.023, 0.28, 8), hiltMat);
  tsuka.scale.set(0.82, 1.0, 1.12);
  katana.add(tsuka);

  const kashira = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, 0.032, 8), trimMat);
  kashira.position.y = -0.15;
  katana.add(kashira);

  // Ornate Oval Tsuba (handguard)
  const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.016, 12), trimMat);
  tsuba.position.y = 0.145;
  tsuba.scale.set(0.88, 1.0, 1.15);
  katana.add(tsuba);

  // Brass/Gold Habaki blade collar
  const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.045, 0.042), trimMat);
  habaki.position.y = 0.175;
  katana.add(habaki);

  // Gently curved 3-segment forged steel Nagasa blade (authentic sori curvature!)
  const seg1Len = 0.44 * lengthScale;
  const seg2Len = 0.42 * lengthScale;

  const bladeLower = new THREE.Mesh(new THREE.BoxGeometry(0.013, seg1Len, 0.042), bladeSteelMat);
  bladeLower.position.set(0, 0.195 + seg1Len * 0.5, 0.0);
  bladeLower.castShadow = true;
  katana.add(bladeLower);

  const edgeLower = new THREE.Mesh(new THREE.BoxGeometry(0.008, seg1Len, 0.012), edgeMat);
  edgeLower.position.set(0, 0.195 + seg1Len * 0.5, 0.022);
  katana.add(edgeLower);

  const bladeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.011, seg2Len, 0.036), bladeSteelMat);
  bladeUpper.position.set(0, 0.195 + seg1Len + seg2Len * 0.48, -0.014);
  bladeUpper.rotation.x = -0.065;
  bladeUpper.castShadow = true;
  katana.add(bladeUpper);

  const edgeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.007, seg2Len, 0.011), edgeMat);
  edgeUpper.position.set(0, 0.195 + seg1Len + seg2Len * 0.48, 0.006);
  edgeUpper.rotation.x = -0.065;
  katana.add(edgeUpper);

  // Kissaki tapered katana tip
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.14 * lengthScale, 4), edgeMat);
  tip.position.set(0, 0.195 + seg1Len + seg2Len + 0.045 * lengthScale, -0.036);
  tip.rotation.x = -0.11;
  tip.scale.set(0.45, 1.0, 1.05);
  katana.add(tip);

  return katana;
}

/**
 * Builds one of the 4 handcrafted realistic Samurai 3D character models.
 * Grounded cleanly at y = 0 with full articulated limbs, layered O-Yoroi / Ronin armor,
 * distinct headgear, hip scabbard, katana, and a sleek RPG world-space HP bar.
 */
export function buildSamuraiModel(
  scene: THREE.Scene,
  variant: SamuraiVariantId,
  startPos: THREE.Vector3,
): SamuraiRig {
  const preset = SAMURAI_PRESETS[variant];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.scale.set(preset.widthScale, preset.heightScale, preset.widthScale);
  root.add(bodyGroup);

  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.y = 0.80;
  bodyGroup.add(pelvisGroup);

  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.04;
  pelvisGroup.add(torsoGroup);

  const armorTex = getLamellarArmorTexture();
  const hakamaTex = getHakamaPleatTexture();
  const strawTex = getWovenStrawTexture();

  // Distinct PBR material set with strong roughness/metalness contrast between lacquer, cloth, steel, skin
  const armorMat = new THREE.MeshStandardMaterial({
    map: armorTex,
    color: preset.armorHex,
    roughness: 0.34,
    metalness: 0.58,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: preset.armorTrimHex,
    roughness: 0.24,
    metalness: 0.86,
  });
  const lacingMat = new THREE.MeshStandardMaterial({
    color: preset.lacingHex,
    roughness: 0.78,
    metalness: 0.08,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: preset.clothHex,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const hakamaMat = new THREE.MeshStandardMaterial({
    map: hakamaTex,
    color: preset.hakamaHex,
    roughness: 0.9,
    metalness: 0.02,
  });
  const sashMat = new THREE.MeshStandardMaterial({
    color: preset.sashHex,
    roughness: 0.84,
    metalness: 0.04,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: preset.skinHex,
    roughness: 0.72,
    metalness: 0.0,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x161820,
    roughness: 0.78,
    metalness: 0.06,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x3b261a,
    roughness: 0.82,
    metalness: 0.05,
  });
  const ironDarkMat = new THREE.MeshStandardMaterial({
    color: 0x222730,
    roughness: 0.36,
    metalness: 0.78,
  });
  const bladeSteelMat = new THREE.MeshStandardMaterial({
    color: 0xd8e2ec,
    roughness: 0.16,
    metalness: 0.94,
  });
  const bladeEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8fc,
    roughness: 0.1,
    metalness: 0.96,
  });
  const strawMat = new THREE.MeshStandardMaterial({
    map: strawTex,
    color: 0xd8bd82,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const flashMaterials: THREE.MeshStandardMaterial[] = [
    armorMat,
    clothMat,
    hakamaMat,
    lacingMat,
    sashMat,
  ];

  // =========================================================================
  // 1. SCULPTED ANATOMICAL TORSO + VARIANT-SPECIFIC SAMURAI ARMOR / HAORI
  // =========================================================================
  const torsoPts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.185, 0.03),
    new THREE.Vector2(0.20, 0.16),
    new THREE.Vector2(0.255, 0.39),
    new THREE.Vector2(0.265, 0.52),
    new THREE.Vector2(0.175, 0.60),
    new THREE.Vector2(0.09, 0.62),
  ];
  const underTunic = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 12), clothMat);
  underTunic.position.y = -0.02;
  underTunic.scale.set(1.06, 1.0, 0.78);
  underTunic.castShadow = true;
  torsoGroup.add(underTunic);

  // Crossed Kimono Collar (V-neck Erishime)
  for (const side of [-1, 1]) {
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.04), lacingMat);
    collar.position.set(side * 0.055, 0.47, 0.165);
    collar.rotation.z = side * 0.44;
    torsoGroup.add(collar);
  }

  if (variant === 'captain' || variant === 'vanguard') {
    // Full Layered O-Yoroi / Tatami-Do Cuirass Breastplate
    const cuirass = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.215, 0.46, 12), armorMat);
    cuirass.position.set(0, 0.28, 0.005);
    cuirass.scale.set(1.08, 1.0, 0.84);
    cuirass.castShadow = true;
    torsoGroup.add(cuirass);

    // Chest Trim Rim & Clan Emblem Medallion
    const chestRim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.018, 6, 16), trimMat);
    chestRim.rotation.x = Math.PI * 0.5;
    chestRim.position.set(0, 0.49, 0.0);
    chestRim.scale.set(1.12, 0.86, 1.0);
    torsoGroup.add(chestRim);

    const chestMon = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.024, 12), trimMat);
    chestMon.rotation.x = Math.PI * 0.5;
    chestMon.position.set(0, 0.37, 0.215);
    torsoGroup.add(chestMon);

    // Horizontal braided Odoshi shoulder cords
    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.16, 0.26), lacingMat);
      cord.position.set(side * 0.145, 0.54, 0.0);
      torsoGroup.add(cord);
    }

    // Layered Square Samurai Sode Shoulder Armor Plates (3 cascading lames per shoulder!)
    for (const side of [-1, 1]) {
      const sodeGroup = new THREE.Group();
      sodeGroup.position.set(side * 0.30, 0.51, 0.0);
      sodeGroup.rotation.z = -side * 0.28;
      for (let tier = 0; tier < 3; tier++) {
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, 0.11, 0.24 - tier * 0.012),
          tier === 1 ? lacingMat : armorMat,
        );
        plate.position.set(side * (0.04 + tier * 0.015), -tier * 0.085, 0);
        plate.castShadow = true;
        sodeGroup.add(plate);
      }
      const sodeTopTrim = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.024, 0.25), trimMat);
      sodeTopTrim.position.set(side * 0.04, 0.055, 0);
      sodeGroup.add(sodeTopTrim);
      torsoGroup.add(sodeGroup);
    }
  } else if (variant === 'ronin') {
    // Open Travelling Haori Coat Lapels + Rope Shoulder Cord + Asymmetrical Left Pauldron
    const backHaori = new THREE.Mesh(
      new THREE.CylinderGeometry(0.27, 0.25, 0.56, 10, 1, true, Math.PI * 0.52, Math.PI * 0.96),
      clothMat,
    );
    backHaori.position.set(0, 0.28, -0.02);
    backHaori.scale.set(1.08, 1.0, 0.85);
    backHaori.castShadow = true;
    torsoGroup.add(backHaori);

    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.52, 0.15), clothMat);
      lapel.position.set(side * 0.145, 0.27, 0.085);
      lapel.rotation.y = side * 0.22;
      lapel.castShadow = true;
      torsoGroup.add(lapel);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.52, 0.025), trimMat);
      trim.position.set(side * 0.082, 0.27, 0.16);
      torsoGroup.add(trim);
    }

    // Asymmetrical Left-Shoulder Iron Ronin Pauldron + Crossed Leather Strap
    const leftSode = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.22, 0.24), ironDarkMat);
    leftSode.position.set(-0.32, 0.44, 0);
    leftSode.rotation.z = 0.34;
    leftSode.castShadow = true;
    torsoGroup.add(leftSode);

    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.032), leatherMat);
    strap.position.set(0, 0.33, 0.185);
    strap.rotation.z = -0.66;
    torsoGroup.add(strap);
  } else {
    // Scout (Ren): Fitted Sleeveless Brigandine Vest + Crossed Leather Chest Straps
    const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.248, 0.205, 0.48, 10), armorMat);
    vest.position.set(0, 0.28, 0.0);
    vest.scale.set(1.04, 1.0, 0.82);
    vest.castShadow = true;
    torsoGroup.add(vest);

    for (const dir of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.042, 0.03), leatherMat);
      strap.position.set(0, 0.32, 0.185);
      strap.rotation.z = dir * 0.62;
      torsoGroup.add(strap);
    }
    const knot = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), trimMat);
    knot.position.set(0, 0.32, 0.202);
    knot.scale.set(1, 1, 0.45);
    torsoGroup.add(knot);
  }

  // Captain Kenshin's Crimson Jinbaori Battle Mantle (flowing back surcoat tail)
  const clothTails: THREE.Object3D[] = [];
  if (variant === 'captain' || variant === 'ronin') {
    const mantlePivot = new THREE.Group();
    mantlePivot.position.set(0, 0.54, -0.19);
    const mantle = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.86, 0.028),
      variant === 'captain' ? lacingMat : clothMat,
    );
    mantle.position.set(0, -0.44, -0.04);
    mantle.rotation.x = 0.14;
    mantle.castShadow = true;
    mantlePivot.add(mantle);

    const mantleTrim = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.055, 0.034), trimMat);
    mantleTrim.position.set(0, -0.84, -0.095);
    mantleTrim.rotation.x = 0.14;
    mantlePivot.add(mantleTrim);

    torsoGroup.add(mantlePivot);
    clothTails.push(mantlePivot);
  }

  // =========================================================================
  // 2. PELVIS, OBI SASH, HIP SCABBARD (SAYA) & HINGED KUSAZURI TASSETS
  // =========================================================================
  const pelvisMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.22, 0.19, 10), hakamaMat);
  pelvisMesh.scale.set(1.08, 1.0, 0.85);
  pelvisMesh.castShadow = true;
  pelvisGroup.add(pelvisMesh);

  // Broad Wrapped Obi Waist Sash + Front Knot
  const obi = new THREE.Mesh(new THREE.CylinderGeometry(0.238, 0.242, 0.13, 12), sashMat);
  obi.position.y = 0.055;
  obi.scale.set(1.09, 1.0, 0.88);
  pelvisGroup.add(obi);

  const obiKnot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.06), lacingMat);
  obiKnot.position.set(0.05, 0.045, 0.215);
  pelvisGroup.add(obiKnot);

  // Empty Lacquered Katana Scabbard (Saya) tucked cleanly at left hip
  const scabbard = new THREE.Group();
  scabbard.position.set(-0.245, 0.04, -0.04);
  scabbard.rotation.set(-0.62, 0.16, 0.18);
  const sayaBody = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.019, 1.04, 8), ironDarkMat);
  sayaBody.position.y = -0.34;
  const sayaMouth = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.05, 8), trimMat);
  sayaMouth.position.y = 0.17;
  const sayaEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.015, 0.07, 8), trimMat);
  sayaEnd.position.y = -0.86;
  scabbard.add(sayaBody, sayaMouth, sayaEnd);
  pelvisGroup.add(scabbard);

  // Hinged Kusazuri Samurai Hip Armor Tassets / Split Coat Panels (4 directional panels)
  const tassets: THREE.Object3D[] = [];
  const tassetMat = variant === 'captain' || variant === 'vanguard' ? armorMat : clothMat;
  const tassetPanels: [number, number, number, number, number, number][] = [
    [0, 0.02, 0.21, 0.26, 0.34, 0], // Front
    [0, 0.02, -0.21, 0.28, 0.36, Math.PI], // Back
    [-0.24, 0.02, 0, 0.24, 0.35, -Math.PI * 0.5], // Left
    [0.24, 0.02, 0, 0.24, 0.35, Math.PI * 0.5], // Right
  ];
  for (const [tx, ty, tz, w, h, ry] of tassetPanels) {
    const pivot = new THREE.Group();
    pivot.position.set(tx, ty, tz);
    pivot.rotation.y = ry;

    const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.032), tassetMat);
    panel.position.set(0, -h * 0.5, 0.025);
    panel.rotation.x = -0.14;
    panel.castShadow = true;
    pivot.add(panel);

    const hem = new THREE.Mesh(new THREE.BoxGeometry(w + 0.008, 0.036, 0.038), trimMat);
    hem.position.set(0, -h + 0.015, 0.048);
    hem.rotation.x = -0.14;
    pivot.add(hem);

    pelvisGroup.add(pivot);
    tassets.push(pivot);
  }

  // =========================================================================
  // 3. HEAD, EXPRESSIVE EYES & 4 DISTINCT SAMURAI HEADGEAR SILHOUETTES
  // =========================================================================
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.13, 10), skinMat);
  neck.position.y = 0.60;
  torsoGroup.add(neck);

  // Armored Throat Guard (Nodowa) on armored samurai
  if (variant === 'captain' || variant === 'vanguard') {
    const nodowa = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.08, 10), armorMat);
    nodowa.position.set(0, 0.59, 0.02);
    torsoGroup.add(nodowa);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.77, 0.01);
  torsoGroup.add(headGroup);

  const headPts = [
    new THREE.Vector2(0.005, -0.20),
    new THREE.Vector2(0.105, -0.175),
    new THREE.Vector2(0.165, -0.09),
    new THREE.Vector2(0.188, 0.02),
    new THREE.Vector2(0.185, 0.12),
    new THREE.Vector2(0.135, 0.20),
    new THREE.Vector2(0.005, 0.225),
  ];
  const headMesh = new THREE.Mesh(new THREE.LatheGeometry(headPts, 14), skinMat);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Sharp Determined Samurai Eyes & Brows
  const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const eyeDarkMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
  const eyeAmberMat = new THREE.MeshBasicMaterial({
    color: variant === 'captain' ? 0xf59e0b : variant === 'scout' ? 0xef4444 : 0x3b2f2f,
  });

  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.068, 0.015, 0.172);
    eye.rotation.y = side * 0.22;

    const sclera = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.026, 0.01), eyeWhiteMat);
    const iris = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.012), eyeAmberMat);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.012, 0.014), hairMat);
    brow.position.set(0, 0.032, 0.002);
    brow.rotation.z = -side * 0.2;
    eye.add(sclera, iris, brow);
    headGroup.add(eye);
  }

  if (variant === 'captain') {
    // 1. KENSHIN: Sculpted Black-Lacquered Kabuto Helmet + Gold Crescent Maedate + Crimson Menpo Mask
    const kabutoDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.215, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      armorMat,
    );
    kabutoDome.position.set(0, 0.035, -0.005);
    kabutoDome.castShadow = true;
    headGroup.add(kabutoDome);

    // Helmet visor brim (Mabizashi)
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.14), trimMat);
    visor.position.set(0, 0.06, 0.165);
    visor.rotation.x = 0.26;
    headGroup.add(visor);

    // Sweeping Gold Crescent Horns (Kuwa-gata Maedate)
    for (const side of [-1, 1]) {
      const hornA = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.26, 0.018), trimMat);
      hornA.position.set(side * 0.105, 0.21, 0.175);
      hornA.rotation.z = -side * 0.58;
      hornA.rotation.y = side * 0.22;
      headGroup.add(hornA);

      const hornTip = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.18, 4), trimMat);
      hornTip.position.set(side * 0.205, 0.33, 0.145);
      hornTip.rotation.z = -side * 0.18;
      headGroup.add(hornTip);
    }
    const maedateSun = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.02, 12), trimMat);
    maedateSun.rotation.x = Math.PI * 0.5;
    maedateSun.position.set(0, 0.16, 0.195);
    headGroup.add(maedateSun);

    // Flared Layered Shikoro Neck Guard plates (sweeping around back & sides of helmet)
    for (let s = 0; s < 3; s++) {
      const shikoro = new THREE.Mesh(
        new THREE.CylinderGeometry(
          0.215 + s * 0.03,
          0.245 + s * 0.035,
          0.065,
          12,
          1,
          true,
          Math.PI * 0.32,
          Math.PI * 1.36,
        ),
        s === 1 ? lacingMat : armorMat,
      );
      shikoro.position.set(0, 0.02 - s * 0.055, -0.02);
      shikoro.material.side = THREE.DoubleSide;
      headGroup.add(shikoro);
    }

    // Fierce Crimson Lacquered Samurai Menpo Half-Face Mask
    const menpo = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.12, 0.15, 10, 1, false, -1.1, 2.2), lacingMat);
    menpo.position.set(0, -0.09, 0.04);
    headGroup.add(menpo);

    const menpoRidge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.024, 0.05), trimMat);
    menpoRidge.position.set(0, -0.11, 0.175);
    headGroup.add(menpoRidge);
  } else if (variant === 'ronin') {
    // 2. HAYATO: Wide Conical Woven Bamboo Roningasa Hat + Cloth Lower-Face Scarf (Fukumen)
    const hairBase = new THREE.Mesh(new THREE.SphereGeometry(0.196, 12, 10), hairMat);
    hairBase.position.set(0, 0.03, -0.02);
    headGroup.add(hairBase);

    const kasaGroup = new THREE.Group();
    kasaGroup.position.set(0, 0.14, 0.01);
    kasaGroup.rotation.x = 0.08; // tilted slightly forward over eyes for classic lone-ronin silhouette!
    const kasaCone = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.26, 20, 1, true), strawMat);
    kasaCone.position.y = 0.08;
    kasaCone.castShadow = true;
    kasaGroup.add(kasaCone);

    const kasaCap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.09, 12), ironDarkMat);
    kasaCap.position.y = 0.2;
    kasaGroup.add(kasaCap);

    const kasaRim = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.014, 6, 24), leatherMat);
    kasaRim.rotation.x = Math.PI * 0.5;
    kasaRim.position.y = -0.05;
    kasaGroup.add(kasaRim);
    headGroup.add(kasaGroup);

    // Lower-face navy cloth wrap (Fukumen)
    const maskWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.145, 0.14, 10), clothMat);
    maskWrap.position.set(0, -0.1, 0.02);
    headGroup.add(maskWrap);
  } else if (variant === 'vanguard') {
    // 3. TAKEDA: Flared Black-Lacquered Iron Jingasa War Hat + Bronze Crest + Weathered Beard
    const hairBase = new THREE.Mesh(new THREE.SphereGeometry(0.194, 12, 10), hairMat);
    hairBase.position.set(0, 0.03, -0.02);
    headGroup.add(hairBase);

    const jingasa = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.21, 16, 1, true), armorMat);
    jingasa.position.set(0, 0.19, 0.0);
    jingasa.material.side = THREE.DoubleSide;
    jingasa.castShadow = true;
    headGroup.add(jingasa);

    const jingasaRim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.015, 6, 20), trimMat);
    jingasaRim.rotation.x = Math.PI * 0.5;
    jingasaRim.position.set(0, 0.088, 0.0);
    headGroup.add(jingasaRim);

    const jingasaCrest = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 10), trimMat);
    jingasaCrest.position.set(0, 0.17, 0.24);
    jingasaCrest.rotation.x = 1.05;
    headGroup.add(jingasaCrest);

    // Stern Samurai Beard & Mustache + Tied Helmet Chin Cord
    const beard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.12), hairMat);
    beard.position.set(0, -0.14, 0.11);
    headGroup.add(beard);

    const chinCord = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.012, 6, 12, Math.PI), sashMat);
    chinCord.position.set(0, -0.09, 0.05);
    chinCord.rotation.x = Math.PI * 0.4;
    headGroup.add(chinCord);
  } else {
    // 4. REN: Windswept Samurai Topknot (Chonmage) + Crimson Hachimaki Headband with Flowing Tails + Half-Mask
    const hairCrown = new THREE.Mesh(new THREE.SphereGeometry(0.205, 12, 10), hairMat);
    hairCrown.position.set(0, 0.045, -0.015);
    hairCrown.castShadow = true;
    headGroup.add(hairCrown);

    // High Samurai Topknot Ponytail
    const knotBase = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.06, 8), sashMat);
    knotBase.position.set(0, 0.23, -0.08);
    knotBase.rotation.x = -0.35;
    headGroup.add(knotBase);

    const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.32, 7), hairMat);
    ponytail.position.set(0, 0.22, -0.22);
    ponytail.rotation.x = -1.75;
    ponytail.castShadow = true;
    headGroup.add(ponytail);

    // Spiky front bangs
    for (const [bx, rz] of [
      [-0.09, -0.25],
      [0.01, 0.08],
      [0.10, 0.28],
    ] as [number, number][]) {
      const bang = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.14, 5), hairMat);
      bang.position.set(bx, 0.12, 0.165);
      bang.rotation.set(0.32, 0, rz);
      headGroup.add(bang);
    }

    // Crimson Hachimaki Headband with Metal Forehead Plate + 2 Fluttering Tails
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.198, 0.024, 6, 16), sashMat);
    band.rotation.x = Math.PI * 0.5;
    band.position.set(0, 0.085, 0.0);
    headGroup.add(band);

    const forePlate = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.042, 0.025), trimMat);
    forePlate.position.set(0, 0.085, 0.205);
    headGroup.add(forePlate);

    for (const side of [-1, 1]) {
      const tailPivot = new THREE.Group();
      tailPivot.position.set(side * 0.04, 0.075, -0.205);
      const tailMesh = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.016, 0.34), sashMat);
      tailMesh.position.set(side * 0.03, -0.06, -0.15);
      tailMesh.rotation.set(-0.32, side * 0.18, 0);
      tailPivot.add(tailMesh);
      headGroup.add(tailPivot);
      clothTails.push(tailPivot);
    }

    // Dark cloth shinobi-samurai lower face mask
    const halfMask = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.135, 0.14, 10), ironDarkMat);
    halfMask.position.set(0, -0.095, 0.025);
    headGroup.add(halfMask);
  }

  // =========================================================================
  // 4. ARTICULATED ARMS, KOTE BRACERS & REALISTIC CURVED KATANA
  // =========================================================================
  const buildArm = (side: number): { arm: THREE.Group; forearm: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.305, 0.50, 0.0);

    const upperArmMat = variant === 'scout' ? skinMat : clothMat;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.066, 0.26, 8), upperArmMat);
    upper.position.y = -0.13;
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 8), upperArmMat);
    elbow.position.y = -0.26;
    shoulder.add(elbow);

    const forearm = new THREE.Group();
    forearm.position.y = -0.26;

    // Armored Kote Forearm Bracer
    const kote = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.056, 0.23, 8),
      variant === 'ronin' ? leatherMat : armorMat,
    );
    kote.position.y = -0.115;
    kote.castShadow = true;
    forearm.add(kote);

    const cuffTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.07, 0.028, 8), trimMat);
    cuffTrim.position.y = -0.025;
    forearm.add(cuffTrim);

    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.09, 0.092), leatherMat);
    hand.position.set(0, -0.258, 0.012);
    forearm.add(hand);

    if (side === 1) {
      // Sculpted curled fingers & armored knuckle guard wrapping cleanly around the katana tsuka
      const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.056, 0.068), leatherMat);
      fingers.position.set(-0.014, -0.272, 0.036);
      forearm.add(fingers);

      const knucklePlate = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.044, 0.032), trimMat);
      knucklePlate.position.set(0.008, -0.256, 0.052);
      forearm.add(knucklePlate);
    }

    shoulder.add(forearm);
    return { arm: shoulder, forearm };
  };

  const leftArmRig = buildArm(-1);
  const rightArmRig = buildArm(1);
  torsoGroup.add(leftArmRig.arm, rightArmRig.arm);

  // Realistic Katana firmly gripped INSIDE the Right Fist (Tsuka passes right through palm, blade projects forward along +Z!)
  const katanaLength = variant === 'captain' ? 1.08 : variant === 'vanguard' ? 1.04 : 0.98;
  const katanaGroup = buildRealisticKatana(
    trimMat,
    bladeSteelMat,
    bladeEdgeMat,
    preset.sashHex,
    katanaLength,
  );
  // Shift hilt slightly forward (+0.03 along blade) so hand grips right below the Tsuba handguard with pommel extending behind wrist
  katanaGroup.position.set(0.0, -0.264, 0.032);
  katanaGroup.rotation.set(DEFAULT_KATANA_X, 0, 0);
  rightArmRig.forearm.add(katanaGroup);

  // Subtle steel glint star near Tsuba for Iaijutsu quick-draw & heavy overhead telegraphs
  const glintGeo = new THREE.OctahedronGeometry(0.11, 0);
  const glintMat = new THREE.MeshBasicMaterial({
    color: preset.slashColor,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const katanaGlint = new THREE.Mesh(glintGeo, glintMat);
  katanaGlint.position.set(0, 0.24, 0.02);
  katanaGlint.visible = false;
  katanaGroup.add(katanaGlint);

  // =========================================================================
  // 5. ARTICULATED LEGS: WIDE PLEATED HAKAMA, SUNEATE SHIN GREAVES & WARAJI SANDALS
  // =========================================================================
  const buildLeg = (side: number): { leg: THREE.Group; shin: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.13, -0.02, 0.0);

    // Pleated Samurai Hakama Thighs (slightly flared authentic silhouette)
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.36, 9), hakamaMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    hip.add(thigh);

    const shin = new THREE.Group();
    shin.position.y = -0.36;

    // Knee Plate (Tateage)
    const knee = new THREE.Mesh(
      new THREE.BoxGeometry(0.095, 0.105, 0.055),
      variant === 'ronin' ? leatherMat : armorMat,
    );
    knee.position.set(0, 0.0, 0.068);
    shin.add(knee);

    // Suneate Armored Greaves / Tied Cloth Kyahan Shin Wraps
    const shinGuard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.066, 0.30, 9),
      variant === 'captain' || variant === 'vanguard' ? armorMat : leatherMat,
    );
    shinGuard.position.y = -0.17;
    shinGuard.castShadow = true;
    shin.add(shinGuard);

    const shinBand = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.082, 0.032, 9), trimMat);
    shinBand.position.y = -0.07;
    shin.add(shinBand);

    // Tabi Socks & Strapped Waraji / Armored Footwear sitting flush at y = -0.405 (world y = 0!)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.128, 0.092, 0.23), ironDarkMat);
    foot.position.set(0, -0.355, 0.042);
    foot.castShadow = true;
    shin.add(foot);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.136, 0.03, 0.255), strawMat);
    sole.position.set(0, -0.405, 0.046);
    shin.add(sole);

    hip.add(shin);
    return { leg: hip, shin };
  };

  const leftLegRig = buildLeg(-1);
  const rightLegRig = buildLeg(1);
  pelvisGroup.add(leftLegRig.leg, rightLegRig.leg);

  // =========================================================================
  // 6. WORLD-SPACE SLEEK RPG OVERHEAD HP BAR & ALERT GLINT
  // =========================================================================
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 2.28 * preset.heightScale, 0);
  hpBarGroup.visible = false;
  root.add(hpBarGroup);

  const barW = variant === 'captain' ? 1.18 : 0.96;
  const barH = 0.095;

  const hpFrame = new THREE.Mesh(
    new THREE.PlaneGeometry(barW + 0.07, barH + 0.065),
    new THREE.MeshBasicMaterial({ color: 0xf6d57a, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
  );
  hpFrame.position.z = -0.002;
  hpBarGroup.add(hpFrame);

  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(barW + 0.02, barH + 0.02),
    new THREE.MeshBasicMaterial({ color: 0x0b101d, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
  );
  hpBg.position.z = -0.001;
  hpBarGroup.add(hpBg);

  const fillGeo = new THREE.PlaneGeometry(barW, barH);
  fillGeo.translate(barW * 0.5, 0, 0); // Left-anchored pivot so scaling X shrinks cleanly right-to-left!
  const hpBarFillMat = new THREE.MeshBasicMaterial({
    color: variant === 'captain' ? 0xf43f5e : 0xef4444,
    side: THREE.DoubleSide,
  });
  const hpBarFill = new THREE.Mesh(fillGeo, hpBarFillMat);
  hpBarFill.position.set(-barW * 0.5, 0, 0.001);
  hpBarGroup.add(hpBarFill);

  // Brief Crimson/Gold Diamond Alert Glint above head when spotting Kael
  const alertMark = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.11, 0),
    new THREE.MeshBasicMaterial({ color: 0xfef08a }),
  );
  alertMark.position.set(0, 2.52 * preset.heightScale, 0);
  alertMark.scale.set(0.7, 1.5, 0.7);
  alertMark.visible = false;
  root.add(alertMark);

  // Soft Ground Contact Shadow
  const shadowGeo = new THREE.CircleGeometry(0.56 * preset.widthScale, 18);
  shadowGeo.rotateX(-Math.PI / 2);
  const contactShadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      color: 0x0c111d,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  root.position.copy(startPos);
  scene.add(root);

  return {
    group: root,
    bodyGroup,
    pelvisGroup,
    torsoGroup,
    headGroup,
    leftArm: leftArmRig.arm,
    leftForearm: leftArmRig.forearm,
    rightArm: rightArmRig.arm,
    rightForearm: rightArmRig.forearm,
    leftLeg: leftLegRig.leg,
    leftShin: leftLegRig.shin,
    rightLeg: rightLegRig.leg,
    rightShin: rightLegRig.shin,
    katanaGroup,
    katanaGlint,
    tassets,
    clothTails,
    contactShadow,
    flashMaterials,
    hpBarGroup,
    hpBarFill,
    hpBarFillMat,
    hpBarScaleWidth: barW,
    alertMark,
  };
}
