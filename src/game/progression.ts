import { BossId } from './bosses';
import { QuestId } from './quests';

export type TalentKey = 'normal' | 'skill' | 'health';

export const SAVE_STORAGE_KEY = 'aetheris_rpg_save_v1';
export const SAVE_VERSION = 1;

// 5 minutes between boss defeats and automatic arena respawn
export const BOSS_RESPAWN_DURATION_MS = 5 * 60 * 1000;

export const MAX_WEAPON_LEVEL = 20;
export const MAX_TALENT_LEVEL = 10;

// Carefully balanced gold rewards per guardian (+ first-clear bonus)
// Future field monsters can award ~15–40 Gold using the same awardGold() pipeline
export const BOSS_GOLD_REWARDS: Record<BossId, { base: number; firstClearBonus: number; label: string }> = {
  kurogane: { base: 120, firstClearBonus: 60, label: 'Kurogane' },
  mizuchi: { base: 180, firstClearBonus: 70, label: 'Mizuchi' },
  vaelor: { base: 300, firstClearBonus: 100, label: 'Vaelor' },
};

export interface GameSettings {
  soundEnabled: boolean;
  cameraSensitivity: number; // 0.5 .. 2.0
  cameraDistance: number; // 3.8 .. 9.5
  autoSave: boolean;
}

export interface AetherisSaveData {
  version: number;
  savedAt: number;
  gold: number;
  weaponLevel: number;
  talents: {
    normalAttackLevel: number;
    skillAttackLevel: number;
    healthLevel: number;
  };
  hp: number;
  shards: {
    ember: boolean;
    tide: boolean;
    eclipse: boolean;
  };
  tideSealBroken: boolean;
  sealBroken: boolean;
  storyCompleted: boolean;
  introSeen: boolean;
  bossFirstCleared: Record<BossId, boolean>;
  bossDefeatCount: Record<BossId, number>;
  bossRespawnAt: Record<BossId, number | null>;
  trackedQuestId: QuestId | null;
  questRewardsClaimed: Record<QuestId, boolean>;
  damageTaken: number;
  worldTimeOfDay: number; // 0..1 natural cycle
  playerPos: { x: number; y: number; z: number } | null;
  settings: GameSettings;
}

export interface ComputedCombatStats {
  maxHp: number;
  maxStamina: number;
  weaponAtkBonus: number;
  comboDamages: [number, number, number];
  skillDamage: number;
  skillCooldown: number;
}

export function getWeaponUpgradeCost(currentLevel: number): number | null {
  if (currentLevel >= MAX_WEAPON_LEVEL) return null;
  const lvl = Math.max(1, Math.floor(currentLevel));
  return Math.round((50 + (lvl - 1) * 35 + Math.pow(lvl - 1, 1.45) * 12) / 5) * 5;
}

export function getTalentUpgradeCost(talent: TalentKey, currentLevel: number): number | null {
  if (currentLevel >= MAX_TALENT_LEVEL) return null;
  const lvl = Math.max(1, Math.floor(currentLevel));
  if (talent === 'normal') {
    return Math.round((70 + (lvl - 1) * 55 + Math.pow(lvl - 1, 1.6) * 20) / 5) * 5;
  }
  if (talent === 'skill') {
    return Math.round((80 + (lvl - 1) * 60 + Math.pow(lvl - 1, 1.6) * 22) / 5) * 5;
  }
  return Math.round((65 + (lvl - 1) * 50 + Math.pow(lvl - 1, 1.55) * 18) / 5) * 5;
}

/**
 * Carefully tuned progression ceiling so upgrades always feel rewarding
 * without ever making Kael overpowered against boss duels:
 * - Health Talent (Lv.1..10): 100 HP -> 150 HP (+50 HP max total), Stamina 100 -> 120
 * - Katana Forge (Lv.1..20): +0.65 Base ATK per level (max +12.35 ATK at Lv.20)
 * - Normal Attack Talent (Lv.1..10): +3.5% combo DMG per level (max 1.315x at Lv.10)
 * - Skill Attack Talent (Lv.1..10): +4.0% wave DMG per level (max 1.36x) & -0.08s CD/level
 */
