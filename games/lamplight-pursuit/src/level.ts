/**
 * Раскладка вертикальной подземной шахты-лабиринта (Lamplight Pursuit).
 * Детерминированно собирается по layoutSeed: стены, каменные ярусы, шахматные ступени-балки
 * без нависающих потолков (комфортный подъём обычными прыжками до маяка),
 * разрушаемые баррикады, колбы масла и сигнальный маяк на вершине шахты.
 */

import { mulberry32 } from '@playnewgame/cartridge-core';
import { BEACON_RADIUS, WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import { SOLID_BARRICADE, SOLID_BEAM, SOLID_STONE } from './render-types';

export interface SolidBlock {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: number;
  /** Индекс баррикады (0..N-1) для kind === SOLID_BARRICADE, иначе -1 */
  barricadeIndex: number;
}

export interface FlaskDef {
  x: number;
  y: number;
}

export interface BeaconDef {
  x: number;
  y: number;
  radius: number;
}

export interface LevelData {
  seed: number;
  width: number;
  height: number;
  solids: readonly SolidBlock[];
  barricadeCount: number;
  flasks: readonly FlaskDef[];
  beacon: BeaconDef;
}

export const MINE_WALL_THICKNESS = 48;

/**
 * Строит вертикальную шахту с шахматной лестницей пролётов (шаг вверх <= 90 px,
 * без глухих навесов над ступенями), чтобы до маяка можно было легко подняться обычными прыжками.
 * Центральная зона (y ~ 825..1365) сохраняет чистую композицию безопасного стартового кадра 960x540.
 */
export function buildMineLevel(seed: number): LevelData {
  const rng = mulberry32(seed >>> 0);
  const jitter = (maxAmp: number): number =>
    seed === 0x4c414d50 ? 0 : Math.round(rng.range(-maxAmp, maxAmp));

  const solids: SolidBlock[] = [];
  let barricadeCount = 0;

  const addStone = (x: number, y: number, w: number, h: number): void => {
    solids.push({ x, y, w, h, kind: SOLID_STONE, barricadeIndex: -1 });
  };
  const addBeam = (x: number, y: number, w: number, h: number): void => {
    solids.push({ x, y, w, h, kind: SOLID_BEAM, barricadeIndex: -1 });
  };
  const addBarricade = (x: number, y: number, w: number, h: number): void => {
    solids.push({ x, y, w, h, kind: SOLID_BARRICADE, barricadeIndex: barricadeCount++ });
  };

  // 1. Внешние стены шахты
  addStone(0, 0, MINE_WALL_THICKNESS, WORLD_HEIGHT);
  addStone(WORLD_WIDTH - MINE_WALL_THICKNESS, 0, MINE_WALL_THICKNESS, WORLD_HEIGHT);
  addStone(0, 0, WORLD_WIDTH, MINE_WALL_THICKNESS);
  addStone(0, WORLD_HEIGHT - MINE_WALL_THICKNESS, WORLD_WIDTH, MINE_WALL_THICKNESS);

  // 2. Ярус 6 (дно шахты, шаг от пола 1752 -> 1666 = 86 px)
  addStone(48, 1666, 312, 28);
  addBeam(480 + jitter(12), 1656, 220, 20);
  addStone(830, 1666, 290, 28);
  addStone(1200, 1650, 192, 28);
  // Ступень 6 -> 5 в открытом окне между платформами
  addBeam(700, 1568, 160, 18);

  // 3. Ярус 5 (нижняя галерея, y = 1468..1480)
  addStone(48, 1480, 290, 26);
  addStone(420, 1468, 260, 26);
  addStone(880, 1470, 320, 26);
  // Ступень 5 -> 4 в открытом центрально-правом окне
  addBeam(710, 1378, 150, 18);

  // 4. Ярус 4 (нижняя часть кадра-витрины, y = 1275..1290)
  addStone(48, 1290, 470, 28);
  addBeam(590, 1280, 190, 18); // балка в провале — ловит свет и тени
  addStone(850, 1275, 340, 28);
  // Левый выход из провала вверх на Ярус 3 (в открытом окне x < 260)
  addBeam(68, 1202, 160, 20);

  // 5. Ярус 3 (ГЛАВНЫЙ ПРОЛЁТ СТОП-КАДРА, y = 1104..1124)
  // Левый разрушенный ярус (стартовая платформа героя)
  addStone(260, 1124, 355, 30);
  // Правый разрушенный ярус (комфортный перепрыг 170 px через провал 615..785)
  addStone(785, 1104, 363, 30);
  // Крайняя правая ниша с колбой за баррикадой
  addStone(1200, 1110, 192, 28);
  // Две фланговые ступени Ярус 3 -> Ярус 2 в открытых проёмах без навеса (шаг <= 86 px)
  addBeam(88, 1038, 165, 20);
  addBeam(1190, 1022, 175, 20);

  // 6. Ярус 2 (верхняя часть кадра-витрины: балки и фланги, y = 916..956)
  addBeam(300, 956, 250, 20);
  addBeam(610, 916, 170, 18); // верхняя балка над провалом для теней от фонаря
  addStone(855, 944, 305, 26);
  // Шахматные ступени Ярус 2 -> Ярус 1 в открытых боковых проёмах (вне центра стартового кадра)
  addBeam(92, 868, 150, 18);
  addBeam(1145, 856, 165, 18);

  // 7. Ярус 1 (верхняя шахта, y = 768..778 — открытые фланги по краям для свободного подъёма)
  addStone(255, 778, 285, 28);
  addStone(810, 768, 300, 28);
  // Центральная вертикальная стена для быстрого wall-jump шортката между ярусами 1 и 0
  addStone(665, 596, 28, 166);
  // Шахматные ступени Ярус 1 -> Ярус 0 в открытых боковых проёмах (шаг <= 88 px)
  addBeam(72, 690, 165, 18);
  addBeam(1135, 680, 175, 18);

  // 8. Ярус 0 (предвершинный ярус, y = 592..602 — открытый центр x = 560..810!)
  addStone(255, 602, 305, 28);
  addStone(810, 592, 310, 28);
  // Центральная ступень Ярус 0 -> Предкамерные балки (в открытом центре, шаг <= 90 px)
  addBeam(590 + jitter(10), 512, 180, 18);

  // 9. Предкамерные балки (y = 424 — открытый центр над ступенью и открытые фланги у стен)
  addBeam(275, 424, 280, 20);
  addBeam(805, 424, 280, 20);
  // Симметричная лестница-ступени к Залу сигнального маяка в открытых проёмах (шаг <= 88 px)
  addBeam(325, 338, 160, 18);
  addBeam(955, 338, 160, 18);

  // 10. Зал сигнального маяка (вершина шахты, y = 250)
  addStone(510, 250, 420, 28);

  // 11. Четыре сжигаемых/разрушаемых баррикады (открывают шорткаты и ниши с маслом)
  addBarricade(1148, 1020, 22, 84); // к правой нише с колбой на ярусе 3
  addBarricade(518, 694, 22, 84); // восточный край яруса 1 слева
  addBarricade(1098, 508, 22, 84); // восточный край яруса 0 справа
  addBarricade(518, 166, 22, 84); // западная створка у сигнального маяка (восточный вход открыт)

  // 12. Колбы масла (8 штук вдоль всего подъёма к маяку)
  const flasks: FlaskDef[] = [
    { x: 920, y: 1076 }, // видна на правом уступе в стартовом кадре!
    { x: 1310, y: 1082 }, // в правой нише за баррикадой #0
    { x: 165, y: 1262 }, // нижне-левая галерея
    { x: 1080, y: 1442 }, // глубокий юго-восток
    { x: 695, y: 888 }, // на высокой балке над провалом
    { x: 350, y: 750 }, // ярус 1 слева
    { x: 960, y: 564 }, // ярус 0 справа
    { x: 935, y: 396 }, // предкамерная балка перед залом маяка
  ];

  // 13. Сигнальный маяк наверху
  const beacon: BeaconDef = {
    x: 720,
    y: 250 - BEACON_RADIUS,
    radius: BEACON_RADIUS,
  };

  return {
    seed: seed >>> 0,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    solids,
    barricadeCount,
    flasks,
    beacon,
  };
}

/**
 * Проверяет, твёрдый ли блок в текущий момент (баррикада перестаёт быть преградой при intact <= 0.05).
 */
export function isSolidActive(block: SolidBlock, barricadeIntact: ArrayLike<number>): boolean {
  if (block.barricadeIndex < 0) return true;
  return (barricadeIntact[block.barricadeIndex] ?? 0) > 0.05;
}
