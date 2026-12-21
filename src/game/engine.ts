import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioEngine } from './audio';
import { prewarmBossAttackShaders } from './bossAttackVfx';
import { CombatFXSystem, createCombatFX } from './combatFX';
import {
  BaseBoss,
  BossContext,
  BossId,
  animateKuroganeAmbient,
  animateMizuchiAmbient,
  animateVaelorAmbient,
  buildKurogane,
  buildMizuchi,
  buildVaelor,
  clearKuroganeHazards,
  clearMizuchiHazards,
  clearVaelorHazards,
  damageVaelorBeamShield,
  resetKurogane,
  resetMizuchi,
  resetVaelor,
  tryKuroganeParry,
  updateKurogane,
  updateMizuchi,
  updateVaelor,
} from './bosses';
import { disposeLightPool, initLightPool } from './lightPool';
import {
  ATMOSPHERE,
  CONFIG,
  DAY_CYCLE_DURATION_SEC,
  ECLIPSE_ARENA,
  SHRINE_ARENA,
  WATER_ARENA,
  clamp,
  createRNG,
  createToonGradientMap,
  getBridgeHeight,
  getSurfaceType,
  getTerrainHeight,
  getWalkableHeight,
  isInWaterSanctum,
  lerp,
} from './constants';
import { AttackKind, createPlayerAnimator } from './playerAnimation';
import { buildAnimeCharacter } from './playerModel';
import {
  AetherisSaveData,
  BOSS_GOLD_REWARDS,
  BOSS_RESPAWN_DURATION_MS,
  GameSettings,
  MAX_TALENT_LEVEL,
  MAX_WEAPON_LEVEL,
  TalentKey,
  clearSaveData,
  computeCombatStats,
  createDefaultSaveData,
  formatCountdown,
  getTalentUpgradeCost,
  getTimeOfDayPhaseLabel,
  getWeaponUpgradeCost,
  loadSaveData,
  writeSaveData,
} from './progression';
import { createAtmosphericSky } from './skyShader';
import { VFXManager } from './vfx';
import { VillageNPC } from './village';
import { buildWorld } from './world';
import { MapLiveState, getWaypointById } from './waypoints';
import {
  MAIN_QUESTS,
  QuestId,
  QuestLiveEntry,
  QuestSnapshot,
  computeQuestStatuses,
  getNextAvailableQuestId,
  getQuestByBossId,
  getQuestById,
} from './quests';
import { SamuraiUltSnapshot, createSamuraiGroup } from './samuraiGroup';
import { SamuraiVariantId } from './samuraiModels';

const SHARD_KEYS = ['ember', 'tide', 'eclipse'] as const;

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface CharacterStatusSnapshot {
  gold: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  shards: { ember: boolean; tide: boolean; eclipse: boolean };
  bossesDefeated: number;
  totalBossKills: number;
  damageTaken: number;
  comboDamages: [number, number, number];
  skillDamage: number;
  skillCooldown: number;
  weaponName: string;
  weaponLevel: number;
  weaponMaxLevel: number;
  weaponAtkBonus: number;
  talents: {
    normalAttackLevel: number;
    skillAttackLevel: number;
    healthLevel: number;
  };
  storyCompleted: boolean;
}

export interface UpgradeResult {
  ok: boolean;
  reason?: 'insufficient_gold' | 'max_level';
  cost?: number;
  snapshot: CharacterStatusSnapshot;
}

export interface SettingsSnapshot {
  settings: GameSettings;
  lastSavedAt: number;
  gold: number;
  totalBossKills: number;
  storyCompleted: boolean;
  timeOfDayPhase: string;
  bossRespawnAt: Record<BossId, number | null>;
}

export interface AetherisEngineHandle {
  dispose: () => void;
  setMenuPaused: (paused: boolean) => void;
  getCharacterSnapshot: () => CharacterStatusSnapshot;
  upgradeTalent: (talent: TalentKey) => UpgradeResult;
  upgradeWeapon: () => UpgradeResult;
  saveProgressNow: () => number;
  getSettingsSnapshot: () => SettingsSnapshot;
  updateSettings: (patch: Partial<GameSettings>) => SettingsSnapshot;
  returnToPlaza: () => void;
  resetAllProgress: () => void;
  getMapState: () => MapLiveState;
  teleportToWaypoint: (waypointId: string) => boolean;
  playMapSound: (kind: 'open' | 'close' | 'select') => void;
  getQuestSnapshot: () => QuestSnapshot;
  navigateQuest: (questId: QuestId) => boolean;
  cancelQuestNavigation: () => void;
  claimQuestReward: (questId: QuestId) => { ok: boolean; rewardGold: number; snapshot: QuestSnapshot };
}

export interface EngineLoadOptions {
  onProgress?: (percent: number, stepLabel: string) => void;
  isCancelled?: () => boolean;
}

const yieldLoadingFrame = () =>
  new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.setTimeout(resolve, 0));
  });

