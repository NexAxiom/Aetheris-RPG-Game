import * as THREE from 'three';
import { VILLAGE_ZONE, createToonMat, getTerrainHeight } from './constants';
import { markDynamic } from './staticBatch';

export interface VillageStorySnapshot {
  shards: { ember: boolean; tide: boolean; eclipse: boolean };
  sealBroken: boolean;
  worldRestored: boolean;
  isSunset: boolean;
}

export interface VillageNPC {
  id: 'mira' | 'tetsu' | 'hana';
  name: string;
  role: string;
  pos: THREE.Vector3;
  homeYaw: number;
  yaw: number;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  markerMesh: THREE.Mesh;
  getLines: (story: VillageStorySnapshot) => string[];
}

export interface VillageHandles {
  healingShrinePos: THREE.Vector3;
  npcs: VillageNPC[];
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3) => void;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
}

export function buildSolaceHavenVillage(
  scene: THREE.Scene,
  toonGradientMap: THREE.DataTexture,
  addCollider: (x: number, z: number, r: number) => void,
  rng: () => number,
): VillageHandles {
  const toonMat = (hex: number) => createToonMat(hex, toonGradientMap);
  const cx = VILLAGE_ZONE.x;
  const cz = VILLAGE_ZONE.z;
  const fy = VILLAGE_ZONE.floorY;

  // =========================================================================
  // SHARED ARCHITECTURAL MATERIALS (varied roughness & warm anime tones)
  // =========================================================================
  const plasterMat = toonMat(0xf5ebd8);
  const warmPlasterMat = toonMat(0xf2e2c4);
  const timberMat = toonMat(0x6e4427);
  const darkTimberMat = toonMat(0x452815);
  const lightWoodMat = toonMat(0x9c6b3f);
  const terracottaRoofMat = toonMat(0xc4533a);
  const indigoRoofMat = toonMat(0x364f73);
  const mossRoofMat = toonMat(0x467855);
  const ochreRoofMat = toonMat(0xc48835);
  const roofTrimMat = toonMat(0xf8f3e8);
  const stoneLightMat = toonMat(0x9ca7b6);
  const stoneMidMat = toonMat(0x828e9e);
  const stoneDarkMat = toonMat(0x657080);
  const cobbleMat = toonMat(0xbab0a1);
  const sailCanvasMat = toonMat(0xf8f1df);
  const hayMat = toonMat(0xdfb853);
  const wheatMat = toonMat(0xe7c148);
  const gardenSoilMat = toonMat(0x63452c);
  const leafTrimMat = toonMat(0x3d8b46);

  const ironMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.34, metalness: 0.84 });
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xb87344, roughness: 0.28, metalness: 0.82 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    roughness: 0.22,
    metalness: 0.86,
    emissive: 0x784a00,
    emissiveIntensity: 0.28,
  });
  const warmWindowMat = new THREE.MeshBasicMaterial({ color: 0xffd584 });
  const lanternGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdc7a });
  const lanternRedMat = new THREE.MeshBasicMaterial({ color: 0xf87171 });
  const emberCoreMat = new THREE.MeshBasicMaterial({ color: 0xff6e2b });
  const ropeMat = toonMat(0x523925);
  const shrineWaterMat = new THREE.MeshBasicMaterial({
    color: 0x5eead4,
    transparent: true,
    opacity: 0.86,
  });

  const smokePuffs: SmokePuff[] = [];
  const smokeGeo = new THREE.IcosahedronGeometry(0.45, 1);

  const registerSmokeStack = (sx: number, sy: number, sz: number) => {
    for (let i = 0; i < 4; i++) {
      const sMat = new THREE.MeshBasicMaterial({
        color: 0xf1f5f9,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      });
      const puff = new THREE.Mesh(smokeGeo, sMat);
      puff.position.set(sx, sy, sz);
      scene.add(puff);
      smokePuffs.push({
        mesh: puff,
        baseX: sx,
        baseY: sy,
        baseZ: sz,
        phase: i * 0.25 + rng() * 0.14,
        speed: 0.22 + rng() * 0.06,
      });
    }
  };

  // Helper: True flush triangular gable wall using ExtrudeGeometry (no cone clipping!)
  const createGableMesh = (width: number, height: number, depth: number, mat: THREE.Material) => {
    const shape = new THREE.Shape();
    shape.moveTo(-width * 0.5, 0);
    shape.lineTo(width * 0.5, 0);
    shape.lineTo(0, height);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geo.translate(0, 0, -depth * 0.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  // Helper: 3D Mullioned Glowing Window with Wooden Shutters & Optional Flower Box
  const createDetailedWindow = (opts: {
    w: number;
    h: number;
    shutters?: boolean;
    shutterMat?: THREE.Material;
    flowerBox?: boolean;
    flowerHex?: number;
  }) => {
    const wg = new THREE.Group();
    const { w, h } = opts;

    const outerFrame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, h + 0.22, 0.16), darkTimberMat);
    wg.add(outerFrame);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.19), warmWindowMat);
    wg.add(glass);

    // Cross-mullions for authentic anime cottage window panes
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.075, h + 0.02, 0.22), darkTimberMat);
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.075, 0.22), darkTimberMat);
    wg.add(vBar, hBar);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.34, 0.12, 0.28), timberMat);
    sill.position.set(0, -h * 0.5 - 0.11, 0.06);
    wg.add(sill);

    if (opts.shutters) {
      const sMat = opts.shutterMat ?? timberMat;
      const shW = w * 0.44;
      for (const side of [-1, 1]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(shW, h + 0.06, 0.08), sMat);
        sh.position.set(side * (w * 0.5 + shW * 0.5 + 0.12), 0, 0.06);
        sh.rotation.y = side * -0.18;
        wg.add(sh);
      }
    }

    if (opts.flowerBox) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(w + 0.26, 0.24, 0.34), timberMat);
      box.position.set(0, -h * 0.5 - 0.28, 0.14);
      wg.add(box);
      const foliage = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.16, 0.24), leafTrimMat);
      foliage.position.set(0, -h * 0.5 - 0.14, 0.14);
      wg.add(foliage);
      const blossomMat = toonMat(opts.flowerHex ?? 0xf472b6);
      for (let f = -1; f <= 1; f++) {
        const fl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), blossomMat);
        fl.position.set(f * (w * 0.28), -h * 0.5 - 0.05, 0.18);
        wg.add(fl);
      }
    }
    return wg;
  };

  // Helper: Banded Oak Barrel
  const createBarrel = (scale = 1.0) => {
    const bg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.88, 10), timberMat);
    body.position.y = 0.44;
    body.castShadow = true;
    bg.add(body);
    for (const ry of [0.22, 0.66]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.028, 6, 12), ironMat);
      hoop.rotation.x = Math.PI * 0.5;
      hoop.position.y = ry;
      bg.add(hoop);
    }
    bg.scale.setScalar(scale);
    return bg;
  };

  // Helper: Wooden Spoked Supply Cart
  const buildWoodenCart = (x: number, z: number, yaw: number) => {
    const y = getTerrainHeight(x, z);
    const cg = new THREE.Group();
    cg.position.set(x, y, z);
    cg.rotation.y = yaw;

    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.16, 2.75), lightWoodMat);
    bed.position.y = 0.72;
    bed.castShadow = true;
    cg.add(bed);

    for (const sx of [-0.82, 0.82]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 2.7), timberMat);
      sideWall.position.set(sx, 1.08, 0);
      sideWall.castShadow = true;
      cg.add(sideWall);
    }
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.62, 0.12), timberMat);
    backWall.position.set(0, 1.08, -1.32);
    cg.add(backWall);

    // Pull shafts
    for (const sx of [-0.55, 0.55]) {
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.55), darkTimberMat);
      shaft.position.set(sx, 0.68, 2.05);
      shaft.rotation.x = 0.12;
      cg.add(shaft);
    }

    // Spoked wooden wheels with iron rims
    for (const sx of [-0.98, 0.98]) {
      const wg = new THREE.Group();
      wg.position.set(sx, 0.64, -0.15);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.065, 6, 16), darkTimberMat);
      rim.rotation.y = Math.PI * 0.5;
      wg.add(rim);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 8), ironMat);
      hub.rotation.z = Math.PI * 0.5;
      wg.add(hub);
      for (let sp = 0; sp < 4; sp++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.12, 0.06), timberMat);
        spoke.rotation.x = (sp / 4) * Math.PI;
        wg.add(spoke);
      }
      cg.add(wg);
    }

    // Cargo: hay bale, crate & grain sacks
    const cargoCrate = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.68, 0.82), timberMat);
    cargoCrate.position.set(-0.32, 1.12, -0.52);
    cargoCrate.rotation.y = 0.16;
    cargoCrate.castShadow = true;
    cg.add(cargoCrate);

    const hayBale = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.62, 0.9), hayMat);
    hayBale.position.set(0.12, 1.12, 0.55);
    hayBale.rotation.y = -0.08;
    hayBale.castShadow = true;
    cg.add(hayBale);

    scene.add(cg);
    addCollider(x, z, 1.55);
  };

  // =========================================================================
  // 1. EXPANDED COBBLESTONE VILLAGE PLAZA & RADIATING STONE WALKWAYS
  // =========================================================================
  const squareDisk = new THREE.Mesh(new THREE.CylinderGeometry(15.6, 16.6, 0.28, 40), cobbleMat);
  squareDisk.position.set(cx, fy - 0.08, cz);
  squareDisk.receiveShadow = true;
  scene.add(squareDisk);

  const squareBorder = new THREE.Mesh(
    new THREE.RingGeometry(14.5, 15.55, 44),
    new THREE.MeshBasicMaterial({ color: 0x918676, side: THREE.DoubleSide }),
  );
  squareBorder.rotation.x = -Math.PI / 2;
  squareBorder.position.set(cx, fy + 0.075, cz);
  scene.add(squareBorder);

  // Inner decorative flagstone star ring
  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(6.8, 7.35, 36),
    new THREE.MeshBasicMaterial({ color: 0xa29787, side: THREE.DoubleSide }),
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.set(cx, fy + 0.078, cz);
  scene.add(innerRing);

  // Radiating cobblestone avenue pads connecting the central square to outer buildings
  const spokeAngles = [
    Math.atan2(56, -68), // NE Gate
    -2.32,               // NW Grand Inn
    2.45,                // SW Windmill Road
    1.58,                // South Cottages
    0.32,                // East Blacksmith Forge
  ];
  for (const ang of spokeAngles) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 14.5), cobbleMat);
    spoke.position.set(cx + Math.sin(ang) * 19.2, fy - 0.04, cz + Math.cos(ang) * 19.2);
    spoke.rotation.y = ang;
    spoke.receiveShadow = true;
    scene.add(spoke);
  }

  const shrineHaloGround = new THREE.Mesh(
    new THREE.RingGeometry(3.5, 3.98, 32),
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.54,
    }),
  );
  shrineHaloGround.rotation.x = -Math.PI / 2;
  shrineHaloGround.position.set(cx, fy + 0.088, cz);
  scene.add(shrineHaloGround);

  // =========================================================================
  // 2. SANCTUARY HEALING SHRINE (CENTERPIECE FOUNTAIN, ARCH & BENCHES)
  // =========================================================================
  const healingShrinePos = new THREE.Vector3(cx, fy, cz);
  const shrineGroup = new THREE.Group();
  shrineGroup.position.copy(healingShrinePos);

  const basinStep = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.35, 0.24, 8), stoneDarkMat);
  basinStep.position.y = 0.12;
  basinStep.receiveShadow = true;
  shrineGroup.add(basinStep);

  const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.68, 0.78, 8), stoneLightMat);
  basinOuter.position.y = 0.52;
  basinOuter.castShadow = true;
  basinOuter.receiveShadow = true;
  shrineGroup.add(basinOuter);

  const basinRim = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.18, 6, 8), stoneDarkMat);
  basinRim.rotation.x = Math.PI / 2;
  basinRim.position.y = 0.92;
  shrineGroup.add(basinRim);

  const springWater = new THREE.Mesh(new THREE.CircleGeometry(2.18, 24), shrineWaterMat);
  springWater.rotation.x = -Math.PI / 2;
  springWater.position.y = 0.8;
  shrineGroup.add(springWater);

  const centerPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.68, 1.38, 8), stoneLightMat);
  centerPedestal.position.y = 0.85;
  centerPedestal.castShadow = true;
  shrineGroup.add(centerPedestal);

  const lotusCup = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.36, 0.36, 8), stoneDarkMat);
  lotusCup.position.y = 1.6;
  shrineGroup.add(lotusCup);

  const healGemMat = new THREE.MeshBasicMaterial({
    color: 0x6ee7b7,
    transparent: true,
    opacity: 0.94,
  });
  const healCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), healGemMat);
  healCrystal.scale.set(0.72, 1.48, 0.72);
  healCrystal.position.y = 2.6;
  shrineGroup.add(healCrystal);

  const healRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.042, 6, 24),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.84 }),
  );
  healRing.rotation.x = Math.PI * 0.45;
  healRing.position.y = 2.6;
  shrineGroup.add(healRing);

  for (const side of [-1, 1]) {
    const colBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.55, 0.62), stoneDarkMat);
    colBase.position.set(side * 2.72, 0.28, 0);
    shrineGroup.add(colBase);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.55, 8), timberMat);
    col.position.set(side * 2.72, 2.55, 0);
    col.castShadow = true;
    shrineGroup.add(col);
  }
  const archTop = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.34, 0.52), darkTimberMat);
  archTop.position.set(0, 4.72, 0);
  archTop.castShadow = true;
  shrineGroup.add(archTop);

  const archRoofL = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.16, 0.78), terracottaRoofMat);
  archRoofL.position.set(0, 5.02, -0.32);
  archRoofL.rotation.x = -0.38;
  const archRoofR = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.16, 0.78), terracottaRoofMat);
  archRoofR.position.set(0, 5.02, 0.32);
  archRoofR.rotation.x = 0.38;
  const archRidge = new THREE.Mesh(new THREE.BoxGeometry(7.3, 0.18, 0.22), roofTrimMat);
  archRidge.position.set(0, 5.2, 0);
  shrineGroup.add(archRoofL, archRoofR, archRidge);

  const sacredBell = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), goldMat);
  sacredBell.position.set(0, 4.22, 0);
  shrineGroup.add(sacredBell);

  const entryDirX = 56 / Math.hypot(56, -68);
  const entryDirZ = -68 / Math.hypot(56, -68);
  shrineGroup.rotation.y = Math.atan2(entryDirX, entryDirZ);
  scene.add(shrineGroup);
  addCollider(cx, cz, 2.85);

  // 4 Cozy Wooden Benches ringing the Healing Shrine plaza
  for (let b = 0; b < 4; b++) {
    const ba = (b / 4) * Math.PI * 2 + 0.45;
    const bx = cx + Math.cos(ba) * 6.9;
    const bz = cz + Math.sin(ba) * 6.9;
    const bench = new THREE.Group();
    bench.position.set(bx, fy + 0.06, bz);
    bench.rotation.y = Math.atan2(cx - bx, cz - bz);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.12, 0.62), lightWoodMat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.44, 0.1), timberMat);
    back.position.set(0, 0.82, -0.26);
    back.rotation.x = -0.15;
    for (const lx of [-0.82, 0.82]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.54), darkTimberMat);
      leg.position.set(lx, 0.24, 0);
      bench.add(leg);
    }
    bench.add(seat, back);
    scene.add(bench);
    addCollider(bx, bz, 0.95);
  }

  // Ascending emerald-gold healing spring motes
  const moteCount = 54;
  const moteGeo = new THREE.BufferGeometry();
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const a = rng() * Math.PI * 2;
    const r = 0.4 + rng() * 2.55;
    motePos[i * 3] = cx + Math.cos(a) * r;
    motePos[i * 3 + 1] = fy + 0.65 + rng() * 4.8;
    motePos[i * 3 + 2] = cz + Math.sin(a) * r;
  }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const healingMotes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({ color: 0x6ee7b7, size: 0.27, transparent: true, opacity: 0.88 }),
  );
  scene.add(healingMotes);

  // =========================================================================
  // 3. GRAND 2-STORY VILLAGE INN & GUILD HALL ("THE AETHER HEARTH")
  // =========================================================================
  const innX = cx - 20.5;
  const innZ = cz - 12.2;
  const innY = getTerrainHeight(innX, innZ);
  const innYaw = 0.95;
  const innGroup = new THREE.Group();
  innGroup.position.set(innX, innY, innZ);
  innGroup.rotation.y = innYaw;

  // Heavy Cut-Stone Plinth + Front Entry Steps
  const innPlinth = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.85, 7.8), stoneDarkMat);
  innPlinth.position.y = 0.42;
  innPlinth.castShadow = true;
  innPlinth.receiveShadow = true;
  innGroup.add(innPlinth);

  for (let s = 0; s < 2; s++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(3.4 - s * 0.2, 0.28, 0.95), stoneMidMat);
    st.position.set(0, 0.14 + s * 0.28, 4.25 - s * 0.36);
    st.receiveShadow = true;
    innGroup.add(st);
  }

  // Ground Floor Stone & Plaster Walls + Heavy Timber Posts
  const innGround = new THREE.Mesh(new THREE.BoxGeometry(10.1, 3.25, 7.1), warmPlasterMat);
  innGround.position.y = 2.45;
  innGround.castShadow = true;
  innGround.receiveShadow = true;
  innGroup.add(innGround);

  for (const sx of [-4.95, -2.0, 2.0, 4.95]) {
    for (const sz of [-3.48, 3.48]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.35, 0.32), darkTimberMat);
      post.position.set(sx, 2.45, sz);
      innGroup.add(post);
    }
  }
  const groundBeam = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.3, 7.5), darkTimberMat);
  groundBeam.position.y = 4.1;
  innGroup.add(groundBeam);

  // Jetty Corbel Brackets Supporting Overhanging 2nd Story!
  for (const bx of [-4.2, -1.6, 1.6, 4.2]) {
    for (const side of [-1, 1]) {
      const corbel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 0.55), darkTimberMat);
      corbel.position.set(bx, 3.85, side * 3.72);
      corbel.rotation.x = side * 0.52;
      innGroup.add(corbel);
    }
  }

  // Overhanging Second Story (Timber-Framed Upper Hall)
  const innUpper = new THREE.Mesh(new THREE.BoxGeometry(11.1, 3.05, 8.1), plasterMat);
  innUpper.position.y = 5.65;
  innUpper.castShadow = true;
  innUpper.receiveShadow = true;
  innGroup.add(innUpper);

  for (const sx of [-5.48, -2.2, 2.2, 5.48]) {
    for (const sz of [-3.98, 3.98]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.12, 0.3), timberMat);
      post.position.set(sx, 5.65, sz);
      innGroup.add(post);
    }
  }
  const upperBelt = new THREE.Mesh(new THREE.BoxGeometry(11.35, 0.28, 8.35), timberMat);
  upperBelt.position.y = 7.18;
  innGroup.add(upperBelt);

  // Front Second-Floor Wooden Balcony + Railings + Balusters + Balcony Canopy
  const balconyDeck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 1.55), timberMat);
  balconyDeck.position.set(0, 4.22, 4.55);
  balconyDeck.castShadow = true;
  innGroup.add(balconyDeck);

  const balconyRail = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.12, 0.14), darkTimberMat);
  balconyRail.position.set(0, 5.18, 5.26);
  innGroup.add(balconyRail);

  for (let i = -2; i <= 2; i++) {
    const balPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.96, 0.14), darkTimberMat);
    balPost.position.set(i * 1.32, 4.72, 5.26);
    innGroup.add(balPost);
  }
  for (const side of [-1, 1]) {
    const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 1.48), darkTimberMat);
    sideRail.position.set(side * 2.74, 5.18, 4.55);
    innGroup.add(sideRail);
    // Tall balcony corner supports up to eaves
    const tallPost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.95, 0.18), darkTimberMat);
    tallPost.position.set(side * 2.68, 5.7, 5.2);
    innGroup.add(tallPost);
  }
  const balconyDoor = createDetailedWindow({ w: 1.55, h: 1.95, shutters: true, shutterMat: indigoRoofMat });
  balconyDoor.position.set(0, 5.42, 4.05);
  innGroup.add(balconyDoor);

  // Steep Grand Multi-Layered Pitched Roof + True Flush Gable Ends + Ridge Finials
  const innRoofW = 12.6;
  const innGableH = 3.55;
  const innGable = createGableMesh(8.1, innGableH, 10.95, plasterMat);
  innGable.rotation.y = Math.PI * 0.5;
  innGable.position.set(0, 7.18, 0);
  innGroup.add(innGable);

  const slopeLen = Math.hypot(4.65, innGableH + 0.35);
  const slopeAng = Math.atan2(innGableH, 4.25);
  for (const side of [-1, 1]) {
    const slope = new THREE.Mesh(new THREE.BoxGeometry(innRoofW, 0.32, slopeLen), indigoRoofMat);
    slope.position.set(0, 7.18 + innGableH * 0.5 - 0.1, side * 2.38);
    slope.rotation.x = side * slopeAng;
    slope.castShadow = true;
    slope.receiveShadow = true;
    innGroup.add(slope);

    // Decorative white eave fascia trim along roof edges
    const eaveTrim = new THREE.Mesh(new THREE.BoxGeometry(innRoofW + 0.18, 0.22, 0.18), roofTrimMat);
    eaveTrim.position.set(0, 6.72, side * 4.92);
    innGroup.add(eaveTrim);
  }
  const innRidge = new THREE.Mesh(new THREE.BoxGeometry(innRoofW + 0.35, 0.44, 0.54), roofTrimMat);
  innRidge.position.set(0, 7.18 + innGableH + 0.12, 0);
  innGroup.add(innRidge);

  // Dual Projecting Roof Dormer Windows on Front Roof Slope!
  for (const dx of [-3.1, 3.1]) {
    const dormer = new THREE.Group();
    dormer.position.set(dx, 8.25, 2.75);
    const dBody = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.45, 1.85), plasterMat);
    dormer.add(dBody);
    const dWin = createDetailedWindow({ w: 0.92, h: 0.86, flowerBox: true, flowerHex: 0xfef08a });
    dWin.position.set(0, 0.02, 0.94);
    dormer.add(dWin);
    const dRoofL = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 2.25), indigoRoofMat);
    dRoofL.position.set(-0.52, 0.96, 0.08);
    dRoofL.rotation.z = 0.55;
    const dRoofR = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 2.25), indigoRoofMat);
    dRoofR.position.set(0.52, 0.96, 0.08);
    dRoofR.rotation.z = -0.55;
    dormer.add(dRoofL, dRoofR);
    innGroup.add(dormer);
  }

  // Grand Double Arched Inn Door + Glowing Windows + Shutters + Flower Boxes
  const innDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.55, 0.28), darkTimberMat);
  innDoorFrame.position.set(0, 2.12, 3.56);
  innGroup.add(innDoorFrame);
  const innDoorL = new THREE.Mesh(new THREE.BoxGeometry(0.96, 2.28, 0.32), timberMat);
  innDoorL.position.set(-0.52, 2.02, 3.58);
  const innDoorR = innDoorL.clone();
  innDoorR.position.x = 0.52;
  innGroup.add(innDoorL, innDoorR);

  for (const wx of [-3.45, 3.45]) {
    const wG = createDetailedWindow({
      w: 1.25,
      h: 1.05,
      shutters: true,
      shutterMat: terracottaRoofMat,
      flowerBox: true,
      flowerHex: 0xfb7185,
    });
    wG.position.set(wx, 2.45, 3.58);
    innGroup.add(wG);

    const wU = createDetailedWindow({
      w: 1.15,
      h: 1.0,
      shutters: true,
      shutterMat: terracottaRoofMat,
      flowerBox: true,
      flowerHex: 0x60a5fa,
    });
    wU.position.set(wx + (wx > 0 ? 0.35 : -0.35), 5.65, 4.06);
    innGroup.add(wU);
  }
  // Side glowing windows
  for (const sx of [-5.56, 5.56]) {
    const sw = createDetailedWindow({ w: 1.2, h: 1.0, shutters: true, shutterMat: indigoRoofMat });
    sw.rotation.y = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    sw.position.set(sx, 5.65, 0);
    innGroup.add(sw);
  }

  // Swinging Wrought-Iron Hanging Tavern Sign!
  const signBracket = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.45), ironMat);
  signBracket.position.set(2.35, 3.62, 4.25);
  innGroup.add(signBracket);
  const tavernSignPivot = new THREE.Group();
  tavernSignPivot.position.set(2.35, 3.58, 4.78);
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 1.18), darkTimberMat);
  signBoard.position.y = -0.58;
  const signCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), goldMat);
  signCrest.scale.set(0.32, 1.0, 1.0);
  signCrest.position.y = -0.58;
  tavernSignPivot.add(signBoard, signCrest);
  innGroup.add(tavernSignPivot);

  // Stone Hearth Chimney + Smoke Stack
  const innChim = new THREE.Mesh(new THREE.BoxGeometry(1.35, 4.6, 1.35), stoneMidMat);
  innChim.position.set(-3.6, 9.6, -2.05);
  innChim.castShadow = true;
  innGroup.add(innChim);
  const innChimCap = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.32, 1.65), stoneDarkMat);
  innChimCap.position.set(-3.6, 11.98, -2.05);
  innGroup.add(innChimCap);

  // Ale barrels by Inn doorway
  const innB1 = createBarrel(1.05);
  innB1.position.set(-2.3, 0.0, 4.45);
  const innB2 = createBarrel(0.95);
  innB2.position.set(-3.12, 0.0, 4.35);
  innGroup.add(innB1, innB2);

  scene.add(innGroup);
  addCollider(innX, innZ, 6.2);

  const innChimTip = new THREE.Vector3(-3.6, 12.25, -2.05)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), innYaw)
    .add(new THREE.Vector3(innX, innY, innZ));
  registerSmokeStack(innChimTip.x, innChimTip.y, innChimTip.z);

  // =========================================================================
  // 4. ANIMATED 3D SOLACE WINDMILL TOWER & GOLDEN WHEAT GARDEN
  // =========================================================================
  const millX = cx - 22.8;
  const millZ = cz + 16.8;
  const millY = getTerrainHeight(millX, millZ);
  const millYaw = 2.38;
  const millGroup = new THREE.Group();
  millGroup.position.set(millX, millY, millZ);
  millGroup.rotation.y = millYaw;

  // Tapered Octagonal Stone Tower Base
  const millStoneBase = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 3.65, 5.2, 8), stoneLightMat);
  millStoneBase.position.y = 2.6;
  millStoneBase.castShadow = true;
  millStoneBase.receiveShadow = true;
  millGroup.add(millStoneBase);

  // Wooden Gallery Collar + Upper Plaster Mill House
  const millDeck = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.25, 0.36, 8), timberMat);
  millDeck.position.y = 5.28;
  millGroup.add(millDeck);

  const millUpper = new THREE.Mesh(new THREE.CylinderGeometry(2.25, 2.78, 4.4, 8), plasterMat);
  millUpper.position.y = 7.55;
  millUpper.castShadow = true;
  millGroup.add(millUpper);

  // Conical Shingled Roof Cap + Copper Finial
  const millRoof = new THREE.Mesh(new THREE.ConeGeometry(3.18, 3.35, 8), terracottaRoofMat);
  millRoof.position.y = 11.25;
  millRoof.castShadow = true;
  millGroup.add(millRoof);

  const millSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 1.35, 6), copperMat);
  millSpire.position.y = 13.35;
  millGroup.add(millSpire);

  // Arched Mill Door + Glowing Lookout Windows
  const millDoor = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.25, 0.45), darkTimberMat);
  millDoor.position.set(0, 1.15, 3.32);
  millGroup.add(millDoor);
  const millWin = createDetailedWindow({ w: 0.9, h: 0.9, shutters: true, shutterMat: mossRoofMat });
  millWin.position.set(0, 6.85, 2.52);
  millGroup.add(millWin);

  // Rotating 4-Blade Wooden Lattice Windmill Sails!
  const millAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 1.45, 8), darkTimberMat);
  millAxle.rotation.x = Math.PI * 0.5;
  millAxle.position.set(0, 8.75, 2.65);
  millGroup.add(millAxle);

  const windmillRotor = new THREE.Group();
  windmillRotor.position.set(0, 8.75, 3.15);

  const rotorHub = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 10), ironMat);
  windmillRotor.add(rotorHub);

  for (let b = 0; b < 4; b++) {
    const blade = new THREE.Group();
    blade.rotation.z = (b / 4) * Math.PI * 2;

    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 6.4, 0.16), darkTimberMat);
    spar.position.y = 3.2;
    spar.castShadow = true;
    blade.add(spar);

    // Angled canvas sail cloth with wooden lattice battens
    const sail = new THREE.Mesh(new THREE.BoxGeometry(1.38, 4.9, 0.06), sailCanvasMat);
    sail.position.set(0.76, 3.65, 0.04);
    sail.rotation.y = 0.16;
    sail.castShadow = true;
    blade.add(sail);

    for (let r = 0; r < 5; r++) {
      const batten = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 0.1), timberMat);
      batten.position.set(0.74, 1.6 + r * 1.02, 0.08);
      blade.add(batten);
    }
    windmillRotor.add(blade);
  }
  millGroup.add(windmillRotor);
  scene.add(millGroup);
  addCollider(millX, millZ, 4.15);

  // Golden Wheat / Herb Garden Patch beside the Windmill
  const gardenX = cx - 12.2;
  const gardenZ = cz + 25.4;
  const gardenY = getTerrainHeight(gardenX, gardenZ);
  const gardenGroup = new THREE.Group();
  gardenGroup.position.set(gardenX, gardenY, gardenZ);
  gardenGroup.rotation.y = 0.25;

  for (let row = -1; row <= 1; row++) {
    const bed = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.24, 1.35), gardenSoilMat);
    bed.position.set(0, 0.12, row * 2.05);
    bed.receiveShadow = true;
    gardenGroup.add(bed);
    for (let stalk = -5; stalk <= 5; stalk++) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95 + (stalk % 2) * 0.2, 5), wheatMat);
      tuft.position.set(stalk * 0.58, 0.65, row * 2.05 + ((stalk % 3) - 1) * 0.18);
      gardenGroup.add(tuft);
    }
  }
  // Stacked golden hay bales near Windmill
  for (const [hx, hy, hz, ry] of [
    [-4.8, 0.52, -1.6, 0.2],
    [-4.2, 0.52, -0.35, -0.4],
    [-4.5, 1.48, -0.95, 0.1],
  ]) {
    const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 1.15, 10), hayMat);
    bale.rotation.z = Math.PI * 0.5;
    bale.rotation.y = ry;
    bale.position.set(hx, hy, hz);
    bale.castShadow = true;
    gardenGroup.add(bale);
  }
  scene.add(gardenGroup);

  // Wooden Farm Cart parked near the Windmill lane
  buildWoodenCart(cx - 12.5, cz + 14.5, 0.65);

  // =========================================================================
  // 5. FIVE HIGH-DETAIL 3D MULTI-PART ANIME TIMBER-FRAME COTTAGES
  // =========================================================================
  function buildDetailedAnimeCottage(opts: {
    x: number;
    z: number;
    yaw: number;
    roofMat: THREE.Material;
    shutterMat: THREE.Material;
    flowerHex: number;
    scale?: number;
    hasDormer?: boolean;
  }) {
    const { x, z, yaw, roofMat, shutterMat, flowerHex } = opts;
    const scale = opts.scale ?? 1.0;
    const y = getTerrainHeight(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.setScalar(scale);

    // Layered Cut-Stone Foundation Plinth + Corner Stone Quoins
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.78, 5.8), stoneDarkMat);
    plinth.position.y = 0.39;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    // Front Porch Deck + 2 Wide Stone Steps
    const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.42, 1.55), lightWoodMat);
    porchDeck.position.set(0, 0.56, 3.35);
    porchDeck.receiveShadow = true;
    g.add(porchDeck);

    const step1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.24, 0.65), stoneMidMat);
    step1.position.set(0, 0.12, 4.35);
    const step2 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.24, 0.55), stoneMidMat);
    step2.position.set(0, 0.34, 4.02);
    g.add(step1, step2);

    // Warm Cream Plaster Main Body
    const walls = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.35, 5.2), plasterMat);
    walls.position.y = 2.42;
    walls.castShadow = true;
    walls.receiveShadow = true;
    g.add(walls);

    // True 3D Half-Timber Framing: Corner Posts, Belts & Side X-Braces
    for (const sx of [-3.34, -1.25, 1.25, 3.34]) {
      for (const sz of [-2.56, 2.56]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 3.45, 0.26), timberMat);
        post.position.set(sx, 2.42, sz);
        g.add(post);
      }
    }
    const midBelt = new THREE.Mesh(new THREE.BoxGeometry(7.02, 0.22, 5.42), timberMat);
    midBelt.position.y = 2.52;
    g.add(midBelt);
    const topBelt = new THREE.Mesh(new THREE.BoxGeometry(7.14, 0.26, 5.54), darkTimberMat);
    topBelt.position.y = 4.05;
    g.add(topBelt);

    // Flush Extruded Triangular Gable Walls + Decorative Gable Timber Trim
    const gableH = 2.45;
    const gable = createGableMesh(5.2, gableH, 6.72, plasterMat);
    gable.rotation.y = Math.PI * 0.5;
    gable.position.set(0, 4.05, 0);
    g.add(gable);

    // Steep Pitched Gable Roof Panels with Deep Overhanging Eaves & White Bargeboards
    const rLen = Math.hypot(3.35, gableH + 0.3);
    const rAng = Math.atan2(gableH, 2.75);
    for (const side of [-1, 1]) {
      const rPanel = new THREE.Mesh(new THREE.BoxGeometry(8.15, 0.26, rLen), roofMat);
      rPanel.position.set(0, 4.05 + gableH * 0.5 - 0.06, side * 1.56);
      rPanel.rotation.x = side * rAng;
      rPanel.castShadow = true;
      rPanel.receiveShadow = true;
      g.add(rPanel);

      const fascia = new THREE.Mesh(new THREE.BoxGeometry(8.28, 0.18, 0.16), roofTrimMat);
      fascia.position.set(0, 3.74, side * 3.24);
      g.add(fascia);
    }
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(8.42, 0.36, 0.44), roofTrimMat);
    ridge.position.set(0, 4.05 + gableH + 0.12, 0);
    g.add(ridge);

    // Optional Projecting Roof Dormer for Silhouette Variety
    if (opts.hasDormer) {
      const dm = new THREE.Group();
      dm.position.set(0, 5.05, 1.68);
      dm.add(new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.25, 1.55), plasterMat));
      const dWin = createDetailedWindow({ w: 0.78, h: 0.72 });
      dWin.position.set(0, 0.02, 0.8);
      dm.add(dWin);
      const dL = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.14, 1.95), roofMat);
      dL.position.set(-0.44, 0.82, 0.05);
      dL.rotation.z = 0.56;
      const dR = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.14, 1.95), roofMat);
      dR.position.set(0.44, 0.82, 0.05);
      dR.rotation.z = -0.56;
      dm.add(dL, dR);
      g.add(dm);
    }

    // Covered Front Porch Columns, Handrails, Arched Door & Hanging Porch Lantern
    for (const px of [-1.42, 1.42]) {
      const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.55, 8), darkTimberMat);
      pCol.position.set(px, 2.02, 3.92);
      pCol.castShadow = true;
      g.add(pCol);
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.32), timberMat);
      sideRail.position.set(px, 1.48, 3.28);
      g.add(sideRail);
    }
    const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.16, 1.85), roofMat);
    porchRoof.position.set(0, 3.42, 3.45);
    porchRoof.rotation.x = 0.24;
    porchRoof.castShadow = true;
    g.add(porchRoof);

    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.54, 2.38, 0.24), darkTimberMat);
    doorFrame.position.set(0, 1.94, 2.62);
    g.add(doorFrame);
    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.22, 2.12, 0.28), lightWoodMat);
    doorPanel.position.set(0, 1.86, 2.64);
    g.add(doorPanel);
    const doorHandle = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), goldMat);
    doorHandle.position.set(0.42, 1.82, 2.82);
    g.add(doorHandle);

    const porchLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.34, 8), lanternGlowMat);
    porchLantern.position.set(1.12, 2.95, 3.92);
    g.add(porchLantern);

    // Front, Side & Back Glowing Mullioned Windows with Shutters & Flower Boxes
    for (const wx of [-2.28, 2.28]) {
      const fWin = createDetailedWindow({
        w: 0.96,
        h: 0.92,
        shutters: true,
        shutterMat,
        flowerBox: true,
        flowerHex,
      });
      fWin.position.set(wx, 2.32, 2.64);
      g.add(fWin);
    }
    for (const sx of [-3.44, 3.44]) {
      const sWin = createDetailedWindow({
        w: 1.05,
        h: 0.92,
        shutters: true,
        shutterMat,
        flowerBox: true,
        flowerHex,
      });
      sWin.rotation.y = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      sWin.position.set(sx, 2.32, 0);
      g.add(sWin);
    }
    const backWin = createDetailedWindow({ w: 1.1, h: 0.9, shutters: true, shutterMat });
    backWin.rotation.y = Math.PI;
    backWin.position.set(0, 2.32, -2.64);
    g.add(backWin);

    // Tapered Stone Chimney + Cap Stone + Smoke
    const chim = new THREE.Mesh(new THREE.BoxGeometry(1.02, 3.15, 1.02), stoneLightMat);
    chim.position.set(2.35, 6.0, -0.95);
    chim.castShadow = true;
    g.add(chim);
    const chimCap = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.26, 1.26), stoneDarkMat);
    chimCap.position.set(2.35, 7.62, -0.95);
    g.add(chimCap);

    // Side Firewood Lean-To Rack + Oak Barrel
    const logRack = new THREE.Group();
    logRack.position.set(-3.75, 0.0, 0.95);
    for (let l = 0; l < 6; l++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.15, 6), darkTimberMat);
      log.rotation.x = Math.PI * 0.5;
      log.position.set((l % 3) * 0.22 - 0.22, 0.2 + Math.floor(l / 3) * 0.22, 0);
      logRack.add(log);
    }
    g.add(logRack);

    const bSide = createBarrel(0.95);
    bSide.position.set(2.85, 0.0, 3.15);
    g.add(bSide);

    scene.add(g);
    addCollider(x, z, 4.4 * scale);

    const worldTip = new THREE.Vector3(2.35, 7.85, -0.95).multiplyScalar(scale);
    worldTip.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    worldTip.add(new THREE.Vector3(x, y, z));
    registerSmokeStack(worldTip.x, worldTip.y, worldTip.z);
  }

  // Place 5 distinct, richly detailed anime cottages framing the expanded Solace Haven square
  buildDetailedAnimeCottage({
    x: cx - 23.5,
    z: cz + 2.8,
    yaw: 1.52,
    roofMat: terracottaRoofMat,
    shutterMat: mossRoofMat,
    flowerHex: 0xf472b6,
    scale: 1.04,
    hasDormer: true,
  });
  buildDetailedAnimeCottage({
    x: cx - 5.2,
    z: cz - 23.8,
    yaw: 0.28,
    roofMat: mossRoofMat,
    shutterMat: terracottaRoofMat,
    flowerHex: 0xfef08a,
    scale: 0.98,
    hasDormer: false,
  });
  buildDetailedAnimeCottage({
    x: cx + 2.6,
    z: cz + 23.2,
    yaw: 3.05,
    roofMat: terracottaRoofMat,
    shutterMat: indigoRoofMat,
    flowerHex: 0x60a5fa,
    scale: 1.02,
    hasDormer: true,
  });
  buildDetailedAnimeCottage({
    x: cx + 17.5,
    z: cz + 19.6,
    yaw: -2.42,
    roofMat: ochreRoofMat,
    shutterMat: mossRoofMat,
    flowerHex: 0xfb7185,
    scale: 0.96,
    hasDormer: false,
  });
  buildDetailedAnimeCottage({
    x: cx + 22.8,
    z: cz - 8.5,
    yaw: -1.12,
    roofMat: mossRoofMat,
    shutterMat: ochreRoofMat,
    flowerHex: 0xf9a8d4,
    scale: 1.0,
    hasDormer: true,
  });

  // =========================================================================
  // 6. UPGRADED OPEN-AIR AETHER BLACKSMITH FORGE
  // =========================================================================
  const forgeX = cx + 21.0;
  const forgeZ = cz + 5.8;
  const forgeY = getTerrainHeight(forgeX, forgeZ);
  const forgeYaw = -1.78;
  const forgeGroup = new THREE.Group();
  forgeGroup.position.set(forgeX, forgeY, forgeZ);
  forgeGroup.rotation.y = forgeYaw;

  const forgeFloor = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.42, 6.4), stoneDarkMat);
  forgeFloor.position.y = 0.21;
  forgeFloor.receiveShadow = true;
  forgeGroup.add(forgeFloor);

  for (const px of [-3.8, 0.0, 3.8]) {
    for (const pz of [-2.8, 2.8]) {
      if (px === 0 && pz > 0) continue; // wide open front bay
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.0, 8), darkTimberMat);
      post.position.set(px, 2.2, pz);
      post.castShadow = true;
      forgeGroup.add(post);
    }
  }

  // Pitched Gable Forge Roof with Exposed Beams
  const fRoofL = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.26, 4.35), indigoRoofMat);
  fRoofL.position.set(0, 4.95, -1.65);
  fRoofL.rotation.x = -0.42;
  fRoofL.castShadow = true;
  const fRoofR = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.26, 4.35), indigoRoofMat);
  fRoofR.position.set(0, 4.95, 1.65);
  fRoofR.rotation.x = 0.42;
  fRoofR.castShadow = true;
  const fRidge = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.3, 0.36), darkTimberMat);
  fRidge.position.set(0, 5.75, 0);
  forgeGroup.add(fRoofL, fRoofR, fRidge);

  // Stone Furnace Hearth + Tall Chimney + Flickering Glowing Ember Bed
  const hearthBase = new THREE.Mesh(new THREE.BoxGeometry(2.95, 1.48, 2.35), stoneLightMat);
  hearthBase.position.set(-2.05, 1.05, -0.95);
  hearthBase.castShadow = true;
  forgeGroup.add(hearthBase);

  const hearthHood = new THREE.Mesh(new THREE.ConeGeometry(1.85, 2.85, 4), stoneDarkMat);
  hearthHood.rotation.y = Math.PI * 0.25;
  hearthHood.position.set(-2.05, 3.7, -0.95);
  forgeGroup.add(hearthHood);

  const hearthStack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 1.1), stoneDarkMat);
  hearthStack.position.set(-2.05, 6.0, -0.95);
  forgeGroup.add(hearthStack);

  const emberBed = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), emberCoreMat);
  emberBed.scale.set(1.25, 0.65, 1.0);
  emberBed.position.set(-2.05, 1.78, -0.68);
  forgeGroup.add(emberBed);

  // Iron Anvil on Iron-Banded Oak Stump
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, 0.78, 10), timberMat);
  stump.position.set(1.05, 0.78, 0.75);
  forgeGroup.add(stump);
  const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.36, 0.48), ironMat);
  anvilBase.position.set(1.05, 1.32, 0.75);
  forgeGroup.add(anvilBase);
  const anvilHorn = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.68, 6), ironMat);
  anvilHorn.rotation.z = -Math.PI * 0.5;
  anvilHorn.position.set(1.72, 1.4, 0.75);
  forgeGroup.add(anvilHorn);

  // Wooden Water Quench Trough beside Anvil
  const trough = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.78, 0.85), timberMat);
  trough.position.set(-0.35, 0.78, 1.55);
  trough.castShadow = true;
  forgeGroup.add(trough);
  const troughWater = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.64), shrineWaterMat);
  troughWater.rotation.x = -Math.PI * 0.5;
  troughWater.position.set(-0.35, 1.18, 1.55);
  forgeGroup.add(troughWater);

  // Gleaming Katana & Shield Weapon Rack
  const rackPostL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.75, 0.14), darkTimberMat);
  rackPostL.position.set(2.95, 1.18, -1.65);
  const rackPostR = rackPostL.clone();
  rackPostR.position.x = 1.15;
  const rackBar = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.1, 0.14), darkTimberMat);
  rackBar.position.set(2.05, 1.78, -1.65);
  forgeGroup.add(rackPostL, rackPostR, rackBar);

  const displayBladeMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    metalness: 0.9,
    roughness: 0.14,
    emissive: 0x0284c7,
    emissiveIntensity: 0.35,
  });
  for (let b = 0; b < 3; b++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.08, 0.05), displayBladeMat);
    blade.position.set(2.05, 1.02 + b * 0.3, -1.56);
    forgeGroup.add(blade);
  }
  const displayShield = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 12), goldMat);
  displayShield.rotation.x = Math.PI * 0.5;
  displayShield.position.set(3.4, 1.35, -0.35);
  forgeGroup.add(displayShield);

  scene.add(forgeGroup);
  addCollider(forgeX, forgeZ, 4.3);

  const forgeTip = new THREE.Vector3(-2.05, 1.95, -0.68)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), forgeYaw)
    .add(new THREE.Vector3(forgeX, forgeY, forgeZ));

  const forgeChimTip = new THREE.Vector3(-2.05, 7.25, -0.95)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), forgeYaw)
    .add(new THREE.Vector3(forgeX, forgeY, forgeZ));
  registerSmokeStack(forgeChimTip.x, forgeChimTip.y, forgeChimTip.z);

  const sparkCount = 32;
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPos = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    sparkPos[i * 3] = forgeTip.x + (rng() - 0.5) * 1.5;
    sparkPos[i * 3 + 1] = forgeTip.y + rng() * 3.6;
    sparkPos[i * 3 + 2] = forgeTip.z + (rng() - 0.5) * 1.5;
  }
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const forgeSparks = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({ color: 0xffa040, size: 0.25, transparent: true, opacity: 0.9 }),
  );
  scene.add(forgeSparks);

  // =========================================================================
  // 7. COMMUNITY WISHING WELL, 2 MARKET STALLS, NOTICE BOARD & GRAND GATE
  // =========================================================================
  // Stone Wishing Well in NE Plaza
  const wellX = cx + 9.2;
  const wellZ = cz - 11.4;
  const wellY = getTerrainHeight(wellX, wellZ);
  const wellGroup = new THREE.Group();
  wellGroup.position.set(wellX, wellY, wellZ);
  wellGroup.rotation.y = 0.4;

  const wellWall = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.28, 0.98, 12), stoneLightMat);
  wellWall.position.y = 0.49;
  wellWall.castShadow = true;
  wellGroup.add(wellWall);
  const wellRim = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.14, 6, 12), stoneDarkMat);
  wellRim.rotation.x = Math.PI * 0.5;
  wellRim.position.y = 0.98;
  wellGroup.add(wellRim);
  const wellWater = new THREE.Mesh(new THREE.CircleGeometry(0.98, 16), shrineWaterMat);
  wellWater.rotation.x = -Math.PI * 0.5;
  wellWater.position.y = 0.72;
  wellGroup.add(wellWater);

  for (const side of [-1, 1]) {
    const wp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.35, 0.16), darkTimberMat);
    wp.position.set(side * 1.02, 1.65, 0);
    wellGroup.add(wp);
  }
  const wellRoofL = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 1.25), terracottaRoofMat);
  wellRoofL.position.set(0, 3.05, -0.45);
  wellRoofL.rotation.x = -0.52;
  const wellRoofR = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 1.25), terracottaRoofMat);
  wellRoofR.position.set(0, 3.05, 0.45);
  wellRoofR.rotation.x = 0.52;
  const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.95, 8), timberMat);
  spool.rotation.z = Math.PI * 0.5;
  spool.position.y = 2.08;
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.34, 8), lightWoodMat);
  bucket.position.set(0, 1.38, 0);
  wellGroup.add(wellRoofL, wellRoofR, spool, bucket);
  scene.add(wellGroup);
  addCollider(wellX, wellZ, 1.45);

  // Market Stall Builder (2 lively striped stalls)
  function buildMarketStall(x: number, z: number, yaw: number, stripeMat: THREE.Material, isPotion: boolean) {
    const sy = getTerrainHeight(x, z);
    const sg = new THREE.Group();
    sg.position.set(x, sy, z);
    sg.rotation.y = yaw;

    const counter = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.08, 1.6), timberMat);
    counter.position.y = 0.54;
    counter.castShadow = true;
    sg.add(counter);
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 1.78), lightWoodMat);
    counterTop.position.y = 1.1;
    sg.add(counterTop);

    for (const sx of [-1.95, 1.95]) {
      for (const sz of [-0.68, 0.68]) {
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, sz < 0 ? 2.85 : 2.55, 6), darkTimberMat);
        sp.position.set(sx, sz < 0 ? 1.42 : 1.28, sz);
        sg.add(sp);
      }
    }
    for (let s = 0; s < 5; s++) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.88, 0.12, 2.35),
        s % 2 === 0 ? stripeMat : roofTrimMat,
      );
      stripe.position.set(-1.76 + s * 0.88, 2.84, 0.08);
      stripe.rotation.x = 0.22;
      stripe.castShadow = true;
      sg.add(stripe);
    }

    if (isPotion) {
      const flaskCols = [0x38bdf8, 0x34d399, 0xf472b6, 0xfef08a, 0xc084fc];
      for (let f = 0; f < 5; f++) {
        const flask = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 8, 8),
          new THREE.MeshBasicMaterial({ color: flaskCols[f] }),
        );
        flask.position.set(-1.4 + f * 0.7, 1.32, (f % 2 === 0 ? 0.16 : -0.14));
        sg.add(flask);
      }
    } else {
      const fruitCols = [0xf59e0b, 0xef4444, 0x4ade80];
      for (let c = 0; c < 3; c++) {
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.34, 0.78), darkTimberMat);
        crate.position.set(-1.2 + c * 1.2, 1.26, 0);
        sg.add(crate);
        const goods = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), toonMat(fruitCols[c]));
        goods.scale.set(1.2, 0.72, 1.0);
        goods.position.set(-1.2 + c * 1.2, 1.5, 0);
        sg.add(goods);
      }
    }
    scene.add(sg);
    addCollider(x, z, 2.1);
  }

  buildMarketStall(cx - 4.2, cz - 14.5, 0.24, terracottaRoofMat, false);
  buildMarketStall(cx + 12.6, cz - 4.5, -1.25, indigoRoofMat, true);

  // Grand Solace Haven Entrance Gate on the NE Sanctuary Boulevard
  const gateX = cx + entryDirX * 24.5;
  const gateZ = cz + entryDirZ * 24.5;
  const gateY = getTerrainHeight(gateX, gateZ);
  const gateYaw = Math.atan2(entryDirX, entryDirZ);

  const gateGroup = new THREE.Group();
  gateGroup.position.set(gateX, gateY, gateZ);
  gateGroup.rotation.y = gateYaw;
  for (const side of [-1, 1]) {
    const colBase = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.85, 0.95), stoneDarkMat);
    colBase.position.set(side * 3.7, 0.42, 0);
    gateGroup.add(colBase);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 5.5, 8), timberMat);
    col.position.set(side * 3.7, 3.15, 0);
    col.castShadow = true;
    gateGroup.add(col);
    const lan = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.56, 8), lanternRedMat);
    lan.position.set(side * 3.05, 4.35, 0);
    gateGroup.add(lan);
  }
  const gateBeam = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.48, 0.64), darkTimberMat);
  gateBeam.position.set(0, 5.55, 0);
  gateBeam.castShadow = true;
  gateGroup.add(gateBeam);

  const gateRoofL = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.2, 1.15), terracottaRoofMat);
  gateRoofL.position.set(0, 5.95, -0.45);
  gateRoofL.rotation.x = -0.35;
  const gateRoofR = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.2, 1.15), terracottaRoofMat);
  gateRoofR.position.set(0, 5.95, 0.45);
  gateRoofR.rotation.x = 0.35;
  const gateRidge = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.24, 0.32), roofTrimMat);
  gateRidge.position.set(0, 6.22, 0);
  gateGroup.add(gateRoofL, gateRoofR, gateRidge);

  const plaque = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.78, 0.18), goldMat);
  plaque.position.set(0, 4.98, 0.32);
  gateGroup.add(plaque);
  scene.add(gateGroup);
  addCollider(gateX - entryDirZ * 3.7, gateZ + entryDirX * 3.7, 0.75);
  addCollider(gateX + entryDirZ * 3.7, gateZ - entryDirX * 3.7, 0.75);

  // Quest Notice Board just inside the Village Gate
  const boardX = cx + entryDirX * 16.5 - entryDirZ * 4.8;
  const boardZ = cz + entryDirZ * 16.5 + entryDirX * 4.8;
  const boardY = getTerrainHeight(boardX, boardZ);
  const boardGroup = new THREE.Group();
  boardGroup.position.set(boardX, boardY, boardZ);
  boardGroup.rotation.y = gateYaw - 0.55;
  for (const sx of [-0.95, 0.95]) {
    const bp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.35, 0.14), darkTimberMat);
    bp.position.set(sx, 1.18, 0);
    boardGroup.add(bp);
  }
  const boardPanel = new THREE.Mesh(new THREE.BoxGeometry(1.95, 1.15, 0.12), timberMat);
  boardPanel.position.y = 1.62;
  boardPanel.castShadow = true;
  boardGroup.add(boardPanel);
  const boardCap = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.14, 0.65), mossRoofMat);
  boardCap.position.y = 2.32;
  boardGroup.add(boardCap);
  for (const [px, py, rot] of [
    [-0.52, 1.72, 0.08],
    [0.05, 1.65, -0.06],
    [0.54, 1.56, 0.12],
  ]) {
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.04), roofTrimMat);
    paper.position.set(px, py, 0.08);
    paper.rotation.z = rot;
    boardGroup.add(paper);
  }
  scene.add(boardGroup);
  addCollider(boardX, boardZ, 0.95);

  // =========================================================================
  // 8. WARM PAPER LANTERN POSTS + FESTIVE OVERHEAD STRING-LANTERN GARLANDS
  // =========================================================================
  const lanternPositions: [number, number][] = [
    // Path from Central Plaza -> Solace Haven
    [-9.0, 14.0],
    [-19.5, 29.0],
    [-31.5, 42.5],
    [-40.5, 55.5],
    // Ringing Solace Haven Expanded Village Square (indices 4..9 linked by garlands!)
    [cx - 11.2, cz - 9.8],
    [cx + 10.6, cz - 9.6],
    [cx + 12.8, cz + 2.8],
    [cx + 9.2, cz + 12.4],
    [cx - 8.6, cz + 12.8],
    [cx - 13.4, cz + 1.8],
    // Outer lanes (Windmill & Forge)
    [cx - 16.5, cz + 15.5],
    [cx + 16.8, cz + 11.5],
  ];

  const lanternOrbs: THREE.Mesh[] = [];
  const lanternTips: THREE.Vector3[] = [];
  for (const [lx, lz] of lanternPositions) {
    const ly = getTerrainHeight(lx, lz);
    const lg = new THREE.Group();
    lg.position.set(lx, ly, lz);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 0.46, 6), stoneDarkMat);
    base.position.y = 0.23;
    lg.add(base);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 3.6, 6), darkTimberMat);
    pole.position.y = 1.9;
    pole.castShadow = true;
    lg.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.09, 0.09), darkTimberMat);
    arm.position.set(0.35, 3.52, 0);
    lg.add(arm);

    const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.22, 6), terracottaRoofMat);
    lanternCap.position.set(0.68, 3.44, 0);
    lg.add(lanternCap);

    const orb = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.19, 0.44, 8), lanternGlowMat);
    orb.position.set(0.68, 3.12, 0);
    lg.add(orb);
    lanternOrbs.push(orb);
    lanternTips.push(new THREE.Vector3(lx, ly + 3.55, lz));

    scene.add(lg);
    addCollider(lx, lz, 0.45);
  }

  // Festive Draped Overhead String-Lantern Garlands across the Plaza!
  const garlandPairs: [number, number][] = [
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 8],
    [8, 9],
    [9, 4],
  ];
  for (const [aIdx, bIdx] of garlandPairs) {
    const pA = lanternTips[aIdx];
    const pB = lanternTips[bIdx];
    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    mid.y -= 1.05;
    const curve = new THREE.QuadraticBezierCurve3(pA, mid, pB);
    const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.035, 5, false), ropeMat);
    scene.add(wire);

    for (let k = 1; k <= 4; k++) {
      const pt = curve.getPoint(k / 5);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 7, 7),
        k % 2 === 0 ? lanternRedMat : lanternGlowMat,
      );
      bulb.scale.set(0.88, 1.25, 0.88);
      bulb.position.set(pt.x, pt.y - 0.18, pt.z);
      scene.add(bulb);
      lanternOrbs.push(bulb);
    }
  }

  // Rustic Stone-and-Timber Village Perimeter Fence framing the outer meadow edge (radius 34.5)
  const fenceSegs = 28;
  for (let i = 0; i < fenceSegs; i++) {
    const a = (i / fenceSegs) * Math.PI * 2;
    const fx = cx + Math.cos(a) * 34.5;
    const fz = cz + Math.sin(a) * 34.5;
    // Leave generous welcoming avenue open toward NE Central Plaza
    if (fx > cx + 7 && fz < cz - 8) continue;

    const fyPost = getTerrainHeight(fx, fz);
    if (i % 4 === 0) {
      const stonePier = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.38, 0.58), stoneMidMat);
      stonePier.position.set(fx, fyPost + 0.68, fz);
      stonePier.castShadow = true;
      scene.add(stonePier);
    } else {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.18, 0.24), timberMat);
      post.position.set(fx, fyPost + 0.58, fz);
      post.castShadow = true;
      scene.add(post);
    }

    const nextA = ((i + 1) / fenceSegs) * Math.PI * 2;
    const nfx = cx + Math.cos(nextA) * 34.5;
    const nfz = cz + Math.sin(nextA) * 34.5;
    if (nfx > cx + 7 && nfz < cz - 8) continue;

    const midX = (fx + nfx) * 0.5;
    const midZ = (fz + nfz) * 0.5;
    const midY = getTerrainHeight(midX, midZ);
    const segLen = Math.hypot(nfx - fx, nfz - fz);
    const segYaw = Math.atan2(nfx - fx, nfz - fz);
    for (const ry of [0.46, 0.86]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, segLen), timberMat);
      rail.position.set(midX, midY + ry, midZ);
      rail.rotation.y = segYaw;
      scene.add(rail);
    }
  }

  // =========================================================================
  // 9. THREE FRIENDLY 3D ARTICULATED ANIME NPC VILLAGERS
  // =========================================================================
  const skinMat = toonMat(0xfcd5b5);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });

  function buildVillagerNPC(opts: {
    id: 'mira' | 'tetsu' | 'hana';
    name: string;
    role: string;
    x: number;
    z: number;
    homeYaw: number;
    robeHex: number;
    accentHex: number;
    hairHex: number;
    prop: 'staff' | 'hammer' | 'lantern';
    getLines: (story: VillageStorySnapshot) => string[];
  }): VillageNPC {
    const y = getTerrainHeight(opts.x, opts.z);
    const root = new THREE.Group();
    root.position.set(opts.x, y, opts.z);
    root.rotation.y = opts.homeYaw;

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const robeMat = toonMat(opts.robeHex);
    const accentMat = toonMat(opts.accentHex);
    const hairMat = toonMat(opts.hairHex);

    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 0.85, 10), robeMat);
    skirt.position.y = 0.44;
    skirt.castShadow = true;
    bodyGroup.add(skirt);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.29, 0.62, 10), robeMat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    bodyGroup.add(torso);

    const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.3, 0.16, 10), accentMat);
    sash.position.y = 0.88;
    bodyGroup.add(sash);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.62, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), skinMat);
    head.castShadow = true;
    headGroup.add(head);

    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat,
    );
    hairCap.position.set(0, 0.03, -0.02);
    headGroup.add(hairCap);

    if (opts.id === 'mira') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), hairMat);
      bun.position.set(0, 0.24, -0.14);
      headGroup.add(bun);
    } else if (opts.id === 'tetsu') {
      const headband = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.035, 6, 16), accentMat);
      headband.rotation.x = Math.PI * 0.5;
      headband.position.y = 0.08;
      headGroup.add(headband);
    } else {
      const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.08), accentMat);
      ribbon.position.set(0.16, 0.2, -0.04);
      ribbon.rotation.z = -0.35;
      headGroup.add(ribbon);
    }

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), eyeMat);
      eye.position.set(side * 0.085, -0.01, 0.215);
      headGroup.add(eye);
    }
    bodyGroup.add(headGroup);

    const makeArm = (side: number) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.31, 1.36, 0);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.56, 8), robeMat);
      sleeve.position.y = -0.26;
      sleeve.castShadow = true;
      arm.add(sleeve);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), skinMat);
      hand.position.y = -0.56;
      arm.add(hand);
      return arm;
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);
    leftArm.rotation.z = 0.1;
    rightArm.rotation.z = -0.1;

    if (opts.prop === 'staff') {
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 1.85, 6), timberMat);
      staff.position.set(0, -0.35, 0.12);
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), healGemMat);
      orb.position.set(0, 0.62, 0.12);
      rightArm.add(staff, orb);
      rightArm.rotation.x = -0.25;
    } else if (opts.prop === 'hammer') {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.65, 6), timberMat);
      handle.position.set(0, -0.56, 0.22);
      handle.rotation.x = Math.PI * 0.45;
      const headMetal = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.34), ironMat);
      headMetal.position.set(0, -0.56, 0.52);
      rightArm.add(handle, headMetal);
      rightArm.rotation.x = -0.4;
    } else {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.25, 4), darkTimberMat);
      cord.position.set(0, -0.68, 0.15);
      const handLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.28, 8), lanternGlowMat);
      handLantern.position.set(0, -0.88, 0.15);
      rightArm.add(cord, handLantern);
      rightArm.rotation.x = -0.55;
    }
    bodyGroup.add(leftArm, rightArm);

    const markerMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
    });
    const markerMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), markerMat);
    markerMesh.scale.set(0.75, 1.25, 0.75);
    markerMesh.position.y = 2.38;
    root.add(markerMesh);

    scene.add(root);
    addCollider(opts.x, opts.z, 0.58);

    return {
      id: opts.id,
      name: opts.name,
      role: opts.role,
      pos: new THREE.Vector3(opts.x, y, opts.z),
      homeYaw: opts.homeYaw,
      yaw: opts.homeYaw,
      group: root,
      bodyGroup,
      headGroup,
      leftArm,
      rightArm,
      markerMesh,
      getLines: opts.getLines,
    };
  }

  const npcs: VillageNPC[] = [
    buildVillagerNPC({
      id: 'mira',
      name: 'Elder Mira',
      role: 'Sanctuary Keeper',
      x: cx - 4.4,
      z: cz - 2.8,
      homeYaw: 0.85,
      robeHex: 0x2d6a5c,
      accentHex: 0xf5c542,
      hairHex: 0xe2e8f0,
      prop: 'staff',
      getLines: (story) => {
        if (story.worldRestored) {
          return [
            'The valley breathes in golden light once more, Kael. You truly restored Aetheris!',
            'Solace Haven will sing of your courage for generations. Rest by our spring whenever you wish.',
          ];
        }
        if (story.sealBroken) {
          return [
            'We saw the Monolith fire its beam across the sky! The Eclipse Barrier has finally shattered.',
            'Vaelor waits atop Eclipse Peak to the northwest. Rest at the Healing Shrine before your final duel.',
          ];
        }
        const count = (story.shards.ember ? 1 : 0) + (story.shards.tide ? 1 : 0);
        if (count === 1) {
          const remaining = story.shards.ember
            ? 'Mizuchi in the Sunken Tide Sanctum'
            : 'Kurogane atop the Crimson Shrine';
          return [
            'One elemental shard already glows at the Central Monolith! The air feels warmer already.',
            `Seek out ${remaining} next. Once both shards return, the Monolith will shatter the Eclipse Seal.`,
          ];
        }
        return [
          'Welcome to Solace Haven, Kael. Our Healing Shrine right beside me will mend your wounds anytime.',
          'The Central Monolith needs the Ember Shard from the north Shrine and the Tide Shard across the southeast lake.',
        ];
      },
    }),
    buildVillagerNPC({
      id: 'tetsu',
      name: 'Master Tetsu',
      role: 'Aether Blacksmith',
      x: cx + 15.2,
      z: cz + 4.8,
      homeYaw: -1.65,
      robeHex: 0x2a3652,
      accentHex: 0xd9483b,
      hairHex: 0x292524,
      prop: 'hammer',
      getLines: (story) => {
        if (story.worldRestored) {
          return [
            'Hah! That Crystal Katana held its edge even against the Eclipse Sovereign himself!',
            'Come back to my forge anytime, Kael — finest blade I ever tempered.',
          ];
        }
        if (story.sealBroken) {
          return [
            'Vaelor fights with twin Eclipse blades and sweeping starlight beams. Keep moving and watch the ground rings!',
            'Time your Dash through his shockwaves, then punish him with your third-hit combo finisher.',
          ];
        }
        return [
          'Your Crystal Aether Blade sings sharp today! Remember to chain three strikes for a golden critical cleave.',
          'Kurogane telegraphs his crimson slams on the stone floor, while Mizuchi traps you with hydro geysers — Dash right through them!',
        ];
      },
    }),
    buildVillagerNPC({
      id: 'hana',
      name: 'Hana',
      role: 'Lantern Maiden',
      x: cx + 5.8,
      z: cz - 13.8,
      homeYaw: 0.55,
      robeHex: 0xc2415c,
      accentHex: 0xfef3c7,
      hairHex: 0x3b2820,
      prop: 'lantern',
      getLines: (story) => {
        if (story.isSunset) {
          return [
            'Doesn’t Solace Haven look magical at sunset? I hung lantern garlands all across the square just for tonight!',
            'Try climbing past the windmill or wandering to the Starlight Ruins in the northeast — the whole valley glows.',
          ];
        }
        if (story.worldRestored) {
          return [
            'Look at the golden fireflies drifting over the Inn and windmill! Even our lanterns shine brighter today.',
            'Thank you for bringing peace back to the valley, Kael!',
          ];
        }
        return [
          'Welcome to Solace Haven! Follow our paper lanterns anytime you get lost in the valley.',
          'Elder Mira tends the emerald Healing Shrine in the center of the square — step up to it whenever your health runs low!',
        ];
      },
    }),
  ];

  // Mark all animated village elements dynamic so static batcher merges everything else safely
  markDynamic(healCrystal);
  markDynamic(healRing);
  markDynamic(shrineHaloGround);
  markDynamic(windmillRotor);
  markDynamic(tavernSignPivot);
  markDynamic(healingMotes);
  markDynamic(emberBed);
  markDynamic(forgeSparks);
  for (let i = 0; i < smokePuffs.length; i++) markDynamic(smokePuffs[i].mesh);
  for (let i = 0; i < lanternOrbs.length; i++) markDynamic(lanternOrbs[i]);
  for (let i = 0; i < npcs.length; i++) markDynamic(npcs[i].group);

  // =========================================================================
  // 10. PER-FRAME VILLAGE AMBIENT ANIMATION UPDATE (Distance-gated for CPU!)
  // =========================================================================
  const update = (dt: number, elapsed: number, playerPos: THREE.Vector3) => {
    const vdx = playerPos.x - cx;
    const vdz = playerPos.z - cz;
    const distSq = vdx * vdx + vdz * vdz;
    // Windmill is tall & visible from afar; keep it turning up to 165m, gate interior particles to 92m
    if (distSq < 165 * 165) {
      windmillRotor.rotation.z = -elapsed * 0.52;
    }
    if (distSq > 92 * 92) return;

    // Animate Healing Shrine crystal & halo
    healCrystal.rotation.y = elapsed * 1.45;
    healCrystal.position.y = 2.6 + Math.sin(elapsed * 2.4) * 0.14;
    healRing.rotation.z = elapsed * 1.6;
    shrineHaloGround.rotation.z = elapsed * 0.35;

    // Gently sway the Inn's wrought-iron tavern sign
    tavernSignPivot.rotation.z = Math.sin(elapsed * 2.1) * 0.085;

    const mAttr = healingMotes.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < mAttr.count; i++) {
      let y = mAttr.getY(i) + dt * 1.05;
      if (y > fy + 5.4) y = fy + 0.65;
      mAttr.setY(i, y);
    }
    mAttr.needsUpdate = true;

    // Flicker Blacksmith Forge ember bed & rise sparks
    const forgePulse = 0.92 + Math.sin(elapsed * 14.0) * 0.1 + Math.cos(elapsed * 23.0) * 0.06;
    emberBed.scale.set(1.25 * forgePulse, 0.65 * forgePulse, 1.0 * forgePulse);

    const sAttr = forgeSparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sAttr.count; i++) {
      let y = sAttr.getY(i) + dt * 1.65;
      if (y > forgeTip.y + 3.8) y = forgeTip.y + 0.1;
      sAttr.setY(i, y);
    }
    sAttr.needsUpdate = true;

    // Gentle cottage & Inn chimney smoke rise & fade
    for (let i = 0; i < smokePuffs.length; i++) {
      const sp = smokePuffs[i];
      const cycle = (elapsed * sp.speed + sp.phase) % 1;
      sp.mesh.position.set(
        sp.baseX + Math.sin(elapsed * 0.9 + i) * 0.55 * cycle,
        sp.baseY + cycle * 4.4,
        sp.baseZ + Math.cos(elapsed * 0.7 + i) * 0.35 * cycle,
      );
      sp.mesh.scale.setScalar(0.55 + cycle * 1.45);
      (sp.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(cycle * Math.PI) * 0.44;
    }

    // Subtle lantern breathing warmth
    const lanScale = 1.0 + Math.sin(elapsed * 3.8) * 0.04;
    for (let i = 0; i < lanternOrbs.length; i++) {
      lanternOrbs[i].scale.setScalar(lanScale);
    }

    // Friendly NPC idle breathing + smooth look-toward-player tracking
    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      const dx = playerPos.x - npc.pos.x;
      const dz = playerPos.z - npc.pos.z;
      const dist = Math.hypot(dx, dz);
      const targetYaw = dist < 11.5 ? Math.atan2(dx, dz) : npc.homeYaw;
      let diff = targetYaw - npc.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      npc.yaw += diff * Math.min(1, dt * 4.5);
      npc.group.rotation.y = npc.yaw;

      npc.bodyGroup.position.y = Math.sin(elapsed * 2.2 + i * 1.7) * 0.025;
      npc.headGroup.rotation.x = Math.sin(elapsed * 1.4 + i) * 0.04;
      npc.markerMesh.position.y = 2.38 + Math.sin(elapsed * 3.2 + i) * 0.09;
      npc.markerMesh.rotation.y = elapsed * 2.2 + i;
    }
  };

  return {
    healingShrinePos,
    npcs,
    update,
  };
}
