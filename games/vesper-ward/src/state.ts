import { BitReader, BitWriter, mulberry32, type InputSnapshot } from '@playnewgame/cartridge-core';
import {
  LEVELS,
  MAP_H,
  MAP_W,
  MAX_ENEMIES,
  MAX_PROJECTILES,
  tile,
  visible,
  walkable,
  type EnemyKind,
  type Level,
} from './levels';

const f = (v: number): number => {
  const r = Math.fround(v);
  return r === 0 ? 0 : r;
};
const TAU = 2 * Math.PI;
const SEED = 0x56455350;
export const WARD_STATE_VERSION = 2;
const POINTER_SENSITIVITY = 3.7;
const MAX_POINTER_STEP = 0.22;
const EDGE_ZONE = 0.12;
const EDGE_TURN_SPEED = 1.75;
const POINTER_MOVE_EPS = 1e-4;
const HP = [2, 1, 3];
const SPEED = [0.92, 1.92, 0.72];
const NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
export const SAFE_TICKS = 216;
export type Result = 0 | 1 | 2 | 3; // play, dead, cleared, victory
export type SoundEvent =
  'shot' | 'hit' | 'death' | 'hurt' | 'pickup' | 'enemy' | 'step' | 'gate' | 'empty';

export interface Enemy {
  x: number;
  y: number;
  kind: EnemyKind;
  hp: number;
  cd: number;
  hit: number;
  alert: boolean;
  phase: number;
}
export interface Bolt {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export class WardState {
  levelIndex = 0;
  tick = 0;
  x = 0;
  y = 0;
  angle = 0;
  health = 100;
  ammo = 24;
  status: Result = 0;
  enemies: Enemy[] = [];
  pickups: boolean[] = [];
  bolts: Bolt[] = [];
  shootCd = 0;
  muzzle = 0;
  hurt = 0;
  stepCd = 0;
  walkPhase = 0;
  moving = false;
  charge = 0;
  lastPointer = false;
  pointerReady = false;
  pointerMoved = false;
  pointerX = 0.5;
  flash = 0;
  readonly rng = mulberry32(SEED);
  readonly events: SoundEvent[] = [];

  constructor() {
    this.reset(0);
  }
  get level(): Level {
    return LEVELS[this.levelIndex];
  }
  get remaining(): number {
    return this.enemies.filter((e) => e.hp > 0).length;
  }

  reset(levelIndex = 0): void {
    this.levelIndex = levelIndex;
    const [x, y, a] = this.level.start;
    this.x = f(x);
    this.y = f(y);
    this.angle = f(a);
    this.tick = 0;
    this.health = 100;
    this.ammo = 24 + levelIndex * 4;
    this.status = 0;
    this.shootCd = 0;
    this.muzzle = 0;
    this.hurt = 0;
    this.stepCd = 0;
    this.walkPhase = 0;
    this.moving = false;
    this.charge = 0;
    this.lastPointer = false;
    this.pointerReady = false;
    this.pointerMoved = false;
    this.pointerX = f(0.5);
    this.flash = 0;
    this.rng.state = (SEED + levelIndex * 0x4d21a31) >>> 0;
    this.enemies = this.level.enemies.map(([ex, ey, kind]) => ({
      x: f(ex),
      y: f(ey),
      kind,
      hp: HP[kind],
      cd: 0,
      hit: 0,
      alert: false,
      phase: this.rng.int(0, 255),
    }));
    this.pickups = this.level.pickups.map(() => false);
    this.bolts = [];
    this.events.length = 0;
  }

  action(): void {
    if (this.status === 2) this.reset(this.levelIndex + 1);
    else if (this.status === 3) this.reset(0);
    else this.reset(this.levelIndex);
  }

  private move(x: number, y: number, dx: number, dy: number, r: number): [number, number] {
    const nx = f(x + dx),
      ny = f(y + dy);
    if (walkable(this.level, nx, y, r)) x = nx;
    if (walkable(this.level, x, ny, r)) y = ny;
    return [x, y];
  }

  private hitPlayer(damage: number): void {
    if (this.health === 0 || this.tick < SAFE_TICKS) return;
    this.health = Math.max(0, this.health - damage);
    this.hurt = 15;
    this.events.push('hurt');
    if (this.health === 0) this.status = 1;
  }

