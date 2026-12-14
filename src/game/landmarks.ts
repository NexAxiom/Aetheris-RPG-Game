import * as THREE from 'three';
import {
  CONFIG,
  LANDMARK_ZONES,
  createToonMat,
  getTerrainHeight,
} from './constants';
import { markDynamic } from './staticBatch';

export interface LandmarksHandles {
  update: (dt: number, elapsed: number) => void;
}

export function buildValleyLandmarks(
  scene: THREE.Scene,
  toonGradientMap: THREE.DataTexture,
  addCollider: (x: number, z: number, r: number) => void,
  createAnimeTree: (x: number, z: number, scale: number, blossom: boolean) => void,
  rng: () => number,
): LandmarksHandles {
  const toonMat = (hex: number) => createToonMat(hex, toonGradientMap);

  // Shared handcrafted materials
  const mossyStoneMat = toonMat(0x7c8a8c);
  const paleStoneMat = toonMat(0xa5b1bd);
  const darkStoneMat = toonMat(0x5b6673);
  const druidSlateMat = toonMat(0x4b5266);
  const timberMat = toonMat(0x6e4729);
  const darkTimberMat = toonMat(0x472d19);
  const plankMat = toonMat(0x8c5c36);
  const roofMossMat = toonMat(0x3b6e52);
  const redShrineMat = toonMat(0xc43636);
  const canvasMat = toonMat(0xe8dcc4);
  const blanketMat = toonMat(0xc84b52);
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    roughness: 0.24,
    metalness: 0.85,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x333c48,
    roughness: 0.45,
    metalness: 0.72,
  });
  const warmGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdf7a });
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff6b24,
    transparent: true,
    opacity: 0.9,
  });
  const flameInnerMat = new THREE.MeshBasicMaterial({ color: 0xfff099 });
  const cyanRelicMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.85,
    roughness: 0.14,
    metalness: 0.2,
    clearcoat: 1.0,
    flatShading: true,
  });
  const violetRelicMat = new THREE.MeshPhysicalMaterial({
    color: 0xc084fc,
    emissive: 0x7e22ce,
    emissiveIntensity: 0.8,
    roughness: 0.16,
    metalness: 0.22,
    clearcoat: 1.0,
    flatShading: true,
  });
  const emeraldGlowMat = new THREE.MeshBasicMaterial({ color: 0x5eead4 });

  // Animated handles (updated with zero allocations)
  let neRelicMesh: THREE.Mesh | null = null;
  let neRingA: THREE.Mesh | null = null;
  let neRingB: THREE.Mesh | null = null;
  let neRelicBaseY = 0;

  let watchtowerFlag: THREE.Mesh | null = null;
  let campFlameOuter: THREE.Mesh | null = null;
  let campFlameInner: THREE.Mesh | null = null;
  const campSparks: { mesh: THREE.Mesh; phase: number; ox: number; oz: number }[] = [];
  let campBaseY = 0;

  let rowboatGroup: THREE.Group | null = null;
  let rowboatBaseY = CONFIG.LAKE_WATER_Y;

  let druidCrystal: THREE.Mesh | null = null;
  let druidRing: THREE.Mesh | null = null;
  let druidBaseY = 0;

  let wayshrineGem: THREE.Mesh | null = null;
  let wayshrineGemBaseY = 0;

  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const placeBoulder = (x: number, z: number, scale: number, mat = darkStoneMat) => {
    const y = getTerrainHeight(x, z);
    const rock = new THREE.Mesh(rockGeo, mat);
    rock.position.set(x, y + scale * 0.28, z);
    rock.scale.set(scale * 1.25, scale * 0.78, scale * 1.05);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);
    addCollider(x, z, scale * 0.85);
  };

  // =========================================================================
  // 1. NORTH-EAST ANCIENT STARLIGHT RUINS (68, -56)
  // =========================================================================
  {
    const cx = LANDMARK_ZONES.neRuins.x;
    const cz = LANDMARK_ZONES.neRuins.z;
    const fy = getTerrainHeight(cx, cz);

    const ruins = new THREE.Group();
    ruins.position.set(cx, fy, cz);

    // 3-tier weathered stone circular dais
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(10.0, 10.6, 0.45, 24), mossyStoneMat);
    tier1.position.y = 0.14;
    tier1.receiveShadow = true;
    ruins.add(tier1);

    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.6, 0.36, 20), paleStoneMat);
    tier2.position.y = 0.52;
    tier2.receiveShadow = true;
    ruins.add(tier2);

    const floorRune = new THREE.Mesh(
      new THREE.RingGeometry(4.4, 4.78, 36),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      }),
    );
    floorRune.rotation.x = -Math.PI / 2;
    floorRune.position.y = 0.72;
    ruins.add(floorRune);

    // Central altar pedestal & floating Starlight Relic
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.85, 1.35, 8), darkStoneMat);
    ped.position.y = 1.32;
    ped.castShadow = true;
    ped.receiveShadow = true;
    ruins.add(ped);
    addCollider(cx, cz, 1.85);

    const pedTop = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.48, 0.24, 8), paleStoneMat);
    pedTop.position.y = 2.08;
    ruins.add(pedTop);

    neRelicBaseY = fy + 3.85;
    neRelicMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), cyanRelicMat);
    neRelicMesh.scale.set(0.75, 1.45, 0.75);
    neRelicMesh.position.set(cx, neRelicBaseY, cz);
    neRelicMesh.castShadow = true;
    scene.add(neRelicMesh);

    neRingA = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.055, 6, 32), goldMat);
    neRingA.position.set(cx, neRelicBaseY, cz);
    scene.add(neRingA);

    neRingB = new THREE.Mesh(
      new THREE.TorusGeometry(1.88, 0.04, 6, 32),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.78 }),
    );
    neRingB.position.set(cx, neRelicBaseY, cz);
    scene.add(neRingB);

    // 6 Fluted Columns around the outer perimeter (2 intact + lintel arch, 2 broken, 2 braziers)
    const colRadius = 8.4;
    const intactPositions: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.35;
      const px = Math.cos(ang) * colRadius;
      const pz = Math.sin(ang) * colRadius;
      const isIntact = i === 0 || i === 1 || i === 3 || i === 4;
      const colH = isIntact ? 5.6 : i === 2 ? 2.8 : 3.3;

      const baseBlock = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.55, 1.35), darkStoneMat);
      baseBlock.position.set(px, 0.58, pz);
      baseBlock.castShadow = true;
      baseBlock.receiveShadow = true;
      ruins.add(baseBlock);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, colH, 10), paleStoneMat);
      shaft.position.set(px, 0.85 + colH * 0.5, pz);
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      ruins.add(shaft);

      if (isIntact) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.45, 1.35), darkStoneMat);
        cap.position.set(px, 0.85 + colH + 0.18, pz);
        cap.castShadow = true;
        ruins.add(cap);
        intactPositions.push(new THREE.Vector3(px, 0.85 + colH + 0.58, pz));
      } else {
        // Glowing Starlight brazier bowl on broken column stub
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.36, 0.42, 8), darkStoneMat);
        bowl.position.set(px, 0.85 + colH + 0.18, pz);
        const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), cyanRelicMat);
        orb.position.set(px, 0.85 + colH + 0.68, pz);
        ruins.add(bowl, orb);

        // Fallen broken column drum resting beside it
        const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 2.3, 10), mossyStoneMat);
        fallen.position.set(px * 1.24, 0.55, pz * 1.24);
        fallen.rotation.set(Math.PI / 2, ang + 0.4, 0.25);
        fallen.castShadow = true;
        fallen.receiveShadow = true;
        ruins.add(fallen);
      }

      addCollider(cx + px, cz + pz, 0.85);
    }

    // Add stone architrave lintel beams connecting pairs (0-1) and (3-4)
    for (const [idxA, idxB] of [[0, 1], [2, 3]]) {
      const a = intactPositions[idxA];
      const b = intactPositions[idxB];
      if (!a || !b) continue;
      const dist = a.distanceTo(b);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(dist + 1.2, 0.68, 1.15), mossyStoneMat);
      lintel.position.set((a.x + b.x) * 0.5, a.y + 0.12, (a.z + b.z) * 0.5);
      lintel.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      lintel.castShadow = true;
      ruins.add(lintel);
    }

    scene.add(ruins);

    // Frame the NE Ruins highland with untouched original anime trees & mossy boulders
    const neTrees: [number, number, number, boolean][] = [
      [cx - 16, cz - 12, 1.25, false],
      [cx - 5, cz - 18, 1.4, true],
      [cx + 12, cz - 15, 1.3, false],
      [cx + 18, cz - 3, 1.15, false],
      [cx + 14, cz + 13, 1.35, true],
      [cx - 2, cz + 17, 1.1, false],
      [cx - 19, cz + 4, 1.2, false],
    ];
    for (const [tx, tz, sc, bl] of neTrees) {
      createAnimeTree(tx, tz, sc, bl);
    }
    placeBoulder(cx + 12.5, cz - 7.5, 1.5, mossyStoneMat);
    placeBoulder(cx - 12.8, cz + 9.2, 1.3, mossyStoneMat);
    placeBoulder(cx + 6.5, cz + 14.5, 1.15, darkStoneMat);
  }

  // =========================================================================
  // 2. EAST LOOKOUT WATCHTOWER & ADVENTURER'S CAMP (88, 6)
  // =========================================================================
  {
    const cx = LANDMARK_ZONES.eastCamp.x;
    const cz = LANDMARK_ZONES.eastCamp.z;
    const fy = getTerrainHeight(cx, cz);

    // --- 2A. Tall 3D Multi-Tier Timber Watchtower ---
    const towerX = cx + 5.2;
    const towerZ = cz - 3.6;
    const towerY = getTerrainHeight(towerX, towerZ);
    const tower = new THREE.Group();
    tower.position.set(towerX, towerY, towerZ);
    tower.rotation.y = -0.35;

    const halfW = 1.65;
    const towerH = 6.4;
    const postGeo = new THREE.BoxGeometry(0.28, towerH, 0.28);
    const footingGeo = new THREE.BoxGeometry(0.56, 0.55, 0.56);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const foot = new THREE.Mesh(footingGeo, darkStoneMat);
        foot.position.set(sx * halfW, 0.2, sz * halfW);
        foot.castShadow = true;
        tower.add(foot);

        const post = new THREE.Mesh(postGeo, darkTimberMat);
        post.position.set(sx * halfW, towerH * 0.5, sz * halfW);
        post.castShadow = true;
        tower.add(post);
      }
    }

    // Diagonal structural cross-braces on lower tier
    const braceGeo = new THREE.BoxGeometry(0.14, 4.3, 0.14);
    for (const side of [-1, 1]) {
      const b1 = new THREE.Mesh(braceGeo, timberMat);
      b1.position.set(0, 1.85, side * halfW);
      b1.rotation.z = 0.72;
      const b2 = new THREE.Mesh(braceGeo, timberMat);
      b2.position.set(0, 1.85, side * halfW);
      b2.rotation.z = -0.72;
      tower.add(b1, b2);
    }

    // Mid wooden platform & upper lookout floor
    const midDeck = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 3.8), plankMat);
    midDeck.position.y = 3.25;
    midDeck.castShadow = true;
    midDeck.receiveShadow = true;
    tower.add(midDeck);

    const topDeck = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.28, 4.35), plankMat);
    topDeck.position.y = towerH;
    topDeck.castShadow = true;
    topDeck.receiveShadow = true;
    tower.add(topDeck);

    // Lookout wooden railings & upper roof posts
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const upPost = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.55, 0.22), darkTimberMat);
        upPost.position.set(sx * 1.9, towerH + 1.35, sz * 1.9);
        upPost.castShadow = true;
        tower.add(upPost);
      }
    }
    for (const side of [-1, 1]) {
      const railZ = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.14, 0.14), timberMat);
      railZ.position.set(0, towerH + 1.05, side * 1.92);
      const railZLow = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.12, 0.12), timberMat);
      railZLow.position.set(0, towerH + 0.55, side * 1.92);
      const railX = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 3.9), timberMat);
      railX.position.set(side * 1.92, towerH + 1.05, 0);
      const railXLow = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 3.9), timberMat);
      railXLow.position.set(side * 1.92, towerH + 0.55, 0);
      tower.add(railZ, railZLow, railX, railXLow);
    }

    // Slanted wooden ladder leaning against front
    const ladder = new THREE.Group();
    ladder.position.set(0, 0, halfW + 0.65);
    ladder.rotation.x = -0.2;
    for (const sx of [-0.36, 0.36]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 6.6, 0.1), timberMat);
      rail.position.set(sx, 3.25, 0);
      ladder.add(rail);
    }
    for (let r = 0; r < 11; r++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.09), plankMat);
      rung.position.set(0, 0.5 + r * 0.56, 0);
      ladder.add(rung);
    }
    tower.add(ladder);

    // Pitched 4-sided mossy roof & finial flagpole with fluttering crimson pennant
    const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(3.55, 2.35, 4), roofMossMat);
    towerRoof.position.y = towerH + 3.65;
    towerRoof.rotation.y = Math.PI / 4;
    towerRoof.castShadow = true;
    tower.add(towerRoof);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.5, 6), ironMat);
    pole.position.y = towerH + 5.75;
    tower.add(pole);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), goldMat);
    finial.position.y = towerH + 7.05;
    tower.add(finial);

    const flagGeo = new THREE.BoxGeometry(1.65, 0.68, 0.06);
    flagGeo.translate(0.82, 0, 0);
    watchtowerFlag = new THREE.Mesh(flagGeo, redShrineMat);
    watchtowerFlag.position.set(0.04, towerH + 6.55, 0);
    tower.add(watchtowerFlag);

    // Warm hanging lookout lantern
    const lanternGlass = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.32), warmGlowMat);
    lanternGlass.position.set(0, towerH + 2.05, 1.85);
    tower.add(lanternGlass);

    scene.add(tower);
    addCollider(towerX, towerZ, 2.5);

    // --- 2B. Cozy Stone-Ringed Campfire, Cauldron Tripod & Log Seats ---
    const fireX = cx - 2.6;
    const fireZ = cz + 2.2;
    campBaseY = getTerrainHeight(fireX, fireZ);
    const campGroup = new THREE.Group();
    campGroup.position.set(fireX, campBaseY, fireZ);

    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const st = new THREE.Mesh(rockGeo, darkStoneMat);
      st.position.set(Math.cos(a) * 1.15, 0.18, Math.sin(a) * 1.15);
      st.scale.set(0.32, 0.22, 0.28);
      st.rotation.y = a;
      campGroup.add(st);
    }

    const charMat = toonMat(0x2f241e);
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.55, 7), charMat);
      log.position.y = 0.22;
      log.rotation.z = Math.PI / 2 - 0.18;
      log.rotation.y = (i / 3) * Math.PI;
      campGroup.add(log);
    }

    const emberBed = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.14, 10),
      new THREE.MeshBasicMaterial({ color: 0xea580c }),
    );
    emberBed.position.y = 0.08;
    campGroup.add(emberBed);

    campFlameOuter = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.15, 6), flameOuterMat);
    campFlameOuter.position.y = 0.68;
    campFlameInner = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.72, 6), flameInnerMat);
    campFlameInner.position.y = 0.52;
    campGroup.add(campFlameOuter, campFlameInner);

    // Cooking tripod & hanging iron cauldron
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const poleLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.35, 6), darkTimberMat);
      poleLeg.position.set(Math.cos(a) * 0.62, 1.02, Math.sin(a) * 0.62);
      poleLeg.rotation.z = Math.cos(a) * 0.38;
      poleLeg.rotation.x = -Math.sin(a) * 0.38;
      campGroup.add(poleLeg);
    }
    const cauldron = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), ironMat);
    cauldron.scale.set(1.0, 0.82, 1.0);
    cauldron.position.y = 1.18;
    campGroup.add(cauldron);

    // Rising ember sparks
    const sparkGeo = new THREE.OctahedronGeometry(0.065, 0);
    for (let i = 0; i < 8; i++) {
      const sm = new THREE.Mesh(sparkGeo, flameInnerMat);
      const ox = (rng() - 0.5) * 0.6;
      const oz = (rng() - 0.5) * 0.6;
      sm.position.set(fireX + ox, campBaseY + 0.8 + i * 0.3, fireZ + oz);
      scene.add(sm);
      campSparks.push({ mesh: sm, phase: rng() * Math.PI * 2, ox, oz });
    }

    // 3 Log seats facing the campfire
    for (const [ang, dist] of [[0.6, 2.7], [2.7, 2.8], [4.5, 2.7]]) {
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 2.1, 8), timberMat);
      seat.position.set(Math.cos(ang) * dist, 0.3, Math.sin(ang) * dist);
      seat.rotation.z = Math.PI / 2;
      seat.rotation.y = -ang + Math.PI / 2;
      seat.castShadow = true;
      seat.receiveShadow = true;
      campGroup.add(seat);
    }

    scene.add(campGroup);
    addCollider(fireX, fireZ, 1.25);

    // --- 2C. Handcrafted A-Frame Canvas Adventurer's Tent + Cargo Crates ---
    const tentX = cx - 7.8;
    const tentZ = cz - 2.4;
    const tentY = getTerrainHeight(tentX, tentZ);
    const tent = new THREE.Group();
    tent.position.set(tentX, tentY, tentZ);
    tent.rotation.y = 0.85;

    const tentShape = new THREE.Shape();
    tentShape.moveTo(-1.85, 0);
    tentShape.lineTo(1.85, 0);
    tentShape.lineTo(0, 2.35);
    tentShape.closePath();

    const tentGeo = new THREE.ExtrudeGeometry(tentShape, { depth: 3.6, bevelEnabled: false });
    tentGeo.center();
    const tentBody = new THREE.Mesh(tentGeo, canvasMat);
    tentBody.position.y = 1.18;
    tentBody.castShadow = true;
    tentBody.receiveShadow = true;
    tent.add(tentBody);

    // Dark interior recessed entrance triangle
    const entryMat = toonMat(0x2d2420);
    const entryMesh = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.8, 3), entryMat);
    entryMesh.position.set(0, 0.9, 1.81);
    entryMesh.scale.set(1.0, 1.0, 0.08);
    tent.add(entryMesh);

    const ridgePole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 4.1, 6), darkTimberMat);
    ridgePole.rotation.x = Math.PI / 2;
    ridgePole.position.y = 2.36;
    tent.add(ridgePole);

    // Stacked supply crates & oak barrel beside tent
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.95), plankMat);
    crate1.position.set(2.45, 0.48, 0.6);
    crate1.rotation.y = 0.2;
    crate1.castShadow = true;
    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), timberMat);
    crate2.position.set(2.5, 1.32, 0.55);
    crate2.rotation.y = -0.35;
    crate2.castShadow = true;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 1.02, 10), timberMat);
    barrel.position.set(2.3, 0.51, -0.55);
    barrel.castShadow = true;
    tent.add(crate1, crate2, barrel);

    scene.add(tent);
    addCollider(tentX, tentZ, 2.3);

    // Surround East Camp with lush untouched trees & rocks
    const campTrees: [number, number, number, boolean][] = [
      [cx + 14, cz - 11, 1.35, false],
      [cx + 15, cz + 4, 1.2, false],
      [cx + 9, cz + 14, 1.25, false],
      [cx - 6, cz + 15, 1.15, true],
      [cx - 15, cz + 7, 1.3, false],
      [cx - 14, cz - 11, 1.25, false],
      [cx + 2, cz - 16, 1.3, false],
    ];
    for (const [tx, tz, sc, bl] of campTrees) {
      createAnimeTree(tx, tz, sc, bl);
    }
    placeBoulder(cx + 11.5, cz + 8.5, 1.35);
    placeBoulder(cx - 11.5, cz - 7.8, 1.2);
  }

  // =========================================================================
  // 3. CRYSTAL LAKE EAST FISHERMAN'S PIER & MOORED ROWBOAT (55.5 -> 45.5, 20)
  // =========================================================================
  {
    const pierStartX = 55.2;
    const pierStartZ = 19.6;
    const pierLen = 9.8;
    const deckY = CONFIG.LAKE_WATER_Y + 0.62;

    const pier = new THREE.Group();
    pier.position.set(pierStartX, deckY, pierStartZ);

    // Side stringer beams extending West (-X) into Crystal Lake
    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(pierLen, 0.2, 0.22), darkTimberMat);
      beam.position.set(-pierLen * 0.5, -0.14, side * 1.15);
      pier.add(beam);
    }

    // 22 weathered wooden deck planks
    const plankCount = 22;
    const pGeo = new THREE.BoxGeometry(0.38, 0.12, 2.65);
    for (let i = 0; i < plankCount; i++) {
      const px = -i * (pierLen / plankCount) - 0.2;
      const p = new THREE.Mesh(pGeo, i % 3 === 0 ? timberMat : plankMat);
      p.position.set(px, 0, (rng() - 0.5) * 0.06);
      p.castShadow = true;
      p.receiveShadow = true;
      pier.add(p);
    }

    // Pilings & mooring bollards
    const pilingGeo = new THREE.CylinderGeometry(0.16, 0.19, 4.4, 8);
    for (let i = 0; i <= 4; i++) {
      const px = -i * (pierLen / 4);
      for (const side of [-1, 1]) {
        const piling = new THREE.Mesh(pilingGeo, darkTimberMat);
        piling.position.set(px, -1.55, side * 1.24);
        piling.castShadow = true;
        pier.add(piling);
      }
    }

    // Warm pier lantern post at the lake end
    const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.4, 6), darkTimberMat);
    lPost.position.set(-pierLen + 0.35, 1.2, 1.22);
    const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.65), darkTimberMat);
    lArm.position.set(-pierLen + 0.35, 2.3, 0.96);
    const lGlow = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38, 0.28), warmGlowMat);
    lGlow.position.set(-pierLen + 0.35, 2.02, 0.72);
    const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 4), ironMat);
    lCap.position.set(-pierLen + 0.35, 2.28, 0.72);
    lCap.rotation.y = Math.PI / 4;
    pier.add(lPost, lArm, lGlow, lCap);

    // Bait crate & propped fishing rod
    const baitCrate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.68, 0.7), plankMat);
    baitCrate.position.set(-pierLen + 1.3, 0.38, -0.78);
    baitCrate.rotation.y = 0.25;
    baitCrate.castShadow = true;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.04, 3.2, 5), timberMat);
    rod.position.set(-pierLen + 0.6, 1.2, -1.1);
    rod.rotation.z = 0.72;
    rod.rotation.x = -0.18;
    pier.add(baitCrate, rod);

    scene.add(pier);

    // Moored 3D wooden rowboat floating gently beside the pier
    rowboatBaseY = CONFIG.LAKE_WATER_Y + 0.08;
    rowboatGroup = new THREE.Group();
    rowboatGroup.position.set(pierStartX - pierLen + 2.4, rowboatBaseY, pierStartZ - 2.65);
    rowboatGroup.rotation.y = 0.32;

    const hullOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.56, 3.4, 8, 1, false, 0, Math.PI), plankMat);
    hullOuter.rotation.z = Math.PI / 2;
    hullOuter.rotation.x = Math.PI;
    hullOuter.scale.set(1.0, 1.0, 0.78);
    hullOuter.position.y = 0.34;
    hullOuter.castShadow = true;
    rowboatGroup.add(hullOuter);

    // Pointed bow & stern caps + bench thwarts + pair of oars
    const bowCone = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.05, 6), timberMat);
    bowCone.rotation.z = -Math.PI / 2;
    bowCone.scale.set(0.65, 1.0, 0.92);
    bowCone.position.set(2.15, 0.22, 0);
    const sternCone = bowCone.clone();
    sternCone.rotation.z = Math.PI / 2;
    sternCone.position.set(-2.15, 0.22, 0);
    rowboatGroup.add(bowCone, sternCone);

    for (const bx of [-0.65, 0.55]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 1.24), darkTimberMat);
      bench.position.set(bx, 0.32, 0);
      rowboatGroup.add(bench);
    }
    const oar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 2.45, 6), plankMat);
    oar.rotation.z = Math.PI / 2;
    oar.rotation.y = 0.18;
    oar.position.set(0.05, 0.4, 0.32);
    rowboatGroup.add(oar);

    scene.add(rowboatGroup);
  }

  // =========================================================================
  // 4. SOUTH-CENTRAL SAKURA WAYSHRINE & PICNIC GLADE (16, 88)
  // =========================================================================
  {
    const cx = LANDMARK_ZONES.southGlade.x;
    const cz = LANDMARK_ZONES.southGlade.z;
    const fy = getTerrainHeight(cx, cz);

    const glade = new THREE.Group();
    glade.position.set(cx, fy, cz);

    // Paved mossy stepping-stone terrace
    const terrace = new THREE.Mesh(new THREE.CylinderGeometry(6.6, 7.2, 0.32, 20), paleStoneMat);
    terrace.position.y = 0.1;
    terrace.receiveShadow = true;
    glade.add(terrace);

    // Vermilion Wayside Torii Gate at the northern edge of the glade
    const torii = new THREE.Group();
    torii.position.set(0, 0, -5.8);
    const tColGeo = new THREE.CylinderGeometry(0.24, 0.3, 4.6, 8);
    for (const sx of [-2.1, 2.1]) {
      const col = new THREE.Mesh(tColGeo, redShrineMat);
      col.position.set(sx, 2.3, 0);
      col.castShadow = true;
      const shoe = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.55, 8), darkStoneMat);
      shoe.position.set(sx, 0.28, 0);
      torii.add(col, shoe);
      addCollider(cx + sx, cz - 5.8, 0.5);
    }
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.42, 0.55), redShrineMat);
    topBar.position.set(0, 4.55, 0);
    topBar.castShadow = true;
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.18, 0.65), darkStoneMat);
    topCap.position.set(0, 4.82, 0);
    const subBar = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.28, 0.38), redShrineMat);
    subBar.position.set(0, 3.72, 0);
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.85, 0.16), goldMat);
    plaque.position.set(0, 4.15, 0);
    torii.add(topBar, topCap, subBar, plaque);
    glade.add(torii);

    // Carved Stone Forest Wayshrine & Floating Emerald Spirit Gem
    const shrinePed = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.72, 2.2), darkStoneMat);
    shrinePed.position.set(0, 0.56, 2.4);
    shrinePed.castShadow = true;
    shrinePed.receiveShadow = true;
    glade.add(shrinePed);
    addCollider(cx, cz + 2.4, 1.65);

    const shrineBody = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.75, 1.5), paleStoneMat);
    shrineBody.position.set(0, 1.78, 2.4);
    shrineBody.castShadow = true;
    const shrineRoof = new THREE.Mesh(new THREE.ConeGeometry(1.95, 1.15, 4), darkStoneMat);
    shrineRoof.position.set(0, 3.18, 2.4);
    shrineRoof.rotation.y = Math.PI / 4;
    shrineRoof.castShadow = true;
    glade.add(shrineBody, shrineRoof);

    wayshrineGemBaseY = fy + 2.15;
    wayshrineGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), emeraldGlowMat);
    wayshrineGem.position.set(cx, wayshrineGemBaseY, cz + 1.48);
    scene.add(wayshrineGem);

    // 2 Stone Toro Lanterns flanking the shrine
    for (const sx of [-2.85, 2.85]) {
      const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.52, 0.45, 6), darkStoneMat);
      lBase.position.set(sx, 0.42, 1.6);
      const lStem = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.1, 6), paleStoneMat);
      lStem.position.set(sx, 1.18, 1.6);
      const lBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), warmGlowMat);
      lBox.position.set(sx, 1.92, 1.6);
      const lTop = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.44, 6), darkStoneMat);
      lTop.position.set(sx, 2.34, 1.6);
      glade.add(lBase, lStem, lBox, lTop);
      addCollider(cx + sx, cz + 1.6, 0.55);
    }

    // 2 Resting Timber Benches + Picnic Rug & Basket
    for (const [bx, bz, ry] of [[-4.8, -0.6, Math.PI * 0.45], [4.8, -0.6, -Math.PI * 0.45]]) {
      const bench = new THREE.Group();
      bench.position.set(bx, 0.22, bz);
      bench.rotation.y = ry;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 0.65), plankMat);
      seat.position.y = 0.46;
      seat.castShadow = true;
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.42, 0.1), timberMat);
      back.position.set(0, 0.84, -0.26);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.48, 0.55), darkTimberMat);
      legL.position.set(-0.85, 0.24, 0);
      const legR = legL.clone();
      legR.position.x = 0.85;
      bench.add(seat, back, legL, legR);
      glade.add(bench);
    }

    // Woven picnic blanket + basket on the sunlit eastern lawn
    const rug = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.04, 2.4), blanketMat);
    rug.position.set(7.6, 0.05, 4.2);
    rug.rotation.y = 0.28;
    const basket = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.48, 0.52), plankMat);
    basket.position.set(7.3, 0.3, 4.0);
    basket.rotation.y = 0.4;
    basket.castShadow = true;
    glade.add(rug, basket);

    scene.add(glade);

    // Gorgeous Sakura Blossom Grove surrounding the entire South-Central Meadow!
    const sakuraGrove: [number, number, number, boolean][] = [
      [cx - 12.5, cz - 8.5, 1.35, true],
      [cx + 12.0, cz - 9.0, 1.4, true],
      [cx + 15.5, cz + 2.5, 1.3, true],
      [cx + 11.5, cz + 12.5, 1.45, true],
      [cx + 1.0, cz + 14.5, 1.5, true],
      [cx - 10.5, cz + 12.0, 1.3, true],
      [cx - 16.0, cz + 3.0, 1.25, true],
      [cx - 22.0, cz - 14.0, 1.15, false],
      [cx + 22.0, cz - 14.0, 1.2, false],
    ];
    for (const [tx, tz, sc, bl] of sakuraGrove) {
      createAnimeTree(tx, tz, sc, bl);
    }
    placeBoulder(cx - 10.5, cz + 6.5, 1.1, mossyStoneMat);
    placeBoulder(cx + 11.2, cz - 3.0, 1.2, mossyStoneMat);
  }

  // =========================================================================
  // 5. FAR-WEST ANCIENT STANDING STONES CIRCLE (-96, 8)
  // =========================================================================
  {
    const cx = LANDMARK_ZONES.westStones.x;
    const cz = LANDMARK_ZONES.westStones.z;
    const fy = getTerrainHeight(cx, cz);

    const circle = new THREE.Group();
    circle.position.set(cx, fy, cz);

    // Central carved druid altar slab & floating Leyline Prism
    const altarSlab = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.0, 0.58, 8), druidSlateMat);
    altarSlab.position.y = 0.25;
    altarSlab.castShadow = true;
    altarSlab.receiveShadow = true;
    circle.add(altarSlab);
    addCollider(cx, cz, 2.3);

    druidRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.65, 36),
      new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.52,
      }),
    );
    druidRing.rotation.x = -Math.PI / 2;
    druidRing.position.y = 0.14;
    circle.add(druidRing);

    druidBaseY = fy + 2.45;
    druidCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), violetRelicMat);
    druidCrystal.scale.set(0.7, 1.55, 0.7);
    druidCrystal.position.set(cx, druidBaseY, cz);
    druidCrystal.castShadow = true;
    scene.add(druidCrystal);

    // 7 Towering Carved Standing Monolith Stones with Glowing Violet Rune Strips
    const stoneCount = 7;
    const ringR = 9.0;
    const runeStripMat = new THREE.MeshBasicMaterial({ color: 0xd8b4fe });
    for (let i = 0; i < stoneCount; i++) {
      const ang = (i / stoneCount) * Math.PI * 2;
      const sx = Math.cos(ang) * ringR;
      const sz = Math.sin(ang) * ringR;
      const h = 4.6 + (i % 3) * 1.05;

      const monolith = new THREE.Group();
      monolith.position.set(sx, 0, sz);
      monolith.rotation.y = -ang + Math.PI * 0.5;
      monolith.rotation.x = (i % 2 === 0 ? 1 : -1) * 0.08;

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.92, h, 5), druidSlateMat);
      body.position.y = h * 0.48;
      body.castShadow = true;
      body.receiveShadow = true;
      monolith.add(body);

      // Glowing vertical rune strip facing inward toward the altar
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, h * 0.52, 0.12), runeStripMat);
      strip.position.set(0, h * 0.52, 0.68);
      monolith.add(strip);

      circle.add(monolith);
      addCollider(cx + sx, cz + sz, 1.0);
    }

    scene.add(circle);

    // Surround Western Standing Stones with lush original forest trees & mossy boulders
    const westTrees: [number, number, number, boolean][] = [
      [cx - 15, cz - 10, 1.4, false],
      [cx - 4, cz - 17, 1.25, false],
      [cx + 12, cz - 14, 1.3, false],
      [cx + 17, cz - 2, 1.15, false],
      [cx + 13, cz + 13, 1.35, true],
      [cx - 3, cz + 17, 1.25, false],
      [cx - 16, cz + 11, 1.4, false],
      [cx - 21, cz - 1, 1.3, false],
    ];
    for (const [tx, tz, sc, bl] of westTrees) {
      createAnimeTree(tx, tz, sc, bl);
    }
    placeBoulder(cx - 12.5, cz - 3.5, 1.65, druidSlateMat);
    placeBoulder(cx + 11.8, cz + 7.5, 1.4, druidSlateMat);
    placeBoulder(cx + 4.5, cz - 13.8, 1.2, druidSlateMat);
  }

  // =========================================================================
  // 6. HANDCRAFTED ROADSIDE SIGNPOSTS & LANTERN MILESTONES ALONG VALLEY PATHS
  // =========================================================================
  const placeSignpost = (x: number, z: number, yaw: number) => {
    const y = getTerrainHeight(x, z);
    const sign = new THREE.Group();
    sign.position.set(x, y, z);
    sign.rotation.y = yaw;

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.7, 6), darkTimberMat);
    post.position.y = 1.35;
    post.castShadow = true;
    const arm1 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.28, 0.08), plankMat);
    arm1.position.set(0.48, 2.15, 0);
    arm1.castShadow = true;
    const arm2 = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.26, 0.08), plankMat);
    arm2.position.set(-0.42, 1.75, 0);
    arm2.rotation.y = 0.45;
    const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.24), warmGlowMat);
    lantern.position.set(0, 2.75, 0);
    sign.add(post, arm1, arm2, lantern);

    scene.add(sign);
    addCollider(x, z, 0.32);
  };

  placeSignpost(11.5, -10.2, 0.65);
  placeSignpost(-13.8, 13.5, -0.72);
  placeSignpost(56.5, 29.8, 0.35);
  placeSignpost(2.8, 34.5, -0.2);

  // Mark animated landmark elements dynamic so static masonry/timber merges cleanly
  markDynamic(neRelicMesh);
  markDynamic(neRingA);
  markDynamic(neRingB);
  markDynamic(watchtowerFlag);
  markDynamic(campFlameOuter);
  markDynamic(campFlameInner);
  for (let i = 0; i < campSparks.length; i++) markDynamic(campSparks[i].mesh);
  markDynamic(rowboatGroup);
  markDynamic(druidCrystal);
  markDynamic(druidRing);
  markDynamic(wayshrineGem);

  // =========================================================================
  // PER-FRAME ZERO-GC ANIMATION UPDATE
  // =========================================================================
  function update(dt: number, elapsed: number) {
    if (neRelicMesh && neRingA && neRingB) {
      neRelicMesh.position.y = neRelicBaseY + Math.sin(elapsed * 1.9) * 0.26;
      neRelicMesh.rotation.y += dt * 0.9;
      neRingA.position.y = neRelicMesh.position.y;
      neRingA.rotation.x = elapsed * 0.75;
      neRingA.rotation.y = elapsed * 0.55;
      neRingB.position.y = neRelicMesh.position.y;
      neRingB.rotation.x = -elapsed * 0.52;
      neRingB.rotation.z = elapsed * 0.68;
    }

    if (watchtowerFlag) {
      watchtowerFlag.rotation.y = Math.sin(elapsed * 3.8) * 0.24 + Math.cos(elapsed * 2.1) * 0.1;
    }

    if (campFlameOuter && campFlameInner) {
      const f = 0.88 + Math.sin(elapsed * 13.5) * 0.14 + Math.cos(elapsed * 9.2) * 0.08;
      campFlameOuter.scale.set(0.95 + Math.sin(elapsed * 11) * 0.08, f, 0.95);
      campFlameInner.scale.set(0.9, 0.85 + Math.cos(elapsed * 15) * 0.16, 0.9);
      for (let i = 0; i < campSparks.length; i++) {
        const sp = campSparks[i];
        const cycle = ((elapsed * 0.75 + sp.phase) % 1.0);
        sp.mesh.position.y = campBaseY + 0.65 + cycle * 2.4;
        sp.mesh.scale.setScalar(1.0 - cycle * 0.75);
      }
    }

    if (rowboatGroup) {
      rowboatGroup.position.y = rowboatBaseY + Math.sin(elapsed * 1.75) * 0.065;
      rowboatGroup.rotation.z = Math.sin(elapsed * 1.45) * 0.055;
      rowboatGroup.rotation.x = Math.cos(elapsed * 1.2) * 0.035;
    }

    if (druidCrystal && druidRing) {
      druidCrystal.position.y = druidBaseY + Math.sin(elapsed * 1.65 + 1.0) * 0.22;
      druidCrystal.rotation.y -= dt * 0.75;
      druidRing.rotation.z = elapsed * 0.28;
    }

    if (wayshrineGem) {
      wayshrineGem.position.y = wayshrineGemBaseY + Math.sin(elapsed * 2.2) * 0.14;
      wayshrineGem.rotation.y += dt * 1.15;
    }
  }

  return { update };
}
