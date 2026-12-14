import { clamp, lerp } from './constants';
import { PlayerRig } from './playerModel';

export type AttackKind = 'combo' | 'skill';

export interface PlayerAnimInput {
  dt: number;
  elapsed: number;
  animTime: number;
  speedNorm: number; // 0 (idle) -> 1 (full sprint)
  isSprinting: boolean;
  onGround: boolean;
  velY: number;
  dashTimer: number;
  dashDuration: number;
  landTimer: number;
  landStrength: number;
  attackTimer: number;
  attackDuration: number;
  comboStep: number;
  comboWindow: number;
  attackKind: AttackKind;
  inCombat: boolean;
  dead?: boolean;
  deathTime?: number;
}

interface PoseTarget {
  bodyY: number;
  bodyPitch: number;
  bodyRoll: number;
  pelvisX: number;
  pelvisY: number;
  pelvisZ: number;
  torsoX: number;
  torsoY: number;
  torsoZ: number;
  headX: number;
  headY: number;
  headZ: number;
  lArmX: number;
  lArmY: number;
  lArmZ: number;
  lForeX: number;
  lForeY: number;
  rArmX: number;
  rArmY: number;
  rArmZ: number;
  rForeX: number;
  rForeY: number;
  lLegX: number;
  lLegZ: number;
  lShinX: number;
  rLegX: number;
  rLegZ: number;
  rShinX: number;
  swordX: number;
  swordY: number;
  swordZ: number;
}

const DEFAULT_SWORD_X = Math.PI * 0.44;

function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function easeOutExpo(t: number): number {
  const c = clamp(t, 0, 1);
  return c >= 1 ? 1 : 1 - Math.pow(2, -9 * c);
}

function easeOutCubic(t: number): number {
  const c = 1 - clamp(t, 0, 1);
  return 1 - c * c * c;
}

function easeInOutQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

/**
 * Reusable zero-GC procedural anime swordsman animator.
 * Separates pelvis & torso articulation, blends smoothly across all locomotion states,
 * and drives 3-phase (anticipation -> explosive snap -> follow-through) katana combos & skills.
 */
