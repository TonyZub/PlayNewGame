/**
 * Детерминированная генерация 3 биомов × 4 локаций = 12 уровней Aether Spire:
 *  - Обычные уровни (1-1..1-3, 2-1..2-3, 3-1..3-3): вытянутые проходные подземелья из 5–6
 *    соединённых прямоугольных сегментов (стартовая площадка -> мост/коридор -> зал -> галерея -> алтарь/порталы)
 *    с тактическими группами врагов вдоль маршрута;
 *  - Босс-уровни (1-4, 2-4, 3-4): классические грандиозные арены (1 сегмент).
 *  - Комната 1-1: разгруженная атмосферная стартовая площадка у входа на мост с тёмной водой по краям.
 */

import { mulberry32 } from '@playnewgame/cartridge-core';
import type {
  ArenaHazard,
  ArenaObstacle,
  BiomeId,
  EnemyArchetype,
  FloorSegment,
  HazardKind,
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

function biomeHazardKind(biome: BiomeId): HazardKind {
  return biome === 0 ? 'water' : biome === 1 ? 'lava' : 'void';
}

/** Проверяет, лежит ли точка `(x, z)` с отступом `margin` внутри объединения сегментов пола. */
export function isInsideFloorSegments(
  x: number,
  z: number,
  margin: number,
  segments: readonly FloorSegment[],
): boolean {
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const hw = Math.max(0.2, s.hw - margin);
    const hd = Math.max(0.2, s.hd - margin);
    if (Math.abs(x - s.x) <= hw && Math.abs(z - s.z) <= hd) {
      return true;
    }
  }
  return false;
}

/** Проецирует точку `(x, z)` на ближайшую валидную точку внутри объединения сегментов пола. */
export function clampToFloorSegments(
  x: number,
  z: number,
  margin: number,
  segments: readonly FloorSegment[],
): [number, number] {
  let bestX = x;
  let bestZ = z;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const hw = Math.max(0.2, s.hw - margin);
    const hd = Math.max(0.2, s.hd - margin);
    const cx = x < s.x - hw ? s.x - hw : x > s.x + hw ? s.x + hw : x;
    const cz = z < s.z - hd ? s.z - hd : z > s.z + hd ? s.z + hd : z;
    const dSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
    if (dSq === 0) return [x, z];
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = cx;
      bestZ = cz;
    }
  }
  return [bestX, bestZ];
}

function computeBoundingHalfExtents(segments: readonly FloorSegment[]): [number, number] {
  let maxX = 11.5;
  let maxZ = 9.5;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    maxX = Math.max(maxX, Math.abs(s.x) + s.hw);
    maxZ = Math.max(maxZ, Math.abs(s.z) + s.hd);
  }
  return [maxX, maxZ];
}

/**
 * Детерминированная раскладка локации (сегменты пола, препятствия, жаровни, опасные зоны,
 * точки тактических групп врагов, алтарь и 2 портала).
 */
