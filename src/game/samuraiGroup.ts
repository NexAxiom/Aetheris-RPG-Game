import * as THREE from 'three';
import {
  CONFIG,
  SAMURAI_CAMP_ZONE,
  clamp,
  getTerrainHeight,
  lerp,
} from './constants';
import { AudioEngine } from './audio';
import { VFXManager } from './vfx';
import { Collider } from './world';
import {
  DEFAULT_KATANA_X,
  SAMURAI_PRESETS,
  SamuraiPreset,
  SamuraiRig,
  SamuraiVariantId,
  buildSamuraiModel,
} from './samuraiModels';

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function smoothstep01(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const c = 1 - clamp(t, 0, 1);
  return 1 - c * c * c;
}

function easeInOutQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export type SamuraiState =
  | 'PATROL'
  | 'IDLE_GUARD'
  | 'ALERT'
  | 'CHASE'
  | 'CIRCLE'
  | 'RETREAT_SPACE'
  | 'EVADE_BACKSTEP'
  | 'EVADE_SIDESTEP'
  | 'IAI_CHARGE'
  | 'ATTACK_WINDUP'
  | 'ATTACK_SLASH'
  | 'ATTACK_COMBO_LINK'
  | 'ATTACK_RECOVER'
  | 'HIT_STUN'
  | 'RETURNING'
  | 'ULT_ACTOR'
  | 'DEAD';

export type SamuraiUltPhase =
  | 'NONE'
  | 'SETUP'
  | 'STRIKE_1_APPROACH'
  | 'STRIKE_1_SLOWMO'
  | 'STRIKE_1_RESOLVE'
  | 'STRIKE_2_APPROACH'
  | 'STRIKE_2_SLOWMO'
  | 'STRIKE_2_RESOLVE'
  | 'STRIKE_3_LEAP'
  | 'STRIKE_3_SLOWMO'
  | 'STRIKE_3_RESOLVE'
  | 'OUTRO';

export interface SamuraiUltSnapshot {
  active: boolean;
  phase: SamuraiUltPhase;
  /** 1, 2, or 3 during strikes, 0 during setup/outro */
  strikeIndex: number;
  /** True during the interactive slow-motion Counter window */
  counterWindowOpen: boolean;
  /** 1 -> 0 remaining fraction of the current slow-mo counter window */
  counterProgress: number;
  /** True when Strike 3 has the 45-DMG Confidence Surge (player countered 0 prior strikes) */
  confidenceSurge: boolean;
  /** World-space cinematic camera target & position */
  camPos: THREE.Vector3;
  camLook: THREE.Vector3;
  camFov: number;
  /** Desired yaw for Kael to face the incoming attacker during the cinematic exchange */
  desiredPlayerYaw: number;
  /** Current world time dilation factor (0.15 during slow-mo, 1.0 normal) */
  timeScale: number;
  /** True briefly right after player lands a parry counter so engine plays Kael's deflect slash */
  justCounteredStrike: boolean;
  /** True briefly if player missed the counter and took the hit */
  justGotHit: boolean;
}

export interface PlayerCombatSignals {
  isAttacking: boolean;
  isSkill: boolean;
  yaw: number;
  /** False when player is in a boss fight or another cutscene */
  canTriggerSquadUlt: boolean;
}

export interface SamuraiTargetInfo {
  id: SamuraiVariantId;
  name: string;
  title: string;
  pos: THREE.Vector3;
  hp: number;
  maxHp: number;
}

export interface SamuraiGroupCallbacks {
  audio: AudioEngine;
  vfx: VFXManager;
  damagePlayer: (amount: number, ignoreIFrames?: boolean) => void;
  onSamuraiDefeated: (preset: SamuraiPreset, worldPos: THREE.Vector3) => void;
  onPlayerUltCounter: (attackerPos: THREE.Vector3, strikeIndex: number, perfectAllThree: boolean) => void;
}

type AttackMoveKind = 'kesa_1' | 'kesa_2' | 'iai_dash' | 'overhead_heavy' | 'twin_1' | 'twin_2';

interface SamuraiUnit {
  id: SamuraiVariantId;
  preset: SamuraiPreset;
  rig: SamuraiRig;
  pos: THREE.Vector3;
  knockVel: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  state: SamuraiState;
  stateTimer: number;
  stateDuration: number;
  alerted: boolean;
  patrolPoints: Array<{ x: number; z: number }>;
  patrolIndex: number;
  homePos: THREE.Vector3;
  homeYaw: number;
  guardPauseDuration: number;
  attackCooldown: number;
  dodgeCooldown: number;
  evadeIFrames: number;
  evadeDirX: number;
  evadeDirZ: number;
  evadeSideSign: 1 | -1;
  moveKind: AttackMoveKind;
  pendingComboFollowup: boolean;
  attackHitChecked: boolean;
  attackVfxSpawned: boolean;
  hitFlashTimer: number;
  skillHitCooldown: number;
  strafeDir: 1 | -1;
  strafeSwapTimer: number;
  walkPhase: number;
  backPhase: number;
  strafePhase: number;
  moveSpeedNorm: number;
  localVelFwd: number;
  localVelSide: number;
  gaitSign: number;
  deathTimer: number;
  respawnTimer: number;
  alertMarkTimer: number;
  lastPlayerAttackSeen: boolean;
  /** Persistent smoothed steering direction & stuck-escape watchdog (zero oscillation around camp obstacles) */
  steerX: number;
  steerZ: number;
  avoidBias: 1 | -1;
  stuckCheckTimer: number;
  stuckAnchorX: number;
  stuckAnchorZ: number;
  /** Vertical jump height offset during Strike 3 aerial finisher */
  ultJumpY: number;
  /** Custom pose selector during cinematic squad ultimate */
  ultPose: 'guard' | 'rush' | 'windup_r' | 'windup_l' | 'leap_up' | 'leap_dive' | 'slash_r' | 'slash_l' | 'slash_down' | 'parried';
}

export interface SamuraiGroupSystem {
  update: (
    rawDt: number,
    worldDt: number,
    elapsed: number,
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    playerDead: boolean,
    colliders: Collider[],
    playerCombat?: PlayerCombatSignals,
  ) => SamuraiUltSnapshot;
  triggerUltCounter: () => boolean;
  abortUlt: () => void;
  tryPlayerMeleeHit: (
    playerPos: THREE.Vector3,
    playerYaw: number,
    range: number,
    baseDamage: number,
    isHeavy: boolean,
    isCounter: boolean,
  ) => { hitCount: number; hitPos: THREE.Vector3 | null };
  trySkillWaveHit: (wavePos: THREE.Vector3, skillDamage: number) => boolean;
  getNearestTarget: (playerPos: THREE.Vector3, maxDist: number) => SamuraiTargetInfo | null;
  getTargetById: (id: SamuraiVariantId) => SamuraiTargetInfo | null;
  isAnyAggro: () => boolean;
  isUltActive: () => boolean;
}

interface SamuraiSpawnSpec {
  id: SamuraiVariantId;
  spawnOffset: [number, number];
  homeYaw: number;
  patrolOffsets: Array<[number, number]>;
  guardPause: number;
}

const CAMP_SPAWN_SPECS: SamuraiSpawnSpec[] = [
  {
    id: 'captain',
    spawnOffset: [-0.6, -1.6],
    homeYaw: -0.45,
    patrolOffsets: [
      [-0.6, -1.6],
      [2.8, -1.1],
      [4.2, 2.8],
      [-2.4, 2.9],
    ],
    guardPause: 3.6,
  },
  {
    id: 'ronin',
    spawnOffset: [4.8, 5.2],
    homeYaw: -0.95,
    patrolOffsets: [
      [4.8, 5.2],
      [9.4, 2.0],
      [9.2, -4.6],
      [3.8, 6.8],
      [-2.8, 6.2],
    ],
    guardPause: 2.6,
  },
  {
    id: 'vanguard',
    spawnOffset: [-6.8, 1.8],
    homeYaw: -1.35,
    patrolOffsets: [
      [-6.8, 1.8],
      [-5.2, 6.0],
      [-9.2, 3.4],
      [-8.4, -2.6],
    ],
    guardPause: 4.0,
  },
  {
    id: 'scout',
    spawnOffset: [-6.4, -5.0],
    homeYaw: -1.75,
    patrolOffsets: [
      [-6.4, -5.0],
      [-10.2, -0.4],
      [-5.8, 5.2],
      [-3.4, -0.6],
      [-8.6, -6.4],
    ],
    guardPause: 2.0,
  },
];

// Precomputed 16-ray context steering directions (zero runtime allocations!)
const NUM_STEER_RAYS = 16;
const STEER_DIRS_X = new Float32Array(NUM_STEER_RAYS);
const STEER_DIRS_Z = new Float32Array(NUM_STEER_RAYS);
for (let r = 0; r < NUM_STEER_RAYS; r++) {
  const ang = (r / NUM_STEER_RAYS) * Math.PI * 2;
  STEER_DIRS_X[r] = Math.sin(ang);
  STEER_DIRS_Z[r] = Math.cos(ang);
}

// Reusable scratch vectors (zero per-frame GC allocation)
const _hitImpactPos = new THREE.Vector3();
const _hitPosOut = new THREE.Vector3();
const _steerOut = { x: 0, z: 0 };
const _emissiveWhite = new THREE.Color(0xffffff);
const _emissiveCrimson = new THREE.Color(0xff2a44);
const _emissiveZero = new THREE.Color(0x000000);

const AGGRO_RANGE = 15.2;
const LEASH_CAMP_RADIUS = 35.0;
const SQUAD_RESPAWN_DELAY = 65.0;