export function createPlayerAnimator() {
  const target: PoseTarget = {
    bodyY: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    pelvisX: 0,
    pelvisY: 0,
    pelvisZ: 0,
    torsoX: 0,
    torsoY: 0,
    torsoZ: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    lArmX: 0,
    lArmY: 0,
    lArmZ: 0,
    lForeX: 0,
    lForeY: 0,
    rArmX: 0,
    rArmY: 0,
    rArmZ: 0,
    rForeX: 0,
    rForeY: 0,
    lLegX: 0,
    lLegZ: 0,
    lShinX: 0,
    rLegX: 0,
    rLegZ: 0,
    rShinX: 0,
    swordX: DEFAULT_SWORD_X,
    swordY: 0,
    swordZ: 0,
  };

  function resetTarget() {
    target.bodyY = 0;
    target.bodyPitch = 0;
    target.bodyRoll = 0;
    target.pelvisX = 0;
    target.pelvisY = 0;
    target.pelvisZ = 0;
    target.torsoX = 0;
    target.torsoY = 0;
    target.torsoZ = 0;
    target.headX = 0;
    target.headY = 0;
    target.headZ = 0;
    target.lArmX = 0;
    target.lArmY = 0;
    target.lArmZ = -0.09;
    target.lForeX = -0.22;
    target.lForeY = 0;
    target.rArmX = 0.12;
    target.rArmY = 0;
    target.rArmZ = 0.09;
    target.rForeX = -0.24;
    target.rForeY = 0;
    target.lLegX = 0;
    target.lLegZ = 0;
    target.lShinX = 0;
    target.rLegX = 0;
    target.rLegZ = 0;
    target.rShinX = 0;
    target.swordX = DEFAULT_SWORD_X;
    target.swordY = 0;
    target.swordZ = 0;
  }

  function update(rig: PlayerRig, p: PlayerAnimInput) {
    const { dt, elapsed, animTime, speedNorm, onGround, velY, dashTimer, attackTimer } = p;
    resetTarget();

    // Smooth blend factor determines joint responsiveness (faster during attacks/dash for crisp anime snap)
    let blendRate = 15.0;
    let scarfBoost = speedNorm;

    // =========================================================================
    // 0. WEIGHTED 3-PHASE PLAYER DEATH COLLAPSE (Stagger -> Kneel -> Fall)
    // =========================================================================
    if (p.dead) {
      const dtDeath = Math.max(0, p.deathTime ?? 0);
      scarfBoost = 0.0;

      if (dtDeath < 0.36) {
        // Phase 1: Fatal blow recoil & chest stagger
        const k = easeOutCubic(dtDeath / 0.36);
        blendRate = 22.0;

        target.bodyY = lerp(0, -0.08, k);
        target.pelvisX = lerp(0, -0.10, k);
        target.pelvisY = lerp(0, -0.16, k);
        target.pelvisZ = lerp(0, 0.06, k);

        target.torsoX = lerp(0, -0.34, k);
        target.torsoY = lerp(0, -0.22, k);
        target.torsoZ = lerp(0, 0.10, k);

        target.headX = lerp(0, -0.44, k);
        target.headY = lerp(0, 0.14, k);
        target.headZ = lerp(0, 0.12, k);

        target.lLegX = lerp(0, -0.24, k);
        target.lLegZ = -0.08 * k;
        target.lShinX = lerp(0.12, 0.42, k);
        target.rLegX = lerp(0, 0.22, k);
        target.rLegZ = 0.08 * k;
        target.rShinX = lerp(0.12, 0.36, k);

        // Left arm recoils inward toward chest; right arm & katana stagger wide
        target.lArmX = lerp(0, -0.92, k);
        target.lArmZ = lerp(-0.1, 0.36, k);
        target.lForeX = lerp(-0.24, -1.28, k);

        target.rArmX = lerp(0.14, 0.36, k);
        target.rArmZ = lerp(0.12, 0.56, k);
        target.rForeX = lerp(-0.26, -0.48, k);
        target.swordX = lerp(DEFAULT_SWORD_X, 1.84, k);
        target.swordZ = lerp(0, 0.26, k);
      } else if (dtDeath < 0.98) {
        // Phase 2: Strength drains -> heavy drop onto both knees
        const k = easeInOutQuad((dtDeath - 0.36) / 0.62);
        blendRate = 12.5;

        target.bodyY = lerp(-0.08, -0.44, k);
        target.pelvisX = lerp(-0.10, 0.14, k);
        target.pelvisY = lerp(-0.16, -0.08, k);
        target.pelvisZ = lerp(0.06, -0.06, k);

        target.torsoX = lerp(-0.34, 0.44, k);
        target.torsoY = lerp(-0.22, -0.14, k);
        target.torsoZ = lerp(0.10, -0.08, k);

        target.headX = lerp(-0.44, 0.56, k);
        target.headY = lerp(0.14, -0.06, k);
        target.headZ = lerp(0.12, -0.10, k);

        target.lLegX = lerp(-0.24, -0.94, k);
        target.lLegZ = -0.10;
        target.lShinX = lerp(0.42, 1.44, k);
        target.rLegX = lerp(0.22, 0.34, k);
        target.rLegZ = 0.10;
        target.rShinX = lerp(0.36, 1.32, k);

        // Left arm hangs limp; right hand briefly braces sword tip downward
        target.lArmX = lerp(-0.92, 0.24, k);
        target.lArmZ = lerp(0.36, -0.18, k);
        target.lForeX = lerp(-1.28, -0.44, k);

        target.rArmX = lerp(0.36, -0.32, k);
        target.rArmZ = lerp(0.56, 0.24, k);
        target.rForeX = lerp(-0.48, -0.34, k);
        target.swordX = lerp(1.84, 2.02, k);
        target.swordZ = lerp(0.26, 0.14, k);
      } else {
        // Phase 3: Final collapse onto the ground & stillness
        const k = easeOutCubic((dtDeath - 0.98) / 0.62);
        const impactSettle =
          dtDeath > 1.35 && dtDeath < 1.72
            ? Math.sin(((dtDeath - 1.35) / 0.37) * Math.PI) * 0.032
            : 0;
        blendRate = 9.5;

        // Pelvis pivot sits at y=0.80 -> bodyY=-0.58 rests Kael cleanly on the earth at y~0.22
        target.bodyY = lerp(-0.44, -0.58, k) + impactSettle;
        target.pelvisX = lerp(0.14, 0.32, k);
        target.pelvisY = lerp(-0.08, -0.24, k);
        target.pelvisZ = lerp(-0.06, -1.34, k);

        target.torsoX = lerp(0.44, 0.18, k);
        target.torsoY = lerp(-0.14, -0.06, k);
        target.torsoZ = lerp(-0.08, -0.14, k);

        target.headX = lerp(0.56, 0.24, k);
        target.headY = lerp(-0.06, 0.18, k);
        target.headZ = lerp(-0.10, -0.18, k);

        target.lLegX = lerp(-0.94, -0.34, k);
        target.lLegZ = -0.08;
        target.lShinX = lerp(1.44, 0.62, k);
        target.rLegX = lerp(0.34, 0.24, k);
        target.rLegZ = 0.14;
        target.rShinX = lerp(1.32, 0.42, k);

        target.lArmX = lerp(0.24, -0.54, k);
        target.lArmZ = lerp(-0.18, -0.38, k);
        target.lForeX = lerp(-0.44, -0.42, k);

        target.rArmX = lerp(-0.32, -0.36, k);
        target.rArmZ = lerp(0.24, 0.46, k);
        target.rForeX = lerp(-0.34, -0.58, k);
        target.swordX = lerp(2.02, 1.62, k);
        target.swordZ = lerp(0.14, 0.32, k);
      }
    } else if (dashTimer > 0) {
      // Realistic 3-phase athletic dodge-dash:
      // Phase 1: Explosive coiled push-off -> Phase 2: Dynamic bounding stride -> Phase 3: Grounded foot-plant brake
      scarfBoost = 1.5;
      const dashProg = clamp(1 - dashTimer / Math.max(0.01, p.dashDuration), 0, 1);

      if (dashProg < 0.28) {
        // Phase 1: Deep coiled launch & rear-leg explosive push-off
        const k = easeOutCubic(dashProg / 0.28);
        blendRate = 36.0;

        target.bodyY = lerp(-0.04, -0.22, k);
        target.bodyPitch = lerp(0.0, 0.14, k);
        target.pelvisX = lerp(0.08, 0.20, k);
        target.pelvisY = lerp(0.0, -0.30, k);
        target.pelvisZ = lerp(0.0, -0.06, k);

        target.torsoX = lerp(0.16, 0.44, k);
        target.torsoY = lerp(0.08, 0.38, k);
        target.torsoZ = lerp(0.0, 0.08, k);
        target.headX = lerp(-0.12, -0.42, k);
        target.headY = lerp(0.0, -0.14, k);

        // Front knee drives explosively forward while back leg extends straight pushing off ground
        target.lLegX = lerp(-0.25, -1.06, k);
        target.lShinX = lerp(0.35, 1.18, k);
        target.rLegX = lerp(0.25, 1.04, k);
        target.rShinX = lerp(0.35, 0.22, k);

        // Off-hand drives forward across chest; katana whips cleanly behind right hip
        target.lArmX = lerp(-0.35, -0.92, k);
        target.lArmZ = lerp(-0.12, -0.16, k);
        target.lForeX = lerp(-0.45, -1.08, k);

        target.rArmX = lerp(0.35, 0.96, k);
        target.rArmZ = lerp(0.16, 0.28, k);
        target.rForeX = lerp(-0.36, -0.28, k);
        target.swordX = lerp(1.65, 2.08, k);
        target.swordZ = lerp(0.10, 0.20, k);
      } else if (dashProg < 0.72) {
        // Phase 2: Dynamic mid-dash bounding stride (legs actively scissor through momentum!)
        const k = easeInOutQuad((dashProg - 0.28) / 0.44);
        const arcLift = Math.sin(k * Math.PI) * 0.11;
        blendRate = 28.0;

        target.bodyY = lerp(-0.22, -0.10, k) + arcLift;
        target.bodyPitch = lerp(0.14, 0.08, k);
        target.pelvisX = lerp(0.20, 0.14, k);
        target.pelvisY = lerp(-0.30, 0.22, k);
        target.pelvisZ = lerp(-0.06, 0.05, k);

        target.torsoX = lerp(0.44, 0.34, k);
        target.torsoY = lerp(0.38, -0.14, k);
        target.torsoZ = lerp(0.08, -0.06, k);
        target.headX = lerp(-0.42, -0.28, k);
        target.headY = lerp(-0.14, 0.08, k);

        // Front leg reaches smoothly forward to catch landing while back leg folds up & swings through
        target.lLegX = lerp(-1.06, -0.58, k);
        target.lShinX = lerp(1.18, 0.44, k);
        target.rLegX = lerp(1.04, 0.32, k);
        target.rShinX = lerp(0.22, 1.18, k);

        // Natural athletic arm counter-pump during the bound
        target.lArmX = lerp(-0.92, 0.34, k);
        target.lArmZ = lerp(-0.16, -0.24, k);
        target.lForeX = lerp(-1.08, -0.78, k);

        target.rArmX = lerp(0.96, 0.68, k);
        target.rArmZ = lerp(0.28, 0.24, k);
        target.rForeX = lerp(-0.28, -0.44, k);
        target.swordX = lerp(2.08, 1.94, k);
        target.swordZ = lerp(0.20, 0.14, k);
      } else {
        // Phase 3: Grounded front-foot plant & weight absorption braking into stance/run
        const k = easeOutCubic((dashProg - 0.72) / 0.28);
        const plantDip = Math.sin(k * Math.PI) * 0.09;
        blendRate = 24.0;

        target.bodyY = lerp(-0.10, -0.06, k) - plantDip;
        target.bodyPitch = lerp(0.08, 0.0, k);
        target.pelvisX = lerp(0.14, 0.08, k);
        target.pelvisY = lerp(0.22, 0.06, k);
        target.pelvisZ = lerp(0.05, 0.0, k);

        target.torsoX = lerp(0.34, 0.18, k);
        target.torsoY = lerp(-0.14, 0.08, k);
        target.torsoZ = lerp(-0.06, 0.0, k);
        target.headX = lerp(-0.28, -0.14, k);
        target.headY = lerp(0.08, -0.04, k);

        // Front knee absorbs landing weight while trailing leg cycles forward cleanly
        target.lLegX = lerp(-0.58, -0.26, k);
        target.lShinX = lerp(0.44, 0.78, k) - k * 0.32;
        target.rLegX = lerp(0.32, -0.18, k);
        target.rShinX = lerp(1.18, 0.38, k);

        target.lArmX = lerp(0.34, -0.36, k);
        target.lArmZ = lerp(-0.24, -0.16, k);
        target.lForeX = lerp(-0.78, -0.72, k);

        target.rArmX = lerp(0.68, 0.42, k);
        target.rArmZ = lerp(0.24, 0.18, k);
        target.rForeX = lerp(-0.44, -0.50, k);
        target.swordX = lerp(1.94, 1.66, k);
        target.swordZ = lerp(0.14, 0.08, k);
      }
    } else if (!onGround) {
      // Jump Rise -> Apex -> Descent transitions based on vertical velocity
      blendRate = 14.0;
      scarfBoost = 1.1;
      const fallBlend = smoothstep01((-velY + 3.5) / 14.0); // 0 = rising, 1 = falling fast

      target.torsoX = lerp(-0.08, 0.22, fallBlend);
      target.torsoY = 0.14;
      target.headX = lerp(-0.12, 0.08, fallBlend);

      // Rising: tucked knee drive; Falling: legs reach down ready for touchdown
      target.lLegX = lerp(-0.82, -0.38, fallBlend);
      target.lShinX = lerp(1.08, 0.42, fallBlend);
      target.rLegX = lerp(0.36, 0.14, fallBlend);
      target.rShinX = lerp(0.45, 0.28, fallBlend);

      // Balanced mid-air arms & trailing katana
      target.lArmX = lerp(-1.15, -0.65, fallBlend);
      target.lArmZ = lerp(-0.22, -0.48, fallBlend);
      target.lForeX = lerp(-0.55, -0.35, fallBlend);

      target.rArmX = lerp(0.42, -0.25, fallBlend);
      target.rArmZ = lerp(0.32, 0.52, fallBlend);
      target.rForeX = -0.42;
      target.swordX = lerp(1.85, 1.52, fallBlend);
    } else if (speedNorm > 0.04) {
      // Distinct 3-Tier Gait: Normal Walk -> Medium Combat Run -> Full-Speed Anime Sprint
      blendRate = 19.0;
      const runBlend = smoothstep01((speedNorm - 0.30) / 0.24); // 0 = calm walk, 1 = medium combat run
      const sprintBlend = smoothstep01((speedNorm - 0.72) / 0.24); // 0 = medium run, 1 = full-speed sprint
      const stride = Math.sin(animTime);
      const strideCos = Math.cos(animTime);

      // Dynamic double-step vertical bounce (calm walk -> lively running spring -> low athletic sprint)
      const doubleBounce = Math.abs(stride);
      const bounceAmp = lerp(lerp(0.042, 0.088, runBlend), 0.095, sprintBlend);
      const strideDrop = lerp(lerp(0.02, 0.07, runBlend), 0.105, sprintBlend);
      target.bodyY = doubleBounce * bounceAmp - strideDrop;

      // Athletic forward lean + hip-shoulder counter-rotation
      target.pelvisX = lerp(lerp(0.03, 0.09, runBlend), 0.13, sprintBlend);
      target.pelvisY = -stride * lerp(lerp(0.11, 0.19, runBlend), 0.23, sprintBlend);
      target.pelvisZ = stride * lerp(lerp(0.02, 0.042, runBlend), 0.05, sprintBlend);

      target.torsoX =
        lerp(lerp(0.06, 0.22, runBlend), 0.31, sprintBlend) +
        Math.abs(strideCos) * lerp(0.02, 0.042, runBlend);
      target.torsoY =
        stride * lerp(lerp(0.14, 0.24, runBlend), 0.28, sprintBlend) +
        runBlend * 0.08 +
        sprintBlend * 0.08;
      target.torsoZ = -stride * lerp(lerp(0.022, 0.048, runBlend), 0.058, sprintBlend);

      // Head stays focused level toward horizon / enemy
      target.headX = -target.torsoX * 0.65 - 0.02;
      target.headY = -target.torsoY * 0.48;

      // Articulated legs: walk stride -> brisk athletic running knee-drive -> full sprint lunge
      const legAmp = lerp(lerp(0.56, 0.90, runBlend), 1.07, sprintBlend);
      target.lLegX = stride * legAmp;
      target.rLegX = -stride * legAmp;

      const kneeSwingAmp = lerp(lerp(0.68, 1.12, runBlend), 1.28, sprintBlend);
      const kneePlantAmp = lerp(lerp(0.14, 0.25, runBlend), 0.29, sprintBlend);
      const lKneeSwing = Math.max(0, -strideCos) * kneeSwingAmp;
      const lKneePlant = Math.max(0, stride) * kneePlantAmp;
      target.lShinX = lKneeSwing + lKneePlant + 0.08;

      const rKneeSwing = Math.max(0, strideCos) * kneeSwingAmp;
      const rKneePlant = Math.max(0, -stride) * kneePlantAmp;
      target.rShinX = rKneeSwing + rKneePlant + 0.08;

      // Left arm: relaxed walk swing -> bent-elbow athletic run pump -> high-energy sprint drive
      target.lArmX =
        -stride * lerp(lerp(0.48, 0.86, runBlend), 0.96, sprintBlend) -
        runBlend * 0.08 -
        sprintBlend * 0.08;
      target.lArmZ = lerp(lerp(-0.08, -0.15, runBlend), -0.19, sprintBlend);
      target.lForeX =
        lerp(lerp(-0.22, -0.84, runBlend), -1.0, sprintBlend) -
        Math.max(0, stride) * lerp(0.12, 0.26, runBlend);

      // Right sword arm: relaxed side walk -> agile combat-ready run -> swept-back full anime sprint
      const walkRightArm = stride * 0.36 + 0.14;
      const runRightArm = 0.50 + stride * 0.28;
      const sprintRightArm = 0.74 + stride * 0.22;
      target.rArmX = lerp(lerp(walkRightArm, runRightArm, runBlend), sprintRightArm, sprintBlend);
      target.rArmZ = lerp(lerp(0.10, 0.20, runBlend), 0.25, sprintBlend);
      target.rForeX = lerp(lerp(-0.26, -0.52, runBlend), -0.38, sprintBlend);
      target.swordX = lerp(lerp(DEFAULT_SWORD_X + 0.14, 1.76, runBlend), 2.02, sprintBlend);
      target.swordZ = lerp(lerp(0.05, 0.11, runBlend), 0.14, sprintBlend);
    } else {
      // Relaxed Natural Breathing Idle <-> Focused Samurai Combat Guard Stance
      blendRate = 11.0;
      const breath = Math.sin(elapsed * 2.15);
      const slowSway = Math.sin(elapsed * 0.95);
      const combatReady = p.inCombat || p.comboWindow > 0 ? 1.0 : 0.0;

      // Subtle breathing bob & combat stance drop
      target.bodyY = breath * 0.014 - combatReady * 0.085;

      // Staggered athletic stance (wider & angled in combat guard)
      target.pelvisY = lerp(0.08, 0.24, combatReady);
      target.pelvisZ = slowSway * 0.015;
      target.torsoX = lerp(0.02, 0.14, combatReady) + breath * 0.022;
      target.torsoY = lerp(-0.06, 0.18, combatReady);
      target.torsoZ = -slowSway * 0.014;

      // Head stays focused forward with gentle curiosity in peaceful exploration
      target.headX = lerp(-0.02, -0.12, combatReady) - breath * 0.018;
      target.headY = lerp(Math.sin(elapsed * 0.55) * 0.09, -0.36, combatReady);

      // Grounded stance feet (zero stiff parallel soldiers!)
      target.lLegX = lerp(-0.08, -0.28, combatReady);
      target.lLegZ = lerp(-0.04, -0.10, combatReady);
      target.lShinX = lerp(0.14, 0.36, combatReady);

      target.rLegX = lerp(0.08, 0.24, combatReady);
      target.rLegZ = lerp(0.04, 0.10, combatReady);
      target.rShinX = lerp(0.12, 0.32, combatReady);

      // Off-hand: relaxed by side in explore, poised forward in combat guard
      target.lArmX = lerp(0.04, -0.58, combatReady) + breath * 0.025;
      target.lArmZ = lerp(-0.10, -0.22, combatReady);
      target.lForeX = lerp(-0.24, -0.78, combatReady);

      // Sword hand: relaxed low diagonal in explore, poised samurai chudan-low guard in combat
      target.rArmX = lerp(0.18, -0.38, combatReady) + breath * 0.028;
      target.rArmZ = lerp(0.14, 0.26, combatReady);
      target.rForeX = lerp(-0.30, -0.68, combatReady);
      target.swordX = lerp(DEFAULT_SWORD_X + 0.12, 1.38, combatReady);
      target.swordZ = lerp(0.08, -0.22, combatReady);
    }

    // =========================================================================
    // 2. WEIGHTED LANDING IMPACT CROUCH OVERLAY
    // =========================================================================
    if (!p.dead && onGround && p.landTimer > 0 && attackTimer <= 0 && dashTimer <= 0) {
      const landProg = clamp(1 - p.landTimer / 0.22, 0, 1);
      // Fast compression down, smooth elastic spring up
      const squash = Math.sin(Math.pow(landProg, 0.65) * Math.PI) * p.landStrength;
      target.bodyY -= squash * 0.20;
      target.torsoX += squash * 0.22;
      target.lLegX -= squash * 0.24;
      target.rLegX -= squash * 0.18;
      target.lShinX += squash * 0.48;
      target.rShinX += squash * 0.42;
      target.lArmZ -= squash * 0.22;
      target.rArmZ += squash * 0.18;
    }

    // =========================================================================
    // 3. AAA 3-PHASE KATANA COMBAT & E-SKILL ANIMATIONS
    //    (Anticipation Windup -> Explosive Snap Whip -> Grounded Follow-Through)
    // =========================================================================
    if (!p.dead && attackTimer > 0) {
      const total = Math.max(0.01, p.attackDuration);
      const prog = clamp(1 - attackTimer / total, 0, 1);
      blendRate = 34.0;
      scarfBoost = Math.max(scarfBoost, 1.35);

      if (p.attackKind === 'skill') {
        // --- E-SKILL: IAIJUTSU AETHER CRESCENT WAVE ---
        if (prog < 0.28) {
          // Phase 1: Deep coiled low-hip draw stance
          const k = easeOutCubic(prog / 0.28);
          blendRate = 28.0;
          target.bodyY = lerp(0, -0.20, k);
          target.pelvisY = lerp(0, 0.34, k);
          target.torsoX = lerp(0.08, 0.26, k);
          target.torsoY = lerp(0, 0.84, k);
          target.torsoZ = lerp(0, -0.14, k);
          target.headY = -target.torsoY * 0.78;
          target.headX = -0.14;

          target.lLegX = -0.52 * k;
          target.lShinX = 0.62 * k;
          target.rLegX = 0.44 * k;
          target.rShinX = 0.48 * k;

          // Sword coiled tight at right flank, left arm extended forward channeling Aether
          target.rArmX = lerp(0.1, 0.58, k);
          target.rArmZ = lerp(0.15, 0.44, k);
          target.rForeX = lerp(-0.3, -1.18, k);
          target.swordX = lerp(DEFAULT_SWORD_X, 1.72, k);
          target.swordZ = lerp(0, 0.68, k);

          target.lArmX = lerp(-0.2, -1.32, k);
          target.lArmZ = lerp(-0.1, -0.12, k);
          target.lForeX = lerp(-0.3, -0.22, k);
        } else if (prog < 0.56) {
          // Phase 2: Explosive 165-degree full-body crescent whip!
          const k = easeOutExpo((prog - 0.28) / 0.28);
          blendRate = 48.0;
          target.bodyY = lerp(-0.20, -0.14, k);
          target.pelvisY = lerp(0.34, -0.32, k);
          target.torsoX = lerp(0.26, 0.22, k);
          target.torsoY = lerp(0.84, -0.88, k);
          target.torsoZ = lerp(-0.14, 0.16, k);
          target.headY = -target.torsoY * 0.78;
          target.headX = -0.10;

          target.lLegX = lerp(-0.52, -0.60, k);
          target.lShinX = lerp(0.62, 0.66, k);
          target.rLegX = lerp(0.44, 0.56, k);
          target.rShinX = lerp(0.48, 0.42, k);

          target.rArmX = lerp(0.58, -1.32, k);
          target.rArmZ = lerp(0.44, -1.06, k);
          target.rForeX = lerp(-1.18, -0.12, k);
          target.swordX = lerp(1.72, 1.92, k);
          target.swordZ = lerp(0.68, -0.82, k);

          target.lArmX = lerp(-1.32, 0.56, k);
          target.lArmZ = lerp(-0.12, -0.38, k);
          target.lForeX = lerp(-0.22, -0.68, k);
        } else {
          // Phase 3: Dramatic wind-swept Iaijutsu follow-through & recovery
          const k = easeInOutQuad((prog - 0.56) / 0.44);
          blendRate = 18.0;
          target.bodyY = lerp(-0.14, -0.06, k);
          target.pelvisY = lerp(-0.32, 0.10, k);
          target.torsoX = lerp(0.22, 0.10, k);
          target.torsoY = lerp(-0.88, -0.18, k);
          target.torsoZ = lerp(0.16, 0.0, k);
          target.headY = -target.torsoY * 0.72;
          target.headX = -0.08;

          target.lLegX = lerp(-0.60, -0.26, k);
          target.lShinX = lerp(0.66, 0.34, k);
          target.rLegX = lerp(0.56, 0.22, k);
          target.rShinX = lerp(0.42, 0.28, k);

          target.rArmX = lerp(-1.32, -0.38, k);
          target.rArmZ = lerp(-1.06, 0.16, k);
          target.rForeX = lerp(-0.12, -0.58, k);
          target.swordX = lerp(1.92, 1.44, k);
          target.swordZ = lerp(-0.82, -0.15, k);

          target.lArmX = lerp(0.56, -0.45, k);
          target.lArmZ = lerp(-0.38, -0.20, k);
          target.lForeX = lerp(-0.68, -0.72, k);
        }
      } else if (p.comboStep === 1) {
        // --- COMBO 1: HIGH-TO-LOW DIAGONAL CROSS SLASH ---
        if (prog < 0.24) {
          // Phase 1: Coiled high sword-side anticipation
          const k = easeOutCubic(prog / 0.24);
          blendRate = 32.0;
          target.bodyY = lerp(0, -0.09, k);
          target.pelvisY = lerp(0, 0.22, k);
          target.torsoX = lerp(0.05, 0.06, k);
          target.torsoY = lerp(0, 0.58, k);
          target.torsoZ = lerp(0, -0.10, k);
          target.headY = -target.torsoY * 0.72;

          target.lLegX = lerp(-0.1, -0.34, k);
          target.lShinX = lerp(0.15, 0.42, k);
          target.rLegX = lerp(0.1, 0.26, k);
          target.rShinX = lerp(0.15, 0.34, k);

          target.rArmX = lerp(-0.4, -2.18, k);
          target.rArmZ = lerp(0.2, 0.66, k);
          target.rForeX = lerp(-0.4, -0.76, k);
          target.swordX = lerp(DEFAULT_SWORD_X, 1.02, k);
          target.swordZ = lerp(0, 0.24, k);

          target.lArmX = lerp(-0.3, -0.84, k);
          target.lArmZ = -0.22;
          target.lForeX = lerp(-0.4, -0.96, k);
        } else if (prog < 0.54) {
          // Phase 2: Razor-fast diagonal slash across chest!
          const k = easeOutExpo((prog - 0.24) / 0.30);
          blendRate = 48.0;
          target.bodyY = lerp(-0.09, -0.13, k);
          target.pelvisY = lerp(0.22, -0.24, k);
          target.torsoX = lerp(0.06, 0.28, k);
          target.torsoY = lerp(0.58, -0.68, k);
          target.torsoZ = lerp(-0.10, 0.14, k);
          target.headY = -target.torsoY * 0.74;
          target.headX = -0.14;

          target.lLegX = lerp(-0.34, -0.50, k);
          target.lShinX = lerp(0.42, 0.56, k);
          target.rLegX = lerp(0.26, 0.44, k);
          target.rShinX = lerp(0.34, 0.40, k);

          target.rArmX = lerp(-2.18, -0.28, k);
          target.rArmZ = lerp(0.66, -0.82, k);
          target.rForeX = lerp(-0.76, -0.16, k);
          target.swordX = lerp(1.02, 1.88, k);
          target.swordZ = lerp(0.24, -0.52, k);

          target.lArmX = lerp(-0.84, 0.48, k);
          target.lArmZ = lerp(-0.22, -0.34, k);
          target.lForeX = lerp(-0.96, -0.52, k);
        } else {
          // Phase 3: Crisp follow-through hold ready to chain into Combo 2
          const k = easeInOutQuad((prog - 0.54) / 0.46);
          blendRate = 20.0;
          target.bodyY = lerp(-0.13, -0.08, k);
          target.pelvisY = lerp(-0.24, -0.14, k);
          target.torsoX = lerp(0.28, 0.18, k);
          target.torsoY = lerp(-0.68, -0.42, k);
          target.torsoZ = lerp(0.14, 0.06, k);
          target.headY = -target.torsoY * 0.72;
          target.headX = -0.10;

          target.lLegX = lerp(-0.50, -0.34, k);
          target.lShinX = lerp(0.56, 0.42, k);
          target.rLegX = lerp(0.44, 0.28, k);
          target.rShinX = lerp(0.40, 0.34, k);

          target.rArmX = lerp(-0.28, -0.68, k);
          target.rArmZ = lerp(-0.82, -0.64, k);
          target.rForeX = lerp(-0.16, -0.54, k);
          target.swordX = lerp(1.88, 1.56, k);
          target.swordZ = lerp(-0.52, -0.42, k);

          target.lArmX = lerp(0.48, 0.12, k);
          target.lForeX = -0.55;
        }
      } else if (p.comboStep === 2) {
        // --- COMBO 2: BACKHAND REVERSE HORIZONTAL CLEAVE ---
        if (prog < 0.23) {
          // Phase 1: Tight reverse coil on off-hand side (flows right out of Combo 1!)
          const k = easeOutCubic(prog / 0.23);
          blendRate = 32.0;
          target.bodyY = lerp(-0.08, -0.14, k);
          target.pelvisY = lerp(-0.14, -0.28, k);
          target.torsoX = lerp(0.16, 0.24, k);
          target.torsoY = lerp(-0.42, -0.78, k);
          target.torsoZ = lerp(0.06, 0.14, k);
          target.headY = -target.torsoY * 0.76;
          target.headX = -0.14;

          // Step sword-side foot forward into athletic backhand lunge
          target.rLegX = lerp(0.2, -0.44, k);
          target.rShinX = lerp(0.3, 0.50, k);
          target.lLegX = lerp(-0.2, 0.32, k);
          target.lShinX = lerp(0.3, 0.38, k);

          target.rArmX = lerp(-0.7, -1.26, k);
          target.rArmZ = lerp(-0.6, -0.98, k);
          target.rForeX = lerp(-0.5, -0.88, k);
          target.swordX = lerp(1.5, 1.24, k);
          target.swordZ = lerp(-0.4, -0.72, k);

          target.lArmX = lerp(0.1, 0.38, k);
          target.lArmZ = -0.35;
          target.lForeX = -0.62;
        } else if (prog < 0.54) {
          // Phase 2: Whipping backhand reverse horizontal cleave!
          const k = easeOutExpo((prog - 0.23) / 0.31);
          blendRate = 48.0;
          target.bodyY = lerp(-0.14, -0.11, k);
          target.pelvisY = lerp(-0.28, 0.28, k);
          target.torsoX = lerp(0.24, 0.16, k);
          target.torsoY = lerp(-0.78, 0.76, k);
          target.torsoZ = lerp(0.14, -0.15, k);
          target.headY = -target.torsoY * 0.76;
          target.headX = -0.10;

          target.rLegX = lerp(-0.44, -0.54, k);
          target.rShinX = lerp(0.50, 0.58, k);
          target.lLegX = lerp(0.32, 0.46, k);
          target.lShinX = lerp(0.38, 0.40, k);

          target.rArmX = lerp(-1.26, -1.04, k);
          target.rArmZ = lerp(-0.98, 1.18, k);
          target.rForeX = lerp(-0.88, -0.10, k);
          target.swordX = lerp(1.24, 1.76, k);
          target.swordZ = lerp(-0.72, 0.62, k);

          target.lArmX = lerp(0.38, -0.72, k);
          target.lArmZ = lerp(-0.35, -0.22, k);
          target.lForeX = lerp(-0.62, -0.86, k);
        } else {
          // Phase 3: Open balanced follow-through ready to leap into Combo 3
          const k = easeInOutQuad((prog - 0.54) / 0.46);
          blendRate = 20.0;
          target.bodyY = lerp(-0.11, -0.07, k);
          target.pelvisY = lerp(0.28, 0.18, k);
          target.torsoX = lerp(0.16, 0.10, k);
          target.torsoY = lerp(0.76, 0.36, k);
          target.torsoZ = lerp(-0.15, -0.04, k);
          target.headY = -target.torsoY * 0.72;

          target.rLegX = lerp(-0.54, -0.32, k);
          target.rShinX = lerp(0.58, 0.38, k);
          target.lLegX = lerp(0.46, 0.26, k);
          target.lShinX = lerp(0.40, 0.32, k);

          target.rArmX = lerp(-1.04, -0.85, k);
          target.rArmZ = lerp(1.18, 0.68, k);
          target.rForeX = lerp(-0.10, -0.42, k);
          target.swordX = lerp(1.76, 1.48, k);
          target.swordZ = lerp(0.62, 0.26, k);

          target.lArmX = lerp(-0.72, -0.52, k);
          target.lForeX = -0.74;
        }
      } else {
        // --- COMBO 3: TWO-HANDED JUMPING OVERHEAD CLEAVE FINISHER ---
        if (prog < 0.31) {
          // Phase 1: Athletic spring hop + both hands lift katana high overhead!
          const k = easeOutCubic(prog / 0.31);
          blendRate = 30.0;
          // Crisp low aerial arc peaking at end of windup
          target.bodyY = Math.sin(k * Math.PI * 0.65) * 0.32;
          target.pelvisY = lerp(0.15, 0.08, k);
          target.torsoX = lerp(0.05, -0.24, k);
          target.torsoY = lerp(0.2, 0.16, k);
          target.headX = lerp(0, 0.18, k);
          target.headY = -target.torsoY * 0.6;

          // Tucked mid-hop athletic legs
          target.lLegX = lerp(-0.2, -0.56, k);
          target.lShinX = lerp(0.3, 0.92, k);
          target.rLegX = lerp(0.2, 0.34, k);
          target.rShinX = lerp(0.3, 0.76, k);

          // Both hands hoisted overhead gripping the katana
          target.rArmX = lerp(-1.0, -2.88, k);
          target.rArmZ = lerp(0.4, -0.18, k);
          target.rForeX = lerp(-0.4, -0.58, k);
          target.swordX = lerp(1.4, 0.88, k);
          target.swordZ = 0;

          target.lArmX = lerp(-0.6, -2.74, k);
          target.lArmZ = lerp(-0.2, 0.34, k);
          target.lForeX = lerp(-0.6, -0.66, k);
        } else if (prog < 0.56) {
          // Phase 2: Devastating downward full-body cleave slam into deep warrior lunge!
          const k = easeOutExpo((prog - 0.31) / 0.25);
          blendRate = 52.0;
          target.bodyY = lerp(0.28, -0.22, k);
          target.pelvisY = lerp(0.08, -0.22, k);
          target.torsoX = lerp(-0.24, 0.48, k);
          target.torsoY = lerp(0.16, -0.36, k);
          target.torsoZ = lerp(0, 0.10, k);
          target.headX = lerp(0.18, -0.28, k);
          target.headY = -target.torsoY * 0.72;

          // Deep grounded warrior lunge absorbing the slam
          target.lLegX = lerp(-0.56, -0.66, k);
          target.lShinX = lerp(0.92, 0.78, k);
          target.rLegX = lerp(0.34, 0.56, k);
          target.rShinX = lerp(0.76, 0.58, k);

          target.rArmX = lerp(-2.88, -0.14, k);
          target.rArmZ = lerp(-0.18, -0.30, k);
          target.rForeX = lerp(-0.58, -0.10, k);
          target.swordX = lerp(0.88, 2.22, k);
          target.swordZ = lerp(0, -0.16, k);

          target.lArmX = lerp(-2.74, -0.34, k);
          target.lArmZ = lerp(0.34, 0.16, k);
          target.lForeX = lerp(-0.66, -0.48, k);
        } else {
          // Phase 3: Grounded heavy recovery rising cleanly from the cleave
          const k = easeInOutQuad((prog - 0.56) / 0.44);
          blendRate = 16.0;
          target.bodyY = lerp(-0.22, -0.06, k);
          target.pelvisY = lerp(-0.22, 0.12, k);
          target.torsoX = lerp(0.48, 0.12, k);
          target.torsoY = lerp(-0.36, 0.08, k);
          target.torsoZ = lerp(0.10, 0, k);
          target.headX = lerp(-0.28, -0.08, k);
          target.headY = -target.torsoY * 0.65;

          target.lLegX = lerp(-0.66, -0.24, k);
          target.lShinX = lerp(0.78, 0.32, k);
          target.rLegX = lerp(0.56, 0.22, k);
          target.rShinX = lerp(0.58, 0.28, k);

          target.rArmX = lerp(-0.14, -0.34, k);
          target.rArmZ = lerp(-0.30, 0.22, k);
          target.rForeX = lerp(-0.10, -0.58, k);
          target.swordX = lerp(2.22, 1.42, k);
          target.swordZ = lerp(-0.16, -0.10, k);

          target.lArmX = lerp(-0.34, -0.52, k);
          target.lArmZ = lerp(0.16, -0.20, k);
          target.lForeX = lerp(-0.48, -0.74, k);
        }
      }
    }

    // =========================================================================
    // 4. APPLY SMOOTH EXPONENTIALLY DAMPED POSE TO EVERY JOINT (ZERO SNAPPING!)
    // =========================================================================
    rig.bodyGroup.position.y = damp(rig.bodyGroup.position.y, target.bodyY, blendRate, dt);
    rig.bodyGroup.rotation.x = damp(rig.bodyGroup.rotation.x, target.bodyPitch, blendRate, dt);
    rig.bodyGroup.rotation.z = damp(rig.bodyGroup.rotation.z, target.bodyRoll, blendRate, dt);
    rig.bodyGroup.rotation.y = damp(rig.bodyGroup.rotation.y, 0, blendRate, dt);

    rig.pelvisGroup.rotation.x = damp(rig.pelvisGroup.rotation.x, target.pelvisX, blendRate, dt);
    rig.pelvisGroup.rotation.y = damp(rig.pelvisGroup.rotation.y, target.pelvisY, blendRate, dt);
    rig.pelvisGroup.rotation.z = damp(rig.pelvisGroup.rotation.z, target.pelvisZ, blendRate, dt);

    rig.torsoGroup.rotation.x = damp(rig.torsoGroup.rotation.x, target.torsoX, blendRate, dt);
    rig.torsoGroup.rotation.y = damp(rig.torsoGroup.rotation.y, target.torsoY, blendRate, dt);
    rig.torsoGroup.rotation.z = damp(rig.torsoGroup.rotation.z, target.torsoZ, blendRate, dt);

    rig.headGroup.rotation.x = damp(rig.headGroup.rotation.x, target.headX, blendRate, dt);
    rig.headGroup.rotation.y = damp(rig.headGroup.rotation.y, target.headY, blendRate, dt);
    rig.headGroup.rotation.z = damp(rig.headGroup.rotation.z, target.headZ, blendRate, dt);

    rig.leftArm.rotation.x = damp(rig.leftArm.rotation.x, target.lArmX, blendRate, dt);
    rig.leftArm.rotation.y = damp(rig.leftArm.rotation.y, target.lArmY, blendRate, dt);
    rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, target.lArmZ, blendRate, dt);
    rig.leftForearm.rotation.x = damp(rig.leftForearm.rotation.x, target.lForeX, blendRate, dt);
    rig.leftForearm.rotation.y = damp(rig.leftForearm.rotation.y, target.lForeY, blendRate, dt);

    rig.rightArm.rotation.x = damp(rig.rightArm.rotation.x, target.rArmX, blendRate, dt);
    rig.rightArm.rotation.y = damp(rig.rightArm.rotation.y, target.rArmY, blendRate, dt);
    rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, target.rArmZ, blendRate, dt);
    rig.rightForearm.rotation.x = damp(rig.rightForearm.rotation.x, target.rForeX, blendRate, dt);
    rig.rightForearm.rotation.y = damp(rig.rightForearm.rotation.y, target.rForeY, blendRate, dt);

    rig.leftLeg.rotation.x = damp(rig.leftLeg.rotation.x, target.lLegX, blendRate, dt);
    rig.leftLeg.rotation.z = damp(rig.leftLeg.rotation.z, target.lLegZ, blendRate, dt);
    rig.leftShin.rotation.x = damp(rig.leftShin.rotation.x, target.lShinX, blendRate, dt);

    rig.rightLeg.rotation.x = damp(rig.rightLeg.rotation.x, target.rLegX, blendRate, dt);
    rig.rightLeg.rotation.z = damp(rig.rightLeg.rotation.z, target.rLegZ, blendRate, dt);
    rig.rightShin.rotation.x = damp(rig.rightShin.rotation.x, target.rShinX, blendRate, dt);

    rig.swordGroup.rotation.x = damp(rig.swordGroup.rotation.x, target.swordX, blendRate, dt);
    rig.swordGroup.rotation.y = damp(rig.swordGroup.rotation.y, target.swordY, blendRate, dt);
    rig.swordGroup.rotation.z = damp(rig.swordGroup.rotation.z, target.swordZ, blendRate, dt);

    // =========================================================================
    // 5. SECONDARY MOTION: DYNAMIC FLOWING COAT TAILS & CRIMSON SCARF
    // =========================================================================
    if (p.dead) {
      // Gentle settling breeze as Kael rests on the ground
      const softBreeze = Math.sin(elapsed * 2.1) * 0.025;
      if (rig.coatTails.length >= 3) {
        rig.coatTails[0].rotation.x = damp(rig.coatTails[0].rotation.x, 0.06 + softBreeze, 6, dt);
        rig.coatTails[1].rotation.z = damp(rig.coatTails[1].rotation.z, -0.05, 6, dt);
        rig.coatTails[2].rotation.z = damp(rig.coatTails[2].rotation.z, 0.05, 6, dt);
      }
      for (let i = 0; i < rig.scarfSegments.length; i++) {
        const seg = rig.scarfSegments[i];
        const drift = Math.sin(elapsed * 1.9 - i * 0.7) * 0.04;
        seg.rotation.x = damp(seg.rotation.x, (i === 0 ? -0.18 : -0.05) + drift, 6, dt);
        seg.rotation.y = damp(seg.rotation.y, 0.08 * (i + 1) + drift * 0.5, 6, dt);
      }
      return;
    }

    if (rig.coatTails.length >= 3) {
      const airLift = !onGround ? clamp(-velY * 0.045, -0.1, 0.55) : 0;
      const slashKick = attackTimer > 0 ? 0.24 : 0;
      const flutter =
        Math.sin(elapsed * (4.6 + scarfBoost * 6.5)) * (0.04 + scarfBoost * 0.085);
      const backTarget = 0.08 + scarfBoost * 0.44 + airLift + slashKick + flutter;
      rig.coatTails[0].rotation.x = damp(rig.coatTails[0].rotation.x, backTarget, 14, dt);
      rig.coatTails[1].rotation.z = damp(
        rig.coatTails[1].rotation.z,
        -0.06 - scarfBoost * 0.15 - airLift * 0.35 - flutter * 0.5,
        14,
        dt,
      );
      rig.coatTails[2].rotation.z = damp(
        rig.coatTails[2].rotation.z,
        0.06 + scarfBoost * 0.15 + airLift * 0.35 + flutter * 0.5,
        14,
        dt,
      );
    }

    const scarfWhipY = -rig.torsoGroup.rotation.y * 0.35;
    for (let i = 0; i < rig.scarfSegments.length; i++) {
      const seg = rig.scarfSegments[i];
      const wave =
        Math.sin(elapsed * (5.4 + scarfBoost * 7.2) - i * 0.85) * (0.10 + scarfBoost * 0.18);
      const airLift = !onGround ? clamp(-velY * 0.03, -0.15, 0.28) : 0;
      const targetSX = (i === 0 ? -0.34 : -0.10) - scarfBoost * 0.24 + airLift + wave;
      const targetSY =
        Math.cos(elapsed * 3.8 - i * 0.65) * (0.07 + scarfBoost * 0.08) +
        scarfWhipY * (0.28 + i * 0.12);
      seg.rotation.x = damp(seg.rotation.x, targetSX, 16, dt);
      seg.rotation.y = damp(seg.rotation.y, targetSY, 14, dt);
    }
  }

  function resetPose(rig: PlayerRig) {
    rig.bodyGroup.position.y = 0;
    rig.bodyGroup.rotation.set(0, 0, 0);
    rig.pelvisGroup.rotation.set(0, 0, 0);
    rig.torsoGroup.rotation.set(0, 0, 0);
    rig.headGroup.rotation.set(0, 0, 0);
    rig.leftArm.rotation.set(0, 0, -0.09);
    rig.leftForearm.rotation.set(-0.22, 0, 0);
    rig.rightArm.rotation.set(0.12, 0, 0.09);
    rig.rightForearm.rotation.set(-0.24, 0, 0);
    rig.leftLeg.rotation.set(0, 0, 0);
    rig.leftShin.rotation.set(0, 0, 0);
    rig.rightLeg.rotation.set(0, 0, 0);
    rig.rightShin.rotation.set(0, 0, 0);
    rig.swordGroup.rotation.set(DEFAULT_SWORD_X, 0, 0);
  }

  return { update, resetPose };
}