export function generateRoomLayout(seed: number, biome: BiomeId, room: number): RoomLayout {
  const isBoss = room === 3;
  const hKind = biomeHazardKind(biome);
  const coverMesh: 'pillar' | 'anvil' = biome === 1 ? 'anvil' : 'pillar';
  const rng = mulberry32((seed ^ ((biome + 1) * 0x9e3779b1) ^ ((room + 1) * 0x85ebca6b)) >>> 0);

  // -------------------------------------------------------------------------
  // БОСС-АРЕНЫ (1-4, 2-4, 3-4): 1 большой сегмент
  // -------------------------------------------------------------------------
  if (isBoss) {
    const halfW = 12.5;
    const halfD = 10.5;
    const segments: FloorSegment[] = [{ x: 0, z: 0, hw: halfW, hd: halfD }];
    const bX = halfW - 2.3;
    const bZ = halfD - 2.2;
    const obstacles: ArenaObstacle[] = [
      { x: -bX, z: -bZ, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 0.4 },
      { x: bX, z: -bZ, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 1.9 },
      { x: -bX + 0.6, z: bZ - 0.5, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 2.8 },
      { x: bX - 0.6, z: bZ - 0.5, radius: 0.65, mesh: 'brazier', lit: true, scale: 1, yaw: 0.9 },
      { x: -6.4, z: -3.6, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 0.4 },
      { x: 6.4, z: -3.6, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 1.5 },
      { x: -6.4, z: 3.4, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 2.1 },
      { x: 6.4, z: 3.4, radius: 1.05, mesh: coverMesh, lit: false, scale: 1.1, yaw: 0.8 },
    ];
    const hazards: ArenaHazard[] =
      biome === 2
        ? [
            { x: -9.6, z: -4.2, hw: 1.6, hd: 1.8, kind: 'void' },
            { x: 9.6, z: -4.2, hw: 1.6, hd: 1.8, kind: 'void' },
          ]
        : [
            { x: -9.6, z: 0, hw: 1.45, hd: 5.6, kind: hKind },
            { x: 9.6, z: 0, hw: 1.45, hd: 5.6, kind: hKind },
          ];
    return {
      biome,
      room,
      halfW,
      halfD,
      segments,
      heroStart: [0, 7.6],
      runeCenter: [0, 0],
      obstacles,
      hazards,
      spawnPoints: [
        [0, -4.4],
        [-5.2, -5.8],
        [5.2, -5.8],
        [-7.2, 0.2],
        [7.2, 0.2],
      ],
      altarPos: [0, -1.0],
      portalPositions: [
        [-4.2, -halfD + 1.25],
        [4.2, -halfD + 1.25],
      ],
    };
  }

  // -------------------------------------------------------------------------
  // КОМНАТА 1-1 (Sunken Cloister): разгруженный атмосферный старт на площадке у моста
  // -------------------------------------------------------------------------
  if (biome === 0 && room === 0) {
    const segments: FloorSegment[] = [
      // 0: Спокойная стартовая площадка с тёмной водой вокруг (экономия IDAT!)
      { x: 0, z: 23.0, hw: 4.8, hd: 3.8 },
      // 1: Узкий каменный мост-коридор на север
      { x: 0, z: 14.0, hw: 3.1, hd: 8.2 },
      // 2: Главный затопленный зал с руническим кругом
      { x: 0, z: 0.0, hw: 9.2, hd: 8.8 },
      // 3: Северная галерея
      { x: 0, z: -12.8, hw: 3.2, hd: 7.0 },
      // 4: Святилище Алтаря и 2 порталов
      { x: 0, z: -21.2, hw: 7.6, hd: 4.8 },
    ];
    const obstacles: ArenaObstacle[] = [
      // Только 2 тёплых факела у входа на мост на стартовом кадре — чистый силуэт!
      { x: -3.2, z: 20.6, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 0.4 },
      { x: 3.2, z: 20.6, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 1.8 },
      // Колонны и жаровни главного зала
      { x: -5.4, z: 3.2, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.05, yaw: 0.2 },
      { x: 5.4, z: 3.2, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.05, yaw: 1.3 },
      { x: -5.4, z: -3.8, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.1, yaw: 0.8 },
      { x: 5.4, z: -3.8, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.1, yaw: 2.1 },
      { x: -7.2, z: 5.8, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 0.6 },
      { x: 7.2, z: 5.8, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 2.3 },
      // Жаровни северного святилища
      { x: -5.6, z: -18.2, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 1.1 },
      { x: 5.6, z: -18.2, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 2.7 },
    ];
    const hazards: ArenaHazard[] = [
      { x: -7.5, z: -0.2, hw: 1.15, hd: 3.8, kind: 'water' },
      { x: 7.5, z: -0.2, hw: 1.15, hd: 3.8, kind: 'water' },
    ];
    const [halfW, halfD] = computeBoundingHalfExtents(segments);
    return {
      biome,
      room,
      halfW,
      halfD,
      segments,
      heroStart: [0, 24.0],
      runeCenter: [0, 0],
      obstacles,
      hazards,
      // 3 тактических группы вдоль маршрута (мост -> зал -> святилище)
      spawnPoints: [
        [-1.3, 10.8],
        [1.4, 9.2],
        [0, -1.6],
        [-3.8, -0.4],
        [4.0, -3.4],
        [-2.8, -19.8],
        [2.8, -21.0],
      ],
      altarPos: [0, -19.6],
      portalPositions: [
        [-4.0, -24.6],
        [4.0, -24.6],
      ],
    };
  }

  // -------------------------------------------------------------------------
  // ОСТАЛЬНЫЕ ПРОХОДНЫЕ ЛОКАЦИИ (1-2, 1-3, 2-1..2-3, 3-1..3-3): 3 архитектурных архетипа
  // -------------------------------------------------------------------------
  const archetype = (biome + room + rng.int(0, 1)) % 3;

  // Архетип 0: Z-галерея (старт -> мост -> западный зал -> поперечный мост -> восточный зал -> апсида)
  if (archetype === 0) {
    const segments: FloorSegment[] = [
      { x: 0, z: 23.0, hw: 4.8, hd: 3.8 },
      { x: 0, z: 14.2, hw: 3.1, hd: 8.0 },
      { x: -4.2, z: 3.0, hw: 7.8, hd: 6.5 },
      { x: 0.0, z: -2.2, hw: 8.6, hd: 3.1 },
      { x: 4.2, z: -10.0, hw: 8.0, hd: 7.6 },
      { x: 4.2, z: -20.6, hw: 7.4, hd: 5.8 },
    ];
    const obstacles: ArenaObstacle[] = [
      { x: -3.2, z: 20.6, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 0.3 },
      { x: 3.2, z: 20.6, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 1.9 },
      { x: -8.2, z: 5.2, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 0.5 },
      { x: -0.6, z: 5.2, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.0, yaw: 1.4 },
      { x: -9.2, z: 0.4, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 2.2 },
      { x: 0.4, z: -9.8, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 0.7 },
      { x: 8.2, z: -9.8, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 2.0 },
      { x: 9.8, z: -5.4, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 0.9 },
      { x: -1.4, z: -18.2, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 1.5 },
      { x: 9.8, z: -18.2, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 2.8 },
    ];
    const hazards: ArenaHazard[] = [
      { x: -9.8, z: 3.4, hw: 1.15, hd: 2.6, kind: hKind },
      { x: 10.0, z: -10.4, hw: 1.15, hd: 3.2, kind: hKind },
      ...(biome === 1 ? [{ x: -1.2, z: -2.2, hw: 1.6, hd: 0.9, kind: 'lava' as const }] : []),
    ];
    const [halfW, halfD] = computeBoundingHalfExtents(segments);
    return {
      biome,
      room,
      halfW,
      halfD,
      segments,
      heroStart: [0, 24.0],
      runeCenter: [4.2, -10.0],
      obstacles,
      hazards,
      spawnPoints: [
        [-4.2, 5.2],
        [-6.6, 1.4],
        [-1.8, 1.6],
        [4.2, -8.2],
        [6.8, -11.6],
        [1.4, -12.0],
        [2.2, -19.8],
        [6.6, -20.8],
      ],
      altarPos: [4.2, -19.8],
      portalPositions: [
        [0.2, -25.0],
        [8.2, -25.0],
      ],
    };
  }

  // Архетип 1: Двойные параллельные мосты вокруг центральной пропасти/лавы
  if (archetype === 1) {
    const segments: FloorSegment[] = [
      { x: 0, z: 23.2, hw: 5.0, hd: 3.8 },
      { x: 0, z: 14.0, hw: 8.8, hd: 8.2 },
      { x: -6.0, z: 0.0, hw: 2.9, hd: 8.8 },
      { x: 6.0, z: 0.0, hw: 2.9, hd: 8.8 },
      { x: 0, z: -12.6, hw: 9.4, hd: 6.8 },
      { x: 0, z: -21.8, hw: 7.6, hd: 5.2 },
    ];
    const obstacles: ArenaObstacle[] = [
      { x: -3.4, z: 20.8, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 0.5 },
      { x: 3.4, z: 20.8, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 1.7 },
      { x: -4.4, z: 12.2, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.0, yaw: 0.4 },
      { x: 4.4, z: 12.2, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.0, yaw: 2.1 },
      { x: -7.4, z: 16.4, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 1.0 },
      { x: 7.4, z: 16.4, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 2.6 },
      { x: -4.8, z: -12.6, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.1, yaw: 0.8 },
      { x: 4.8, z: -12.6, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.1, yaw: 2.4 },
      { x: -5.6, z: -19.2, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 0.3 },
      { x: 5.6, z: -19.2, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 1.9 },
    ];
    const hazards: ArenaHazard[] = [
      { x: -7.6, z: -12.4, hw: 1.15, hd: 3.4, kind: hKind },
      { x: 7.6, z: -12.4, hw: 1.15, hd: 3.4, kind: hKind },
      ...(biome === 1 ? [{ x: 0, z: 10.0, hw: 2.4, hd: 0.95, kind: 'lava' as const }] : []),
    ];
    const [halfW, halfD] = computeBoundingHalfExtents(segments);
    return {
      biome,
      room,
      halfW,
      halfD,
      segments,
      heroStart: [0, 24.2],
      runeCenter: [0, -12.6],
      obstacles,
      hazards,
      spawnPoints: [
        [-2.4, 12.8],
        [2.4, 12.8],
        [-6.0, 0.2],
        [6.0, -0.4],
        [0, -11.4],
        [-3.2, -14.2],
        [3.2, -14.2],
        [0, -21.2],
      ],
      altarPos: [0, -20.5],
      portalPositions: [
        [-4.0, -25.6],
        [4.0, -25.6],
      ],
    };
  }

  // Архетип 2: Восходящая цитадель со смещением залов
  const segments: FloorSegment[] = [
    { x: -3.5, z: 23.2, hw: 4.8, hd: 3.8 },
    { x: -3.5, z: 13.8, hw: 7.6, hd: 8.4 },
    { x: 0.0, z: 4.0, hw: 6.8, hd: 4.4 },
    { x: 3.5, z: -5.4, hw: 8.4, hd: 7.8 },
    { x: 0.0, z: -14.2, hw: 5.6, hd: 4.0 },
    { x: 0.0, z: -21.4, hw: 7.8, hd: 6.0 },
  ];
  const obstacles: ArenaObstacle[] = [
    { x: -6.6, z: 20.8, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 0.4 },
    { x: -0.4, z: 20.8, radius: 0.6, mesh: 'brazier', lit: true, scale: 0.92, yaw: 1.6 },
    { x: -7.4, z: 12.2, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 0.9 },
    { x: 0.4, z: 12.2, radius: 0.95, mesh: 'pillar', lit: false, scale: 1.0, yaw: 2.2 },
    { x: -0.8, z: -5.4, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 0.5 },
    { x: 7.8, z: -5.4, radius: 0.95, mesh: coverMesh, lit: false, scale: 1.05, yaw: 1.8 },
    { x: 9.6, z: -1.4, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 0.7 },
    { x: -5.6, z: -18.8, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 1.4 },
    { x: 5.6, z: -18.8, radius: 0.62, mesh: 'brazier', lit: true, scale: 1.0, yaw: 2.9 },
  ];
  const hazards: ArenaHazard[] = [
    { x: -9.4, z: 14.0, hw: 1.15, hd: 3.4, kind: hKind },
    { x: 10.0, z: -6.2, hw: 1.15, hd: 3.4, kind: hKind },
    ...(biome === 1 ? [{ x: 0, z: 4.0, hw: 2.2, hd: 0.9, kind: 'lava' as const }] : []),
  ];
  const [halfW, halfD] = computeBoundingHalfExtents(segments);
  return {
    biome,
    room,
    halfW,
    halfD,
    segments,
    heroStart: [-3.5, 24.2],
    runeCenter: [3.5, -5.4],
    obstacles,
    hazards,
    spawnPoints: [
      [-5.2, 13.8],
      [-1.4, 11.4],
      [0.4, 4.0],
      [3.5, -4.0],
      [6.4, -7.2],
      [0.8, -7.8],
      [-2.8, -20.2],
      [2.8, -21.0],
    ],
    altarPos: [0, -20.6],
    portalPositions: [
      [-4.0, -26.0],
      [4.0, -26.0],
    ],
  };
}

