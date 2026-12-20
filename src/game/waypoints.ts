import {
  ECLIPSE_ARENA,
  LANDMARK_ZONES,
  SAMURAI_CAMP_ZONE,
  SHRINE_ARENA,
  VILLAGE_ZONE,
  WATER_ARENA,
  WATERFALL_ZONE,
} from './constants';

export type MapBossId = 'kurogane' | 'mizuchi' | 'vaelor';

export type WaypointKind = 'monolith' | 'sanctuary' | 'crystal' | 'boss_gate';

export type WaypointAccent = 'cyan' | 'emerald' | 'crimson' | 'aqua' | 'violet' | 'gold';

export interface TeleportWaypoint {
  id: string;
  name: string;
  subtitle: string;
  region: string;
  kind: WaypointKind;
  accent: WaypointAccent;
  /** World X/Z of the crystal monument itself (marker location on map) */
  x: number;
  z: number;
  /** Safe unobstructed landing point next to the crystal */
  spawnX: number;
  spawnZ: number;
  /** Initial facing yaw in radians after arrival */
  spawnYaw: number;
  /** Whether teleporting here gently restores HP & Stamina */
  restoresVitals: boolean;
  /** Optional nearby guardian domain for live boss status display */
  nearbyBossId?: MapBossId;
  /** If true, world.ts spawns a dedicated glowing 3D Aether Waypoint Crystal here */
  needs3DCrystal?: boolean;
  description: string;
}

export interface MapBossDomain {
  id: MapBossId;
  name: string;
  epithet: string;
  domainName: string;
  x: number;
  z: number;
  radius: number;
  accent: 'crimson' | 'aqua' | 'violet';
  nearestWaypointId: string;
}

export interface MapRegionLabel {
  id: string;
  name: string;
  x: number;
  z: number;
  size: 'lg' | 'md' | 'sm';
}

export interface MapLiveState {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  cameraYaw: number;
  hp: number;
  maxHp: number;
  activeBossId: MapBossId | null;
  sealBroken: boolean;
  shards: { ember: boolean; tide: boolean; eclipse: boolean };
  trackedQuest: {
    id: string;
    bossId: MapBossId;
    title: string;
    x: number;
    z: number;
  } | null;
  bossStates: Record<
    MapBossId,
    {
      dead: boolean;
      engaged: boolean;
      respawnAt: number | null;
      sealed: boolean;
    }
  >;
}

