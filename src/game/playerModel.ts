import * as THREE from 'three';
import { createToonMat } from './constants';

export interface PlayerRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftForearm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftShin: THREE.Group;
  rightShin: THREE.Group;
  swordGroup: THREE.Group;
  scarfSegments: THREE.Object3D[];
  coatTails: THREE.Object3D[];
  contactShadow: THREE.Mesh;
}

export function buildAnimeCharacter(
  scene: THREE.Scene,
  toonGradientMap: THREE.DataTexture,
  startPos: THREE.Vector3,
): PlayerRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Anatomical hierarchy:
  // bodyGroup -> pelvisGroup (y = 0.80: hips, belt, scabbard, coat tails, legs)
  //           -> torsoGroup (y = +0.04 inside pelvis = 0.84 world: ribcage, coat, shoulders, head, arms, scarf)
  // Separating pelvis from torso lets the waist & shoulders coil and whip during slashes while boots stay grounded!
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.y = 0.80;
  bodyGroup.add(pelvisGroup);

  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.04;
  pelvisGroup.add(torsoGroup);

  // Palette: Cel-shaded anime swordsman + crisp metallic accents that catch RoomEnvironment
  const skinMat = createToonMat(0xf8d5bc, toonGradientMap);
  const hairMat = createToonMat(0x1f2b48, toonGradientMap);
  const hairHighlightMat = createToonMat(0x2f436e, toonGradientMap);
  const innerTunicMat = createToonMat(0xe8f1fc, toonGradientMap);
  const coatMat = createToonMat(0x2255cc, toonGradientMap);
  const coatDarkMat = createToonMat(0x162b5c, toonGradientMap);
  const pantsMat = createToonMat(0x1c2538, toonGradientMap);
  const leatherMat = createToonMat(0x4b2f1d, toonGradientMap);
  const bootMat = createToonMat(0x3a2417, toonGradientMap);
  const scarfMat = createToonMat(0xdc224c, toonGradientMap);
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf5be36,
    metalness: 0.78,
    roughness: 0.24,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xe2eaf5,
    metalness: 0.85,
    roughness: 0.18,
  });
  const aetherGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const aetherCoreMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd });

  // =========================================================================
  // 1. SCULPTED TORSO & LAYERED ADVENTURER COAT (inside torsoGroup, local y = -0.02 -> 0.60)
  // =========================================================================
  const torsoPoints = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.18, 0.02),
    new THREE.Vector2(0.195, 0.14), // slim waist
    new THREE.Vector2(0.245, 0.36), // athletic ribcage/chest
    new THREE.Vector2(0.255, 0.50), // upper chest
    new THREE.Vector2(0.17, 0.59),  // shoulder taper
    new THREE.Vector2(0.085, 0.61), // collar base
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPoints, 12);
  const torso = new THREE.Mesh(torsoGeo, innerTunicMat);
  torso.position.y = -0.02;
  torso.scale.set(1.06, 1.0, 0.76);
  torso.castShadow = true;
  torsoGroup.add(torso);

  // Open Adventurer Jacket Panels (Left, Right, and Sculpted Back Mantle)
  const backCoatGeo = new THREE.CylinderGeometry(0.255, 0.23, 0.58, 10, 1, true, Math.PI * 0.55, Math.PI * 0.9);
  const backCoat = new THREE.Mesh(backCoatGeo, coatMat);
  backCoat.position.set(0, 0.29, -0.02);
  backCoat.scale.set(1.08, 1.0, 0.84);
  backCoat.material.side = THREE.DoubleSide;
  backCoat.castShadow = true;
  torsoGroup.add(backCoat);

  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.54, 0.16), coatMat);
    lapel.position.set(side * 0.135, 0.28, 0.075);
    lapel.rotation.y = side * 0.22;
    lapel.rotation.z = side * 0.05;
    lapel.castShadow = true;
    torsoGroup.add(lapel);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.52, 0.03), goldMat);
    trim.position.set(side * 0.068, 0.28, 0.155);
    trim.rotation.z = side * 0.04;
    torsoGroup.add(trim);

    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      coatDarkMat,
    );
    pauldron.position.set(side * 0.275, 0.51, 0.0);
    pauldron.rotation.z = -side * 0.45;
    pauldron.scale.set(1.15, 0.85, 1.15);
    pauldron.castShadow = true;
    torsoGroup.add(pauldron);

    const pauldronRim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.016, 6, 14), goldMat);
    pauldronRim.position.set(side * 0.275, 0.49, 0.0);
    pauldronRim.rotation.x = Math.PI * 0.5;
    pauldronRim.rotation.y = side * 0.42;
    torsoGroup.add(pauldronRim);
  }

  // Diagonal Leather Chest Strap (Baldric) + Glowing Aether Brooch
  const baldric = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.035), leatherMat);
  baldric.position.set(0, 0.31, 0.175);
  baldric.rotation.z = 0.68;
  torsoGroup.add(baldric);

  const broochBezel = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), goldMat);
  broochBezel.position.set(0, 0.40, 0.195);
  broochBezel.scale.set(1.0, 1.2, 0.45);
  torsoGroup.add(broochBezel);

  const broochGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), aetherGlowMat);
  broochGem.position.set(0, 0.40, 0.212);
  broochGem.scale.set(0.9, 1.15, 0.45);
  torsoGroup.add(broochGem);

  // =========================================================================
  // 2. PELVIS, LEATHER BELT, HIP SCABBARD & FLOWING COAT TAILS (inside pelvisGroup)
  // =========================================================================
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.19, 0.18, 10), pantsMat);
  pelvis.position.y = 0.0;
  pelvis.scale.set(1.06, 1.0, 0.82);
  pelvis.castShadow = true;
  pelvisGroup.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.222, 0.226, 0.085, 12), leatherMat);
  belt.position.y = 0.055;
  belt.scale.set(1.08, 1.0, 0.85);
  pelvisGroup.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.05), goldMat);
  buckle.position.set(0, 0.055, 0.195);
  pelvisGroup.add(buckle);

  const buckleGem = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.056), aetherGlowMat);
  buckleGem.position.set(0, 0.055, 0.198);
  pelvisGroup.add(buckleGem);

  const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.11), leatherMat);
  pouch.position.set(0.23, 0.02, -0.02);
  pelvisGroup.add(pouch);

  // Katana Scabbard (Saya) strapped stylishly at left hip
  const scabbard = new THREE.Group();
  scabbard.position.set(-0.24, 0.02, -0.05);
  scabbard.rotation.set(-0.55, 0.18, 0.22);
  const sayaBody = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 1.08, 8), coatDarkMat);
  sayaBody.position.y = -0.35;
  const sayaCap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 8), goldMat);
  sayaCap.position.y = 0.18;
  const sayaTip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.016, 0.09, 8), goldMat);
  sayaTip.position.y = -0.9;
  scabbard.add(sayaBody, sayaCap, sayaTip);
  pelvisGroup.add(scabbard);

  // Flowing Split Coat Tails (3 hinged panels attached to pelvis)
  const coatTails: THREE.Object3D[] = [];

  const backTailPivot = new THREE.Group();
  backTailPivot.position.set(0, 0.04, -0.175);
  const backTailMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.035), coatMat);
  backTailMesh.position.set(0, -0.22, -0.02);
  backTailMesh.rotation.x = 0.18;
  backTailMesh.castShadow = true;
  const backTailTrim = new THREE.Mesh(new THREE.BoxGeometry(0.325, 0.04, 0.042), goldMat);
  backTailTrim.position.set(0, -0.42, -0.055);
  backTailTrim.rotation.x = 0.18;
  backTailPivot.add(backTailMesh, backTailTrim);
  pelvisGroup.add(backTailPivot);
  coatTails.push(backTailPivot);

  for (const side of [-1, 1]) {
    const sideTailPivot = new THREE.Group();
    sideTailPivot.position.set(side * 0.21, 0.04, -0.02);
    const sideTail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.38, 0.22), coatDarkMat);
    sideTail.position.set(side * 0.02, -0.19, 0);
    sideTail.rotation.z = side * 0.14;
    sideTail.castShadow = true;
    const sideTrim = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.225), goldMat);
    sideTrim.position.set(side * 0.045, -0.365, 0);
    sideTrim.rotation.z = side * 0.14;
    sideTailPivot.add(sideTail, sideTrim);
    pelvisGroup.add(sideTailPivot);
    coatTails.push(sideTailPivot);
  }

  // =========================================================================
  // 3. SCULPTED ANIME HEAD, EXPRESSIVE EYES & LAYERED SPIKY HAIR (inside torsoGroup)
  // =========================================================================
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.085, 0.13, 10), skinMat);
  neck.position.y = 0.60;
  torsoGroup.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.78, 0.01);

  const headPoints = [
    new THREE.Vector2(0.005, -0.22),
    new THREE.Vector2(0.11, -0.195),
    new THREE.Vector2(0.19, -0.11),
    new THREE.Vector2(0.225, 0.0),
    new THREE.Vector2(0.225, 0.11),
    new THREE.Vector2(0.175, 0.205),
    new THREE.Vector2(0.005, 0.245),
  ];
  const headGeo = new THREE.LatheGeometry(headPoints, 16);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.scale.set(0.98, 1.0, 1.02);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), skinMat);
    ear.position.set(side * 0.215, -0.02, -0.01);
    ear.scale.set(0.55, 1.15, 0.85);
    headGroup.add(ear);
  }

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.045, 4), skinMat);
  nose.position.set(0, -0.045, 0.225);
  nose.rotation.x = Math.PI * 0.45;
  headGroup.add(nose);

  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.009, 0.01),
    new THREE.MeshBasicMaterial({ color: 0xb97b68 }),
  );
  mouth.position.set(0, -0.115, 0.205);
  headGroup.add(mouth);

  const scleraMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lashMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
  const irisMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9 });
  const irisDeepMat = new THREE.MeshBasicMaterial({ color: 0x1e3a8a });
  const browMat = new THREE.MeshBasicMaterial({ color: 0x1f2b48 });

  for (const side of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.078, -0.012, 0.206);
    eyeGroup.rotation.y = side * 0.22;

    const sclera = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.064, 0.012), scleraMat);
    const upperLash = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.016, 0.016), lashMat);
    upperLash.position.set(0, 0.032, 0.004);
    upperLash.rotation.z = -side * 0.08;

    const iris = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.052, 0.014), irisMat);
    iris.position.set(-side * 0.004, -0.002, 0.003);

    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.028, 0.015), irisDeepMat);
    pupil.position.set(-side * 0.004, 0.004, 0.005);

    const sparkleTop = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.016), scleraMat);
    sparkleTop.position.set(side * 0.009, 0.013, 0.007);

    const sparkleBot = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.009, 0.016), scleraMat);
    sparkleBot.position.set(-side * 0.01, -0.014, 0.007);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.011, 0.012), browMat);
    brow.position.set(0, 0.066, 0.002);
    brow.rotation.z = -side * 0.14;

    eyeGroup.add(sclera, upperLash, iris, pupil, sparkleTop, sparkleBot, brow);
    headGroup.add(eyeGroup);
  }

  // Layered Sculpted Anime Hair
  const hairGroup = new THREE.Group();
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.252, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.64),
    hairMat,
  );
  hairCrown.position.set(0, 0.025, -0.015);
  hairCrown.scale.set(1.03, 1.05, 1.08);
  hairCrown.castShadow = true;
  hairGroup.add(hairCrown);

  const hairBackBase = new THREE.Mesh(new THREE.SphereGeometry(0.245, 12, 10), hairMat);
  hairBackBase.position.set(0, 0.01, -0.065);
  hairBackBase.scale.set(1.04, 0.98, 0.96);
  hairBackBase.castShadow = true;
  hairGroup.add(hairBackBase);

  const lockGeo = new THREE.ConeGeometry(0.068, 0.28, 5);
  lockGeo.translate(0, -0.12, 0);

  const frontBangs: [number, number, number, number, number, number, number][] = [
    [-0.125, 0.14, 0.185, 0.35, 0.25, -0.35, 0.95],
    [-0.055, 0.165, 0.21, 0.22, 0.1, -0.18, 1.05],
    [0.018, 0.17, 0.215, 0.25, -0.05, 0.12, 1.0],
    [0.088, 0.155, 0.20, 0.3, -0.2, 0.28, 0.96],
    [0.145, 0.125, 0.165, 0.36, -0.35, 0.42, 0.88],
  ];
  frontBangs.forEach(([x, y, z, rx, ry, rz, s], idx) => {
    const bang = new THREE.Mesh(lockGeo, idx % 2 === 1 ? hairHighlightMat : hairMat);
    bang.position.set(x, y, z);
    bang.rotation.set(rx, ry, rz);
    bang.scale.set(s * 0.85, s * 0.92, s * 0.55);
    hairGroup.add(bang);
  });

  for (const side of [-1, 1]) {
    const sideLock = new THREE.Mesh(lockGeo, hairMat);
    sideLock.position.set(side * 0.195, 0.075, 0.105);
    sideLock.rotation.set(0.12, side * 0.15, side * 0.22);
    sideLock.scale.set(0.72, 1.12, 0.65);
    hairGroup.add(sideLock);
  }

  const backSpikes: [number, number, number, number, number, number, number][] = [
    [0.0, 0.06, -0.23, -0.45, 0, 0, 1.32],
    [-0.12, 0.07, -0.20, -0.42, -0.25, -0.28, 1.22],
    [0.12, 0.07, -0.20, -0.42, 0.25, 0.28, 1.22],
    [-0.21, 0.06, -0.11, -0.28, -0.5, -0.48, 1.08],
    [0.21, 0.06, -0.11, -0.28, 0.5, 0.48, 1.08],
    [-0.08, 0.17, -0.18, -0.78, -0.2, -0.22, 1.15],
    [0.08, 0.17, -0.18, -0.78, 0.2, 0.22, 1.15],
    [0.0, 0.22, -0.12, -1.02, 0, 0.08, 1.18],
  ];
  backSpikes.forEach(([x, y, z, rx, ry, rz, s], idx) => {
    const sp = new THREE.Mesh(lockGeo, idx % 3 === 0 ? hairHighlightMat : hairMat);
    sp.position.set(x, y, z);
    sp.rotation.set(rx, ry, rz);
    sp.scale.set(s * 1.15, s * 1.2, s * 0.9);
    sp.castShadow = true;
    hairGroup.add(sp);
  });

  const ahoge = new THREE.Mesh(lockGeo, hairHighlightMat);
  ahoge.position.set(0.02, 0.255, 0.02);
  ahoge.rotation.set(-1.35, 0.2, -0.35);
  ahoge.scale.set(0.55, 0.85, 0.5);
  hairGroup.add(ahoge);

  headGroup.add(hairGroup);
  torsoGroup.add(headGroup);

  // =========================================================================
  // 4. ARTICULATED ARMS, FOREARM GAUNTLETS & CRYSTAL AETHER KATANA (inside torsoGroup)
  // =========================================================================
  function makeArm(side: number): { arm: THREE.Group; forearm: THREE.Group } {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(side * 0.30, 0.50, 0.0);

    const upperSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.26, 8), innerTunicMat);
    upperSleeve.position.y = -0.13;
    upperSleeve.castShadow = true;
    shoulderPivot.add(upperSleeve);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), innerTunicMat);
    elbowJoint.position.y = -0.26;
    shoulderPivot.add(elbowJoint);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.y = -0.26;

    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.052, 0.23, 8), coatDarkMat);
    bracer.position.y = -0.115;
    bracer.castShadow = true;
    forearmPivot.add(bracer);

    const cuffGold = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.066, 0.032, 8), goldMat);
    cuffGold.position.y = -0.025;
    forearmPivot.add(cuffGold);

    const wristGold = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.054, 0.026, 8), goldMat);
    wristGold.position.y = -0.215;
    forearmPivot.add(wristGold);

    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.095, 0.09), leatherMat);
    hand.position.set(0, -0.265, 0.01);
    forearmPivot.add(hand);

    shoulderPivot.add(forearmPivot);
    return { arm: shoulderPivot, forearm: forearmPivot };
  }

  const leftArmRig = makeArm(-1);
  const rightArmRig = makeArm(1);
  torsoGroup.add(leftArmRig.arm, rightArmRig.arm);

  // Detailed Crystal Aether Katana held in Right Hand (articulated wrist pivot!)
  const sword = new THREE.Group();
  sword.position.set(0, -0.275, 0.065);
  sword.rotation.set(Math.PI * 0.44, 0, 0);

  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.30, 8), coatDarkMat);
  const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.04, 8), goldMat);
  pommel.position.y = -0.16;

  const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.026, 8), goldMat);
  tsuba.position.y = 0.155;
  tsuba.scale.set(1.1, 1.0, 0.78);

  const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.065, 0.032), aetherGlowMat);
  habaki.position.y = 0.20;

  const bladeLower = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.68, 0.018), steelMat);
  bladeLower.position.set(0, 0.56, 0.0);
  bladeLower.castShadow = true;

  const bladeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.54, 0.015), steelMat);
  bladeUpper.position.set(-0.012, 1.15, 0.0);
  bladeUpper.rotation.z = 0.05;
  bladeUpper.castShadow = true;

  const bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.18, 4), aetherCoreMat);
  bladeTip.position.set(-0.032, 1.50, 0.0);
  bladeTip.rotation.z = 0.09;
  bladeTip.scale.set(1.0, 1.0, 0.45);

  const edgeLower = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.69, 0.024), aetherGlowMat);
  edgeLower.position.set(0.026, 0.56, 0);

  const edgeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.55, 0.022), aetherCoreMat);
  edgeUpper.position.set(0.014, 1.15, 0);
  edgeUpper.rotation.z = 0.05;

  sword.add(hilt, pommel, tsuba, habaki, bladeLower, bladeUpper, bladeTip, edgeLower, edgeUpper);
  rightArmRig.forearm.add(sword);

  // =========================================================================
  // 5. ARTICULATED LEGS, KNEE GUARDS & CUFFED BOOTS (inside pelvisGroup, grounded flush at y = 0)
  // =========================================================================
  function makeLeg(side: number): { leg: THREE.Group; shin: THREE.Group } {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(side * 0.125, -0.02, 0.0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.082, 0.36, 9), pantsMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    hipPivot.add(thigh);

    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.091, 0.04, 9), leatherMat);
    strap.position.y = -0.22;
    hipPivot.add(strap);

    const shinPivot = new THREE.Group();
    shinPivot.position.y = -0.36;

    const kneeGuard = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), coatDarkMat);
    kneeGuard.position.set(0, -0.01, 0.045);
    kneeGuard.scale.set(0.95, 1.0, 0.65);
    shinPivot.add(kneeGuard);

    const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.076, 0.08, 9), leatherMat);
    bootCuff.position.y = -0.07;
    shinPivot.add(bootCuff);

    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.064, 0.24, 9), bootMat);
    bootShaft.position.y = -0.22;
    bootShaft.castShadow = true;
    shinPivot.add(bootShaft);

    const ankleBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.032, 0.045), goldMat);
    ankleBuckle.position.set(side * 0.065, -0.28, 0.01);
    shinPivot.add(ankleBuckle);

    const footUpper = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.095, 0.22), bootMat);
    footUpper.position.set(0, -0.355, 0.04);
    footUpper.castShadow = true;
    shinPivot.add(footUpper);

    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 6), bootMat);
    toeCap.position.set(0, -0.365, 0.145);
    toeCap.scale.set(0.98, 0.68, 0.95);
    shinPivot.add(toeCap);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.032, 0.26), pantsMat);
    sole.position.set(0, -0.404, 0.052);
    shinPivot.add(sole);

    hipPivot.add(shinPivot);
    return { leg: hipPivot, shin: shinPivot };
  }

  const leftLegRig = makeLeg(-1);
  const rightLegRig = makeLeg(1);
  pelvisGroup.add(leftLegRig.leg, rightLegRig.leg);

  // =========================================================================
  // 6. SCULPTED FLOWING CRIMSON SCARF (inside torsoGroup)
  // =========================================================================
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.062, 8, 16), scarfMat);
  collarRing.rotation.x = Math.PI * 0.5;
  collarRing.position.set(0, 0.56, 0.01);
  collarRing.scale.set(1.12, 0.96, 1.0);
  collarRing.castShadow = true;
  torsoGroup.add(collarRing);

  const scarfKnot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), scarfMat);
  scarfKnot.position.set(0, 0.54, -0.175);
  torsoGroup.add(scarfKnot);

  const scarfSegments: THREE.Object3D[] = [];
  let parentObj: THREE.Object3D = torsoGroup;
  for (let i = 0; i < 5; i++) {
    const segPivot = new THREE.Group();
    segPivot.position.set(0, i === 0 ? 0.53 : 0, i === 0 ? -0.19 : -0.195);
    const width = 0.17 - i * 0.016;
    const segMesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.032, 0.21), scarfMat);
    segMesh.position.set(0, 0, -0.095);
    segMesh.castShadow = true;
    segPivot.add(segMesh);

    if (i === 4) {
      const tipStripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.004, 0.036, 0.045), goldMat);
      tipStripe.position.set(0, 0, -0.165);
      segPivot.add(tipStripe);
    }

    parentObj.add(segPivot);
    scarfSegments.push(segPivot);
    parentObj = segPivot;
  }

  // =========================================================================
  // 7. SOFT RADIAL CONTACT SHADOW
  // =========================================================================
  const shadowGeo = new THREE.CircleGeometry(0.58, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const contactShadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  scene.add(contactShadow);

  root.position.copy(startPos);
  scene.add(root);

  return {
    group: root,
    bodyGroup,
    pelvisGroup,
    torsoGroup,
    headGroup,
    leftArm: leftArmRig.arm,
    rightArm: rightArmRig.arm,
    leftForearm: leftArmRig.forearm,
    rightForearm: rightArmRig.forearm,
    leftLeg: leftLegRig.leg,
    rightLeg: rightLegRig.leg,
    leftShin: leftLegRig.shin,
    rightShin: rightLegRig.shin,
    swordGroup: sword,
    scarfSegments,
    coatTails,
    contactShadow,
  };
}
