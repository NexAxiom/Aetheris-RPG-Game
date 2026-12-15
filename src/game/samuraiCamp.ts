import * as THREE from 'three';
import { SAMURAI_CAMP_ZONE, createToonMat, getTerrainHeight } from './constants';
import { markDynamic } from './staticBatch';

export interface SamuraiCampHandles {
  group: THREE.Group;
  centerX: number;
  centerZ: number;
  floorY: number;
  update: (dt: number, elapsed: number) => void;
}

/**
 * Generates a subtle procedural dark-cedar wood grain texture (SRGBColorSpace)
 * for realistic shelter beams, deck planks, and defensive stakes.
 */
function createCedarWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#4e3320';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 90; i++) {
    const y = (i / 90) * 256;
    const tone = i % 3 === 0 ? '#3c2516' : i % 2 === 0 ? '#5c3c26' : '#452c1b';
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1.5 + (i % 4) * 0.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) {
      ctx.lineTo(x, y + Math.sin(x * 0.04 + i * 0.7) * 2.2);
    }
    ctx.stroke();
  }

  // Plank seam lines
  ctx.fillStyle = 'rgba(20, 12, 6, 0.42)';
  for (let py = 64; py < 256; py += 64) {
    ctx.fillRect(0, py, 256, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a realistic Japanese kawara clay roof-tile pattern texture.
 */
function createRoofTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2d333d';
  ctx.fillRect(0, 0, 256, 256);

  // Overlapping horizontal scalloped slate rows
  const rows = 10;
  const cols = 8;
  const rowH = 256 / rows;
  const colW = 256 / cols;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const shade = r % 2 === 0 ? '#363e4a' : '#2f3742';
    ctx.fillStyle = shade;
    ctx.fillRect(0, y, 256, rowH - 2);
    ctx.fillStyle = '#1d2229';
    ctx.fillRect(0, y + rowH - 2.5, 256, 2.5);

    for (let c = 0; c < cols; c++) {
      const x = c * colW;
      ctx.fillStyle = 'rgba(18, 22, 28, 0.55)';
      ctx.fillRect(x, y, 2.5, rowH);
      ctx.fillStyle = 'rgba(130, 148, 170, 0.14)';
      ctx.fillRect(x + 3, y + 2, colW * 0.4, rowH - 6);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 1.8);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crimson samurai war banner (Nobori) texture with a gold circular Kamon crest.
 */
function createBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  // Deep crimson woven linen base
  const grad = ctx.createLinearGradient(0, 0, 0, 384);
  grad.addColorStop(0, '#8d1c26');
  grad.addColorStop(0.55, '#a8222e');
  grad.addColorStop(1, '#6f141d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 384);

  // Subtle gold trim bars
  ctx.fillStyle = '#e6bd53';
  ctx.fillRect(10, 18, 108, 6);
  ctx.fillRect(10, 356, 108, 6);
  ctx.fillRect(10, 342, 108, 2.5);

  // Stylized Gold Samurai Kamon (crossed crescent & diamond crest)
  ctx.save();
  ctx.translate(64, 152);
  ctx.strokeStyle = '#f3d27a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(0, 0, 38, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f3d27a';
  ctx.beginPath();
  ctx.moveTo(0, -28);
  ctx.lineTo(14, 0);
  ctx.lineTo(0, 28);
  ctx.lineTo(-14, 0);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-28, 0);
  ctx.lineTo(0, 10);
  ctx.lineTo(28, 0);
  ctx.lineTo(0, -10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Vertical brushstroke accent bars below crest
  ctx.fillStyle = 'rgba(24, 16, 16, 0.65)';
  ctx.fillRect(54, 226, 20, 14);
  ctx.fillRect(46, 250, 36, 12);
  ctx.fillRect(52, 274, 24, 38);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the handcrafted Feudal-Japanese Samurai Encampment & Timber Shelter (Jinya)
 * at SAMURAI_CAMP_ZONE (42, -16). All structures sit flush on the terrain with colliders.
 */
export function buildSamuraiCamp(
  scene: THREE.Scene,
  toonGradientMap: THREE.DataTexture,
  addCollider: (x: number, z: number, r: number) => void,
  rng: () => number,
): SamuraiCampHandles {
  const cx = SAMURAI_CAMP_ZONE.x;
  const cz = SAMURAI_CAMP_ZONE.z;
  const fy = getTerrainHeight(cx, cz);

  const root = new THREE.Group();
  root.position.set(cx, fy, cz);
  scene.add(root);

  const cedarTex = createCedarWoodTexture();
  const roofTex = createRoofTileTexture();
  const bannerTex = createBannerTexture();

  // Rich PBR + Toon material palette with distinct roughness/metalness contrast
  const darkTimberMat = new THREE.MeshStandardMaterial({
    map: cedarTex,
    color: 0x6c4c36,
    roughness: 0.86,
    metalness: 0.04,
  });
  const warmPlankMat = new THREE.MeshStandardMaterial({
    map: cedarTex,
    color: 0xa47b54,
    roughness: 0.8,
    metalness: 0.04,
  });
  const bambooMat = new THREE.MeshStandardMaterial({
    color: 0x9b8e58,
    roughness: 0.72,
    metalness: 0.05,
  });
  const roofTileMat = new THREE.MeshStandardMaterial({
    map: roofTex,
    color: 0x8e99a8,
    roughness: 0.62,
    metalness: 0.14,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x767d82,
    roughness: 0.9,
    metalness: 0.05,
  });
  const tatamiMat = createToonMat(0xb6ae72, toonGradientMap);
  const tatamiTrimMat = createToonMat(0x283546, toonGradientMap);
  const canvasTarpMat = new THREE.MeshStandardMaterial({
    color: 0xd8ccb4,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const crimsonClothMat = new THREE.MeshStandardMaterial({
    color: 0x8e1e28,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.82,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughness: 0.42,
    metalness: 0.78,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd9e4f0,
    roughness: 0.18,
    metalness: 0.92,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe6b94c,
    roughness: 0.25,
    metalness: 0.84,
  });
  const charcoalMat = new THREE.MeshStandardMaterial({
    color: 0x1e1918,
    roughness: 0.95,
    metalness: 0.0,
  });
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff6b24,
    transparent: true,
    opacity: 0.9,
  });
  const flameInnerMat = new THREE.MeshBasicMaterial({ color: 0xfff099 });
  const lanternGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdf7a });

  const animatedBanners: { mesh: THREE.Mesh; phase: number }[] = [];
  const animatedValances: { mesh: THREE.Mesh; phase: number }[] = [];
  const sparks: { mesh: THREE.Mesh; phase: number; ox: number; oz: number }[] = [];

  // =========================================================================
  // 1. MAIN OPEN-SIDED SAMURAI TIMBER SHELTER (JINYA PAVILION)
  // Positioned at local (-2.4, 0, -4.4), rotated slightly to face the central fire & road
  // =========================================================================
  const shelter = new THREE.Group();
  shelter.position.set(-2.4, 0, -4.4);
  shelter.rotation.y = 0.24;
  root.add(shelter);

  // Raised stone plinth & timber floor deck (width 7.2m, depth 4.8m)
  const stonePlinth = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.56, 5.2), stoneMat);
  stonePlinth.position.y = 0.22;
  stonePlinth.receiveShadow = true;
  stonePlinth.castShadow = true;
  shelter.add(stonePlinth);

  const woodDeck = new THREE.Mesh(new THREE.BoxGeometry(7.35, 0.16, 4.95), warmPlankMat);
  woodDeck.position.y = 0.54;
  woodDeck.receiveShadow = true;
  woodDeck.castShadow = true;
  shelter.add(woodDeck);

  // Front wooden entrance steps
  for (let s = 0; s < 2; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 0.42), warmPlankMat);
    step.position.set(0, 0.14 + s * 0.2, 2.75 - s * 0.28);
    step.castShadow = true;
    step.receiveShadow = true;
    shelter.add(step);
  }

  // Interior Tatami Straw Mats (3 woven mats with dark indigo brocade trim)
  for (let m = -1; m <= 1; m++) {
    const tatami = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.045, 3.65), tatamiMat);
    tatami.position.set(m * 2.18, 0.64, -0.15);
    tatami.receiveShadow = true;
    shelter.add(tatami);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.036, 3.74), tatamiTrimMat);
    trim.position.set(m * 2.18, 0.635, -0.15);
    shelter.add(trim);
  }

  // 6 Stout Cedar Corner & Center Support Pillars with stone footings & iron bands
  const pillarCoords: [number, number][] = [
    [-3.35, -2.15],
    [0, -2.15],
    [3.35, -2.15],
    [-3.35, 2.15],
    [3.35, 2.15],
  ];
  for (const [px, pz] of pillarCoords) {
    const footing = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.22, 8), stoneMat);
    footing.position.set(px, 0.72, pz);
    shelter.add(footing);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.165, 3.15, 8), darkTimberMat);
    post.position.set(px, 2.25, pz);
    post.castShadow = true;
    post.receiveShadow = true;
    shelter.add(post);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.11, 8), ironMat);
    band.position.set(px, 3.55, pz);
    shelter.add(band);
  }

  // Rear & side half-height wooden screen walls (traditional slatted cedar lattice)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(6.7, 2.3, 0.14), darkTimberMat);
  backWall.position.set(0, 1.78, -2.18);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  shelter.add(backWall);

  // Horizontal decorative timber rails across back wall
  for (let ry = 1.05; ry <= 2.95; ry += 0.92) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(6.95, 0.12, 0.22), warmPlankMat);
    rail.position.set(0, ry, -2.16);
    shelter.add(rail);
  }

  // Left & Right partial side windbreak panels (leaving front completely open to watch camp)
  for (const side of [-1, 1]) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 2.3), darkTimberMat);
    sideWall.position.set(side * 3.36, 1.4, -1.02);
    sideWall.castShadow = true;
    shelter.add(sideWall);
  }

  // Crossbeams & Roof Eaves Frame
  const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.22, 0.24), darkTimberMat);
  frontBeam.position.set(0, 3.74, 2.15);
  frontBeam.castShadow = true;
  shelter.add(frontBeam);

  const backBeam = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.22, 0.24), darkTimberMat);
  backBeam.position.set(0, 3.74, -2.15);
  shelter.add(backBeam);

  for (const side of [-3.35, 0, 3.35]) {
    const tieBeam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 4.7), darkTimberMat);
    tieBeam.position.set(side, 3.76, 0);
    shelter.add(tieBeam);
  }

  // Sweeping Curved Japanese Gable Roof (2 layered pitch slopes + upturned eaves + gold-capped ridge)
  const roofGroup = new THREE.Group();
  roofGroup.position.set(0, 3.84, 0);
  shelter.add(roofGroup);

  for (const side of [-1, 1]) {
    // Upper steeper slope
    const upperSlope = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.18, 2.45), roofTileMat);
    upperSlope.position.set(0, 0.88, side * 0.98);
    upperSlope.rotation.x = side * 0.56;
    upperSlope.castShadow = true;
    upperSlope.receiveShadow = true;
    roofGroup.add(upperSlope);

    // Lower gentler upturned eave skirt (authentic Japanese curved silhouette!)
    const lowerEave = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.15, 1.48), roofTileMat);
    lowerEave.position.set(0, 0.14, side * 2.52);
    lowerEave.rotation.x = side * 0.24;
    lowerEave.castShadow = true;
    lowerEave.receiveShadow = true;
    roofGroup.add(lowerEave);

    // Exposed wooden roof fascia under the eave
    const eaveFascia = new THREE.Mesh(new THREE.BoxGeometry(8.95, 0.1, 0.12), warmPlankMat);
    eaveFascia.position.set(0, -0.02, side * 3.16);
    roofGroup.add(eaveFascia);
  }

  // Gable triangular timber end-caps
  const gableGeo = new THREE.ConeGeometry(2.15, 1.55, 3);
  for (const side of [-1, 1]) {
    const gable = new THREE.Mesh(gableGeo, darkTimberMat);
    gable.position.set(side * 3.55, 0.72, 0);
    gable.rotation.y = Math.PI * 0.5;
    gable.scale.set(1.22, 1.0, 0.14);
    roofGroup.add(gable);
  }

  // Central Ornamental Ridge Beam (Mune) with upturned gold Onigawara end-caps
  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.34, 0.36), ironMat);
  ridgeBeam.position.set(0, 1.58, 0);
  ridgeBeam.castShadow = true;
  roofGroup.add(ridgeBeam);

  for (const side of [-1, 1]) {
    const finial = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.44, 0.4), goldMat);
    finial.position.set(side * 4.62, 1.72, 0);
    finial.rotation.z = -side * 0.25;
    roofGroup.add(finial);
  }

  // Hanging Crimson Noren Curtain Valances across the front entrance
  for (let i = 0; i < 4; i++) {
    const noren = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.68), crimsonClothMat);
    noren.position.set(-2.32 + i * 1.55, 3.26, 2.24);
    markDynamic(noren);
    shelter.add(noren);
    animatedValances.push({ mesh: noren, phase: i * 0.85 });

    const goldHem = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.045, 0.02), goldMat);
    goldHem.position.set(0, -0.32, 0);
    noren.add(goldHem);
  }

  // Interior Katana Weapon Rack (Katanakake) with 2 resting display blades
  const rack = new THREE.Group();
  rack.position.set(-2.15, 0.66, -1.45);
  shelter.add(rack);
  for (const side of [-0.52, 0.52]) {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.28), darkTimberMat);
    stand.position.set(side, 0.41, 0);
    rack.add(stand);
  }
  const rackBar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.07, 0.08), darkTimberMat);
  rackBar.position.set(0, 0.22, 0);
  rack.add(rackBar);
  for (let k = 0; k < 2; k++) {
    const swordBar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 1.32, 8), ironMat);
    swordBar.rotation.z = Math.PI * 0.5;
    swordBar.position.set(0, 0.48 + k * 0.22, 0);
    rack.add(swordBar);
    const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), goldMat);
    guard.rotation.z = Math.PI * 0.5;
    guard.position.set(0.32, 0.48 + k * 0.22, 0);
    rack.add(guard);
  }

  // Interior Rolled Sleeping Futons & Wooden Supply Crates
  for (let f = 0; f < 2; f++) {
    const futon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 1.3, 10),
      f === 0 ? crimsonClothMat : tatamiTrimMat,
    );
    futon.rotation.z = Math.PI * 0.5;
    futon.position.set(1.85, 0.88, -1.42 + f * 0.52);
    shelter.add(futon);
  }

  const crateA = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 0.72), warmPlankMat);
  crateA.position.set(2.55, 0.96, -0.2);
  crateA.rotation.y = 0.18;
  crateA.castShadow = true;
  shelter.add(crateA);

  const crateB = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.5, 0.56), darkTimberMat);
  crateB.position.set(2.55, 1.52, -0.22);
  crateB.rotation.y = -0.35;
  crateB.castShadow = true;
  shelter.add(crateB);

  // Warm Hanging Paper Lantern under front shelter eave
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(2.75, 3.22, 2.26);
  const lanternCord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.42, 6), ironMat);
  lanternCord.position.y = 0.24;
  const lanternBody = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.46, 10), lanternGlowMat);
  const lanternCapT = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 10), ironMat);
  lanternCapT.position.y = 0.24;
  const lanternCapB = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 10), ironMat);
  lanternCapB.position.y = -0.24;
  lanternGroup.add(lanternCord, lanternBody, lanternCapT, lanternCapB);
  shelter.add(lanternGroup);

  // Add solid colliders covering the main shelter footprint (transformed to world space)
  const addShelterCollider = (lx: number, lz: number, r: number) => {
    const cosA = Math.cos(shelter.rotation.y);
    const sinA = Math.sin(shelter.rotation.y);
    const wx = cx + shelter.position.x + lx * cosA + lz * sinA;
    const wz = cz + shelter.position.z - lx * sinA + lz * cosA;
    addCollider(wx, wz, r);
  };
  addShelterCollider(-2.2, -0.8, 2.0);
  addShelterCollider(0, -0.8, 2.0);
  addShelterCollider(2.2, -0.8, 2.0);
  addShelterCollider(-2.6, 1.4, 1.25);
  addShelterCollider(2.6, 1.4, 1.25);

  // =========================================================================
  // 2. SECONDARY CANVAS SUPPLY LEAN-TO & SPARE ARMOR RACK (local +6.8, 0, -1.6)
  // =========================================================================
  const leanTo = new THREE.Group();
  leanTo.position.set(6.8, 0, -1.6);
  leanTo.rotation.y = -0.68;
  root.add(leanTo);

  for (const [px, pz, h] of [
    [-1.7, -1.1, 2.55],
    [1.7, -1.1, 2.55],
    [-1.7, 1.1, 1.85],
    [1.7, 1.1, 1.85],
  ] as [number, number, number][]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, h, 7), bambooMat);
    pole.position.set(px, h * 0.5, pz);
    pole.castShadow = true;
    leanTo.add(pole);
  }
  const tarp = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.06, 2.7), canvasTarpMat);
  tarp.position.set(0, 2.22, 0);
  tarp.rotation.x = 0.28;
  tarp.castShadow = true;
  leanTo.add(tarp);

  // Supply barrels & firewood stack underneath
  for (let b = 0; b < 2; b++) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.92, 10), darkTimberMat);
    barrel.position.set(-0.95 + b * 0.78, 0.46, -0.25);
    barrel.castShadow = true;
    leanTo.add(barrel);
    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.365, 0.365, 0.06, 10), ironMat);
    hoop.position.set(-0.95 + b * 0.78, 0.65, -0.25);
    leanTo.add(hoop);
  }

  for (let w = 0; w < 5; w++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 1.1, 7), warmPlankMat);
    log.rotation.z = Math.PI * 0.5;
    log.position.set(0.85, 0.11 + Math.floor(w / 3) * 0.18, -0.3 + (w % 3) * 0.22);
    leanTo.add(log);
  }

  addCollider(cx + 6.8, cz - 1.6, 2.2);

  // =========================================================================
  // 3. CENTRAL STONE-RINGED CAMPFIRE, CAST-IRON STEW POT & SEATING LOGS
  // =========================================================================
  const fireGroup = new THREE.Group();
  fireGroup.position.set(1.2, 0, 1.4);
  root.add(fireGroup);

  const rockGeo = new THREE.DodecahedronGeometry(0.26, 0);
  for (let i = 0; i < 11; i++) {
    const ang = (i / 11) * Math.PI * 2;
    const stone = new THREE.Mesh(rockGeo, stoneMat);
    stone.position.set(Math.cos(ang) * 0.88, 0.12, Math.sin(ang) * 0.88);
    stone.scale.set(1.15, 0.72, 0.95);
    stone.rotation.set(i * 0.7, ang, i * 0.4);
    stone.castShadow = true;
    fireGroup.add(stone);
  }

  const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.74, 0.09, 10), emberMat);
  emberBed.position.y = 0.06;
  fireGroup.add(emberBed);

  for (let l = 0; l < 4; l++) {
    const ang = (l / 4) * Math.PI + 0.3;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.05, 7), charcoalMat);
    log.position.set(Math.cos(ang) * 0.16, 0.18, Math.sin(ang) * 0.16);
    log.rotation.set(0.32, ang, Math.PI * 0.38);
    fireGroup.add(log);
  }

  // Animated Flame Cones
  const flameOuter = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.95, 7), flameOuterMat);
  flameOuter.position.y = 0.56;
  markDynamic(flameOuter);
  fireGroup.add(flameOuter);

  const flameInner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.62, 6), flameInnerMat);
  flameInner.position.y = 0.44;
  markDynamic(flameInner);
  fireGroup.add(flameInner);

  // Wooden Cooking Tripod & Hanging Iron Nabe Stew Pot
  for (let t = 0; t < 3; t++) {
    const ang = (t / 3) * Math.PI * 2 + 0.4;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 2.2, 6), darkTimberMat);
    pole.position.set(Math.cos(ang) * 0.68, 0.96, Math.sin(ang) * 0.68);
    pole.rotation.set(-Math.sin(ang) * 0.34, 0, Math.cos(ang) * 0.34);
    pole.castShadow = true;
    fireGroup.add(pole);
  }
  const potChain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.85, 5), ironMat);
  potChain.position.y = 1.38;
  fireGroup.add(potChain);
  const stewPot = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), ironMat);
  stewPot.position.y = 1.04;
  fireGroup.add(stewPot);

  // Drifting Fire Sparks
  const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  for (let s = 0; s < 10; s++) {
    const sp = new THREE.Mesh(sparkGeo, flameInnerMat);
    const ox = (rng() - 0.5) * 0.55;
    const oz = (rng() - 0.5) * 0.55;
    sp.position.set(ox, 0.6 + rng() * 1.4, oz);
    markDynamic(sp);
    fireGroup.add(sp);
    sparks.push({ mesh: sp, phase: rng() * Math.PI * 2, ox, oz });
  }

  addCollider(cx + 1.2, cz + 1.4, 1.15);

  // 2 Split Timber Seating Logs beside the fire
  for (const [lx, lz, rot] of [
    [3.1, 3.0, -0.55],
    [-1.4, 3.3, 0.42],
  ] as [number, number, number][]) {
    const bench = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 1.95, 8), warmPlankMat);
    bench.rotation.set(0, rot, Math.PI * 0.5);
    bench.position.set(lx, 0.22, lz);
    bench.castShadow = true;
    bench.receiveShadow = true;
    root.add(bench);
    addCollider(cx + lx, cz + lz, 0.72);
  }

  // =========================================================================
  // 4. DEFENSIVE BAMBOO/TIMBER PALISADE ARC & FLUTTERING SAMURAI WAR BANNERS
  // =========================================================================
  const barricadeAngles = [-2.55, -2.18, -1.78, -0.65, -0.22, 0.22];
  for (const ang of barricadeAngles) {
    const bx = Math.cos(ang) * 11.4;
    const bz = Math.sin(ang) * 10.6;
    const sec = new THREE.Group();
    sec.position.set(bx, 0, bz);
    sec.rotation.y = -ang + Math.PI * 0.5;
    root.add(sec);

    for (let k = -2; k <= 2; k++) {
      const stakeH = 1.65 + (k % 2 === 0 ? 0.22 : 0);
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, stakeH, 6), darkTimberMat);
      stake.position.set(k * 0.42, stakeH * 0.5 - 0.05, 0);
      stake.rotation.x = 0.18;
      stake.castShadow = true;
      sec.add(stake);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.24, 6), warmPlankMat);
      tip.position.set(k * 0.42, stakeH + 0.06, 0.15);
      tip.rotation.x = 0.18;
      sec.add(tip);
    }

    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.12, 0.1), bambooMat);
    rail.position.set(0, 0.92, 0.05);
    sec.add(rail);

    addCollider(cx + bx, cz + bz, 1.15);
  }

  // 3 Tall Crimson & Gold Samurai War Banners (Nobori) framing the camp
  const bannerSpecs: [number, number, number][] = [
    [-7.6, 4.4, 0.55],
    [6.6, 5.4, -0.42],
    [1.8, -8.8, 0.12],
  ];
  for (let i = 0; i < bannerSpecs.length; i++) {
    const [bx, bz, rot] = bannerSpecs[i];
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, 0, bz);
    bGroup.rotation.y = rot;
    root.add(bGroup);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 5.2, 7), bambooMat);
    pole.position.y = 2.55;
    pole.castShadow = true;
    bGroup.add(pole);

    const crossArm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.18, 6), bambooMat);
    crossArm.rotation.z = Math.PI * 0.5;
    crossArm.position.set(0.55, 4.92, 0);
    bGroup.add(crossArm);

    const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.32, 4), steelMat);
    spearTip.position.y = 5.3;
    bGroup.add(spearTip);

    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 3.1, 2, 6), bannerMat);
    cloth.position.set(0.56, 3.34, 0);
    cloth.castShadow = true;
    markDynamic(cloth);
    bGroup.add(cloth);
    animatedBanners.push({ mesh: cloth, phase: i * 1.4 });

    addCollider(cx + bx, cz + bz, 0.4);
  }

  // Twin Entrance Torch Braziers welcoming challengers from the road
  const brazierFlames: THREE.Mesh[] = [];
  for (const [tx, tz] of [
    [-6.6, 6.2],
    [4.4, 7.2],
  ] as [number, number][]) {
    const bStand = new THREE.Group();
    bStand.position.set(tx, 0, tz);
    root.add(bStand);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 1.55, 7), darkTimberMat);
    post.position.y = 0.75;
    post.castShadow = true;
    bStand.add(post);

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.18, 0.24, 8), ironMat);
    bowl.position.y = 1.58;
    bStand.add(bowl);

    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.48, 6), flameOuterMat);
    fl.position.y = 1.88;
    markDynamic(fl);
    bStand.add(fl);
    brazierFlames.push(fl);

    addCollider(cx + tx, cz + tz, 0.42);
  }

  const update = (dt: number, elapsed: number) => {
    // Flickering central campfire & entrance braziers
    const flicker = 1.0 + Math.sin(elapsed * 13.0) * 0.12 + Math.cos(elapsed * 21.0) * 0.08;
    flameOuter.scale.set(1.0 + Math.sin(elapsed * 9.0) * 0.08, flicker, 1.0);
    flameInner.scale.set(1.0, 0.92 + Math.cos(elapsed * 17.0) * 0.14, 1.0);
    flameOuter.rotation.y = elapsed * 2.2;

    for (let i = 0; i < brazierFlames.length; i++) {
      const bf = brazierFlames[i];
      bf.scale.set(1, 0.9 + Math.sin(elapsed * 14 + i * 2.1) * 0.16, 1);
      bf.rotation.y = elapsed * 3.0 + i;
    }

    // Rising campfire embers
    for (let i = 0; i < sparks.length; i++) {
      const sp = sparks[i];
      sp.mesh.position.y += dt * (0.85 + (i % 3) * 0.22);
      sp.mesh.position.x = sp.ox + Math.sin(elapsed * 2.6 + sp.phase) * 0.2;
      sp.mesh.position.z = sp.oz + Math.cos(elapsed * 2.2 + sp.phase) * 0.2;
      if (sp.mesh.position.y > 2.45) {
        sp.mesh.position.y = 0.55;
      }
    }

    // Gentle wind sway on Samurai War Banners (Nobori) and Shelter Noren curtains
    for (let i = 0; i < animatedBanners.length; i++) {
      const b = animatedBanners[i];
      b.mesh.rotation.y = Math.sin(elapsed * 2.4 + b.phase) * 0.14;
      b.mesh.rotation.z = Math.cos(elapsed * 1.9 + b.phase) * 0.03;
    }
    for (let i = 0; i < animatedValances.length; i++) {
      const v = animatedValances[i];
      v.mesh.rotation.x = Math.sin(elapsed * 2.2 + v.phase) * 0.08 - 0.04;
    }
  };

  return {
    group: root,
    centerX: cx,
    centerZ: cz,
    floorY: fy,
    update,
  };
}
