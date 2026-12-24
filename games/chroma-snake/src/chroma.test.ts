import { describe, expect, it } from 'vitest';
import { centerOf, gestureDirection } from './layout';
import { CAPACITY, SnakeState, cell } from './state';

function move(s: SnakeState): void {
  for (let i = 0, n = s.interval - s.ticks; i < n; i++) s.step();
}

describe('Chroma Snake', () => {
  it('starts with a colorful, valid snake and five distinct fruits', () => {
    const s = new SnakeState();
    expect(s.colors).toHaveLength(s.body.length - 1);
    expect(new Set(s.colors).size).toBe(5);
    expect(new Set([...s.body, ...s.fruits.map((f) => f.cell)]).size).toBe(15);
  });

  it('moves without changing segment colors and grows a matching tail when eating', () => {
    const s = new SnakeState();
    const colors = [...s.colors];
    move(s);
    expect(s.body[0]).toBe(cell(13, 3));
    expect(s.colors).toEqual(colors);
    s.fruits[0] = { cell: cell(14, 3), color: 0 };
    const tail = s.body.at(-1);
    move(s);
    expect(s.body.at(-1)).toBe(tail);
    expect(s.colors).toEqual([...colors, 0]);
    expect(s.score).toBe(10);
    expect(s.fruits).toHaveLength(5);
    expect(s.fruits.some((f) => s.body.includes(f.cell))).toBe(false);
  });

  it('ignores reversals, buffers two valid turns, and collides with a wall', () => {
    const s = new SnakeState();
    s.queueTurn(2);
    expect(s.turns).toEqual([]);
    s.queueTurn(3);
    s.queueTurn(2);
    s.queueTurn(1);
    expect(s.turns).toEqual([3, 2]);
    move(s);
    expect(s.body[0]).toBe(cell(12, 2));
    move(s);
    expect(s.body[0]).toBe(cell(11, 2));
    const straight = new SnakeState();
    for (let i = 0; i < 6; i++) move(straight);
    expect(straight.status).toBe(1);
  });

  it('allows entering the vacated tail but not any other body segment', () => {
    const s = new SnakeState();
    s.body = [cell(1, 1), cell(1, 2), cell(2, 2), cell(2, 1)];
    s.colors = [0, 1, 2];
    s.fruits = [];
    move(s);
    expect(s.status).toBe(0);
    expect(s.body[0]).toBe(cell(2, 1));
    s.body = [cell(1, 1), cell(1, 2), cell(2, 2), cell(2, 1), cell(3, 1)];
    move(s);
    expect(s.status).toBe(1);
  });

  it('wins when the last free cell is filled', () => {
    const s = new SnakeState();
    s.body = [cell(0, 0), ...Array.from({ length: CAPACITY - 2 }, (_, i) => i + 2)];
    s.colors = new Array<number>(CAPACITY - 2).fill(0);
    s.fruits = [{ cell: cell(1, 0), color: 4 }];
    move(s);
    expect(s.status).toBe(2);
    expect(s.body).toHaveLength(CAPACITY);
    expect(s.colors.at(-1)).toBe(4);
  });

  it('restores RNG, timers, queued turns and state byte-for-byte, then stays deterministic', () => {
    const a = new SnakeState();
    a.fruits[0] = { cell: cell(13, 3), color: 0 };
    move(a);
    a.queueTurn(3);
    for (let i = 0; i < 7; i++) a.step();
    const b = new SnakeState();
    b.deserialize(a.serialize());
    expect(b.serialize()).toEqual(a.serialize());
    for (let i = 0; i < 200; i++) {
      if (i % 23 === 0) {
        const dir = ([0, 1, 2, 3] as const)[Math.floor(i / 23) % 4];
        a.queueTurn(dir);
        b.queueTurn(dir);
      }
      a.step();
      b.step();
      expect(b.serialize()).toEqual(a.serialize());
    }
    expect(a.serialize().length).toBeLessThan(8192);
  });

  it('derives turns from a swipe or a tap relative to the head', () => {
    const p = cell(12, 3),
      [x, y] = centerOf(p);
    expect(gestureDirection([x, y - 100], [x, y - 100], p)).toBe(3);
    expect(gestureDirection([x + 60, y], [x + 60, y], p)).toBe(0);
    expect(gestureDirection([40, 50], [40, 120], p)).toBe(1);
    expect(gestureDirection([140, 50], [40, 50], p)).toBe(2);
    expect(gestureDirection([x, y], [x, y], p)).toBe(null);
  });
});