export function computeCombatStats(
  weaponLevel: number,
  talents: { normalAttackLevel: number; skillAttackLevel: number; healthLevel: number },
): ComputedCombatStats {
  const wLvl = clampInt(weaponLevel, 1, MAX_WEAPON_LEVEL);
  const nLvl = clampInt(talents.normalAttackLevel, 1, MAX_TALENT_LEVEL);
  const sLvl = clampInt(talents.skillAttackLevel, 1, MAX_TALENT_LEVEL);
  const hLvl = clampInt(talents.healthLevel, 1, MAX_TALENT_LEVEL);

  const rawWeaponBonus = (wLvl - 1) * 0.65;
  const weaponAtkBonus = Number(rawWeaponBonus.toFixed(1));
  const normalMult = 1 + (nLvl - 1) * 0.035;
  const skillMult = 1 + (sLvl - 1) * 0.04;

  const hit1 = Math.round((16 + rawWeaponBonus) * normalMult);
  const hit2 = Math.round((21 + rawWeaponBonus * 1.1) * normalMult);
  const hit3 = Math.round((35 + rawWeaponBonus * 1.25) * normalMult);

  const skillDamage = Math.round((46 + rawWeaponBonus * 1.2) * skillMult);
  const skillCooldown = Number(Math.max(3.4, 4.2 - (sLvl - 1) * 0.08).toFixed(2));

  // Strictly capped at 150 Max HP at Lv. 10 (+50 HP total across 9 upgrades)
  const maxHp = 100 + Math.round(((hLvl - 1) * 50) / (MAX_TALENT_LEVEL - 1));
  const maxStamina = 100 + Math.round(((hLvl - 1) * 20) / (MAX_TALENT_LEVEL - 1));

  return {
    maxHp,
    maxStamina,
    weaponAtkBonus,
    comboDamages: [hit1, hit2, hit3],
    skillDamage,
    skillCooldown,
  };
}

export function getTimeOfDayPhaseLabel(cycleT: number): 'Dawn' | 'Daylight' | 'Golden Sunset' | 'Starlit Night' {
  const t = ((cycleT % 1) + 1) % 1;
  if (t >= 0.08 && t < 0.48) return 'Daylight';
  if (t >= 0.48 && t < 0.66) return 'Golden Sunset';
  if (t >= 0.66 && t < 0.90) return 'Starlit Night';
  return 'Dawn';
}

export function createDefaultSaveData(): AetherisSaveData {
  return {
    version: SAVE_VERSION,
    savedAt: 0,
    gold: 0,
    weaponLevel: 1,
    talents: {
      normalAttackLevel: 1,
      skillAttackLevel: 1,
      healthLevel: 1,
    },
    hp: 100,
    shards: {
      ember: false,
      tide: false,
      eclipse: false,
    },
    tideSealBroken: false,
    sealBroken: false,
    storyCompleted: false,
    introSeen: false,
    bossFirstCleared: {
      kurogane: false,
      mizuchi: false,
      vaelor: false,
    },
    bossDefeatCount: {
      kurogane: 0,
      mizuchi: 0,
      vaelor: 0,
    },
    bossRespawnAt: {
      kurogane: null,
      mizuchi: null,
      vaelor: null,
    },
    trackedQuestId: 'quest_kurogane',
    questRewardsClaimed: {
      quest_kurogane: false,
      quest_mizuchi: false,
      quest_vaelor: false,
    },
    damageTaken: 0,
    worldTimeOfDay: 0.18, // Starts in crisp vibrant daylight
    playerPos: null,
    settings: {
      soundEnabled: true,
      cameraSensitivity: 1.0,
      cameraDistance: 5.6,
      autoSave: true,
    },
  };
}

