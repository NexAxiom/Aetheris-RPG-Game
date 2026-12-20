import { BossId } from './bosses';
import { ECLIPSE_ARENA, SHRINE_ARENA, WATER_ARENA } from './constants';

export type QuestId = 'quest_kurogane' | 'quest_mizuchi' | 'quest_vaelor';

export type QuestStatus = 'locked' | 'active' | 'claimable' | 'completed';

export interface QuestDefinition {
  id: QuestId;
  actNumber: number;
  chapterLabel: string;
  title: string;
  shortTitle: string;
  category: string;
  bossId: BossId;
  bossName: string;
  locationName: string;
  objectiveText: string;
  lockedHint: string;
  description: string;
  rewardGold: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  nearestWaypointId: string;
  accent: 'crimson' | 'aqua' | 'violet';
  prerequisiteQuestId: QuestId | null;
}

export interface QuestLiveEntry {
  id: QuestId;
  status: QuestStatus;
  objectiveDone: boolean;
  rewardClaimed: boolean;
  isTracked: boolean;
  distanceMeters: number;
}

export interface QuestSnapshot {
  trackedQuestId: QuestId | null;
  playerX: number;
  playerZ: number;
  completedCount: number;
  claimableCount: number;
  gold: number;
  entries: Record<QuestId, QuestLiveEntry>;
}

export const MAIN_QUESTS: QuestDefinition[] = [
  {
    id: 'quest_kurogane',
    actNumber: 1,
    chapterLabel: 'Chapter I',
    title: 'Blade of the Fallen Torii',
    shortTitle: 'Defeat Kurogane',
    category: 'Main Story',
    bossId: 'kurogane',
    bossName: 'Kurogane',
    locationName: 'Crimson Torii Shrine',
    objectiveText: 'Defeat Kurogane, the Samurai Warden at the northern peak',
    lockedHint: '',
    description:
      'A fallen samurai warlord stands sentinel atop the northern mountain shrine, guarding the Ember Shard. Climb the Crimson Torii Ascent and best him in honorable combat to awaken the first seal.',
    rewardGold: 200,
    targetX: SHRINE_ARENA.x,
    targetY: SHRINE_ARENA.plateauY + 4.8,
    targetZ: SHRINE_ARENA.z,
    nearestWaypointId: 'shrine_gate',
    accent: 'crimson',
    prerequisiteQuestId: null,
  },
  {
    id: 'quest_mizuchi',
    actNumber: 2,
    chapterLabel: 'Chapter II',
    title: 'Tides of the Sunken Sanctum',
    shortTitle: 'Defeat Mizuchi',
    category: 'Main Story',
    bossId: 'mizuchi',
    bossName: 'Mizuchi',
    locationName: 'Sunken Tide Sanctum',
    objectiveText: 'Defeat Mizuchi, the Tide Sovereign across Crystal Lake',
    lockedHint: 'Complete Chapter I (Defeat Kurogane) to continue the story',
    description:
      'Beyond the arched bridge over Crystal Lake lies a flooded sanctum ruled by Mizuchi. Quell the raging currents and reclaim the Tide Shard to shatter the ancient barrier shielding the Eclipse Sanctum.',
    rewardGold: 300,
    targetX: WATER_ARENA.x,
    targetY: WATER_ARENA.waterY + 4.5,
    targetZ: WATER_ARENA.z,
    nearestWaypointId: 'tide_gate',
    accent: 'aqua',
    prerequisiteQuestId: 'quest_kurogane',
  },
  {
    id: 'quest_vaelor',
    actNumber: 3,
    chapterLabel: 'Chapter III',
    title: 'Dawn Beyond the Eclipse',
    shortTitle: 'Defeat Vaelor',
    category: 'Main Story',
    bossId: 'vaelor',
    bossName: 'Vaelor',
    locationName: 'Eclipse Sanctum',
    objectiveText: 'Defeat Vaelor, the Eclipse Archon in Whispering Forest',
    lockedHint: 'Defeat Kurogane and Mizuchi to shatter the Eclipse Seal',
    description:
      'With the Ember and Tide Shards united, the violet barrier within the Whispering Forest dissolves. Confront Vaelor in a final duel beneath the darkened sky and restore light to Aetheris.',
    rewardGold: 500,
    targetX: ECLIPSE_ARENA.x,
    targetY: ECLIPSE_ARENA.floorY + 5.2,
    targetZ: ECLIPSE_ARENA.z,
    nearestWaypointId: 'eclipse_gate',
    accent: 'violet',
    prerequisiteQuestId: 'quest_mizuchi',
  },
];

export const QUEST_IDS: QuestId[] = MAIN_QUESTS.map((q) => q.id);

export function getQuestById(id: QuestId | string | null | undefined): QuestDefinition | undefined {
  if (!id) return undefined;
  return MAIN_QUESTS.find((q) => q.id === id);
}

export function getQuestByBossId(bossId: BossId): QuestDefinition {
  return MAIN_QUESTS.find((q) => q.bossId === bossId) ?? MAIN_QUESTS[0];
}

export function computeQuestStatuses(
  bossCleared: Record<BossId, boolean>,
  shards: { ember: boolean; tide: boolean; eclipse: boolean },
  rewardsClaimed: Record<QuestId, boolean>,
): Record<QuestId, { status: QuestStatus; objectiveDone: boolean }> {
  const kuroDone = Boolean(bossCleared.kurogane || shards.ember);
  const mizuchiDone = Boolean(bossCleared.mizuchi || shards.tide);
  const vaelorDone = Boolean(bossCleared.vaelor || shards.eclipse);

  const statusFor = (done: boolean, claimed: boolean, unlocked: boolean): QuestStatus => {
    if (done) return claimed ? 'completed' : 'claimable';
    return unlocked ? 'active' : 'locked';
  };

  return {
    quest_kurogane: {
      objectiveDone: kuroDone,
      status: statusFor(kuroDone, Boolean(rewardsClaimed.quest_kurogane), true),
    },
    quest_mizuchi: {
      objectiveDone: mizuchiDone,
      status: statusFor(mizuchiDone, Boolean(rewardsClaimed.quest_mizuchi), kuroDone),
    },
    quest_vaelor: {
      objectiveDone: vaelorDone,
      status: statusFor(vaelorDone, Boolean(rewardsClaimed.quest_vaelor), kuroDone && mizuchiDone),
    },
  };
}

export function getNextAvailableQuestId(
  bossCleared: Record<BossId, boolean>,
  shards: { ember: boolean; tide: boolean; eclipse: boolean },
  rewardsClaimed: Record<QuestId, boolean>,
): QuestId | null {
  const states = computeQuestStatuses(bossCleared, shards, rewardsClaimed);
  for (const q of MAIN_QUESTS) {
    if (states[q.id].status === 'active') return q.id;
  }
  return null;
}