/**
 * Расставляет всех врагов локации тактическими группами по пути (`waveIndex === 0`).
 * В проходных комнатах (0..2) враги стартуют в `idle` и агрятся группами по мере приближения героя.
 * В босс-комнатах (3) спавнится один многофазный босс.
 */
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

  // Все тактические группы проходной локации расставляются сразу вдоль маршрута (1 проход без поп-ин волн)
  if (waveIndex > 0) return [];

  const pts = layout.spawnPoints;
  const pt = (idx: number): readonly [number, number] => pts[idx % pts.length];

  // Стартовая комната 1-1: 3 аккуратные группы (2 на мосту -> 3 в зале -> 2 у алтаря)
  if (biome === 0 && room === 0) {
    return [
      { archetype: 'skitter', isElite: false, x: pt(0)[0], z: pt(0)[1] },
      { archetype: 'skitter', isElite: false, x: pt(1)[0], z: pt(1)[1] },
      { archetype: 'sentinel', isElite: false, x: pt(2)[0], z: pt(2)[1] },
      { archetype: 'skitter', isElite: false, x: pt(3)[0], z: pt(3)[1] },
      { archetype: 'arcanist', isElite: false, x: pt(4)[0], z: pt(4)[1] },
      { archetype: 'sentinel', isElite: false, x: pt(5)[0], z: pt(5)[1] },
      { archetype: 'arcanist', isElite: false, x: pt(6)[0], z: pt(6)[1] },
    ];
  }

  if (biome === 0) {
    if (room === 1) {
      return [
        { archetype: 'skitter', isElite: false, x: pt(0)[0], z: pt(0)[1] },
        { archetype: 'arcanist', isElite: false, x: pt(1)[0], z: pt(1)[1] },
        { archetype: 'skitter', isElite: false, x: pt(2)[0], z: pt(2)[1] },
        { archetype: 'sentinel', isElite: true, x: pt(3)[0], z: pt(3)[1] },
        { archetype: 'obelisk', isElite: false, x: pt(4)[0], z: pt(4)[1] },
        { archetype: 'arcanist', isElite: false, x: pt(5)[0], z: pt(5)[1] },
        { archetype: 'reaper', isElite: false, x: pt(6)[0], z: pt(6)[1] },
      ];
    }
    return [
      { archetype: 'sentinel', isElite: false, x: pt(0)[0], z: pt(0)[1] },
      { archetype: 'skitter', isElite: false, x: pt(1)[0], z: pt(1)[1] },
      { archetype: 'reaper', isElite: false, x: pt(2)[0], z: pt(2)[1] },
      { archetype: 'arcanist', isElite: true, x: pt(3)[0], z: pt(3)[1] },
      { archetype: 'obelisk', isElite: false, x: pt(4)[0], z: pt(4)[1] },
      { archetype: 'sentinel', isElite: false, x: pt(5)[0], z: pt(5)[1] },
      { archetype: 'reaper', isElite: false, x: pt(6)[0], z: pt(6)[1] },
      { archetype: 'arcanist', isElite: false, x: pt(7)[0], z: pt(7)[1] },
    ];
  }

  if (biome === 1) {
    if (room === 0) {
      return [
        { archetype: 'sentinel', isElite: false, x: pt(0)[0], z: pt(0)[1] },
        { archetype: 'skitter', isElite: false, x: pt(1)[0], z: pt(1)[1] },
        { archetype: 'arcanist', isElite: false, x: pt(2)[0], z: pt(2)[1] },
        { archetype: 'reaper', isElite: true, x: pt(3)[0], z: pt(3)[1] },
        { archetype: 'obelisk', isElite: false, x: pt(4)[0], z: pt(4)[1] },
        { archetype: 'skitter', isElite: false, x: pt(5)[0], z: pt(5)[1] },
        { archetype: 'sentinel', isElite: false, x: pt(6)[0], z: pt(6)[1] },
        { archetype: 'arcanist', isElite: false, x: pt(7)[0], z: pt(7)[1] },
      ];
    }
    if (room === 1) {
      return [
        { archetype: 'sentinel', isElite: true, x: pt(0)[0], z: pt(0)[1] },
        { archetype: 'skitter', isElite: false, x: pt(1)[0], z: pt(1)[1] },
        { archetype: 'reaper', isElite: false, x: pt(2)[0], z: pt(2)[1] },
        { archetype: 'obelisk', isElite: false, x: pt(3)[0], z: pt(3)[1] },
        { archetype: 'arcanist', isElite: true, x: pt(4)[0], z: pt(4)[1] },
        { archetype: 'reaper', isElite: false, x: pt(5)[0], z: pt(5)[1] },
        { archetype: 'sentinel', isElite: false, x: pt(6)[0], z: pt(6)[1] },
        { archetype: 'arcanist', isElite: false, x: pt(7)[0], z: pt(7)[1] },
      ];
    }
    return [
      { archetype: 'reaper', isElite: true, x: pt(0)[0], z: pt(0)[1] },
      { archetype: 'sentinel', isElite: false, x: pt(1)[0], z: pt(1)[1] },
      { archetype: 'obelisk', isElite: false, x: pt(2)[0], z: pt(2)[1] },
      { archetype: 'sentinel', isElite: true, x: pt(3)[0], z: pt(3)[1] },
      { archetype: 'arcanist', isElite: false, x: pt(4)[0], z: pt(4)[1] },
      { archetype: 'reaper', isElite: true, x: pt(5)[0], z: pt(5)[1] },
      { archetype: 'obelisk', isElite: false, x: pt(6)[0], z: pt(6)[1] },
      { archetype: 'arcanist', isElite: false, x: pt(7)[0], z: pt(7)[1] },
    ];
  }

  // Биом 2: Astral Sanctum
  if (room === 0) {
    return [
      { archetype: 'arcanist', isElite: true, x: pt(0)[0], z: pt(0)[1] },
      { archetype: 'skitter', isElite: false, x: pt(1)[0], z: pt(1)[1] },
      { archetype: 'reaper', isElite: false, x: pt(2)[0], z: pt(2)[1] },
      { archetype: 'obelisk', isElite: false, x: pt(3)[0], z: pt(3)[1] },
      { archetype: 'sentinel', isElite: true, x: pt(4)[0], z: pt(4)[1] },
      { archetype: 'reaper', isElite: true, x: pt(5)[0], z: pt(5)[1] },
      { archetype: 'arcanist', isElite: false, x: pt(6)[0], z: pt(6)[1] },
      { archetype: 'skitter', isElite: false, x: pt(7)[0], z: pt(7)[1] },
    ];
  }
  if (room === 1) {
    return [
      { archetype: 'obelisk', isElite: true, x: pt(0)[0], z: pt(0)[1] },
      { archetype: 'reaper', isElite: false, x: pt(1)[0], z: pt(1)[1] },
      { archetype: 'arcanist', isElite: false, x: pt(2)[0], z: pt(2)[1] },
      { archetype: 'sentinel', isElite: true, x: pt(3)[0], z: pt(3)[1] },
      { archetype: 'arcanist', isElite: true, x: pt(4)[0], z: pt(4)[1] },
      { archetype: 'reaper', isElite: false, x: pt(5)[0], z: pt(5)[1] },
      { archetype: 'reaper', isElite: true, x: pt(6)[0], z: pt(6)[1] },
      { archetype: 'obelisk', isElite: false, x: pt(7)[0], z: pt(7)[1] },
    ];
  }
  return [
    { archetype: 'reaper', isElite: true, x: pt(0)[0], z: pt(0)[1] },
    { archetype: 'sentinel', isElite: true, x: pt(1)[0], z: pt(1)[1] },
    { archetype: 'obelisk', isElite: true, x: pt(2)[0], z: pt(2)[1] },
    { archetype: 'arcanist', isElite: true, x: pt(3)[0], z: pt(3)[1] },
    { archetype: 'reaper', isElite: true, x: pt(4)[0], z: pt(4)[1] },
    { archetype: 'obelisk', isElite: false, x: pt(5)[0], z: pt(5)[1] },
    { archetype: 'arcanist', isElite: false, x: pt(6)[0], z: pt(6)[1] },
    { archetype: 'sentinel', isElite: false, x: pt(7)[0], z: pt(7)[1] },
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