function clampInt(value: unknown, min: number, max: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : min;
  return Math.max(min, Math.min(max, num));
}

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeTimestamp(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

export function loadSaveData(): { data: AetherisSaveData; hasExistingSave: boolean } {
  const defaults = createDefaultSaveData();
  try {
    const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return { data: defaults, hasExistingSave: false };
    const parsed = JSON.parse(raw) as Partial<AetherisSaveData>;
    if (!parsed || typeof parsed !== 'object') {
      return { data: defaults, hasExistingSave: false };
    }

    const weaponLevel = clampInt(parsed.weaponLevel, 1, MAX_WEAPON_LEVEL);
    const talents = {
      normalAttackLevel: clampInt(parsed.talents?.normalAttackLevel, 1, MAX_TALENT_LEVEL),
      skillAttackLevel: clampInt(parsed.talents?.skillAttackLevel, 1, MAX_TALENT_LEVEL),
      healthLevel: clampInt(parsed.talents?.healthLevel, 1, MAX_TALENT_LEVEL),
    };
    const stats = computeCombatStats(weaponLevel, talents);

    let playerPos: { x: number; y: number; z: number } | null = null;
    if (
      parsed.playerPos &&
      typeof parsed.playerPos.x === 'number' &&
      typeof parsed.playerPos.y === 'number' &&
      typeof parsed.playerPos.z === 'number' &&
      Number.isFinite(parsed.playerPos.x) &&
      Number.isFinite(parsed.playerPos.y) &&
      Number.isFinite(parsed.playerPos.z)
    ) {
      playerPos = {
        x: clampFloat(parsed.playerPos.x, -140, 140, 0),
        y: clampFloat(parsed.playerPos.y, -2, 60, 0),
        z: clampFloat(parsed.playerPos.z, -140, 140, 6.5),
      };
    }

    const storyCompleted = Boolean(parsed.storyCompleted);
    const shards = {
      ember: Boolean(parsed.shards?.ember) || storyCompleted,
      tide: Boolean(parsed.shards?.tide) || storyCompleted,
      eclipse: Boolean(parsed.shards?.eclipse) || storyCompleted,
    };

    const data: AetherisSaveData = {
      version: SAVE_VERSION,
      savedAt: typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : Date.now(),
      gold: clampInt(parsed.gold, 0, 9_999_999),
      weaponLevel,
      talents,
      hp: clampFloat(parsed.hp, 1, stats.maxHp, stats.maxHp),
      shards,
      tideSealBroken:
        Boolean(parsed.tideSealBroken) ||
        shards.ember ||
        Boolean(parsed.bossFirstCleared?.kurogane) ||
        storyCompleted,
      sealBroken: Boolean(parsed.sealBroken) || (shards.ember && shards.tide) || storyCompleted,
      storyCompleted,
      introSeen: Boolean(parsed.introSeen) || storyCompleted,
      bossFirstCleared: {
        kurogane: Boolean(parsed.bossFirstCleared?.kurogane) || shards.ember,
        mizuchi: Boolean(parsed.bossFirstCleared?.mizuchi) || shards.tide,
        vaelor: Boolean(parsed.bossFirstCleared?.vaelor) || shards.eclipse,
      },
      bossDefeatCount: {
        kurogane: clampInt(parsed.bossDefeatCount?.kurogane, 0, 999_999),
        mizuchi: clampInt(parsed.bossDefeatCount?.mizuchi, 0, 999_999),
        vaelor: clampInt(parsed.bossDefeatCount?.vaelor, 0, 999_999),
      },
      bossRespawnAt: {
        kurogane: sanitizeTimestamp(parsed.bossRespawnAt?.kurogane),
        mizuchi: sanitizeTimestamp(parsed.bossRespawnAt?.mizuchi),
        vaelor: sanitizeTimestamp(parsed.bossRespawnAt?.vaelor),
      },
      trackedQuestId:
        parsed.trackedQuestId === null
          ? null
          : parsed.trackedQuestId === 'quest_kurogane' ||
              parsed.trackedQuestId === 'quest_mizuchi' ||
              parsed.trackedQuestId === 'quest_vaelor'
            ? parsed.trackedQuestId
            : 'quest_kurogane',
      questRewardsClaimed: {
        quest_kurogane: Boolean(parsed.questRewardsClaimed?.quest_kurogane),
        quest_mizuchi: Boolean(parsed.questRewardsClaimed?.quest_mizuchi),
        quest_vaelor: Boolean(parsed.questRewardsClaimed?.quest_vaelor),
      },
      damageTaken: clampInt(parsed.damageTaken, 0, 9_999_999),
      worldTimeOfDay: clampFloat(parsed.worldTimeOfDay, 0, 0.9999, 0.18),
      playerPos,
      settings: {
        soundEnabled: parsed.settings?.soundEnabled !== undefined ? Boolean(parsed.settings.soundEnabled) : true,
        cameraSensitivity: clampFloat(parsed.settings?.cameraSensitivity, 0.5, 2.0, 1.0),
        cameraDistance: clampFloat(parsed.settings?.cameraDistance, 3.8, 9.5, 5.6),
        autoSave: parsed.settings?.autoSave !== undefined ? Boolean(parsed.settings.autoSave) : true,
      },
    };

    return { data, hasExistingSave: true };
  } catch {
    return { data: defaults, hasExistingSave: false };
  }
}

export function writeSaveData(data: AetherisSaveData): number {
  const timestamp = Date.now();
  const payload: AetherisSaveData = {
    ...data,
    version: SAVE_VERSION,
    savedAt: timestamp,
  };
  try {
    window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota/private-mode storage errors gracefully
  }
  return timestamp;
}

export function clearSaveData(): void {
  try {
    window.localStorage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

export function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
