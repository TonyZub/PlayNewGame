/**
 * Детерминированная генерация 3 биомов × 4 комнат = 12 арен Aether Spire:
 *  - Биом 0: Sunken Cloister (руины, колонны, водные рвы) + Босс 1-4 Warden of Tides
 *  - Биом 1: Obsidian Forge (базальт, каналы лавы, наковальни-укрытия) + Босс 2-4 Cinder Colossus
 *  - Биом 2: Astral Sanctum (белый мрамор, золото, фиолетовый эфир) + Босс 3-4 Archon of the Spire
 */

import { mulberry32 } from '@playnewgame/cartridge-core';
import type {
  ArenaHazard,
  ArenaObstacle,
  BiomeId,
  EnemyArchetype,
  PortalReward,
  RgbTuple,
  RoomLayout,
} from './types';

export const DEFAULT_SPIRE_SEED = 0x41455448; // 'AETH'

export interface BiomeConfig {
  readonly id: BiomeId;
  readonly name: string;
  readonly bossArchetype: EnemyArchetype;
  readonly bossName: string;
  readonly bossPhases: number;
  readonly stoneColor: RgbTuple;
  readonly accentColor: RgbTuple;
  readonly brazierColor: RgbTuple;
  readonly sunDir: readonly [number, number, number];
}

export const BIOMES: readonly [BiomeConfig, BiomeConfig, BiomeConfig] = [
  {
    id: 0,
    name: 'SUNKEN CLOISTER',
    bossArchetype: 'bossWarden',
    bossName: 'WARDEN OF TIDES',
    bossPhases: 2,
    stoneColor: [0.34, 0.44, 0.48],
    accentColor: [0.16, 0.88, 0.94],
    brazierColor: [1.0, 0.48, 0.14],
    sunDir: [-0.36, 0.82, -0.44],
  },
  {
    id: 1,
    name: 'OBSIDIAN FORGE',
    bossArchetype: 'bossColossus',
    bossName: 'CINDER COLOSSUS',
    bossPhases: 2,
    stoneColor: [0.24, 0.21, 0.25],
    accentColor: [1.0, 0.42, 0.12],
    brazierColor: [1.0, 0.48, 0.14],
    sunDir: [-0.42, 0.78, -0.46],
  },
  {
    id: 2,
    name: 'ASTRAL SANCTUM',
    bossArchetype: 'bossArchon',
    bossName: 'ARCHON OF THE SPIRE',
    bossPhases: 3,
    stoneColor: [0.84, 0.82, 0.88],
    accentColor: [0.76, 0.42, 1.0],
    brazierColor: [0.58, 0.88, 1.0],
    sunDir: [-0.32, 0.86, -0.39],
  },
];

export interface WaveSpawnSpec {
  readonly archetype: EnemyArchetype;
  readonly isElite: boolean;
  readonly x: number;
  readonly z: number;
}

export function getBiomeConfig(biome: BiomeId): BiomeConfig {
  return BIOMES[biome];
}

/**
 * Детерминированная раскладка комнаты (препятствия, жаровни, опасные зоны, точки спавна, алтарь, порталы).
 * Комната 0-0 (1-1 Sunken Cloister) — витринный стартовый кадр с безопасной дистанцией и симметричной архитектурой.
 */
