import { BitReader, BitWriter, mulberry32 } from '@playnewgame/cartridge-core';

export const COLS = 18;
export const ROWS = 9;
export const CAPACITY = COLS * ROWS;
export const COLORS = 5;
export const INITIAL_LENGTH = 10;
export type Direction = 0 | 1 | 2 | 3; // right, down, left, up
export type Status = 0 | 1 | 2; // playing, collision, board filled
export const DX = [1, 0, -1, 0];
export const DY = [0, 1, 0, -1];
export const cell = (x: number, y: number): number => y * COLS + x;
export const cellX = (p: number): number => p % COLS;
export const cellY = (p: number): number => Math.floor(p / COLS);

export interface Fruit {
  cell: number;
  color: number;
}

/** Discrete deterministic snake simulation. Colors belong to segment indices, not board cells. */
export class SnakeState {
  body: number[] = [];
  colors: number[] = []; // body segment colors, excluding the fixed green head
  fruits: Fruit[] = [];
  direction: Direction = 0;
  turns: Direction[] = [];
  ticks = 0;
  score = 0;
  status: Status = 0;
  lastKeyMask = 0;
  readonly rng = mulberry32(0x4348524f);

  constructor() {
    this.reset();
  }

  reset(): void {
    this.body = [
      cell(12, 3),
      cell(11, 3),
      cell(10, 3),
      cell(9, 3),
      cell(8, 3),
      cell(8, 4),
      cell(8, 5),
      cell(7, 5),
      cell(6, 5),
      cell(5, 5),
    ];
    this.colors = [4, 3, 1, 0, 4, 2, 3, 1, 0];
    this.fruits = [
      { cell: cell(2, 1), color: 0 },
      { cell: cell(15, 1), color: 1 },
      { cell: cell(1, 4), color: 2 },
      { cell: cell(9, 7), color: 4 },
      { cell: cell(15, 7), color: 3 },
    ];
    this.ticks = 0;
    this.score = 0;
    this.status = 0;
    this.direction = 0;
    this.turns = [];
    this.lastKeyMask = 0;
    this.rng.state = 0x4348524f;
  }

  get interval(): number {
    return Math.max(6, 17 - Math.floor(this.score / 40));
  }

  queueTurn(dir: Direction): void {
    const planned = this.turns.at(-1) ?? this.direction;
    if (this.status !== 0 || this.turns.length >= 2 || dir === planned || (dir + 2) % 4 === planned)
      return;
    this.turns.push(dir);
  }

  step(): void {
    if (this.status !== 0) return;
    if (++this.ticks < this.interval) return;
    this.ticks = 0;
    this.direction = this.turns.shift() ?? this.direction;
    const x = cellX(this.body[0]) + DX[this.direction];
    const y = cellY(this.body[0]) + DY[this.direction];
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) {
      this.status = 1;
      return;
    }
    const next = cell(x, y);
    const eaten = this.fruits.findIndex((f) => f.cell === next);
    // Moving into the old tail is legal when it moves away this tick.
    const occupied = eaten >= 0 ? this.body : this.body.slice(0, -1);
    if (occupied.includes(next)) {
      this.status = 1;
      return;
    }
    this.body.unshift(next);
    if (eaten < 0) {
      this.body.pop();
      return;
    }
    const fruit = this.fruits[eaten];
    this.colors.push(fruit.color);
    this.score += 10;
    this.fruits.splice(eaten, 1);
    if (this.body.length === CAPACITY) {
      this.status = 2;
      return;
    }
    const occupiedCells = new Set([...this.body, ...this.fruits.map((f) => f.cell)]);
    const free: number[] = [];
    for (let p = 0; p < CAPACITY; p++) if (!occupiedCells.has(p)) free.push(p);
    if (free.length > 0)
      this.fruits.push({ cell: free[this.rng.int(0, free.length - 1)], color: fruit.color });
  }

  serialize(): Uint8Array {
    const w = new BitWriter();
    w.writeBits(1, 8);
    w.writeBits(this.rng.state, 32);
    w.writeBits(this.direction, 2);
    w.writeBits(this.turns.length, 2);
    for (const turn of this.turns) w.writeBits(turn, 2);
    w.writeBits(this.ticks, 5);
    w.writeBits(this.score, 11);
    w.writeBits(this.status, 2);
    w.writeBits(this.lastKeyMask, 4);
    w.writeBits(this.body.length, 8);
    for (const p of this.body) w.writeBits(p, 8);
    for (const color of this.colors) w.writeBits(color, 3);
    w.writeBits(this.fruits.length, 3);
    for (const f of this.fruits) {
      w.writeBits(f.cell, 8);
      w.writeBits(f.color, 3);
    }
    return w.toUint8Array();
  }

  deserialize(bytes: Uint8Array): void {
    const r = new BitReader(bytes);
    if (r.readBits(8) !== 1) throw new Error('Unsupported Chroma Snake state version');
    const seed = r.readBits(32);
    const direction = r.readBits(2) as Direction;
    const turnCount = r.readBits(2);
    if (turnCount > 2) throw new Error('Invalid turn queue');
    const turns = Array.from({ length: turnCount }, () => r.readBits(2) as Direction);
    const ticks = r.readBits(5);
    const score = r.readBits(11);
    const status = r.readBits(2) as Status;
    const keyMask = r.readBits(4);
    const length = r.readBits(8);
    if (
      length < INITIAL_LENGTH ||
      length > CAPACITY ||
      score !== (length - INITIAL_LENGTH) * 10 ||
      ticks >= Math.max(6, 17 - Math.floor(score / 40)) ||
      status > 2 ||
      (status === 2) !== (length === CAPACITY)
    )
      throw new Error('Invalid snake state');
    const body = Array.from({ length }, () => r.readBits(8));
    const colors = Array.from({ length: length - 1 }, () => r.readBits(3));
    const fruitCount = r.readBits(3);
    if (fruitCount > COLORS) throw new Error('Invalid fruit count');
    const fruits = Array.from({ length: fruitCount }, () => ({
      cell: r.readBits(8),
      color: r.readBits(3),
    }));
    const positions = [...body, ...fruits.map((f) => f.cell)];
    if (
      positions.some((p) => p >= CAPACITY) ||
      new Set(positions).size !== positions.length ||
      colors.some((c) => c >= COLORS) ||
      fruits.some((f) => f.color >= COLORS) ||
      new Set(fruits.map((f) => f.color)).size !== fruits.length
    )
      throw new Error('Invalid cells or colors');
    this.rng.state = seed;
    this.direction = direction;
    this.turns = turns;
    this.ticks = ticks;
    this.score = score;
    this.status = status;
    this.lastKeyMask = keyMask;
    this.body = body;
    this.colors = colors;
    this.fruits = fruits;
  }
}