export async function createAetherisEngine(
  canvas: HTMLCanvasElement,
  options?: EngineLoadOptions,
): Promise<AetherisEngineHandle | null> {
  const report = (percent: number, stepLabel: string) => {
    options?.onProgress?.(percent, stepLabel);
  };
  const cancelled = () => Boolean(options?.isCancelled?.());

  report(16, 'Initializing graphics engine…');
  await yieldLoadingFrame();
  if (cancelled()) return null;

  const isSoftwareGl = detectSoftwareWebGL();
  const rng = createRNG(20261212);
  const audio = new AudioEngine();
  const clock = new THREE.Clock();
  let menuPaused = false;
  let disposed = false;

  // =========================================================================
  // 1. RENDERER, ROOM ENVIRONMENT, LIGHTING & SKY DOME
  // =========================================================================
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });

  const getViewportSize = () => {
    const vv = window.visualViewport;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || vv?.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || vv?.height || window.innerHeight));
    return { w, h };
  };

  let lastViewportW = 0;
  let lastViewportH = 0;
  let lastDpr = 0;

  const initSize = getViewportSize();
  const initDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, CONFIG.MAX_PIXEL_RATIO);
  renderer.setPixelRatio(initDpr);
  // IMPORTANT: pass updateStyle=false so CSS `width: 100%; height: 100%` always governs fullscreen layout
  renderer.setSize(initSize.w, initSize.h, false);
  lastViewportW = initSize.w;
  lastViewportH = initSize.h;
  lastDpr = initDpr;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(ATMOSPHERE.day.fogColor.getHex(), 0.0023);

  // Subtle studio environment reflection so metallic gold trim & katana blade gleam naturally
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(
    CONFIG.BASE_FOV,
    initSize.w / initSize.h,
    0.2,
    720,
  );

  let vfxRef: VFXManager | null = null;
  let combatFXRef: CombatFXSystem | null = null;

  const syncViewportSize = (force = false) => {
    const { w, h } = getViewportSize();
    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, CONFIG.MAX_PIXEL_RATIO);
    if (!force && w === lastViewportW && h === lastViewportH && dpr === lastDpr) return;
    lastViewportW = w;
    lastViewportH = h;
    lastDpr = dpr;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    vfxRef?.setViewportSize(w, h);
    combatFXRef?.setSize(w, h, dpr);
  };

  const toonGradientMap = createToonGradientMap();

  const ambientLight = new THREE.AmbientLight(0x9ec0d8, 0.28);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(
    ATMOSPHERE.day.hemiSky.getHex(),
    ATMOSPHERE.day.hemiGround.getHex(),
    0.72,
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(
    ATMOSPHERE.day.dirColor.getHex(),
    ATMOSPHERE.day.dirIntensity,
  );
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 1024;
  sunLight.shadow.mapSize.height = 1024;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 140;
  const d = 40;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0007;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Subtle cool sky rim-light opposite the sun for crisp anime silhouette separation
  const rimLight = new THREE.DirectionalLight(0x8cd8ff, 0.44);
  rimLight.castShadow = false;
  scene.add(rimLight);
  scene.add(rimLight.target);

  // Pre-allocate pooled dynamic PointLights before world/shader compilation so NUM_POINT_LIGHTS never changes
  initLightPool(scene);
  const sunShadowTexel = (d * 2) / sunLight.shadow.mapSize.width;

  const skySystem = createAtmosphericSky(scene);
  const skyMat = skySystem.material;

  // =========================================================================
  // 2. BUILD WORLD, VFX, UPGRADED PLAYER & 3 BOSSES
  // =========================================================================
  report(30, 'Shaping the Shattered Valley…');
  await yieldLoadingFrame();
  if (cancelled()) {
    audio.dispose();
    toonGradientMap.dispose();
    renderer.dispose();
    return null;
  }

  const world = buildWorld(
    scene,
    toonGradientMap,
    rng,
    isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy(),
  );
  const vfx = new VFXManager(scene, camera, document.getElementById('damage-layer'));
  vfxRef = vfx;
  vfx.setViewportSize(initSize.w, initSize.h);

  report(54, 'Preparing hero & equipment…');
  await yieldLoadingFrame();
  if (cancelled()) {
    vfx.dispose();
    audio.dispose();
    toonGradientMap.dispose();
    renderer.dispose();
    return null;
  }

  const playerStartPos = new THREE.Vector3(0, getWalkableHeight(0, 6.5), 6.5);
  const playerRig = buildAnimeCharacter(scene, toonGradientMap, playerStartPos);
  const playerAnimator = createPlayerAnimator();
  const combatFX = createCombatFX(renderer, scene, isSoftwareGl, playerRig.bodyGroup);
  combatFXRef = combatFX;
  combatFX.setSize(lastViewportW, lastViewportH, lastDpr);

  const player = {
    rig: playerRig,
    pos: playerStartPos.clone(),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: Math.PI,
    onGround: true,
    coyoteTimer: 0,
    hp: 100,
    maxHp: 100,
    dead: false,
    deathTimer: 0,
    deathOverlayShown: false,
    deathButtonReady: false,
    deathWispTimer: 0,
    slainBy: '',
    iFrameTimer: 0,
    stamina: 100,
    maxStamina: 100,
    staminaRegenDelay: 0,
    staminaExhausted: false,
    isSprinting: false,
    dashTimer: 0,
    dashCooldown: 0,
    dashDir: new THREE.Vector3(0, 0, -1),
    attackTimer: 0,
    attackDuration: 0.36,
    attackKind: 'combo' as AttackKind,
    attackVfxFired: false,
    comboStep: 0,
    comboWindow: 0,
    attackHitDone: false,
    perfectDodgeWindow: 0,
    perfectDodgeCooldown: 0,
    perfectDodgeSlowMo: 0,
    perfectDodgeFlashTimer: 0,
    counterWindow: 0,
    counterAttackActive: false,
    lockedOn: false,
    lockedSamuraiId: null as SamuraiVariantId | null,
    skillCooldown: 0,
    landTimer: 0,
    landStrength: 0,
    animTime: 0,
    lastStepCycle: 0,
  };

  // Load persisted save data & compute upgraded combat stats
  const { data: initialSave, hasExistingSave } = loadSaveData();
  const progression = {
    gold: initialSave.gold,
    weaponLevel: initialSave.weaponLevel,
    talents: { ...initialSave.talents },
    storyCompleted: initialSave.storyCompleted,
    introSeen: initialSave.introSeen,
    bossFirstCleared: { ...initialSave.bossFirstCleared },
    bossDefeatCount: { ...initialSave.bossDefeatCount },
    bossRespawnAt: { ...initialSave.bossRespawnAt },
    trackedQuestId: initialSave.trackedQuestId as QuestId | null,
    questRewardsClaimed: { ...initialSave.questRewardsClaimed },
    lastSavedAt: initialSave.savedAt,
    settings: { ...initialSave.settings },
  };
  let liveStats = computeCombatStats(progression.weaponLevel, progression.talents);
  player.maxHp = liveStats.maxHp;
  player.hp = clamp(initialSave.hp, 1, liveStats.maxHp);
  player.maxStamina = liveStats.maxStamina;
  player.stamina = liveStats.maxStamina;
  if (hasExistingSave && initialSave.playerPos) {
    const sx = clamp(initialSave.playerPos.x, -140, 140);
    const sz = clamp(initialSave.playerPos.z, -140, 140);
    player.pos.set(sx, getWalkableHeight(sx, sz), sz);
    player.rig.group.position.copy(player.pos);
  }

  report(68, 'Summoning the Three Guardians…');
  await yieldLoadingFrame();
  if (cancelled()) {
    vfx.dispose();
    audio.dispose();
    toonGradientMap.dispose();
    renderer.dispose();
    return null;
  }

  const kurogane = buildKurogane(scene, toonGradientMap);
  const mizuchi = buildMizuchi(scene, toonGradientMap);
  const vaelor = buildVaelor(scene, toonGradientMap);

  // =========================================================================
  // 3. STORY PROGRESSION, HUD HELPERS & ATMOSPHERE STATE
  // =========================================================================
  const storyState = {
    startTime: performance.now(),
    damageTaken: initialSave.damageTaken,
    shards: { ...initialSave.shards },
    tideSealBroken: initialSave.tideSealBroken,
    sealBroken: initialSave.sealBroken,
    worldRestored: initialSave.storyCompleted,
    endingMode: 'NONE' as 'NONE' | 'SLOWMO' | 'CUTSCENE',
    endingTimer: 0,
    cutsceneStartCam: new THREE.Vector3(),
  };

  if (storyState.tideSealBroken) {
    world.waterBarrierMesh.visible = false;
  }
  if (storyState.sealBroken) {
    world.eclipseBarrierMesh.visible = false;
  }
  if (storyState.worldRestored) {
    world.goldenFireflies.visible = true;
  }

  // Luminous 3D Golden Quest Navigation Beacon (beam + rotating faceted diamond)
  const questBeaconGroup = new THREE.Group();
  questBeaconGroup.visible = false;
  const beaconBeamGeo = new THREE.CylinderGeometry(0.18, 0.52, 46, 12, 1, true);
  beaconBeamGeo.translate(0, 23, 0);
  const beaconBeamMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beaconBeamMesh = new THREE.Mesh(beaconBeamGeo, beaconBeamMat);
  const beaconCoreGeo = new THREE.CylinderGeometry(0.05, 0.14, 46, 8, 1, true);
  beaconCoreGeo.translate(0, 23, 0);
  const beaconCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfffbeb,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beaconCoreMesh = new THREE.Mesh(beaconCoreGeo, beaconCoreMat);
  const beaconRingGeo = new THREE.RingGeometry(1.5, 2.25, 28);
  beaconRingGeo.rotateX(-Math.PI / 2);
  const beaconRingMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beaconRingMesh = new THREE.Mesh(beaconRingGeo, beaconRingMat);
  beaconRingMesh.position.y = 0.25;
  const beaconDiamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.92, 0),
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
    }),
  );
  beaconDiamond.scale.set(0.72, 1.35, 0.72);
  beaconDiamond.position.y = 6.2;
  questBeaconGroup.add(beaconBeamMesh, beaconCoreMesh, beaconRingMesh, beaconDiamond);
  scene.add(questBeaconGroup);

  const _questProjVec = new THREE.Vector3();
  const _camForward = new THREE.Vector3();
  const _camRight = new THREE.Vector3();
  const _toQuest = new THREE.Vector3();
  let lastQuestDistLabel = '';

  const emitQuestStateChanged = () => {
    window.dispatchEvent(new CustomEvent('aetheris-quest-change'));
  };

  // Validate tracked quest on load (if already defeated, clear tracking so player claims/picks next)
  const initialQuestStatuses = computeQuestStatuses(
    progression.bossFirstCleared,
    storyState.shards,
    progression.questRewardsClaimed,
  );
  if (
    progression.trackedQuestId &&
    initialQuestStatuses[progression.trackedQuestId].objectiveDone
  ) {
    progression.trackedQuestId = getNextAvailableQuestId(
      progression.bossFirstCleared,
      storyState.shards,
      progression.questRewardsClaimed,
    );
  }

  // Cinematic Boss Intro Cutscene Director State
  const BOSS_INTRO_META: Record<
    BossId,
    { tag: string; name: string; epithet: string; theme: 'theme-crimson' | 'theme-aqua' | 'theme-violet'; duration: number }
  > = {
    kurogane: {
      tag: 'SHRINE WARDEN',
      name: 'KUROGANE',
      epithet: 'Blade of the Fallen Torii',
      theme: 'theme-crimson',
      duration: 4.6,
    },
    mizuchi: {
      tag: 'TIDE SOVEREIGN',
      name: 'MIZUCHI',
      epithet: 'Empress of the Sunken Tide',
      theme: 'theme-aqua',
      duration: 4.6,
    },
    vaelor: {
      tag: 'THE ECLIPSE SOVEREIGN',
      name: 'VAELOR',
      epithet: 'Herald of the Shattered Sun',
      theme: 'theme-violet',
      duration: 4.8,
    },
  };

  const bossIntro = {
    active: false,
    bossId: null as BossId | null,
    timer: 0,
    duration: 4.6,
    played: { kurogane: false, mizuchi: false, vaelor: false },
    pulse1: false,
    pulse2: false,
    pulse3: false,
    cardShown: false,
    savedPlayerPos: new THREE.Vector3(),
  };

  // Opening Awakening RPG Cutscene Director (4 auto-advancing beats, ~15.5s)
  const OPENING_BEATS = [
    {
      start: 0.0,
      end: 4.2,
      line: 'The valley is silent... The Aether Monolith has shattered.',
    },
    {
      start: 4.2,
      end: 8.2,
      line: 'Three shards torn away — dragged into the Shrine, the Tide, and the Eclipse.',
    },
    {
      start: 8.2,
      end: 12.2,
      line: 'Kurogane, Mizuchi, Vaelor... I will reclaim every shard and restore Aetheris.',
    },
    {
      start: 12.2,
      end: 15.5,
      line: "Let's move.",
    },
  ];

  const openingIntro = {
    active: false,
    timer: 0,
    duration: 15.5,
    currentBeat: -1,
    typedChars: 0,
    lastTickChar: -1,
    boxShown: false,
    monolithSparkDone: false,
    monolithPulseDone: false,
    katanaDrawDone: false,
  };

  // Monolith Light Beam -> Barrier Shatter Cutscenes (Tide Seal after Chapter I, Eclipse Seal after Chapter II)
  const TIDE_SEAL_CUTSCENE_BEATS = [
    {
      start: 0.35,
      end: 4.1,
      line: 'The Ember shard awakens the Monolith — a beam surges toward Crystal Lake!',
    },
    {
      start: 4.1,
      end: 7.7,
      line: 'The Tide Seal has shattered! Mizuchi awaits in the Sunken Sanctum.',
    },
  ];

  const SEAL_CUTSCENE_BEATS = [
    {
      start: 0.35,
      end: 4.1,
      line: 'The Ember and Tide shards resonate — the Monolith is channeling its light!',
    },
    {
      start: 4.1,
      end: 7.7,
      line: 'The Eclipse Seal has shattered! Vaelor awaits at Eclipse Peak.',
    },
  ];

  interface BarrierShard {
    mesh: THREE.Mesh;
    vel: THREE.Vector3;
    rotVel: THREE.Vector3;
    life: number;
    maxLife: number;
  }

  const sealCutscene = {
    active: false,
    target: 'eclipse' as 'tide' | 'eclipse',
    pendingTarget: null as 'tide' | 'eclipse' | null,
    pendingDelay: 0,
    timer: 0,
    duration: 8.4,
    currentBeat: -1,
    typedChars: 0,
    lastTickChar: -1,
    boxShown: false,
    chargePulseDone: false,
    beamFired: false,
    barrierShattered: false,
    beamLen: 96.6,
    beamStart: new THREE.Vector3(),
    beamEnd: new THREE.Vector3(),
    beamDir: new THREE.Vector3(),
    beamRight: new THREE.Vector3(),
    beamGroup: null as THREE.Group | null,
    beamBodyGroup: null as THREE.Group | null,
    beamCoreMat: null as THREE.MeshBasicMaterial | null,
    beamMidMat: null as THREE.MeshBasicMaterial | null,
    beamOuterMat: null as THREE.MeshBasicMaterial | null,
    muzzleOrb: null as THREE.Mesh | null,
    muzzleOrbMat: null as THREE.MeshBasicMaterial | null,
    beamRings: [] as THREE.Mesh[],
    impactRing: null as THREE.Mesh | null,
    impactHalo: null as THREE.Mesh | null,
    shards: [] as BarrierShard[],
  };

  const cleanupSealCutsceneVisuals = () => {
    if (sealCutscene.beamGroup) {
      sealCutscene.beamGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      scene.remove(sealCutscene.beamGroup);
      sealCutscene.beamGroup = null;
      sealCutscene.beamBodyGroup = null;
      sealCutscene.beamCoreMat = null;
      sealCutscene.beamMidMat = null;
      sealCutscene.beamOuterMat = null;
      sealCutscene.muzzleOrb = null;
      sealCutscene.muzzleOrbMat = null;
      sealCutscene.beamRings = [];
    }
    if (sealCutscene.impactRing) {
      sealCutscene.impactRing.geometry.dispose();
      (sealCutscene.impactRing.material as THREE.Material).dispose();
      scene.remove(sealCutscene.impactRing);
      sealCutscene.impactRing = null;
    }
    if (sealCutscene.impactHalo) {
      sealCutscene.impactHalo.geometry.dispose();
      (sealCutscene.impactHalo.material as THREE.Material).dispose();
      scene.remove(sealCutscene.impactHalo);
      sealCutscene.impactHalo = null;
    }
    for (const s of sealCutscene.shards) {
      s.mesh.geometry.dispose();
      (s.mesh.material as THREE.Material).dispose();
      scene.remove(s.mesh);
    }
    sealCutscene.shards = [];
  };

  // Bespoke Cinematic Boss Death Cutscene Director (Kurogane, Mizuchi & Epic Vaelor Supernova)
  interface DeathParticleShard {
    mesh: THREE.Mesh;
    vel: THREE.Vector3;
    rotVel: THREE.Vector3;
    life: number;
    maxLife: number;
    swirlAngle?: number;
    swirlRadius?: number;
  }

  const bossDeath = {
    active: false,
    bossId: null as BossId | null,
    timer: 0,
    duration: 4.8,
    phase1Done: false,
    phase2Done: false,
    implosionHumDone: false,
    dissolved: false,
    beamSpawned: false,
    bannerShown: false,
    pendingSealChain: false,
    pendingSealTarget: null as 'tide' | 'eclipse' | null,
    bossBasePos: new THREE.Vector3(),
    shards: [] as DeathParticleShard[],
    vfxGroup: null as THREE.Group | null,
    supernovaCore: null as THREE.Mesh | null,
    supernovaRing1: null as THREE.Mesh | null,
    supernovaRing2: null as THREE.Mesh | null,
    supernovaFlash: null as THREE.Mesh | null,
  };

  const cleanupBossDeathVisuals = () => {
    if (bossDeath.vfxGroup) {
      bossDeath.vfxGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      scene.remove(bossDeath.vfxGroup);
      bossDeath.vfxGroup = null;
      bossDeath.supernovaCore = null;
      bossDeath.supernovaRing1 = null;
      bossDeath.supernovaRing2 = null;
      bossDeath.supernovaFlash = null;
    }
    for (const s of bossDeath.shards) {
      s.mesh.geometry.dispose();
      (s.mesh.material as THREE.Material).dispose();
      scene.remove(s.mesh);
    }
    bossDeath.shards = [];
  };

  // Solace Haven Village Interactive NPC Dialogue & Healing Shrine State
  type VillageInteractable = { type: 'shrine' } | { type: 'npc'; npc: VillageNPC };
  const npcDialogue = {
    active: false,
    npc: null as VillageNPC | null,
    lines: [] as string[],
    lineIndex: 0,
    typedChars: 0,
    timer: 0,
    lastTickChar: -1,
  };
  let activeInteractable: VillageInteractable | null = null;
  let shrineHealCooldown = 0;

  // Natural full-day cycle state (0..1: Dawn -> Daylight -> Golden Sunset -> Starlit Night)
  let worldTimeOfDay = initialSave.worldTimeOfDay;
  let eclipseAtmoBlend = 0;
  let auroraAtmoBlend = 0;
  let sealToastTimeout: number | null = null;
  let victoryBannerTimeout: number | null = null;
  let autoSaveTimer = 0;
  let respawnCheckTimer = 0;

  audio.setEnabled(progression.settings.soundEnabled);

  const showSealToast = (msg: string, duration = 2600) => {
    const el = document.getElementById('seal-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    if (sealToastTimeout !== null) window.clearTimeout(sealToastTimeout);
    sealToastTimeout = window.setTimeout(() => el.classList.remove('visible'), duration);
  };

  const updateGoldHUD = () => {
    const goldEl = document.getElementById('gold-hud-value');
    if (goldEl) goldEl.textContent = progression.gold.toLocaleString();
  };

  const spawnSideGoldGainBadge = (amount: number) => {
    const feed = document.getElementById('gold-gain-feed');
    if (!feed) return;
    const item = document.createElement('div');
    item.className = 'gold-gain-chip';
    item.innerHTML = `<svg class="gold-coin-svg hud" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9.2" fill="#eab308" stroke="#fef08a" stroke-width="1.6"/><circle cx="12" cy="12" r="5.6" stroke="#a16207" stroke-width="1.4"/><path d="M12 8.4v7.2M9.8 12h4.4" stroke="#fef9c3" stroke-width="1.4" stroke-linecap="round"/></svg><span class="tabular-nums">+${amount.toLocaleString()}</span>`;
    feed.appendChild(item);
    // Keep at most 3 simultaneous chips stacked cleanly
    while (feed.children.length > 3) {
      feed.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      item.remove();
    }, 2400);
  };

  const buildSavePayload = (): AetherisSaveData => ({
    version: 1,
    savedAt: progression.lastSavedAt,
    gold: progression.gold,
    weaponLevel: progression.weaponLevel,
    talents: { ...progression.talents },
    hp: Math.max(1, Math.ceil(player.hp)),
    shards: { ...storyState.shards },
    tideSealBroken: storyState.tideSealBroken,
    sealBroken: storyState.sealBroken,
    storyCompleted: progression.storyCompleted,
    introSeen: progression.introSeen,
    bossFirstCleared: { ...progression.bossFirstCleared },
    bossDefeatCount: { ...progression.bossDefeatCount },
    bossRespawnAt: { ...progression.bossRespawnAt },
    trackedQuestId: progression.trackedQuestId,
    questRewardsClaimed: { ...progression.questRewardsClaimed },
    damageTaken: Math.round(storyState.damageTaken),
    worldTimeOfDay: Number(worldTimeOfDay.toFixed(4)),
    playerPos: {
      x: Number(player.pos.x.toFixed(2)),
      y: Number(player.pos.y.toFixed(2)),
      z: Number(player.pos.z.toFixed(2)),
    },
    settings: {
      ...progression.settings,
      soundEnabled: audio.enabled,
    },
  });

  const persistProgress = (force = false): number => {
    if (!force && !progression.settings.autoSave) return progression.lastSavedAt;
    const savedAt = writeSaveData(buildSavePayload());
    progression.lastSavedAt = savedAt;
    return savedAt;
  };

  const refreshLiveCombatStats = (healDelta = 0) => {
    const prevMaxHp = player.maxHp;
    liveStats = computeCombatStats(progression.weaponLevel, progression.talents);
    player.maxHp = liveStats.maxHp;
    player.maxStamina = liveStats.maxStamina;
    if (healDelta > 0) {
      player.hp = Math.min(player.maxHp, player.hp + healDelta);
    } else if (player.maxHp > prevMaxHp) {
      player.hp = Math.min(player.maxHp, player.hp + (player.maxHp - prevMaxHp));
    } else {
      player.hp = Math.min(player.maxHp, player.hp);
    }
    player.stamina = Math.min(player.maxStamina, player.stamina);
    updatePlayerHPUI();
  };

  // Reusable gold reward pipeline (used by bosses now & field monsters in future updates)
  // Shows a sleek side coin badge (+amount) right beside the Gold HUD — zero giant center popup
  const awardGold = (amount: number) => {
    if (amount <= 0) return;
    progression.gold += amount;
    updateGoldHUD();
    spawnSideGoldGainBadge(amount);
    persistProgress(true);
  };

  const updateShardHUD = () => {
    document.getElementById('shard-ember')?.classList.toggle('lit', storyState.shards.ember);
    document.getElementById('shard-tide')?.classList.toggle('lit', storyState.shards.tide);
    document.getElementById('shard-eclipse')?.classList.toggle('lit', storyState.shards.eclipse);
  };

  const updatePlayerHPUI = () => {
    const pct = clamp((player.hp / player.maxHp) * 100, 0, 100);
    const wrap = document.getElementById('player-hp-wrap');
    const fill = document.getElementById('player-hp-fill');
    const delay = document.getElementById('player-hp-delay');
    const text = document.getElementById('player-hp-text');
    if (fill) fill.style.width = `${pct}%`;
    if (delay) delay.style.width = `${pct}%`;
    if (text) text.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    if (wrap) {
      wrap.classList.toggle('hp-low', pct <= 26);
      wrap.classList.toggle('hp-mid', pct > 26 && pct <= 55);
    }
  };

  const updateBossHPUI = (bossObj: BaseBoss | null) => {
    if (!bossObj) return;
    const pct = clamp((bossObj.hp / bossObj.maxHp) * 100, 0, 100);
    const fill = document.getElementById('boss-hp-fill');
    const delay = document.getElementById('boss-hp-delay');
    const hpValue = document.getElementById('boss-hp-value');
    if (fill) fill.style.width = `${pct}%`;
    if (delay) delay.style.width = `${pct}%`;
    if (hpValue) hpValue.textContent = `${Math.max(0, Math.ceil(bossObj.hp))} / ${bossObj.maxHp}`;
  };

  const formatBossEpithet = (raw: string): string =>
    raw
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());

  const showBossHUD = (bossObj: BaseBoss, themeClass: 'theme-crimson' | 'theme-aqua' | 'theme-violet') => {
    const hud = document.getElementById('boss-hud');
    const title = document.getElementById('boss-title');
    const epithet = document.getElementById('boss-epithet');
    const badge = document.getElementById('boss-phase-badge');
    if (hud) hud.className = `visible ${themeClass}`;
    const parts = bossObj.title.split('·').map((s) => s.trim());
    if (title) title.textContent = parts[0] || bossObj.title;
    if (epithet) epithet.textContent = parts[1] ? formatBossEpithet(parts[1]) : '';
    if (badge) {
      if (bossObj.phase === 2) {
        badge.textContent =
          bossObj.id === 'kurogane'
            ? 'Phase II · Enraged'
            : bossObj.id === 'mizuchi'
              ? 'Phase II · Monsoon'
              : 'Phase II · Convergence';
      } else {
        badge.textContent = 'Phase I';
      }
      badge.classList.toggle('enraged', bossObj.phase === 2);
    }
    updateBossHPUI(bossObj);
  };

  const hideBossHUD = () => {
    document.getElementById('boss-hud')?.classList.remove('visible');
    player.lockedOn = false;
    player.perfectDodgeSlowMo = 0;
    player.perfectDodgeFlashTimer = 0;
    player.counterWindow = 0;
    document.getElementById('btn-lock')?.classList.remove('available', 'locked');
    document.getElementById('perfect-dodge-vignette')?.classList.remove('active');
    document.getElementById('perfect-dodge-flash')?.classList.remove('visible');
  };

  const getActiveBoss = (): BaseBoss | null => {
    if (kurogane.engaged && !kurogane.dead) return kurogane;
    if (mizuchi.engaged && !mizuchi.dead) return mizuchi;
    if (vaelor.engaged && !vaelor.dead) return vaelor;
    return null;
  };

  const anyOtherBossEngaged = (excludeId: BossId): boolean => {
    if (excludeId !== 'kurogane' && kurogane.engaged) return true;
    if (excludeId !== 'mizuchi' && mizuchi.engaged) return true;
    if (excludeId !== 'vaelor' && vaelor.engaged) return true;
    return false;
  };

  const perfectDodgeVignetteEl = document.getElementById('perfect-dodge-vignette');
  const perfectDodgeFlashEl = document.getElementById('perfect-dodge-flash');
  const attackBtnTextEl = document.getElementById('attack-btn-text');

  const triggerPerfectDodge = () => {
    player.perfectDodgeWindow = 0;
    player.perfectDodgeCooldown = 2.6;
    player.iFrameTimer = Math.max(player.iFrameTimer, 0.74);
    player.perfectDodgeSlowMo = 0.95;
    player.perfectDodgeFlashTimer = 0.95;
    player.counterWindow = 1.65;
    // Reward crisp evasion with instant stamina recovery & shorter dash cooldown
    player.stamina = Math.min(player.maxStamina, player.stamina + 28);
    player.staminaRegenDelay = 0;
    player.staminaExhausted = false;
    player.dashCooldown = Math.max(0, player.dashCooldown - 0.35);

    audio.playPerfectDodge();
    audio.setSlowMoFilter(1.0);
    vfx.triggerShake(0.18);
    vfx.spawnBurst(player.pos, 0x38bdf8, 16, 2.3);
    vfx.spawnBurst(player.pos, 0xfde047, 10, 1.9);
    vfx.spawnSlashArc(player.pos, player.yaw, 2.4, 0x7dd3fc, 0, 0, 0.28, 1, 0.85);
    combatFX.triggerPerfectDodge(player.pos, player.yaw, player.rig.bodyGroup);
    perfectDodgeVignetteEl?.classList.add('active');
    perfectDodgeFlashEl?.classList.add('visible');
  };

  const damagePlayer = (amount: number, ignoreIFrames = false) => {
    if (
      player.dead ||
      storyState.endingMode !== 'NONE' ||
      bossIntro.active ||
      bossDeath.active ||
      openingIntro.active ||
      sealCutscene.active ||
      sealCutscene.pendingDelay > 0
    ) {
      return;
    }

    // Realistic Perfect Dodge detection: dodging right as an avoidable boss or samurai strike connects!
    if (
      !ignoreIFrames &&
      player.perfectDodgeWindow > 0 &&
      player.perfectDodgeCooldown <= 0 &&
      (getActiveBoss() !== null || samuraiGroup.isAnyAggro())
    ) {
      triggerPerfectDodge();
      return;
    }

    if (!ignoreIFrames && player.iFrameTimer > 0) {
      return;
    }

    player.hp = Math.max(0, player.hp - amount);
    storyState.damageTaken += amount;
    player.iFrameTimer = 0.65;
    audio.playPlayerHurt();
    vfx.triggerShake(0.32);
    vfx.spawnBurst(player.pos, 0xfb7185, 10, 1.5);
    vfx.spawnDamageNumber(player.pos, amount, 'player-hit');
    updatePlayerHPUI();

    if (player.hp <= 0) {
      const killer = getActiveBoss();
      player.slainBy = killer ? killer.title : samuraiGroup.isAnyAggro() ? 'The Samurai Group' : '';
      player.dead = true;
      player.deathTimer = 0;
      player.deathOverlayShown = false;
      player.deathButtonReady = false;
      player.deathWispTimer = 0;
      player.attackTimer = 0;
      player.dashTimer = 0;
      player.perfectDodgeWindow = 0;
      player.perfectDodgeSlowMo = 0;
      player.perfectDodgeFlashTimer = 0;
      player.counterWindow = 0;
      player.counterAttackActive = false;
      player.lockedOn = false;
      player.lockedSamuraiId = null;
      perfectDodgeVignetteEl?.classList.remove('active');
      perfectDodgeFlashEl?.classList.remove('visible');
      audio.setSlowMoFilter(0);
      combatFX.reset();
      samuraiGroup.abortUlt();
      document.body.classList.remove('samurai-ult-active');
      document.getElementById('samurai-ult-prompt')?.classList.remove('visible', 'surge');
      input.jumpQueued = false;
      input.dashQueued = false;
      input.dashHeld = false;
      input.attackQueued = false;
      input.skillQueued = false;
      resetJoystick();
      closeNpcDialogue();
      setGameplayUIVisible(false);
      vfx.hitStopTimer = 0.11;
      vfx.triggerShake(0.46);
      audio.playPlayerDeath();
      vfx.spawnBurst(player.pos, 0xf43f5e, 14, 2.0);
      vfx.spawnBurst(player.pos, 0x7dd3fc, 16, 2.5);
      audio.setMusicTrack('explore');
    }
  };

  report(82, 'Deploying Shrine Samurai…');
  await yieldLoadingFrame();
  if (cancelled()) {
    combatFX.dispose();
    vfx.dispose();
    audio.dispose();
    toonGradientMap.dispose();
    renderer.dispose();
    return null;
  }

  // Open-World Enemy Faction: The Samurai Group (4 unique samurai patrolling Ronin Camp)
  const samuraiGroup = createSamuraiGroup(scene, {
    audio,
    vfx,
    damagePlayer,
    onSamuraiDefeated: (preset) => {
      awardGold(preset.goldReward);
    },
    onPlayerUltCounter: (attackerPos, strikeIndex, perfectAllThree) => {
      const dx = attackerPos.x - player.pos.x;
      const dz = attackerPos.z - player.pos.z;
      if (Math.hypot(dx, dz) > 0.08) {
        player.yaw = Math.atan2(dx, dz);
      }
      player.attackKind = 'combo';
      player.comboStep = strikeIndex === 3 ? 3 : strikeIndex === 2 ? 2 : 1;
      player.attackDuration = 0.36;
      player.attackTimer = 0.36;
      player.attackHitDone = true;
      player.attackVfxFired = true;
      player.counterAttackActive = true;
      player.comboWindow = 0.65;
      // Crisp crossed steel + Aether deflect slash from Kael's katana
      vfx.spawnSlashArc(
        player.pos,
        player.yaw,
        perfectAllThree ? 4.3 : 3.6,
        0xfde047,
        0.2,
        0.3,
        0.28,
        strikeIndex === 2 ? -1 : 1,
        1.25,
      );
      vfx.spawnSlashArc(
        player.pos,
        player.yaw,
        perfectAllThree ? 3.9 : 3.25,
        0x38bdf8,
        -0.18,
        -0.28,
        0.26,
        strikeIndex === 2 ? 1 : -1,
        1.18,
      );
      combatFX.triggerCounterFlash(player.pos, player.yaw, player.rig.bodyGroup, perfectAllThree);
    },
  });
  const _samuraiPlayerSignals = {
    isAttacking: false,
    isSkill: false,
    yaw: 0,
    canTriggerSquadUlt: false,
  };

  const setGameplayUIVisible = (visible: boolean) => {
    const hud = document.getElementById('hud');
    const joy = document.getElementById('joystick-zone');
    const cluster = document.getElementById('combat-cluster');
    if (hud) hud.style.opacity = visible ? '1' : '0';
    if (joy) joy.style.display = visible ? 'flex' : 'none';
    if (cluster) cluster.style.display = visible ? 'block' : 'none';
    if (!visible) {
      document.getElementById('interact-prompt-btn')?.classList.remove('visible');
    }
  };

  const setDialogueSpeaker = (name: string, role: string, interactive = false) => {
    const nameEl = document.getElementById('rpg-speaker-name');
    const roleEl = document.getElementById('rpg-speaker-role');
    const boxEl = document.getElementById('rpg-dialogue-box');
    if (nameEl) nameEl.textContent = name;
    if (roleEl) roleEl.textContent = role;
    if (boxEl) boxEl.classList.toggle('interactive', interactive);
  };

  const closeNpcDialogue = () => {
    if (!npcDialogue.active) return;
    npcDialogue.active = false;
    npcDialogue.npc = null;
    npcDialogue.lines = [];
    npcDialogue.lineIndex = 0;
    npcDialogue.typedChars = 0;
    npcDialogue.timer = 0;
    const boxEl = document.getElementById('rpg-dialogue-box');
    boxEl?.classList.remove('visible', 'interactive');
  };

  const openNpcDialogue = (npc: VillageNPC) => {
    const lines = npc.getLines({
      shards: storyState.shards,
      sealBroken: storyState.sealBroken,
      worldRestored: storyState.worldRestored,
      isSunset: worldTimeOfDay >= 0.48 && worldTimeOfDay < 0.9,
    });
    if (lines.length === 0) return;
    npcDialogue.active = true;
    npcDialogue.npc = npc;
    npcDialogue.lines = lines;
    npcDialogue.lineIndex = 0;
    npcDialogue.typedChars = 0;
    npcDialogue.timer = 0;
    npcDialogue.lastTickChar = -1;

    setDialogueSpeaker(npc.name, npc.role, true);
    const dlgText = document.getElementById('rpg-dialogue-text');
    const dlgFill = document.getElementById('rpg-dialogue-progress-fill');
    if (dlgText) dlgText.textContent = '';
    if (dlgFill) dlgFill.style.transform = `scaleX(${1 / lines.length})`;
    document.getElementById('rpg-dialogue-box')?.classList.add('visible');
    document.getElementById('interact-prompt-btn')?.classList.remove('visible');

    // Gently face Kael toward the villager
    player.yaw = Math.atan2(npc.pos.x - player.pos.x, npc.pos.z - player.pos.z);
    audio.playDialogueTick();
  };

  const triggerVillageInteract = () => {
    if (
      player.dead ||
      openingIntro.active ||
      bossIntro.active ||
      bossDeath.active ||
      sealCutscene.active ||
      storyState.endingMode !== 'NONE'
    ) {
      return;
    }

    if (npcDialogue.active) {
      const currentLine = npcDialogue.lines[npcDialogue.lineIndex] || '';
      const dlgText = document.getElementById('rpg-dialogue-text');
      const dlgFill = document.getElementById('rpg-dialogue-progress-fill');
      if (npcDialogue.typedChars < currentLine.length) {
        npcDialogue.typedChars = currentLine.length;
        if (dlgText) dlgText.textContent = currentLine;
        audio.playDialogueTick();
      } else if (npcDialogue.lineIndex < npcDialogue.lines.length - 1) {
        npcDialogue.lineIndex += 1;
        npcDialogue.typedChars = 0;
        npcDialogue.timer = 0;
        npcDialogue.lastTickChar = -1;
        if (dlgText) dlgText.textContent = '';
        if (dlgFill) {
          dlgFill.style.transform = `scaleX(${(npcDialogue.lineIndex + 1) / npcDialogue.lines.length})`;
        }
        audio.playDialogueTick();
      } else {
        closeNpcDialogue();
      }
      return;
    }

    if (!activeInteractable) return;

    if (activeInteractable.type === 'shrine') {
      if (shrineHealCooldown > 0) return;
      shrineHealCooldown = 2.0;
      player.hp = player.maxHp;
      player.stamina = player.maxStamina;
      updatePlayerHPUI();
      audio.playHealChime();
      vfx.spawnBurst(new THREE.Vector3(player.pos.x, player.pos.y + 1.0, player.pos.z), 0x34d399, 18, 2.2);
      vfx.spawnBurst(new THREE.Vector3(player.pos.x, player.pos.y + 1.4, player.pos.z), 0xfef08a, 14, 1.9);
      vfx.spawnBurst(
        new THREE.Vector3(
          world.village.healingShrinePos.x,
          world.village.healingShrinePos.y + 1.8,
          world.village.healingShrinePos.z,
        ),
        0x5eead4,
        16,
        2.5,
      );
      showSealToast('✦ Restored at Sanctuary Shrine — Full HP & Stamina ✦', 2800);
      persistProgress(true);
    } else if (activeInteractable.type === 'npc') {
      openNpcDialogue(activeInteractable.npc);
    }
  };

  const startOpeningIntro = () => {
    closeNpcDialogue();
    openingIntro.active = true;
    openingIntro.timer = 0;
    openingIntro.currentBeat = -1;
    openingIntro.typedChars = 0;
    openingIntro.lastTickChar = -1;
    openingIntro.boxShown = false;
    openingIntro.monolithSparkDone = false;
    openingIntro.monolithPulseDone = false;
    openingIntro.katanaDrawDone = false;

    input.jumpQueued = false;
    input.dashQueued = false;
    input.dashHeld = false;
    input.attackQueued = false;
    input.skillQueued = false;
    player.vel.set(0, 0, 0);

    // Stage Kael at Central Plaza facing the Shattered Monolith
    const plazaY = getWalkableHeight(0, 6.5);
    player.pos.set(0, plazaY, 6.5);
    player.yaw = Math.PI;
    player.rig.group.position.copy(player.pos);
    player.rig.group.rotation.y = player.yaw;
    player.rig.contactShadow.position.set(0, plazaY + 0.05, 6.5);

    setGameplayUIVisible(false);
    setDialogueSpeaker('Kael', 'Aether Wanderer', false);
    document.body.classList.add('boss-cutscene-active');
    document.getElementById('boss-intro-card')?.classList.remove('visible');
    document.getElementById('cutscene-skip-btn')?.classList.add('visible');
    const dlgText = document.getElementById('rpg-dialogue-text');
    const dlgFill = document.getElementById('rpg-dialogue-progress-fill');
    if (dlgText) dlgText.textContent = '';
    if (dlgFill) dlgFill.style.transform = 'scaleX(0)';

    camera.fov = 48;
    camera.updateProjectionMatrix();
  };

  const finishOpeningIntro = () => {
    if (!openingIntro.active) return;
    openingIntro.active = false;

    document.body.classList.remove('boss-cutscene-active');
    document.getElementById('rpg-dialogue-box')?.classList.remove('visible', 'interactive');
    document.getElementById('cutscene-skip-btn')?.classList.remove('visible');
    setGameplayUIVisible(true);

    // Reset hero limbs cleanly to upright plaza ready stance
    const rig = player.rig;
    const plazaY = getWalkableHeight(0, 6.5);
    player.pos.set(0, plazaY, 6.5);
    player.yaw = Math.PI;
    rig.group.position.copy(player.pos);
    rig.group.rotation.y = player.yaw;
    rig.bodyGroup.position.y = 0;
    rig.bodyGroup.rotation.set(0, 0, 0);
    rig.pelvisGroup.rotation.set(0, 0, 0);
    rig.torsoGroup.rotation.set(0, 0, 0);
    rig.headGroup.rotation.set(0, 0, 0);
    rig.leftLeg.rotation.set(0, 0, 0);
    rig.rightLeg.rotation.set(0, 0, 0);
    rig.leftShin.rotation.set(0, 0, 0);
    rig.rightShin.rotation.set(0, 0, 0);
    rig.leftArm.rotation.set(0, 0, -0.09);
    rig.rightArm.rotation.set(0.12, 0, 0.09);
    rig.leftForearm.rotation.set(-0.22, 0, 0);
    rig.rightForearm.rotation.set(-0.24, 0, 0);
    rig.swordGroup.rotation.set(Math.PI * 0.44, 0, 0);

    // Align combat camera directly behind Kael looking toward the Monolith
    camera.fov = CONFIG.BASE_FOV;
    camera.updateProjectionMatrix();
    camState.yaw = 0;
    camState.pitch = CONFIG.CAMERA_DEFAULT_PITCH;
    camState.combatDistBonus = 0;
    camState.currentDist = camState.distance;
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);

    storyState.startTime = performance.now();
    progression.introSeen = true;
    persistProgress(true);
  };

  const tryStartBossIntro = (bossId: BossId): boolean => {
    if (
      bossIntro.active ||
      bossDeath.active ||
      openingIntro.active ||
      sealCutscene.active ||
      sealCutscene.pendingDelay > 0 ||
      bossIntro.played[bossId] ||
      storyState.endingMode !== 'NONE'
    ) {
      return false;
    }
    closeNpcDialogue();
    bossIntro.active = true;
    bossIntro.bossId = bossId;
    bossIntro.played[bossId] = true;
    bossIntro.timer = 0;
    bossIntro.duration = BOSS_INTRO_META[bossId].duration;
    bossIntro.pulse1 = false;
    bossIntro.pulse2 = false;
    bossIntro.pulse3 = false;
    bossIntro.cardShown = false;

    // Clear queued player inputs & hide normal gameplay HUD
    input.jumpQueued = false;
    input.dashQueued = false;
    input.dashHeld = false;
    input.attackQueued = false;
    input.skillQueued = false;
    player.vel.set(0, 0, 0);
    setGameplayUIVisible(false);
    document.getElementById('rpg-dialogue-box')?.classList.remove('visible');

    // Configure Boss Intro Title Card
    const meta = BOSS_INTRO_META[bossId];
    const card = document.getElementById('boss-intro-card');
    const tagEl = document.getElementById('intro-boss-tag');
    const nameEl = document.getElementById('intro-boss-name');
    const epiEl = document.getElementById('intro-boss-epithet');
    const skipBtn = document.getElementById('cutscene-skip-btn');
    if (tagEl) tagEl.textContent = meta.tag;
    if (nameEl) nameEl.textContent = meta.name;
    if (epiEl) epiEl.textContent = meta.epithet;
    if (card) card.className = meta.theme;
    skipBtn?.classList.add('visible');
    document.body.classList.add('boss-cutscene-active');

    // Stage boss & player cleanly facing each other in the arena
    if (bossId === 'kurogane') {
      kurogane.pos.copy(kurogane.homePos);
      kurogane.yaw = Math.atan2(player.pos.x - kurogane.pos.x, player.pos.z - kurogane.pos.z);
      kurogane.group.position.copy(kurogane.pos);
      kurogane.group.rotation.y = kurogane.yaw;
      kurogane.rightArm.rotation.set(0.35, 0, 0);
      kurogane.leftArm.rotation.set(-0.1, 0, 0);
      player.yaw = Math.atan2(kurogane.pos.x - player.pos.x, kurogane.pos.z - player.pos.z);
      player.rig.group.rotation.y = player.yaw;
      audio.playBossWindup();
    } else if (bossId === 'mizuchi') {
      mizuchi.pos.set(WATER_ARENA.x, WATER_ARENA.waterY - 1.8, WATER_ARENA.z);
      mizuchi.yaw = Math.atan2(player.pos.x - mizuchi.pos.x, player.pos.z - mizuchi.pos.z);
      mizuchi.group.position.copy(mizuchi.pos);
      mizuchi.group.rotation.y = mizuchi.yaw;
      player.yaw = Math.atan2(mizuchi.pos.x - player.pos.x, mizuchi.pos.z - player.pos.z);
      player.rig.group.rotation.y = player.yaw;
      audio.playVortexHum();
      vfx.spawnWaterRipple(WATER_ARENA.x, WATER_ARENA.waterY, WATER_ARENA.z, 5.5);
    } else {
      vaelor.pos.set(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 12.5, ECLIPSE_ARENA.z);
      vaelor.yaw = Math.atan2(player.pos.x - vaelor.pos.x, player.pos.z - vaelor.pos.z);
      vaelor.group.position.copy(vaelor.pos);
      vaelor.group.rotation.y = vaelor.yaw;
      vaelor.leftArm.rotation.set(-0.35, 0, 0.35);
      vaelor.rightArm.rotation.set(-0.35, 0, -0.35);
      player.yaw = Math.atan2(vaelor.pos.x - player.pos.x, vaelor.pos.z - player.pos.z);
      player.rig.group.rotation.y = player.yaw;
      audio.playLaserHum();
    }

    return true;
  };

  const finishBossIntro = () => {
    if (!bossIntro.active || !bossIntro.bossId) return;
    const bossId = bossIntro.bossId;
    bossIntro.active = false;
    bossIntro.bossId = null;

    document.body.classList.remove('boss-cutscene-active');
    document.getElementById('boss-intro-card')?.classList.remove('visible');
    document.getElementById('cutscene-skip-btn')?.classList.remove('visible');
    setGameplayUIVisible(true);

    // Restore standard FOV & orient combat camera cleanly behind the hero facing the boss
    camera.fov = CONFIG.BASE_FOV;
    camera.updateProjectionMatrix();

    if (bossId === 'kurogane') {
      kurogane.pos.copy(kurogane.homePos);
      kurogane.bodyGroup.position.y = 0;
      kurogane.rightArm.rotation.set(0.22, 0, 0);
      kurogane.leftArm.rotation.set(-0.1, 0, 0);
      kurogane.engaged = true;
      kurogane.state = 'CHASE';
      kurogane.attackCooldown = 0.9;
      showBossHUD(kurogane, 'theme-crimson');
      audio.setMusicTrack('kurogane');
      camState.yaw = Math.atan2(player.pos.x - kurogane.pos.x, player.pos.z - kurogane.pos.z);
      camState.pitch = 0.21;
    } else if (bossId === 'mizuchi') {
      mizuchi.pos.copy(mizuchi.homePos);
      mizuchi.group.position.copy(mizuchi.pos);
      mizuchi.bodyGroup.position.y = 0;
      mizuchi.leftArm.rotation.set(0, 0, 0.12);
      mizuchi.rightArm.rotation.set(0, 0, -0.12);
      mizuchi.engaged = true;
      mizuchi.state = 'FLOAT_ORBIT';
      mizuchi.attackCooldown = 0.95;
      showBossHUD(mizuchi, 'theme-aqua');
      audio.setMusicTrack('mizuchi');
      camState.yaw = Math.atan2(player.pos.x - mizuchi.pos.x, player.pos.z - mizuchi.pos.z);
      camState.pitch = 0.22;
    } else {
      vaelor.pos.copy(vaelor.homePos);
      vaelor.group.position.copy(vaelor.pos);
      vaelor.bodyGroup.position.y = 0;
      vaelor.leftArm.rotation.set(0.12, 0, 0.08);
      vaelor.rightArm.rotation.set(0.12, 0, -0.08);
      vaelor.engaged = true;
      vaelor.state = 'HOVER_STALK';
      vaelor.attackCooldown = 0.95;
      showBossHUD(vaelor, 'theme-violet');
      audio.setMusicTrack('vaelor');
      camState.yaw = Math.atan2(player.pos.x - vaelor.pos.x, player.pos.z - vaelor.pos.z);
      camState.pitch = 0.22;
    }
    camState.combatDistBonus = CONFIG.CAMERA_BOSS_DIST_BONUS;
    camState.currentDist = camState.distance + camState.combatDistBonus;
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y + 0.14, player.pos.z);
  };

  const getBossContext = (): BossContext => ({
    scene,
    audio,
    vfx,
    playerPos: player.pos,
    playerYaw: player.yaw,
    playerDead: player.dead,
    playerDashTimer: player.dashTimer,
    tideSealBroken: storyState.tideSealBroken,
    sealBroken: storyState.sealBroken,
    endingActive: storyState.endingMode !== 'NONE',
    bossIntroActive:
      bossIntro.active || bossDeath.active || sealCutscene.active || sealCutscene.pendingDelay > 0,
    monsoonRain: world.monsoonRain,
    damagePlayer,
    showBossHUD,
    hideBossHUD,
    anyOtherBossEngaged,
    tryStartBossIntro,
  });

  const rematchKurogane = () => {
    clearKuroganeHazards(scene, kurogane);
    kurogane.dead = false;
    kurogane.hp = kurogane.maxHp;
    kurogane.phase = 1;
    kurogane.pos.copy(kurogane.homePos);
    kurogane.yaw = kurogane.homeYaw;
    kurogane.group.position.copy(kurogane.homePos);
    kurogane.group.rotation.y = kurogane.homeYaw;
    kurogane.group.scale.setScalar(1);
    kurogane.bodyGroup.position.set(0, 0, 0);
    kurogane.bodyGroup.rotation.set(0, 0, 0);
    kurogane.group.visible = true;
    kurogane.state = 'IDLE';
    kurogane.engaged = false;
    kurogane.parryCooldown = 1.8;
    kurogane.swingHitDone = false;
    kurogane.odachi.rotation.set(Math.PI * 0.44, 0, 0);
    bossIntro.played.kurogane = false;
  };

  const rematchMizuchi = () => {
    clearMizuchiHazards(scene, mizuchi, world.monsoonRain);
    mizuchi.dead = false;
    mizuchi.hp = mizuchi.maxHp;
    mizuchi.phase = 1;
    mizuchi.pos.copy(mizuchi.homePos);
    mizuchi.yaw = mizuchi.homeYaw;
    mizuchi.group.position.copy(mizuchi.homePos);
    mizuchi.group.rotation.y = mizuchi.homeYaw;
    mizuchi.group.scale.setScalar(1);
    mizuchi.bodyGroup.position.set(0, 0, 0);
    mizuchi.bodyGroup.rotation.set(0, 0, 0);
    mizuchi.group.visible = true;
    mizuchi.state = 'IDLE';
    mizuchi.engaged = false;
    mizuchi.castPulse = 0;
    mizuchi.orbRadiusFactor = 1.0;
    bossIntro.played.mizuchi = false;
  };

  const rematchVaelor = () => {
    clearVaelorHazards(scene, vaelor);
    vaelor.dead = false;
    vaelor.hp = vaelor.maxHp;
    vaelor.phase = 1;
    vaelor.pos.copy(vaelor.homePos);
    vaelor.yaw = vaelor.homeYaw;
    vaelor.group.position.copy(vaelor.homePos);
    vaelor.group.rotation.y = vaelor.homeYaw;
    vaelor.group.scale.setScalar(1);
    vaelor.bodyGroup.position.set(0, 0, 0);
    vaelor.bodyGroup.rotation.set(0, 0, 0);
    vaelor.group.visible = true;
    vaelor.state = 'IDLE';
    vaelor.engaged = false;
    bossIntro.played.vaelor = false;
  };

  const respawnBossById = (bossId: BossId, announce = true) => {
    world.clearSkyBeams();
    if (bossId === 'kurogane') {
      rematchKurogane();
      if (announce) showSealToast('✦ Kurogane has returned to the Crimson Shrine ✦', 3400);
    } else if (bossId === 'mizuchi') {
      rematchMizuchi();
      if (announce) showSealToast('✦ Mizuchi has returned to the Water Sanctum ✦', 3400);
    } else {
      rematchVaelor();
      if (announce) showSealToast('✦ Vaelor has returned to Eclipse Peak ✦', 3400);
    }
    progression.bossRespawnAt[bossId] = null;
    if (announce) persistProgress(true);
  };

  const checkBossRespawns = () => {
    const now = Date.now();
    const list: { id: BossId; boss: BaseBoss }[] = [
      { id: 'kurogane', boss: kurogane },
      { id: 'mizuchi', boss: mizuchi },
      { id: 'vaelor', boss: vaelor },
    ];
    for (const entry of list) {
      const targetAt = progression.bossRespawnAt[entry.id];
      if (entry.boss.dead && targetAt !== null && now >= targetAt) {
        respawnBossById(entry.id, true);
      }
    }
  };

  const showVictoryBanner = (bossId: BossId) => {
    const banner = document.getElementById('victory-banner');
    if (!banner) return;
    const kicker = document.getElementById('victory-kicker');
    const title = document.getElementById('victory-title');
    const sub = document.getElementById('victory-sub');

    banner.classList.remove('theme-crimson', 'theme-aqua', 'theme-violet');
    if (bossId === 'kurogane') {
      banner.classList.add('theme-crimson');
      if (kicker) kicker.textContent = 'GUARDIAN VANQUISHED';
      if (title) title.textContent = 'KUROGANE DEFEATED';
      if (sub) sub.textContent = 'Shrine Warden · Ember Shard Claimed';
    } else if (bossId === 'mizuchi') {
      banner.classList.add('theme-aqua');
      if (kicker) kicker.textContent = 'GUARDIAN VANQUISHED';
      if (title) title.textContent = 'MIZUCHI DEFEATED';
      if (sub) sub.textContent = 'Water Sanctum · Tide Shard Claimed';
    } else {
      banner.classList.add('theme-violet');
      if (kicker) kicker.textContent = 'ECLIPSE SOVEREIGN FELLED';
      if (title) title.textContent = 'VAELOR DEFEATED';
      if (sub) sub.textContent = 'Eclipse Peak · Dawn Restored';
    }
    banner.classList.add('visible');
  };

  const startBossDeathCutscene = (
    bossId: BossId,
    chainSealTarget: 'tide' | 'eclipse' | null,
  ) => {
    cleanupBossDeathVisuals();
    closeNpcDialogue();

    bossDeath.active = true;
    bossDeath.bossId = bossId;
    bossDeath.timer = 0;
    bossDeath.duration = bossId === 'vaelor' ? 7.2 : 4.8;
    bossDeath.phase1Done = false;
    bossDeath.phase2Done = false;
    bossDeath.implosionHumDone = false;
    bossDeath.dissolved = false;
    bossDeath.beamSpawned = false;
    bossDeath.bannerShown = false;
    bossDeath.pendingSealChain = chainSealTarget !== null;
    bossDeath.pendingSealTarget = chainSealTarget;

    input.jumpQueued = false;
    input.dashQueued = false;
    input.dashHeld = false;
    input.attackQueued = false;
    input.skillQueued = false;
    player.vel.set(0, 0, 0);

    setGameplayUIVisible(false);
    hideBossHUD();
    document.getElementById('boss-intro-card')?.classList.remove('visible');
    document.getElementById('rematch-btn')?.classList.remove('visible');
    document.getElementById('victory-banner')?.classList.remove('visible');
    document.body.classList.add('boss-cutscene-active');
    document.getElementById('cutscene-skip-btn')?.classList.add('visible');

    audio.stopVaelorChargeSfx();
    audio.setMusicTrack('explore');
    audio.playSlowMoFinisher();
    vfx.triggerShake(0.45);

    if (bossId === 'kurogane') {
      bossDeath.bossBasePos.set(SHRINE_ARENA.x, SHRINE_ARENA.plateauY, SHRINE_ARENA.z);
      kurogane.pos.copy(bossDeath.bossBasePos);
      kurogane.group.position.copy(kurogane.pos);
      kurogane.group.visible = true;
      kurogane.yaw = Math.atan2(player.pos.x - kurogane.pos.x, player.pos.z - kurogane.pos.z);
      kurogane.group.rotation.y = kurogane.yaw;
      player.yaw = Math.atan2(kurogane.pos.x - player.pos.x, kurogane.pos.z - player.pos.z);
      player.rig.group.rotation.y = player.yaw;
      vfx.spawnBurst(new THREE.Vector3(kurogane.pos.x, kurogane.pos.y + 2.0, kurogane.pos.z), 0xf43f5e, 24, 3.2);
    } else if (bossId === 'mizuchi') {
      world.monsoonRain.visible = false;
      bossDeath.bossBasePos.set(WATER_ARENA.x, WATER_ARENA.waterY + 1.6, WATER_ARENA.z);
      mizuchi.pos.copy(bossDeath.bossBasePos);
      mizuchi.group.position.copy(mizuchi.pos);
      mizuchi.group.visible = true;
      mizuchi.yaw = Math.atan2(player.pos.x - mizuchi.pos.x, player.pos.z - mizuchi.pos.z);
      mizuchi.group.rotation.y = mizuchi.yaw;
      player.yaw = Math.atan2(mizuchi.pos.x - player.pos.x, mizuchi.pos.z - player.pos.z);
      player.rig.group.rotation.y = player.yaw;
      vfx.spawnWaterRipple(WATER_ARENA.x, WATER_ARENA.waterY, WATER_ARENA.z, 7.2);
      vfx.spawnBurst(new THREE.Vector3(mizuchi.pos.x, mizuchi.pos.y + 2.0, mizuchi.pos.z), 0x38bdf8, 24, 3.4);
    } else {
      bossDeath.bossBasePos.set(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 3.2, ECLIPSE_ARENA.z);
      vaelor.pos.copy(bossDeath.bossBasePos);
      vaelor.group.position.copy(vaelor.pos);
      vaelor.group.scale.setScalar(1);
      vaelor.group.visible = true;
      vaelor.yaw = Math.atan2(player.pos.x - vaelor.pos.x, player.pos.z - vaelor.pos.z);
      vaelor.group.rotation.y = vaelor.yaw;
      player.yaw = Math.atan2(vaelor.pos.x - player.pos.x, vaelor.pos.z - player.pos.z);
      player.rig.group.rotation.y = player.yaw;

      // Pre-build Vaelor's Supernova Implosion Core + Twin Celestial Shockwave Rings + Flash Dome
      const vfxGroup = new THREE.Group();
      vfxGroup.position.set(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 5.6, ECLIPSE_ARENA.z);

      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(1.6, 20, 20), coreMat);
      coreMesh.visible = false;
      vfxGroup.add(coreMesh);

      const flashMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flashMesh = new THREE.Mesh(new THREE.SphereGeometry(2.4, 24, 24), flashMat);
      flashMesh.visible = false;
      vfxGroup.add(flashMesh);

      const ring1Mat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring1 = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.0, 56), ring1Mat);
      ring1.rotation.x = -Math.PI * 0.5;
      ring1.visible = false;
      vfxGroup.add(ring1);

      const ring2Mat = new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.0, 56), ring2Mat);
      ring2.rotation.set(0.45, 0.35, 0);
      ring2.visible = false;
      vfxGroup.add(ring2);

      scene.add(vfxGroup);
      bossDeath.vfxGroup = vfxGroup;
      bossDeath.supernovaCore = coreMesh;
      bossDeath.supernovaFlash = flashMesh;
      bossDeath.supernovaRing1 = ring1;
      bossDeath.supernovaRing2 = ring2;

      vfx.spawnBurst(new THREE.Vector3(vaelor.pos.x, vaelor.pos.y + 2.4, vaelor.pos.z), 0xe879f9, 30, 4.2);
      vfx.spawnBurst(new THREE.Vector3(vaelor.pos.x, vaelor.pos.y + 2.4, vaelor.pos.z), 0xfef08a, 22, 3.6);
    }

    camera.fov = 48;
    camera.updateProjectionMatrix();
  };

  const spawnDeathDissolveShards = (bossId: BossId) => {
    const cx = bossDeath.bossBasePos.x;
    const cy = bossDeath.bossBasePos.y + 1.8;
    const cz = bossDeath.bossBasePos.z;

    if (bossId === 'kurogane') {
      for (let i = 0; i < 32; i++) {
        const ang = (i / 32) * Math.PI * 2 + Math.random() * 0.4;
        const r = 0.4 + Math.random() * 1.9;
        const isPetal = i % 2 === 0;
        const geo = isPetal
          ? new THREE.OctahedronGeometry(0.22 + Math.random() * 0.18, 0)
          : new THREE.BoxGeometry(0.16, 0.42, 0.08);
        const mat = new THREE.MeshBasicMaterial({
          color: i % 5 === 0 ? 0xfde047 : isPetal ? 0xfb7185 : 0xf43f5e,
          transparent: true,
          opacity: 0.94,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(cx + Math.cos(ang) * r, cy + (Math.random() - 0.5) * 2.2, cz + Math.sin(ang) * r);
        mesh.scale.set(1.2, 0.35, 1.5);
        scene.add(mesh);
        bossDeath.shards.push({
          mesh,
          vel: new THREE.Vector3(
            Math.cos(ang) * (1.8 + Math.random() * 2.4),
            3.6 + Math.random() * 4.2,
            Math.sin(ang) * (1.8 + Math.random() * 2.4),
          ),
          rotVel: new THREE.Vector3(
            (Math.random() - 0.5) * 7,
            (Math.random() - 0.5) * 7,
            (Math.random() - 0.5) * 7,
          ),
          life: 0,
          maxLife: 2.1 + Math.random() * 0.8,
        });
      }
    } else if (bossId === 'mizuchi') {
      for (let i = 0; i < 32; i++) {
        const ang = (i / 32) * Math.PI * 2;
        const r = 0.8 + Math.random() * 2.4;
        const geo = new THREE.OctahedronGeometry(0.24 + Math.random() * 0.2, 0);
        const mat = new THREE.MeshBasicMaterial({
          color: i % 4 === 0 ? 0xe0f2fe : i % 2 === 0 ? 0x38bdf8 : 0x5eead4,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(cx + Math.cos(ang) * r, WATER_ARENA.waterY + 1.2 + Math.random() * 4.5, cz + Math.sin(ang) * r);
        scene.add(mesh);
        bossDeath.shards.push({
          mesh,
          vel: new THREE.Vector3(0, 4.2 + Math.random() * 3.8, 0),
          rotVel: new THREE.Vector3((Math.random() - 0.5) * 5, 4.5, (Math.random() - 0.5) * 5),
          life: 0,
          maxLife: 2.2 + Math.random() * 0.7,
          swirlAngle: ang,
          swirlRadius: r,
        });
      }
    } else {
      // Vaelor: 48 radiant starlight feathers & eclipse crystal shards exploding outward!
      const sy = ECLIPSE_ARENA.floorY + 5.6;
      for (let i = 0; i < 48; i++) {
        const az = (i / 48) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const el = -0.35 + Math.random() * 1.45;
        const nx = Math.cos(az) * Math.cos(el);
        const ny = Math.sin(el);
        const nz = Math.sin(az) * Math.cos(el);
        const geo = new THREE.OctahedronGeometry(0.35 + Math.random() * 0.42, 0);
        const col = i % 3 === 0 ? 0xfef08a : i % 3 === 1 ? 0xe879f9 : 0xffffff;
        const mat = new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(cx + nx * 1.2, sy + ny * 1.2, cz + nz * 1.2);
        mesh.scale.set(0.55, 1.9 + Math.random() * 1.1, 0.35);
        scene.add(mesh);
        const spd = 12 + Math.random() * 18;
        bossDeath.shards.push({
          mesh,
          vel: new THREE.Vector3(nx * spd, ny * spd + 4.5, nz * spd),
          rotVel: new THREE.Vector3(
            (Math.random() - 0.5) * 9,
            (Math.random() - 0.5) * 9,
            (Math.random() - 0.5) * 9,
          ),
          life: 0,
          maxLife: 2.4 + Math.random() * 1.0,
        });
      }
    }
  };

  const finishBossDeathCutscene = () => {
    if (!bossDeath.active || !bossDeath.bossId) return;
    const bossId = bossDeath.bossId;
    const shouldChainSeal = bossDeath.pendingSealChain;
    const chainTarget = bossDeath.pendingSealTarget;

    bossDeath.active = false;
    bossDeath.bossId = null;
    bossDeath.pendingSealChain = false;
    bossDeath.pendingSealTarget = null;
    cleanupBossDeathVisuals();

    // Permanently remove boss defeat sky-beam light once the fight ends so it never lingers in arenas
    world.clearSkyBeams();

    // Guarantee boss hidden & body pose cleanly reset even if skipped early
    if (bossId === 'kurogane') {
      kurogane.group.visible = false;
      kurogane.bodyGroup.position.set(0, 0, 0);
      kurogane.bodyGroup.rotation.set(0, 0, 0);
    } else if (bossId === 'mizuchi') {
      mizuchi.group.visible = false;
      mizuchi.bodyGroup.position.set(0, 0, 0);
      mizuchi.bodyGroup.rotation.set(0, 0, 0);
      world.monsoonRain.visible = false;
    } else {
      vaelor.group.visible = false;
      vaelor.group.scale.setScalar(1);
      vaelor.bodyGroup.position.set(0, 0, 0);
      vaelor.bodyGroup.rotation.set(0, 0, 0);
      storyState.worldRestored = true;
    }

    document.body.classList.remove('boss-cutscene-active');
    document.getElementById('cutscene-skip-btn')?.classList.remove('visible');

    // Epic Vaelor Supernova bridges into the Grand Restoration Monolith Flight ONLY on first story clear!
    if (bossId === 'vaelor' && !progression.storyCompleted) {
      document.getElementById('victory-banner')?.classList.remove('visible');
      camera.fov = CONFIG.BASE_FOV;
      camera.updateProjectionMatrix();

      storyState.endingMode = 'CUTSCENE';
      storyState.endingTimer = 6.5;
      storyState.cutsceneStartCam.copy(camera.position);
      const py = getTerrainHeight(0, 7.5);
      player.pos.set(0, py, 7.5);
      player.yaw = Math.PI;
      player.rig.group.position.copy(player.pos);
      player.rig.group.rotation.y = player.yaw;
      audio.playRestorationSwell();
      audio.setMusicTrack('ending');
      return;
    }

    // If a new seal just broke on the first playthrough, launch the Monolith Light Beam -> Barrier Shatter cutscene!
    if (shouldChainSeal && chainTarget && !progression.storyCompleted) {
      document.getElementById('victory-banner')?.classList.remove('visible');
      startSealShatterCutscene(chainTarget);
      return;
    }

    // Smooth return to open-world exploration (all repeat boss kills skip ending/barrier cutscenes)
    setGameplayUIVisible(true);
    camera.fov = CONFIG.BASE_FOV;
    camera.updateProjectionMatrix();
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
    audio.setMusicTrack('explore');

    if (victoryBannerTimeout !== null) window.clearTimeout(victoryBannerTimeout);
    victoryBannerTimeout = window.setTimeout(() => {
      document.getElementById('victory-banner')?.classList.remove('visible');
    }, 2400);
  };

  // Seamless endless-world transition after the first-clear Monolith restoration cutscene (no game-over popup!)
  const finishFirstStoryCompletion = () => {
    storyState.endingMode = 'NONE';
    storyState.worldRestored = true;
    progression.storyCompleted = true;
    progression.introSeen = true;
    world.clearSkyBeams();

    // Schedule clean 5-minute respawn timers for all defeated bosses after the grand finale
    const respawnTime = Date.now() + BOSS_RESPAWN_DURATION_MS;
    if (kurogane.dead) progression.bossRespawnAt.kurogane = respawnTime;
    if (mizuchi.dead) progression.bossRespawnAt.mizuchi = respawnTime;
    if (vaelor.dead) progression.bossRespawnAt.vaelor = respawnTime;

    setGameplayUIVisible(true);
    camera.fov = CONFIG.BASE_FOV;
    camera.updateProjectionMatrix();
    camState.yaw = 0;
    camState.pitch = CONFIG.CAMERA_DEFAULT_PITCH;
    camState.combatDistBonus = 0;
    camState.currentDist = camState.distance;
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
    audio.setMusicTrack('explore');
    persistProgress(true);
    showSealToast('✦ Aetheris Restored — Guardians return in 5:00 ✦', 4400);
  };

  const damageBoss = (bossObj: BaseBoss | null, amount: number, isCrit = false, isSkill = false) => {
    if (!bossObj || bossObj.dead || !bossObj.engaged) return;

    let effectiveAmount = amount;
    let effectiveCrit = isCrit;

    // Kurogane Samurai Parry / Shield-Deflect & Guard-Break mechanic
    if (bossObj.id === 'kurogane') {
      const parryResult = tryKuroganeParry(kurogane, isCrit, getBossContext());
      if (parryResult === 'parried') {
        // Subtle metallic clash recoil pushes the hero slightly back on blade deflect
        const rx = player.pos.x - kurogane.pos.x;
        const rz = player.pos.z - kurogane.pos.z;
        const rd = Math.hypot(rx, rz) || 1;
        player.pos.x += (rx / rd) * 0.72;
        player.pos.z += (rz / rd) * 0.72;
        return;
      }
      if (parryResult === 'guard_break') {
        effectiveAmount = Math.round(amount * 1.25);
        effectiveCrit = true;
      }
    }

    // Vaelor Multi-Hit Arcane Shield Mechanic: attacks drain Shield HP bar until shattered -> Backfire & Red Electric Stun!
    if (bossObj.id === 'vaelor' && vaelor.beamShield) {
      if (vaelor.state === 'BEAM_ULTIMATE_CINEMATIC') {
        return;
      }
      const shieldRes = damageVaelorBeamShield(vaelor, amount, isSkill, getBossContext());
      if (shieldRes.absorbedByShield) {
        if (!shieldRes.broken) return;
        effectiveAmount = shieldRes.backfireDamage;
        effectiveCrit = true;
      }
    }

    bossObj.hp = Math.max(0, bossObj.hp - effectiveAmount);
    bossObj.hitFlashTimer = 0.12;
    audio.playHitImpact(effectiveCrit);
    vfx.spawnBurst(bossObj.pos, effectiveCrit ? 0xfde047 : 0x38bdf8, effectiveCrit ? 14 : 8, 1.8);
    vfx.spawnDamageNumber(bossObj.pos, effectiveAmount, effectiveCrit ? 'crit' : 'normal');
    if (effectiveCrit) {
      vfx.hitStopTimer = 0.045;
      vfx.triggerShake(0.24);
      combatFX.triggerImpactPulse(0.62, bossObj.pos, 0xfde047, false);
    }
    updateBossHPUI(bossObj);

    if (bossObj.phase === 1 && bossObj.hp > 0 && bossObj.hp <= bossObj.maxHp * 0.5) {
      bossObj.phase = 2;
      const badge = document.getElementById('boss-phase-badge');
      badge?.classList.add('enraged');
      vfx.triggerShake(0.42);
      if (bossObj.id === 'kurogane') {
        audio.playBossRoar();
        vfx.spawnBurst(bossObj.pos, 0xf43f5e, 24, 3.2);
        if (badge) badge.textContent = 'Phase II · Enraged';
      } else if (bossObj.id === 'mizuchi') {
        audio.playGeyserBlast();
        vfx.spawnBurst(bossObj.pos, 0x38bdf8, 24, 3.2);
        if (badge) badge.textContent = 'Phase II · Monsoon';
        world.monsoonRain.visible = true;
      } else {
        audio.playBossRoar();
        vfx.spawnBurst(bossObj.pos, 0xe879f9, 28, 3.6);
        if (badge) badge.textContent = 'Phase II · Convergence';
      }
    }

    if (bossObj.hp <= 0) {
      bossObj.dead = true;
      bossObj.engaged = false;
      if (bossObj.id === 'kurogane') clearKuroganeHazards(scene, kurogane);
      else if (bossObj.id === 'mizuchi') clearMizuchiHazards(scene, mizuchi, world.monsoonRain);
      else clearVaelorHazards(scene, vaelor);

      hideBossHUD();

      // Award balanced Gold Coins (+ First-Clear Bonus on first victory) & schedule 5-minute respawn
      const rewardCfg = BOSS_GOLD_REWARDS[bossObj.id];
      const isFirstClear = !progression.bossFirstCleared[bossObj.id];
      const goldEarned = rewardCfg.base + (isFirstClear ? rewardCfg.firstClearBonus : 0);
      progression.bossFirstCleared[bossObj.id] = true;
      progression.bossDefeatCount[bossObj.id] += 1;
      progression.bossRespawnAt[bossObj.id] = Date.now() + BOSS_RESPAWN_DURATION_MS;
      awardGold(goldEarned);

      if (bossObj.id === 'kurogane' && !storyState.shards.ember) {
        storyState.shards.ember = true;
      } else if (bossObj.id === 'mizuchi' && !storyState.shards.tide) {
        storyState.shards.tide = true;
      } else if (bossObj.id === 'vaelor' && !storyState.shards.eclipse) {
        storyState.shards.eclipse = true;
      }
      updateShardHUD();

      let sealChainTarget: 'tide' | 'eclipse' | null = null;
      if (!progression.storyCompleted && !storyState.tideSealBroken && storyState.shards.ember) {
        storyState.tideSealBroken = true;
        sealChainTarget = 'tide';
      } else if (
        !progression.storyCompleted &&
        !storyState.sealBroken &&
        storyState.shards.ember &&
        storyState.shards.tide
      ) {
        storyState.sealBroken = true;
        sealChainTarget = 'eclipse';
      }

      const completedQuest = getQuestByBossId(bossObj.id);
      if (isFirstClear) {
        if (progression.trackedQuestId === completedQuest.id) {
          progression.trackedQuestId = null;
        }
        if (!progression.questRewardsClaimed[completedQuest.id] && !sealChainTarget) {
          showSealToast(
            `✦ Quest Complete: ${completedQuest.title} · +${completedQuest.rewardGold} Gold ready to claim`,
            4200,
          );
        }
      }
      emitQuestStateChanged();

      persistProgress(true);

      // Launch bespoke cinematic boss death cutscene (chains into Seal Shatter or first-clear Restoration!)
      startBossDeathCutscene(bossObj.id, sealChainTarget);
    }
  };

  // =========================================================================
  // 4. CAMERA & INPUT CONTROLS
  // =========================================================================
  const initialCamDist = clamp(
    progression.settings.cameraDistance ?? CONFIG.CAMERA_DEFAULT_DIST,
    CONFIG.CAMERA_MIN_DIST,
    CONFIG.CAMERA_MAX_DIST,
  );
  const camState = {
    yaw: 0,
    pitch: CONFIG.CAMERA_DEFAULT_PITCH as number,
    distance: initialCamDist,
    currentDist: initialCamDist,
    combatDistBonus: 0,
    target: new THREE.Vector3(),
  };

  const input = {
    joyX: 0,
    joyY: 0,
    joyActive: false,
    joyTouchId: null as number | null,
    dashTouchId: null as number | null,
    camTouchId: null as number | null,
    pinchTouchId: null as number | null,
    camLastX: 0,
    camLastY: 0,
    pinchLastX: 0,
    pinchLastY: 0,
    pinchPrevDist: 0,
    keys: {} as Record<string, boolean>,
    jumpQueued: false,
    dashQueued: false,
    dashHeld: false,
    dashHoldTime: 0,
    dashSprintActive: false,
    attackQueued: false,
    skillQueued: false,
  };

  const _treeHitPos = new THREE.Vector3();

  const respawnPlayer = (withRespawnEffect = true) => {
    player.dead = false;
    player.deathTimer = 0;
    player.deathOverlayShown = false;
    player.deathButtonReady = false;
    player.deathWispTimer = 0;
    player.slainBy = '';
    player.attackTimer = 0;
    player.dashTimer = 0;
    player.perfectDodgeWindow = 0;
    player.perfectDodgeCooldown = 0;
    player.perfectDodgeSlowMo = 0;
    player.perfectDodgeFlashTimer = 0;
    player.counterWindow = 0;
    player.counterAttackActive = false;
    player.lockedOn = false;
    perfectDodgeVignetteEl?.classList.remove('active');
    perfectDodgeFlashEl?.classList.remove('visible');
    audio.setSlowMoFilter(0);
    combatFX.reset();
    samuraiGroup.abortUlt();
    document.body.classList.remove('samurai-ult-active');
    document.getElementById('samurai-ult-prompt')?.classList.remove('visible', 'surge');
    player.hp = player.maxHp;
    player.stamina = player.maxStamina;
    player.staminaRegenDelay = 0;
    player.staminaExhausted = false;
    player.isSprinting = false;
    player.iFrameTimer = withRespawnEffect ? 1.6 : 0;
    player.pos.set(0, getWalkableHeight(0, 6.5), 6.5);
    player.vel.set(0, 0, 0);
    player.yaw = Math.PI;
    playerAnimator.resetPose(player.rig);
    player.rig.group.position.copy(player.pos);
    player.rig.group.rotation.y = player.yaw;
    player.rig.contactShadow.scale.setScalar(1);
    camState.yaw = 0;
    camState.pitch = CONFIG.CAMERA_DEFAULT_PITCH;
    camState.combatDistBonus = 0;
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
    document.body.classList.remove('player-defeat-blur');
    document.getElementById('defeat-overlay')?.classList.remove('visible', 'ready');
    if (withRespawnEffect) {
      setGameplayUIVisible(true);
    }
    updatePlayerHPUI();
    const ctx = getBossContext();
    if (kurogane.engaged) resetKurogane(kurogane, ctx);
    if (mizuchi.engaged) resetMizuchi(mizuchi, ctx);
    if (vaelor.engaged) resetVaelor(vaelor, ctx);
    if (withRespawnEffect) {
      unlockAudio();
      audio.playRespawnReveal();
      vfx.spawnRespawnGlow(player.pos);
    }
    persistProgress(true);
  };

  const resetFullGameRun = () => {
    clearSaveData();
    const defaults = createDefaultSaveData();
    progression.gold = defaults.gold;
    progression.weaponLevel = defaults.weaponLevel;
    progression.talents = { ...defaults.talents };
    progression.storyCompleted = false;
    progression.introSeen = false;
    progression.bossFirstCleared = { kurogane: false, mizuchi: false, vaelor: false };
    progression.bossDefeatCount = { kurogane: 0, mizuchi: 0, vaelor: 0 };
    progression.bossRespawnAt = { kurogane: null, mizuchi: null, vaelor: null };
    progression.trackedQuestId = 'quest_kurogane';
    progression.questRewardsClaimed = {
      quest_kurogane: false,
      quest_mizuchi: false,
      quest_vaelor: false,
    };
    progression.lastSavedAt = 0;
    refreshLiveCombatStats();
    updateGoldHUD();
    emitQuestStateChanged();

    setGameplayUIVisible(true);

    storyState.startTime = performance.now();
    storyState.damageTaken = 0;
    storyState.shards = { ember: false, tide: false, eclipse: false };
    storyState.tideSealBroken = false;
    storyState.sealBroken = false;
    storyState.worldRestored = false;
    storyState.endingMode = 'NONE';
    updateShardHUD();

    cleanupSealCutsceneVisuals();
    cleanupBossDeathVisuals();
    closeNpcDialogue();
    sealCutscene.active = false;
    sealCutscene.pendingTarget = null;
    sealCutscene.pendingDelay = 0;
    bossDeath.active = false;
    bossDeath.bossId = null;
    bossDeath.pendingSealChain = false;
    bossDeath.pendingSealTarget = null;
    document.getElementById('victory-banner')?.classList.remove('visible');
    document.getElementById('interact-prompt-btn')?.classList.remove('visible');
    document.getElementById('boss-respawn-banner')?.classList.remove('visible');

    world.clearSkyBeams();
    world.waterBarrierMesh.visible = true;
    world.eclipseBarrierMesh.visible = true;
    world.goldenFireflies.visible = false;
    worldTimeOfDay = 0.18;

    rematchKurogane();
    rematchMizuchi();
    rematchVaelor();

    respawnPlayer(false);
    audio.setMusicTrack('explore');
    startOpeningIntro();
  };

  const performPlayerAttack = () => {
    if (player.dead || player.attackTimer > 0.14) return;
    const active = getActiveBoss();

    // High-speed Golden-Cyan Aether Counter Slash armed by a Perfect Dodge!
    if (player.counterWindow > 0) {
      player.counterWindow = 0;
      player.counterAttackActive = true;
      player.comboStep = 3;
      player.attackKind = 'combo';
      player.attackDuration = 0.42;
      player.attackTimer = 0.42;
      player.comboWindow = 0.9;
      player.attackVfxFired = false;
      player.attackHitDone = false;
      player.iFrameTimer = Math.max(player.iFrameTimer, 0.34);
      // Smoothly ramp out slow-mo right as the counter-strike unleashes for crisp kinetic impact
      player.perfectDodgeSlowMo = Math.min(player.perfectDodgeSlowMo, 0.14);
      if (active) {
        const dx = active.pos.x - player.pos.x;
        const dz = active.pos.z - player.pos.z;
        if (Math.hypot(dx, dz) < 12.5) player.yaw = Math.atan2(dx, dz);
      } else {
        const lockedS = player.lockedSamuraiId
          ? samuraiGroup.getTargetById(player.lockedSamuraiId)
          : null;
        const nearS = lockedS ?? samuraiGroup.getNearestTarget(player.pos, 11.0);
        if (nearS) {
          player.yaw = Math.atan2(nearS.pos.x - player.pos.x, nearS.pos.z - player.pos.z);
        }
      }
      return;
    }

    player.counterAttackActive = false;
    if (player.comboWindow > 0 && player.comboStep < 3) player.comboStep++;
    else player.comboStep = 1;

    if (active) {
      const dx = active.pos.x - player.pos.x;
      const dz = active.pos.z - player.pos.z;
      const autoAimRange = player.lockedOn ? 11.5 : 8.2;
      if (Math.hypot(dx, dz) < autoAimRange) player.yaw = Math.atan2(dx, dz);
    } else {
      const autoAimRange = player.lockedOn ? 10.5 : 7.5;
      const lockedS =
        player.lockedOn && player.lockedSamuraiId
          ? samuraiGroup.getTargetById(player.lockedSamuraiId)
          : null;
      const nearS =
        lockedS && Math.hypot(lockedS.pos.x - player.pos.x, lockedS.pos.z - player.pos.z) < autoAimRange
          ? lockedS
          : samuraiGroup.getNearestTarget(player.pos, autoAimRange);
      if (nearS) {
        player.yaw = Math.atan2(nearS.pos.x - player.pos.x, nearS.pos.z - player.pos.z);
      }
    }

    const step = player.comboStep;
    const duration = step === 3 ? 0.52 : 0.36;
    player.attackKind = 'combo';
    player.attackDuration = duration;
    player.attackTimer = duration;
    player.comboWindow = 0.85;
    player.attackVfxFired = false;
    player.attackHitDone = false;
  };

  const performPlayerSkill = () => {
    if (player.dead || player.skillCooldown > 0) return;
    player.counterAttackActive = false;
    player.skillCooldown = liveStats.skillCooldown;
    player.attackKind = 'skill';
    player.attackDuration = 0.48;
    player.attackTimer = 0.48;
    player.comboStep = 3;
    player.comboWindow = 0.85;
    player.attackVfxFired = false;
    player.attackHitDone = true; // Skill damage is handled by the launched Aether Wave projectile

    const active = getActiveBoss();
    if (active) {
      const dx = active.pos.x - player.pos.x;
      const dz = active.pos.z - player.pos.z;
      const skillAimRange = player.lockedOn ? 25.0 : 18.0;
      if (Math.hypot(dx, dz) < skillAimRange) player.yaw = Math.atan2(dx, dz);
    } else {
      const skillAimRange = player.lockedOn ? 22.0 : 16.0;
      const lockedS =
        player.lockedOn && player.lockedSamuraiId
          ? samuraiGroup.getTargetById(player.lockedSamuraiId)
          : null;
      const nearS =
        lockedS && Math.hypot(lockedS.pos.x - player.pos.x, lockedS.pos.z - player.pos.z) < skillAimRange
          ? lockedS
          : samuraiGroup.getNearestTarget(player.pos, skillAimRange);
      if (nearS) {
        player.yaw = Math.atan2(nearS.pos.x - player.pos.x, nearS.pos.z - player.pos.z);
      }
    }
  };

  const toggleBossLockOn = () => {
    if (player.dead) {
      player.lockedOn = false;
      player.lockedSamuraiId = null;
      return;
    }
    const active = getActiveBoss();
    if (active) {
      player.lockedOn = !player.lockedOn;
      player.lockedSamuraiId = null;
      audio.playLockOnToggle(player.lockedOn);
      return;
    }
    const nearSamurai = samuraiGroup.getNearestTarget(player.pos, 22.0);
    if (!nearSamurai) {
      player.lockedOn = false;
      player.lockedSamuraiId = null;
      return;
    }
    player.lockedOn = !player.lockedOn;
    player.lockedSamuraiId = player.lockedOn ? nearSamurai.id : null;
    audio.playLockOnToggle(player.lockedOn);
  };

  // Bind all event listeners cleanly with teardown support
  const cleanups: (() => void)[] = [];
  const listen = (
    target: EventTarget,
    type: string,
    handler: (ev: Event) => void,
    options?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  };

  const joyZone = document.getElementById('joystick-zone')!;
  const joyKnob = document.getElementById('joystick-knob')!;
  const btnJump = document.getElementById('btn-jump')!;
  const btnDash = document.getElementById('btn-dash')!;
  const btnAttack = document.getElementById('btn-attack')!;
  const btnSkill = document.getElementById('btn-skill')!;
  const btnLock = document.getElementById('btn-lock');
  const maxJoyRadius = 36;

  const unlockAudio = () => {
    audio.init();
    if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
    audio.resumeActiveBgm();
  };
  listen(window, 'touchstart', unlockAudio, { once: true });
  listen(window, 'mousedown', unlockAudio, { once: true });
  listen(window, 'keydown', unlockAudio, { once: true });

  const updateJoystick = (clientX: number, clientY: number) => {
    const rect = joyZone.getBoundingClientRect();
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > maxJoyRadius) {
      dx = (dx / dist) * maxJoyRadius;
      dy = (dy / dist) * maxJoyRadius;
    }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    input.joyX = dx / maxJoyRadius;
    input.joyY = dy / maxJoyRadius;
  };

  const resetJoystick = () => {
    input.joyActive = false;
    input.joyTouchId = null;
    input.joyX = 0;
    input.joyY = 0;
    joyKnob.style.transform = 'translate(0px, 0px)';
  };

  listen(
    joyZone,
    'touchstart',
    (ev) => {
      const e = ev as TouchEvent;
      e.stopPropagation();
      e.preventDefault();
      unlockAudio();
      if (input.joyTouchId === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        input.joyTouchId = t.identifier;
        input.joyActive = true;
        updateJoystick(t.clientX, t.clientY);
      }
    },
    { passive: false },
  );

  listen(
    canvas,
    'touchstart',
    (ev) => {
      if (menuPaused) return;
      const e = ev as TouchEvent;
      e.preventDefault();
      unlockAudio();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === input.joyTouchId || t.identifier === input.dashTouchId) continue;
        if (input.camTouchId === null) {
          input.camTouchId = t.identifier;
          input.camLastX = t.clientX;
          input.camLastY = t.clientY;
        } else if (input.pinchTouchId === null && t.identifier !== input.camTouchId) {
          input.pinchTouchId = t.identifier;
          input.pinchLastX = t.clientX;
          input.pinchLastY = t.clientY;
          input.pinchPrevDist = Math.hypot(
            input.camLastX - input.pinchLastX,
            input.camLastY - input.pinchLastY,
          );
        }
      }
    },
    { passive: false },
  );

  listen(
    window,
    'touchmove',
    (ev) => {
      const e = ev as TouchEvent;
      let pinchUpdated = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === input.joyTouchId) {
          e.preventDefault();
          updateJoystick(t.clientX, t.clientY);
        } else if (t.identifier === input.camTouchId) {
          e.preventDefault();
          if (input.pinchTouchId !== null) {
            input.camLastX = t.clientX;
            input.camLastY = t.clientY;
            pinchUpdated = true;
          } else {
            const dx = t.clientX - input.camLastX;
            const dy = t.clientY - input.camLastY;
            input.camLastX = t.clientX;
            input.camLastY = t.clientY;
            const sens = progression.settings.cameraSensitivity;
            camState.yaw -= dx * 0.0068 * sens;
            camState.pitch = clamp(camState.pitch + dy * 0.0058 * sens, -0.55, 1.25);
          }
        } else if (t.identifier === input.pinchTouchId) {
          e.preventDefault();
          input.pinchLastX = t.clientX;
          input.pinchLastY = t.clientY;
          pinchUpdated = true;
        }
      }
      if (pinchUpdated && input.camTouchId !== null && input.pinchTouchId !== null) {
        const newDist = Math.hypot(
          input.camLastX - input.pinchLastX,
          input.camLastY - input.pinchLastY,
        );
        if (input.pinchPrevDist > 0) {
          const delta = input.pinchPrevDist - newDist;
          camState.distance = clamp(
            camState.distance + delta * 0.014,
            CONFIG.CAMERA_MIN_DIST,
            CONFIG.CAMERA_MAX_DIST,
          );
          progression.settings.cameraDistance = Number(camState.distance.toFixed(1));
        }
        input.pinchPrevDist = newDist;
      }
    },
    { passive: false },
  );

  const DASH_LONG_PRESS_SEC = 0.19;

  const beginDashPress = () => {
    btnDash.classList.add('active');
    input.dashHeld = true;
    input.dashHoldTime = 0;
    input.dashSprintActive = false;
  };

  const releaseDashPress = (allowTapDash: boolean) => {
    const wasQuickTap =
      allowTapDash &&
      input.dashHeld &&
      !input.dashSprintActive &&
      input.dashHoldTime < DASH_LONG_PRESS_SEC;
    input.dashTouchId = null;
    input.dashHeld = false;
    input.dashHoldTime = 0;
    input.dashSprintActive = false;
    btnDash.classList.remove('active');
    btnDash.classList.remove('sprinting');
    if (
      wasQuickTap &&
      !menuPaused &&
      !player.dead &&
      !openingIntro.active &&
      !bossIntro.active &&
      !bossDeath.active &&
      !sealCutscene.active &&
      !npcDialogue.active
    ) {
      input.dashQueued = true;
    }
  };

  const endTouch = (ev: Event) => {
    const e = ev as TouchEvent;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === input.joyTouchId) resetJoystick();
      if (t.identifier === input.dashTouchId) {
        releaseDashPress(e.type === 'touchend');
      }
      if (t.identifier === input.camTouchId) {
        if (input.pinchTouchId !== null) {
          input.camTouchId = input.pinchTouchId;
          input.camLastX = input.pinchLastX;
          input.camLastY = input.pinchLastY;
          input.pinchTouchId = null;
          input.pinchPrevDist = 0;
        } else {
          input.camTouchId = null;
        }
      } else if (t.identifier === input.pinchTouchId) {
        input.pinchTouchId = null;
        input.pinchPrevDist = 0;
      }
    }
  };
  listen(window, 'touchend', endTouch);
  listen(window, 'touchcancel', endTouch);

  const bindCombatBtn = (el: HTMLElement, onDown: () => void, onUp?: () => void) => {
    listen(
      el,
      'touchstart',
      (e) => {
        e.stopPropagation();
        e.preventDefault();
        unlockAudio();
        el.classList.add('active');
        onDown();
      },
      { passive: false },
    );
    listen(el, 'touchend', (e) => {
      e.stopPropagation();
      el.classList.remove('active');
      if (onUp) onUp();
    });
    listen(el, 'touchcancel', (e) => {
      e.stopPropagation();
      el.classList.remove('active');
      if (onUp) onUp();
    });
    listen(el, 'mousedown', (e) => {
      e.stopPropagation();
      unlockAudio();
      el.classList.add('active');
      onDown();
    });
  };

  bindCombatBtn(btnJump, () => {
    input.jumpQueued = true;
  });

  // Dedicated multi-touch safe binding for Dash:
  // Quick tap (< 0.19s) = instant Dash; Long-press/hold (>= 0.19s) = Full-Speed Sprint (NO Dash!)
  listen(
    btnDash,
    'touchstart',
    (ev) => {
      const e = ev as TouchEvent;
      e.stopPropagation();
      e.preventDefault();
      unlockAudio();
      if (input.dashTouchId === null && e.changedTouches.length > 0) {
        input.dashTouchId = e.changedTouches[0].identifier;
      }
      beginDashPress();
    },
    { passive: false },
  );
  listen(btnDash, 'touchend', (ev) => {
    const e = ev as TouchEvent;
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === input.dashTouchId) {
        releaseDashPress(true);
      }
    }
  });
  listen(btnDash, 'touchcancel', (ev) => {
    const e = ev as TouchEvent;
    e.stopPropagation();
    releaseDashPress(false);
  });
  listen(btnDash, 'mousedown', (e) => {
    e.stopPropagation();
    unlockAudio();
    beginDashPress();
  });

  const samuraiUltPromptEl = document.getElementById('samurai-ult-prompt');
  const samuraiUltRingEl = document.getElementById('samurai-ult-ring') as SVGCircleElement | null;
  const samuraiUltSubEl = document.getElementById('samurai-ult-sub');
  const SAMURAI_ULT_RING_CIRCUMFERENCE = 2 * Math.PI * 34;

  if (samuraiUltPromptEl) {
    listen(
      samuraiUltPromptEl,
      'touchstart',
      (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        unlockAudio();
        samuraiGroup.triggerUltCounter();
      },
      { passive: false },
    );
    listen(samuraiUltPromptEl, 'mousedown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      unlockAudio();
      samuraiGroup.triggerUltCounter();
    });
  }

  bindCombatBtn(btnAttack, () => {
    if (samuraiGroup.isUltActive()) {
      samuraiGroup.triggerUltCounter();
      return;
    }
    input.attackQueued = true;
  });
  bindCombatBtn(btnSkill, () => {
    if (samuraiGroup.isUltActive()) return;
    input.skillQueued = true;
  });
  if (btnLock) {
    bindCombatBtn(btnLock, () => {
      if (samuraiGroup.isUltActive()) return;
      toggleBossLockOn();
    });
  }

  let mouseDragging = false;
  let mouseMoved = false;
  let mouseLastX = 0;
  let mouseLastY = 0;

  listen(canvas, 'mousedown', (ev) => {
    if (menuPaused) return;
    const e = ev as MouseEvent;
    if (e.button === 1) {
      e.preventDefault();
      toggleBossLockOn();
      return;
    }
    mouseDragging = true;
    mouseMoved = false;
    mouseLastX = e.clientX;
    mouseLastY = e.clientY;
  });

  listen(window, 'mousemove', (ev) => {
    if (!mouseDragging || menuPaused) return;
    const e = ev as MouseEvent;
    const dx = e.clientX - mouseLastX;
    const dy = e.clientY - mouseLastY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) mouseMoved = true;
    mouseLastX = e.clientX;
    mouseLastY = e.clientY;
    const sens = progression.settings.cameraSensitivity;
    camState.yaw -= dx * 0.0055 * sens;
    camState.pitch = clamp(camState.pitch + dy * 0.0052 * sens, -0.55, 1.25);
  });

  listen(window, 'mouseup', (ev) => {
    const e = ev as MouseEvent;
    btnJump.classList.remove('active');
    btnAttack.classList.remove('active');
    btnSkill.classList.remove('active');
    btnLock?.classList.remove('active');
    if (input.dashHeld && input.dashTouchId === null) {
      releaseDashPress(true);
    } else {
      btnDash.classList.remove('active');
    }
    if (
      !menuPaused &&
      mouseDragging &&
      !mouseMoved &&
      e.target === canvas &&
      !openingIntro.active &&
      !bossIntro.active &&
      !bossDeath.active &&
      !sealCutscene.active &&
      !npcDialogue.active
    ) {
      if (samuraiGroup.isUltActive()) {
        samuraiGroup.triggerUltCounter();
      } else {
        input.attackQueued = true;
      }
    }
    mouseDragging = false;
  });

  listen(
    canvas,
    'wheel',
    (ev) => {
      if (menuPaused) return;
      const e = ev as WheelEvent;
      camState.distance = clamp(
        camState.distance + e.deltaY * 0.0045,
        CONFIG.CAMERA_MIN_DIST,
        CONFIG.CAMERA_MAX_DIST,
      );
      progression.settings.cameraDistance = Number(camState.distance.toFixed(1));
    },
    { passive: true },
  );

  listen(window, 'keydown', (ev) => {
    if (menuPaused) return;
    const e = ev as KeyboardEvent;
    if (e.repeat) return;
    if (openingIntro.active) {
      if (openingIntro.timer > 0.4 && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space')) {
        finishOpeningIntro();
      }
      return;
    }
    if (bossDeath.active) {
      if (bossDeath.timer > 0.45 && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space')) {
        finishBossDeathCutscene();
      }
      return;
    }
    if (sealCutscene.active) {
      if (sealCutscene.timer > 0.4 && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space')) {
        finishSealShatterCutscene();
      }
      return;
    }
    if (bossIntro.active) {
      if (bossIntro.timer > 0.35 && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space')) {
        finishBossIntro();
      }
      return;
    }
    if (npcDialogue.active) {
      if (e.code === 'Escape') {
        closeNpcDialogue();
        return;
      }
      if (e.code === 'KeyF' || e.code === 'Enter' || e.code === 'Space') {
        triggerVillageInteract();
        return;
      }
    }
    if (player.dead) {
      if (player.deathButtonReady && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        respawnPlayer(true);
      }
      return;
    }
    if (samuraiGroup.isUltActive()) {
      if (e.code === 'KeyJ' || e.code === 'Space') {
        e.preventDefault();
        unlockAudio();
        samuraiGroup.triggerUltCounter();
      }
      return;
    }
    input.keys[e.code] = true;
    if (e.code === 'KeyF') {
      triggerVillageInteract();
      return;
    }
    if (e.code === 'Space') input.jumpQueued = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      beginDashPress();
    }
    if (e.code === 'Tab' || e.code === 'KeyR') {
      if (getActiveBoss() !== null) {
        e.preventDefault();
        toggleBossLockOn();
      }
      return;
    }
    if (e.code === 'KeyJ') input.attackQueued = true;
    if (e.code === 'KeyK' || e.code === 'KeyQ' || e.code === 'KeyE') input.skillQueued = true;
  });

  listen(window, 'keyup', (ev) => {
    const e = ev as KeyboardEvent;
    input.keys[e.code] = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      releaseDashPress(true);
    }
  });

  listen(window, 'blur', () => {
    input.keys = {};
    releaseDashPress(false);
    mouseDragging = false;
    resetJoystick();
  });

  const soundToggle = document.getElementById('sound-toggle');
  if (soundToggle) {
    soundToggle.textContent = audio.enabled ? '🔊' : '🔇';
    listen(soundToggle, 'click', (e) => {
      e.stopPropagation();
      unlockAudio();
      const enabled = audio.toggle();
      progression.settings.soundEnabled = enabled;
      soundToggle.textContent = enabled ? '🔊' : '🔇';
      persistProgress(true);
    });
  }

  const respawnBtn = document.getElementById('respawn-btn');
  if (respawnBtn) {
    listen(respawnBtn, 'click', (e) => {
      e.stopPropagation();
      if (!player.dead || !player.deathButtonReady) return;
      respawnPlayer(true);
    });
  }
  const skipCutsceneBtn = document.getElementById('cutscene-skip-btn');
  if (skipCutsceneBtn) {
    listen(skipCutsceneBtn, 'click', (e) => {
      e.stopPropagation();
      if (openingIntro.active) finishOpeningIntro();
      else if (bossDeath.active) finishBossDeathCutscene();
      else if (sealCutscene.active) finishSealShatterCutscene();
      else if (bossIntro.active) finishBossIntro();
    });
  }

  const interactPromptBtn = document.getElementById('interact-prompt-btn');
  const interactPromptLabel = document.getElementById('interact-prompt-label');
  if (interactPromptBtn) {
    listen(interactPromptBtn, 'click', (e) => {
      e.stopPropagation();
      unlockAudio();
      triggerVillageInteract();
    });
  }

  const rpgDialogueBoxClickEl = document.getElementById('rpg-dialogue-box');
  if (rpgDialogueBoxClickEl) {
    listen(rpgDialogueBoxClickEl, 'click', (e) => {
      if (!npcDialogue.active) return;
      e.stopPropagation();
      unlockAudio();
      triggerVillageInteract();
    });
  }

  // Strictly persist progress if the browser tab is hidden or closed
  listen(window, 'beforeunload', () => {
    persistProgress(true);
  });
  listen(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      persistProgress(true);
    }
  });

  const bossRespawnBannerEl = document.getElementById('boss-respawn-banner');

  const viewportSyncTimers: number[] = [];
  const scheduleViewportSync = () => {
    syncViewportSize(true);
    // Android Chrome & iOS Safari finish fullscreen / URL-bar transitions ~100-350ms after the event fires
    [80, 220, 420].forEach((delay) => {
      const id = window.setTimeout(() => {
        if (!disposed) syncViewportSize(true);
      }, delay);
      viewportSyncTimers.push(id);
    });
  };

  listen(window, 'resize', scheduleViewportSync);
  listen(window, 'orientationchange', scheduleViewportSync);
  listen(document, 'fullscreenchange', scheduleViewportSync);
  listen(document, 'webkitfullscreenchange', scheduleViewportSync);
  if (window.visualViewport) {
    listen(window.visualViewport, 'resize', scheduleViewportSync);
    listen(window.visualViewport, 'scroll', () => syncViewportSize());
  }

  let canvasResizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    canvasResizeObserver = new ResizeObserver(() => {
      if (!disposed) syncViewportSize();
    });
    canvasResizeObserver.observe(canvas);
  }

  // =========================================================================
  // 5. UPDATE LOOPS (PLAYER, CAMERA, ATMOSPHERE & MAIN TICK)
  // =========================================================================
  const staminaContainerEl = document.getElementById('stamina-container');
  const staminaFillEl = document.getElementById('stamina-fill');
  const dashCdEl = document.getElementById('dash-cd-overlay');
  const skillCdEl = document.getElementById('skill-cd-overlay');
  const skillCdTextEl = document.getElementById('skill-cd-text');

  // Pre-allocated scratch vectors/colors to avoid GC churn inside render loop
  const _lookTarget = new THREE.Vector3();
  const _endCamPos = new THREE.Vector3();
  const _cutCamA = new THREE.Vector3();
  const _cutCamB = new THREE.Vector3();
  const _cutLook = new THREE.Vector3();
  const _baseZ = new THREE.Color();
  const _baseM = new THREE.Color();
  const _baseH = new THREE.Color();
  const _baseS = new THREE.Color();
  const _baseCL = new THREE.Color();
  const _baseCS = new THREE.Color();
  const _baseAS = new THREE.Color();
  const _baseF = new THREE.Color();
  const _baseHS = new THREE.Color();
  const _baseHG = new THREE.Color();
  const _baseDC = new THREE.Color();
  const _baseSD = new THREE.Vector3();
  const _baseMN = new THREE.Color();
  const _baseMF = new THREE.Color();

  const rpgDialogueBoxEl = document.getElementById('rpg-dialogue-box');
  const rpgDialogueTextEl = document.getElementById('rpg-dialogue-text');
  const rpgDialogueFillEl = document.getElementById('rpg-dialogue-progress-fill');

  function updateOpeningIntro(dt: number, elapsed: number) {
    if (!openingIntro.active) return;
    openingIntro.timer += dt;
    const t = openingIntro.timer;
    const dur = openingIntro.duration;
    const plazaY = getWalkableHeight(0, 6.5);
    const monoY = getTerrainHeight(0, 0) + 4.4;
    const rig = player.rig;

    const smooth = (x: number) => {
      const c = clamp(x, 0, 1);
      return c * c * (3 - 2 * c);
    };

    // Show dialogue overlay smoothly after initial sky descent establishes the valley
    if (!openingIntro.boxShown && t > 0.55) {
      openingIntro.boxShown = true;
      rpgDialogueBoxEl?.classList.add('visible');
    }
    if (t > dur - 0.85) {
      rpgDialogueBoxEl?.classList.remove('visible');
    }

    // Determine active RPG dialogue beat & drive typewriter + progress bar
    let beatIdx = OPENING_BEATS.length - 1;
    for (let i = 0; i < OPENING_BEATS.length; i++) {
      if (t >= OPENING_BEATS[i].start && t < OPENING_BEATS[i].end) {
        beatIdx = i;
        break;
      }
    }
    const beat = OPENING_BEATS[beatIdx];
    const beatLocalT = Math.max(0, t - beat.start);
    const beatSpan = Math.max(0.1, beat.end - beat.start);
    const beatProgress = clamp(beatLocalT / beatSpan, 0, 1);

    if (openingIntro.currentBeat !== beatIdx) {
      openingIntro.currentBeat = beatIdx;
      openingIntro.typedChars = 0;
      openingIntro.lastTickChar = -1;
      if (rpgDialogueTextEl) rpgDialogueTextEl.textContent = '';
    }

    const typeRate = beatIdx === 3 ? 28 : 36;
    const targetChars = Math.min(beat.line.length, Math.floor(beatLocalT * typeRate));
    if (targetChars !== openingIntro.typedChars) {
      openingIntro.typedChars = targetChars;
      if (rpgDialogueTextEl) rpgDialogueTextEl.textContent = beat.line.slice(0, targetChars);
      const ch = beat.line[targetChars - 1];
      if (ch && ch !== ' ' && targetChars - openingIntro.lastTickChar >= 3) {
        openingIntro.lastTickChar = targetChars;
        audio.playDialogueTick();
      }
    }
    if (rpgDialogueFillEl) {
      rpgDialogueFillEl.style.transform = `scaleX(${beatProgress})`;
    }

    // Continuous lively scarf & coat breeze
    for (let i = 0; i < rig.scarfSegments.length; i++) {
      rig.scarfSegments[i].rotation.x = (i === 0 ? -0.34 : -0.1) + Math.sin(elapsed * 5.2 - i * 0.8) * 0.15;
      rig.scarfSegments[i].rotation.y = Math.cos(elapsed * 3.1 - i * 0.65) * 0.09;
    }
    if (rig.coatTails.length >= 3) {
      const flutter = Math.sin(elapsed * 4.4) * 0.055;
      rig.coatTails[0].rotation.x = 0.1 + flutter;
      rig.coatTails[1].rotation.z = -0.07 - flutter * 0.4;
      rig.coatTails[2].rotation.z = 0.07 + flutter * 0.4;
    }

    // Animate distant bosses gently in the background during opening
    animateKuroganeAmbient(kurogane, elapsed, 0);
    animateMizuchiAmbient(mizuchi, elapsed);
    animateVaelorAmbient(vaelor, elapsed, 0);

    // 4-Beat Camera & Hero Awakening Choreography
    if (t < 4.2) {
      // Beat 1: Skyward sweep over Crystal Lake descending to Kael kneeling & rising at the plaza
      const p = smooth(t / 4.2);
      camera.fov = lerp(52, 46, p);
      camera.updateProjectionMatrix();

      camera.position.set(
        lerp(14.0, 3.6, p),
        lerp(plazaY + 15.0, plazaY + 1.55, p),
        lerp(28.5, 9.2, p),
      );
      _cutLook.set(lerp(0.0, 0.0, p), lerp(plazaY + 3.2, plazaY + 1.38, p), lerp(2.0, 6.4, p));

      // Hero kneeling -> lifting head -> standing tall
      const riseP = smooth((t - 1.55) / 2.15);
      rig.bodyGroup.position.y = lerp(-0.42, 0.0, riseP);
      rig.bodyGroup.rotation.x = lerp(0.24, 0.0, riseP);
      rig.bodyGroup.rotation.y = 0;
      rig.headGroup.rotation.x = lerp(0.36, -0.1, riseP);
      rig.leftLeg.rotation.x = lerp(-0.92, 0.0, riseP);
      rig.leftShin.rotation.x = lerp(1.38, 0.0, riseP);
      rig.rightLeg.rotation.x = lerp(0.48, 0.0, riseP);
      rig.rightShin.rotation.x = lerp(1.18, 0.0, riseP);
      rig.leftArm.rotation.set(lerp(0.28, -0.06, riseP), 0, 0.08);
      rig.rightArm.rotation.set(lerp(0.36, 0.14, riseP), 0, -0.08);
      rig.leftForearm.rotation.x = lerp(-0.48, -0.18, riseP);
      rig.rightForearm.rotation.x = lerp(-0.45, -0.22, riseP);

      if (!openingIntro.monolithSparkDone && t > 1.0) {
        openingIntro.monolithSparkDone = true;
        vfx.spawnBurst(new THREE.Vector3(0, monoY, 0), 0x38bdf8, 16, 2.8);
      }
    } else if (t < 8.2) {
      // Beat 2: Crane around the Fractured Monolith as 3 elemental pulses radiate toward the 3 realms
      const p = smooth((t - 4.2) / 4.0);
      camera.fov = lerp(46, 50, p);
      camera.updateProjectionMatrix();

      camera.position.set(
        lerp(3.6, -8.2, p),
        lerp(plazaY + 1.85, plazaY + 6.4, p),
        lerp(9.2, 10.6, p),
      );
      _cutLook.set(0, lerp(plazaY + 2.2, monoY + 0.3, p), lerp(4.2, 0.0, p));

      // Kael gazes up intently at the shattered Monolith
      rig.bodyGroup.position.y = Math.sin(elapsed * 2.2) * 0.015;
      rig.bodyGroup.rotation.set(0, 0, 0);
      rig.headGroup.rotation.x = lerp(-0.1, -0.28, Math.sin(p * Math.PI));
      rig.leftLeg.rotation.x = 0;
      rig.rightLeg.rotation.x = 0;
      rig.leftShin.rotation.x = 0;
      rig.rightShin.rotation.x = 0;

      if (!openingIntro.monolithPulseDone && t > 4.75) {
        openingIntro.monolithPulseDone = true;
        audio.playBossWindup();
        vfx.spawnBurst(new THREE.Vector3(-1.4, monoY + 0.2, -1.6), 0xf43f5e, 14, 3.2);
        vfx.spawnBurst(new THREE.Vector3(1.8, monoY - 0.1, 0.2), 0x38bdf8, 14, 3.2);
        vfx.spawnBurst(new THREE.Vector3(0.0, monoY + 0.6, -1.8), 0xc084fc, 14, 3.2);
      }
    } else if (t < 12.2) {
      // Beat 3: Dramatic orbital sweep framing Kael drawing his Crystal Katana with glowing sparks!
      const p = smooth((t - 8.2) / 4.0);
      camera.fov = lerp(50, 48, p);
      camera.updateProjectionMatrix();

      const orbitAng = lerp(-0.78, 0.56, p);
      const rad = lerp(6.6, 5.2, Math.sin(p * Math.PI));
      camera.position.set(
        Math.sin(orbitAng) * rad,
        plazaY + lerp(2.85, 1.95, p),
        6.5 + Math.cos(orbitAng) * rad,
      );
      _cutLook.set(0, plazaY + 1.52, 6.5);

      // Kael raises & draws his Crystal Aether Katana cleanly into combat guard
      if (t < 9.35) {
        const prep = smooth((t - 8.2) / 1.15);
        rig.rightArm.rotation.x = lerp(0.14, -1.35, prep);
        rig.rightArm.rotation.z = lerp(-0.08, -0.35, prep);
        rig.rightForearm.rotation.x = lerp(-0.22, -0.58, prep);
        rig.bodyGroup.rotation.y = lerp(0, -0.24, prep);
        rig.headGroup.rotation.x = lerp(-0.2, 0.02, prep);
      } else {
        const settle = smooth((t - 9.35) / 0.55);
        rig.rightArm.rotation.x = lerp(-1.35, 0.16, settle);
        rig.rightArm.rotation.z = lerp(-0.35, -0.16, settle);
        rig.rightForearm.rotation.x = lerp(-0.58, -0.32, settle);
        rig.leftArm.rotation.x = lerp(-0.06, -0.28, settle);
        rig.leftForearm.rotation.x = lerp(-0.18, -0.45, settle);
        rig.bodyGroup.rotation.y = lerp(-0.24, 0.18, settle);
        if (!openingIntro.katanaDrawDone) {
          openingIntro.katanaDrawDone = true;
          audio.playKatanaDraw();
          vfx.triggerShake(0.14);
          vfx.spawnBurst(new THREE.Vector3(-0.35, plazaY + 1.35, 5.6), 0x7dd3fc, 16, 2.2);
          vfx.spawnSlashArc(player.pos, player.yaw, 2.35, 0x7dd3fc, 0.12, 0.22, 0.28, 1, 1.2);
        }
      }
    } else {
      // Beat 4: Seamless glide directly behind Kael into the live third-person gameplay camera
      const p = smooth((t - 12.2) / (dur - 12.2));
      camera.fov = lerp(48, CONFIG.BASE_FOV, p);
      camera.updateProjectionMatrix();

      const endAngle = 0.56;
      _cutCamA.set(Math.sin(endAngle) * 6.6, plazaY + 1.95, 6.5 + Math.cos(endAngle) * 6.6);
      const pitch = CONFIG.CAMERA_DEFAULT_PITCH;
      _lookTarget.set(0, plazaY + CONFIG.CAMERA_LOOK_Y, 6.5);
      _cutCamB.set(
        _lookTarget.x,
        _lookTarget.y + Math.sin(pitch) * camState.distance,
        _lookTarget.z + Math.cos(pitch) * camState.distance,
      );
      camera.position.lerpVectors(_cutCamA, _cutCamB, p);
      _cutLook.set(0, plazaY + 1.4, 6.5).lerp(_lookTarget, p);

      rig.bodyGroup.rotation.y = lerp(0.18, 0.0, p);
      rig.rightArm.rotation.set(lerp(0.16, 0.14, p), 0, lerp(-0.16, -0.08, p));
      rig.leftArm.rotation.set(lerp(-0.28, 0.0, p), 0, 0.08);
      rig.rightForearm.rotation.x = lerp(-0.32, -0.22, p);
      rig.leftForearm.rotation.x = lerp(-0.45, -0.18, p);
    }

    if (vfx.cameraShake > 0.005) {
      camera.position.x += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.y += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.z += (Math.random() - 0.5) * vfx.cameraShake;
      vfx.cameraShake = Math.max(0, vfx.cameraShake - dt * 1.8);
    }

    rig.group.position.copy(player.pos);
    rig.group.rotation.y = player.yaw;
    camera.lookAt(_cutLook);

    if (t >= dur) {
      finishOpeningIntro();
    }
  }

  function updateBossIntro(dt: number, elapsed: number) {
    if (!bossIntro.active || !bossIntro.bossId) return;
    bossIntro.timer += dt;
    const t = bossIntro.timer;
    const dur = bossIntro.duration;
    const id = bossIntro.bossId;

    // Reveal animated title card cleanly after first beat
    if (!bossIntro.cardShown && t > 0.45) {
      bossIntro.cardShown = true;
      document.getElementById('boss-intro-card')?.classList.add('visible');
    }
    // Fade title card out just before gameplay resumes
    if (t > dur - 0.65) {
      document.getElementById('boss-intro-card')?.classList.remove('visible');
    }

    // Subtle idle Hero ready stance & scarf breeze during cutscene
    const rig = player.rig;
    rig.group.position.copy(player.pos);
    rig.group.rotation.y = player.yaw;
    rig.bodyGroup.position.y = Math.sin(elapsed * 2.4) * 0.016;
    rig.rightArm.rotation.x = lerp(rig.rightArm.rotation.x, 0.28, dt * 6);
    rig.leftArm.rotation.x = lerp(rig.leftArm.rotation.x, -0.25, dt * 6);
    for (let i = 0; i < rig.scarfSegments.length; i++) {
      rig.scarfSegments[i].rotation.x = (i === 0 ? -0.38 : -0.12) + Math.sin(elapsed * 6.0 - i * 0.8) * 0.16;
    }

    const smooth = (x: number) => {
      const c = clamp(x, 0, 1);
      return c * c * (3 - 2 * c);
    };

    const targetFov = t < dur - 1.0 ? 50 : lerp(50, CONFIG.BASE_FOV, smooth((t - (dur - 1.0)) / 1.0));
    camera.fov = lerp(camera.fov, targetFov, Math.min(1, dt * 8));
    camera.updateProjectionMatrix();

    // Base combat camera destination behind hero facing boss
    const computeCombatCam = (bossPos: THREE.Vector3, outPos: THREE.Vector3, outLook: THREE.Vector3) => {
      const cYaw = Math.atan2(player.pos.x - bossPos.x, player.pos.z - bossPos.z);
      const pitch = 0.22;
      const combatDist = camState.distance + CONFIG.CAMERA_BOSS_DIST_BONUS;
      outLook.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y + 0.14, player.pos.z);
      outPos.set(
        outLook.x + Math.cos(pitch) * Math.sin(cYaw) * combatDist,
        outLook.y + Math.sin(pitch) * combatDist,
        outLook.z + Math.cos(pitch) * Math.cos(cYaw) * combatDist,
      );
    };

    if (id === 'kurogane') {
      animateKuroganeAmbient(kurogane, elapsed, 0.35);
      const bx = kurogane.pos.x;
      const by = SHRINE_ARENA.plateauY;
      const bz = kurogane.pos.z;
      const fwdX = Math.sin(kurogane.yaw);
      const fwdZ = Math.cos(kurogane.yaw);
      const rightX = Math.cos(kurogane.yaw);
      const rightZ = -Math.sin(kurogane.yaw);

      if (t < 1.75) {
        // Shot 1: Low-angle crane shot rising past the glowing Odachi up to Kurogane's Oni Kabuto mask
        const p = smooth(t / 1.75);
        camera.position.set(
          bx + fwdX * lerp(4.1, 5.4, p) + rightX * lerp(1.75, 1.15, p),
          by + lerp(1.05, 3.65, p),
          bz + fwdZ * lerp(4.1, 5.4, p) + rightZ * lerp(1.75, 1.15, p),
        );
        _cutLook.set(bx + rightX * lerp(0.85, 0.0, p), by + lerp(1.6, 3.35, p), bz + rightZ * lerp(0.85, 0.0, p));
        kurogane.rightArm.rotation.x = lerp(0.35, -0.4, p);
        if (!bossIntro.pulse1 && t > 0.65) {
          bossIntro.pulse1 = true;
          vfx.spawnBurst(new THREE.Vector3(bx, by + 2.3, bz), 0xf43f5e, 14, 2.2);
        }
      } else if (t < 3.55) {
        // Shot 2: Kurogane draws his Odachi overhead and unleashes a crimson intimidation cleave!
        const p = smooth((t - 1.75) / 1.8);
        const orbitAng = kurogane.yaw + lerp(0.28, -0.92, p);
        const rad = lerp(6.2, 8.8, p);
        camera.position.set(
          bx + Math.sin(orbitAng) * rad,
          by + lerp(3.4, 2.55, p),
          bz + Math.cos(orbitAng) * rad,
        );
        _cutLook.set(bx, by + 2.45, bz);

        if (t < 2.38) {
          const raiseP = smooth((t - 1.75) / 0.63);
          kurogane.rightArm.rotation.x = lerp(-0.4, -2.25, raiseP);
          kurogane.leftArm.rotation.x = lerp(-0.1, -0.65, raiseP);
        } else {
          const slamP = smooth((t - 2.38) / 0.32);
          kurogane.rightArm.rotation.x = lerp(-2.25, 0.32, slamP);
          kurogane.leftArm.rotation.x = lerp(-0.65, -0.15, slamP);
          if (!bossIntro.pulse2) {
            bossIntro.pulse2 = true;
            audio.playBossRoar();
            vfx.triggerShake(0.34);
            vfx.spawnSlashArc(kurogane.pos, kurogane.yaw, 5.8, 0xf43f5e, 0.12, 0.22, 0.34, 1, 1.85);
            vfx.spawnBurst(new THREE.Vector3(bx + fwdX * 1.4, by + 1.4, bz + fwdZ * 1.4), 0xfde047, 16, 2.8);
          }
        }
      } else {
        // Shot 3: Smooth swoop behind hero into combat camera
        const p = smooth((t - 3.55) / (dur - 3.55));
        const endOrbit = kurogane.yaw - 0.92;
        _cutCamA.set(bx + Math.sin(endOrbit) * 8.8, by + 2.55, bz + Math.cos(endOrbit) * 8.8);
        computeCombatCam(kurogane.pos, _cutCamB, _lookTarget);
        camera.position.lerpVectors(_cutCamA, _cutCamB, p);
        _cutLook.set(bx, by + 2.45, bz).lerp(_lookTarget, p);
      }
    } else if (id === 'mizuchi') {
      animateMizuchiAmbient(mizuchi, elapsed);
      const bx = WATER_ARENA.x;
      const wy = WATER_ARENA.waterY;
      const bz = WATER_ARENA.z;

      if (t < 1.8) {
        // Shot 1: Low glide across shimmering sanctum water as Mizuchi rises majestically out of a hydro spire!
        const p = smooth(t / 1.8);
        mizuchi.pos.set(bx, lerp(wy - 1.8, wy + 2.15, p), bz);
        mizuchi.group.position.copy(mizuchi.pos);

        const approachAng = mizuchi.yaw + lerp(0.18, 0.42, p);
        const rad = lerp(11.5, 6.2, p);
        camera.position.set(
          bx + Math.sin(approachAng) * rad,
          wy + lerp(1.15, 3.65, p),
          bz + Math.cos(approachAng) * rad,
        );
        _cutLook.set(bx, wy + lerp(1.2, 4.4, p), bz);

        if (!bossIntro.pulse1 && t > 0.55) {
          bossIntro.pulse1 = true;
          audio.playGeyserBlast();
          vfx.triggerShake(0.24);
          vfx.spawnWaterRipple(bx, wy, bz, 7.5);
          vfx.spawnBurst(new THREE.Vector3(bx, wy + 1.2, bz), 0x67e8f9, 22, 3.4);
        }
      } else if (t < 3.55) {
        // Shot 2: Elegant upward orbital sweep as her Sacred Hydro Halo ignites & arms spread wide
        const p = smooth((t - 1.8) / 1.75);
        mizuchi.pos.set(bx, lerp(wy + 2.15, wy + 1.6, p) + Math.sin(elapsed * 3.0) * 0.16, bz);
        mizuchi.group.position.copy(mizuchi.pos);
        mizuchi.leftArm.rotation.z = lerp(0.05, -0.88, Math.sin(p * Math.PI));
        mizuchi.rightArm.rotation.z = lerp(-0.05, 0.88, Math.sin(p * Math.PI));

        const orbitAng = mizuchi.yaw + lerp(0.42, -1.05, p);
        const rad = lerp(6.2, 9.2, p);
        camera.position.set(
          bx + Math.sin(orbitAng) * rad,
          wy + lerp(3.65, 4.8, p),
          bz + Math.cos(orbitAng) * rad,
        );
        _cutLook.set(bx, mizuchi.pos.y + 2.55, bz);

        if (!bossIntro.pulse2 && t > 2.2) {
          bossIntro.pulse2 = true;
          audio.playHydroSpear();
          vfx.spawnWaterRipple(bx, wy, bz, 9.5);
          for (let k = 0; k < 4; k++) {
            const ka = (k / 4) * Math.PI * 2 + 0.4;
            vfx.spawnBurst(
              new THREE.Vector3(bx + Math.cos(ka) * 4.5, wy + 0.6, bz + Math.sin(ka) * 4.5),
              0x38bdf8,
              10,
              2.4,
            );
          }
        }
      } else {
        // Shot 3: Smooth glide into combat camera
        const p = smooth((t - 3.55) / (dur - 3.55));
        mizuchi.pos.set(bx, wy + 1.6, bz);
        mizuchi.group.position.copy(mizuchi.pos);
        const endOrbit = mizuchi.yaw - 1.05;
        _cutCamA.set(bx + Math.sin(endOrbit) * 9.2, wy + 4.8, bz + Math.cos(endOrbit) * 9.2);
        computeCombatCam(mizuchi.pos, _cutCamB, _lookTarget);
        camera.position.lerpVectors(_cutCamA, _cutCamB, p);
        _cutLook.set(bx, wy + 4.1, bz).lerp(_lookTarget, p);
      }
    } else {
      // VAELOR — Eclipse Sovereign Celestial Descent & Twin Greatsword Awakening
      animateVaelorAmbient(vaelor, elapsed, 0.28);
      const bx = ECLIPSE_ARENA.x;
      const fy = ECLIPSE_ARENA.floorY;
      const bz = ECLIPSE_ARENA.z;

      if (t < 1.85) {
        // Shot 1: Low-angle skyward tilt as Vaelor descends majestically with wings spread wide
        const p = smooth(t / 1.85);
        vaelor.pos.set(bx, lerp(fy + 12.2, fy + 2.1, p), bz);
        vaelor.group.position.copy(vaelor.pos);
        vaelor.leftArm.rotation.set(lerp(-0.4, -1.25, p), 0, lerp(0.55, 0.15, p));
        vaelor.rightArm.rotation.set(lerp(-0.4, -1.25, p), 0, lerp(-0.55, -0.15, p));

        const ang = vaelor.yaw + lerp(-0.22, 0.32, p);
        const rad = lerp(9.2, 6.8, p);
        camera.position.set(
          bx + Math.sin(ang) * rad,
          fy + lerp(1.5, 4.1, p),
          bz + Math.cos(ang) * rad,
        );
        _cutLook.set(bx, vaelor.pos.y + 2.65, bz);

        if (!bossIntro.pulse1 && t > 1.45) {
          bossIntro.pulse1 = true;
          audio.playBossSlam();
          vfx.triggerShake(0.32);
          vfx.spawnBurst(new THREE.Vector3(bx, fy + 0.8, bz), 0xc084fc, 22, 3.8);
        }
      } else if (t < 3.65) {
        // Shot 2: Vaelor crosses & flares his Twin Eclipse Greatswords, unleashing violet-gold starlight!
        const p = smooth((t - 1.85) / 1.8);
        vaelor.pos.set(bx, lerp(fy + 2.1, fy + 1.8, p) + Math.sin(elapsed * 2.8) * 0.14, bz);
        vaelor.group.position.copy(vaelor.pos);

        if (t < 2.45) {
          const crossP = smooth((t - 1.85) / 0.6);
          vaelor.leftArm.rotation.set(-1.35, 0, lerp(0.15, -0.65, crossP));
          vaelor.rightArm.rotation.set(-1.35, 0, lerp(-0.15, 0.65, crossP));
        } else {
          const flareP = smooth((t - 2.45) / 0.35);
          vaelor.leftArm.rotation.set(lerp(-1.35, 0.18, flareP), 0, lerp(-0.65, 0.42, flareP));
          vaelor.rightArm.rotation.set(lerp(-1.35, 0.18, flareP), 0, lerp(0.65, -0.42, flareP));
          if (!bossIntro.pulse2) {
            bossIntro.pulse2 = true;
            audio.playBossRoar();
            vfx.triggerShake(0.38);
            vfx.spawnBurst(new THREE.Vector3(bx, vaelor.pos.y + 2.5, bz), 0xe879f9, 26, 4.2);
            vfx.spawnBurst(new THREE.Vector3(bx, vaelor.pos.y + 2.5, bz), 0xfef08a, 18, 3.4);
          }
        }

        const orbitAng = vaelor.yaw + lerp(0.32, -1.12, p);
        const rad = lerp(6.8, 10.2, p);
        camera.position.set(
          bx + Math.sin(orbitAng) * rad,
          fy + lerp(4.1, 5.2, p),
          bz + Math.cos(orbitAng) * rad,
        );
        _cutLook.set(bx, vaelor.pos.y + 2.7, bz);
      } else {
        // Shot 3: Sweeping blend into combat camera
        const p = smooth((t - 3.65) / (dur - 3.65));
        vaelor.pos.set(bx, fy + 1.8, bz);
        vaelor.group.position.copy(vaelor.pos);
        const endOrbit = vaelor.yaw - 1.12;
        _cutCamA.set(bx + Math.sin(endOrbit) * 10.2, fy + 5.2, bz + Math.cos(endOrbit) * 10.2);
        computeCombatCam(vaelor.pos, _cutCamB, _lookTarget);
        camera.position.lerpVectors(_cutCamA, _cutCamB, p);
        _cutLook.set(bx, fy + 4.3, bz).lerp(_lookTarget, p);
      }
    }

    if (vfx.cameraShake > 0.005) {
      camera.position.x += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.y += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.z += (Math.random() - 0.5) * vfx.cameraShake;
      vfx.cameraShake = Math.max(0, vfx.cameraShake - dt * 1.8);
    }
    camera.lookAt(_cutLook);

    if (t >= dur) {
      finishBossIntro();
    }
  }

  function updateBossDeathCutscene(dt: number, elapsed: number) {
    if (!bossDeath.active || !bossDeath.bossId) return;
    bossDeath.timer += dt;
    const t = bossDeath.timer;
    const dur = bossDeath.duration;
    const id = bossDeath.bossId;

    const smooth = (x: number) => {
      const c = clamp(x, 0, 1);
      return c * c * (3 - 2 * c);
    };

    // Subtle hero wind & scarf animation during defeat cutscene
    const rig = player.rig;
    rig.group.position.copy(player.pos);
    rig.group.rotation.y = player.yaw;
    rig.bodyGroup.position.y = Math.sin(elapsed * 2.2) * 0.015;
    for (let i = 0; i < rig.scarfSegments.length; i++) {
      rig.scarfSegments[i].rotation.x = (i === 0 ? -0.38 : -0.12) + Math.sin(elapsed * 5.8 - i * 0.8) * 0.16;
    }

    // Update active death dissolution shards / petals / starlight feathers
    for (let i = bossDeath.shards.length - 1; i >= 0; i--) {
      const s = bossDeath.shards[i];
      s.life += dt;
      if (s.swirlAngle !== undefined && s.swirlRadius !== undefined) {
        // Mizuchi hydro vortex spiral ascension
        s.swirlAngle += dt * 3.8;
        s.swirlRadius += dt * 0.85;
        s.mesh.position.x = bossDeath.bossBasePos.x + Math.cos(s.swirlAngle) * s.swirlRadius;
        s.mesh.position.z = bossDeath.bossBasePos.z + Math.sin(s.swirlAngle) * s.swirlRadius;
        s.mesh.position.y += s.vel.y * dt;
      } else {
        s.mesh.position.addScaledVector(s.vel, dt);
        if (id === 'vaelor') {
          s.vel.multiplyScalar(Math.max(0, 1 - dt * 0.55));
          s.vel.y -= 3.2 * dt;
        }
      }
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;
      const fade = clamp(1.0 - s.life / s.maxLife, 0, 1);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.94;
      if (fade <= 0) s.mesh.visible = false;
    }

    const computeReturnCam = (outPos: THREE.Vector3, outLook: THREE.Vector3) => {
      outLook.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
      const dirX = Math.cos(camState.pitch) * Math.sin(camState.yaw);
      const dirY = Math.sin(camState.pitch);
      const dirZ = Math.cos(camState.pitch) * Math.cos(camState.yaw);
      outPos.set(
        outLook.x + dirX * camState.currentDist,
        Math.max(
          getTerrainHeight(outLook.x + dirX * camState.currentDist, outLook.z + dirZ * camState.currentDist) + 0.55,
          outLook.y + dirY * camState.currentDist,
        ),
        outLook.z + dirZ * camState.currentDist,
      );
    };

    if (id === 'kurogane') {
      const bx = SHRINE_ARENA.x;
      const by = SHRINE_ARENA.plateauY;
      const bz = SHRINE_ARENA.z;

      if (t < 1.8) {
        // Shot 1: Slow-mo stagger & warrior's kneel with blazing crimson-gold armor fractures
        const p = smooth(t / 1.8);
        camera.fov = lerp(48, 44, p);
        camera.updateProjectionMatrix();

        kurogane.bodyGroup.position.y = lerp(0, -0.62, p);
        kurogane.bodyGroup.rotation.x = lerp(0.05, 0.36, p);
        kurogane.rightArm.rotation.x = lerp(0.25, 0.95, p);
        kurogane.leftArm.rotation.x = lerp(-0.1, 0.42, p);

        const ang = kurogane.yaw + lerp(-0.42, 0.48, p);
        const rad = lerp(6.8, 5.4, p);
        camera.position.set(bx + Math.sin(ang) * rad, by + lerp(1.5, 2.35, p), bz + Math.cos(ang) * rad);
        _cutLook.set(bx, by + lerp(2.2, 1.65, p), bz);

        if (!bossDeath.phase1Done && t > 0.6) {
          bossDeath.phase1Done = true;
          audio.playBossSlam();
          vfx.triggerShake(0.28);
          vfx.spawnBurst(new THREE.Vector3(bx, by + 2.1, bz), 0xfde047, 18, 2.8);
        }
        if (!bossDeath.phase2Done && t > 1.3) {
          bossDeath.phase2Done = true;
          vfx.spawnBurst(new THREE.Vector3(bx, by + 1.8, bz), 0xf43f5e, 22, 3.2);
        }
      } else if (t < 3.5) {
        // Shot 2: Kabuto bows -> dissolves into 32 rising crimson embers & sakura petals + Sky Beam!
        const p = smooth((t - 1.8) / 1.7);
        camera.fov = lerp(44, 52, p);
        camera.updateProjectionMatrix();

        if (!bossDeath.dissolved && t >= 2.25) {
          bossDeath.dissolved = true;
          kurogane.group.visible = false;
          spawnDeathDissolveShards('kurogane');
          if (!bossDeath.beamSpawned && !progression.storyCompleted) {
            bossDeath.beamSpawned = true;
            world.spawnSkyBeam(SHRINE_ARENA.x, SHRINE_ARENA.plateauY, SHRINE_ARENA.z, 0xf43f5e);
          }
          audio.playVictoryFanfare();
          audio.playBossSlam();
          vfx.triggerShake(0.42);
          vfx.spawnBurst(new THREE.Vector3(bx, by + 2.2, bz), 0xf43f5e, 32, 4.4);
          vfx.spawnBurst(new THREE.Vector3(bx, by + 2.2, bz), 0xfde047, 22, 3.6);
        }

        if (!bossDeath.bannerShown && t >= 2.45) {
          bossDeath.bannerShown = true;
          showVictoryBanner('kurogane');
        }

        const ang = kurogane.yaw + lerp(0.48, 1.35, p);
        const rad = lerp(5.4, 11.2, p);
        camera.position.set(bx + Math.sin(ang) * rad, by + lerp(2.35, 5.4, p), bz + Math.cos(ang) * rad);
        _cutLook.set(bx, by + lerp(1.8, 4.6, p), bz);
      } else {
        // Shot 3: Heroic pull-back framing Kael under the Torii Gate blending to live camera
        const p = smooth((t - 3.5) / (dur - 3.5));
        camera.fov = lerp(52, CONFIG.BASE_FOV, p);
        camera.updateProjectionMatrix();
        const endAng = kurogane.yaw + 1.35;
        _cutCamA.set(bx + Math.sin(endAng) * 11.2, by + 5.4, bz + Math.cos(endAng) * 11.2);
        computeReturnCam(_cutCamB, _lookTarget);
        camera.position.lerpVectors(_cutCamA, _cutCamB, p);
        _cutLook.set(bx, by + 4.6, bz).lerp(_lookTarget, p);
      }
    } else if (id === 'mizuchi') {
      const bx = WATER_ARENA.x;
      const wy = WATER_ARENA.waterY;
      const bz = WATER_ARENA.z;

      if (t < 1.8) {
        // Shot 1: Low glide over mirror Sanctum water as Mizuchi levitates skyward & hydro halo flares
        const p = smooth(t / 1.8);
        camera.fov = lerp(48, 45, p);
        camera.updateProjectionMatrix();

        animateMizuchiAmbient(mizuchi, elapsed * 1.9);
        mizuchi.pos.set(bx, lerp(wy + 1.6, wy + 5.2, p), bz);
        mizuchi.group.position.copy(mizuchi.pos);
        mizuchi.leftArm.rotation.z = lerp(0.1, -0.95, p);
        mizuchi.rightArm.rotation.z = lerp(-0.1, 0.95, p);

        const ang = mizuchi.yaw + lerp(-0.35, 0.55, p);
        const rad = lerp(9.5, 7.2, p);
        camera.position.set(bx + Math.sin(ang) * rad, wy + lerp(1.2, 3.8, p), bz + Math.cos(ang) * rad);
        _cutLook.set(bx, mizuchi.pos.y + 1.8, bz);

        if (!bossDeath.phase1Done && t > 0.5) {
          bossDeath.phase1Done = true;
          vfx.spawnWaterRipple(bx, wy, bz, 9.0);
          audio.playVortexHum();
        }
        if (!bossDeath.phase2Done && t > 1.25) {
          bossDeath.phase2Done = true;
          vfx.spawnWaterRipple(bx, wy, bz, 11.5);
          vfx.spawnBurst(new THREE.Vector3(bx, mizuchi.pos.y + 1.4, bz), 0x67e8f9, 24, 3.6);
        }
      } else if (t < 3.5) {
        // Shot 2: Hydro vortex dissolution into 32 ascending luminous aqua crystals + basin ripple + Sky Beam
        const p = smooth((t - 1.8) / 1.7);
        camera.fov = lerp(45, 53, p);
        camera.updateProjectionMatrix();

        if (!bossDeath.dissolved && t >= 2.15) {
          bossDeath.dissolved = true;
          mizuchi.group.visible = false;
          spawnDeathDissolveShards('mizuchi');
          if (!bossDeath.beamSpawned && !progression.storyCompleted) {
            bossDeath.beamSpawned = true;
            world.spawnSkyBeam(WATER_ARENA.x, WATER_ARENA.waterY, WATER_ARENA.z, 0x38bdf8);
          }
          audio.playGeyserBlast();
          audio.playVictoryFanfare();
          vfx.triggerShake(0.38);
          vfx.spawnWaterRipple(bx, wy, bz, 14.0);
          vfx.spawnBurst(new THREE.Vector3(bx, wy + 4.8, bz), 0x38bdf8, 34, 5.0);
          vfx.spawnBurst(new THREE.Vector3(bx, wy + 4.8, bz), 0xe0f2fe, 20, 3.8);
        }

        if (!bossDeath.bannerShown && t >= 2.4) {
          bossDeath.bannerShown = true;
          showVictoryBanner('mizuchi');
        }

        const ang = mizuchi.yaw + lerp(0.55, 1.45, p);
        const rad = lerp(7.2, 13.0, p);
        camera.position.set(bx + Math.sin(ang) * rad, wy + lerp(3.8, 6.2, p), bz + Math.cos(ang) * rad);
        _cutLook.set(bx, wy + lerp(4.8, 6.4, p), bz);
      } else {
        // Shot 3: Tranquil sunlit wide sweep framing Kael on the Sanctum water -> live camera
        const p = smooth((t - 3.5) / (dur - 3.5));
        camera.fov = lerp(53, CONFIG.BASE_FOV, p);
        camera.updateProjectionMatrix();
        const endAng = mizuchi.yaw + 1.45;
        _cutCamA.set(bx + Math.sin(endAng) * 13.0, wy + 6.2, bz + Math.cos(endAng) * 13.0);
        computeReturnCam(_cutCamB, _lookTarget);
        camera.position.lerpVectors(_cutCamA, _cutCamB, p);
        _cutLook.set(bx, wy + 6.4, bz).lerp(_lookTarget, p);
      }
    } else {
      // =====================================================================
      // VAELOR — EPIC MULTI-SHOT CELESTIAL SUPERNOVA FINALE (7.2s)
      // =====================================================================
      const bx = ECLIPSE_ARENA.x;
      const fy = ECLIPSE_ARENA.floorY;
      const bz = ECLIPSE_ARENA.z;

      if (t < 1.9) {
        // Shot 1 (0.0–1.9s): Sovereign's Fracture — close slow-mo orbit as Vaelor's wings & armor fracture
        const p = smooth(t / 1.9);
        camera.fov = lerp(48, 43, p);
        camera.updateProjectionMatrix();

        animateVaelorAmbient(vaelor, elapsed * 1.6, 1.35);
        vaelor.pos.set(bx, fy + 3.2 + Math.sin(elapsed * 9) * 0.14, bz);
        vaelor.group.position.copy(vaelor.pos);
        vaelor.leftArm.rotation.set(-0.75 + Math.sin(elapsed * 18) * 0.12, 0, 0.92);
        vaelor.rightArm.rotation.set(-0.75 + Math.cos(elapsed * 18) * 0.12, 0, -0.92);

        const ang = vaelor.yaw + lerp(-0.55, 0.55, p);
        const rad = lerp(8.4, 6.6, p);
        camera.position.set(bx + Math.sin(ang) * rad, fy + lerp(3.4, 5.4, p), bz + Math.cos(ang) * rad);
        _cutLook.set(bx, fy + 5.6, bz);

        if (!bossDeath.phase1Done && t > 0.55) {
          bossDeath.phase1Done = true;
          audio.playBossRoar();
          vfx.triggerShake(0.32);
          vfx.spawnBurst(new THREE.Vector3(bx, fy + 5.6, bz), 0xe879f9, 28, 4.4);
          vfx.spawnBurst(new THREE.Vector3(bx, fy + 5.6, bz), 0xfef08a, 20, 3.8);
        }
        if (!bossDeath.phase2Done && t > 1.3) {
          bossDeath.phase2Done = true;
          audio.playBossWindup();
          vfx.triggerShake(0.28);
          vfx.spawnBurst(new THREE.Vector3(bx, fy + 5.8, bz), 0xffffff, 22, 4.0);
        }
      } else if (t < 3.9) {
        // Shot 2 (1.9–3.9s): Gravitational Implosion — wide pull-back as blinding star core collapses Vaelor inward!
        const p = smooth((t - 1.9) / 2.0);
        camera.fov = lerp(43, 56, p);
        camera.updateProjectionMatrix();

        animateVaelorAmbient(vaelor, elapsed * 2.5, 1.8);
        const jitter = (1 - p * 0.3) * 0.18;
        vaelor.pos.set(
          bx + (Math.random() - 0.5) * jitter,
          fy + 3.2 + lerp(0, 1.1, p) + (Math.random() - 0.5) * jitter,
          bz + (Math.random() - 0.5) * jitter,
        );
        vaelor.group.position.copy(vaelor.pos);
        const contract = lerp(1.0, 0.52, p);
        vaelor.group.scale.setScalar(contract);

        if (bossDeath.supernovaCore) {
          bossDeath.supernovaCore.visible = true;
          const coreScale = lerp(0.25, 2.35, p) + Math.sin(elapsed * 38) * 0.18;
          bossDeath.supernovaCore.scale.setScalar(coreScale);
          const cMat = bossDeath.supernovaCore.material as THREE.MeshBasicMaterial;
          cMat.opacity = clamp(p * 0.95, 0, 0.95);
          cMat.color.setHex(Math.sin(elapsed * 30) > 0 ? 0xfef08a : 0xe879f9);
        }

        if (Math.random() < dt * 11) {
          const a = Math.random() * Math.PI * 2;
          const r = 3.5 + Math.random() * 4.5;
          vfx.spawnBurst(new THREE.Vector3(bx + Math.cos(a) * r, fy + 5.6 + (Math.random() - 0.5) * 4, bz + Math.sin(a) * r), 0xfef08a, 4, 2.2);
        }
        if (!bossDeath.implosionHumDone && t >= 2.0) {
          bossDeath.implosionHumDone = true;
          audio.playVaelorDeathImplosion();
        }

        const ang = vaelor.yaw + lerp(0.55, 1.35, p);
        const rad = lerp(6.6, 22.0, p);
        camera.position.set(bx + Math.sin(ang) * rad, fy + lerp(5.4, 11.5, p), bz + Math.cos(ang) * rad);
        _cutLook.set(bx, fy + 5.6, bz);
      } else if (t < 5.8) {
        // Shot 3 (3.9–5.8s): CELESTIAL SUPERNOVA DETONATION & SKY CLEANSING!
        const sinceBoom = t - 3.9;
        const p = smooth(sinceBoom / 1.9);
        camera.fov = lerp(60, 50, p);
        camera.updateProjectionMatrix();

        if (!bossDeath.dissolved) {
          bossDeath.dissolved = true;
          vaelor.group.visible = false;
          vaelor.group.scale.setScalar(1);
          spawnDeathDissolveShards('vaelor');
          if (!bossDeath.beamSpawned && !progression.storyCompleted) {
            bossDeath.beamSpawned = true;
            world.spawnSkyBeam(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY, ECLIPSE_ARENA.z, 0xc084fc);
          }
          // Begin cleansing the Eclipse sky into Golden Aurora on first story clear!
          storyState.worldRestored = true;

          audio.playSupernovaExplosion();
          vfx.triggerShake(0.75);
          vfx.spawnBurst(new THREE.Vector3(bx, fy + 5.6, bz), 0xffffff, 42, 8.5);
          vfx.spawnBurst(new THREE.Vector3(bx, fy + 5.6, bz), 0xfef08a, 42, 7.6);
          vfx.spawnBurst(new THREE.Vector3(bx, fy + 5.6, bz), 0xe879f9, 36, 7.2);

          if (bossDeath.supernovaFlash) bossDeath.supernovaFlash.visible = true;
          if (bossDeath.supernovaRing1) bossDeath.supernovaRing1.visible = true;
          if (bossDeath.supernovaRing2) bossDeath.supernovaRing2.visible = true;
        }

        if (!bossDeath.bannerShown && t >= 4.25) {
          bossDeath.bannerShown = true;
          audio.playVictoryFanfare();
          showVictoryBanner('vaelor');
        }

        if (bossDeath.supernovaCore) {
          const shrink = Math.max(0.01, lerp(2.6, 0.01, clamp(sinceBoom / 0.65, 0, 1)));
          bossDeath.supernovaCore.scale.setScalar(shrink);
          (bossDeath.supernovaCore.material as THREE.MeshBasicMaterial).opacity = clamp(1 - sinceBoom / 0.65, 0, 1);
        }
        if (bossDeath.supernovaFlash) {
          const fScale = 1.5 + sinceBoom * 14.5;
          bossDeath.supernovaFlash.scale.setScalar(fScale);
          (bossDeath.supernovaFlash.material as THREE.MeshBasicMaterial).opacity = clamp(0.85 * (1 - sinceBoom / 1.1), 0, 0.85);
        }
        if (bossDeath.supernovaRing1) {
          const r1 = 3.0 + sinceBoom * 34.0;
          bossDeath.supernovaRing1.scale.setScalar(r1);
          (bossDeath.supernovaRing1.material as THREE.MeshBasicMaterial).opacity = clamp(0.95 * (1 - sinceBoom / 1.65), 0, 0.95);
        }
        if (bossDeath.supernovaRing2) {
          const r2 = 2.5 + sinceBoom * 29.0;
          bossDeath.supernovaRing2.scale.setScalar(r2);
          bossDeath.supernovaRing2.rotation.z += dt * 1.4;
          (bossDeath.supernovaRing2.material as THREE.MeshBasicMaterial).opacity = clamp(0.9 * (1 - sinceBoom / 1.5), 0, 0.9);
        }

        const ang = vaelor.yaw + lerp(1.35, 2.1, p);
        const rad = lerp(22.0, 29.0, p);
        camera.position.set(bx + Math.sin(ang) * rad, fy + lerp(11.5, 16.5, p), bz + Math.cos(ang) * rad);
        _cutLook.set(bx, fy + 5.4, bz);
      } else {
        // Shot 4 (5.8–7.2s): Heroic low-angle silhouette framing Kael facing the clearing dawn sky
        const p = smooth((t - 5.8) / (dur - 5.8));
        camera.fov = lerp(50, 48, p);
        camera.updateProjectionMatrix();

        const kFwdX = Math.sin(player.yaw);
        const kFwdZ = Math.cos(player.yaw);
        const kRightX = Math.cos(player.yaw);
        const kRightZ = -Math.sin(player.yaw);
        camera.position.set(
          player.pos.x - kFwdX * lerp(5.2, 6.8, p) + kRightX * lerp(2.2, -1.6, p),
          player.pos.y + lerp(1.35, 2.4, p),
          player.pos.z - kFwdZ * lerp(5.2, 6.8, p) + kRightZ * lerp(2.2, -1.6, p),
        );
        _cutLook.set(player.pos.x + kFwdX * 3.0, player.pos.y + lerp(1.75, 3.2, p), player.pos.z + kFwdZ * 3.0);
      }
    }

    if (vfx.cameraShake > 0.005) {
      camera.position.x += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.y += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.z += (Math.random() - 0.5) * vfx.cameraShake;
      vfx.cameraShake = Math.max(0, vfx.cameraShake - dt * 1.5);
    }
    camera.lookAt(_cutLook);

    if (t >= dur) {
      finishBossDeathCutscene();
    }
  }

  function updateVillageInteractions(dt: number) {
    if (shrineHealCooldown > 0) {
      shrineHealCooldown = Math.max(0, shrineHealCooldown - dt);
    }

    // Drive active interactive NPC dialogue typewriter & auto-close if player wanders away or enters combat
    if (npcDialogue.active && npcDialogue.npc) {
      const distNpc = Math.hypot(
        player.pos.x - npcDialogue.npc.pos.x,
        player.pos.z - npcDialogue.npc.pos.z,
      );
      if (distNpc > 8.5 || getActiveBoss() !== null || player.dead) {
        closeNpcDialogue();
        return;
      }
      npcDialogue.timer += dt;
      const line = npcDialogue.lines[npcDialogue.lineIndex] || '';
      const targetChars = Math.min(line.length, Math.floor(npcDialogue.timer * 44));
      if (targetChars > npcDialogue.typedChars) {
        npcDialogue.typedChars = targetChars;
        if (rpgDialogueTextEl) rpgDialogueTextEl.textContent = line.slice(0, targetChars);
        const ch = line[targetChars - 1];
        if (ch && ch !== ' ' && targetChars - npcDialogue.lastTickChar >= 3) {
          npcDialogue.lastTickChar = targetChars;
          audio.playDialogueTick();
        }
      }
      interactPromptBtn?.classList.remove('visible');
      return;
    }

    // Don't display interact prompt during active boss combat or death
    if (player.dead || getActiveBoss() !== null) {
      activeInteractable = null;
      interactPromptBtn?.classList.remove('visible');
      return;
    }

    // Scan proximity to Sanctuary Healing Shrine & the 3 Solace Haven NPCs
    let best: VillageInteractable | null = null;
    let bestDist = Infinity;

    const dShrine = Math.hypot(
      player.pos.x - world.village.healingShrinePos.x,
      player.pos.z - world.village.healingShrinePos.z,
    );
    if (dShrine < 5.4 && dShrine < bestDist) {
      bestDist = dShrine;
      best = { type: 'shrine' };
    }

    for (let i = 0; i < world.village.npcs.length; i++) {
      const npc = world.village.npcs[i];
      const dNpc = Math.hypot(player.pos.x - npc.pos.x, player.pos.z - npc.pos.z);
      if (dNpc < 4.2 && dNpc < bestDist) {
        bestDist = dNpc;
        best = { type: 'npc', npc };
      }
    }

    activeInteractable = best;
    if (interactPromptBtn && interactPromptLabel) {
      if (best) {
        interactPromptBtn.classList.add('visible');
        if (best.type === 'shrine') {
          interactPromptBtn.classList.add('shrine-mode');
          interactPromptLabel.textContent = 'Rest at Healing Shrine';
        } else {
          interactPromptBtn.classList.remove('shrine-mode');
          interactPromptLabel.textContent = `Talk to ${best.npc.name}`;
        }
      } else {
        interactPromptBtn.classList.remove('visible');
      }
    }
  }

  function startSealShatterCutscene(target: 'tide' | 'eclipse' = 'eclipse') {
    cleanupSealCutsceneVisuals();
    closeNpcDialogue();
    const isTide = target === 'tide';
    const arenaX = isTide ? WATER_ARENA.x : ECLIPSE_ARENA.x;
    const arenaZ = isTide ? WATER_ARENA.z : ECLIPSE_ARENA.z;
    const arenaBaseY = isTide ? WATER_ARENA.waterY : ECLIPSE_ARENA.floorY;

    sealCutscene.active = true;
    sealCutscene.target = target;
    sealCutscene.pendingTarget = null;
    sealCutscene.pendingDelay = 0;
    sealCutscene.timer = 0;
    sealCutscene.currentBeat = -1;
    sealCutscene.typedChars = 0;
    sealCutscene.lastTickChar = -1;
    sealCutscene.boxShown = false;
    sealCutscene.chargePulseDone = false;
    sealCutscene.beamFired = false;
    sealCutscene.barrierShattered = false;

    // Clear queued inputs & hide gameplay HUD + victory banner cleanly
    input.jumpQueued = false;
    input.dashQueued = false;
    input.dashHeld = false;
    input.attackQueued = false;
    input.skillQueued = false;
    player.vel.set(0, 0, 0);
    setGameplayUIVisible(false);
    setDialogueSpeaker('Kael', 'Aether Wanderer', false);
    document.getElementById('victory-banner')?.classList.remove('visible');
    document.getElementById('boss-intro-card')?.classList.remove('visible');
    document.getElementById('rematch-btn')?.classList.remove('visible');
    document.body.classList.add('boss-cutscene-active');
    document.getElementById('cutscene-skip-btn')?.classList.add('visible');
    if (rpgDialogueTextEl) rpgDialogueTextEl.textContent = '';
    if (rpgDialogueFillEl) rpgDialogueFillEl.style.transform = 'scaleX(0)';

    // Ensure the targeted barrier dome is visible for the dramatic shatter!
    if (isTide) {
      world.waterBarrierMesh.visible = true;
    } else {
      world.eclipseBarrierMesh.visible = true;
    }

    // Compute exact 3D trajectory from Central Monolith crystal -> target barrier dome
    const monoY = getTerrainHeight(0, 0) + 4.4;
    sealCutscene.beamStart.set(0, monoY, 0);
    sealCutscene.beamEnd.set(arenaX, arenaBaseY + 7.5, arenaZ);
    sealCutscene.beamLen = sealCutscene.beamStart.distanceTo(sealCutscene.beamEnd);
    sealCutscene.beamDir.subVectors(sealCutscene.beamEnd, sealCutscene.beamStart).normalize();
    sealCutscene.beamRight
      .crossVectors(sealCutscene.beamDir, new THREE.Vector3(0, 1, 0))
      .normalize();

    // Build 3-layer blazing Aether Light Beam anchored at the Monolith pointing at the Barrier
    const beamGroup = new THREE.Group();
    beamGroup.position.copy(sealCutscene.beamStart);
    beamGroup.lookAt(sealCutscene.beamEnd);

    const beamBodyGroup = new THREE.Group();
    const len = sealCutscene.beamLen;

    const makeBeamCyl = (rTop: number, rBot: number, color: number, opacity: number) => {
      const geo = new THREE.CylinderGeometry(rTop, rBot, len, 14, 1, true);
      geo.rotateX(Math.PI * 0.5);
      geo.translate(0, 0, len * 0.5);
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      return { mesh: new THREE.Mesh(geo, mat), mat };
    };

    const beamMidColor = isTide ? 0x38bdf8 : 0x7dd3fc;
    const beamOuterColor = isTide ? 0xf59e0b : 0xfde047;
    const core = makeBeamCyl(0.62, 0.78, 0xffffff, 0.96);
    const mid = makeBeamCyl(1.42, 1.72, beamMidColor, 0.72);
    const outer = makeBeamCyl(2.45, 2.95, beamOuterColor, 0.42);
    beamBodyGroup.add(core.mesh, mid.mesh, outer.mesh);
    beamBodyGroup.visible = false;
    beamBodyGroup.scale.set(1, 1, 0.001);
    beamGroup.add(beamBodyGroup);

    // Charging muzzle star orb inside the Monolith crystal
    const muzzleMat = new THREE.MeshBasicMaterial({
      color: isTide ? 0x7dd3fc : 0xfef08a,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const muzzleOrb = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 16), muzzleMat);
    beamGroup.add(muzzleOrb);

    // 10 racing energy pulse rings streaking along the beam
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? (isTide ? 0xfbbf24 : 0xfef08a) : 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.16, 8, 24), rMat);
      rMesh.visible = false;
      beamGroup.add(rMesh);
      rings.push(rMesh);
    }

    scene.add(beamGroup);
    sealCutscene.beamGroup = beamGroup;
    sealCutscene.beamBodyGroup = beamBodyGroup;
    sealCutscene.beamCoreMat = core.mat;
    sealCutscene.beamMidMat = mid.mat;
    sealCutscene.beamOuterMat = outer.mat;
    sealCutscene.muzzleOrb = muzzleOrb;
    sealCutscene.muzzleOrbMat = muzzleMat;
    sealCutscene.beamRings = rings;

    // Pre-create dual shockwave rings at the targeted arena (hidden until impact)
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const impactRing = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 48), ringMat);
    impactRing.rotation.x = -Math.PI * 0.5;
    impactRing.position.set(arenaX, arenaBaseY + 6.5, arenaZ);
    impactRing.visible = false;
    scene.add(impactRing);
    sealCutscene.impactRing = impactRing;

    const haloMat = new THREE.MeshBasicMaterial({
      color: isTide ? 0x38bdf8 : 0xc084fc,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const impactHalo = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 48), haloMat);
    impactHalo.position.set(arenaX, arenaBaseY + 7.5, arenaZ);
    impactHalo.lookAt(sealCutscene.beamStart);
    impactHalo.visible = false;
    scene.add(impactHalo);
    sealCutscene.impactHalo = impactHalo;

    // Stage the newly awakened guardian facing the incoming beam / plaza
    if (isTide) {
      mizuchi.yaw = mizuchi.homeYaw;
      mizuchi.group.rotation.y = mizuchi.yaw;
    } else {
      vaelor.yaw = vaelor.homeYaw;
      vaelor.group.rotation.y = vaelor.yaw;
    }

    audio.setMusicTrack('explore');
    audio.playRestorationSwell();
    camera.fov = 50;
    camera.updateProjectionMatrix();
  }

  function spawnBarrierShatterShards(target: 'tide' | 'eclipse' = 'eclipse') {
    const isTide = target === 'tide';
    const cx = isTide ? WATER_ARENA.x : ECLIPSE_ARENA.x;
    const cy = (isTide ? WATER_ARENA.waterY : ECLIPSE_ARENA.floorY) + 1.2;
    const cz = isTide ? WATER_ARENA.z : ECLIPSE_ARENA.z;
    const rad = isTide ? WATER_ARENA.radius : ECLIPSE_ARENA.radius;

    for (let i = 0; i < 38; i++) {
      const azimuth = (i / 38) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const elev = 0.08 + Math.random() * 1.15;
      const rCos = Math.cos(elev);
      const nx = Math.cos(azimuth) * rCos;
      const ny = Math.sin(elev);
      const nz = Math.sin(azimuth) * rCos;

      const shardGeo = new THREE.OctahedronGeometry(0.95 + Math.random() * 0.85, 0);
      const col = isTide
        ? i % 5 === 0
          ? 0xfef08a
          : i % 2 === 0
            ? 0x38bdf8
            : 0x7dd3fc
        : i % 5 === 0
          ? 0xfef08a
          : i % 2 === 0
            ? 0xc084fc
            : 0xe879f9;
      const shardMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(shardGeo, shardMat);
      mesh.position.set(cx + nx * rad, cy + ny * rad * 0.88, cz + nz * rad);
      mesh.scale.set(1.5 + Math.random() * 1.2, 0.32 + Math.random() * 0.25, 1.8 + Math.random() * 1.4);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      scene.add(mesh);

      const speed = 15 + Math.random() * 19;
      sealCutscene.shards.push({
        mesh,
        vel: new THREE.Vector3(nx * speed, ny * speed * 0.85 + 7.5 + Math.random() * 6, nz * speed),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
        ),
        life: 0,
        maxLife: 2.2 + Math.random() * 0.9,
      });
    }
  }

  function finishSealShatterCutscene() {
    if (!sealCutscene.active) return;
    const isTide = sealCutscene.target === 'tide';
    sealCutscene.active = false;
    sealCutscene.pendingTarget = null;
    sealCutscene.pendingDelay = 0;

    // Guarantee barrier is removed even if player skipped early
    if (!sealCutscene.barrierShattered) {
      if (isTide) world.waterBarrierMesh.visible = false;
      else world.eclipseBarrierMesh.visible = false;
      audio.playSealShatter();
    }
    cleanupSealCutsceneVisuals();

    document.body.classList.remove('boss-cutscene-active');
    rpgDialogueBoxEl?.classList.remove('visible');
    document.getElementById('cutscene-skip-btn')?.classList.remove('visible');
    setGameplayUIVisible(true);

    camera.fov = CONFIG.BASE_FOV;
    camera.updateProjectionMatrix();
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
    audio.setMusicTrack('explore');

    showSealToast(
      isTide
        ? '✦ Chapter II Unlocked — Tide Seal broken! Face Mizuchi at Crystal Lake ✦'
        : '✦ Chapter III Unlocked — Eclipse Seal broken! Face Vaelor at Eclipse Peak ✦',
      4600,
    );
  }

  function updateSealShatterCutscene(dt: number, elapsed: number) {
    if (!sealCutscene.active) return;
    const isTide = sealCutscene.target === 'tide';
    const arenaX = isTide ? WATER_ARENA.x : ECLIPSE_ARENA.x;
    const arenaZ = isTide ? WATER_ARENA.z : ECLIPSE_ARENA.z;
    const arenaBaseY = isTide ? WATER_ARENA.waterY : ECLIPSE_ARENA.floorY;
    const homeYaw = isTide ? mizuchi.homeYaw : vaelor.homeYaw;
    const beats = isTide ? TIDE_SEAL_CUTSCENE_BEATS : SEAL_CUTSCENE_BEATS;

    sealCutscene.timer += dt;
    const t = sealCutscene.timer;
    const dur = sealCutscene.duration;

    const smooth = (x: number) => {
      const c = clamp(x, 0, 1);
      return c * c * (3 - 2 * c);
    };

    // Show & hide RPG dialogue overlay cleanly
    if (!sealCutscene.boxShown && t > 0.35) {
      sealCutscene.boxShown = true;
      rpgDialogueBoxEl?.classList.add('visible');
    }
    if (t > dur - 0.75) {
      rpgDialogueBoxEl?.classList.remove('visible');
    }

    // Drive typewriter RPG dialogue lines
    let beatIdx = beats.length - 1;
    for (let i = 0; i < beats.length; i++) {
      if (t >= beats[i].start && t < beats[i].end) {
        beatIdx = i;
        break;
      }
    }
    const beat = beats[beatIdx];
    const beatLocalT = Math.max(0, t - beat.start);
    const beatSpan = Math.max(0.1, beat.end - beat.start);
    const beatProgress = clamp(beatLocalT / beatSpan, 0, 1);

    if (sealCutscene.currentBeat !== beatIdx) {
      sealCutscene.currentBeat = beatIdx;
      sealCutscene.typedChars = 0;
      sealCutscene.lastTickChar = -1;
      if (rpgDialogueTextEl) rpgDialogueTextEl.textContent = '';
    }
    const targetChars = Math.min(beat.line.length, Math.floor(beatLocalT * 42));
    if (targetChars !== sealCutscene.typedChars) {
      sealCutscene.typedChars = targetChars;
      if (rpgDialogueTextEl) rpgDialogueTextEl.textContent = beat.line.slice(0, targetChars);
      const ch = beat.line[targetChars - 1];
      if (ch && ch !== ' ' && targetChars - sealCutscene.lastTickChar >= 3) {
        sealCutscene.lastTickChar = targetChars;
        audio.playDialogueTick();
      }
    }
    if (rpgDialogueFillEl) {
      rpgDialogueFillEl.style.transform = `scaleX(${beatProgress})`;
    }

    // Keep targeted guardian & ambient hero looking alive during cutscene
    if (isTide) {
      animateMizuchiAmbient(mizuchi, t >= 4.1 ? elapsed * 1.45 : elapsed);
    } else {
      animateVaelorAmbient(vaelor, elapsed, t >= 4.1 ? 0.5 : 0.15);
    }
    const monoPos = sealCutscene.beamStart;
    const endPos = sealCutscene.beamEnd;
    const beamDir = sealCutscene.beamDir;
    const beamRight = sealCutscene.beamRight;
    const beamLen = sealCutscene.beamLen;

    // Animate racing beam pulse rings & beam width/opacity across all shots
    const beamProgress = t < 2.2 ? 0 : smooth((t - 2.2) / 1.85);
    const beamFade = t < 5.3 ? 1.0 : clamp(1.0 - (t - 5.3) / 1.4, 0, 1);

    if (sealCutscene.muzzleOrb && sealCutscene.muzzleOrbMat) {
      if (t < 2.2) {
        const ch = smooth(t / 2.2);
        const s = 0.25 + ch * 1.35 + Math.sin(elapsed * 26) * 0.16 * ch;
        sealCutscene.muzzleOrb.scale.setScalar(s);
        sealCutscene.muzzleOrbMat.opacity = ch * 0.88;
      } else {
        const s = (1.65 + Math.sin(elapsed * 32) * 0.2) * beamFade;
        sealCutscene.muzzleOrb.scale.setScalar(Math.max(0.01, s));
        sealCutscene.muzzleOrbMat.opacity = 0.92 * beamFade;
      }
    }

    if (sealCutscene.beamBodyGroup && t >= 2.2) {
      sealCutscene.beamBodyGroup.visible = beamFade > 0.01;
      const pulse = 1.0 + Math.sin(elapsed * 36) * 0.14;
      const widthS = pulse * (0.35 + 0.65 * beamFade);
      sealCutscene.beamBodyGroup.scale.set(widthS, widthS, Math.max(0.01, beamProgress));
      if (sealCutscene.beamCoreMat) sealCutscene.beamCoreMat.opacity = 0.96 * beamFade;
      if (sealCutscene.beamMidMat) sealCutscene.beamMidMat.opacity = 0.72 * beamFade;
      if (sealCutscene.beamOuterMat) sealCutscene.beamOuterMat.opacity = 0.42 * beamFade;

      const activeLen = beamLen * beamProgress;
      for (let i = 0; i < sealCutscene.beamRings.length; i++) {
        const ring = sealCutscene.beamRings[i];
        const cycle = ((t - 2.2) * 1.45 + i / sealCutscene.beamRings.length) % 1;
        const zPos = cycle * activeLen;
        ring.visible = beamFade > 0.02 && activeLen > 4;
        ring.position.set(0, 0, zPos);
        const rs = (0.75 + Math.sin(cycle * Math.PI) * 0.65) * beamFade;
        ring.scale.setScalar(Math.max(0.05, rs));
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.85 * beamFade * Math.sin(cycle * Math.PI);
      }
    }

    // Update impact shockwaves & exploding 3D crystal shards after impact (t >= 4.1s)
    if (sealCutscene.barrierShattered) {
      const sinceHit = t - 4.1;
      if (sealCutscene.impactRing) {
        const rScale = 4.0 + sinceHit * 38.0;
        sealCutscene.impactRing.scale.setScalar(rScale);
        (sealCutscene.impactRing.material as THREE.MeshBasicMaterial).opacity = clamp(
          1.0 - sinceHit / 1.45,
          0,
          0.92,
        );
      }
      if (sealCutscene.impactHalo) {
        const hScale = 5.0 + sinceHit * 32.0;
        sealCutscene.impactHalo.scale.setScalar(hScale);
        (sealCutscene.impactHalo.material as THREE.MeshBasicMaterial).opacity = clamp(
          1.0 - sinceHit / 1.25,
          0,
          0.88,
        );
      }
      for (let i = sealCutscene.shards.length - 1; i >= 0; i--) {
        const s = sealCutscene.shards[i];
        s.life += dt;
        s.vel.y -= 13.5 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.rotVel.x * dt;
        s.mesh.rotation.y += s.rotVel.y * dt;
        s.mesh.rotation.z += s.rotVel.z * dt;
        const fade = clamp(1.0 - s.life / s.maxLife, 0, 1);
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.92;
        if (fade <= 0) {
          s.mesh.visible = false;
        }
      }
    }

    // --- 4-SHOT CAMERA CHOREOGRAPHY ---
    if (t < 2.2) {
      // Shot 1: Sweeping low-angle crane around the Central Monolith overcharging with Ember & Tide power
      const p = smooth(t / 2.2);
      camera.fov = lerp(50, 44, p);
      camera.updateProjectionMatrix();

      const ang = lerp(0.55, -0.85, p);
      const rad = lerp(14.5, 11.2, p);
      camera.position.set(Math.sin(ang) * rad, monoPos.y + lerp(1.2, 4.2, p), Math.cos(ang) * rad);
      _cutLook.set(0, monoPos.y + 0.5, 0);

      if (!sealCutscene.chargePulseDone && t > 0.95) {
        sealCutscene.chargePulseDone = true;
        audio.playBossWindup();
        vfx.triggerShake(0.18);
        vfx.spawnBurst(monoPos, 0xf43f5e, 16, 3.6);
        vfx.spawnBurst(monoPos, 0x38bdf8, 16, 3.6);
        vfx.spawnBurst(monoPos, 0xfde047, 18, 4.2);
      }
    } else if (t < 4.1) {
      // Shot 2: Monolith FIRES the colossal light beam! Dynamic aerial tracking shot racing alongside the beam tip!
      if (!sealCutscene.beamFired) {
        sealCutscene.beamFired = true;
        audio.playLaserHum();
        audio.playSkillWave();
        audio.playBossSlam();
        vfx.triggerShake(0.36);
        vfx.spawnBurst(monoPos, 0xfef08a, 28, 5.2);
        vfx.spawnBurst(monoPos, 0x7dd3fc, 22, 4.6);
      }

      const p = smooth((t - 2.2) / 1.9);
      camera.fov = lerp(46, 56, Math.sin(p * Math.PI));
      camera.updateProjectionMatrix();

      // Track the blazing front tip flying from Monolith across the valley to the Eclipse Dome
      const tipDist = beamLen * clamp(beamProgress, 0.05, 1.0);
      _cutLook.copy(monoPos).addScaledVector(beamDir, Math.min(beamLen, tipDist + 4.5));
      const camBack = Math.max(0, tipDist - 16.5);
      camera.position
        .copy(monoPos)
        .addScaledVector(beamDir, camBack)
        .addScaledVector(beamRight, lerp(11.5, 17.5, p));
      camera.position.y += lerp(6.8, 12.5, p);
    } else if (t < 6.7) {
      // Shot 3: Colossal Barrier Shatter explosion & majestic reveal of the unsealed guardian!
      if (!sealCutscene.barrierShattered) {
        sealCutscene.barrierShattered = true;
        if (isTide) world.waterBarrierMesh.visible = false;
        else world.eclipseBarrierMesh.visible = false;
        if (sealCutscene.impactRing) sealCutscene.impactRing.visible = true;
        if (sealCutscene.impactHalo) sealCutscene.impactHalo.visible = true;
        spawnBarrierShatterShards(sealCutscene.target);
        audio.playSealShatter();
        audio.playBossSlam();
        if (isTide) audio.playGeyserBlast();
        else audio.playBossRoar();
        vfx.triggerShake(0.6);
        vfx.spawnBurst(endPos, 0xfef08a, 34, 7.2);
        vfx.spawnBurst(endPos, isTide ? 0x38bdf8 : 0xc084fc, 38, 8.0);
        vfx.spawnBurst(endPos, 0x7dd3fc, 24, 6.4);
      }

      const p = smooth((t - 4.1) / 2.6);
      camera.fov = lerp(55, 48, p);
      camera.updateProjectionMatrix();

      const orbitAng = homeYaw + lerp(0.55, -0.78, p);
      const rad = lerp(38.0, 22.5, p);
      camera.position.set(
        arenaX + Math.sin(orbitAng) * rad,
        arenaBaseY + lerp(16.5, 8.8, p),
        arenaZ + Math.cos(orbitAng) * rad,
      );
      _cutLook.set(arenaX, arenaBaseY + lerp(7.2, isTide ? 3.8 : 4.4, p), arenaZ);

      // Dramatic wing-flare pose for Vaelor
      if (!isTide) {
        vaelor.leftArm.rotation.set(lerp(-0.45, 0.12, p), 0, lerp(0.55, 0.15, p));
        vaelor.rightArm.rotation.set(lerp(-0.45, 0.12, p), 0, lerp(-0.55, -0.15, p));
      }
    } else {
      // Shot 4: Smooth glide back to the player's live third-person camera
      const p = smooth((t - 6.7) / (dur - 6.7));
      camera.fov = lerp(48, CONFIG.BASE_FOV, p);
      camera.updateProjectionMatrix();

      const endOrbit = homeYaw - 0.78;
      _cutCamA.set(
        arenaX + Math.sin(endOrbit) * 22.5,
        arenaBaseY + 8.8,
        arenaZ + Math.cos(endOrbit) * 22.5,
      );

      _lookTarget.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
      const dirX = Math.cos(camState.pitch) * Math.sin(camState.yaw);
      const dirY = Math.sin(camState.pitch);
      const dirZ = Math.cos(camState.pitch) * Math.cos(camState.yaw);
      _cutCamB.set(
        _lookTarget.x + dirX * camState.currentDist,
        Math.max(getTerrainHeight(_lookTarget.x + dirX * camState.currentDist, _lookTarget.z + dirZ * camState.currentDist) + 0.55, _lookTarget.y + dirY * camState.currentDist),
        _lookTarget.z + dirZ * camState.currentDist,
      );

      camera.position.lerpVectors(_cutCamA, _cutCamB, p);
      _cutLook.set(arenaX, arenaBaseY + (isTide ? 3.8 : 4.4), arenaZ).lerp(_lookTarget, p);
    }

    if (vfx.cameraShake > 0.005) {
      camera.position.x += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.y += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.z += (Math.random() - 0.5) * vfx.cameraShake;
      vfx.cameraShake = Math.max(0, vfx.cameraShake - dt * 1.6);
    }
    camera.lookAt(_cutLook);

    if (t >= dur) {
      finishSealShatterCutscene();
    }
  }

  function updatePlayer(dt: number, elapsed: number) {
    if (player.dead) {
      player.deathTimer += dt;

      // Settle smoothly onto the ground if defeated mid-air or mid-stride
      const groundY = getWalkableHeight(player.pos.x, player.pos.z);
      const dampXZ = Math.exp(-7.5 * dt);
      player.vel.x *= dampXZ;
      player.vel.z *= dampXZ;
      player.pos.x += player.vel.x * dt;
      player.pos.z += player.vel.z * dt;
      if (player.pos.y > groundY + 0.01 || player.vel.y > 0) {
        player.vel.y -= CONFIG.GRAVITY * dt;
        player.pos.y += player.vel.y * dt;
        if (player.pos.y <= groundY) {
          player.pos.y = groundY;
          player.vel.y = 0;
          player.onGround = true;
        }
      } else {
        player.pos.y = groundY;
        player.vel.y = 0;
        player.onGround = true;
      }

      const rig = player.rig;
      playerAnimator.update(rig, {
        dt,
        elapsed,
        animTime: player.animTime,
        speedNorm: 0,
        isSprinting: false,
        onGround: player.onGround,
        velY: player.vel.y,
        dashTimer: 0,
        dashDuration: CONFIG.DASH_DURATION,
        landTimer: 0,
        landStrength: 0,
        attackTimer: 0,
        attackDuration: player.attackDuration,
        comboStep: 0,
        comboWindow: 0,
        attackKind: 'combo',
        inCombat: false,
        dead: true,
        deathTime: player.deathTimer,
      });

      rig.group.position.copy(player.pos);
      rig.group.rotation.y = player.yaw;

      const collapseSpread = clamp((player.deathTimer - 0.85) / 0.68, 0, 1);
      rig.contactShadow.position.set(player.pos.x, groundY + 0.05, player.pos.z);
      rig.contactShadow.scale.set(lerp(1.0, 1.48, collapseSpread), lerp(1.0, 1.16, collapseSpread), 1);
      (rig.contactShadow.material as THREE.MeshBasicMaterial).opacity = lerp(0.34, 0.24, collapseSpread);

      // Drifting fading Aether motes rising gently from fallen Kael
      if (player.deathTimer < 2.4) {
        player.deathWispTimer -= dt;
        if (player.deathWispTimer <= 0) {
          player.deathWispTimer = 0.24;
          _treeHitPos.set(
            player.pos.x + (Math.random() - 0.5) * 0.9,
            player.pos.y + 0.35 + Math.random() * 0.45,
            player.pos.z + (Math.random() - 0.5) * 0.9,
          );
          vfx.spawnBurst(_treeHitPos, Math.random() > 0.4 ? 0x93c5fd : 0xfda4af, 4, 0.85);
        }
      }

      // Reveal full-screen blurred defeat screen after collapse lands
      if (!player.deathOverlayShown && player.deathTimer >= 1.45) {
        player.deathOverlayShown = true;
        const subEl = document.getElementById('defeat-sub');
        if (subEl) {
          subEl.textContent = player.slainBy
            ? `Struck down by ${player.slainBy}`
            : 'Claimed by the Shattered Valley';
        }
        document.body.classList.add('player-defeat-blur');
        document.getElementById('defeat-overlay')?.classList.add('visible');
      }

      // Unlock respawn action shortly after text enters to prevent accidental combat-tap skips
      if (!player.deathButtonReady && player.deathTimer >= 2.05) {
        player.deathButtonReady = true;
        document.getElementById('defeat-overlay')?.classList.add('ready');
      }
      return;
    }

    if (player.iFrameTimer > 0) player.iFrameTimer = Math.max(0, player.iFrameTimer - dt);
    if (player.perfectDodgeWindow > 0) {
      player.perfectDodgeWindow = Math.max(0, player.perfectDodgeWindow - dt);
    }
    if (player.comboWindow > 0) player.comboWindow = Math.max(0, player.comboWindow - dt);

    if (
      !getActiveBoss() &&
      !samuraiGroup.isAnyAggro() &&
      !samuraiUltActive &&
      player.hp < player.maxHp
    ) {
      player.hp = Math.min(player.maxHp, player.hp + 4.5 * dt);
      updatePlayerHPUI();
    }

    if (player.skillCooldown > 0) {
      player.skillCooldown = Math.max(0, player.skillCooldown - dt);
      const maxCd = Math.max(0.5, liveStats.skillCooldown);
      if (skillCdEl) skillCdEl.style.transform = `scaleY(${clamp(player.skillCooldown / maxCd, 0, 1)})`;
      if (skillCdTextEl) {
        skillCdTextEl.textContent = player.skillCooldown > 0.05 ? String(Math.ceil(player.skillCooldown)) : '';
      }
    } else {
      if (skillCdEl) skillCdEl.style.transform = 'scaleY(0)';
      if (skillCdTextEl) skillCdTextEl.textContent = '';
    }

    if (input.attackQueued) {
      input.attackQueued = false;
      performPlayerAttack();
    }
    if (input.skillQueued) {
      input.skillQueued = false;
      performPlayerSkill();
    }

    if (player.landTimer > 0) player.landTimer = Math.max(0, player.landTimer - dt);

    let attackLungeSpeed = 0;
    if (player.attackTimer > 0) {
      player.attackTimer = Math.max(0, player.attackTimer - dt);
      const total = Math.max(0.01, player.attackDuration);
      const prog = clamp(1 - player.attackTimer / total, 0, 1);
      const isCounterSlash = player.counterAttackActive;

      // Sync exact blade-whip moment for audio, slash VFX, and hit detection!
      const vfxTrigger =
        player.attackKind === 'skill'
          ? 0.29
          : isCounterSlash
            ? 0.24
            : player.comboStep === 3
              ? 0.32
              : player.comboStep === 2
                ? 0.24
                : 0.25;

      // Smooth forward martial-arts footwork lunge during the strike phase (replaces instant teleport)
      if (prog >= 0.14 && prog <= 0.48) {
        attackLungeSpeed =
          player.attackKind === 'skill'
            ? 3.2
            : isCounterSlash
              ? 13.8
              : player.comboStep === 3
                ? 8.8
                : 5.4;
      }

      if (!player.attackVfxFired && prog >= vfxTrigger) {
        player.attackVfxFired = true;
        if (player.attackKind === 'skill') {
          audio.playSkillWave();
          vfx.triggerShake(0.22);
          vfx.spawnSlashArc(player.pos, player.yaw, 3.8, 0x38bdf8, 0, 0, 0.26, 1, 1.2);
          vfx.spawnSkillWave(player.pos, player.yaw);
          combatFX.triggerImpactPulse(0.45, player.pos, 0x38bdf8, true);
        } else if (isCounterSlash) {
          audio.playCounterSlash();
          vfx.triggerShake(0.24);
          combatFX.triggerCounterFlash(player.pos, player.yaw, player.rig.bodyGroup, true);
          // Twin crossed Golden-Cyan Aether Flash Counter crescent arcs!
          vfx.spawnSlashArc(player.pos, player.yaw, 4.1, 0xfde047, 0.22, 0.32, 0.3, 1, 1.28);
          vfx.spawnSlashArc(player.pos, player.yaw, 3.85, 0x38bdf8, -0.22, -0.32, 0.28, -1, 1.22);
          vfx.spawnBurst(
            new THREE.Vector3(
              player.pos.x + Math.sin(player.yaw) * 1.45,
              player.pos.y + 0.95,
              player.pos.z + Math.cos(player.yaw) * 1.45,
            ),
            0xfde047,
            16,
            2.3,
          );
        } else {
          const step = player.comboStep;
          audio.playSwordSwing(step);
          if (step === 1) {
            vfx.spawnSlashArc(player.pos, player.yaw, 2.55, 0x38bdf8, 0.14, 0.28, 0.22, 1, 1.18);
          } else if (step === 2) {
            vfx.spawnSlashArc(player.pos, player.yaw, 2.85, 0x7dd3fc, -0.14, -0.28, 0.24, -1, 1.18);
          } else {
            vfx.triggerShake(0.14);
            vfx.spawnSlashArc(player.pos, player.yaw, 3.65, 0xfde047, 0.04, 0.0, 0.28, 1, 1.22);
            vfx.spawnBurst(
              new THREE.Vector3(
                player.pos.x + Math.sin(player.yaw) * 1.15,
                player.pos.y + 0.55,
                player.pos.z + Math.cos(player.yaw) * 1.15,
              ),
              0x38bdf8,
              9,
              1.45,
            );
          }
        }
      }

      const active = getActiveBoss();
      if (
        player.attackKind === 'combo' &&
        !player.attackHitDone &&
        prog >= vfxTrigger &&
        prog <= 0.64
      ) {
        const range = isCounterSlash ? 5.5 : player.comboStep === 3 ? 4.6 : 3.9;
        const dmg = isCounterSlash
          ? Math.round(liveStats.comboDamages[2] * 1.45)
          : player.comboStep === 3
            ? liveStats.comboDamages[2]
            : player.comboStep === 2
              ? liveStats.comboDamages[1]
              : liveStats.comboDamages[0];
        if (active && Math.hypot(active.pos.x - player.pos.x, active.pos.z - player.pos.z) < range) {
          player.attackHitDone = true;
          damageBoss(active, dmg, isCounterSlash || player.comboStep === 3);
          if (isCounterSlash) {
            vfx.hitStopTimer = 0.06;
            vfx.triggerShake(0.28);
            combatFX.triggerImpactPulse(0.9, active.pos, 0xfde047, true);
          }
        } else {
          const samuraiHit = samuraiGroup.tryPlayerMeleeHit(
            player.pos,
            player.yaw,
            isCounterSlash ? 4.8 : player.comboStep === 3 ? 3.8 : 3.35,
            dmg,
            player.comboStep === 3,
            isCounterSlash,
          );
          if (samuraiHit.hitCount > 0) {
            player.attackHitDone = true;
          } else {
          // Check if Kael's sword swing struck a nearby tree trunk
          const fwdX = Math.sin(player.yaw);
          const fwdZ = Math.cos(player.yaw);
          const treeReach = player.comboStep === 3 ? 2.65 : 2.25;
          let hitTree = null as (typeof world.trees)[number] | null;
          let closestDist = Infinity;
          for (let i = 0; i < world.trees.length; i++) {
            const tr = world.trees[i];
            const dx = tr.x - player.pos.x;
            const dz = tr.z - player.pos.z;
            const dist = Math.hypot(dx, dz);
            if (dist <= tr.r + treeReach && dist < closestDist) {
              const inv = dist > 0.001 ? 1 / dist : 1;
              const dot = (dx * fwdX + dz * fwdZ) * inv;
              if (dot >= 0.12) {
                closestDist = dist;
                hitTree = tr;
              }
            }
          }
          if (hitTree) {
            player.attackHitDone = true;
            const isFinisher = player.comboStep === 3;
            audio.playTreeHit(isFinisher);
            world.triggerTreeHit(hitTree, fwdX, fwdZ);
            _treeHitPos.set(
              hitTree.x - fwdX * hitTree.r * 0.75,
              player.pos.y + 0.75,
              hitTree.z - fwdZ * hitTree.r * 0.75,
            );
            vfx.spawnTreeHitVfx(_treeHitPos, hitTree.blossom);
            vfx.triggerShake(isFinisher ? 0.08 : 0.045);
          }
          }
        }
      }
    }

    let mx = input.joyX;
    let my = input.joyY;
    if (input.keys['KeyW'] || input.keys['ArrowUp']) my -= 1;
    if (input.keys['KeyS'] || input.keys['ArrowDown']) my += 1;
    if (input.keys['KeyA'] || input.keys['ArrowLeft']) mx -= 1;
    if (input.keys['KeyD'] || input.keys['ArrowRight']) mx += 1;

    const mag = Math.hypot(mx, my);
    const sinY = Math.sin(camState.yaw);
    const cosY = Math.cos(camState.yaw);
    let worldDirX = Math.sin(player.yaw);
    let worldDirZ = Math.cos(player.yaw);
    if (mag > 0.06) {
      const nx = mx / mag;
      const ny = my / mag;
      worldDirX = nx * cosY + ny * sinY;
      worldDirZ = -nx * sinY + ny * cosY;
    }

    if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    if (dashCdEl) dashCdEl.style.transform = `scaleY(${player.dashCooldown / CONFIG.DASH_COOLDOWN})`;

    if (player.attackTimer <= 0 && player.counterAttackActive) {
      player.counterAttackActive = false;
    }

    if (input.dashQueued) {
      input.dashQueued = false;
      if (player.dashCooldown <= 0 && player.stamina >= CONFIG.STAMINA_DASH_COST - 2) {
        player.dashTimer = CONFIG.DASH_DURATION;
        player.dashCooldown = CONFIG.DASH_COOLDOWN;
        player.iFrameTimer = Math.max(player.iFrameTimer, CONFIG.IFRAME_DURATION);
        // Arm crisp 230ms Perfect Dodge reactive evasion window on fresh dash launch!
        player.perfectDodgeWindow = 0.23;
        player.stamina = Math.max(0, player.stamina - CONFIG.STAMINA_DASH_COST);
        player.staminaRegenDelay = CONFIG.STAMINA_REGEN_DELAY;
        if (player.stamina <= 0.5) player.staminaExhausted = true;
        player.dashDir.set(worldDirX, 0, worldDirZ).normalize();
        player.yaw = Math.atan2(player.dashDir.x, player.dashDir.z);
        audio.playDash();
        combatFX.triggerDash(player.pos, player.yaw, player.dashDir, player.rig.bodyGroup);
        vfx.spawnBurst(
          player.pos,
          isInWaterSanctum(player.pos.x, player.pos.z) ? 0x67e8f9 : 0x7dd3fc,
          12,
          1.8,
        );
        if (isInWaterSanctum(player.pos.x, player.pos.z)) {
          vfx.spawnWaterRipple(player.pos.x, WATER_ARENA.waterY, player.pos.z, 3.2);
        }
      }
    }

    // Track long-press hold time on Dash button:
    // Quick tap (< 0.19s) fires Dash on release; holding >= 0.19s enters Full-Speed Sprint directly (no Dash!)
    if (input.dashHeld) {
      input.dashHoldTime += dt;
      if (input.dashHoldTime >= DASH_LONG_PRESS_SEC) {
        input.dashSprintActive = true;
      }
    }

    const wantsFullSprint = input.dashHeld && input.dashSprintActive && mag > 0.08;
    if (!input.dashHeld || player.stamina >= 16) {
      player.staminaExhausted = false;
    }

    if (player.dashTimer > 0) {
      player.dashTimer = Math.max(0, player.dashTimer - dt);
      player.isSprinting = false;
    } else if (wantsFullSprint && !player.staminaExhausted && player.stamina > 0.5) {
      player.isSprinting = true;
      player.stamina = Math.max(0, player.stamina - CONFIG.STAMINA_SPRINT_DRAIN * dt);
      player.staminaRegenDelay = 0.24;
      if (player.stamina <= 0.5) {
        player.stamina = 0;
        player.staminaExhausted = true;
        player.isSprinting = false;
      }
    } else {
      player.isSprinting = false;
      if (player.staminaRegenDelay > 0) {
        player.staminaRegenDelay = Math.max(0, player.staminaRegenDelay - dt);
      } else {
        player.stamina = Math.min(player.maxStamina, player.stamina + CONFIG.STAMINA_REGEN_RATE * dt);
      }
    }

    btnDash.classList.toggle('sprinting', player.isSprinting && player.dashTimer <= 0);

    if (player.stamina < player.maxStamina - 0.5) {
      staminaContainerEl?.classList.add('visible');
      if (staminaFillEl) {
        staminaFillEl.style.width = `${clamp((player.stamina / player.maxStamina) * 100, 0, 100)}%`;
      }
    } else {
      staminaContainerEl?.classList.remove('visible');
    }

    let moveSpeed = 0;
    let moveX = 0;
    let moveZ = 0;
    if (player.dashTimer > 0) {
      // Realistic burst-to-brake dash velocity curve (explosive launch -> gliding bound -> grounded foot plant)
      const dashProg = clamp(1 - player.dashTimer / CONFIG.DASH_DURATION, 0, 1);
      const dashVelScale =
        dashProg < 0.45
          ? lerp(1.24, 1.02, dashProg / 0.45)
          : lerp(1.02, 0.56, (dashProg - 0.45) / 0.55);
      moveSpeed = CONFIG.DASH_SPEED * dashVelScale;
      moveX = player.dashDir.x * moveSpeed * dt;
      moveZ = player.dashDir.z * moveSpeed * dt;
    } else if (attackLungeSpeed > 0.01) {
      moveSpeed = attackLungeSpeed;
      moveX = Math.sin(player.yaw) * attackLungeSpeed * dt;
      moveZ = Math.cos(player.yaw) * attackLungeSpeed * dt;
    } else if (mag > 0.06 && player.attackTimer <= 0.14) {
      const clampedMag = Math.min(1, mag);
      if (player.isSprinting) {
        // Long-press Dash: full-speed sprint
        const sprintRamp = clamp((clampedMag - 0.08) / 0.35, 0, 1);
        moveSpeed = lerp(CONFIG.WALK_SPEED, CONFIG.SPRINT_SPEED, sprintRamp);
      } else if (clampedMag <= 0.52) {
        // Gentle / lower joystick deflection: calm normal walking speed (0 stamina cost)
        const walkT = clamp((clampedMag - 0.06) / 0.46, 0, 1);
        moveSpeed = lerp(1.9, CONFIG.NORMAL_WALK_SPEED, walkT);
      } else {
        // Full / forward joystick push: brisk medium combat run speed (0 stamina cost, regens stamina)
        const jogT = clamp((clampedMag - 0.52) / 0.48, 0, 1);
        moveSpeed = lerp(CONFIG.NORMAL_WALK_SPEED, CONFIG.WALK_SPEED, jogT);
      }
      moveX = worldDirX * moveSpeed * dt;
      moveZ = worldDirZ * moveSpeed * dt;
      const targetYaw = Math.atan2(worldDirX, worldDirZ);
      let diff = targetYaw - player.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      player.yaw += diff * Math.min(1, dt * 12);
    }

    if (moveSpeed > 0.01) {
      const nextX = player.pos.x + moveX;
      const nextZ = player.pos.z + moveZ;
      const nextBridge = getBridgeHeight(nextX, nextZ);
      const nextTerrain = getTerrainHeight(nextX, nextZ);
      if (
        nextBridge !== null ||
        isInWaterSanctum(nextX, nextZ) ||
        nextTerrain > CONFIG.LAKE_WATER_Y - 0.55
      ) {
        player.pos.x = clamp(nextX, -144, 144);
        player.pos.z = clamp(nextZ, -144, 144);
      }
    }

    for (let i = 0; i < world.colliders.length; i++) {
      const c = world.colliders[i];
      const dx = player.pos.x - c.x;
      const dz = player.pos.z - c.z;
      const minDist = CONFIG.PLAYER_RADIUS + c.r;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.00001) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        player.pos.x += (dx / dist) * push;
        player.pos.z += (dz / dist) * push;
      }
    }

    if (!storyState.tideSealBroken) {
      const wdx = player.pos.x - WATER_ARENA.x;
      const wdz = player.pos.z - WATER_ARENA.z;
      const wDist = Math.hypot(wdx, wdz);
      const wBarrierRad = WATER_ARENA.radius + 1.0;
      if (wDist < wBarrierRad && wDist > 0.001) {
        player.pos.x = WATER_ARENA.x + (wdx / wDist) * wBarrierRad;
        player.pos.z = WATER_ARENA.z + (wdz / wDist) * wBarrierRad;
        showSealToast('Tide Seal Active — Complete Chapter I (Defeat Kurogane) first', 2200);
      }
    }

    if (!storyState.sealBroken) {
      const edx = player.pos.x - ECLIPSE_ARENA.x;
      const edz = player.pos.z - ECLIPSE_ARENA.z;
      const eDist = Math.hypot(edx, edz);
      const barrierRad = ECLIPSE_ARENA.radius + 1.0;
      if (eDist < barrierRad && eDist > 0.001) {
        player.pos.x = ECLIPSE_ARENA.x + (edx / eDist) * barrierRad;
        player.pos.z = ECLIPSE_ARENA.z + (edz / eDist) * barrierRad;
        const defeatedCount = (storyState.shards.ember ? 1 : 0) + (storyState.shards.tide ? 1 : 0);
        showSealToast(`Eclipse Seal Active — Defeat Kurogane & Mizuchi (${defeatedCount}/2)`, 2200);
      }
    }

    // Live 5-minute arena respawn countdown when standing near a defeated boss's arena
    if (bossRespawnBannerEl) {
      const nearDeadKuro =
        kurogane.dead &&
        Math.hypot(player.pos.x - SHRINE_ARENA.x, player.pos.z - SHRINE_ARENA.z) < 20 &&
        player.pos.y > 9.0;
      const nearDeadMizu =
        mizuchi.dead &&
        Math.hypot(player.pos.x - WATER_ARENA.x, player.pos.z - WATER_ARENA.z) < 20;
      const nearDeadVaelor =
        vaelor.dead &&
        Math.hypot(player.pos.x - ECLIPSE_ARENA.x, player.pos.z - ECLIPSE_ARENA.z) < 24;

      let respawnText = '';
      if (storyState.endingMode === 'NONE') {
        const now = Date.now();
        if (nearDeadKuro && progression.bossRespawnAt.kurogane) {
          respawnText = `Kurogane respawns in ${formatCountdown(progression.bossRespawnAt.kurogane - now)}`;
        } else if (nearDeadMizu && progression.bossRespawnAt.mizuchi) {
          respawnText = `Mizuchi respawns in ${formatCountdown(progression.bossRespawnAt.mizuchi - now)}`;
        } else if (nearDeadVaelor && progression.bossRespawnAt.vaelor) {
          respawnText = `Vaelor respawns in ${formatCountdown(progression.bossRespawnAt.vaelor - now)}`;
        }
      }
      if (respawnText) {
        if (bossRespawnBannerEl.textContent !== respawnText) {
          bossRespawnBannerEl.textContent = respawnText;
        }
        bossRespawnBannerEl.classList.add('visible');
      } else {
        bossRespawnBannerEl.classList.remove('visible');
      }
    }

    const groundY = getWalkableHeight(player.pos.x, player.pos.z);
    if (player.onGround) {
      player.coyoteTimer = CONFIG.COYOTE_TIME;
      if (player.pos.y - groundY > 0.45) {
        player.onGround = false;
      } else {
        player.pos.y = groundY;
        player.vel.y = 0;
      }
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }

    if (input.jumpQueued) {
      input.jumpQueued = false;
      if (player.coyoteTimer > 0) {
        player.vel.y = CONFIG.JUMP_VELOCITY;
        player.onGround = false;
        player.coyoteTimer = 0;
        audio.playJump();
        vfx.spawnBurst(player.pos, 0xe2e8f0, 6, 1.1);
      }
    }

    if (!player.onGround) {
      player.vel.y = Math.max(-45, player.vel.y + CONFIG.GRAVITY * dt);
      player.pos.y += player.vel.y * dt;
      if (player.vel.y <= 0 && player.pos.y <= groundY) {
        const impact = player.vel.y;
        player.pos.y = groundY;
        player.vel.y = 0;
        player.onGround = true;
        if (impact < -4.5) {
          player.landTimer = 0.22;
          player.landStrength = clamp(-impact / 18.0, 0.35, 1.0);
        }
        if (impact < -8) {
          audio.playLand();
          vfx.spawnBurst(player.pos, 0xcbd5e1, 6, 1.2);
          if (isInWaterSanctum(player.pos.x, player.pos.z)) {
            vfx.spawnWaterRipple(player.pos.x, WATER_ARENA.waterY, player.pos.z, 2.8);
          }
        }
      }
    }

    // Articulated AAA Hero Animation (pelvis/torso separation, 3-phase swordplay, smooth damping)
    const locoSpeed = player.attackTimer > 0 ? 0 : moveSpeed;
    const speedNorm = clamp(locoSpeed / CONFIG.SPRINT_SPEED, 0, 1);
    // Snappy athletic stride cadence: calm walk (~6.4) -> brisk medium run (~11.0) -> rapid full sprint (~13.8)
    const strideFreq =
      speedNorm < 0.35
        ? lerp(3.4, 6.8, speedNorm / 0.35)
        : speedNorm < 0.72
          ? lerp(6.8, 11.2, (speedNorm - 0.35) / 0.37)
          : lerp(11.2, 13.8, (speedNorm - 0.72) / 0.28);
    player.animTime += dt * strideFreq;

    const rig = player.rig;
    playerAnimator.update(rig, {
      dt,
      elapsed,
      animTime: player.animTime,
      speedNorm,
      isSprinting: player.isSprinting,
      onGround: player.onGround,
      velY: player.vel.y,
      dashTimer: player.dashTimer,
      dashDuration: CONFIG.DASH_DURATION,
      landTimer: player.landTimer,
      landStrength: player.landStrength,
      attackTimer: player.attackTimer,
      attackDuration: player.attackDuration,
      comboStep: player.comboStep,
      comboWindow: player.comboWindow,
      attackKind: player.attackKind,
      inCombat: !!getActiveBoss() || samuraiGroup.isAnyAggro(),
    });

    if (player.onGround && speedNorm > 0.16 && player.dashTimer <= 0) {
      const stepCycle = Math.floor(player.animTime / Math.PI);
      if (stepCycle !== player.lastStepCycle) {
        player.lastStepCycle = stepCycle;
        const surf = getSurfaceType(player.pos.x, player.pos.z);
        audio.playFootstep(surf, player.isSprinting);
        if (surf === 'water') {
          vfx.spawnWaterRipple(player.pos.x, WATER_ARENA.waterY, player.pos.z, 1.8);
        }
      }
    }

    rig.group.position.copy(player.pos);
    rig.group.rotation.y = player.yaw;

    const h = Math.max(0, player.pos.y - groundY);
    const sc = clamp(1 - h * 0.09, 0.45, 1);
    rig.contactShadow.position.set(player.pos.x, groundY + 0.05, player.pos.z);
    rig.contactShadow.scale.setScalar(sc);
    (rig.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.34 * sc;
  }

  function resolveLockTarget(): { pos: THREE.Vector3; centerYOffset: number; lookYOffset: number } | null {
    const activeBoss = getActiveBoss();
    if (activeBoss) {
      return {
        pos: activeBoss.pos,
        centerYOffset: activeBoss.id === 'vaelor' ? 3.1 : activeBoss.id === 'mizuchi' ? 2.1 : 1.85,
        lookYOffset: activeBoss.id === 'vaelor' ? 3.0 : activeBoss.id === 'mizuchi' ? 2.0 : 1.75,
      };
    }
    if (!player.lockedOn) return null;
    let samuraiTarget = player.lockedSamuraiId
      ? samuraiGroup.getTargetById(player.lockedSamuraiId)
      : null;
    if (
      !samuraiTarget ||
      Math.hypot(samuraiTarget.pos.x - player.pos.x, samuraiTarget.pos.z - player.pos.z) > 26.0
    ) {
      samuraiTarget = samuraiGroup.getNearestTarget(player.pos, 22.0);
      player.lockedSamuraiId = samuraiTarget ? samuraiTarget.id : null;
    }
    if (!samuraiTarget) return null;
    return {
      pos: samuraiTarget.pos,
      centerYOffset: 1.45,
      lookYOffset: 1.38,
    };
  }

  function updateLockReticle() {
    const activeBoss = getActiveBoss();
    const hasSamuraiNearby = activeBoss === null && samuraiGroup.getNearestTarget(player.pos, 22.0) !== null;
    const canLock =
      (activeBoss !== null || hasSamuraiNearby) &&
      !player.dead &&
      !openingIntro.active &&
      !bossIntro.active &&
      !bossDeath.active &&
      !sealCutscene.active &&
      !vaelorUltCinematicActive &&
      !samuraiUltActive;

    if (!canLock) {
      player.lockedOn = false;
      player.lockedSamuraiId = null;
    }

    if (btnLock) {
      btnLock.classList.toggle('available', canLock);
      btnLock.classList.toggle('locked', canLock && player.lockedOn);
    }

    // Update Attack button Counter-Ready visual state (Perfect Dodge OR 3-Samurai Slow-Mo Counter!)
    const counterReady =
      ((player.counterWindow > 0 && !samuraiUltActive) || samuraiUltCounterReady) && !player.dead;
    btnAttack.classList.toggle('counter-ready', counterReady);
    btnAttack.classList.toggle('surge-ready', samuraiUltCounterReady && samuraiUltSurge);
    if (attackBtnTextEl) {
      const targetText = counterReady ? 'COUNTER' : 'ATTACK';
      if (attackBtnTextEl.textContent !== targetText) {
        attackBtnTextEl.textContent = targetText;
      }
    }
  }

  function updateCamera(dt: number) {
    const aspect = camera.aspect || 1;
    const portraitFovBoost = aspect < 1.2 ? clamp((1.2 - aspect) * 18, 0, 13) : 0;
    const moveFov =
      player.dashTimer > 0
        ? CONFIG.DASH_FOV
        : player.isSprinting
          ? CONFIG.SPRINT_FOV
          : CONFIG.BASE_FOV;
    const focusZoom = player.perfectDodgeSlowMo > 0 ? -4.2 : 0;
    const targetFov = moveFov + portraitFovBoost + focusZoom;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-12 * dt));
      camera.updateProjectionMatrix();
    }

    const activeBoss = getActiveBoss();
    const inBossCombat = activeBoss !== null;
    const lockTarget = resolveLockTarget();
    if (!lockTarget) {
      player.lockedOn = false;
      player.lockedSamuraiId = null;
    }

    const targetBonus = inBossCombat ? CONFIG.CAMERA_BOSS_DIST_BONUS : 0;
    camState.combatDistBonus = lerp(camState.combatDistBonus, targetBonus, 1 - Math.exp(-3.8 * dt));

    const manualCamActive = input.camTouchId !== null || mouseDragging;
    if (player.dead) {
      // Slow cinematic orbit & subtle aerial rise framing fallen Kael
      camState.yaw += dt * 0.24;
      camState.pitch = lerp(camState.pitch, 0.38, 1 - Math.exp(-1.6 * dt));
    } else if (player.lockedOn && lockTarget && !manualCamActive) {
      // Smooth AAA over-the-shoulder Lock-On tracking (keeps both Kael & target crisply framed)
      const toPX = player.pos.x - lockTarget.pos.x;
      const toPZ = player.pos.z - lockTarget.pos.z;
      const horizDist = Math.hypot(toPX, toPZ);
      if (horizDist > 0.65) {
        const desiredYaw = Math.atan2(toPX, toPZ) + 0.13;
        let yawDiff = desiredYaw - camState.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        camState.yaw += yawDiff * (1 - Math.exp(-6.8 * dt));

        const targetCenterY = lockTarget.pos.y + lockTarget.centerYOffset;
        const elevDiff = targetCenterY - (player.pos.y + CONFIG.CAMERA_LOOK_Y);
        const desiredPitch = clamp(
          0.23 - Math.atan2(elevDiff, Math.max(4.5, horizDist)) * 0.45,
          0.07,
          0.36,
        );
        camState.pitch = lerp(camState.pitch, desiredPitch, 1 - Math.exp(-5.4 * dt));
      }
    }

    const deathCollapseT = player.dead ? clamp(player.deathTimer / 1.5, 0, 1) : 0;
    const baseLookY =
      CONFIG.CAMERA_LOOK_Y + (camState.combatDistBonus / CONFIG.CAMERA_BOSS_DIST_BONUS) * 0.14;
    const lookY = player.dead ? lerp(baseLookY, 0.58, deathCollapseT) : baseLookY;
    _lookTarget.set(player.pos.x, player.pos.y + lookY, player.pos.z);

    if (player.lockedOn && lockTarget && !player.dead) {
      const targetLockY = lockTarget.pos.y + lockTarget.lookYOffset;
      const leadX = clamp((lockTarget.pos.x - player.pos.x) * 0.32, -3.8, 3.8);
      const leadZ = clamp((lockTarget.pos.z - player.pos.z) * 0.32, -3.8, 3.8);
      const leadY = clamp((targetLockY - (player.pos.y + lookY)) * 0.34, -0.75, 1.9);
      _lookTarget.x += leadX;
      _lookTarget.y += leadY;
      _lookTarget.z += leadZ;
    }

    camState.target.lerp(_lookTarget, 1 - Math.exp(-(player.dead ? 5.5 : 14) * dt));

    const dirX = Math.cos(camState.pitch) * Math.sin(camState.yaw);
    const dirY = Math.sin(camState.pitch);
    const dirZ = Math.cos(camState.pitch) * Math.cos(camState.yaw);

    const deathDistBonus = player.dead ? clamp(player.deathTimer / 1.7, 0, 1) * 1.85 : 0;
    const desiredDist = camState.distance + camState.combatDistBonus + deathDistBonus;
    let allowedDist = desiredDist;
    for (let s = 1; s <= 6; s++) {
      const testDist = (desiredDist * s) / 6;
      const tx = camState.target.x + dirX * testDist;
      const ty = camState.target.y + dirY * testDist;
      const tz = camState.target.z + dirZ * testDist;
      if (ty < getTerrainHeight(tx, tz) + 0.55) {
        allowedDist = Math.max(2.2, (desiredDist * (s - 0.5)) / 6);
        break;
      }
    }

    camState.currentDist = lerp(camState.currentDist, allowedDist, 1 - Math.exp(-12 * dt));

    let camX = camState.target.x + dirX * camState.currentDist;
    let camY = camState.target.y + dirY * camState.currentDist;
    let camZ = camState.target.z + dirZ * camState.currentDist;
    const floorY = getTerrainHeight(camX, camZ) + 0.45;
    if (camY < floorY) camY = floorY;

    if (vfx.cameraShake > 0.005) {
      camX += (Math.random() - 0.5) * vfx.cameraShake;
      camY += (Math.random() - 0.5) * vfx.cameraShake;
      camZ += (Math.random() - 0.5) * vfx.cameraShake;
      vfx.cameraShake = Math.max(0, vfx.cameraShake - dt * 1.8);
    }

    camera.position.set(camX, camY, camZ);
    const lookUpOffset = camState.pitch < 0 ? -camState.pitch * 3.2 : 0;
    camera.lookAt(camState.target.x, camState.target.y + lookUpOffset, camState.target.z);
  }

  // Floating 3D-projected Shield HP bar directly above Vaelor's Arcane Dome
  const shieldHudEl = document.getElementById('vaelor-shield-hud');
  const shieldStageEl = document.getElementById('vaelor-shield-stage');
  const shieldFillEl = document.getElementById('vaelor-shield-fill');
  const shieldHintEl = document.getElementById('vaelor-shield-hint');
  const shieldValueEl = document.getElementById('vaelor-shield-value');
  const _shieldProjVec = new THREE.Vector3();
  const _ultCamPos = new THREE.Vector3();
  const _ultCamLook = new THREE.Vector3();
  const _samuraiUltLookSmooth = new THREE.Vector3();
  let vaelorUltCinematicActive = false;
  let samuraiUltActive = false;
  let samuraiUltCounterReady = false;
  let samuraiUltSurge = false;
  let samuraiUltCamInitialized = false;

  function updateVaelorShieldHud() {
    if (!shieldHudEl) return;
    const show =
      vaelor.engaged &&
      !vaelor.dead &&
      vaelor.beamShield !== null &&
      vaelor.shieldMaxHp > 0 &&
      vaelor.state !== 'BEAM_ULTIMATE_CINEMATIC' &&
      !menuPaused &&
      !player.dead &&
      !bossIntro.active &&
      !bossDeath.active &&
      !openingIntro.active &&
      !sealCutscene.active;

    if (!show) {
      shieldHudEl.classList.remove('visible', 'critical');
      return;
    }

    camera.updateMatrixWorld();
    _shieldProjVec.set(vaelor.pos.x, vaelor.pos.y + 3.2, vaelor.pos.z).project(camera);
    if (_shieldProjVec.z > 1.0) {
      shieldHudEl.classList.remove('visible');
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const sx = clamp((_shieldProjVec.x * 0.5 + 0.5) * w, 124, Math.max(124, w - 124));
    const sy = clamp((-_shieldProjVec.y * 0.5 + 0.5) * h, 108, Math.max(108, h - 135));
    shieldHudEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;

    const pct = clamp((vaelor.shieldHp / vaelor.shieldMaxHp) * 100, 0, 100);
    if (shieldFillEl) shieldFillEl.style.width = `${pct.toFixed(1)}%`;
    if (shieldStageEl) {
      shieldStageEl.textContent =
        vaelor.shieldStage === 3
          ? 'STAGE III / III · FINAL'
          : vaelor.shieldStage === 2
            ? 'STAGE II / III · SKY BEAMS'
            : 'STAGE I / III';
    }
    if (shieldHintEl) {
      shieldHintEl.textContent = vaelor.shieldStage === 3 ? 'SHATTER NOW!' : 'BREAK SHIELD';
    }
    if (shieldValueEl) {
      shieldValueEl.textContent = `${Math.ceil(vaelor.shieldHp)} / ${vaelor.shieldMaxHp}`;
    }
    shieldHudEl.classList.add('visible');
    shieldHudEl.classList.toggle('critical', vaelor.shieldStage === 3 || pct < 35);
  }

  function updateVaelorUltimateCamera(dt: number) {
    const t = vaelor.ultCineTimer;
    let dx = vaelor.ultTargetPos.x - ECLIPSE_ARENA.x;
    let dz = vaelor.ultTargetPos.z - ECLIPSE_ARENA.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.25) {
      dx /= d;
      dz /= d;
    } else {
      dx = 0;
      dz = 1;
    }
    const sideX = -dz;
    const sideZ = dx;

    let targetFov = 55;
    if (t < 1.3) {
      // Beats 1 & 2 (0.0 -> 1.30s): Heroic 3/4 wide shot framing Vaelor's FULL body & arms below + the Elevated Energy Orb high above!
      const p = clamp(t / 1.3, 0, 1);
      const smooth = p * p * (3 - 2 * p);
      _ultCamPos.set(
        ECLIPSE_ARENA.x + dx * lerp(11.8, 10.2, smooth) + sideX * lerp(9.2, 11.8, smooth),
        ECLIPSE_ARENA.floorY + lerp(4.8, 6.2, smooth),
        ECLIPSE_ARENA.z + dz * lerp(11.8, 10.2, smooth) + sideZ * lerp(9.2, 11.8, smooth),
      );
      _ultCamLook.set(
        ECLIPSE_ARENA.x,
        ECLIPSE_ARENA.floorY + lerp(7.9, 8.7, smooth),
        ECLIPSE_ARENA.z,
      );
      targetFov = lerp(56, 53, smooth);
    } else if (t < 1.82) {
      // Beat 3 (1.30 -> 1.82s): Sweeping action track following the hurled Energy Orb plunging from high sky toward Kael!
      const flyT = clamp((t - 1.3) / 0.52, 0, 1);
      const midX = lerp(ECLIPSE_ARENA.x, vaelor.ultTargetPos.x, 0.5);
      const midZ = lerp(ECLIPSE_ARENA.z, vaelor.ultTargetPos.z, 0.5);
      _ultCamPos.set(
        midX + sideX * lerp(13.5, 15.8, flyT) + dx * lerp(5.5, 8.2, flyT),
        ECLIPSE_ARENA.floorY + lerp(7.2, 8.0, flyT),
        midZ + sideZ * lerp(13.5, 15.8, flyT) + dz * lerp(5.5, 8.2, flyT),
      );
      _ultCamLook.set(
        lerp(ECLIPSE_ARENA.x, vaelor.ultTargetPos.x, flyT * 0.88),
        lerp(ECLIPSE_ARENA.floorY + 10.2, vaelor.ultTargetPos.y + 1.2, flyT),
        lerp(ECLIPSE_ARENA.z, vaelor.ultTargetPos.z, flyT * 0.88),
      );
      targetFov = lerp(55, 60, flyT);
    } else {
      // Beat 4 (1.82 -> 3.55s): Wide elevated vista framing the colossal Full-Ring Cataclysm Blast engulfing Eclipse Peak
      const blastT = clamp((t - 1.82) / 1.73, 0, 1);
      const easeOut = 1 - Math.pow(1 - blastT, 2.5);
      _ultCamPos.set(
        ECLIPSE_ARENA.x + dx * lerp(17.0, 22.5, easeOut) + sideX * lerp(13.0, 10.0, easeOut),
        ECLIPSE_ARENA.floorY + lerp(9.2, 14.5, easeOut),
        ECLIPSE_ARENA.z + dz * lerp(17.0, 22.5, easeOut) + sideZ * lerp(13.0, 10.0, easeOut),
      );
      _ultCamLook.set(ECLIPSE_ARENA.x, ECLIPSE_ARENA.floorY + 2.6, ECLIPSE_ARENA.z);
      targetFov = lerp(63, 56, easeOut);
    }

    const aspect = camera.aspect || 1;
    const portraitFovBoost = aspect < 1.2 ? clamp((1.2 - aspect) * 18, 0, 13) : 0;
    camera.fov = lerp(camera.fov, targetFov + portraitFovBoost, 1 - Math.exp(-8 * dt));
    camera.updateProjectionMatrix();

    camera.position.lerp(_ultCamPos, 1 - Math.exp(-7.5 * dt));
    if (vfx.cameraShake > 0.005) {
      camera.position.x += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.y += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.z += (Math.random() - 0.5) * vfx.cameraShake;
      vfx.cameraShake = Math.max(0, vfx.cameraShake - dt * 1.45);
    }
    camera.lookAt(_ultCamLook);
  }

  function updateSamuraiUltCamera(dt: number, snap: SamuraiUltSnapshot) {
    const aspect = camera.aspect || 1;
    const portraitFovBoost = aspect < 1.2 ? clamp((1.2 - aspect) * 16, 0, 12) : 0;
    const targetFov = snap.camFov + portraitFovBoost;
    if (Math.abs(camera.fov - targetFov) > 0.04) {
      camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-9.5 * dt));
      camera.updateProjectionMatrix();
    }

    _ultCamPos.copy(snap.camPos);
    const camFloorY = getTerrainHeight(_ultCamPos.x, _ultCamPos.z) + 0.48;
    if (_ultCamPos.y < camFloorY) _ultCamPos.y = camFloorY;

    if (!samuraiUltCamInitialized) {
      samuraiUltCamInitialized = true;
      _samuraiUltLookSmooth.copy(snap.camLook);
    }

    // Crisp cinematic tracking: tighter during approach/angle cuts, velvety smooth during slow-mo
    const posRate = snap.counterWindowOpen ? 6.5 : 10.5;
    const lookRate = snap.counterWindowOpen ? 8.5 : 13.0;
    camera.position.lerp(_ultCamPos, 1 - Math.exp(-posRate * dt));
    _samuraiUltLookSmooth.lerp(snap.camLook, 1 - Math.exp(-lookRate * dt));

    if (vfx.cameraShake > 0.005) {
      camera.position.x += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.y += (Math.random() - 0.5) * vfx.cameraShake;
      camera.position.z += (Math.random() - 0.5) * vfx.cameraShake;
      vfx.cameraShake = Math.max(0, vfx.cameraShake - dt * 1.65);
    }
    camera.lookAt(_samuraiUltLookSmooth);
  }

  function updatePlayerDuringSamuraiUlt(dt: number, elapsed: number, snap: SamuraiUltSnapshot) {
    player.vel.set(0, 0, 0);
    player.dashTimer = 0;
    player.isSprinting = false;
    player.onGround = true;

    const groundY = getWalkableHeight(player.pos.x, player.pos.z);
    player.pos.y = lerp(player.pos.y, groundY, 1 - Math.exp(-16 * dt));

    let yawDiff = snap.desiredPlayerYaw - player.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    player.yaw += yawDiff * (1 - Math.exp(-14 * dt));

    if (player.attackTimer > 0) {
      player.attackTimer = Math.max(0, player.attackTimer - dt);
      if (player.attackTimer <= 0) {
        player.counterAttackActive = false;
      }
    }

    const rig = player.rig;
    playerAnimator.update(rig, {
      dt,
      elapsed,
      animTime: player.animTime,
      speedNorm: 0,
      isSprinting: false,
      onGround: true,
      velY: 0,
      dashTimer: 0,
      dashDuration: CONFIG.DASH_DURATION,
      landTimer: 0,
      landStrength: 0,
      attackTimer: player.attackTimer,
      attackDuration: player.attackDuration,
      comboStep: player.comboStep,
      comboWindow: 0.5,
      attackKind: player.attackKind,
      inCombat: true,
    });

    rig.group.position.copy(player.pos);
    rig.group.rotation.y = player.yaw;
    rig.contactShadow.position.set(player.pos.x, groundY + 0.05, player.pos.z);
    rig.contactShadow.scale.setScalar(1);
    (rig.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.34;
  }

  const arenaEngagementState = { kurogane: false, mizuchi: false, vaelor: false };

  function updateAtmosphereAndWorld(dt: number, elapsed: number) {
    // Advance natural Day -> Golden Sunset -> Starlit Night -> Dawn cycle
    worldTimeOfDay = (worldTimeOfDay + dt / DAY_CYCLE_DURATION_SEC) % 1;

    const smoothStep01 = (v: number) => {
      const c = clamp(v, 0, 1);
      return c * c * (3 - 2 * c);
    };

    // Determine exact blend between natural sky presets for worldTimeOfDay in [0, 1)
    let fromAtmo = ATMOSPHERE.day;
    let toAtmo = ATMOSPHERE.day;
    let phaseBlend = 0;
    let nightFactor = 0;

    if (worldTimeOfDay < 0.08) {
      // Dawn -> Day
      fromAtmo = ATMOSPHERE.dawn;
      toAtmo = ATMOSPHERE.day;
      phaseBlend = smoothStep01(worldTimeOfDay / 0.08);
      nightFactor = (1 - phaseBlend) * 0.25;
    } else if (worldTimeOfDay < 0.46) {
      // Crisp Full Daylight
      fromAtmo = ATMOSPHERE.day;
      toAtmo = ATMOSPHERE.day;
      phaseBlend = 0;
      nightFactor = 0;
    } else if (worldTimeOfDay < 0.58) {
      // Day -> Golden Sunset
      fromAtmo = ATMOSPHERE.day;
      toAtmo = ATMOSPHERE.sunset;
      phaseBlend = smoothStep01((worldTimeOfDay - 0.46) / 0.12);
      nightFactor = phaseBlend * 0.18;
    } else if (worldTimeOfDay < 0.68) {
      // Golden Sunset -> Starlit Night
      fromAtmo = ATMOSPHERE.sunset;
      toAtmo = ATMOSPHERE.night;
      phaseBlend = smoothStep01((worldTimeOfDay - 0.58) / 0.1);
      nightFactor = lerp(0.18, 1.0, phaseBlend);
    } else if (worldTimeOfDay < 0.88) {
      // Starlit Anime Night
      fromAtmo = ATMOSPHERE.night;
      toAtmo = ATMOSPHERE.night;
      phaseBlend = 0;
      nightFactor = 1.0;
    } else if (worldTimeOfDay < 0.96) {
      // Starlit Night -> Rosy Dawn
      fromAtmo = ATMOSPHERE.night;
      toAtmo = ATMOSPHERE.dawn;
      phaseBlend = smoothStep01((worldTimeOfDay - 0.88) / 0.08);
      nightFactor = lerp(1.0, 0.25, phaseBlend);
    } else {
      // Late Dawn -> Crisp Day
      fromAtmo = ATMOSPHERE.dawn;
      toAtmo = ATMOSPHERE.day;
      phaseBlend = smoothStep01((worldTimeOfDay - 0.96) / 0.04) * 0.5;
      nightFactor = 0.25 * (1 - phaseBlend);
    }

    const vaelorIntroEclipse = bossIntro.active && bossIntro.bossId === 'vaelor' ? 0.85 : 0;
    const vaelorDeathEclipse =
      bossDeath.active && bossDeath.bossId === 'vaelor' && bossDeath.timer < 3.9 ? 1 : 0;
    const vaelorUltEclipse =
      vaelor.engaged && !vaelor.dead
        ? vaelor.state === 'BEAM_ULTIMATE_CHARGE' || vaelor.state === 'BEAM_ULTIMATE_CINEMATIC'
          ? 1.0
          : vaelor.state === 'BEAM_SKY_BARRAGE'
            ? 0.65
            : 0
        : 0;
    const targetEclipse = Math.max(
      vaelor.engaged && vaelor.phase === 2 && !vaelor.dead ? 1 : 0,
      vaelorIntroEclipse,
      vaelorDeathEclipse,
      vaelorUltEclipse,
    );
    // Aurora sky only appears during the first-clear Restoration cinematic (never locks out Day/Night!)
    const targetAurora =
      storyState.endingMode === 'CUTSCENE' ||
      (!progression.storyCompleted && bossDeath.active && bossDeath.bossId === 'vaelor' && bossDeath.timer >= 3.9)
        ? 1
        : 0;

    eclipseAtmoBlend = lerp(eclipseAtmoBlend, targetEclipse, Math.min(1, dt * 1.8));
    auroraAtmoBlend = lerp(auroraAtmoBlend, targetAurora, Math.min(1, dt * 1.4));

    _baseZ.copy(fromAtmo.zenith).lerp(toAtmo.zenith, phaseBlend);
    _baseM.copy(fromAtmo.midSky).lerp(toAtmo.midSky, phaseBlend);
    _baseH.copy(fromAtmo.horizon).lerp(toAtmo.horizon, phaseBlend);
    _baseS.copy(fromAtmo.sunColor).lerp(toAtmo.sunColor, phaseBlend);
    _baseCL.copy(fromAtmo.cloudLit).lerp(toAtmo.cloudLit, phaseBlend);
    _baseCS.copy(fromAtmo.cloudShadow).lerp(toAtmo.cloudShadow, phaseBlend);
    _baseAS.copy(fromAtmo.antiSolar).lerp(toAtmo.antiSolar, phaseBlend);
    _baseF.copy(fromAtmo.fogColor).lerp(toAtmo.fogColor, phaseBlend);
    _baseHS.copy(fromAtmo.hemiSky).lerp(toAtmo.hemiSky, phaseBlend);
    _baseHG.copy(fromAtmo.hemiGround).lerp(toAtmo.hemiGround, phaseBlend);
    _baseDC.copy(fromAtmo.dirColor).lerp(toAtmo.dirColor, phaseBlend);
    _baseSD.copy(fromAtmo.sunDir).lerp(toAtmo.sunDir, phaseBlend);
    _baseMN.copy(fromAtmo.mtnNear).lerp(toAtmo.mtnNear, phaseBlend);
    _baseMF.copy(fromAtmo.mtnFar).lerp(toAtmo.mtnFar, phaseBlend);
    let dirInt = lerp(fromAtmo.dirIntensity, toAtmo.dirIntensity, phaseBlend);

    // Subtle continuous sun arc across full daylight so shadows & Mie glow sweep naturally
    if (worldTimeOfDay >= 0.08 && worldTimeOfDay < 0.46) {
      const arc = (worldTimeOfDay - 0.08) / 0.38;
      _baseSD.set(
        lerp(0.82, -0.78, arc),
        0.30 + Math.sin(arc * Math.PI) * 0.56,
        lerp(0.46, -0.48, arc),
      ).normalize();
    }

    if (eclipseAtmoBlend > 0.005) {
      _baseZ.lerp(ATMOSPHERE.eclipse.zenith, eclipseAtmoBlend);
      _baseM.lerp(ATMOSPHERE.eclipse.midSky, eclipseAtmoBlend);
      _baseH.lerp(ATMOSPHERE.eclipse.horizon, eclipseAtmoBlend);
      _baseS.lerp(ATMOSPHERE.eclipse.sunColor, eclipseAtmoBlend);
      _baseCL.lerp(ATMOSPHERE.eclipse.cloudLit, eclipseAtmoBlend);
      _baseCS.lerp(ATMOSPHERE.eclipse.cloudShadow, eclipseAtmoBlend);
      _baseAS.lerp(ATMOSPHERE.eclipse.antiSolar, eclipseAtmoBlend);
      _baseF.lerp(ATMOSPHERE.eclipse.fogColor, eclipseAtmoBlend);
      _baseHS.lerp(ATMOSPHERE.eclipse.hemiSky, eclipseAtmoBlend);
      _baseHG.lerp(ATMOSPHERE.eclipse.hemiGround, eclipseAtmoBlend);
      _baseDC.lerp(ATMOSPHERE.eclipse.dirColor, eclipseAtmoBlend);
      _baseMN.lerp(ATMOSPHERE.eclipse.mtnNear, eclipseAtmoBlend);
      _baseMF.lerp(ATMOSPHERE.eclipse.mtnFar, eclipseAtmoBlend);
      dirInt = lerp(dirInt, ATMOSPHERE.eclipse.dirIntensity, eclipseAtmoBlend);
    }
    if (auroraAtmoBlend > 0.005) {
      _baseZ.lerp(ATMOSPHERE.aurora.zenith, auroraAtmoBlend);
      _baseM.lerp(ATMOSPHERE.aurora.midSky, auroraAtmoBlend);
      _baseH.lerp(ATMOSPHERE.aurora.horizon, auroraAtmoBlend);
      _baseS.lerp(ATMOSPHERE.aurora.sunColor, auroraAtmoBlend);
      _baseCL.lerp(ATMOSPHERE.aurora.cloudLit, auroraAtmoBlend);
      _baseCS.lerp(ATMOSPHERE.aurora.cloudShadow, auroraAtmoBlend);
      _baseAS.lerp(ATMOSPHERE.aurora.antiSolar, auroraAtmoBlend);
      _baseF.lerp(ATMOSPHERE.aurora.fogColor, auroraAtmoBlend);
      _baseHS.lerp(ATMOSPHERE.aurora.hemiSky, auroraAtmoBlend);
      _baseHG.lerp(ATMOSPHERE.aurora.hemiGround, auroraAtmoBlend);
      _baseDC.lerp(ATMOSPHERE.aurora.dirColor, auroraAtmoBlend);
      _baseSD.lerp(ATMOSPHERE.aurora.sunDir, auroraAtmoBlend);
      _baseMN.lerp(ATMOSPHERE.aurora.mtnNear, auroraAtmoBlend);
      _baseMF.lerp(ATMOSPHERE.aurora.mtnFar, auroraAtmoBlend);
      dirInt = lerp(dirInt, ATMOSPHERE.aurora.dirIntensity, auroraAtmoBlend);
    }

    // Naturally reveal golden fireflies during dusk & starlit night (and during aurora restoration)
    world.goldenFireflies.visible = nightFactor > 0.25 || auroraAtmoBlend > 0.2;

    const effectiveNight = clamp(
      Math.max(nightFactor, eclipseAtmoBlend * 0.45) * (1 - auroraAtmoBlend),
      0,
      1,
    );
    _baseSD.normalize();
    // Peak twilight scattering during low-sun sunrise and sunset angles
    const sunElev = _baseSD.y;
    const twilightFactor = clamp((1 - smoothStep01((sunElev - 0.16) / 0.34)) * (1 - effectiveNight * 0.85), 0, 1);

    // Keep the sky dome centered on the camera so it feels truly infinite
    skySystem.mesh.position.copy(camera.position);
    skyMat.uniforms.uZenith.value.copy(_baseZ);
    skyMat.uniforms.uMidSky.value.copy(_baseM);
    skyMat.uniforms.uHorizon.value.copy(_baseH);
    skyMat.uniforms.uSunColor.value.copy(_baseS);
    skyMat.uniforms.uSunDir.value.copy(_baseSD);
    skyMat.uniforms.uCloudLit.value.copy(_baseCL);
    skyMat.uniforms.uCloudShadow.value.copy(_baseCS);
    skyMat.uniforms.uAntiSolarColor.value.copy(_baseAS);
    skyMat.uniforms.uTwilightFactor.value = twilightFactor;
    skyMat.uniforms.uNightFactor.value = effectiveNight;
    skyMat.uniforms.uEclipseFactor.value = eclipseAtmoBlend;
    skyMat.uniforms.uAuroraFactor.value = auroraAtmoBlend;
    skyMat.uniforms.uTime.value = elapsed;

    // Tint the 3D floating valley cloud puffs so they match sunrise, sunset, night & eclipse skies
    world.cloudMat.color.copy(_baseCL);
    world.cloudMat.opacity = lerp(lerp(0.46, 0.34, twilightFactor), 0.18, effectiveNight);

    // Gently lift exposure during golden hour & starlit night for rich Genshin-style vibrance
    renderer.toneMappingExposure = lerp(lerp(1.06, 1.15, twilightFactor), 1.10, effectiveNight);

    (scene.fog as THREE.FogExp2).color.copy(_baseF);
    hemiLight.color.copy(_baseHS);
    hemiLight.groundColor.copy(_baseHG);
    sunLight.color.copy(_baseDC);
    sunLight.intensity = dirInt;
    world.mountainMatNear.color.copy(_baseMN);
    world.mountainMatFar.color.copy(_baseMF);

    const sunDir = skyMat.uniforms.uSunDir.value;
    const snappedSunX = Math.round(player.pos.x / sunShadowTexel) * sunShadowTexel;
    const snappedSunY = Math.round(player.pos.y / sunShadowTexel) * sunShadowTexel;
    const snappedSunZ = Math.round(player.pos.z / sunShadowTexel) * sunShadowTexel;
    sunLight.position.set(
      snappedSunX + sunDir.x * 52,
      snappedSunY + sunDir.y * 52,
      snappedSunZ + sunDir.z * 52,
    );
    sunLight.target.position.set(snappedSunX, snappedSunY, snappedSunZ);

    // Position cool sky rim-light opposite the sun for anime rim highlights
    rimLight.color.copy(_baseHS);
    rimLight.position.set(
      player.pos.x - sunDir.x * 36,
      player.pos.y + 22,
      player.pos.z - sunDir.z * 36,
    );
    rimLight.target.position.copy(player.pos);

    // Sync animated water & vibrant grass shaders with live sky/sun uniforms
    world.lakeWaterMat.uniforms.uTime.value = elapsed;
    world.lakeWaterMat.uniforms.uSkyColor.value.copy(_baseH);
    world.lakeWaterMat.uniforms.uSunColor.value.copy(_baseS);
    world.lakeWaterMat.uniforms.uSunDir.value.copy(sunDir);

    world.sanctumWaterMat.uniforms.uTime.value = elapsed;
    world.sanctumWaterMat.uniforms.uSkyColor.value.copy(_baseH);
    world.sanctumWaterMat.uniforms.uSunColor.value.copy(_baseS);
    world.sanctumWaterMat.uniforms.uSunDir.value.copy(sunDir);

    world.grassMat.uniforms.uTime.value = elapsed;
    world.grassMat.uniforms.uSunColor.value.copy(_baseS);

    const sealOvercharge = sealCutscene.active && sealCutscene.timer < 5.6;
    const reclaimedCount =
      (storyState.shards.ember ? 1 : 0) +
      (storyState.shards.tide ? 1 : 0) +
      (storyState.shards.eclipse ? 1 : 0);

    // Upgraded Multi-Tiered Floating Celestial Monolith & 3 Gyroscopic Rune Rings
    world.monolithGroup.position.y = getTerrainHeight(0, 0) + 4.4 + Math.sin(elapsed * 2.0) * 0.28;
    world.monolithGroup.rotation.y =
      elapsed * (sealOvercharge ? 3.2 : storyState.worldRestored ? 0.95 : 0.42);

    world.monolithRings[0].rotation.z = elapsed * (sealOvercharge ? 4.4 : 0.95);
    world.monolithRings[1].rotation.x = elapsed * (sealOvercharge ? 3.6 : 0.72);
    world.monolithRings[1].rotation.y = elapsed * (sealOvercharge ? 1.8 : 0.35);
    if (world.monolithRings[2]) {
      world.monolithRings[2].rotation.z = -elapsed * (sealOvercharge ? 3.1 : 0.58);
      world.monolithRings[2].rotation.x = -0.58 + Math.sin(elapsed * 0.65) * 0.24;
    }

    // 4 Floating Buttress Prisms gently counter-bob around the central spire
    for (let i = 0; i < world.monolithButtresses.length; i++) {
      const bp = world.monolithButtresses[i];
      bp.position.y =
        (bp.userData.baseY as number) +
        Math.sin(elapsed * (sealOvercharge ? 7.5 : 2.4) + i * Math.PI * 0.5) * 0.26;
    }

    // Pulsing Inner Starlight Core
    const corePulse = 1.0 + Math.sin(elapsed * (sealOvercharge ? 18 : 3.6)) * 0.14;
    world.monolithInnerCore.scale.set(0.7 * corePulse, 1.85 * corePulse, 0.7 * corePulse);
    (world.monolithInnerCore.material as THREE.MeshBasicMaterial).color.setHex(
      sealOvercharge || storyState.worldRestored ? 0xfef08a : 0xe0f2fe,
    );

    const shardKeys = SHARD_KEYS;
    for (let si = 0; si < shardKeys.length; si++) {
      const k = shardKeys[si];
      const sm = world.monolithShardMeshes[k];
      const a = sm.userData.baseAngle + elapsed * (sealOvercharge ? 5.2 : 1.35);
      const orbitR = sealOvercharge ? 2.0 : 2.55;
      sm.position.set(Math.cos(a) * orbitR, Math.sin(elapsed * 2.2 + a) * 0.45, Math.sin(a) * orbitR);
      sm.rotation.y = elapsed * 2.5;
      const mat = sm.material as THREE.MeshBasicMaterial;
      if (storyState.shards[k]) {
        mat.color.setHex(sm.userData.litColor);
        mat.opacity = 1.0;
      } else {
        mat.color.setHex(0x475569);
        mat.opacity = 0.35;
      }
    }

    const crystalMat = world.monolithCrystalMesh.material as THREE.MeshPhysicalMaterial;
    if (sealOvercharge) {
      crystalMat.color.setHex(0xfef08a);
      crystalMat.emissive.setHex(0xfde047);
      crystalMat.emissiveIntensity = 1.35;
    } else if (storyState.worldRestored) {
      crystalMat.color.setHex(0xfef08a);
      crystalMat.emissive.setHex(0xf59e0b);
      crystalMat.emissiveIntensity = 1.05;
    } else {
      crystalMat.color.setHex(0x38bdf8);
      crystalMat.emissive.setHex(0x0284c7);
      crystalMat.emissiveIntensity = 0.72 + reclaimedCount * 0.16;
    }

    // Dynamic Skyward Aether Beacon scaling with reclaimed shards
    const beaconMat = world.monolithBeacon.material as THREE.MeshBasicMaterial;
    const beaconTargetOp = sealOvercharge
      ? 0.58
      : storyState.worldRestored
        ? 0.48
        : 0.1 + reclaimedCount * 0.12;
    beaconMat.opacity = beaconTargetOp + Math.sin(elapsed * 3.0) * 0.03;
    beaconMat.color.setHex(
      sealOvercharge || storyState.worldRestored ? 0xfef08a : reclaimedCount >= 2 ? 0xbae6fd : 0x7dd3fc,
    );

    // Animate Solace Haven Village, Scenic Valley Landmarks, Waterfall Sanctuary & Boss Fight Arenas
    world.village.update(dt, elapsed, player.pos);
    world.updateLandmarks(dt, elapsed);
    world.updateWaterfall(dt, elapsed, player.pos, _baseH, _baseS, sunDir);
    arenaEngagementState.kurogane = kurogane.engaged;
    arenaEngagementState.mizuchi = mizuchi.engaged;
    arenaEngagementState.vaelor = vaelor.engaged;
    world.updateBossArenas(dt, elapsed, arenaEngagementState);
    world.updateWildlife(dt, elapsed, player.pos, nightFactor);
    audio.updateNightAmbience(nightFactor);

    world.shrineRuneRing.rotation.y = elapsed * (kurogane.engaged ? 0.55 : 0.12);
    world.waterRuneRing.rotation.y = -elapsed * (mizuchi.engaged ? 0.65 : 0.14);
    world.eclipseRuneRing.rotation.y = elapsed * (vaelor.engaged ? 0.7 : 0.15);

    if (world.waterBarrierMesh.visible) {
      const tideTargeted = sealCutscene.active && sealCutscene.target === 'tide';
      world.waterBarrierMesh.rotation.y = elapsed * (tideTargeted ? 1.45 : 0.22);
      const wMat = world.waterBarrierMesh.material as THREE.MeshBasicMaterial;
      if (tideTargeted && sealCutscene.timer > 3.45) {
        wMat.color.setHex(Math.sin(elapsed * 45) > 0 ? 0xfef08a : 0x38bdf8);
        wMat.opacity = 0.56 + Math.sin(elapsed * 42) * 0.18;
      } else {
        wMat.color.setHex(0x38bdf8);
        wMat.opacity = 0.34 + Math.sin(elapsed * 2.4) * 0.08;
      }
    }

    if (world.eclipseBarrierMesh.visible) {
      const eclipseTargeted = sealCutscene.active && sealCutscene.target === 'eclipse';
      world.eclipseBarrierMesh.rotation.y = elapsed * (eclipseTargeted ? 1.4 : 0.25);
      const bMat = world.eclipseBarrierMesh.material as THREE.MeshBasicMaterial;
      if (eclipseTargeted && sealCutscene.timer > 3.45) {
        bMat.color.setHex(Math.sin(elapsed * 45) > 0 ? 0xfef08a : 0xe879f9);
        bMat.opacity = 0.42 + Math.sin(elapsed * 42) * 0.16;
      } else {
        bMat.color.setHex(0xc084fc);
        bMat.opacity = 0.2 + Math.sin(elapsed * 2.6) * 0.06;
      }
    }

    // Gentle drift for Sakura Petals (only upload GPU buffer when player is near Ember Shrine)
    if (Math.hypot(player.pos.x - SHRINE_ARENA.x, player.pos.z - SHRINE_ARENA.z) < 76) {
      const pAttr = world.sakuraPetals.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pAttr.count; i++) {
        let y = pAttr.getY(i) - dt * 1.1;
        let x = pAttr.getX(i) + Math.sin(elapsed * 1.4 + i) * dt * 0.6;
        if (y < SHRINE_ARENA.plateauY + 0.3) {
          y = SHRINE_ARENA.plateauY + 14.5;
          x = SHRINE_ARENA.x + ((i * 7.3) % 40) - 20;
        }
        pAttr.setXY(i, x, y);
      }
      pAttr.needsUpdate = true;
    }

    // Falling Monsoon Rain during Mizuchi Phase 2 (distance-gated to Water Sanctum)
    if (
      world.monsoonRain.visible &&
      Math.hypot(player.pos.x - WATER_ARENA.x, player.pos.z - WATER_ARENA.z) < 82
    ) {
      const rAttr = world.monsoonRain.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < rAttr.count; i++) {
        let y = rAttr.getY(i) - dt * 16.0;
        if (y < WATER_ARENA.waterY) y = WATER_ARENA.waterY + 18.0;
        rAttr.setY(i, y);
      }
      rAttr.needsUpdate = true;
    }

    if (world.goldenFireflies.visible) {
      const pos = world.goldenFireflies.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * 0.75;
        if (y > 24) y = 1.5;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }

    for (let i = 0; i < world.clouds.length; i++) {
      world.clouds[i].position.x += world.clouds[i].userData.speed * dt;
      if (world.clouds[i].position.x > 205) world.clouds[i].position.x = -205;
    }

    world.ambientParticles.position.x = Math.sin(elapsed * 0.25) * 4.0;
    world.ambientParticles.position.y = Math.sin(elapsed * 0.6) * 0.8;
  }

  // Restore persisted boss respawn cooldowns on load
  const bootNow = Date.now();
  const bossPairs: { id: BossId; boss: BaseBoss }[] = [
    { id: 'kurogane', boss: kurogane },
    { id: 'mizuchi', boss: mizuchi },
    { id: 'vaelor', boss: vaelor },
  ];
  for (const entry of bossPairs) {
    const respawnAt = progression.bossRespawnAt[entry.id];
    if (respawnAt !== null && respawnAt > bootNow) {
      entry.boss.dead = true;
      entry.boss.hp = 0;
      entry.boss.engaged = false;
      entry.boss.group.visible = false;
    } else if (respawnAt !== null && respawnAt <= bootNow) {
      progression.bossRespawnAt[entry.id] = null;
    }
  }

  // Initial UI & Launch Opening Awakening Cutscene (only on first run!)
  updatePlayerHPUI();
  updateShardHUD();
  updateGoldHUD();
  if (progression.introSeen) {
    setGameplayUIVisible(true);
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
  } else {
    startOpeningIntro();
  }

  report(92, 'Compiling shaders & shadows…');
  await yieldLoadingFrame();
  if (cancelled()) {
    disposed = true;
    viewportSyncTimers.forEach((id) => window.clearTimeout(id));
    viewportSyncTimers.length = 0;
    canvasResizeObserver?.disconnect();
    cleanups.forEach((fn) => fn());
    samuraiGroup.abortUlt();
    vfx.dispose();
    audio.dispose();
    toonGradientMap.dispose();
    renderer.dispose();
    return null;
  }

  if (!isSoftwareGl) {
    prewarmBossAttackShaders(renderer, scene, camera);
  }

  // =========================================================================
  // 6. MAIN LOOP WITH SOFTWARE-WEBGL PACING SUPPORT
  // =========================================================================
  let frameId = 0;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function scheduleNext() {
    if (disposed) return;
    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);
  }

  const onProjectileHit = (pr: { mesh: THREE.Mesh; hitBoss: boolean }) => {
    const active = getActiveBoss();
    if (!pr.hitBoss && active) {
      const hitRadius = active.id === 'vaelor' && vaelor.beamShield ? 3.65 : 2.9;
      if (Math.hypot(pr.mesh.position.x - active.pos.x, pr.mesh.position.z - active.pos.z) < hitRadius) {
        pr.hitBoss = true;
        damageBoss(active, liveStats.skillDamage, true, true);
      }
    }
    // Skill wave also pierces and damages any Samurai in its path (per-samurai hit cooldown)
    samuraiGroup.trySkillWaveHit(pr.mesh.position, liveStats.skillDamage);
  };

  function tick() {
    if (disposed) return;
    const rawDt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    if (menuPaused) {
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    if (vfx.hitStopTimer > 0) {
      vfx.hitStopTimer -= rawDt;
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    if (storyState.endingMode === 'SLOWMO') {
      storyState.endingTimer -= rawDt;
      const slowDt = rawDt * 0.22;
      vfx.update(slowDt, onProjectileHit);
      updateCamera(slowDt);
      updateAtmosphereAndWorld(slowDt, elapsed);
      if (storyState.endingTimer <= 0) {
        storyState.endingMode = 'CUTSCENE';
        storyState.endingTimer = 6.5;
        storyState.cutsceneStartCam.copy(camera.position);
        const py = getTerrainHeight(0, 7.5);
        player.pos.set(0, py, 7.5);
        player.yaw = Math.PI;
        player.rig.group.position.copy(player.pos);
        player.rig.group.rotation.y = player.yaw;
        audio.playRestorationSwell();
        audio.setMusicTrack('ending');
      }
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    if (storyState.endingMode === 'CUTSCENE') {
      storyState.endingTimer -= rawDt;
      const progress = clamp(1.0 - storyState.endingTimer / 6.5, 0, 1);
      const smoothP = progress * progress * (3 - 2 * progress);

      _endCamPos.set(0, getTerrainHeight(0, 0) + 8.2, 20.5);
      camera.position.lerpVectors(storyState.cutsceneStartCam, _endCamPos, smoothP);
      camera.position.y += Math.sin(smoothP * Math.PI) * 26.0;
      camera.lookAt(0, getTerrainHeight(0, 0) + 4.4, 0);

      if (progress > 0.55 && !storyState.worldRestored) {
        storyState.worldRestored = true;
        world.goldenFireflies.visible = true;
        vfx.spawnBurst(new THREE.Vector3(0, getTerrainHeight(0, 0) + 4.4, 0), 0xfef08a, 40, 5.5);
      }

      vfx.update(rawDt, onProjectileHit);
      updateAtmosphereAndWorld(rawDt, elapsed);
      if (storyState.endingTimer <= 0) finishFirstStoryCompletion();
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    // Periodic 5-minute boss respawn checker & background auto-save
    respawnCheckTimer += rawDt;
    if (
      respawnCheckTimer >= 0.75 &&
      !openingIntro.active &&
      !bossIntro.active &&
      !bossDeath.active &&
      !sealCutscene.active
    ) {
      respawnCheckTimer = 0;
      checkBossRespawns();
    }

    autoSaveTimer += rawDt;
    if (autoSaveTimer >= 15.0) {
      autoSaveTimer = 0;
      persistProgress(false);
    }

    if (openingIntro.active) {
      updateOpeningIntro(rawDt, elapsed);
      vfx.update(rawDt, onProjectileHit);
      updateAtmosphereAndWorld(rawDt, elapsed);
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    if (bossDeath.active) {
      updateBossDeathCutscene(rawDt, elapsed);
      vfx.update(rawDt, onProjectileHit);
      updateAtmosphereAndWorld(rawDt, elapsed);
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    if (sealCutscene.active) {
      updateSealShatterCutscene(rawDt, elapsed);
      vfx.update(rawDt, onProjectileHit);
      updateAtmosphereAndWorld(rawDt, elapsed);
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    if (bossIntro.active) {
      updateBossIntro(rawDt, elapsed);
      vfx.update(rawDt, onProjectileHit);
      updateAtmosphereAndWorld(rawDt, elapsed);
      renderer.render(scene, camera);
      scheduleNext();
      return;
    }

    if (sealCutscene.pendingDelay > 0) {
      sealCutscene.pendingDelay -= rawDt;
      if (sealCutscene.pendingDelay <= 0) {
        startSealShatterCutscene(sealCutscene.pendingTarget ?? 'eclipse');
        updateSealShatterCutscene(rawDt, elapsed);
        vfx.update(rawDt, onProjectileHit);
        updateAtmosphereAndWorld(rawDt, elapsed);
        renderer.render(scene, camera);
        scheduleNext();
        return;
      }
    }

    const bossCtx = getBossContext();
    const inVaelorUltBefore =
      vaelor.engaged && !vaelor.dead && vaelor.state === 'BEAM_ULTIMATE_CINEMATIC' && !player.dead;

    // Real-time Perfect Dodge cooldowns, counter window & smooth dual-speed anime slow-motion!
    if (player.perfectDodgeCooldown > 0) {
      player.perfectDodgeCooldown = Math.max(0, player.perfectDodgeCooldown - rawDt);
    }
    if (player.counterWindow > 0) {
      player.counterWindow = Math.max(0, player.counterWindow - rawDt);
    }
    if (player.perfectDodgeFlashTimer > 0) {
      player.perfectDodgeFlashTimer = Math.max(0, player.perfectDodgeFlashTimer - rawDt);
      if (player.perfectDodgeFlashTimer <= 0) {
        perfectDodgeFlashEl?.classList.remove('visible');
      }
    }

    let combatWorldDt = rawDt;
    let combatPlayerDt = rawDt;
    if (player.perfectDodgeSlowMo > 0 && !player.dead && !inVaelorUltBefore) {
      player.perfectDodgeSlowMo = Math.max(0, player.perfectDodgeSlowMo - rawDt);
      const slowBlend = clamp(player.perfectDodgeSlowMo / 0.25, 0, 1);
      // Boss & projectiles slow to 0.24x while Kael remains nimble at 0.78x for crisp counter-play
      combatWorldDt = rawDt * lerp(1.0, 0.24, slowBlend);
      combatPlayerDt = rawDt * lerp(1.0, 0.78, slowBlend);
      audio.setSlowMoFilter(slowBlend);
      if (player.perfectDodgeSlowMo <= 0) {
        perfectDodgeVignetteEl?.classList.remove('active');
        audio.setSlowMoFilter(0);
      }
    } else if (player.perfectDodgeSlowMo > 0) {
      player.perfectDodgeSlowMo = 0;
      audio.setSlowMoFilter(0);
      perfectDodgeVignetteEl?.classList.remove('active');
    }

    const inSamuraiUltBefore = samuraiGroup.isUltActive() && !player.dead;

    if (!inVaelorUltBefore && !inSamuraiUltBefore) {
      updatePlayer(combatPlayerDt, elapsed);
    }
    updateVillageInteractions(rawDt);
    updateKurogane(kurogane, combatWorldDt, elapsed, bossCtx);
    updateMizuchi(mizuchi, combatWorldDt, elapsed, bossCtx);
    updateVaelor(vaelor, combatWorldDt, elapsed, bossCtx);
    _samuraiPlayerSignals.isAttacking = player.attackTimer > 0;
    _samuraiPlayerSignals.isSkill = player.attackKind === 'skill';
    _samuraiPlayerSignals.yaw = player.yaw;
    _samuraiPlayerSignals.canTriggerSquadUlt =
      getActiveBoss() === null &&
      !openingIntro.active &&
      !bossIntro.active &&
      !bossDeath.active &&
      !sealCutscene.active &&
      !vaelorUltCinematicActive &&
      !npcDialogue.active &&
      !player.dead;

    const samuraiUltSnap = samuraiGroup.update(
      rawDt,
      combatWorldDt,
      elapsed,
      camera,
      player.pos,
      player.dead,
      world.colliders,
      _samuraiPlayerSignals,
    );

    const inSamuraiUlt = samuraiUltSnap.active && !player.dead;
    if (inSamuraiUlt && !samuraiUltActive) {
      samuraiUltActive = true;
      samuraiUltCamInitialized = false;
      document.body.classList.add('samurai-ult-active');
      player.lockedOn = false;
      player.lockedSamuraiId = null;
      input.jumpQueued = false;
      input.dashQueued = false;
      input.dashHeld = false;
      input.attackQueued = false;
      input.skillQueued = false;
      resetJoystick();
    } else if (!inSamuraiUlt && samuraiUltActive) {
      samuraiUltActive = false;
      samuraiUltCounterReady = false;
      samuraiUltSurge = false;
      samuraiUltCamInitialized = false;
      document.body.classList.remove('samurai-ult-active');
      samuraiUltPromptEl?.classList.remove('visible', 'surge');
      if (player.perfectDodgeSlowMo <= 0) {
        perfectDodgeVignetteEl?.classList.remove('active');
      }
      // Smoothly re-align follow camera behind Kael after the cinematic finishes
      camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);
    }

    if (inSamuraiUlt) {
      samuraiUltCounterReady = samuraiUltSnap.counterWindowOpen;
      samuraiUltSurge = samuraiUltSnap.confidenceSurge;
      updatePlayerDuringSamuraiUlt(rawDt, elapsed, samuraiUltSnap);

      if (samuraiUltPromptEl) {
        samuraiUltPromptEl.classList.toggle('visible', samuraiUltSnap.counterWindowOpen);
        samuraiUltPromptEl.classList.toggle('surge', samuraiUltSnap.confidenceSurge);
      }
      if (samuraiUltRingEl && samuraiUltSnap.counterWindowOpen) {
        const offset = SAMURAI_ULT_RING_CIRCUMFERENCE * (1 - clamp(samuraiUltSnap.counterProgress, 0, 1));
        samuraiUltRingEl.style.strokeDashoffset = offset.toFixed(2);
      }
      if (samuraiUltSubEl && samuraiUltSnap.counterWindowOpen) {
        const subText = samuraiUltSnap.confidenceSurge
          ? 'CONFIDENCE SURGE · 45 DMG!'
          : `STRIKE ${samuraiUltSnap.strikeIndex} / 3`;
        if (samuraiUltSubEl.textContent !== subText) {
          samuraiUltSubEl.textContent = subText;
        }
      }
      if (samuraiUltSnap.counterWindowOpen) {
        perfectDodgeVignetteEl?.classList.add('active');
      } else if (player.perfectDodgeSlowMo <= 0) {
        perfectDodgeVignetteEl?.classList.remove('active');
      }
    }

    // Dynamic Samurai Group Battle BGM (Aberrant Shogun) <-> Peaceful Exploration BGM (Forgotten Keep)
    if (
      getActiveBoss() === null &&
      storyState.endingMode === 'NONE' &&
      !player.dead &&
      !openingIntro.active &&
      !bossIntro.active &&
      !bossDeath.active &&
      !sealCutscene.active &&
      !vaelorUltCinematicActive
    ) {
      if (samuraiGroup.isAnyAggro()) {
        audio.setMusicTrack('samurai');
      } else if (audio.currentTrack === 'samurai') {
        audio.setMusicTrack('explore');
      }
    }

    const inVaelorUlt =
      vaelor.engaged && !vaelor.dead && vaelor.state === 'BEAM_ULTIMATE_CINEMATIC' && !player.dead;
    if (inVaelorUlt && !vaelorUltCinematicActive) {
      vaelorUltCinematicActive = true;
      document.body.classList.add('boss-cutscene-active');
      input.jumpQueued = false;
      input.dashQueued = false;
      input.dashHeld = false;
      input.attackQueued = false;
      input.skillQueued = false;
      resetJoystick();
    } else if (!inVaelorUlt && vaelorUltCinematicActive) {
      vaelorUltCinematicActive = false;
      if (!openingIntro.active && !bossIntro.active && !bossDeath.active && !sealCutscene.active) {
        document.body.classList.remove('boss-cutscene-active');
      }
    }

    const worldStepDt = inSamuraiUlt ? rawDt * samuraiUltSnap.timeScale : combatWorldDt;
    vfx.update(worldStepDt, onProjectileHit);
    world.updateTrees(worldStepDt);
    if (!bossIntro.active && !bossDeath.active && !openingIntro.active && !sealCutscene.active) {
      if (inVaelorUlt) {
        updateVaelorUltimateCamera(rawDt);
      } else if (inSamuraiUlt) {
        updateSamuraiUltCamera(rawDt, samuraiUltSnap);
      } else {
        updateCamera(rawDt);
      }
    }
    updateLockReticle();
    updateVaelorShieldHud();
    updateQuestNavigation(elapsed);
    updateAtmosphereAndWorld(worldStepDt, elapsed);
    const activeSlowMo =
      player.perfectDodgeSlowMo > 0
        ? player.perfectDodgeSlowMo
        : inSamuraiUlt && samuraiUltSnap.counterWindowOpen
          ? 0.65
          : 0;
    combatFX.update(
      rawDt,
      player.pos,
      player.yaw,
      player.dashTimer,
      CONFIG.DASH_DURATION,
      activeSlowMo,
      player.rig.bodyGroup,
    );
    combatFX.render(renderer, scene, camera, player.pos);
    scheduleNext();
  }

  tick();
  report(100, 'Entering Aetheris…');

  const setMenuPaused = (paused: boolean) => {
    menuPaused = paused;
    if (paused) {
      input.keys = {};
      input.jumpQueued = false;
      input.dashQueued = false;
      input.dashHeld = false;
      input.attackQueued = false;
      input.skillQueued = false;
      input.camTouchId = null;
      input.pinchTouchId = null;
      input.pinchPrevDist = 0;
      mouseDragging = false;
      resetJoystick();
      shieldHudEl?.classList.remove('visible', 'critical');
      document.getElementById('quest-nav-marker')?.classList.remove('visible');
    } else {
      clock.getDelta();
      syncViewportSize(true);
    }
  };

  const getCharacterSnapshot = (): CharacterStatusSnapshot => {
    const bossesDefeated =
      (storyState.shards.ember ? 1 : 0) +
      (storyState.shards.tide ? 1 : 0) +
      (storyState.shards.eclipse ? 1 : 0);
    const totalBossKills =
      progression.bossDefeatCount.kurogane +
      progression.bossDefeatCount.mizuchi +
      progression.bossDefeatCount.vaelor;
    return {
      gold: progression.gold,
      hp: Math.ceil(player.hp),
      maxHp: player.maxHp,
      stamina: Math.round(player.stamina),
      maxStamina: player.maxStamina,
      shards: { ...storyState.shards },
      bossesDefeated,
      totalBossKills,
      damageTaken: Math.round(storyState.damageTaken),
      comboDamages: [...liveStats.comboDamages] as [number, number, number],
      skillDamage: liveStats.skillDamage,
      skillCooldown: liveStats.skillCooldown,
      weaponName: 'Aetheris Katana',
      weaponLevel: progression.weaponLevel,
      weaponMaxLevel: MAX_WEAPON_LEVEL,
      weaponAtkBonus: liveStats.weaponAtkBonus,
      talents: { ...progression.talents },
      storyCompleted: progression.storyCompleted,
    };
  };

  const upgradeTalent = (talent: TalentKey): UpgradeResult => {
    const currentLevel =
      talent === 'normal'
        ? progression.talents.normalAttackLevel
        : talent === 'skill'
          ? progression.talents.skillAttackLevel
          : progression.talents.healthLevel;
    const cost = getTalentUpgradeCost(talent, currentLevel);
    if (cost === null || currentLevel >= MAX_TALENT_LEVEL) {
      return { ok: false, reason: 'max_level', snapshot: getCharacterSnapshot() };
    }
    if (progression.gold < cost) {
      return { ok: false, reason: 'insufficient_gold', cost, snapshot: getCharacterSnapshot() };
    }

    progression.gold -= cost;
    if (talent === 'normal') progression.talents.normalAttackLevel += 1;
    else if (talent === 'skill') progression.talents.skillAttackLevel += 1;
    else progression.talents.healthLevel += 1;

    refreshLiveCombatStats();
    updateGoldHUD();
    unlockAudio();
    audio.playHealChime();
    persistProgress(true);
    return { ok: true, cost, snapshot: getCharacterSnapshot() };
  };

  const upgradeWeapon = (): UpgradeResult => {
    const cost = getWeaponUpgradeCost(progression.weaponLevel);
    if (cost === null || progression.weaponLevel >= MAX_WEAPON_LEVEL) {
      return { ok: false, reason: 'max_level', snapshot: getCharacterSnapshot() };
    }
    if (progression.gold < cost) {
      return { ok: false, reason: 'insufficient_gold', cost, snapshot: getCharacterSnapshot() };
    }

    progression.gold -= cost;
    progression.weaponLevel += 1;
    refreshLiveCombatStats();
    updateGoldHUD();
    unlockAudio();
    audio.playHealChime();
    persistProgress(true);
    return { ok: true, cost, snapshot: getCharacterSnapshot() };
  };

  const saveProgressNow = (): number => {
    const ts = persistProgress(true);
    unlockAudio();
    audio.playHealChime();
    return ts;
  };

  const getSettingsSnapshot = (): SettingsSnapshot => {
    checkBossRespawns();
    const totalBossKills =
      progression.bossDefeatCount.kurogane +
      progression.bossDefeatCount.mizuchi +
      progression.bossDefeatCount.vaelor;
    return {
      settings: {
        ...progression.settings,
        soundEnabled: audio.enabled,
      },
      lastSavedAt: progression.lastSavedAt,
      gold: progression.gold,
      totalBossKills,
      storyCompleted: progression.storyCompleted,
      timeOfDayPhase: getTimeOfDayPhaseLabel(worldTimeOfDay),
      bossRespawnAt: { ...progression.bossRespawnAt },
    };
  };

  const updateSettings = (patch: Partial<GameSettings>): SettingsSnapshot => {
    if (patch.soundEnabled !== undefined) {
      unlockAudio();
      const enabled = audio.setEnabled(patch.soundEnabled);
      progression.settings.soundEnabled = enabled;
      const soundBtn = document.getElementById('sound-toggle');
      if (soundBtn) soundBtn.textContent = enabled ? '🔊' : '🔇';
    }
    if (patch.cameraSensitivity !== undefined && Number.isFinite(patch.cameraSensitivity)) {
      progression.settings.cameraSensitivity = clamp(patch.cameraSensitivity, 0.5, 2.0);
    }
    if (patch.cameraDistance !== undefined && Number.isFinite(patch.cameraDistance)) {
      const nextDist = clamp(patch.cameraDistance, CONFIG.CAMERA_MIN_DIST, CONFIG.CAMERA_MAX_DIST);
      progression.settings.cameraDistance = Number(nextDist.toFixed(1));
      camState.distance = nextDist;
    }
    if (patch.autoSave !== undefined) {
      progression.settings.autoSave = Boolean(patch.autoSave);
    }
    persistProgress(true);
    return getSettingsSnapshot();
  };

  const returnToPlaza = () => {
    respawnPlayer();
    showSealToast('✦ Returned to Central Plaza ✦', 2400);
  };

  const resetAllProgress = () => {
    resetFullGameRun();
  };

  function getTrackedQuestSafe() {
    const q = getQuestById(progression.trackedQuestId);
    if (!q) return null;
    const statuses = computeQuestStatuses(
      progression.bossFirstCleared,
      storyState.shards,
      progression.questRewardsClaimed,
    );
    const st = statuses[q.id];
    if (!st || st.objectiveDone || st.status === 'locked') return null;
    return q;
  }

  function updateQuestNavigation(elapsed: number) {
    const markerEl = document.getElementById('quest-nav-marker');
    const distEl = document.getElementById('quest-nav-dist');
    const arrowEl = document.getElementById('quest-nav-arrow');
    const hudDistEl = document.getElementById('quest-tracker-dist');

    const tracked = getTrackedQuestSafe();
    if (!tracked) {
      questBeaconGroup.visible = false;
      markerEl?.classList.remove('visible');
      return;
    }

    const baseGroundY =
      tracked.bossId === 'kurogane'
        ? SHRINE_ARENA.plateauY
        : tracked.bossId === 'mizuchi'
          ? WATER_ARENA.waterY
          : ECLIPSE_ARENA.floorY;

    const dx = tracked.targetX - player.pos.x;
    const dz = tracked.targetZ - player.pos.z;
    const distMeters = Math.round(Math.hypot(dx, dz));
    const distText = `${distMeters}m`;
    if (distText !== lastQuestDistLabel) {
      lastQuestDistLabel = distText;
      if (hudDistEl) hudDistEl.textContent = distText;
    }

    const activeBoss = getActiveBoss();
    const hideMarker =
      menuPaused ||
      player.dead ||
      openingIntro.active ||
      bossIntro.active ||
      bossDeath.active ||
      sealCutscene.active ||
      vaelorUltCinematicActive ||
      samuraiUltActive ||
      activeBoss?.id === tracked.bossId ||
      distMeters < 14;

    // 3D Golden Sky Beacon at the boss arena (visible whenever exploring outside the duel)
    questBeaconGroup.visible = !hideMarker && activeBoss?.id !== tracked.bossId;
    if (questBeaconGroup.visible) {
      questBeaconGroup.position.set(tracked.targetX, baseGroundY, tracked.targetZ);
      beaconDiamond.position.y = 6.2 + Math.sin(elapsed * 2.6) * 0.65;
      beaconDiamond.rotation.y = elapsed * 1.45;
      const ringPulse = 1 + Math.sin(elapsed * 2.4) * 0.14;
      beaconRingMesh.scale.set(ringPulse, ringPulse, 1);
      beaconBeamMat.opacity = 0.17 + Math.sin(elapsed * 2.0) * 0.05;
    }

    if (!markerEl || hideMarker) {
      markerEl?.classList.remove('visible');
      return;
    }

    const w = lastViewportW || window.innerWidth;
    const h = lastViewportH || window.innerHeight;
    const padX = 36;
    const padTop = 74;
    const padBottom = 64;

    _questProjVec.set(tracked.targetX, tracked.targetY + 3.2, tracked.targetZ);
    camera.getWorldDirection(_camForward);
    _camRight.set(0, 1, 0).cross(_camForward).normalize().negate();
    _toQuest.subVectors(_questProjVec, camera.position);
    const inFront = _toQuest.dot(_camForward) > 0.15;

    _questProjVec.project(camera);
    let sx = (_questProjVec.x * 0.5 + 0.5) * w;
    let sy = (-_questProjVec.y * 0.5 + 0.5) * h;

    const isOffscreen =
      !inFront ||
      sx < padX ||
      sx > w - padX ||
      sy < padTop ||
      sy > h - padBottom;

    if (isOffscreen) {
      // Compute clean viewport-edge clamp direction from camera space
      const rx = _toQuest.dot(_camRight);
      const ry = _toQuest.y;
      const angle = !inFront && Math.abs(rx) < 0.2 && Math.abs(ry) < 0.2 ? Math.PI * 0.5 : Math.atan2(-ry, rx);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const halfW = Math.max(80, cx - padX);
      const halfH = Math.max(60, cy - Math.max(padTop, padBottom));
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const tx = Math.abs(cosA) > 0.001 ? halfW / Math.abs(cosA) : 9999;
      const ty = Math.abs(sinA) > 0.001 ? halfH / Math.abs(sinA) : 9999;
      const t = Math.min(tx, ty);
      sx = clamp(cx + cosA * t, padX, w - padX);
      sy = clamp(cy + sinA * t, padTop, h - padBottom);
      markerEl.classList.add('offscreen');
      if (arrowEl) {
        const deg = (angle * 180) / Math.PI + 90;
        arrowEl.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
      }
    } else {
      markerEl.classList.remove('offscreen');
    }

    markerEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    if (distEl) distEl.textContent = distText;
    markerEl.classList.add('visible');
  }

  const getQuestSnapshot = (): QuestSnapshot => {
    const statuses = computeQuestStatuses(
      progression.bossFirstCleared,
      storyState.shards,
      progression.questRewardsClaimed,
    );
    const entries = {} as Record<QuestId, QuestLiveEntry>;
    let completedCount = 0;
    let claimableCount = 0;

    for (const q of MAIN_QUESTS) {
      const st = statuses[q.id];
      const rewardClaimed = Boolean(progression.questRewardsClaimed[q.id]);
      if (st.objectiveDone) completedCount += 1;
      if (st.status === 'claimable') claimableCount += 1;
      entries[q.id] = {
        id: q.id,
        status: st.status,
        objectiveDone: st.objectiveDone,
        rewardClaimed,
        isTracked: progression.trackedQuestId === q.id && st.status === 'active',
        distanceMeters: Math.round(Math.hypot(q.targetX - player.pos.x, q.targetZ - player.pos.z)),
      };
    }

    return {
      trackedQuestId: getTrackedQuestSafe()?.id ?? null,
      playerX: player.pos.x,
      playerZ: player.pos.z,
      completedCount,
      claimableCount,
      gold: progression.gold,
      entries,
    };
  };

  const navigateQuest = (questId: QuestId): boolean => {
    const q = getQuestById(questId);
    if (!q) return false;
    const statuses = computeQuestStatuses(
      progression.bossFirstCleared,
      storyState.shards,
      progression.questRewardsClaimed,
    );
    if (statuses[q.id].status !== 'active') return false;
    progression.trackedQuestId = q.id;
    lastQuestDistLabel = '';
    unlockAudio();
    audio.playMapSelect();
    persistProgress(true);
    emitQuestStateChanged();
    showSealToast(`✦ Navigating: ${q.shortTitle} · ${q.locationName}`, 2600);
    return true;
  };

  const cancelQuestNavigation = () => {
    if (!progression.trackedQuestId) return;
    progression.trackedQuestId = null;
    questBeaconGroup.visible = false;
    document.getElementById('quest-nav-marker')?.classList.remove('visible');
    unlockAudio();
    audio.playMapOpen(false);
    persistProgress(true);
    emitQuestStateChanged();
    showSealToast('Quest navigation cancelled', 2000);
  };

  const claimQuestReward = (
    questId: QuestId,
  ): { ok: boolean; rewardGold: number; snapshot: QuestSnapshot } => {
    const q = getQuestById(questId);
    if (!q) return { ok: false, rewardGold: 0, snapshot: getQuestSnapshot() };
    const statuses = computeQuestStatuses(
      progression.bossFirstCleared,
      storyState.shards,
      progression.questRewardsClaimed,
    );
    if (statuses[q.id].status !== 'claimable') {
      return { ok: false, rewardGold: 0, snapshot: getQuestSnapshot() };
    }

    progression.questRewardsClaimed[q.id] = true;
    unlockAudio();
    audio.playHealChime();
    awardGold(q.rewardGold);

    // Automatically track the next unlocked main story quest
    const nextQuestId = getNextAvailableQuestId(
      progression.bossFirstCleared,
      storyState.shards,
      progression.questRewardsClaimed,
    );
    progression.trackedQuestId = nextQuestId;
    lastQuestDistLabel = '';
    persistProgress(true);
    emitQuestStateChanged();

    const nextQ = getQuestById(nextQuestId);
    if (nextQ) {
      showSealToast(`✦ Claimed +${q.rewardGold} Gold · Next: ${nextQ.shortTitle}`, 3200);
    } else {
      showSealToast(`✦ Claimed +${q.rewardGold} Gold · All Main Quests Complete!`, 3400);
    }
    return { ok: true, rewardGold: q.rewardGold, snapshot: getQuestSnapshot() };
  };

  const getMapState = (): MapLiveState => {
    const activeBoss = getActiveBoss();
    const tracked = getTrackedQuestSafe();
    return {
      playerX: player.pos.x,
      playerZ: player.pos.z,
      playerYaw: player.yaw,
      cameraYaw: camState.yaw,
      hp: player.hp,
      maxHp: player.maxHp,
      activeBossId: activeBoss ? activeBoss.id : null,
      sealBroken: storyState.sealBroken,
      shards: { ...storyState.shards },
      trackedQuest: tracked
        ? {
            id: tracked.id,
            bossId: tracked.bossId,
            title: tracked.title,
            x: tracked.targetX,
            z: tracked.targetZ,
          }
        : null,
      bossStates: {
        kurogane: {
          dead: kurogane.dead,
          engaged: kurogane.engaged,
          respawnAt: progression.bossRespawnAt.kurogane,
          sealed: false,
        },
        mizuchi: {
          dead: mizuchi.dead,
          engaged: mizuchi.engaged,
          respawnAt: progression.bossRespawnAt.mizuchi,
          sealed: !storyState.tideSealBroken,
        },
        vaelor: {
          dead: vaelor.dead,
          engaged: vaelor.engaged,
          respawnAt: progression.bossRespawnAt.vaelor,
          sealed: !storyState.sealBroken,
        },
      },
    };
  };

  const playMapSound = (kind: 'open' | 'close' | 'select') => {
    unlockAudio();
    if (kind === 'open') audio.playMapOpen(true);
    else if (kind === 'close') audio.playMapOpen(false);
    else audio.playMapSelect();
  };

  const teleportToWaypoint = (waypointId: string): boolean => {
    const wp = getWaypointById(waypointId);
    if (!wp || player.dead) return false;
    if (openingIntro.active || bossIntro.active || bossDeath.active || sealCutscene.active) {
      return false;
    }

    // Disengage & cleanly reset any active boss fight before warping away
    const ctx = getBossContext();
    if (kurogane.engaged) resetKurogane(kurogane, ctx);
    if (mizuchi.engaged) resetMizuchi(mizuchi, ctx);
    if (vaelor.engaged) resetVaelor(vaelor, ctx);
    hideBossHUD();

    player.attackTimer = 0;
    player.dashTimer = 0;
    player.perfectDodgeWindow = 0;
    player.perfectDodgeSlowMo = 0;
    player.perfectDodgeFlashTimer = 0;
    player.counterWindow = 0;
    player.counterAttackActive = false;
    player.lockedOn = false;
    player.isSprinting = false;
    player.iFrameTimer = 1.25;
    perfectDodgeVignetteEl?.classList.remove('active');
    perfectDodgeFlashEl?.classList.remove('visible');
    audio.setSlowMoFilter(0);
    combatFX.reset();
    samuraiGroup.abortUlt();
    document.body.classList.remove('samurai-ult-active');
    samuraiUltPromptEl?.classList.remove('visible', 'surge');
    audio.setMusicTrack('explore');

    const landY = getWalkableHeight(wp.spawnX, wp.spawnZ);
    player.pos.set(wp.spawnX, landY, wp.spawnZ);
    player.vel.set(0, 0, 0);
    player.yaw = wp.spawnYaw;
    playerAnimator.resetPose(player.rig);
    player.rig.group.position.copy(player.pos);
    player.rig.group.rotation.y = player.yaw;
    player.rig.contactShadow.scale.setScalar(1);

    // Align third-person camera naturally behind Kael's new facing direction
    camState.yaw = wp.spawnYaw + Math.PI;
    camState.pitch = CONFIG.CAMERA_DEFAULT_PITCH;
    camState.combatDistBonus = 0;
    camState.target.set(player.pos.x, player.pos.y + CONFIG.CAMERA_LOOK_Y, player.pos.z);

    if (wp.restoresVitals) {
      player.hp = player.maxHp;
      player.stamina = player.maxStamina;
      player.staminaRegenDelay = 0;
      player.staminaExhausted = false;
      updatePlayerHPUI();
    }

    closeNpcDialogue();
    unlockAudio();
    audio.playTeleport();
    vfx.spawnRespawnGlow(player.pos);
    showSealToast(`✦ Teleported to ${wp.name} ✦`, 2600);
    persistProgress(true);
    return true;
  };

  const dispose = () => {
    persistProgress(true);
    disposed = true;
    viewportSyncTimers.forEach((id) => window.clearTimeout(id));
    viewportSyncTimers.length = 0;
    canvasResizeObserver?.disconnect();
    cleanupSealCutsceneVisuals();
    cleanupBossDeathVisuals();
    closeNpcDialogue();
    samuraiGroup.abortUlt();
    document.body.classList.remove('boss-cutscene-active', 'samurai-ult-active', 'player-defeat-blur');
    samuraiUltPromptEl?.classList.remove('visible', 'surge');
    document.getElementById('defeat-overlay')?.classList.remove('visible', 'ready');
    rpgDialogueBoxEl?.classList.remove('visible', 'interactive');
    document.getElementById('interact-prompt-btn')?.classList.remove('visible');
    document.getElementById('boss-respawn-banner')?.classList.remove('visible');
    cancelAnimationFrame(frameId);
    window.clearTimeout(frameId);
    if (sealToastTimeout !== null) window.clearTimeout(sealToastTimeout);
    if (victoryBannerTimeout !== null) window.clearTimeout(victoryBannerTimeout);
    cleanups.forEach((fn) => fn());
    audio.dispose();
    combatFX.dispose();
    vfx.dispose();
    questBeaconGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material.dispose();
      }
    });
    scene.remove(questBeaconGroup);
    disposeLightPool();
    skySystem.dispose();
    toonGradientMap.dispose();
    renderer.dispose();
  };

  return {
    dispose,
    setMenuPaused,
    getCharacterSnapshot,
    upgradeTalent,
    upgradeWeapon,
    saveProgressNow,
    getSettingsSnapshot,
    updateSettings,
    returnToPlaza,
    resetAllProgress,
    getMapState,
    teleportToWaypoint,
    playMapSound,
    getQuestSnapshot,
    navigateQuest,
    cancelQuestNavigation,
    claimQuestReward,
  };
}
