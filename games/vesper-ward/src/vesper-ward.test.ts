import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputSnapshot } from '@playnewgame/cartridge-core';
import { createGame } from './index';
import { LEVELS, MAP_W, tile, walkable } from './levels';
import { SAFE_TICKS, WardState } from './state';

const input = (
  keys: string[] = [],
  pointerX = 0.5,
  pointerButtons = 0,
  isTouch = false,
): InputSnapshot => ({
  keysDown: new Set(keys),
  pointerX,
  pointerY: 0.5,
  pointerButtons,
  wheelDelta: 0,
  isTouch,
});

describe('Vesper Ward cartridge', () => {
  it('every stage has traversable enemy, supply, spawn and gate locations', () => {
    for (const l of LEVELS) {
      const [sx, sy] = l.start;
      const start = Math.floor(sy) * MAP_W + Math.floor(sx);
      const seen = new Set([start]),
        queue = [start];
      for (let i = 0; i < queue.length; i++) {
        const p = queue[i],
          x = p % MAP_W,
          y = Math.floor(p / MAP_W);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx,
            ny = y + dy,
            n = ny * MAP_W + nx;
          if (tile(l, nx, ny) === 0 && !seen.has(n)) {
            seen.add(n);
            queue.push(n);
          }
        }
      }
      for (const [x, y] of [...l.enemies, ...l.pickups]) {
        expect(walkable(l, x, y, 0.17), l.name + ' invalid spawn ' + x + ',' + y).toBe(true);
        expect(
          seen.has(Math.floor(y) * MAP_W + Math.floor(x)),
          l.name + ' unreachable spawn ' + x + ',' + y,
        ).toBe(true);
      }
      const [gx, gy] = l.exit;
      expect(
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => seen.has((gy + dy) * MAP_W + gx + dx)),
      ).toBe(true);
    }
  });

  it('starts safely for at least 180 idle ticks and resets', () => {
    const g = createGame();
    const start = g.serializeState();
    for (let i = 0; i < 180; i++) g.step(FIXED_DT, input());
    expect(g.getStatusOverlay?.()).toBeNull();
    g.onRestart?.();
    expect(g.serializeState()).toEqual(start);
    expect(g.meta.touchControls).toBe('dpad');
  });

  it('a shot hits the opening stalker, consumes one cell, and can defeat it', () => {
    const s = new WardState();
    expect(s.enemies[0].hp).toBe(2);
    s.step(FIXED_DT, input(['Space']));
    expect(s.enemies[0].hp).toBe(1);
    expect(s.ammo).toBe(23);
    for (let i = 0; i < 16; i++) s.step(FIXED_DT, input(['Space']));
    expect(s.enemies[0].hp).toBe(0);
    expect(s.remaining).toBe(4);
    expect(s.ammo).toBe(22);
  });

  it('wall collision prevents moving through solids; touch and keyboard can turn', () => {
    const s = new WardState();
    for (let i = 0; i < 140; i++) s.step(FIXED_DT, input(['KeyS']));
    expect(s.x).toBeGreaterThanOrEqual(1.21);
    expect(s.x).toBeLessThan(1.5);
    const angle = s.angle;
    for (let i = 0; i < 20; i++) s.step(FIXED_DT, input(['ArrowRight']));
    expect(s.angle).toBeGreaterThan(angle + 0.5);
    const angle2 = s.angle;
    s.step(FIXED_DT, input([], 0.4, 1, true));
    s.step(FIXED_DT, input([], 0.5, 1, true));
    expect(s.angle).toBeGreaterThan(angle2 + 0.19);
  });

  it('wailers launch projectiles; active enemies, timers, RNG and bolts restore byte-identically for 300 ticks', () => {
    const a = new WardState();
    a.x = Math.fround(9.5);
    a.y = Math.fround(2.5);
    a.tick = SAFE_TICKS;
    a.step(FIXED_DT, input());
    expect(a.bolts.length).toBeGreaterThan(0);
    const snap = a.serialize();
    expect(snap.length).toBeLessThanOrEqual(8192);
    const b = new WardState();
    b.deserialize(snap);
    expect(b.serialize()).toEqual(snap);
    for (let i = 0; i < 300; i++) {
      const k =
        i % 100 < 35
          ? ['KeyW', 'Space']
          : i % 100 < 70
            ? ['ArrowRight', 'Space']
            : ['KeyS', 'Space'];
      const inp = input(k, 0.5 + Math.sin(i * 0.05) * 0.15, i % 100 > 70 ? 1 : 0, true);
      a.step(FIXED_DT, inp);
      b.step(FIXED_DT, inp);
      expect(b.serialize()).toEqual(a.serialize());
    }
    expect(a.serialize().length).toBeLessThan(8192);
  });

  it('the cartridge contract itself round-trips after ongoing play', () => {
    const a = createGame(),
      b = createGame();
    for (let i = 0; i < 100; i++) a.step(FIXED_DT, input(i < 40 ? ['Space'] : ['ArrowUp']));
    b.deserializeState(a.serializeState());
    expect(b.serializeState()).toEqual(a.serializeState());
    for (let i = 0; i < 300; i++) {
      const inp = input(i % 60 < 30 ? ['ArrowRight', 'Space'] : ['ArrowUp']);
      a.step(FIXED_DT, inp);
      b.step(FIXED_DT, inp);
    }
    expect(b.serializeState()).toEqual(a.serializeState());
  });

  it('exit stays sealed until all enemies are defeated, then advances through every stage', () => {
    const s = new WardState();
    for (let j = 0; j < 3; j++) {
      expect(s.levelIndex).toBe(j);
      const [gx, gy] = s.level.exit;
      const delta = j === 1 ? 1 : -1;
      s.x = Math.fround(gx + 0.5 + delta);
      s.y = Math.fround(gy + 0.5);
      s.step(FIXED_DT, input());
      expect(s.status).toBe(0);
      s.enemies.forEach((e) => (e.hp = 0));
      s.step(FIXED_DT, input());
      expect(s.status).toBe(j === 2 ? 3 : 2);
      const g = createGame();
      g.deserializeState(s.serialize());
      expect(g.getStatusOverlay?.()?.title).toBe(j === 2 ? 'Signal extinguished' : 'Ward cleared');
      s.action();
    }
    expect(s.levelIndex).toBe(0);
    expect(s.status).toBe(0);
  });

  it('desktop mouse turns camera without holding LMB or firing, with soft 360-degree edge turn', () => {
    const s = new WardState();
    const startAmmo = s.ammo;
    const startAngle = s.angle;

    // First tick seeds pointerX even near the left edge without jumping or edge-turning
    s.step(FIXED_DT, input([], 0.04, 0, false));
    for (let i = 0; i < 15; i++) s.step(FIXED_DT, input([], 0.04, 0, false));
    expect(s.angle).toBe(startAngle);
    expect(s.ammo).toBe(startAmmo);

    // Moving the mouse right turns the camera without LMB and without spending ammo
    s.step(FIXED_DT, input([], 0.25, 0, false));
    s.step(FIXED_DT, input([], 0.35, 0, false));
    expect(s.angle).toBeGreaterThan(startAngle + 0.3);
    expect(s.ammo).toBe(startAmmo);

    // Moving the mouse left turns back without firing
    const afterRight = s.angle;
    s.step(FIXED_DT, input([], 0.25, 0, false));
    expect(s.angle).toBeLessThan(afterRight - 0.15);
    expect(s.ammo).toBe(startAmmo);

    // Soft right-edge turn rotates continuously without LMB or Pointer Lock
    s.step(FIXED_DT, input([], 0.96, 0, false));
    const rightEdgeStart = s.angle;
    for (let i = 0; i < 30; i++) s.step(FIXED_DT, input([], 0.96, 0, false));
    const rightDelta = (s.angle - rightEdgeStart + 2 * Math.PI) % (2 * Math.PI);
    expect(rightDelta).toBeGreaterThan(0.45);
    expect(rightDelta).toBeLessThan(1.5);
    expect(s.ammo).toBe(startAmmo);

    // Soft left-edge turn rotates continuously in the opposite direction
    s.step(FIXED_DT, input([], 0.04, 0, false));
    const leftEdgeStart = s.angle;
    for (let i = 0; i < 30; i++) s.step(FIXED_DT, input([], 0.04, 0, false));
    const leftDelta = (leftEdgeStart - s.angle + 2 * Math.PI) % (2 * Math.PI);
    expect(leftDelta).toBeGreaterThan(0.45);
    expect(leftDelta).toBeLessThan(1.5);
    expect(s.ammo).toBe(startAmmo);

    // Returning mouse to the center stops edge turning
    s.step(FIXED_DT, input([], 0.5, 0, false));
    const centerAngle = s.angle;
    for (let i = 0; i < 20; i++) s.step(FIXED_DT, input([], 0.5, 0, false));
    expect(s.angle).toBe(centerAngle);

    // Q/E keyboard turning and LMB click firing keep working on desktop
    for (let i = 0; i < 15; i++) s.step(FIXED_DT, input(['KeyE'], 0.5, 0, false));
    expect(s.angle).not.toBe(centerAngle);
    s.step(FIXED_DT, input([], 0.5, 1, false));
    expect(s.ammo).toBe(startAmmo - 1);
    expect(s.events).toContain('shot');
  });

  it('touch drag aims smoothly without accidental shots, while virtual D-pad turns and Action fires', () => {
    const s = new WardState();
    const startAmmo = s.ammo;
    const startAngle = s.angle;

    // Initial touch down anchors pointer without jumping or shooting
    s.step(FIXED_DT, input([], 0.3, 1, true));
    expect(s.angle).toBe(startAngle);
    expect(s.ammo).toBe(startAmmo);

    // Dragging finger across the view rotates camera without firing
    s.step(FIXED_DT, input([], 0.42, 1, true));
    s.step(FIXED_DT, input([], 0.54, 1, true));
    expect(s.angle).toBeGreaterThan(startAngle + 0.35);
    expect(s.ammo).toBe(startAmmo);

    // Lifting finger near screen edge does not trigger desktop edge-turn
    const afterDrag = s.angle;
    for (let i = 0; i < 30; i++) s.step(FIXED_DT, input([], 0.96, 0, true));
    expect(s.angle).toBe(afterDrag);
    expect(s.ammo).toBe(startAmmo);

    // Virtual D-pad Left/Right turn and Space (Action) fires
    for (let i = 0; i < 15; i++) s.step(FIXED_DT, input(['ArrowLeft'], 0.96, 0, true));
    expect(s.angle).not.toBe(afterDrag);
    const afterLeft = s.angle;
    for (let i = 0; i < 15; i++) s.step(FIXED_DT, input(['ArrowRight'], 0.96, 0, true));
    const rightTurnDelta = (s.angle - afterLeft + 2 * Math.PI) % (2 * Math.PI);
    expect(rightTurnDelta).toBeCloseTo(15 * 1.95 * FIXED_DT, 2);
    expect(s.angle).toBeCloseTo(afterDrag, 2);

    s.step(FIXED_DT, input(['Space'], 0.96, 0, true));
    expect(s.ammo).toBe(startAmmo - 1);
    expect(s.events).toContain('shot');
  });

  it('desktop mouse look + edge turn round-trips byte-identically across 300 ticks', () => {
    const a = createGame(),
      b = createGame();
    // Move mouse into edge zone before quicksave
    a.step(FIXED_DT, input([], 0.5, 0, false));
    for (let i = 0; i < 30; i++) {
      a.step(FIXED_DT, input(['KeyW'], 0.5 + (i + 1) * 0.015, 0, false));
    }
    const snap = a.serializeState();
    b.deserializeState(snap);
    expect(b.serializeState()).toEqual(snap);

    for (let i = 0; i < 300; i++) {
      const px = i < 90 ? 0.95 : i < 180 ? 0.05 : 0.5 + Math.sin(i * 0.07) * 0.25;
      const keys = i % 50 < 20 ? ['KeyW'] : i % 50 === 25 ? ['Space'] : [];
      const inp = input(keys, px, 0, false);
      a.step(FIXED_DT, inp);
      b.step(FIXED_DT, inp);
      expect(b.serializeState()).toEqual(a.serializeState());
    }
  });

  it('empty cells regenerate one emergency shot and health supply is collected only when useful', () => {
    const s = new WardState();
    s.ammo = 0;
    for (let i = 0; i < 88; i++) s.step(FIXED_DT, input());
    expect(s.ammo).toBe(1);
    const med = s.level.pickups.findIndex((p) => p[2] === 1);
    const [x, y] = s.level.pickups[med];
    s.x = Math.fround(x);
    s.y = Math.fround(y);
    s.step(FIXED_DT, input());
    expect(s.pickups[med]).toBe(false);
    s.health = 55;
    s.step(FIXED_DT, input());
    expect(s.health).toBe(90);
    expect(s.pickups[med]).toBe(true);
  });
});