export function createSamuraiGroup(
  scene: THREE.Scene,
  callbacks: SamuraiGroupCallbacks,
): SamuraiGroupSystem {
  const cx = SAMURAI_CAMP_ZONE.x;
  const cz = SAMURAI_CAMP_ZONE.z;
  const units: SamuraiUnit[] = [];
  let groupAlertSoundCooldown = 0;

  for (let i = 0; i < CAMP_SPAWN_SPECS.length; i++) {
    const spec = CAMP_SPAWN_SPECS[i];
    const preset = SAMURAI_PRESETS[spec.id];
    const sx = cx + spec.spawnOffset[0];
    const sz = cz + spec.spawnOffset[1];
    const sy = getTerrainHeight(sx, sz);
    const startPos = new THREE.Vector3(sx, sy, sz);

    const rig = buildSamuraiModel(scene, spec.id, startPos);
    rig.group.rotation.y = spec.homeYaw;

    const patrolPoints = spec.patrolOffsets.map(([ox, oz]) => ({
      x: cx + ox,
      z: cz + oz,
    }));

    units.push({
      id: spec.id,
      preset,
      rig,
      pos: startPos.clone(),
      knockVel: new THREE.Vector3(),
      yaw: spec.homeYaw,
      hp: preset.maxHp,
      maxHp: preset.maxHp,
      state: i % 2 === 0 ? 'IDLE_GUARD' : 'PATROL',
      stateTimer: 1.4 + i * 0.85,
      stateDuration: 2.0,
      alerted: false,
      patrolPoints,
      patrolIndex: i % patrolPoints.length,
      homePos: startPos.clone(),
      homeYaw: spec.homeYaw,
      guardPauseDuration: spec.guardPause,
      attackCooldown: 0.6 + i * 0.3,
      dodgeCooldown: 1.5 + i * 0.5,
      evadeIFrames: 0,
      evadeDirX: 0,
      evadeDirZ: -1,
      evadeSideSign: i % 2 === 0 ? 1 : -1,
      moveKind: 'kesa_1',
      pendingComboFollowup: false,
      attackHitChecked: false,
      attackVfxSpawned: false,
      hitFlashTimer: 0,
      skillHitCooldown: 0,
      strafeDir: i % 2 === 0 ? 1 : -1,
      strafeSwapTimer: 2.2 + i * 0.7,
      walkPhase: i * 1.6,
      backPhase: i * 1.4,
      strafePhase: i * 1.9,
      moveSpeedNorm: 0,
      localVelFwd: 0,
      localVelSide: 0,
      gaitSign: 1,
      deathTimer: 0,
      respawnTimer: 0,
      alertMarkTimer: 0,
      lastPlayerAttackSeen: false,
      steerX: Math.sin(spec.homeYaw),
      steerZ: Math.cos(spec.homeYaw),
      avoidBias: i % 2 === 0 ? 1 : -1,
      stuckCheckTimer: 0,
      stuckAnchorX: sx,
      stuckAnchorZ: sz,
      ultJumpY: 0,
      ultPose: 'guard',
    });
  }

  // =========================================================================
  // 3-SAMURAI CINEMATIC SQUAD COMBO ULTIMATE STATE
  // =========================================================================
  const squadUlt = {
    active: false,
    phase: 'NONE' as SamuraiUltPhase,
    phaseTimer: 0,
    phaseDuration: 1,
    /** Accumulates while >= 3 living samurai are fighting Kael */
    combatTension: 0,
    /** Cooldown preventing ultimate spam */
    cooldown: 9.0,
    /** Reference player origin & base forward vector captured at start of ultimate */
    anchorPos: new THREE.Vector3(),
    baseFwdX: 0,
    baseFwdZ: 1,
    /** 3 active attacking samurai + optional 4th perimeter guard */
    actors: [null, null, null] as [SamuraiUnit | null, SamuraiUnit | null, SamuraiUnit | null],
    spectator: null as SamuraiUnit | null,
    actorStartPos: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    actorStrikePos: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    actorKnockPos: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    countersLanded: 0,
    currentStrikeCountered: false,
    currentStrikeResolved: false,
    confidenceSurge: false,
    confidenceCalloutShown: false,
    leapBurstSpawned: false,
    desiredPlayerYaw: 0,
  };

  const ultSnapshot: SamuraiUltSnapshot = {
    active: false,
    phase: 'NONE',
    strikeIndex: 0,
    counterWindowOpen: false,
    counterProgress: 0,
    confidenceSurge: false,
    camPos: new THREE.Vector3(),
    camLook: new THREE.Vector3(),
    camFov: 54,
    desiredPlayerYaw: 0,
    timeScale: 1.0,
    justCounteredStrike: false,
    justGotHit: false,
  };

  /**
   * 16-Ray Context-Steering Obstacle Avoidance:
   * Gives every Samurai full spatial awareness of the Jinya shelter, campfire, seating logs,
   * lean-to, barrels, wooden barricade, war banners, boulders, trees, and fellow samurai so
   * they smoothly curve around obstacles instead of ever walking into or getting stuck on them.
   */
  function computeSteeredDirection(
    u: SamuraiUnit,
    goalX: number,
    goalZ: number,
    colliders: Collider[],
    dt: number,
    avoidanceRange = 3.5,
  ) {
    const toGX = goalX - u.pos.x;
    const toGZ = goalZ - u.pos.z;
    const goalDist = Math.hypot(toGX, toGZ);
    if (goalDist < 0.001) {
      _steerOut.x = 0;
      _steerOut.z = 0;
      return;
    }
    const gx = toGX / goalDist;
    const gz = toGZ / goalDist;

    const agentClearance = 0.78;
    const lookahead = Math.min(avoidanceRange, Math.max(1.5, goalDist + 0.5));
    const maxCheckRadius = lookahead + 3.2;

    // Perpendicular tangent matching this samurai's preferred side-commit bias
    const biasX = -gz * u.avoidBias;
    const biasZ = gx * u.avoidBias;

    let bestScore = -1e9;
    let bestX = gx;
    let bestZ = gz;
    let accumX = 0;
    let accumZ = 0;
    let accumW = 0;

    for (let r = 0; r < NUM_STEER_RAYS; r++) {
      const rx = STEER_DIRS_X[r];
      const rz = STEER_DIRS_Z[r];

      // 1. Goal interest + heading momentum (prevents left-right jitter!) + side tie-breaker
      const goalDot = rx * gx + rz * gz;
      const momentumDot = rx * u.steerX + rz * u.steerZ;
      const biasDot = rx * biasX + rz * biasZ;
      const interest = goalDot * 1.15 + momentumDot * 0.28 + biasDot * 0.14;

      // 2. Danger evaluation against ALL nearby world/camp colliders (capsule lookahead sweep)
      let danger = 0;
      for (let c = 0; c < colliders.length; c++) {
        const col = colliders[c];
        const ox = col.x - u.pos.x;
        const oz = col.z - u.pos.z;
        const cDistSq = ox * ox + oz * oz;
        const cullR = col.r + maxCheckRadius;
        if (cDistSq > cullR * cullR) continue;

        // Project obstacle center onto ray [0, lookahead]
        const proj = ox * rx + oz * rz;
        if (proj < -col.r * 0.45 || proj > lookahead + col.r) continue;

        const clampedT = clamp(proj, 0, lookahead);
        const closestX = rx * clampedT - ox;
        const closestZ = rz * clampedT - oz;
        const perpDist = Math.hypot(closestX, closestZ);
        const safeDist = col.r + agentClearance;

        if (perpDist < safeDist) {
          // Stronger penalty when obstacle is closer AND directly blocks this ray
          const penetration = (safeDist - perpDist) / safeDist;
          const proxWeight = 1.0 - clamp(clampedT / (lookahead + 0.5), 0, 0.72);
          const dVal = (1.35 + penetration * 2.6) * (0.55 + proxWeight * 0.95);
          if (dVal > danger) danger = dVal;
        }
      }

      // 3. Soft squadmate clearance so samurai spread around each other gracefully
      for (let j = 0; j < units.length; j++) {
        const other = units[j];
        if (other === u || other.state === 'DEAD') continue;
        const ox = other.pos.x - u.pos.x;
        const oz = other.pos.z - u.pos.z;
        const oDistSq = ox * ox + oz * oz;
        if (oDistSq > 11.5) continue;
        const proj = ox * rx + oz * rz;
        if (proj < 0 || proj > 2.4) continue;
        const perp = Math.hypot(rx * proj - ox, rz * proj - oz);
        if (perp < 1.25) {
          const dTeam = ((1.25 - perp) / 1.25) * 0.9;
          if (dTeam > danger) danger = dTeam;
        }
      }

      const score = interest - danger;
      if (score > bestScore) {
        bestScore = score;
        bestX = rx;
        bestZ = rz;
      }
      if (score > 0.05) {
        const w = score * score;
        accumX += rx * w;
        accumZ += rz * w;
        accumW += w;
      }
    }

    let chosenX = bestX;
    let chosenZ = bestZ;
    if (accumW > 0.001) {
      const aLen = Math.hypot(accumX, accumZ);
      if (aLen > 0.001) {
        // Blend weighted open corridor with peak clear ray so steering is silky smooth
        chosenX = lerp(accumX / aLen, bestX, 0.55);
        chosenZ = lerp(accumZ / aLen, bestZ, 0.55);
      }
    }

    const cLen = Math.hypot(chosenX, chosenZ) || 1;
    chosenX /= cLen;
    chosenZ /= cLen;

    // Smooth steering direction so the samurai curves fluidly around corners
    const turnAlpha = 1 - Math.exp(-9.5 * dt);
    u.steerX = lerp(u.steerX, chosenX, turnAlpha);
    u.steerZ = lerp(u.steerZ, chosenZ, turnAlpha);
    const sLen = Math.hypot(u.steerX, u.steerZ) || 1;
    u.steerX /= sLen;
    u.steerZ /= sLen;

    _steerOut.x = u.steerX;
    _steerOut.z = u.steerZ;
  }

  /** Pushes a world point safely clear of any camp/world colliders for cinematic formation spots */
  function pushPointClearOfColliders(pos: THREE.Vector3, colliders: Collider[], clearance = 0.72) {
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < colliders.length; c++) {
        const col = colliders[c];
        const dx = pos.x - col.x;
        const dz = pos.z - col.z;
        const minDist = col.r + clearance;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist) {
          const dist = Math.sqrt(dSq);
          if (dist > 0.001) {
            pos.x = col.x + (dx / dist) * minDist;
            pos.z = col.z + (dz / dist) * minDist;
          } else {
            pos.x = col.x + minDist;
          }
        }
      }
    }
    const maxCoord = CONFIG.WORLD_HALF - 16;
    pos.x = clamp(pos.x, -maxCoord, maxCoord);
    pos.z = clamp(pos.z, -maxCoord, maxCoord);
    pos.y = getTerrainHeight(pos.x, pos.z);
  }

  function alertEntireSquad() {
    let anyNewlyAlerted = false;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'DEAD') continue;
      if (!u.alerted) {
        u.alerted = true;
        u.alertMarkTimer = 0.85;
        if (u.state === 'PATROL' || u.state === 'IDLE_GUARD' || u.state === 'RETURNING') {
          u.state = 'ALERT';
          u.stateDuration = 0.44 + i * 0.06;
          u.stateTimer = u.stateDuration;
        }
        anyNewlyAlerted = true;
      }
    }
    if (anyNewlyAlerted && groupAlertSoundCooldown <= 0) {
      callbacks.audio.playSamuraiUnsheathe(false);
      groupAlertSoundCooldown = 3.0;
    }
  }

  function enterState(u: SamuraiUnit, next: SamuraiState, duration: number) {
    u.state = next;
    u.stateDuration = Math.max(0.01, duration);
    u.stateTimer = duration;
    u.attackHitChecked = false;
    u.attackVfxSpawned = false;
  }

  // =========================================================================
  // START & UPDATE 3-SAMURAI CINEMATIC COMBO ULTIMATE
  // =========================================================================
  function startSquadUltimate(
    playerPos: THREE.Vector3,
    playerYaw: number,
    colliders: Collider[],
  ): boolean {
    // STRICT REQUIREMENT: Only triggers when 3 or 4 Samurai are alive in the group!
    const livingAlerted: SamuraiUnit[] = [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state !== 'DEAD' && u.alerted) {
        livingAlerted.push(u);
      }
    }
    if (livingAlerted.length < 3) return false;

    // Pick 3 distinct attackers with best dramatic roles:
    // Actor 0 (Strike 1 - Right Rush): Scout > Ronin > Vanguard > Captain
    // Actor 1 (Strike 2 - Left Ambush): Ronin > Vanguard > Scout > Captain
    // Actor 2 (Strike 3 - Aerial Jump Finisher): Captain > Vanguard > Ronin > Scout
    const pickByPriority = (pool: SamuraiUnit[], order: SamuraiVariantId[]): SamuraiUnit => {
      for (const id of order) {
        const idx = pool.findIndex((x) => x.id === id);
        if (idx >= 0) return pool.splice(idx, 1)[0];
      }
      return pool.splice(0, 1)[0];
    };

    const pool = [...livingAlerted];
    const actor3 = pickByPriority(pool, ['captain', 'vanguard', 'ronin', 'scout']);
    const actor1 = pickByPriority(pool, ['scout', 'ronin', 'vanguard', 'captain']);
    const actor2 = pickByPriority(pool, ['ronin', 'vanguard', 'scout', 'captain']);
    const spectator = pool.length > 0 ? pool[0] : null;

    squadUlt.active = true;
    squadUlt.phase = 'SETUP';
    squadUlt.phaseDuration = 0.72;
    squadUlt.phaseTimer = 0.72;
    squadUlt.combatTension = 0;
    squadUlt.countersLanded = 0;
    squadUlt.currentStrikeCountered = false;
    squadUlt.currentStrikeResolved = false;
    squadUlt.confidenceSurge = false;
    squadUlt.confidenceCalloutShown = false;
    squadUlt.leapBurstSpawned = false;

    squadUlt.anchorPos.copy(playerPos);
    squadUlt.baseFwdX = Math.sin(playerYaw);
    squadUlt.baseFwdZ = Math.cos(playerYaw);
    const rightX = -squadUlt.baseFwdZ;
    const rightZ = squadUlt.baseFwdX;

    squadUlt.actors = [actor1, actor2, actor3];
    squadUlt.spectator = spectator;

    // Compute clean triangular formation starting spots + close strike spots around Kael
    // Actor 1: Front-Right flank
    squadUlt.actorStartPos[0].set(
      playerPos.x + squadUlt.baseFwdX * 4.5 + rightX * 3.8,
      playerPos.y,
      playerPos.z + squadUlt.baseFwdZ * 4.5 + rightZ * 3.8,
    );
    pushPointClearOfColliders(squadUlt.actorStartPos[0], colliders);
    squadUlt.actorStrikePos[0].set(
      playerPos.x + squadUlt.baseFwdX * 1.45 + rightX * 1.05,
      playerPos.y,
      playerPos.z + squadUlt.baseFwdZ * 1.45 + rightZ * 1.05,
    );
    squadUlt.actorStrikePos[0].y = getTerrainHeight(
      squadUlt.actorStrikePos[0].x,
      squadUlt.actorStrikePos[0].z,
    );

    // Actor 2: Left-Side flank ambush
    squadUlt.actorStartPos[1].set(
      playerPos.x + squadUlt.baseFwdX * 1.2 - rightX * 5.6,
      playerPos.y,
      playerPos.z + squadUlt.baseFwdZ * 1.2 - rightZ * 5.6,
    );
    pushPointClearOfColliders(squadUlt.actorStartPos[1], colliders);
    squadUlt.actorStrikePos[1].set(
      playerPos.x + squadUlt.baseFwdX * 0.45 - rightX * 1.65,
      playerPos.y,
      playerPos.z + squadUlt.baseFwdZ * 0.45 - rightZ * 1.65,
    );
    squadUlt.actorStrikePos[1].y = getTerrainHeight(
      squadUlt.actorStrikePos[1].x,
      squadUlt.actorStrikePos[1].z,
    );

    // Actor 3: Elevated leap origin straight ahead-center for dramatic skyward aerial dive!
    squadUlt.actorStartPos[2].set(
      playerPos.x + squadUlt.baseFwdX * 6.2 - rightX * 0.6,
      playerPos.y,
      playerPos.z + squadUlt.baseFwdZ * 6.2 - rightZ * 0.6,
    );
    pushPointClearOfColliders(squadUlt.actorStartPos[2], colliders);
    squadUlt.actorStrikePos[2].set(
      playerPos.x + squadUlt.baseFwdX * 1.55,
      playerPos.y,
      playerPos.z + squadUlt.baseFwdZ * 1.55,
    );
    squadUlt.actorStrikePos[2].y = getTerrainHeight(
      squadUlt.actorStrikePos[2].x,
      squadUlt.actorStrikePos[2].z,
    );

    // Put all 3 actors + optional spectator into controlled ULT_ACTOR state
    for (let k = 0; k < 3; k++) {
      const a = squadUlt.actors[k];
      if (!a) continue;
      a.state = 'ULT_ACTOR';
      a.ultJumpY = 0;
      a.ultPose = 'guard';
      a.knockVel.set(0, 0, 0);
      a.evadeIFrames = 0;
      a.moveSpeedNorm = 0;
      // Subtle arrival dash burst
      _hitImpactPos.set(a.pos.x, a.pos.y + 0.5, a.pos.z);
      callbacks.vfx.spawnBurst(_hitImpactPos, a.preset.slashColor, 8, 1.6);
    }
    if (spectator) {
      spectator.state = 'ULT_ACTOR';
      spectator.ultJumpY = 0;
      spectator.ultPose = 'guard';
      spectator.knockVel.set(0, 0, 0);
    }

    squadUlt.desiredPlayerYaw = Math.atan2(
      squadUlt.actorStartPos[0].x - playerPos.x,
      squadUlt.actorStartPos[0].z - playerPos.z,
    );

    callbacks.audio.playSamuraiUnsheathe(true);
    callbacks.audio.playSamuraiClash(false);
    callbacks.vfx.triggerShake(0.18);
    return true;
  }

  function finishSquadUltimate() {
    squadUlt.active = false;
    squadUlt.phase = 'NONE';
    squadUlt.cooldown = 30.0;
    squadUlt.combatTension = 0;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'ULT_ACTOR') {
        u.ultJumpY = 0;
        u.rig.katanaGlint.visible = false;
        if (u.hp <= 0) {
          u.state = 'DEAD';
        } else {
          u.attackCooldown = 1.6 + i * 0.35;
          enterState(u, 'RETREAT_SPACE', 0.9);
        }
      }
    }
    squadUlt.actors = [null, null, null];
    squadUlt.spectator = null;
  }

  function abortUlt() {
    if (!squadUlt.active) return;
    finishSquadUltimate();
  }

  function advanceUltPhase(next: SamuraiUltPhase, duration: number) {
    squadUlt.phase = next;
    squadUlt.phaseDuration = Math.max(0.01, duration);
    squadUlt.phaseTimer = duration;
    squadUlt.currentStrikeCountered = false;
    squadUlt.currentStrikeResolved = false;
  }

  function triggerUltCounter(): boolean {
    if (!squadUlt.active) return false;
    const p = squadUlt.phase;
    if (p !== 'STRIKE_1_SLOWMO' && p !== 'STRIKE_2_SLOWMO' && p !== 'STRIKE_3_SLOWMO') {
      return false;
    }
    if (squadUlt.currentStrikeCountered) return false;

    const strikeIdx = p === 'STRIKE_1_SLOWMO' ? 0 : p === 'STRIKE_2_SLOWMO' ? 1 : 2;
    const actor = squadUlt.actors[strikeIdx];
    squadUlt.currentStrikeCountered = true;
    squadUlt.countersLanded++;

    const isFinal = strikeIdx === 2;
    const perfectAllThree = isFinal && squadUlt.countersLanded >= 3;

    // Realistic Steel-on-Steel Parry Clash VFX & Audio!
    if (actor) {
      const midX = lerp(squadUlt.anchorPos.x, actor.pos.x, 0.55);
      const midZ = lerp(squadUlt.anchorPos.z, actor.pos.z, 0.55);
      _hitImpactPos.set(midX, squadUlt.anchorPos.y + 0.15, midZ);
      callbacks.vfx.spawnParryClash(_hitImpactPos, isFinal ? 0xfde047 : 0xbae6fd, isFinal);
      callbacks.vfx.spawnCombatCallout(
        actor.pos,
        perfectAllThree ? 'PERFECT PARRY!' : 'COUNTER!',
        isFinal ? 'guard-break' : 'parry',
      );
      if (isFinal) {
        callbacks.audio.playSamuraiClash(true);
        callbacks.audio.playCounterSlash();
      } else {
        callbacks.audio.playSamuraiClash(false);
      }

      // Compute knockback destination away from Kael
      const dx = actor.pos.x - squadUlt.anchorPos.x;
      const dz = actor.pos.z - squadUlt.anchorPos.z;
      const dLen = Math.hypot(dx, dz) || 1;
      squadUlt.actorKnockPos[strikeIdx].set(
        actor.pos.x + (dx / dLen) * (isFinal ? 4.4 : 3.2),
        actor.pos.y,
        actor.pos.z + (dz / dLen) * (isFinal ? 4.4 : 3.2),
      );
      actor.ultPose = 'parried';

      // Deal crisp counter-deflect damage to the parried samurai!
      const counterDmg = isFinal ? 48 : 26;
      applyDamageToUnit(actor, counterDmg, squadUlt.anchorPos, isFinal, true);
      if (actor.hp > 0) {
        actor.state = 'ULT_ACTOR'; // Keep inside controlled sequence cleanly until resolve finishes
      }

      // Bonus Aether shockwave if player parried ALL 3 strikes cleanly!
      if (perfectAllThree) {
        for (let k = 0; k < 2; k++) {
          const other = squadUlt.actors[k];
          if (other && other.state !== 'DEAD' && other.hp > 0) {
            applyDamageToUnit(other, 22, squadUlt.anchorPos, true, true);
            if (other.hp > 0) other.state = 'ULT_ACTOR';
          }
        }
      }

      callbacks.onPlayerUltCounter(actor.pos, strikeIdx + 1, perfectAllThree);
    }

    callbacks.vfx.hitStopTimer = isFinal ? 0.08 : 0.055;
    callbacks.vfx.triggerShake(isFinal ? 0.34 : 0.22);

    // Transition immediately into crisp parried-recoil resolution beat!
    if (strikeIdx === 0) {
      squadUlt.phase = 'STRIKE_1_RESOLVE';
      squadUlt.phaseDuration = 0.42;
      squadUlt.phaseTimer = 0.42;
      squadUlt.currentStrikeResolved = true;
    } else if (strikeIdx === 1) {
      squadUlt.phase = 'STRIKE_2_RESOLVE';
      squadUlt.phaseDuration = 0.42;
      squadUlt.phaseTimer = 0.42;
      squadUlt.currentStrikeResolved = true;
    } else {
      squadUlt.phase = 'STRIKE_3_RESOLVE';
      squadUlt.phaseDuration = 0.56;
      squadUlt.phaseTimer = 0.56;
      squadUlt.currentStrikeResolved = true;
    }

    ultSnapshot.justCounteredStrike = true;
    return true;
  }

  function updateSquadUltimate(
    rawDt: number,
    elapsed: number,
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    playerDead: boolean,
    colliders: Collider[],
  ) {
    ultSnapshot.justCounteredStrike = false;
    ultSnapshot.justGotHit = false;

    if (playerDead) {
      finishSquadUltimate();
      ultSnapshot.active = false;
      ultSnapshot.phase = 'NONE';
      ultSnapshot.counterWindowOpen = false;
      ultSnapshot.timeScale = 1.0;
      return;
    }

    squadUlt.anchorPos.copy(playerPos);
    const a1 = squadUlt.actors[0];
    const a2 = squadUlt.actors[1];
    const a3 = squadUlt.actors[2];

    const rightX = -squadUlt.baseFwdZ;
    const rightZ = squadUlt.baseFwdX;
    const fwdX = squadUlt.baseFwdX;
    const fwdZ = squadUlt.baseFwdZ;

    squadUlt.phaseTimer -= rawDt;
    const p = clamp(1 - squadUlt.phaseTimer / squadUlt.phaseDuration, 0, 1);

    let timeScale = 1.0;
    let strikeIndex = 0;
    let counterOpen = false;
    let counterProgress = 0;

    switch (squadUlt.phase) {
      case 'SETUP': {
        const ease = easeOutCubic(p);
        for (let k = 0; k < 3; k++) {
          const a = squadUlt.actors[k];
          if (!a || a.state === 'DEAD') continue;
          a.pos.lerp(squadUlt.actorStartPos[k], clamp(ease * 0.35 + rawDt * 8.5, 0, 1));
          a.pos.y = getTerrainHeight(a.pos.x, a.pos.z);
          a.yaw = Math.atan2(playerPos.x - a.pos.x, playerPos.z - a.pos.z);
          a.ultPose = 'guard';
          a.moveSpeedNorm = p < 0.75 ? 0.9 : 0.1;
        }
        // Wide establishing triangle shot framing Kael surrounded by the 3 Samurai
        ultSnapshot.camPos.set(
          playerPos.x - fwdX * 6.4 + rightX * 2.2,
          playerPos.y + 3.1,
          playerPos.z - fwdZ * 6.4 + rightZ * 2.2,
        );
        ultSnapshot.camLook.set(
          playerPos.x + fwdX * 1.4,
          playerPos.y + 1.35,
          playerPos.z + fwdZ * 1.4,
        );
        ultSnapshot.camFov = lerp(56, 51, ease);
        if (a1) {
          squadUlt.desiredPlayerYaw = Math.atan2(a1.pos.x - playerPos.x, a1.pos.z - playerPos.z);
        }

        if (squadUlt.phaseTimer <= 0) {
          advanceUltPhase('STRIKE_1_APPROACH', 0.36);
        }
        break;
      }

      // ---------------------------------------------------------------------
      // STRIKE 1: RIGHT-FLANK HIGH-SPEED RUSH SLASH (20 DMG)
      // ---------------------------------------------------------------------
      case 'STRIKE_1_APPROACH': {
        strikeIndex = 1;
        if (a1 && a1.state !== 'DEAD') {
          const k = easeOutCubic(p);
          a1.pos.lerpVectors(squadUlt.actorStartPos[0], squadUlt.actorStrikePos[0], k * 0.78);
          a1.pos.y = getTerrainHeight(a1.pos.x, a1.pos.z);
          a1.yaw = Math.atan2(playerPos.x - a1.pos.x, playerPos.z - a1.pos.z);
          a1.ultPose = p < 0.55 ? 'rush' : 'windup_r';
          a1.moveSpeedNorm = 1.05;
          squadUlt.desiredPlayerYaw = Math.atan2(a1.pos.x - playerPos.x, a1.pos.z - playerPos.z);

          // Dramatic low over-the-shoulder right-flank duel angle!
          ultSnapshot.camPos.set(
            playerPos.x - fwdX * 3.1 - rightX * 3.0,
            playerPos.y + 1.75,
            playerPos.z - fwdZ * 3.1 - rightZ * 3.0,
          );
          ultSnapshot.camLook.set(
            lerp(playerPos.x, a1.pos.x, 0.55),
            playerPos.y + 1.3,
            lerp(playerPos.z, a1.pos.z, 0.55),
          );
          ultSnapshot.camFov = lerp(52, 46, k);
        }

        if (squadUlt.phaseTimer <= 0) {
          callbacks.audio.playPerfectDodge();
          advanceUltPhase('STRIKE_1_SLOWMO', 0.96);
        }
        break;
      }

      case 'STRIKE_1_SLOWMO': {
        strikeIndex = 1;
        timeScale = 0.16;
        counterOpen = true;
        counterProgress = clamp(squadUlt.phaseTimer / squadUlt.phaseDuration, 0, 1);

        if (a1 && a1.state !== 'DEAD') {
          a1.pos.lerpVectors(
            squadUlt.actorStartPos[0],
            squadUlt.actorStrikePos[0],
            lerp(0.78, 0.96, p),
          );
          a1.pos.y = getTerrainHeight(a1.pos.x, a1.pos.z);
          a1.yaw = Math.atan2(playerPos.x - a1.pos.x, playerPos.z - a1.pos.z);
          a1.ultPose = 'windup_r';
          a1.moveSpeedNorm = 0.25;
          squadUlt.desiredPlayerYaw = Math.atan2(a1.pos.x - playerPos.x, a1.pos.z - playerPos.z);

          // Tight cinematic slow-mo dolly push-in on the incoming katana!
          ultSnapshot.camPos.set(
            playerPos.x - fwdX * (2.9 - p * 0.45) - rightX * (2.8 - p * 0.3),
            playerPos.y + 1.62,
            playerPos.z - fwdZ * (2.9 - p * 0.45) - rightZ * (2.8 - p * 0.3),
          );
          ultSnapshot.camLook.set(
            lerp(playerPos.x, a1.pos.x, 0.58),
            playerPos.y + 1.28,
            lerp(playerPos.z, a1.pos.z, 0.58),
          );
          ultSnapshot.camFov = lerp(46, 42, p);
        }

        if (squadUlt.phaseTimer <= 0) {
          // Player MISSED Counter 1 -> Execute Strike 1 Hit (20 DMG)!
          advanceUltPhase('STRIKE_1_RESOLVE', 0.44);
          if (a1 && a1.state !== 'DEAD') {
            a1.ultPose = 'slash_r';
            callbacks.audio.playSamuraiSlash('heavy');
            callbacks.vfx.spawnSlashArc(
              a1.pos,
              a1.yaw,
              2.8,
              a1.preset.slashColor,
              0.16,
              0.36,
              0.24,
              1,
              1.18,
            );
            callbacks.damagePlayer(20, true);
            ultSnapshot.justGotHit = true;
          }
          squadUlt.currentStrikeResolved = true;
        }
        break;
      }

      case 'STRIKE_1_RESOLVE': {
        strikeIndex = 1;
        if (a1 && a1.state !== 'DEAD') {
          if (squadUlt.currentStrikeCountered) {
            a1.pos.lerp(squadUlt.actorKnockPos[0], 1 - Math.exp(-10 * rawDt));
            pushPointClearOfColliders(a1.pos, colliders, 0.55);
            a1.ultPose = 'parried';
          } else {
            a1.ultPose = 'slash_r';
          }
          a1.moveSpeedNorm = 0;
        }
        ultSnapshot.camFov = lerp(42, 52, p);
        if (squadUlt.phaseTimer <= 0) {
          advanceUltPhase('STRIKE_2_APPROACH', 0.34);
        }
        break;
      }

      // ---------------------------------------------------------------------
      // STRIKE 2: LEFT-SIDE AMBUSH CROSS-SLASH (DIFFERENT CAMERA ANGLE, 20 DMG)
      // ---------------------------------------------------------------------
      case 'STRIKE_2_APPROACH': {
        strikeIndex = 2;
        if (a2 && a2.state !== 'DEAD') {
          const k = easeOutCubic(p);
          a2.pos.lerpVectors(squadUlt.actorStartPos[1], squadUlt.actorStrikePos[1], k * 0.78);
          a2.pos.y = getTerrainHeight(a2.pos.x, a2.pos.z);
          a2.yaw = Math.atan2(playerPos.x - a2.pos.x, playerPos.z - a2.pos.z);
          a2.ultPose = p < 0.55 ? 'rush' : 'windup_l';
          a2.moveSpeedNorm = 1.05;
          squadUlt.desiredPlayerYaw = Math.atan2(a2.pos.x - playerPos.x, a2.pos.z - playerPos.z);

          // Dramatic OPPOSITE side camera angle framing the left-flank ambush!
          ultSnapshot.camPos.set(
            playerPos.x + fwdX * 1.6 + rightX * 3.9,
            playerPos.y + 1.85,
            playerPos.z + fwdZ * 1.6 + rightZ * 3.9,
          );
          ultSnapshot.camLook.set(
            lerp(playerPos.x, a2.pos.x, 0.52),
            playerPos.y + 1.32,
            lerp(playerPos.z, a2.pos.z, 0.52),
          );
          ultSnapshot.camFov = lerp(52, 46, k);
        }

        if (squadUlt.phaseTimer <= 0) {
          callbacks.audio.playPerfectDodge();
          advanceUltPhase('STRIKE_2_SLOWMO', 0.92);
        }
        break;
      }

      case 'STRIKE_2_SLOWMO': {
        strikeIndex = 2;
        timeScale = 0.16;
        counterOpen = true;
        counterProgress = clamp(squadUlt.phaseTimer / squadUlt.phaseDuration, 0, 1);

        if (a2 && a2.state !== 'DEAD') {
          a2.pos.lerpVectors(
            squadUlt.actorStartPos[1],
            squadUlt.actorStrikePos[1],
            lerp(0.78, 0.96, p),
          );
          a2.pos.y = getTerrainHeight(a2.pos.x, a2.pos.z);
          a2.yaw = Math.atan2(playerPos.x - a2.pos.x, playerPos.z - a2.pos.z);
          a2.ultPose = 'windup_l';
          a2.moveSpeedNorm = 0.25;
          squadUlt.desiredPlayerYaw = Math.atan2(a2.pos.x - playerPos.x, a2.pos.z - playerPos.z);

          ultSnapshot.camPos.set(
            playerPos.x + fwdX * (1.4 - p * 0.4) + rightX * (3.7 - p * 0.45),
            playerPos.y + 1.65,
            playerPos.z + fwdZ * (1.4 - p * 0.4) + rightZ * (3.7 - p * 0.45),
          );
          ultSnapshot.camLook.set(
            lerp(playerPos.x, a2.pos.x, 0.55),
            playerPos.y + 1.28,
            lerp(playerPos.z, a2.pos.z, 0.55),
          );
          ultSnapshot.camFov = lerp(46, 42, p);
        }

        if (squadUlt.phaseTimer <= 0) {
          // Player MISSED Counter 2 -> Execute Strike 2 Hit (20 DMG)!
          advanceUltPhase('STRIKE_2_RESOLVE', 0.44);
          if (a2 && a2.state !== 'DEAD') {
            a2.ultPose = 'slash_l';
            callbacks.audio.playSamuraiSlash('heavy');
            callbacks.vfx.spawnSlashArc(
              a2.pos,
              a2.yaw,
              2.8,
              a2.preset.slashColor,
              -0.14,
              -0.36,
              0.24,
              -1,
              1.18,
            );
            callbacks.damagePlayer(20, true);
            ultSnapshot.justGotHit = true;
          }
          squadUlt.currentStrikeResolved = true;
        }
        break;
      }

      case 'STRIKE_2_RESOLVE': {
        strikeIndex = 2;
        if (a2 && a2.state !== 'DEAD') {
          if (squadUlt.currentStrikeCountered) {
            a2.pos.lerp(squadUlt.actorKnockPos[1], 1 - Math.exp(-10 * rawDt));
            pushPointClearOfColliders(a2.pos, colliders, 0.55);
            a2.ultPose = 'parried';
          } else {
            a2.ultPose = 'slash_l';
          }
          a2.moveSpeedNorm = 0;
        }
        ultSnapshot.camFov = lerp(42, 54, p);
        if (squadUlt.phaseTimer <= 0) {
          // Check Confidence Surge right before Strike 3 Leap!
          // If player failed to counter BOTH Strike 1 AND Strike 2 -> Confidence Surge (45 DMG)!
          squadUlt.confidenceSurge = squadUlt.countersLanded === 0;
          squadUlt.confidenceCalloutShown = false;
          squadUlt.leapBurstSpawned = false;
          advanceUltPhase('STRIKE_3_LEAP', 0.56);
        }
        break;
      }

      // ---------------------------------------------------------------------
      // STRIKE 3: AERIAL LEAPING FINISHER (20 DMG, OR 45 DMG CONFIDENCE SURGE!)
      // ---------------------------------------------------------------------
      case 'STRIKE_3_LEAP': {
        strikeIndex = 3;
        if (a3 && a3.state !== 'DEAD') {
          const k = easeOutCubic(p);
          a3.pos.lerpVectors(squadUlt.actorStartPos[2], squadUlt.actorStrikePos[2], k * 0.72);
          const groundY = getTerrainHeight(a3.pos.x, a3.pos.z);
          // Soaring high-arc anime samurai jump peaking at +3.65m above terrain!
          a3.ultJumpY = Math.sin(k * Math.PI * 0.62) * 3.65;
          a3.pos.y = groundY + a3.ultJumpY;
          a3.yaw = Math.atan2(playerPos.x - a3.pos.x, playerPos.z - a3.pos.z);
          a3.ultPose = p < 0.48 ? 'leap_up' : 'leap_dive';
          a3.moveSpeedNorm = 0;
          squadUlt.desiredPlayerYaw = Math.atan2(a3.pos.x - playerPos.x, a3.pos.z - playerPos.z);

          if (!squadUlt.leapBurstSpawned) {
            squadUlt.leapBurstSpawned = true;
            callbacks.audio.playJump();
            _hitImpactPos.set(a3.pos.x, groundY + 0.15, a3.pos.z);
            callbacks.vfx.spawnBurst(_hitImpactPos, 0xe2e8f0, 10, 1.8);
          }

          if (squadUlt.confidenceSurge && !squadUlt.confidenceCalloutShown && p > 0.35) {
            squadUlt.confidenceCalloutShown = true;
            callbacks.audio.playSamuraiClash(true);
            callbacks.audio.playBossRoar();
            callbacks.vfx.spawnBurst(a3.pos, 0xf43f5e, 18, 2.4);
            callbacks.vfx.spawnBurst(a3.pos, 0xfde047, 12, 1.9);
            callbacks.vfx.spawnCombatCallout(a3.pos, 'CONFIDENCE SURGE', 'guard-break');
            callbacks.vfx.triggerShake(0.22);
          }

          // Dramatic Low-Angle Skyward Hero Shot looking UP at leaping Samurai #3!
          ultSnapshot.camPos.set(
            playerPos.x - fwdX * 3.6 + rightX * 3.1,
            playerPos.y + 1.05,
            playerPos.z - fwdZ * 3.6 + rightZ * 3.1,
          );
          ultSnapshot.camLook.set(
            lerp(playerPos.x, a3.pos.x, 0.65),
            lerp(playerPos.y + 1.5, a3.pos.y + 0.85, 0.72),
            lerp(playerPos.z, a3.pos.z, 0.65),
          );
          ultSnapshot.camFov = lerp(54, 48, k);
        }

        if (squadUlt.phaseTimer <= 0) {
          callbacks.audio.playPerfectDodge();
          advanceUltPhase('STRIKE_3_SLOWMO', 0.98);
        }
        break;
      }

      case 'STRIKE_3_SLOWMO': {
        strikeIndex = 3;
        timeScale = 0.14;
        counterOpen = true;
        counterProgress = clamp(squadUlt.phaseTimer / squadUlt.phaseDuration, 0, 1);

        if (a3 && a3.state !== 'DEAD') {
          a3.pos.lerpVectors(
            squadUlt.actorStartPos[2],
            squadUlt.actorStrikePos[2],
            lerp(0.72, 0.96, p),
          );
          const groundY = getTerrainHeight(a3.pos.x, a3.pos.z);
          // Plunging down in razor-sharp slow-motion toward Kael's head!
          a3.ultJumpY = lerp(3.45, 0.95, p);
          a3.pos.y = groundY + a3.ultJumpY;
          a3.yaw = Math.atan2(playerPos.x - a3.pos.x, playerPos.z - a3.pos.z);
          a3.ultPose = 'leap_dive';
          squadUlt.desiredPlayerYaw = Math.atan2(a3.pos.x - playerPos.x, a3.pos.z - playerPos.z);

          // Dramatic low-angle push-in tracking the plunging katana!
          ultSnapshot.camPos.set(
            playerPos.x - fwdX * (3.4 - p * 0.4) + rightX * (2.9 - p * 0.35),
            playerPos.y + lerp(1.0, 1.38, p),
            playerPos.z - fwdZ * (3.4 - p * 0.4) + rightZ * (2.9 - p * 0.35),
          );
          ultSnapshot.camLook.set(
            lerp(playerPos.x, a3.pos.x, 0.56),
            lerp(a3.pos.y + 0.5, playerPos.y + 1.35, p * 0.7),
            lerp(playerPos.z, a3.pos.z, 0.56),
          );
          ultSnapshot.camFov = lerp(48, 41, p);
        }

        if (squadUlt.phaseTimer <= 0) {
          // Player MISSED Final Aerial Counter -> Heavy Slam (45 DMG if Confidence Surge, else 20 DMG)!
          advanceUltPhase('STRIKE_3_RESOLVE', 0.62);
          if (a3 && a3.state !== 'DEAD') {
            a3.ultJumpY = 0;
            a3.pos.y = getTerrainHeight(a3.pos.x, a3.pos.z);
            a3.ultPose = 'slash_down';
            const finalDmg = squadUlt.confidenceSurge ? 45 : 20;
            const slashColor = squadUlt.confidenceSurge ? 0xf43f5e : a3.preset.slashColor;

            callbacks.audio.playBossSlam();
            callbacks.audio.playSamuraiSlash('heavy');
            callbacks.vfx.spawnSlashArc(
              a3.pos,
              a3.yaw,
              squadUlt.confidenceSurge ? 3.5 : 2.9,
              slashColor,
              0.08,
              Math.PI * 0.48,
              0.28,
              1,
              1.25,
            );
            _hitImpactPos.set(playerPos.x, playerPos.y + 0.2, playerPos.z);
            callbacks.vfx.spawnBurst(_hitImpactPos, slashColor, squadUlt.confidenceSurge ? 26 : 16, 2.8);
            if (squadUlt.confidenceSurge) {
              callbacks.vfx.spawnBurst(_hitImpactPos, 0xfde047, 16, 2.4);
            }
            callbacks.vfx.triggerShake(squadUlt.confidenceSurge ? 0.52 : 0.32);
            callbacks.damagePlayer(finalDmg, true);
            ultSnapshot.justGotHit = true;
          }
          squadUlt.currentStrikeResolved = true;
        }
        break;
      }

      case 'STRIKE_3_RESOLVE': {
        strikeIndex = 3;
        if (a3 && a3.state !== 'DEAD') {
          if (squadUlt.currentStrikeCountered) {
            a3.ultJumpY = lerp(a3.ultJumpY, 0, 1 - Math.exp(-12 * rawDt));
            a3.pos.lerp(squadUlt.actorKnockPos[2], 1 - Math.exp(-9 * rawDt));
            pushPointClearOfColliders(a3.pos, colliders, 0.55);
            a3.pos.y = getTerrainHeight(a3.pos.x, a3.pos.z) + a3.ultJumpY;
            a3.ultPose = 'parried';
          } else {
            a3.ultJumpY = 0;
            a3.pos.y = getTerrainHeight(a3.pos.x, a3.pos.z);
            a3.ultPose = 'slash_down';
          }
        }
        ultSnapshot.camFov = lerp(42, 56, p);
        if (squadUlt.phaseTimer <= 0) {
          advanceUltPhase('OUTRO', 0.36);
        }
        break;
      }

      case 'OUTRO': {
        ultSnapshot.camPos.set(
          playerPos.x - fwdX * 5.6,
          playerPos.y + 2.8,
          playerPos.z - fwdZ * 5.6,
        );
        ultSnapshot.camLook.set(playerPos.x, playerPos.y + 1.35, playerPos.z);
        ultSnapshot.camFov = lerp(56, CONFIG.BASE_FOV, p);
        if (squadUlt.phaseTimer <= 0) {
          finishSquadUltimate();
        }
        break;
      }
    }

    // Update transforms & cinematic poses for all 4 Samurai during the ultimate!
    const animDt = rawDt * (timeScale < 0.5 ? 0.25 : 1.0);
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'DEAD') {
        updateUnitAnimation(u, rawDt, elapsed);
        continue;
      }
      u.rig.group.position.copy(u.pos);
      u.rig.group.rotation.y = u.yaw;
      // Keep contact shadow anchored cleanly to ground even during Samurai #3's high aerial leap!
      u.rig.contactShadow.position.y = 0.04 - u.ultJumpY;
      const airShadowScale = clamp(1 - u.ultJumpY * 0.14, 0.42, 1.0);
      u.rig.contactShadow.scale.setScalar(airShadowScale);

      updateUnitAnimation(u, animDt, elapsed);

      // Fiery crimson glow on Samurai #3 during Confidence Surge!
      if (
        u === a3 &&
        squadUlt.confidenceSurge &&
        (squadUlt.phase === 'STRIKE_3_LEAP' || squadUlt.phase === 'STRIKE_3_SLOWMO')
      ) {
        const pulse = 0.35 + Math.sin(elapsed * 22) * 0.2;
        for (let m = 0; m < u.rig.flashMaterials.length; m++) {
          u.rig.flashMaterials[m].emissive.copy(_emissiveCrimson);
          u.rig.flashMaterials[m].emissiveIntensity = pulse;
        }
      }

      // Keep overhead HP bar oriented to cinematic camera
      u.rig.hpBarGroup.visible = true;
      u.rig.hpBarGroup.quaternion.copy(camera.quaternion);
      const hpRatio = clamp(u.hp / u.maxHp, 0.001, 1);
      u.rig.hpBarFill.scale.x = hpRatio;
      u.rig.hpBarFill.position.x = -u.rig.hpBarScaleWidth * 0.5 * (1 - hpRatio);
      u.rig.hpBarFillMat.color.setHex(hpRatio < 0.3 ? 0xf59e0b : 0xef4444);
    }

    ultSnapshot.active = squadUlt.active;
    ultSnapshot.phase = squadUlt.phase;
    ultSnapshot.strikeIndex = strikeIndex;
    ultSnapshot.counterWindowOpen = counterOpen;
    ultSnapshot.counterProgress = counterProgress;
    ultSnapshot.confidenceSurge = squadUlt.confidenceSurge && strikeIndex === 3;
    ultSnapshot.desiredPlayerYaw = squadUlt.desiredPlayerYaw;
    ultSnapshot.timeScale = timeScale;
  }

  function startArchetypeAttack(u: SamuraiUnit, distToPlayer: number) {
    if (u.id === 'ronin' && distToPlayer > 3.1 && distToPlayer < 7.6) {
      u.moveKind = 'iai_dash';
      u.pendingComboFollowup = false;
      enterState(u, 'IAI_CHARGE', 0.56);
      callbacks.audio.playSamuraiUnsheathe(true);
      return;
    }

    if (u.id === 'vanguard') {
      u.moveKind = 'overhead_heavy';
      u.pendingComboFollowup = false;
      enterState(u, 'ATTACK_WINDUP', 0.62);
      return;
    }

    if (u.id === 'scout') {
      u.moveKind = 'twin_1';
      u.pendingComboFollowup = true;
      enterState(u, 'ATTACK_WINDUP', 0.34);
      return;
    }

    u.moveKind = 'kesa_1';
    u.pendingComboFollowup = u.id === 'captain' || Math.random() < 0.55;
    enterState(u, 'ATTACK_WINDUP', 0.44);
  }

  function triggerReactiveDodge(
    u: SamuraiUnit,
    playerPos: THREE.Vector3,
    preferSidestep: boolean,
  ) {
    const awayX = u.pos.x - playerPos.x;
    const awayZ = u.pos.z - playerPos.z;
    const len = Math.hypot(awayX, awayZ) || 1;
    const nx = awayX / len;
    const nz = awayZ / len;

    if (preferSidestep) {
      u.evadeSideSign = u.strafeDir;
      u.strafeDir = u.strafeDir === 1 ? -1 : 1;
      const tanX = -nz * u.evadeSideSign;
      const tanZ = nx * u.evadeSideSign;
      const dx = tanX * 0.86 + nx * 0.5;
      const dz = tanZ * 0.86 + nz * 0.5;
      const dLen = Math.hypot(dx, dz) || 1;
      u.evadeDirX = dx / dLen;
      u.evadeDirZ = dz / dLen;
      enterState(u, 'EVADE_SIDESTEP', 0.34);
      u.evadeIFrames = 0.25;
      u.dodgeCooldown = u.id === 'scout' ? 3.5 : 4.8;
    } else {
      u.evadeDirX = nx;
      u.evadeDirZ = nz;
      enterState(u, 'EVADE_BACKSTEP', 0.36);
      u.evadeIFrames = 0.26;
      u.dodgeCooldown = u.id === 'ronin' ? 4.3 : u.id === 'captain' ? 5.0 : 6.4;
    }

    callbacks.audio.playDash();
    _hitImpactPos.set(u.pos.x, u.pos.y + 0.15, u.pos.z);
    callbacks.vfx.spawnBurst(_hitImpactPos, 0xe2e8f0, 7, 1.35);
  }

  function applyDamageToUnit(
    u: SamuraiUnit,
    dmg: number,
    sourcePos: THREE.Vector3,
    isHeavy: boolean,
    isCounter: boolean,
  ): boolean {
    if (u.state === 'DEAD') return false;

    if (u.evadeIFrames > 0 && !isCounter) {
      return false;
    }

    u.hp = Math.max(0, u.hp - dmg);
    u.hitFlashTimer = 0.14;
    alertEntireSquad();

    const dx = u.pos.x - sourcePos.x;
    const dz = u.pos.z - sourcePos.z;
    const len = Math.hypot(dx, dz) || 1;
    const weightScale = u.id === 'vanguard' ? 0.65 : u.id === 'captain' ? 0.82 : 1.0;
    const pushStrength = (isCounter ? 7.6 : isHeavy ? 6.0 : 3.9) * weightScale;
    u.knockVel.set((dx / len) * pushStrength, 0, (dz / len) * pushStrength);

    _hitImpactPos.set(u.pos.x, u.pos.y + 1.15, u.pos.z);
    callbacks.vfx.spawnBurst(
      _hitImpactPos,
      isCounter ? 0xfde047 : 0xfbbf24,
      isHeavy ? 14 : 9,
      isHeavy ? 2.1 : 1.5,
    );
    callbacks.vfx.spawnBurst(_hitImpactPos, 0xffffff, 5, 1.4);
    callbacks.vfx.spawnDamageNumber(u.pos, Math.round(dmg), isHeavy || isCounter ? 'crit' : 'normal');

    if (u.hp <= 0) {
      u.state = 'DEAD';
      u.ultJumpY = 0;
      u.deathTimer = 0;
      u.respawnTimer = SQUAD_RESPAWN_DELAY;
      u.alerted = false;
      u.alertMarkTimer = 0;
      u.rig.alertMark.visible = false;
      u.rig.katanaGlint.visible = false;
      u.rig.hpBarGroup.visible = false;
      callbacks.vfx.spawnBurst(_hitImpactPos, u.preset.slashColor, 18, 2.4);
      callbacks.vfx.triggerShake(0.24);
      callbacks.onSamuraiDefeated(u.preset, u.pos);
    } else if (u.state !== 'ULT_ACTOR') {
      const hasPoise =
        u.id === 'vanguard' &&
        (u.state === 'ATTACK_WINDUP' || u.state === 'ATTACK_SLASH') &&
        !isHeavy &&
        !isCounter;
      if (!hasPoise && (u.state !== 'ATTACK_SLASH' || isCounter)) {
        enterState(u, 'HIT_STUN', isCounter ? 0.42 : isHeavy ? 0.32 : 0.22);
      }
    }
    return true;
  }

  function respawnUnit(u: SamuraiUnit) {
    u.hp = u.maxHp;
    u.pos.copy(u.homePos);
    u.pos.y = getTerrainHeight(u.pos.x, u.pos.z);
    u.knockVel.set(0, 0, 0);
    u.yaw = u.homeYaw;
    u.ultJumpY = 0;
    enterState(u, 'IDLE_GUARD', 2.0);
    u.alerted = false;
    u.deathTimer = 0;
    u.respawnTimer = 0;
    u.alertMarkTimer = 0;
    u.attackCooldown = 0.8;
    u.dodgeCooldown = 1.5;
    u.evadeIFrames = 0;
    u.rig.group.visible = true;
    u.rig.group.position.copy(u.pos);
    u.rig.group.rotation.set(0, u.yaw, 0);
    u.rig.bodyGroup.position.set(0, 0, 0);
    u.rig.bodyGroup.rotation.set(0, 0, 0);
    u.rig.pelvisGroup.position.y = 0.8;
    u.rig.pelvisGroup.rotation.set(0, 0, 0);
    u.rig.contactShadow.visible = true;
    u.rig.contactShadow.position.y = 0.04;
    u.rig.contactShadow.scale.setScalar(1.0);
    u.rig.hpBarGroup.visible = false;
    u.rig.alertMark.visible = false;
    u.rig.katanaGlint.visible = false;
  }

  function resolveCollisionsAndBounds(u: SamuraiUnit, colliders: Collider[]) {
    for (let j = 0; j < units.length; j++) {
      const other = units[j];
      if (other === u || other.state === 'DEAD') continue;
      const dx = u.pos.x - other.pos.x;
      const dz = u.pos.z - other.pos.z;
      const dist = Math.hypot(dx, dz);
      const minSep = 1.32;
      if (dist < minSep && dist > 0.0001) {
        const push = (minSep - dist) * 0.5;
        u.pos.x += (dx / dist) * push;
        u.pos.z += (dz / dist) * push;
      }
    }

    const enemyRadius = 0.52;
    for (let c = 0; c < colliders.length; c++) {
      const col = colliders[c];
      const dx = u.pos.x - col.x;
      const dz = u.pos.z - col.z;
      const minDist = col.r + enemyRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.00001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        u.pos.x += (dx / dist) * push;
        u.pos.z += (dz / dist) * push;
      }
    }

    const maxCoord = CONFIG.WORLD_HALF - 16;
    u.pos.x = clamp(u.pos.x, -maxCoord, maxCoord);
    u.pos.z = clamp(u.pos.z, -maxCoord, maxCoord);
    u.pos.y = getTerrainHeight(u.pos.x, u.pos.z);
  }

  function updateUnitAnimation(u: SamuraiUnit, dt: number, elapsed: number) {
    const r = u.rig;

    if (u.hitFlashTimer > 0) {
      u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
      const flashInt = (u.hitFlashTimer / 0.14) * 0.82;
      for (let m = 0; m < r.flashMaterials.length; m++) {
        r.flashMaterials[m].emissive.copy(_emissiveWhite);
        r.flashMaterials[m].emissiveIntensity = flashInt;
      }
    } else {
      for (let m = 0; m < r.flashMaterials.length; m++) {
        if (r.flashMaterials[m].emissiveIntensity > 0) {
          r.flashMaterials[m].emissive.copy(_emissiveZero);
          r.flashMaterials[m].emissiveIntensity = 0;
        }
      }
    }

    if (u.state === 'DEAD') {
      u.deathTimer += dt;
      const kRate = 1 - Math.exp(-12 * dt);
      r.katanaGlint.visible = false;

      if (u.deathTimer < 0.34) {
        const k = easeOutCubic(u.deathTimer / 0.34);
        r.bodyGroup.position.y = lerp(r.bodyGroup.position.y, -0.08 * k, kRate);
        r.torsoGroup.rotation.x = lerp(r.torsoGroup.rotation.x, -0.32 * k, kRate);
        r.torsoGroup.rotation.y = lerp(r.torsoGroup.rotation.y, 0.24 * k, kRate);
        r.headGroup.rotation.x = lerp(r.headGroup.rotation.x, -0.35 * k, kRate);
        r.rightArm.rotation.z = lerp(r.rightArm.rotation.z, 0.55 * k, kRate);
        r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, -0.78 * k, kRate);
      } else if (u.deathTimer < 0.88) {
        const k = easeInOutQuad((u.deathTimer - 0.34) / 0.54);
        r.bodyGroup.position.y = lerp(r.bodyGroup.position.y, lerp(-0.08, -0.36, k), kRate);
        r.pelvisGroup.rotation.x = lerp(r.pelvisGroup.rotation.x, 0.16 * k, kRate);
        r.torsoGroup.rotation.x = lerp(r.torsoGroup.rotation.x, lerp(-0.32, 0.38, k), kRate);
        r.headGroup.rotation.x = lerp(r.headGroup.rotation.x, 0.45 * k, kRate);
        r.leftLeg.rotation.x = lerp(r.leftLeg.rotation.x, -0.82 * k, kRate);
        r.leftShin.rotation.x = lerp(r.leftShin.rotation.x, 1.32 * k, kRate);
        r.rightLeg.rotation.x = lerp(r.rightLeg.rotation.x, 0.32 * k, kRate);
        r.rightShin.rotation.x = lerp(r.rightShin.rotation.x, 1.18 * k, kRate);
      } else {
        const k = easeOutCubic((u.deathTimer - 0.88) / 0.55);
        r.bodyGroup.position.y = lerp(r.bodyGroup.position.y, lerp(-0.36, -0.54, k), kRate);
        r.pelvisGroup.rotation.z = lerp(r.pelvisGroup.rotation.z, -1.32 * k, kRate);
        r.pelvisGroup.rotation.x = lerp(r.pelvisGroup.rotation.x, 0.28 * k, kRate);
        r.torsoGroup.rotation.x = lerp(r.torsoGroup.rotation.x, 0.18, kRate);
        r.rightArm.rotation.x = lerp(r.rightArm.rotation.x, -0.25, kRate);
        r.rightArm.rotation.z = lerp(r.rightArm.rotation.z, 0.8, kRate);
        r.leftArm.rotation.z = lerp(r.leftArm.rotation.z, -0.6, kRate);
      }

      if (u.deathTimer > 3.8) {
        const sinkT = clamp((u.deathTimer - 3.8) / 1.2, 0, 1);
        r.bodyGroup.position.y = lerp(-0.54, -1.6, sinkT);
        if (sinkT >= 1) {
          r.group.visible = false;
          r.contactShadow.visible = false;
        }
      }
      return;
    }

    const speed = u.moveSpeedNorm;
    const fwdAmt = Math.max(0, u.localVelFwd);
    const backAmt = Math.max(0, -u.localVelFwd);
    const sideAbs = Math.abs(u.localVelSide);
    const sideSign = u.localVelSide >= 0 ? 1 : -1;
    const actualSpeedMps = Math.hypot(u.localVelFwd, u.localVelSide) * 4.3;

    if (speed > 0.04) {
      const freq = lerp(6.8, 10.6, smoothstep01((speed - 0.32) / 0.45));
      u.walkPhase += dt * freq * clamp(speed, 0.35, 1.35);
    }
    if (actualSpeedMps > 0.12) {
      // Exact 1:1 ground-speed-locked footstep phase (zero foot-skating!)
      // Half-stride length at legAmp=0.56 is ~0.83m; at backstep legAmp=0.42 is ~0.64m
      u.strafePhase += dt * (actualSpeedMps / 0.83) * Math.PI;
      u.backPhase += dt * (actualSpeedMps / 0.64) * Math.PI;
    }

    const runBlend = smoothstep01((fwdAmt - 0.32) / 0.38);
    const stride = Math.sin(u.walkPhase) * clamp(speed, 0, 1);
    const strideCos = Math.cos(u.walkPhase) * clamp(speed, 0, 1);
    const breathe = Math.sin(elapsed * 2.1 + u.homeYaw * 3.1);
    const slowSway = Math.sin(elapsed * 0.9 + u.homeYaw * 2.2);

    r.pelvisGroup.position.y = 0.8;

    let blendRate = 14.5;
    let bodyY = 0;
    let bodyPitch = 0;
    let bodyRoll = 0;
    let pelvisX = 0;
    let pelvisY = 0;
    let pelvisZ = 0;
    let torsoX = 0;
    let torsoY = 0;
    let torsoZ = 0;
    let headX = 0;
    let headY = 0;

    let lLegX = -0.07;
    let lLegZ = -0.04;
    let lShinX = 0.14;
    let rLegX = 0.07;
    let rLegZ = 0.04;
    let rShinX = 0.12;

    let lArmX = 0.04;
    let lArmY = 0;
    let lArmZ = -0.1;
    let lForeX = -0.24;

    let rArmX = 0.16;
    let rArmY = 0;
    let rArmZ = 0.13;
    let rForeX = -0.28;
    let katanaX = DEFAULT_KATANA_X + 0.14;
    let katanaY = 0;
    let katanaZ = 0.06;
    let showGlint = false;

    if (u.state === 'ULT_ACTOR') {
      // Bespoke High-Impact Cinematic Squad Ultimate Poses!
      blendRate = 24.0;
      if (u.ultPose === 'guard') {
        bodyY = -0.11;
        pelvisY = 0.24;
        torsoX = 0.16;
        torsoY = 0.22;
        headY = -0.3;
        lLegX = -0.32;
        lShinX = 0.44;
        rLegX = 0.28;
        rShinX = 0.36;
        lArmX = -0.64;
        lArmY = 0.48;
        lForeX = -0.84;
        rArmX = -0.5;
        rArmY = -0.3;
        rArmZ = 0.24;
        rForeX = -0.7;
        katanaX = DEFAULT_KATANA_X - 0.12;
        katanaZ = -0.2;
      } else if (u.ultPose === 'rush') {
        bodyY = -0.14;
        bodyPitch = 0.16;
        torsoX = 0.36;
        torsoY = -0.26;
        headX = -0.3;
        lLegX = stride * 0.92;
        rLegX = -stride * 0.92;
        lShinX = Math.max(0, -strideCos) * 1.1 + 0.15;
        rShinX = Math.max(0, strideCos) * 1.1 + 0.15;
        lArmX = -0.86;
        lForeX = -0.92;
        rArmX = 0.72;
        rArmZ = 0.28;
        rForeX = -0.36;
        katanaX = DEFAULT_KATANA_X + 0.46;
      } else if (u.ultPose === 'windup_r') {
        showGlint = true;
        bodyY = -0.15;
        torsoX = -0.08;
        torsoY = -0.68;
        headY = 0.48;
        lLegX = -0.36;
        lShinX = 0.52;
        rLegX = 0.38;
        rShinX = 0.36;
        rArmX = -2.32;
        rArmY = -0.32;
        rArmZ = 0.48;
        rForeX = -0.48;
        katanaX = DEFAULT_KATANA_X - 0.48;
        katanaZ = -0.22;
        lArmX = -1.72;
        lArmY = 0.62;
        lForeX = -0.68;
      } else if (u.ultPose === 'windup_l') {
        showGlint = true;
        bodyY = -0.16;
        torsoX = 0.22;
        torsoY = 0.72;
        headY = -0.52;
        lLegX = -0.34;
        lShinX = 0.52;
        rLegX = 0.38;
        rShinX = 0.38;
        rArmX = -0.92;
        rArmY = 0.88;
        rArmZ = -0.28;
        rForeX = -0.56;
        katanaX = DEFAULT_KATANA_X + 0.12;
        katanaZ = 1.08;
        lArmX = -0.78;
        lArmY = 0.26;
        lForeX = -0.75;
      } else if (u.ultPose === 'leap_up') {
        showGlint = squadUlt.confidenceSurge;
        bodyPitch = -0.16;
        torsoX = -0.22;
        lLegX = -0.92;
        lShinX = 1.32;
        rLegX = 0.32;
        rShinX = 0.62;
        rArmX = -2.48;
        rArmY = 0.22;
        rForeX = -0.4;
        katanaX = DEFAULT_KATANA_X - 0.55;
        lArmX = -2.35;
        lArmY = -0.26;
        lForeX = -0.42;
      } else if (u.ultPose === 'leap_dive') {
        showGlint = true;
        bodyPitch = 0.28;
        torsoX = -0.16;
        lLegX = -0.75;
        lShinX = 1.05;
        rLegX = 0.48;
        rShinX = 0.74;
        rArmX = -2.65;
        rArmY = 0.24;
        rArmZ = -0.08;
        rForeX = -0.34;
        katanaX = DEFAULT_KATANA_X - 0.62;
        lArmX = -2.52;
        lArmY = -0.26;
        lForeX = -0.38;
      } else if (u.ultPose === 'slash_r') {
        bodyY = -0.18;
        torsoX = 0.32;
        torsoY = 0.78;
        headY = -0.55;
        lLegX = 0.46;
        rLegX = -0.4;
        lShinX = 0.32;
        rShinX = 0.54;
        rArmX = 0.26;
        rArmY = 0.72;
        rArmZ = -0.18;
        rForeX = -0.22;
        katanaX = DEFAULT_KATANA_X + 0.38;
        katanaZ = 0.35;
        lArmX = -0.25;
        lForeX = -0.45;
      } else if (u.ultPose === 'slash_l') {
        bodyY = -0.18;
        torsoX = 0.3;
        torsoY = -0.82;
        headY = 0.55;
        lLegX = 0.44;
        rLegX = -0.4;
        lShinX = 0.34;
        rShinX = 0.5;
        rArmX = -0.28;
        rArmY = -1.02;
        rArmZ = 0.68;
        rForeX = -0.24;
        katanaX = DEFAULT_KATANA_X + 0.16;
        katanaZ = -0.96;
        lArmX = -0.35;
        lForeX = -0.55;
      } else if (u.ultPose === 'slash_down') {
        bodyY = -0.28;
        torsoX = 0.52;
        headX = -0.32;
        lLegX = 0.52;
        lShinX = 0.42;
        rLegX = -0.48;
        rShinX = 0.68;
        rArmX = 0.38;
        rArmY = 0.16;
        rForeX = -0.2;
        katanaX = DEFAULT_KATANA_X + 0.52;
        lArmX = 0.24;
        lForeX = -0.32;
      } else {
        // Parried recoil!
        bodyY = -0.12;
        torsoX = -0.38;
        torsoY = 0.42;
        headX = -0.3;
        rArmX = -0.52;
        rArmZ = 0.82;
        rForeX = -0.42;
        katanaX = DEFAULT_KATANA_X + 0.3;
        lArmX = -0.52;
        lArmZ = -0.72;
        lLegX = -0.22;
        rLegX = 0.28;
        lShinX = 0.38;
        rShinX = 0.32;
      }
    } else if (
      speed > 0.05 &&
      (u.state === 'PATROL' ||
        u.state === 'RETURNING' ||
        u.state === 'CHASE' ||
        u.state === 'CIRCLE' ||
        u.state === 'RETREAT_SPACE')
    ) {
      // Directional locomotion weights computed from actual local-space movement (zero treadmill/ice-skate!)
      const dirSum = fwdAmt + backAmt + sideAbs;
      const useDirectional = (u.state === 'CIRCLE' || u.state === 'RETREAT_SPACE') && dirSum > 0.06;

      if (!useDirectional) {
        // Classic athletic forward patrol walk & combat sprint
        blendRate = 17.5;
        const doubleBounce = Math.abs(stride);
        const bounceAmp = lerp(0.036, 0.076, runBlend);
        const strideDrop = lerp(0.018, 0.068, runBlend);
        bodyY = doubleBounce * bounceAmp - strideDrop;

        pelvisX = lerp(0.03, 0.09, runBlend);
        pelvisY = -stride * lerp(0.11, 0.19, runBlend);
        pelvisZ = stride * lerp(0.022, 0.044, runBlend);

        const combatStanceBias = u.alerted ? 0.1 : 0.0;
        torsoX = lerp(0.05, 0.21, runBlend) + combatStanceBias + Math.abs(strideCos) * 0.022;
        torsoY = stride * lerp(0.14, 0.24, runBlend) + (u.alerted ? 0.12 : 0);
        torsoZ = -stride * lerp(0.022, 0.045, runBlend);

        headX = -torsoX * 0.62 - 0.02;
        headY = -torsoY * 0.48;

        const legAmp = lerp(0.54, 0.88, runBlend);
        lLegX = stride * legAmp;
        rLegX = -stride * legAmp;
        lLegZ = -0.04;
        rLegZ = 0.04;

        const kneeSwingAmp = lerp(0.64, 1.08, runBlend);
        const kneePlantAmp = lerp(0.14, 0.24, runBlend);
        lShinX = Math.max(0, -strideCos) * kneeSwingAmp + Math.max(0, stride) * kneePlantAmp + 0.08;
        rShinX = Math.max(0, strideCos) * kneeSwingAmp + Math.max(0, -stride) * kneePlantAmp + 0.08;

        if (!u.alerted) {
          lArmX = -stride * 0.46;
          lArmZ = -0.09;
          lForeX = -0.22 - Math.max(0, stride) * 0.14;

          rArmX = 0.14 + stride * 0.28;
          rArmZ = 0.12;
          rForeX = -0.28;
          katanaX = DEFAULT_KATANA_X + 0.18;
          katanaZ = 0.07;
        } else {
          lArmX = -stride * 0.78 - 0.1;
          lArmZ = -0.16;
          lForeX = -0.84 - Math.max(0, stride) * 0.2;

          rArmX = 0.46 + stride * 0.24;
          rArmZ = 0.22;
          rForeX = -0.48;
          katanaX = DEFAULT_KATANA_X + 0.34;
          katanaZ = 0.14;
        }
      } else {
        // =====================================================================
        // AAA GROUNDED SAMURAI STRAFING & BACKPEDAL (HIP-TURN + FOOT-PLANT IK)
        // =====================================================================
        // Lower body turns cleanly into the travel direction so legs take real,
        // speed-locked grounded walking steps, while upper torso, head & katana
        // counter-rotate to stay locked onto Kael — zero floating, zero skating!
        blendRate = 16.5;
        const isBackingUp = backAmt > 0.14 && backAmt > sideAbs * 0.85;
        const moveBlend = clamp(actualSpeedMps / 1.4, 0.25, 1.0);

        if (isBackingUp) {
          // Grounded tactical Samurai backpedal (compact heel-reaching steps)
          const bSin = Math.sin(u.backPhase) * moveBlend;
          const bCos = Math.cos(u.backPhase) * moveBlend;
          const legAmp = 0.44;

          pelvisX = -0.04;
          pelvisY = clamp(sideSign * 0.36, -0.42, 0.42) + bSin * 0.1;
          pelvisZ = -bSin * 0.025;

          lLegX = -bSin * legAmp - 0.05;
          rLegX = bSin * legAmp - 0.05;
          lLegZ = -0.05;
          rLegZ = 0.05;
          // Planted support leg stays firm & nearly straight; swinging leg lifts knee to clear ground
          lShinX = 0.16 + Math.max(0, bCos) * 0.54;
          rShinX = 0.16 + Math.max(0, -bCos) * 0.54;

          bodyPitch = -0.03 * moveBlend;
          bodyRoll = 0;

          torsoX = 0.2 + breathe * 0.018;
          torsoY = -pelvisY * 0.78 + 0.14;
          torsoZ = -pelvisZ * 0.8;
          headX = -torsoX * 0.72 - 0.02;
          headY = -(pelvisY + torsoY) * 0.85;
        } else {
          // Grounded Left / Right / Diagonal Strafe:
          // Turn pelvis into the travel heading so legs stride naturally along the ground!
          const travelYaw = Math.atan2(u.localVelSide, Math.max(0.06, u.localVelFwd));
          const clampedHipYaw = clamp(travelYaw, -1.24, 1.24); // up to ~71 deg into travel axis
          const sSin = Math.sin(u.strafePhase) * moveBlend;
          const sCos = Math.cos(u.strafePhase) * moveBlend;
          const legAmp = 0.56;

          pelvisX = 0.04;
          pelvisY = clampedHipYaw - sSin * 0.1;
          pelvisZ = sSin * 0.025;

          // Real grounded walking stride along the turned pelvis direction!
          lLegX = sSin * legAmp - 0.05;
          rLegX = -sSin * legAmp - 0.05;
          lLegZ = -0.045;
          rLegZ = 0.045;
          // Support foot stays straight & firmly planted; swinging foot bends knee crisply
          lShinX = 0.12 + Math.max(0, -sCos) * 0.64 + Math.max(0, sSin) * 0.1;
          rShinX = 0.12 + Math.max(0, sCos) * 0.64 + Math.max(0, -sSin) * 0.1;

          bodyPitch = 0.02;
          bodyRoll = -sideSign * 0.035 * moveBlend;

          // Counter-rotate upper torso & head right back toward Kael!
          torsoX = 0.17 + breathe * 0.018;
          torsoY = -pelvisY * 0.76;
          torsoZ = -pelvisZ * 0.75;
          headX = -torsoX * 0.72 - 0.02;
          headY = -(pelvisY + torsoY) * 0.92;
        }

        // EXACT Forward-Kinematics Ground-Contact Lock:
        // Compute vertical reach of both legs so the lowest (planted) sole ALWAYS sits flush on y = 0!
        const lReach =
          0.02 +
          0.36 * Math.cos(lLegX) * Math.cos(lLegZ) +
          0.42 * Math.cos(lLegX + lShinX) * Math.cos(lLegZ);
        const rReach =
          0.02 +
          0.36 * Math.cos(rLegX) * Math.cos(rLegZ) +
          0.42 * Math.cos(rLegX + rShinX) * Math.cos(rLegZ);
        const lowestFootReach = Math.max(lReach, rReach);
        bodyY = (lowestFootReach - 0.8) * u.preset.heightScale;

        // Poised two-handed Chūdan-no-Kamae katana guard locked onto Kael
        const guardBob = Math.sin(isBackingUp ? u.backPhase : u.strafePhase) * 0.032 * moveBlend;
        lArmX = -0.62 + breathe * 0.035 + guardBob;
        lArmY = 0.44;
        lArmZ = -0.15;
        lForeX = -0.84;

        rArmX = -0.52 + breathe * 0.035 - guardBob;
        rArmY = -0.28;
        rArmZ = 0.22;
        rForeX = -0.7;
        katanaX = DEFAULT_KATANA_X - 0.12;
        katanaZ = -0.18;
      }
    } else if (u.state === 'IDLE_GUARD') {
      blendRate = 10.0;
      bodyY = breathe * 0.014;
      pelvisY = 0.08 + slowSway * 0.04;
      pelvisZ = slowSway * 0.014;
      torsoX = 0.02 + breathe * 0.022;
      torsoY = -0.06 + Math.sin(elapsed * 0.62 + u.homeYaw * 3.0) * 0.12;
      torsoZ = -slowSway * 0.014;
      headX = -0.02 - breathe * 0.018;
      headY = Math.sin(elapsed * 0.62 + u.homeYaw * 3.0) * 0.28;

      lLegX = -0.09;
      lLegZ = -0.05;
      lShinX = 0.15;
      rLegX = 0.09;
      rLegZ = 0.05;
      rShinX = 0.13;

      lArmX = 0.04 + breathe * 0.025;
      lArmZ = -0.11;
      lForeX = -0.26;

      rArmX = 0.18 + breathe * 0.025;
      rArmZ = 0.14;
      rForeX = -0.32;
      katanaX = DEFAULT_KATANA_X + 0.15;
      katanaZ = 0.08;
    } else if (u.state === 'ALERT') {
      blendRate = 18.0;
      bodyY = -0.085;
      pelvisY = 0.22;
      torsoX = 0.14;
      torsoY = 0.2;
      headX = -0.12;
      headY = -0.32;

      lLegX = -0.28;
      lLegZ = -0.1;
      lShinX = 0.36;
      rLegX = 0.24;
      rLegZ = 0.1;
      rShinX = 0.32;

      lArmX = -0.62;
      lArmY = 0.48;
      lArmZ = -0.18;
      lForeX = -0.82;

      rArmX = -0.48;
      rArmY = -0.3;
      rArmZ = 0.24;
      rForeX = -0.7;
      katanaX = DEFAULT_KATANA_X - 0.12;
      katanaZ = -0.2;
    } else if (u.state === 'EVADE_BACKSTEP') {
      // 3-beat athletic Samurai back-hop: push-off -> tucked mid-air spring -> grounded landing absorb
      blendRate = 24.0;
      const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
      const hopArc = Math.sin(p * Math.PI);
      const landAbsorb = p > 0.72 ? smoothstep01((p - 0.72) / 0.28) : 0;

      bodyY = hopArc * 0.2 - 0.11 - landAbsorb * 0.06;
      bodyPitch = lerp(-0.14, 0.06, p);
      pelvisX = lerp(-0.1, 0.06, p);
      pelvisY = 0.24;
      torsoX = lerp(0.24, 0.2, p);
      torsoY = -0.06;
      headX = -0.2;
      headY = -0.18;

      if (p < 0.28) {
        // Push-off launch from front foot
        const t0 = p / 0.28;
        lLegX = lerp(-0.34, 0.22, t0);
        lShinX = lerp(0.55, 0.2, t0);
        rLegX = lerp(0.28, -0.32, t0);
        rShinX = lerp(0.38, 0.78, t0);
      } else if (p < 0.76) {
        // Mid-air athletic tuck
        lLegX = -0.52 * hopArc - 0.16;
        lShinX = 0.88 * hopArc + 0.28;
        rLegX = 0.36 * hopArc + 0.14;
        rShinX = 0.74 * hopArc + 0.24;
      } else {
        // Wide-stance landing cushion
        lLegX = lerp(-0.42, -0.34, landAbsorb);
        lShinX = lerp(0.7, 0.56, landAbsorb);
        rLegX = lerp(0.32, 0.3, landAbsorb);
        rShinX = lerp(0.54, 0.44, landAbsorb);
      }
      lLegZ = -0.12;
      rLegZ = 0.12;

      lArmX = -0.78;
      lArmY = 0.42;
      lForeX = -0.94;

      rArmX = -0.34;
      rArmY = -0.3;
      rArmZ = 0.3;
      rForeX = -0.68;
      katanaX = DEFAULT_KATANA_X - 0.06;
      katanaZ = -0.28;
    } else if (u.state === 'EVADE_SIDESTEP') {
      // Explosive hip-turned sidestep dash (hips turn into dash direction, chest stays on Kael!)
      blendRate = 25.0;
      const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
      const dashPeak = Math.sin(p * Math.PI);
      const landAbsorb = p > 0.7 ? smoothstep01((p - 0.7) / 0.3) : 0;
      const dirSign = Math.abs(u.localVelSide) > 0.05 ? sideSign : u.evadeSideSign;

      pelvisY = dirSign * 1.15;
      torsoX = 0.28;
      torsoY = -dirSign * 0.86;
      headX = -0.22;
      headY = -dirSign * 0.26;
      bodyRoll = -dirSign * 0.14 * dashPeak;

      // Athletic forward-lunge stride along the turned pelvis direction (zero awkward crab splay!)
      lLegX = -0.58 * dashPeak - 0.18;
      lShinX = 0.72 * dashPeak + 0.34;
      rLegX = 0.48 * dashPeak + 0.16;
      rShinX = 0.56 * dashPeak + 0.26;
      lLegZ = -0.05;
      rLegZ = 0.05;

      const lReach = 0.02 + 0.36 * Math.cos(lLegX) + 0.42 * Math.cos(lLegX + lShinX);
      const rReach = 0.02 + 0.36 * Math.cos(rLegX) + 0.42 * Math.cos(rLegX + rShinX);
      bodyY = (Math.max(lReach, rReach) - 0.8) * u.preset.heightScale + dashPeak * 0.06 - landAbsorb * 0.04;

      lArmX = -0.74;
      lArmY = 0.36;
      lArmZ = -0.2;
      lForeX = -0.9;

      rArmX = -0.22 + dashPeak * 0.55;
      rArmY = -0.24;
      rArmZ = 0.28;
      rForeX = -0.52;
      katanaX = DEFAULT_KATANA_X + 0.24 * dashPeak;
      katanaZ = -dirSign * 0.22;
    } else if (u.state === 'IAI_CHARGE') {
      blendRate = 20.0;
      const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
      const k = easeOutCubic(p);
      showGlint = p > 0.35;

      bodyY = lerp(-0.08, -0.28, k);
      pelvisY = lerp(0.12, 0.44, k);
      torsoX = lerp(0.16, 0.42, k);
      torsoY = lerp(0.15, 0.54, k);
      headX = -0.34;
      headY = -0.48;

      lLegX = lerp(-0.28, -0.72, k);
      lLegZ = -0.14;
      lShinX = lerp(0.36, 1.06, k);
      rLegX = lerp(0.24, 0.52, k);
      rLegZ = 0.14;
      rShinX = lerp(0.32, 0.68, k);

      lArmX = -0.35;
      lArmY = 0.22;
      lArmZ = -0.12;
      lForeX = -0.78;

      rArmX = -0.58;
      rArmY = 0.86;
      rArmZ = -0.22;
      rForeX = -0.72;
      katanaX = DEFAULT_KATANA_X + 0.26;
      katanaY = 0.25;
      katanaZ = 1.15;
    } else if (u.state === 'ATTACK_WINDUP') {
      blendRate = 22.0;
      const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
      const k = easeOutCubic(p);

      if (u.moveKind === 'overhead_heavy') {
        showGlint = p > 0.42;
        bodyY = lerp(-0.08, -0.14, k);
        torsoX = lerp(0.14, -0.18, k);
        torsoY = lerp(0.1, -0.18, k);
        headX = 0.08;

        lLegX = -0.36 * k;
        lShinX = 0.48 * k;
        rLegX = 0.34 * k;
        rShinX = 0.36 * k;

        rArmX = lerp(-0.5, -2.55, k);
        rArmY = lerp(-0.25, 0.26, k);
        rArmZ = lerp(0.22, -0.12, k);
        rForeX = lerp(-0.65, -0.42, k);
        katanaX = lerp(DEFAULT_KATANA_X, DEFAULT_KATANA_X - 0.55, k);
        katanaZ = 0.0;

        lArmX = lerp(-0.55, -2.42, k);
        lArmY = lerp(0.42, -0.28, k);
        lArmZ = -0.08;
        lForeX = -0.45;
      } else if (u.moveKind === 'kesa_2' || u.moveKind === 'twin_2') {
        bodyY = -0.14;
        torsoX = 0.18;
        torsoY = lerp(-0.3, 0.64, k);
        headY = -torsoY * 0.6;
        lLegX = -0.32;
        lShinX = 0.48;
        rLegX = 0.34;
        rShinX = 0.38;

        rArmX = lerp(-0.4, -0.95, k);
        rArmY = lerp(-0.2, 0.85, k);
        rArmZ = -0.28;
        rForeX = -0.58;
        katanaX = DEFAULT_KATANA_X + 0.1;
        katanaZ = 1.05 * k;

        lArmX = -0.78;
        lArmY = 0.24;
        lForeX = -0.75;
      } else {
        bodyY = lerp(-0.08, -0.13, k);
        torsoX = lerp(0.14, -0.1, k);
        torsoY = lerp(0.1, -0.62, k);
        headY = -torsoY * 0.55;
        lLegX = -0.3;
        lShinX = 0.42;
        rLegX = 0.34;
        rShinX = 0.34;

        rArmX = lerp(-0.5, -2.28, k);
        rArmY = lerp(-0.28, -0.32, k);
        rArmZ = lerp(0.24, 0.46, k);
        rForeX = -0.52;
        katanaX = lerp(DEFAULT_KATANA_X, DEFAULT_KATANA_X - 0.46, k);
        katanaZ = -0.22;

        lArmX = lerp(-0.58, -1.68, k);
        lArmY = 0.62;
        lForeX = -0.72;
      }
    } else if (u.state === 'ATTACK_SLASH') {
      blendRate = 32.0;
      const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
      const swing = easeOutCubic(p);

      if (u.moveKind === 'iai_dash') {
        bodyY = -0.22;
        torsoX = 0.32;
        torsoY = lerp(0.54, -0.82, swing);
        headX = -0.24;
        headY = -torsoY * 0.65;

        lLegX = -0.68;
        lShinX = 0.82;
        rLegX = 0.58;
        rShinX = 0.44;

        rArmX = lerp(-0.58, -0.38, swing);
        rArmY = lerp(0.86, -1.08, swing);
        rArmZ = lerp(-0.22, 0.72, swing);
        rForeX = -0.22;
        katanaX = DEFAULT_KATANA_X + 0.16;
        katanaZ = lerp(1.15, -1.05, swing);

        lArmX = 0.32;
        lArmZ = -0.28;
        lForeX = -0.52;
      } else if (u.moveKind === 'overhead_heavy') {
        bodyY = lerp(-0.14, -0.24, swing);
        torsoX = lerp(-0.18, 0.46, swing);
        torsoY = lerp(-0.18, 0.24, swing);
        headX = -0.28;

        lLegX = 0.46;
        lShinX = 0.36;
        rLegX = -0.44;
        rShinX = 0.58;

        rArmX = lerp(-2.55, 0.32, swing);
        rArmY = lerp(0.26, 0.18, swing);
        rArmZ = 0.04;
        rForeX = -0.22;
        katanaX = lerp(DEFAULT_KATANA_X - 0.55, DEFAULT_KATANA_X + 0.48, swing);
        katanaZ = 0.0;

        lArmX = lerp(-2.42, 0.18, swing);
        lArmY = -0.18;
        lForeX = -0.36;
      } else if (u.moveKind === 'kesa_2' || u.moveKind === 'twin_2') {
        bodyY = -0.16;
        torsoX = 0.26;
        torsoY = lerp(0.64, -0.78, swing);
        headY = -torsoY * 0.6;

        lLegX = 0.42;
        lShinX = 0.32;
        rLegX = -0.38;
        rShinX = 0.48;

        rArmX = lerp(-0.95, -0.26, swing);
        rArmY = lerp(0.85, -0.98, swing);
        rArmZ = lerp(-0.28, 0.64, swing);
        rForeX = -0.28;
        katanaX = DEFAULT_KATANA_X + 0.14;
        katanaZ = lerp(1.05, -0.92, swing);

        lArmX = -0.32;
        lArmZ = -0.26;
        lForeX = -0.58;
      } else {
        bodyY = -0.17;
        torsoX = 0.28;
        torsoY = lerp(-0.62, 0.72, swing);
        headY = -torsoY * 0.58;

        lLegX = 0.44;
        lShinX = 0.28;
        rLegX = -0.38;
        rShinX = 0.52;

        rArmX = lerp(-2.28, 0.24, swing);
        rArmY = lerp(-0.32, 0.68, swing);
        rArmZ = lerp(0.46, -0.16, swing);
        rForeX = -0.24;
        katanaX = lerp(DEFAULT_KATANA_X - 0.46, DEFAULT_KATANA_X + 0.36, swing);
        katanaZ = lerp(-0.22, 0.34, swing);

        lArmX = lerp(-1.68, -0.24, swing);
        lArmY = -0.16;
        lForeX = -0.45;
      }
    } else if (u.state === 'ATTACK_COMBO_LINK') {
      blendRate = 24.0;
      bodyY = -0.16;
      torsoX = 0.2;
      torsoY = 0.68;
      headY = -0.48;
      lLegX = -0.26;
      lShinX = 0.44;
      rLegX = 0.28;
      rShinX = 0.36;

      rArmX = -0.82;
      rArmY = 0.78;
      rArmZ = -0.24;
      rForeX = -0.62;
      katanaX = DEFAULT_KATANA_X + 0.1;
      katanaZ = 0.96;

      lArmX = -0.74;
      lArmY = 0.32;
      lForeX = -0.78;
    } else if (u.state === 'ATTACK_RECOVER') {
      blendRate = 13.0;
      const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
      bodyY = lerp(-0.16, -0.08, p);
      torsoX = lerp(0.24, 0.14, p);
      torsoY = lerp(u.moveKind === 'kesa_1' || u.moveKind === 'twin_1' ? 0.52 : -0.52, 0.18, p);
      headY = -torsoY * 0.55;

      lLegX = -0.22;
      lShinX = 0.32;
      rLegX = 0.2;
      rShinX = 0.28;

      rArmX = lerp(-0.1, -0.48, p);
      rArmY = lerp(0.25, -0.28, p);
      rArmZ = 0.22;
      rForeX = lerp(-0.34, -0.68, p);
      katanaX = DEFAULT_KATANA_X - 0.08;
      katanaZ = lerp(0.2, -0.18, p);

      lArmX = -0.58;
      lArmY = 0.45;
      lForeX = -0.78;
    } else if (u.state === 'HIT_STUN') {
      blendRate = 24.0;
      bodyY = -0.09;
      torsoX = -0.28;
      torsoY = 0.34;
      headX = -0.24;
      rArmX = -0.35;
      rArmZ = 0.64;
      rForeX = -0.48;
      katanaX = DEFAULT_KATANA_X + 0.22;
      lArmX = -0.45;
      lArmZ = -0.58;
      lLegX = -0.18;
      lShinX = 0.32;
      rLegX = 0.24;
      rShinX = 0.26;
    }

    const k = 1 - Math.exp(-blendRate * dt);
    r.bodyGroup.position.y = lerp(r.bodyGroup.position.y, bodyY, k);
    r.bodyGroup.rotation.x = lerp(r.bodyGroup.rotation.x, bodyPitch, k);
    r.bodyGroup.rotation.z = lerp(r.bodyGroup.rotation.z, bodyRoll, k);

    r.pelvisGroup.rotation.x = lerp(r.pelvisGroup.rotation.x, pelvisX, k);
    r.pelvisGroup.rotation.y = lerp(r.pelvisGroup.rotation.y, pelvisY, k);
    r.pelvisGroup.rotation.z = lerp(r.pelvisGroup.rotation.z, pelvisZ, k);

    r.torsoGroup.rotation.x = lerp(r.torsoGroup.rotation.x, torsoX, k);
    r.torsoGroup.rotation.y = lerp(r.torsoGroup.rotation.y, torsoY, k);
    r.torsoGroup.rotation.z = lerp(r.torsoGroup.rotation.z, torsoZ, k);

    r.headGroup.rotation.x = lerp(r.headGroup.rotation.x, headX, k);
    r.headGroup.rotation.y = lerp(r.headGroup.rotation.y, headY, k);

    r.leftLeg.rotation.x = lerp(r.leftLeg.rotation.x, lLegX, k);
    r.leftLeg.rotation.z = lerp(r.leftLeg.rotation.z, lLegZ, k);
    r.leftShin.rotation.x = lerp(r.leftShin.rotation.x, lShinX, k);
    r.rightLeg.rotation.x = lerp(r.rightLeg.rotation.x, rLegX, k);
    r.rightLeg.rotation.z = lerp(r.rightLeg.rotation.z, rLegZ, k);
    r.rightShin.rotation.x = lerp(r.rightShin.rotation.x, rShinX, k);

    r.rightArm.rotation.x = lerp(r.rightArm.rotation.x, rArmX, k);
    r.rightArm.rotation.y = lerp(r.rightArm.rotation.y, rArmY, k);
    r.rightArm.rotation.z = lerp(r.rightArm.rotation.z, rArmZ, k);
    r.rightForearm.rotation.x = lerp(r.rightForearm.rotation.x, rForeX, k);

    r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, lArmX, k);
    r.leftArm.rotation.y = lerp(r.leftArm.rotation.y, lArmY, k);
    r.leftArm.rotation.z = lerp(r.leftArm.rotation.z, lArmZ, k);
    r.leftForearm.rotation.x = lerp(r.leftForearm.rotation.x, lForeX, k);

    r.katanaGroup.rotation.x = lerp(r.katanaGroup.rotation.x, katanaX, k);
    r.katanaGroup.rotation.y = lerp(r.katanaGroup.rotation.y, katanaY, k);
    r.katanaGroup.rotation.z = lerp(r.katanaGroup.rotation.z, katanaZ, k);

    r.katanaGlint.visible = showGlint;
    if (showGlint) {
      r.katanaGlint.rotation.y = elapsed * 9.0;
      r.katanaGlint.rotation.z = elapsed * 6.5;
      const isSurge = u.state === 'ULT_ACTOR' && squadUlt.confidenceSurge && u === squadUlt.actors[2];
      const pulse = (isSurge ? 1.55 : 0.85) + Math.sin(elapsed * 26.0) * 0.4;
      r.katanaGlint.scale.set(pulse * 1.4, pulse * 0.45, pulse * 1.4);
      (r.katanaGlint.material as THREE.MeshBasicMaterial).color.setHex(
        isSurge ? 0xf43f5e : u.preset.slashColor,
      );
    }

    const dampCloth = 1 - Math.exp(-12 * dt);
    for (let t = 0; t < r.tassets.length; t++) {
      const tas = r.tassets[t];
      const kick = Math.abs(stride) * 0.22 + (u.state === 'ATTACK_SLASH' ? 0.26 : 0);
      if (t === 0) tas.rotation.x = lerp(tas.rotation.x, -0.06 - kick, dampCloth);
      else if (t === 1) tas.rotation.x = lerp(tas.rotation.x, 0.08 + kick, dampCloth);
      else if (t === 2) tas.rotation.z = lerp(tas.rotation.z, -0.14 - kick * 0.7, dampCloth);
      else tas.rotation.z = lerp(tas.rotation.z, 0.14 + kick * 0.7, dampCloth);
    }

    const wind = Math.sin(elapsed * 4.2 + u.pos.x * 0.3) * 0.09 + speed * 0.24;
    for (let c = 0; c < r.clothTails.length; c++) {
      const tail = r.clothTails[c];
      tail.rotation.x = lerp(
        tail.rotation.x,
        0.16 + wind + Math.sin(elapsed * 6.2 + c * 1.4) * 0.08,
        dampCloth,
      );
    }
  }

  function update(
    rawDt: number,
    worldDt: number,
    elapsed: number,
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    playerDead: boolean,
    colliders: Collider[],
    playerCombat?: PlayerCombatSignals,
  ): SamuraiUltSnapshot {
    // If Cinematic Squad Ultimate is currently active, run it cleanly in real-time with slow-mo beats!
    if (squadUlt.active) {
      updateSquadUltimate(rawDt, elapsed, camera, playerPos, playerDead, colliders);
      return ultSnapshot;
    }

    ultSnapshot.active = false;
    ultSnapshot.phase = 'NONE';
    ultSnapshot.strikeIndex = 0;
    ultSnapshot.counterWindowOpen = false;
    ultSnapshot.counterProgress = 0;
    ultSnapshot.confidenceSurge = false;
    ultSnapshot.timeScale = 1.0;
    ultSnapshot.justCounteredStrike = false;
    ultSnapshot.justGotHit = false;

    const dt = worldDt;

    if (groupAlertSoundCooldown > 0) {
      groupAlertSoundCooldown = Math.max(0, groupAlertSoundCooldown - dt);
    }
    if (squadUlt.cooldown > 0) {
      squadUlt.cooldown = Math.max(0, squadUlt.cooldown - rawDt);
    }

    const playerCampDist = Math.hypot(playerPos.x - cx, playerPos.z - cz);
    const playerFarFromCamp = playerDead || playerCampDist > LEASH_CAMP_RADIUS;

    // Count living alerted squadmates & active close attackers
    let aliveAlertedCount = 0;
    let activeAttackers = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'DEAD') continue;
      if (u.alerted) aliveAlertedCount++;
      const s = u.state;
      if (
        s === 'CHASE' ||
        s === 'IAI_CHARGE' ||
        s === 'ATTACK_WINDUP' ||
        s === 'ATTACK_SLASH' ||
        s === 'ATTACK_COMBO_LINK' ||
        s === 'ATTACK_RECOVER'
      ) {
        activeAttackers++;
      }
    }

    // Build combat tension ONLY when 3 or 4 living samurai are actively fighting Kael!
    if (
      aliveAlertedCount >= 3 &&
      !playerDead &&
      !playerFarFromCamp &&
      (playerCombat?.canTriggerSquadUlt ?? true)
    ) {
      squadUlt.combatTension += rawDt;
      if (squadUlt.cooldown <= 0 && squadUlt.combatTension >= 6.8 && playerCampDist < 24.0) {
        // Trigger the 3-Samurai Cinematic Squad Combo Ultimate!
        if (startSquadUltimate(playerPos, playerCombat?.yaw ?? 0, colliders)) {
          updateSquadUltimate(rawDt, elapsed, camera, playerPos, playerDead, colliders);
          return ultSnapshot;
        }
      }
    } else {
      squadUlt.combatTension = Math.max(0, squadUlt.combatTension - rawDt * 0.6);
    }

    const playerIsAttacking = playerCombat?.isAttacking ?? false;
    const playerYaw = playerCombat?.yaw ?? 0;
    const playerFwdX = Math.sin(playerYaw);
    const playerFwdZ = Math.cos(playerYaw);

    for (let i = 0; i < units.length; i++) {
      const u = units[i];

      if (u.skillHitCooldown > 0) u.skillHitCooldown = Math.max(0, u.skillHitCooldown - dt);
      if (u.dodgeCooldown > 0) u.dodgeCooldown = Math.max(0, u.dodgeCooldown - dt);
      if (u.evadeIFrames > 0) u.evadeIFrames = Math.max(0, u.evadeIFrames - dt);

      if (u.state === 'DEAD') {
        updateUnitAnimation(u, dt, elapsed);
        u.respawnTimer -= dt;
        if (u.respawnTimer <= 0 && playerCampDist > 26) {
          respawnUnit(u);
        }
        continue;
      }

      // Restore ground contact shadow in normal combat
      u.ultJumpY = 0;
      u.rig.contactShadow.position.y = 0.04;
      u.rig.contactShadow.scale.setScalar(1.0);

      if (u.attackCooldown > 0) u.attackCooldown = Math.max(0, u.attackCooldown - dt);

      if (u.alertMarkTimer > 0) {
        u.alertMarkTimer = Math.max(0, u.alertMarkTimer - dt);
        u.rig.alertMark.visible = u.alertMarkTimer > 0;
        u.rig.alertMark.rotation.y = elapsed * 5.2;
        u.rig.alertMark.position.y =
          2.28 * u.preset.heightScale + Math.sin(elapsed * 12) * 0.06;
      } else {
        u.rig.alertMark.visible = false;
      }

      const toPlayerX = playerPos.x - u.pos.x;
      const toPlayerZ = playerPos.z - u.pos.z;
      const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);
      const angleToPlayer = Math.atan2(toPlayerX, toPlayerZ);

      if (!u.alerted && !playerDead && distToPlayer < AGGRO_RANGE && playerCampDist < LEASH_CAMP_RADIUS - 4) {
        alertEntireSquad();
      }

      if (u.alerted && playerFarFromCamp) {
        u.alerted = false;
        enterState(u, 'RETURNING', 1.0);
      }

      // Reactive Dodge when Kael initiates a swing aimed at this Samurai
      const newPlayerSwing = playerIsAttacking && !u.lastPlayerAttackSeen;
      u.lastPlayerAttackSeen = playerIsAttacking;
      if (
        newPlayerSwing &&
        u.alerted &&
        !playerDead &&
        u.dodgeCooldown <= 0 &&
        distToPlayer < 4.9 &&
        (u.state === 'CHASE' ||
          u.state === 'CIRCLE' ||
          u.state === 'RETREAT_SPACE' ||
          u.state === 'ATTACK_RECOVER')
      ) {
        const invD = 1 / Math.max(0.001, distToPlayer);
        const dotAim = (-toPlayerX * invD) * playerFwdX + (-toPlayerZ * invD) * playerFwdZ;
        if (dotAim > 0.25) {
          const dodgeChance =
            u.id === 'scout'
              ? 0.65
              : u.id === 'ronin'
                ? 0.54
                : u.id === 'captain'
                  ? 0.44
                  : 0.26;
          if (Math.random() < dodgeChance) {
            const preferSidestep = u.id === 'scout' || (u.id === 'captain' && Math.random() < 0.35);
            triggerReactiveDodge(u, playerPos, preferSidestep);
          } else {
            u.dodgeCooldown = 1.4;
          }
        }
      }

      if (u.knockVel.lengthSq() > 0.001) {
        u.pos.x += u.knockVel.x * dt;
        u.pos.z += u.knockVel.z * dt;
        u.knockVel.multiplyScalar(Math.exp(-8.5 * dt));
      }

      let desiredMoveX = 0;
      let desiredMoveZ = 0;
      let moveSpeed = 0;
      u.gaitSign = 1;

      switch (u.state) {
        case 'IDLE_GUARD': {
          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            u.patrolIndex = (u.patrolIndex + 1) % u.patrolPoints.length;
            enterState(u, 'PATROL', 1.0);
            u.stuckCheckTimer = 0;
            u.stuckAnchorX = u.pos.x;
            u.stuckAnchorZ = u.pos.z;
          }
          break;
        }

        case 'PATROL': {
          const wp = u.patrolPoints[u.patrolIndex];
          const d = Math.hypot(wp.x - u.pos.x, wp.z - u.pos.z);
          if (d < 0.85) {
            enterState(u, 'IDLE_GUARD', u.guardPauseDuration * (0.75 + ((elapsed * 1.3 + i) % 0.5)));
          } else {
            // 16-Ray Context-Steering smoothly curves around shelter, campfire, logs, and trees!
            computeSteeredDirection(u, wp.x, wp.z, colliders, dt, 3.6);
            desiredMoveX = _steerOut.x;
            desiredMoveZ = _steerOut.z;
            moveSpeed = 1.75;
            const targetYaw = Math.atan2(desiredMoveX, desiredMoveZ);
            u.yaw = lerpAngle(u.yaw, targetYaw, 1 - Math.exp(-6.2 * dt));
          }
          break;
        }

        case 'RETURNING': {
          const d = Math.hypot(u.homePos.x - u.pos.x, u.homePos.z - u.pos.z);
          u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.22 * dt);
          if (d < 1.05) {
            u.hp = u.maxHp;
            enterState(u, 'IDLE_GUARD', 2.0);
          } else {
            computeSteeredDirection(u, u.homePos.x, u.homePos.z, colliders, dt, 3.8);
            desiredMoveX = _steerOut.x;
            desiredMoveZ = _steerOut.z;
            moveSpeed = 2.4;
            const targetYaw = Math.atan2(desiredMoveX, desiredMoveZ);
            u.yaw = lerpAngle(u.yaw, targetYaw, 1 - Math.exp(-6.5 * dt));
          }
          break;
        }

        case 'ALERT': {
          u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-10 * dt));
          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            if (activeAttackers < 2) {
              enterState(u, 'CHASE', 1.0);
              activeAttackers++;
            } else {
              enterState(u, 'CIRCLE', 2.0);
              u.strafeSwapTimer = 1.8 + (i % 2) * 0.9;
            }
          }
          break;
        }

        case 'CHASE': {
          const strikeTriggerRange = u.id === 'ronin' ? 6.4 : u.id === 'vanguard' ? 2.75 : 2.55;
          if (distToPlayer <= strikeTriggerRange && u.attackCooldown <= 0) {
            u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-12.0 * dt));
            startArchetypeAttack(u, distToPlayer);
          } else if (distToPlayer > 2.25) {
            // Smart context-steering around shelter/campfire/barricade while chasing Kael!
            computeSteeredDirection(u, playerPos.x, playerPos.z, colliders, dt, 3.7);
            desiredMoveX = _steerOut.x;
            desiredMoveZ = _steerOut.z;
            moveSpeed = u.id === 'scout' ? 5.15 : u.id === 'vanguard' ? 4.15 : 4.65;
            // Face travel direction when steering around an obstacle, or face Kael when clear
            const travelYaw = Math.atan2(desiredMoveX, desiredMoveZ);
            const steerYaw = distToPlayer < 4.5 ? angleToPlayer : travelYaw;
            u.yaw = lerpAngle(u.yaw, steerYaw, 1 - Math.exp(-10.0 * dt));
          } else {
            enterState(u, 'RETREAT_SPACE', 0.72);
          }
          break;
        }

        case 'RETREAT_SPACE': {
          u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-10.0 * dt));
          u.gaitSign = -1;
          const len = Math.max(0.001, distToPlayer);
          const awayX = -toPlayerX / len;
          const awayZ = -toPlayerZ / len;
          const tanX = -awayZ * u.strafeDir;
          const tanZ = awayX * u.strafeDir;
          const retGoalX = u.pos.x + (awayX * 0.82 + tanX * 0.42) * 3.5;
          const retGoalZ = u.pos.z + (awayZ * 0.82 + tanZ * 0.42) * 3.5;
          // Steer cleanly around obstacles even while backpedaling!
          computeSteeredDirection(u, retGoalX, retGoalZ, colliders, dt, 2.8);
          desiredMoveX = _steerOut.x;
          desiredMoveZ = _steerOut.z;
          moveSpeed = distToPlayer < 5.2 ? 1.95 : 1.05;

          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            if (activeAttackers < 2 && u.attackCooldown <= 0) {
              enterState(u, 'CHASE', 1.0);
              activeAttackers++;
            } else {
              enterState(u, 'CIRCLE', 1.5);
            }
          }
          break;
        }

        case 'EVADE_BACKSTEP': {
          u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-12.0 * dt));
          const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
          const burst = Math.sin(p * Math.PI);
          desiredMoveX = u.evadeDirX;
          desiredMoveZ = u.evadeDirZ;
          moveSpeed = 9.4 * burst + 1.8;

          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            if (u.id === 'ronin' && distToPlayer < 8.2 && u.attackCooldown <= 0.35) {
              u.attackCooldown = 0;
              startArchetypeAttack(u, distToPlayer);
            } else {
              u.attackCooldown = Math.min(u.attackCooldown, 0.32);
              enterState(u, 'CHASE', 1.0);
            }
          }
          break;
        }

        case 'EVADE_SIDESTEP': {
          u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-12.5 * dt));
          const p = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);
          const burst = Math.sin(p * Math.PI);
          desiredMoveX = u.evadeDirX;
          desiredMoveZ = u.evadeDirZ;
          moveSpeed = 10.2 * burst + 2.0;

          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            u.attackCooldown = Math.min(u.attackCooldown, 0.2);
            enterState(u, 'CHASE', 1.0);
          }
          break;
        }

        case 'CIRCLE': {
          u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-9.0 * dt));
          u.strafeSwapTimer -= dt;
          if (u.strafeSwapTimer <= 0) {
            u.strafeDir = u.strafeDir === 1 ? -1 : 1;
            u.strafeSwapTimer = 1.6 + ((i * 0.67 + elapsed * 0.4) % 1.4);
          }

          if (activeAttackers < 2 && u.attackCooldown <= 0 && distToPlayer < 16) {
            enterState(u, 'CHASE', 1.0);
            activeAttackers++;
            break;
          }

          const idealDist = 4.6 + (i % 2) * 0.8;
          const len = Math.max(0.001, distToPlayer);
          const radX = toPlayerX / len;
          const radZ = toPlayerZ / len;
          const tanX = -radZ * u.strafeDir;
          const tanZ = radX * u.strafeDir;
          const radialPull = clamp((distToPlayer - idealDist) * 0.72, -0.85, 0.9);
          const orbitGoalX = u.pos.x + (tanX * 0.85 + radX * radialPull) * 3.5;
          const orbitGoalZ = u.pos.z + (tanZ * 0.85 + radZ * radialPull) * 3.5;
          computeSteeredDirection(u, orbitGoalX, orbitGoalZ, colliders, dt, 3.0);
          desiredMoveX = _steerOut.x;
          desiredMoveZ = _steerOut.z;
          moveSpeed = 2.15;
          break;
        }

        case 'IAI_CHARGE': {
          if (u.stateTimer > u.stateDuration * 0.28) {
            u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-10.0 * dt));
          }
          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            enterState(u, 'ATTACK_SLASH', 0.26);
          }
          break;
        }

        case 'ATTACK_WINDUP': {
          if (u.stateTimer > u.stateDuration * 0.35) {
            u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-8.5 * dt));
          }
          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            const slashDur = u.moveKind === 'overhead_heavy' ? 0.25 : 0.21;
            enterState(u, 'ATTACK_SLASH', slashDur);
          }
          break;
        }

        case 'ATTACK_SLASH': {
          const prog = clamp(1 - u.stateTimer / u.stateDuration, 0, 1);

          if (u.moveKind === 'iai_dash') {
            if (prog < 0.75) {
              desiredMoveX = Math.sin(u.yaw);
              desiredMoveZ = Math.cos(u.yaw);
              moveSpeed = 22.0 * (1 - prog * 0.65);
            }
          } else if (prog < 0.58) {
            desiredMoveX = Math.sin(u.yaw);
            desiredMoveZ = Math.cos(u.yaw);
            const lungeMag = u.moveKind === 'overhead_heavy' ? 4.8 : 4.2;
            moveSpeed = lungeMag * (1 - prog / 0.58);
          }

          if (!u.attackVfxSpawned && prog >= 0.12) {
            u.attackVfxSpawned = true;
            const isSecondHit = u.moveKind === 'kesa_2' || u.moveKind === 'twin_2';
            const isOverhead = u.moveKind === 'overhead_heavy';
            const isIai = u.moveKind === 'iai_dash';

            callbacks.audio.playSamuraiSlash(
              isOverhead || isIai ? 'heavy' : isSecondHit ? 'light' : 'medium',
            );
            callbacks.vfx.spawnSlashArc(
              u.pos,
              u.yaw,
              isIai ? 3.15 : isOverhead ? 2.85 : 2.45,
              u.preset.slashColor,
              isOverhead ? 0.08 : isSecondHit ? -0.14 : 0.16,
              isOverhead ? Math.PI * 0.48 : isSecondHit ? -0.32 : 0.34,
              isIai ? 0.26 : 0.21,
              isSecondHit ? -1 : 1,
              1.14 * u.preset.heightScale,
            );
            if (isOverhead) {
              _hitImpactPos.set(
                u.pos.x + Math.sin(u.yaw) * 1.4,
                u.pos.y + 0.15,
                u.pos.z + Math.cos(u.yaw) * 1.4,
              );
              callbacks.vfx.spawnBurst(_hitImpactPos, 0xf59e0b, 12, 2.0);
              callbacks.vfx.triggerShake(0.14);
            }
          }

          if (!u.attackHitChecked && prog >= 0.28) {
            const hitReach =
              u.moveKind === 'iai_dash' ? 3.3 : u.moveKind === 'overhead_heavy' ? 3.1 : 2.85;
            if (!playerDead && distToPlayer <= hitReach) {
              const fwdX = Math.sin(u.yaw);
              const fwdZ = Math.cos(u.yaw);
              const len = Math.max(0.001, distToPlayer);
              const dot = (toPlayerX / len) * fwdX + (toPlayerZ / len) * fwdZ;
              if (dot > 0.08 || (u.moveKind === 'iai_dash' && distToPlayer < 2.2)) {
                u.attackHitChecked = true;
                const dmgMult =
                  u.moveKind === 'overhead_heavy'
                    ? 1.25
                    : u.moveKind === 'iai_dash'
                      ? 1.15
                      : u.moveKind === 'twin_1' || u.moveKind === 'twin_2'
                        ? 0.85
                        : 1.0;
                callbacks.damagePlayer(Math.round(u.preset.attackDamage * dmgMult));
              }
            }
          }

          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            if (u.pendingComboFollowup) {
              u.pendingComboFollowup = false;
              const linkDur = u.id === 'scout' ? 0.18 : 0.26;
              enterState(u, 'ATTACK_COMBO_LINK', linkDur);
            } else {
              const recDur =
                u.moveKind === 'overhead_heavy'
                  ? 0.68
                  : u.moveKind === 'iai_dash'
                    ? 0.62
                    : 0.46;
              enterState(u, 'ATTACK_RECOVER', recDur);
            }
          }
          break;
        }

        case 'ATTACK_COMBO_LINK': {
          u.yaw = lerpAngle(u.yaw, angleToPlayer, 1 - Math.exp(-12.0 * dt));
          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            u.moveKind = u.id === 'scout' ? 'twin_2' : 'kesa_2';
            enterState(u, 'ATTACK_SLASH', 0.21);
          }
          break;
        }

        case 'ATTACK_RECOVER': {
          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            u.attackCooldown = 1.15 + ((i * 0.31 + elapsed * 0.27) % 0.65);
            if (u.id === 'scout' && u.dodgeCooldown <= 0 && distToPlayer < 3.4) {
              triggerReactiveDodge(u, playerPos, true);
            } else if (distToPlayer < 3.6) {
              enterState(u, 'RETREAT_SPACE', 0.78 + (i % 2) * 0.22);
            } else {
              enterState(u, activeAttackers > 2 ? 'CIRCLE' : 'CHASE', 1.4);
            }
          }
          break;
        }

        case 'HIT_STUN': {
          u.stateTimer -= dt;
          if (u.stateTimer <= 0) {
            if (
              u.alerted &&
              u.dodgeCooldown <= 0 &&
              distToPlayer < 3.6 &&
              Math.random() < (u.id === 'scout' ? 0.55 : u.id === 'ronin' ? 0.42 : 0.3)
            ) {
              triggerReactiveDodge(u, playerPos, u.id === 'scout');
            } else {
              enterState(u, u.alerted ? (activeAttackers < 2 ? 'CHASE' : 'CIRCLE') : 'PATROL', 1.2);
            }
          }
          break;
        }
      }

      // Apply steered movement & project velocity into the Samurai's local forward/lateral frame
      u.pos.x += desiredMoveX * moveSpeed * dt;
      u.pos.z += desiredMoveZ * moveSpeed * dt;
      const targetSpeedNorm = clamp(moveSpeed / 4.3, 0, 1.15);
      const speedAlpha = 1 - Math.exp(-11 * dt);
      u.moveSpeedNorm = lerp(u.moveSpeedNorm, targetSpeedNorm, speedAlpha);

      const sinYaw = Math.sin(u.yaw);
      const cosYaw = Math.cos(u.yaw);
      const targetLocalFwd = clamp(((desiredMoveX * sinYaw + desiredMoveZ * cosYaw) * moveSpeed) / 4.3, -1.15, 1.15);
      const targetLocalSide = clamp(((desiredMoveX * cosYaw - desiredMoveZ * sinYaw) * moveSpeed) / 4.3, -1.15, 1.15);
      u.localVelFwd = lerp(u.localVelFwd, targetLocalFwd, speedAlpha);
      u.localVelSide = lerp(u.localVelSide, targetLocalSide, speedAlpha);

      resolveCollisionsAndBounds(u, colliders);

      // Stuck-Progress Watchdog: if an obstacle corner ever slows progress, flip side-bias or cycle waypoint
      if (moveSpeed > 1.0 && (u.state === 'PATROL' || u.state === 'CHASE' || u.state === 'RETURNING')) {
        u.stuckCheckTimer += dt;
        if (u.stuckCheckTimer >= 0.85) {
          const moved = Math.hypot(u.pos.x - u.stuckAnchorX, u.pos.z - u.stuckAnchorZ);
          if (moved < 0.38) {
            u.avoidBias = u.avoidBias === 1 ? -1 : 1;
            if (u.state === 'PATROL') {
              u.patrolIndex = (u.patrolIndex + 1) % u.patrolPoints.length;
            }
          }
          u.stuckCheckTimer = 0;
          u.stuckAnchorX = u.pos.x;
          u.stuckAnchorZ = u.pos.z;
        }
      } else {
        u.stuckCheckTimer = 0;
        u.stuckAnchorX = u.pos.x;
        u.stuckAnchorZ = u.pos.z;
      }

      u.rig.group.position.copy(u.pos);
      u.rig.group.rotation.y = u.yaw;
      updateUnitAnimation(u, dt, elapsed);

      const showHpBar = (u.alerted || u.hp < u.maxHp) && distToPlayer < 30;
      u.rig.hpBarGroup.visible = showHpBar;
      if (showHpBar) {
        u.rig.hpBarGroup.quaternion.copy(camera.quaternion);
        const hpRatio = clamp(u.hp / u.maxHp, 0.001, 1);
        u.rig.hpBarFill.scale.x = hpRatio;
        u.rig.hpBarFill.position.x = -u.rig.hpBarScaleWidth * 0.5 * (1 - hpRatio);
        u.rig.hpBarFillMat.color.setHex(hpRatio < 0.3 ? 0xf59e0b : 0xef4444);
      }
    }

    return ultSnapshot;
  }

  function tryPlayerMeleeHit(
    playerPos: THREE.Vector3,
    playerYaw: number,
    range: number,
    baseDamage: number,
    isHeavy: boolean,
    isCounter: boolean,
  ): { hitCount: number; hitPos: THREE.Vector3 | null } {
    if (squadUlt.active) return { hitCount: 0, hitPos: null };

    const fwdX = Math.sin(playerYaw);
    const fwdZ = Math.cos(playerYaw);
    let hitCount = 0;
    let closestDist = Infinity;
    let foundHit = false;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'DEAD') continue;
      const dx = u.pos.x - playerPos.x;
      const dz = u.pos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range) continue;

      const dot = dist < 0.85 ? 1 : (dx / dist) * fwdX + (dz / dist) * fwdZ;
      if (dot < -0.05) continue;

      if (applyDamageToUnit(u, baseDamage, playerPos, isHeavy, isCounter)) {
        hitCount++;
        if (dist < closestDist) {
          closestDist = dist;
          _hitPosOut.copy(u.pos);
          foundHit = true;
        }
      }
    }

    if (hitCount > 0) {
      callbacks.audio.playSamuraiSteelHit(isHeavy || isCounter);
      callbacks.vfx.hitStopTimer = isCounter ? 0.075 : isHeavy ? 0.055 : 0.032;
      callbacks.vfx.triggerShake(isCounter ? 0.24 : isHeavy ? 0.16 : 0.09);
    }

    return { hitCount, hitPos: foundHit ? _hitPosOut : null };
  }

  function trySkillWaveHit(wavePos: THREE.Vector3, skillDamage: number): boolean {
    if (squadUlt.active) return false;

    let hitAny = false;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'DEAD' || u.skillHitCooldown > 0) continue;
      const dist = Math.hypot(wavePos.x - u.pos.x, wavePos.z - u.pos.z);
      if (dist <= 2.45) {
        u.skillHitCooldown = 0.34;
        if (applyDamageToUnit(u, skillDamage, wavePos, true, false)) {
          hitAny = true;
        }
      }
    }
    if (hitAny) {
      callbacks.audio.playHitImpact(true);
      callbacks.vfx.triggerShake(0.18);
    }
    return hitAny;
  }

  function getNearestTarget(playerPos: THREE.Vector3, maxDist: number): SamuraiTargetInfo | null {
    let best: SamuraiUnit | null = null;
    let bestDist = maxDist;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'DEAD') continue;
      const d = Math.hypot(u.pos.x - playerPos.x, u.pos.z - playerPos.z);
      if (d < bestDist) {
        bestDist = d;
        best = u;
      }
    }
    if (!best) return null;
    return {
      id: best.id,
      name: best.preset.name,
      title: best.preset.title,
      pos: best.pos,
      hp: best.hp,
      maxHp: best.maxHp,
    };
  }

  function getTargetById(id: SamuraiVariantId): SamuraiTargetInfo | null {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.id === id && u.state !== 'DEAD') {
        return {
          id: u.id,
          name: u.preset.name,
          title: u.preset.title,
          pos: u.pos,
          hp: u.hp,
          maxHp: u.maxHp,
        };
      }
    }
    return null;
  }

  function isAnyAggro(): boolean {
    for (let i = 0; i < units.length; i++) {
      if (units[i].state !== 'DEAD' && units[i].alerted) return true;
    }
    return false;
  }

  function isUltActive(): boolean {
    return squadUlt.active;
  }

  return {
    update,
    triggerUltCounter,
    abortUlt,
    tryPlayerMeleeHit,
    trySkillWaveHit,
    getNearestTarget,
    getTargetById,
    isAnyAggro,
    isUltActive,
  };
}
