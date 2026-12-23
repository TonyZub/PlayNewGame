/**
 * Раскладка вертикальной подземной шахты-лабиринта (Lamplight Pursuit).
 * Детерминированно собирается по layoutSeed: стены, каменные ярусы, балки,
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

const WALL = 48;

/**
 * Строит вертикальную шахту: 6 ярусов от глубины (y ~ 1660) к сигнальному маяку (y ~ 170).
 * Центральная зона (y ~ 820..1360) выверена под стартовый стоп-кадр-витрину:
 * два разрушенных яруса по краям провала, несущие балки для теней и обходные маршруты.
 */
export function buildMineLevel(seed: number): LevelData {
  const rng = mulberry32(seed >>> 0);
  // Лёгкий детерминированный сдвиг второстепенных уступов при альтернативном зерне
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
  addStone(0, 0, WALL, WORLD_HEIGHT);
  addStone(WORLD_WIDTH - WALL, 0, WALL, WORLD_HEIGHT);
  addStone(0, 0, WORLD_WIDTH, WALL);
  addStone(0, WORLD_HEIGHT - WALL, WORLD_WIDTH, WALL);

  // 2. Ярус 6 (дно шахты, y = 1600..1752)
  addStone(48, 1610, 340, 28);
  addBeam(470 + jitter(12), 1590, 220, 20);
  addStone(770, 1620, 270, 28);
  addStone(1110, 1570, 282, 28);

  // 3. Ярус 5 (нижняя галерея, y = 1410..1460)
  addStone(48, 1440, 250, 26);
  addStone(370, 1430, 310, 26);
  addBeam(760 + jitter(10), 1445, 210, 20);
  addStone(1040, 1415, 352, 26);
  // Опорная колонна для wall-jump справа внизу
  addStone(1240, 1265, 28, 150);

  // 4. Ярус 4 (нижняя часть кадра-витрины, y = 1260..1310)
  addStone(48, 1290, 470, 28);
  addBeam(590, 1280, 190, 18); // балка в провале — ловит свет и тени
  addStone(850, 1275, 340, 28);

  // 5. Ярус 3 (ГЛАВНЫЙ ПРОЛЁТ СТОП-КАДРА, y = 1100..1130)
  // Левый разрушенный ярус (отсюда прыгает преследователь #0)
  addStone(260, 1124, 340, 30);
  // Правый разрушенный ярус (туда летит герой над провалом 600..808)
  addStone(808, 1104, 340, 30);
  // Крайняя правая ниша с колбой за баррикадой
  addStone(1200, 1110, 192, 28);
  // Левая шахтная стена-ступень для wall-jump вверх
  addStone(48, 1120, 150, 26);
  addStone(220, 955, 28, 169);

  // 6. Ярус 2 (верхняя часть кадра-витрины: балки и фланги, y = 930..960)
  addBeam(320, 956, 230, 20);
  addBeam(610, 916, 170, 18); // верхняя балка над провалом для теней от фонаря
  addStone(860, 944, 300, 26);
  addStone(1210, 920, 182, 26);

  // 7. Ярус 1 (верхняя шахта, y = 740..780)
  addStone(48, 770, 320, 28);
  addBeam(440 + jitter(14), 760, 230, 20);
  addStone(740, 750, 260, 28);
  addStone(1070, 775, 322, 28);
  // Центральная вертикальная стена для wall-jump подъёма к ярусу 0
  addStone(680, 580, 30, 170);

  // 8. Ярус 0 (предвершинный ярус, y = 555..590)
  addStone(48, 590, 280, 28);
  addStone(390, 575, 250, 28);
  addBeam(760 + jitter(10), 580, 220, 20);
  addStone(1050, 565, 342, 28);

  // 9. Предкамерные балки (y = 390..410)
  addBeam(240, 405, 230, 20);
  addStone(540, 395, 360, 26);
  addBeam(970, 405, 230, 20);

  // 10. Зал сигнального маяка (вершина шахты, y = 235)
  addStone(510, 235, 420, 30);

  // 11. Четыре сжигаемых/разрушаемых баррикады (открывают шорткаты и ниши с маслом)
  addBarricade(1148, 1020, 22, 84); // к правой нише с колбой на ярусе 3
  addBarricade(368, 686, 22, 84); // шорткат на ярусе 1 слева
  addBarricade(1028, 481, 22, 84); // проход справа на ярусе 0
  addBarricade(518, 151, 22, 84); // западная створка у сигнального маяка

  // 12. Колбы масла (8 штук по всей высоте шахты)
  const flasks: FlaskDef[] = [
    { x: 920, y: 1076 }, // видна на правом уступе в стартовом кадре!
    { x: 1310, y: 1082 }, // в правой нише за баррикадой #0
    { x: 165, y: 1262 }, // нижне-левая галерея
    { x: 1120, y: 1387 }, // глубокий юго-восток
    { x: 695, y: 888 }, // на высокой балке над провалом
    { x: 190, y: 742 }, // ярус 1 слева
    { x: 1220, y: 537 }, // ярус 0 справа
    { x: 720, y: 367 }, // прямо под залом маяка
  ];

  // 13. Сигнальный маяк наверху
  const beacon: BeaconDef = {
    x: 720,
    y: 235 - BEACON_RADIUS,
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