export function generateRoomLayout(seed: number, biome: BiomeId, room: number): RoomLayout {
  const isBoss = room === 3;
  const halfW = isBoss ? 12.5 : 11.5;
  const halfD = isBoss ? 10.5 : 9.5;
  const rng = mulberry32((seed ^ ((biome + 1) * 0x9e3779b1) ^ ((room + 1) * 0x85ebca6b)) >>> 0);

  const obstacles: ArenaObstacle[] = [];
  const hazards: ArenaHazard[] = [];

  // 4 угловых / фланговых жаровни для сочного динамического освещения (до 12 point lights!)
  const bX = halfW - 2.3;
  const bZ = halfD - 2.2;
  obstacles.push(
    { x: -bX, z: -bZ, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 0.4 },
    { x: bX, z: -bZ, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 1.9 },
    { x: -bX + 0.6, z: bZ - 0.5, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 2.8 },
    { x: bX - 0.6, z: bZ - 0.5, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 0.9 },
  );

  // Специальная витринная композиция стартовой комнаты 1-1 Sunken Cloister
  if (biome === 0 && room === 0) {
    // Боковые рунические колонны и неглубокие водные канавки по краям
    obstacles.push(
      { x: -5.4, z: 1.8, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.05, yaw: 0.2 },
      { x: 5.4, z: 1.8, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.05, yaw: 1.1 },
      { x: -5.8, z: -4.0, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.15, yaw: 0.6 },
      { x: 5.8, z: -4.0, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.15, yaw: 2.2 },
      // Пара ближних факелов-жаровен по флангам стартовой рунической площадки героя
      { x: -3.2, z: 5.6, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 0.3 },
      { x: 3.2, z: 5.6, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 1.4 },
    );
    hazards.push(
      { x: -8.6, z: -0.6, hw: 1.4, hd: 4.8, kind: 'water' },
      { x: 8.6, z: -0.6, hw: 1.4, hd: 4.8, kind: 'water' },
    );
  } else if (isBoss) {
    // Босс-арены: 4 симметричных укрытия-колонны / наковальни и биомные элементы по краям
    const coverMesh = biome === 1 ? 'anvil' : 'pillar';
    obstacles.push(
      { x: -6.4, z: -3.6, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 0.4 },
      { x: 6.4, z: -3.6, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 1.5 },
      { x: -6.4, z: 3.4, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 2.1 },
      { x: 6.4, z: 3.4, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 0.8 },
    );
    if (biome === 0) {
      hazards.push(
        { x: -9.8, z: 0, hw: 1.4, hd: 6.0, kind: 'water' },
        { x: 9.8, z: 0, hw: 1.4, hd: 6.0, kind: 'water' },
      );
    } else if (biome === 1) {
      // Каналы лавы по краям арены Cinder Colossus (можно перепрыгнуть рывком с i-frames!)
      hazards.push(
        { x: -9.4, z: 0, hw: 1.5, hd: 5.5, kind: 'lava' },
        { x: 9.4, z: 0, hw: 1.5, hd: 5.5, kind: 'lava' },
      );
    } else {
      hazards.push(
        { x: -9.6, z: -4.2, hw: 1.6, hd: 1.8, kind: 'void' },
        { x: 9.6, z: -4.2, hw: 1.6, hd: 1.8, kind: 'void' },
      );
    }
  } else {
    // Процедурные раскладки обычных комнат (симметричные + лёгкая вариация по seed)
    const variant = (room + rng.int(0, 2)) % 3;
    const coverMesh = biome === 1 ? 'anvil' : 'pillar';
    if (variant === 0) {
      obstacles.push(
        { x: -4.8, z: -2.2, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 0.3 },
        { x: 4.8, z: -2.2, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 1.7 },
        { x: -4.8, z: 2.6, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.0, yaw: 2.5 },
        { x: 4.8, z: 2.6, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.0, yaw: 0.9 },
      );
    } else if (variant === 1) {
      obstacles.push(
        { x: -6.2, z: 0.2, radius: 1.0, mesh: 'pillar', lit: false, scale: 1.15, yaw: 0.5 },
        { x: 6.2, z: 0.2, radius: 1.0, mesh: 'pillar', lit: false, scale: 1.15, yaw: 2.1 },
        { x: -2.6, z: -4.4, radius: 0.9, mesh: coverMesh, lit: false, scale: 0.95, yaw: 1.2 },
        { x: 2.6, z: -4.4, radius: 0.9, mesh: coverMesh, lit: false, scale: 0.95, yaw: 0.1 },
      );
    } else {
      obstacles.push(
        { x: -3.8, z: -1.4, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.0, yaw: 0.7 },
        { x: 3.8, z: -1.4, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.0, yaw: 2.3 },
        { x: -6.8, z: 3.0, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.1, yaw: 1.4 },
        { x: 6.8, z: 3.0, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.1, yaw: 2.9 },
      );
    }

    if (biome === 0) {
      hazards.push(
        { x: -8.6, z: 0, hw: 1.3, hd: 4.6, kind: 'water' },
        { x: 8.6, z: 0, hw: 1.3, hd: 4.6, kind: 'water' },
      );
    } else if (biome === 1) {
      // Каналы лавы в Obsidian Forge — обходятся или перелетаются рывком
      if (variant === 1) {
        hazards.push(
          { x: -5.2, z: -0.4, hw: 1.1, hd: 3.4, kind: 'lava' },
          { x: 5.2, z: -0.4, hw: 1.1, hd: 3.4, kind: 'lava' },
        );
      } else {
        hazards.push(
          { x: 0, z: -5.8, hw: 3.4, hd: 0.95, kind: 'lava' },
          { x: -8.4, z: 1.2, hw: 1.2, hd: 3.4, kind: 'lava' },
          { x: 8.4, z: 1.2, hw: 1.2, hd: 3.4, kind: 'lava' },
        );
      }
    } else {
      hazards.push(
        { x: -8.5, z: -2.4, hw: 1.3, hd: 2.6, kind: 'void' },
        { x: 8.5, z: -2.4, hw: 1.3, hd: 2.6, kind: 'void' },
      );
    }
  }

  const spawnPoints: readonly (readonly [number, number])[] = isBoss
    ? [
        [0, -4.5],
        [-5.2, -5.8],
        [5.2, -5.8],
        [-7.2, 0.2],
        [7.2, 0.2],
      ]
    : [
        [0, -4.8],
        [-3.4, -3.6],
        [3.4, -3.6],
        [-6.6, -5.4],
        [6.6, -5.4],
        [-2.8, -6.4],
        [2.8, -6.4],
      ];

  return {
    biome,
    room,
    halfW,
    halfD,
    obstacles,
    hazards,
    spawnPoints,
    altarPos: [0, -1.0],
    portalPositions: [
      [-4.2, -halfD + 1.25],
      [4.2, -halfD + 1.25],
    ],
  };
}