export const TELEPORT_WAYPOINTS: TeleportWaypoint[] = [
  {
    id: 'plaza',
    name: 'Awakening Plaza',
    subtitle: 'Celestial Aether Monolith',
    region: 'Heart of Aetheris',
    kind: 'monolith',
    accent: 'gold',
    x: 0,
    z: 0,
    spawnX: 0,
    spawnZ: 6.8,
    spawnYaw: Math.PI,
    restoresVitals: true,
    description:
      'The towering Celestial Monolith at the center of the Shattered Valley. Every winding road across Aetheris radiates from this ancient dais.',
  },
  {
    id: 'village',
    name: 'Solace Haven',
    subtitle: 'Sanctuary Healing Shrine',
    region: 'South-West Meadow',
    kind: 'sanctuary',
    accent: 'emerald',
    x: VILLAGE_ZONE.x,
    z: VILLAGE_ZONE.z,
    spawnX: VILLAGE_ZONE.x + 6.2,
    spawnZ: VILLAGE_ZONE.z - 5.6,
    spawnYaw: -2.35,
    restoresVitals: true,
    description:
      'A sunlit sakura village sheltered by timber cottages and lanterns. Rest beside the healing shrine or speak with Elder Mira, Tetsu, and Hana.',
  },
  {
    id: 'shrine_gate',
    name: 'Crimson Torii Ascent',
    subtitle: 'Teleport Waypoint Crystal',
    region: 'Northern Peak',
    kind: 'boss_gate',
    accent: 'crimson',
    x: 5.2,
    z: -49.5,
    spawnX: 0.4,
    spawnZ: -47.2,
    spawnYaw: Math.PI,
    restoresVitals: false,
    nearbyBossId: 'kurogane',
    needs3DCrystal: true,
    description:
      'A mountain switchback waystone resting just below the Fallen Torii plateau where Kurogane guards the Ember Shard.',
  },
  {
    id: 'tide_gate',
    name: 'Crystal Bridge Landing',
    subtitle: 'Teleport Waypoint Crystal',
    region: 'Crystal Lake Shore',
    kind: 'boss_gate',
    accent: 'aqua',
    x: 56.5,
    z: 42.5,
    spawnX: 52.8,
    spawnZ: 40.5,
    spawnYaw: 0.78,
    restoresVitals: false,
    nearbyBossId: 'mizuchi',
    needs3DCrystal: true,
    description:
      'A mist-kissed shoreline crystal overlooking the arched bridge and the flooded Sunken Tide Sanctum of Mizuchi.',
  },
  {
    id: 'eclipse_gate',
    name: 'Whispering Threshold',
    subtitle: 'Teleport Waypoint Crystal',
    region: 'Whispering Forest',
    kind: 'boss_gate',
    accent: 'violet',
    x: -44.5,
    z: -36.5,
    spawnX: -41.5,
    spawnZ: -33.8,
    spawnYaw: -2.35,
    restoresVitals: false,
    nearbyBossId: 'vaelor',
    needs3DCrystal: true,
    description:
      'An ancient leyline spire standing at the edge of the violet pines before the sealed Eclipse Sanctum of Vaelor.',
  },
  {
    id: 'starlight',
    name: 'Starlight Ruins',
    subtitle: 'Ancient Relic Crystal',
    region: 'North-East Highlands',
    kind: 'crystal',
    accent: 'cyan',
    x: LANDMARK_ZONES.neRuins.x,
    z: LANDMARK_ZONES.neRuins.z,
    spawnX: LANDMARK_ZONES.neRuins.x - 5.4,
    spawnZ: LANDMARK_ZONES.neRuins.z + 6.2,
    spawnYaw: 2.35,
    restoresVitals: false,
    description:
      'Weathered marble columns cradling a levitating cyan Starlight Relic with sweeping views over the eastern hills.',
  },
  {
    id: 'west_stones',
    name: 'Standing Stones Circle',
    subtitle: 'Leyline Prism Crystal',
    region: 'Western Wilds',
    kind: 'crystal',
    accent: 'violet',
    x: LANDMARK_ZONES.westStones.x,
    z: LANDMARK_ZONES.westStones.z,
    spawnX: LANDMARK_ZONES.westStones.x + 6.0,
    spawnZ: LANDMARK_ZONES.westStones.z + 5.2,
    spawnYaw: -1.65,
    restoresVitals: false,
    description:
      'Seven rune-carved slate monoliths resonating around a floating violet prism deep in the tranquil western woods.',
  },
  {
    id: 'sakura_glade',
    name: 'Sakura Wayshrine',
    subtitle: 'Spirit Gem Crystal',
    region: 'Southern Blossoms',
    kind: 'crystal',
    accent: 'emerald',
    x: LANDMARK_ZONES.southGlade.x,
    z: LANDMARK_ZONES.southGlade.z,
    spawnX: LANDMARK_ZONES.southGlade.x,
    spawnZ: LANDMARK_ZONES.southGlade.z - 9.4,
    spawnYaw: 0,
    restoresVitals: false,
    description:
      'A peaceful crimson-torii clearing framed by blooming sakura trees and warmed by an emerald spirit gem.',
  },
  {
    id: 'waterfall',
    name: 'Emerald Cascade',
    subtitle: 'Sanctuary Waypoint Crystal',
    region: 'South-East Falls',
    kind: 'crystal',
    accent: 'aqua',
    x: 99.5,
    z: 96.5,
    spawnX: 96.2,
    spawnZ: 95.8,
    spawnYaw: 0.92,
    restoresVitals: false,
    needs3DCrystal: true,
    description:
      'Mossy terraces beside a thundering turquoise waterfall plunging into a crystal-clear hidden sanctuary pool.',
  },
  {
    id: 'crystal_cavern',
    name: 'Geode Outcrop',
    subtitle: 'Quartz Crystal Cavern',
    region: 'Eastern Frontier',
    kind: 'crystal',
    accent: 'cyan',
    x: LANDMARK_ZONES.eastCrystalCavern.x,
    z: LANDMARK_ZONES.eastCrystalCavern.z,
    spawnX: LANDMARK_ZONES.eastCrystalCavern.x - 7.8,
    spawnZ: LANDMARK_ZONES.eastCrystalCavern.z + 2.2,
    spawnYaw: 1.55,
    restoresVitals: false,
    description:
      'A rocky ridge hollow glowing with clusters of raw turquoise and amber quartz along the eastern foothills.',
  },
];

