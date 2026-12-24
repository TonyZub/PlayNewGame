import { COLS, ROWS, cellX, cellY, type Direction } from './state';

export const WIDTH = 960;
export const HEIGHT = 540;
export const TILE = 51.5;
export const BOARD_X = (WIDTH - COLS * TILE) / 2;
export const BOARD_Y = 48;
export const BOARD_W = COLS * TILE;
export const BOARD_H = ROWS * TILE;

export function centerOf(p: number): [number, number] {
  return [BOARD_X + (cellX(p) + 0.5) * TILE, BOARD_Y + (cellY(p) + 0.5) * TILE];
}

export function vectorDirection(dx: number, dy: number): Direction {
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy >= 0 ? 1 : 3;
}

/** Long gestures use displacement; taps steer relative to the current head position. */
export function gestureDirection(
  start: readonly [number, number],
  end: readonly [number, number],
  head: number,
): Direction | null {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (Math.hypot(dx, dy) >= 21) return vectorDirection(dx, dy);
  const [hx, hy] = centerOf(head);
  const tx = end[0] - hx;
  const ty = end[1] - hy;
  if (Math.hypot(tx, ty) < TILE * 0.24) return null;
  return vectorDirection(tx, ty);
}