/** Состав волны врагов для заданной комнаты, биома и индекса волны (0 или 1). */
export function getWaveSpawns(
  biome: BiomeId,
  room: number,
  waveIndex: number,
  layout: RoomLayout,
): WaveSpawnSpec[] {
  // Босс-комната (x-4)
  if (room === 3) {
    if (waveIndex > 0) return [];
    const boss = BIOMES[biome].bossArchetype;
    return [{ archetype: boss, isElite: false, x: 0, z: -4.2 }];
  }

  // В обычных комнатах максимум 2 волны (0 и 1)
  if (waveIndex >= 2) return [];

  // Стартовая комната 1-1: чёткая безопасная композиция на дальнем краю арены
  if (biome === 0 && room === 0) {
    if (waveIndex === 0) {
      return [
        { archetype: 'sentinel', isElite: false, x: 0, z: -3.8 },
        { archetype: 'skitter', isElite: false, x: -3.4, z: -2.8 },
        { archetype: 'arcanist', isElite: false, x: 3.6, z: -4.6 },
      ];
    }
    return [];
  }

  const pts = layout.spawnPoints;
  const pickPt = (idx: number): readonly [number, number] => pts[idx % pts.length];

  if (biome === 0) {
    if (room === 1) {
      return waveIndex === 0
        ? [
            { archetype: 'skitter', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
            { archetype: 'skitter', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
            { archetype: 'arcanist', isElite: false, x: pickPt(0)[0], z: pickPt(0)[1] },
            { archetype: 'obelisk', isElite: false, x: pickPt(3)[0], z: pickPt(3)[1] },
          ]
        : [
            { archetype: 'sentinel', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
            { archetype: 'skitter', isElite: false, x: pickPt(4)[0], z: pickPt(4)[1] },
          ];
    }
    // room === 2
    return waveIndex === 0
      ? [
          { archetype: 'sentinel', isElite: false, x: pickPt(0)[0], z: pickPt(0)[1] },
          { archetype: 'reaper', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
          { archetype: 'arcanist', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
          { archetype: 'obelisk', isElite: false, x: pickPt(5)[0], z: pickPt(5)[1] },
        ]
      : [
          { archetype: 'arcanist', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
          { archetype: 'reaper', isElite: false, x: pickPt(3)[0], z: pickPt(3)[1] },
          { archetype: 'skitter', isElite: false, x: pickPt(4)[0], z: pickPt(4)[1] },
        ];
  }

  if (biome === 1) {
    if (room === 0) {
      return waveIndex === 0
        ? [
            { archetype: 'sentinel', isElite: false, x: pickPt(0)[0], z: pickPt(0)[1] },
            { archetype: 'skitter', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
            { archetype: 'arcanist', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
            { archetype: 'obelisk', isElite: false, x: pickPt(4)[0], z: pickPt(4)[1] },
            { archetype: 'skitter', isElite: false, x: pickPt(3)[0], z: pickPt(3)[1] },
          ]
        : [
            { archetype: 'reaper', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
            { archetype: 'arcanist', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
            { archetype: 'skitter', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
          ];
    }
    if (room === 1) {
      return waveIndex === 0
        ? [
            { archetype: 'sentinel', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
            { archetype: 'reaper', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
            { archetype: 'obelisk', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
            { archetype: 'skitter', isElite: false, x: pickPt(5)[0], z: pickPt(5)[1] },
          ]
        : [
            { archetype: 'arcanist', isElite: true, x: pickPt(3)[0], z: pickPt(3)[1] },
            { archetype: 'arcanist', isElite: false, x: pickPt(4)[0], z: pickPt(4)[1] },
            { archetype: 'reaper', isElite: false, x: pickPt(5)[0], z: pickPt(5)[1] },
          ];
    }
    return waveIndex === 0
      ? [
          { archetype: 'reaper', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
          { archetype: 'sentinel', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
          { archetype: 'obelisk', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
          { archetype: 'arcanist', isElite: false, x: pickPt(6)[0], z: pickPt(6)[1] },
        ]
      : [
          { archetype: 'sentinel', isElite: true, x: pickPt(1)[0], z: pickPt(1)[1] },
          { archetype: 'reaper', isElite: true, x: pickPt(2)[0], z: pickPt(2)[1] },
          { archetype: 'obelisk', isElite: false, x: pickPt(0)[0], z: pickPt(0)[1] },
        ];
  }

  // Биом 2: Astral Sanctum
  if (room === 0) {
    return waveIndex === 0
      ? [
          { archetype: 'arcanist', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
          { archetype: 'reaper', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
          { archetype: 'obelisk', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
          { archetype: 'skitter', isElite: false, x: pickPt(3)[0], z: pickPt(3)[1] },
          { archetype: 'skitter', isElite: false, x: pickPt(4)[0], z: pickPt(4)[1] },
        ]
      : [
          { archetype: 'sentinel', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
          { archetype: 'reaper', isElite: true, x: pickPt(4)[0], z: pickPt(4)[1] },
          { archetype: 'arcanist', isElite: false, x: pickPt(3)[0], z: pickPt(3)[1] },
        ];
  }
  if (room === 1) {
    return waveIndex === 0
      ? [
          { archetype: 'obelisk', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
          { archetype: 'reaper', isElite: false, x: pickPt(1)[0], z: pickPt(1)[1] },
          { archetype: 'reaper', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
          { archetype: 'arcanist', isElite: false, x: pickPt(5)[0], z: pickPt(5)[1] },
        ]
      : [
          { archetype: 'arcanist', isElite: true, x: pickPt(1)[0], z: pickPt(1)[1] },
          { archetype: 'sentinel', isElite: true, x: pickPt(2)[0], z: pickPt(2)[1] },
          { archetype: 'reaper', isElite: false, x: pickPt(0)[0], z: pickPt(0)[1] },
        ];
  }
  return waveIndex === 0
    ? [
        { archetype: 'reaper', isElite: true, x: pickPt(0)[0], z: pickPt(0)[1] },
        { archetype: 'obelisk', isElite: true, x: pickPt(1)[0], z: pickPt(1)[1] },
        { archetype: 'arcanist', isElite: false, x: pickPt(2)[0], z: pickPt(2)[1] },
        { archetype: 'sentinel', isElite: true, x: pickPt(3)[0], z: pickPt(3)[1] },
      ]
    : [
        { archetype: 'reaper', isElite: true, x: pickPt(1)[0], z: pickPt(1)[1] },
        { archetype: 'arcanist', isElite: true, x: pickPt(2)[0], z: pickPt(2)[1] },
        { archetype: 'obelisk', isElite: false, x: pickPt(0)[0], z: pickPt(0)[1] },
        { archetype: 'skitter', isElite: false, x: pickPt(4)[0], z: pickPt(4)[1] },
      ];
}

/** Определяет награды двух порталов после зачистки текущей комнаты. */
export function getNextPortalRewards(
  biome: BiomeId,
  room: number,
): readonly [PortalReward, PortalReward] {
  if (room === 3) {
    return ['nextBiome', 'nextBiome'];
  }
  if (room === 2) {
    return ['boss', 'sanctuary'];
  }
  if (room === 0) {
    return ['relic', 'forge'];
  }
  return biome % 2 === 0 ? ['relic', 'sanctuary'] : ['forge', 'sanctuary'];
}

export function getPortalLabel(reward: PortalReward): string {
  switch (reward) {
    case 'relic':
      return 'RELIC';
    case 'forge':
      return 'FORGE';
    case 'sanctuary':
      return 'HEAL';
    case 'boss':
      return 'BOSS';
    case 'nextBiome':
      return 'ASCEND';
  }
}

export function getPortalColor(reward: PortalReward): RgbTuple {
  switch (reward) {
    case 'relic':
      return [0.22, 0.92, 1.0];
    case 'forge':
      return [1.0, 0.56, 0.16];
    case 'sanctuary':
      return [0.28, 1.0, 0.62];
    case 'boss':
      return [1.0, 0.2, 0.34];
    case 'nextBiome':
      return [0.76, 0.45, 1.0];
  }
}