export const MAP_BOSS_DOMAINS: MapBossDomain[] = [
  {
    id: 'kurogane',
    name: 'KUROGANE',
    epithet: 'Shrine Warden',
    domainName: 'Crimson Torii Shrine',
    x: SHRINE_ARENA.x,
    z: SHRINE_ARENA.z,
    radius: SHRINE_ARENA.radius,
    accent: 'crimson',
    nearestWaypointId: 'shrine_gate',
  },
  {
    id: 'mizuchi',
    name: 'MIZUCHI',
    epithet: 'Tide Sovereign',
    domainName: 'Sunken Tide Sanctum',
    x: WATER_ARENA.x,
    z: WATER_ARENA.z,
    radius: WATER_ARENA.radius,
    accent: 'aqua',
    nearestWaypointId: 'tide_gate',
  },
  {
    id: 'vaelor',
    name: 'VAELOR',
    epithet: 'Eclipse Archon',
    domainName: 'Eclipse Sanctum',
    x: ECLIPSE_ARENA.x,
    z: ECLIPSE_ARENA.z,
    radius: ECLIPSE_ARENA.radius,
    accent: 'violet',
    nearestWaypointId: 'eclipse_gate',
  },
];

export const MAP_REGION_LABELS: MapRegionLabel[] = [
  { id: 'plaza', name: 'Awakening Plaza', x: 0, z: 16, size: 'md' },
  { id: 'village', name: 'Solace Haven', x: VILLAGE_ZONE.x, z: VILLAGE_ZONE.z + 28, size: 'lg' },
  { id: 'lake', name: 'Crystal Lake', x: 35, z: 30, size: 'md' },
  { id: 'forest', name: 'Whispering Forest', x: -58, z: -12, size: 'md' },
  { id: 'shrine', name: 'Crimson Peak', x: 0, z: -114, size: 'md' },
  { id: 'waterfall', name: 'Emerald Cascade', x: WATERFALL_ZONE.poolX - 6, z: WATERFALL_ZONE.poolZ + 22, size: 'sm' },
  { id: 'highlands', name: 'Starlight Highlands', x: 76, z: -84, size: 'sm' },
  { id: 'samurai_camp', name: 'Ronin Camp', x: SAMURAI_CAMP_ZONE.x, z: SAMURAI_CAMP_ZONE.z + 16, size: 'sm' },
  { id: 'glade', name: 'Sakura Meadow', x: 18, z: 112, size: 'sm' },
];

export function getWaypointById(id: string): TeleportWaypoint | undefined {
  return TELEPORT_WAYPOINTS.find((wp) => wp.id === id);
}

export function getRegionNameAt(x: number, z: number): string {
  if (Math.hypot(x, z) < 24) return 'Awakening Plaza';
  if (Math.hypot(x - VILLAGE_ZONE.x, z - VILLAGE_ZONE.z) < 44) return 'Solace Haven';
  if (Math.hypot(x - SHRINE_ARENA.x, z - SHRINE_ARENA.z) < 38) return 'Crimson Peak';
  if (Math.hypot(x - WATER_ARENA.x, z - WATER_ARENA.z) < 34) return 'Sunken Tide Sanctum';
  if (Math.hypot(x - ECLIPSE_ARENA.x, z - ECLIPSE_ARENA.z) < 34) return 'Eclipse Sanctum';
  if (Math.hypot(x - WATERFALL_ZONE.poolX, z - WATERFALL_ZONE.poolZ) < 32) return 'Emerald Cascade';
  if (Math.hypot(x - 35, z - 30) < 28) return 'Crystal Lake';
  if (Math.hypot(x - SAMURAI_CAMP_ZONE.x, z - SAMURAI_CAMP_ZONE.z) < 22) return 'Ronin Camp';
  if (Math.hypot(x - LANDMARK_ZONES.neRuins.x, z - LANDMARK_ZONES.neRuins.z) < 28) return 'Starlight Highlands';
  if (Math.hypot(x - LANDMARK_ZONES.westStones.x, z - LANDMARK_ZONES.westStones.z) < 28) return 'Western Wilds';
  if (Math.hypot(x - LANDMARK_ZONES.southGlade.x, z - LANDMARK_ZONES.southGlade.z) < 28) return 'Sakura Meadow';
  if (x < -20 && z < 10) return 'Whispering Forest';
  if (x > 50 && z < 20) return 'Eastern Foothills';
  return 'Shattered Valley';
}