  private fire(): void {
    if (this.shootCd > 0) return;
    if (this.ammo <= 0) {
      this.shootCd = 14;
      this.events.push('empty');
      return;
    }
    this.ammo--;
    this.shootCd = 16;
    this.muzzle = 7;
    this.events.push('shot');
    // Hitscan in the fictional world: nearest visible creature intersecting the aim cone.
    const dx = Math.cos(this.angle),
      dy = Math.sin(this.angle);
    let target: Enemy | null = null,
      best = 14;
    for (const e of this.enemies) {
      if (e.hp === 0) continue;
      const ex = e.x - this.x,
        ey = e.y - this.y,
        depth = ex * dx + ey * dy;
      if (
        depth > 0 &&
        depth < best &&
        Math.abs(-ex * dy + ey * dx) < (e.kind === 1 ? 0.32 : 0.37) &&
        visible(this.level, this.x, this.y, e.x, e.y)
      ) {
        target = e;
        best = depth;
      }
      if (Math.hypot(ex, ey) < 9) e.alert = true;
    }
    if (!target) return;
    target.hp--;
    target.hit = 11;
    target.alert = true;
    this.events.push(target.hp === 0 ? 'death' : 'hit');
    if (target.hp === 0 && this.remaining === 0) {
      this.events.push('gate');
      this.flash = 90;
    }
  }

  // Reverse breadth-first field from the player's tile; static geometry, stable traversal order.
  private pathField(): Int16Array {
    const field = new Int16Array(MAP_W * MAP_H).fill(-1);
    const start = Math.floor(this.y) * MAP_W + Math.floor(this.x);
    field[start] = 0;
    const queue = [start];
    for (let n = 0; n < queue.length; n++) {
      const p = queue[n],
        x = p % MAP_W,
        y = Math.floor(p / MAP_W);
      for (const [dx, dy] of NEIGHBORS) {
        const nx = x + dx,
          ny = y + dy,
          k = ny * MAP_W + nx;
        if (tile(this.level, nx, ny) === 0 && field[k] === -1) {
          field[k] = field[p] + 1;
          queue.push(k);
        }
      }
    }
    return field;
  }

  private target(e: Enemy, field: Int16Array): [number, number] {
    if (visible(this.level, e.x, e.y, this.x, this.y)) return [this.x, this.y];
    const ex = Math.floor(e.x),
      ey = Math.floor(e.y);
    let best = field[ey * MAP_W + ex],
      tx = ex,
      ty = ey;
    for (const [dx, dy] of NEIGHBORS) {
      const nx = ex + dx,
        ny = ey + dy,
        dist = field[ny * MAP_W + nx];
      if (tile(this.level, nx, ny) === 0 && dist >= 0 && (best < 0 || dist < best)) {
        best = dist;
        tx = nx;
        ty = ny;
      }
    }
    return [tx + 0.5, ty + 0.5];
  }

