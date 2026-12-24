export const MAP_W = 19;
export const MAP_H = 15;
export const WIDTH = 960;
export const HEIGHT = 540;
export const LOW_W = 320;
export const LOW_H = 180;
export const VIEW_H = 160;
export const FOCAL = 190;
export const MAX_ENEMIES = 10;
export const MAX_PROJECTILES = 16;
export const MAX_SPRITES = 36;

export type EnemyKind = 0 | 1 | 2; // ash stalker, skitter, wailer
export type PickupKind = 0 | 1; // cells, medkit
type Room = readonly [number, number, number, number];
type Spawn = readonly [number, number, EnemyKind];
type Supply = readonly [number, number, PickupKind];
interface Layout {
  name: string;
  rooms: readonly Room[];
  columns: readonly [number, number][];
  fixtures: readonly [number, number][];
  start: readonly [number, number, number];
  exit: readonly [number, number];
  enemies: readonly Spawn[];
  pickups: readonly Supply[];
}

const layouts: Layout[] = [
  {
    name: 'INTAKE',
    rooms: [
      [1, 7, 5, 7],
      [5, 5, 11, 9],
      [8, 2, 9, 5],
      [6, 1, 13, 3],
      [8, 9, 9, 12],
      [7, 11, 16, 13],
      [13, 8, 16, 13],
      [12, 8, 13, 9],
    ],
    columns: [
      [10, 5],
      [10, 9],
      [14, 12],
    ],
    fixtures: [
      [12, 7],
      [10, 0],
      [10, 10],
    ],
    start: [2.5, 7.5, 0],
    exit: [17, 11],
    enemies: [
      [7.9, 7.72, 0],
      [8.5, 2.6, 1],
      [12.5, 2.5, 2],
      [14.5, 10.5, 1],
      [12.5, 12.5, 0],
    ],
    pickups: [
      [6.5, 8.6, 0],
      [7.5, 2.5, 1],
      [11.5, 12.5, 0],
      [15.5, 9.5, 1],
    ],
  },
  {
    name: 'COLD WARD',
    rooms: [
      [1, 7, 4, 7],
      [4, 5, 8, 9],
      [7, 2, 8, 5],
      [5, 1, 13, 3],
      [8, 7, 14, 7],
      [12, 5, 17, 9],
      [15, 2, 16, 5],
      [12, 1, 17, 3],
      [6, 9, 7, 12],
      [3, 11, 9, 13],
      [9, 12, 15, 12],
      [14, 9, 15, 12],
    ],
    columns: [
      [6, 5],
      [6, 9],
      [14, 5],
      [16, 9],
    ],
    fixtures: [
      [9, 5],
      [9, 9],
      [18, 7],
      [11, 3],
      [12, 13],
    ],
    start: [2.5, 7.5, 0],
    exit: [2, 12],
    enemies: [
      [6.9, 7.6, 0],
      [7.5, 2.5, 1],
      [13.5, 2.5, 2],
      [15.5, 6.5, 0],
      [15.5, 8.5, 1],
      [13.5, 12.5, 2],
      [6.5, 12.5, 0],
    ],
    pickups: [
      [5.5, 8.5, 0],
      [11.5, 2.5, 0],
      [16.5, 6.5, 1],
      [10.5, 12.5, 1],
      [4.5, 12.5, 0],
    ],
  },
  {
    name: 'SIGNAL VAULT',
    rooms: [
      [1, 7, 5, 7],
      [5, 4, 10, 10],
      [8, 1, 9, 4],
      [7, 1, 16, 3],
      [10, 6, 13, 8],
      [13, 4, 17, 10],
      [15, 2, 16, 4],
      [8, 10, 9, 13],
      [7, 12, 16, 13],
      [14, 10, 15, 12],
    ],
    columns: [
      [6, 5],
      [6, 9],
      [9, 5],
      [9, 9],
      [14, 5],
      [14, 9],
      [16, 5],
      [16, 9],
    ],
    fixtures: [
      [11, 5],
      [11, 9],
      [18, 6],
      [12, 0],
      [12, 14],
    ],
    start: [2.5, 7.5, 0],
    exit: [18, 7],
    enemies: [
      [7.7, 7.75, 0],
      [8.5, 2.5, 1],
      [13.5, 2.5, 2],
      [11.5, 6.8, 1],
      [15.5, 6.3, 2],
      [15.5, 8.8, 0],
      [12.5, 12.5, 2],
      [8.5, 12.5, 1],
      [16.5, 3.5, 0],
    ],
    pickups: [
      [5.6, 8.5, 0],
      [9.5, 2.5, 1],
      [12.5, 7.8, 0],
      [15.5, 9.8, 1],
      [9.5, 12.5, 0],
      [16.5, 12.5, 1],
    ],
  },
];

export interface Level extends Layout {
  readonly map: Uint8Array;
}

function makeLevel(layout: Layout, index: number): Level {
  const map = new Uint8Array(MAP_W * MAP_H).fill(index === 1 ? 3 : 1);
  for (const [x0, y0, x1, y1] of layout.rooms) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) map[y * MAP_W + x] = 0;
  }
  for (const [x, y] of layout.columns) map[y * MAP_W + x] = 2;
  for (const [x, y] of layout.fixtures) if (map[y * MAP_W + x] !== 0) map[y * MAP_W + x] = 5;
  // Rusty central wall behind the first chamber makes the opening identifiable.
  if (index === 0)
    for (let y = 5; y <= 7; y++) if (map[y * MAP_W + 12] === 1) map[y * MAP_W + 12] = 2;
  map[layout.exit[1] * MAP_W + layout.exit[0]] = 4;
  return { ...layout, map };
}

export const LEVELS: readonly Level[] = layouts.map(makeLevel);
export const tile = (level: Level, x: number, y: number): number =>
  x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? 1 : level.map[y * MAP_W + x];

export function walkable(level: Level, x: number, y: number, radius = 0.18): boolean {
  return (
    tile(level, Math.floor(x - radius), Math.floor(y - radius)) === 0 &&
    tile(level, Math.floor(x + radius), Math.floor(y - radius)) === 0 &&
    tile(level, Math.floor(x - radius), Math.floor(y + radius)) === 0 &&
    tile(level, Math.floor(x + radius), Math.floor(y + radius)) === 0
  );
}

export function visible(level: Level, x: number, y: number, tx: number, ty: number): boolean {
  const dx = tx - x,
    dy = ty - y,
    n = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 10));
  for (let i = 1; i < n; i++)
    if (tile(level, Math.floor(x + (dx * i) / n), Math.floor(y + (dy * i) / n)) !== 0) return false;
  return true;
}