  step(dt: number, input: InputSnapshot): void {
    this.events.length = 0;
    if (this.status !== 0) return;
    this.tick = (this.tick + 1) >>> 0;
    this.shootCd = Math.max(0, this.shootCd - 1);
    this.muzzle = Math.max(0, this.muzzle - 1);
    this.hurt = Math.max(0, this.hurt - 1);
    this.stepCd = Math.max(0, this.stepCd - 1);
    this.flash = Math.max(0, this.flash - 1);
    const k = input.keysDown;
    const turn =
      Number(k.has('ArrowRight') || k.has('KeyE')) - Number(k.has('ArrowLeft') || k.has('KeyQ'));
    const isTouch = Boolean(input.isTouch);
    const drag = (input.pointerButtons & 1) !== 0;
    const pointer = f(Math.max(0, Math.min(1, input.pointerX)));
    let turnByPointer = 0;
    if (isTouch) {
      if (drag && this.lastPointer) {
        turnByPointer = Math.max(
          -MAX_POINTER_STEP,
          Math.min(MAX_POINTER_STEP, (pointer - this.pointerX) * POINTER_SENSITIVITY),
        );
      }
      this.pointerX = pointer;
      this.lastPointer = drag;
      this.pointerReady = false;
      this.pointerMoved = false;
    } else {
      if (this.pointerReady) {
        const delta = pointer - this.pointerX;
        if (Math.abs(delta) > POINTER_MOVE_EPS) {
          this.pointerMoved = true;
          turnByPointer += Math.max(
            -MAX_POINTER_STEP,
            Math.min(MAX_POINTER_STEP, delta * POINTER_SENSITIVITY),
          );
        }
        if (this.pointerMoved) {
          if (pointer < EDGE_ZONE) {
            turnByPointer -= ((EDGE_ZONE - pointer) / EDGE_ZONE) * EDGE_TURN_SPEED * dt;
          } else if (pointer > 1 - EDGE_ZONE) {
            turnByPointer += ((pointer - (1 - EDGE_ZONE)) / EDGE_ZONE) * EDGE_TURN_SPEED * dt;
          }
        }
      } else {
        this.pointerReady = true;
      }
      this.pointerX = pointer;
      this.lastPointer = false;
    }
    this.angle = f((this.angle + turn * 1.95 * dt + turnByPointer + TAU) % TAU);
    const forward =
      Number(k.has('ArrowUp') || k.has('KeyW')) - Number(k.has('ArrowDown') || k.has('KeyS'));
    const strafe = Number(k.has('KeyD')) - Number(k.has('KeyA'));
    const len = Math.hypot(forward, strafe);
    this.moving = false;
    if (len > 0) {
      const dx = Math.cos(this.angle),
        dy = Math.sin(this.angle),
        spd = (2.65 * dt) / len;
      const [nx, ny] = this.move(
        this.x,
        this.y,
        (dx * forward - dy * strafe) * spd,
        (dy * forward + dx * strafe) * spd,
        0.22,
      );
      this.moving = nx !== this.x || ny !== this.y;
      this.x = nx;
      this.y = ny;
      if (this.moving) {
        this.walkPhase = (this.walkPhase + 3) % 256;
        if (this.stepCd === 0) {
          this.events.push('step');
          this.stepCd = 23;
        }
      }
    }
    if (k.has('Space') || k.has('ControlLeft') || (!isTouch && drag)) this.fire();
    if (this.ammo === 0) {
      if (++this.charge >= 88) {
        this.charge = 0;
        this.ammo = 1;
        this.events.push('pickup');
      }
    } else this.charge = 0;
    for (const [i, [px, py, kind]] of this.level.pickups.entries()) {
      if (this.pickups[i] || Math.hypot(px - this.x, py - this.y) > 0.48) continue;
      if (kind === 1 && this.health === 100) continue;
      this.pickups[i] = true;
      this.events.push('pickup');
      if (kind === 0) this.ammo = Math.min(99, this.ammo + 9);
      else this.health = Math.min(100, this.health + 35);
    }
    const field =
      this.tick >= SAFE_TICKS || this.enemies.some((e) => e.alert) ? this.pathField() : null;
    for (const e of this.enemies) {
      if (e.hit > 0) e.hit--;
      if (e.cd > 0) e.cd--;
      if (e.hp === 0) continue;
      const dx = this.x - e.x,
        dy = this.y - e.y,
        dist = Math.hypot(dx, dy),
        los = visible(this.level, e.x, e.y, this.x, this.y);
      if (this.tick >= SAFE_TICKS && (dist < 4.8 || (los && dist < 9))) e.alert = true;
      if (!e.alert || !field) continue;
      if (this.tick >= SAFE_TICKS && e.cd === 0 && dist < 0.9 && los) {
        this.hitPlayer(e.kind === 1 ? 9 : 13);
        e.cd = 47 + this.rng.int(0, 12);
        this.events.push('enemy');
      } else if (
        this.tick >= SAFE_TICKS &&
        e.kind === 2 &&
        e.cd === 0 &&
        dist < 6.6 &&
        dist > 1.1 &&
        los &&
        this.bolts.length < MAX_PROJECTILES
      ) {
        e.cd = 98 + this.rng.int(0, 38);
        this.bolts.push({
          x: f(e.x),
          y: f(e.y),
          vx: f((dx / dist) * 3.5),
          vy: f((dy / dist) * 3.5),
          life: 150,
        });
        this.events.push('enemy');
      }
      if (dist < 0.73 || (e.kind === 2 && los && dist < 4.5 && dist > 1.1)) continue;
      const [tx, ty] = this.target(e, field),
        ex = tx - e.x,
        ey = ty - e.y,
        ed = Math.hypot(ex, ey);
      if (ed < 0.01) continue;
      let mx = (ex / ed) * SPEED[e.kind] * dt,
        my = (ey / ed) * SPEED[e.kind] * dt;
      for (const other of this.enemies) {
        if (other === e || other.hp === 0) continue;
        const ax = e.x - other.x,
          ay = e.y - other.y,
          ad = Math.hypot(ax, ay);
        if (ad > 0.001 && ad < 0.58) {
          mx += (ax / ad) * 0.012;
          my += (ay / ad) * 0.012;
        }
      }
      if (Math.hypot(e.x + mx - this.x, e.y + my - this.y) > 0.56)
        [e.x, e.y] = this.move(e.x, e.y, mx, my, 0.17);
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.x = f(b.x + b.vx * dt);
      b.y = f(b.y + b.vy * dt);
      b.life--;
      if (Math.hypot(b.x - this.x, b.y - this.y) < 0.32) {
        this.hitPlayer(14);
        this.bolts.splice(i, 1);
      } else if (b.life === 0 || !walkable(this.level, b.x, b.y, 0.04)) this.bolts.splice(i, 1);
    }
    const [gx, gy] = this.level.exit;
    if (
      this.status === 0 &&
      this.remaining === 0 &&
      Math.hypot(this.x - gx - 0.5, this.y - gy - 0.5) < 1.15
    ) {
      this.status = this.levelIndex === LEVELS.length - 1 ? 3 : 2;
      this.events.push('gate');
    }
  }

  serialize(): Uint8Array {
    const w = new BitWriter(512);
    w.writeBits(WARD_STATE_VERSION, 8);
    w.writeBits(this.levelIndex, 2);
    w.writeBits(this.status, 2);
    w.writeBits(this.tick, 32);
    w.writeBits(this.rng.state, 32);
    for (const v of [this.x, this.y, this.angle, this.pointerX]) w.writeFloat32(v);
    for (const v of [
      this.health,
      this.ammo,
      this.shootCd,
      this.muzzle,
      this.hurt,
      this.stepCd,
      this.walkPhase,
      this.charge,
      this.flash,
    ])
      w.writeBits(v, 8);
    w.writeBool(this.moving);
    w.writeBool(this.lastPointer);
    w.writeBool(this.pointerReady);
    w.writeBool(this.pointerMoved);
    w.writeBits(this.enemies.length, 4);
    for (const e of this.enemies) {
      w.writeFloat32(e.x);
      w.writeFloat32(e.y);
      w.writeBits(e.kind, 2);
      w.writeBits(e.hp, 2);
      w.writeBits(e.cd, 8);
      w.writeBits(e.hit, 4);
      w.writeBool(e.alert);
      w.writeBits(e.phase, 8);
    }
    w.writeBits(this.pickups.length, 4);
    for (const p of this.pickups) w.writeBool(p);
    w.writeBits(this.bolts.length, 5);
    for (const b of this.bolts) {
      for (const v of [b.x, b.y, b.vx, b.vy]) w.writeFloat32(v);
      w.writeBits(b.life, 8);
    }
    return w.toUint8Array();
  }

  deserialize(bytes: Uint8Array): void {
    const r = new BitReader(bytes);
    const version = r.readBits(8);
    if (version !== 1 && version !== WARD_STATE_VERSION) {
      throw new Error('Unsupported Vesper Ward state');
    }
    const levelIndex = r.readBits(2),
      status = r.readBits(2) as Result;
    if (levelIndex >= LEVELS.length) throw new Error('Invalid level');
    this.levelIndex = levelIndex;
    this.status = status;
    this.tick = r.readBits(32);
    this.rng.state = r.readBits(32);
    this.x = r.readFloat32();
    this.y = r.readFloat32();
    this.angle = r.readFloat32();
    this.pointerX = r.readFloat32();
    this.health = r.readBits(8);
    this.ammo = r.readBits(8);
    this.shootCd = r.readBits(8);
    this.muzzle = r.readBits(8);
    this.hurt = r.readBits(8);
    this.stepCd = r.readBits(8);
    this.walkPhase = r.readBits(8);
    this.charge = r.readBits(8);
    this.flash = r.readBits(8);
    this.moving = r.readBool();
    this.lastPointer = r.readBool();
    if (version >= 2) {
      this.pointerReady = r.readBool();
      this.pointerMoved = r.readBool();
    } else {
      this.pointerReady = false;
      this.pointerMoved = false;
    }
    const n = r.readBits(4);
    if (n > MAX_ENEMIES || n !== this.level.enemies.length)
      throw new Error('Invalid creature count');
    this.enemies = Array.from({ length: n }, () => {
      const x = r.readFloat32(),
        y = r.readFloat32(),
        kind = r.readBits(2) as EnemyKind,
        hp = r.readBits(2);
      const cd = r.readBits(8),
        hit = r.readBits(4),
        alert = r.readBool(),
        phase = r.readBits(8);
      if (kind > 2 || hp > HP[kind] || !Number.isFinite(x) || !Number.isFinite(y))
        throw new Error('Invalid creature');
      return { x, y, kind, hp, cd, hit, alert, phase };
    });
    const p = r.readBits(4);
    if (p !== this.level.pickups.length) throw new Error('Invalid supply count');
    this.pickups = Array.from({ length: p }, () => r.readBool());
    const b = r.readBits(5);
    if (b > MAX_PROJECTILES) throw new Error('Invalid bolt count');
    this.bolts = Array.from({ length: b }, () => ({
      x: r.readFloat32(),
      y: r.readFloat32(),
      vx: r.readFloat32(),
      vy: r.readFloat32(),
      life: r.readBits(8),
    }));
    if (
      ![this.x, this.y, this.angle, this.pointerX].every(Number.isFinite) ||
      this.health > 100 ||
      this.ammo > 99 ||
      !walkable(this.level, this.x, this.y, 0.22)
    )
      throw new Error('Invalid player');
    this.events.length = 0;
  }
}
