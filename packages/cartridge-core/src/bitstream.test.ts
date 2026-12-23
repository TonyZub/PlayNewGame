import { describe, expect, it } from 'vitest';
import {
  BitReader,
  BitWriter,
  mulberry32,
  type CartridgeGame,
  type CartridgeMeta,
  type InputSnapshot,
} from '@playnewgame/cartridge-core';

describe('BitWriter & BitReader', () => {
  it('round-trips unsigned integers across all bit widths 0..32 and unaligned boundaries', () => {
    const writer = new BitWriter(2); // намеренно малый стартовый буфер — проверяем grow()
    const cases: Array<{ bits: number; value: number }> = [
      { bits: 0, value: 123 },
      { bits: 1, value: 1 },
      { bits: 1, value: 0 },
      { bits: 2, value: 3 },
      { bits: 3, value: 5 },
      { bits: 5, value: 29 },
      { bits: 7, value: 127 },
      { bits: 8, value: 0xa5 },
      { bits: 9, value: 0x155 },
      { bits: 13, value: 0x1abc },
      { bits: 16, value: 0xbeef },
      { bits: 17, value: 0x1ffff },
      { bits: 24, value: 0xabcdef },
      { bits: 31, value: 0x7fffffff },
      { bits: 32, value: 0x00000000 },
      { bits: 32, value: 0x80000000 },
      { bits: 32, value: 0xffffffff },
      { bits: 32, value: 0xdeadbeef },
      { bits: 0, value: 0xffffffff },
      { bits: 4, value: 0x0f },
    ];

    let expectedBits = 0;
    for (const c of cases) {
      writer.writeBits(c.value, c.bits);
      expectedBits += c.bits;
      expect(writer.bitLength).toBe(expectedBits);
    }

    const bytes = writer.toUint8Array();
    expect(bytes.length).toBe(Math.ceil(expectedBits / 8));

    const reader = new BitReader(bytes);
    expect(reader.bitsRemaining).toBe(bytes.length * 8);

    for (const c of cases) {
      const got = reader.readBits(c.bits);
      const expected = c.bits === 0 ? 0 : c.value >>> 0;
      expect(got).toBe(expected);
    }
    expect(reader.bitOffset).toBe(expectedBits);
  });

  it('masks high bits above requested bit width on writeBits', () => {
    const writer = new BitWriter();
    writer.writeBits(0xff, 3); // младшие 3 бита = 0b111 = 7
    writer.writeBits(0b1010_0101, 4); // младшие 4 бита = 0b0101 = 5
    writer.writeBits(-1, 5); // младшие 5 бит = 31

    const reader = new BitReader(writer.toUint8Array());
    expect(reader.readBits(3)).toBe(7);
    expect(reader.readBits(4)).toBe(5);
    expect(reader.readBits(5)).toBe(31);
  });

  it('round-trips signed integers including edge values for 0..32 bits', () => {
    const writer = new BitWriter();
    const cases: Array<{ bits: number; value: number; expected?: number }> = [
      { bits: 0, value: -42, expected: 0 },
      { bits: 1, value: 0 },
      { bits: 1, value: -1 },
      { bits: 2, value: -2 },
      { bits: 2, value: 1 },
      { bits: 5, value: -16 },
      { bits: 5, value: 15 },
      { bits: 8, value: -128 },
      { bits: 8, value: 127 },
      { bits: 12, value: -2048 },
      { bits: 12, value: 2047 },
      { bits: 16, value: -32768 },
      { bits: 16, value: 32767 },
      { bits: 24, value: -8388608 },
      { bits: 24, value: 8388607 },
      { bits: 32, value: -2147483648 },
      { bits: 32, value: 2147483647 },
      { bits: 32, value: -1 },
      { bits: 32, value: 0 },
    ];

    for (const c of cases) {
      writer.writeSigned(c.value, c.bits);
    }

    const reader = new BitReader(writer.toUint8Array());
    for (const c of cases) {
      expect(reader.readSigned(c.bits)).toBe(c.expected ?? c.value);
    }
  });

  it('round-trips booleans interleaved with unaligned fields', () => {
    const writer = new BitWriter();
    const flags = [true, false, true, true, false, false, true, false, true];
    for (let i = 0; i < flags.length; i++) {
      writer.writeBool(flags[i]);
      writer.writeBits(i % 7, 3);
    }

    const reader = new BitReader(writer.toUint8Array());
    for (let i = 0; i < flags.length; i++) {
      expect(reader.readBool()).toBe(flags[i]);
      expect(reader.readBits(3)).toBe(i % 7);
    }
  });

  it('round-trips fixed-point values, clamps out-of-range/NaN, and is byte-idempotent', () => {
    const writer = new BitWriter();
    writer.writeFixed(0, -10, 10, 0); // 0 бит -> min
    writer.writeFixed(-10, -10, 10, 1); // минимум
    writer.writeFixed(10, -10, 10, 1); // максимум
    writer.writeFixed(-999, -10, 10, 10); // clamp к min
    writer.writeFixed(999, -10, 10, 10); // clamp к max
    writer.writeFixed(Number.NaN, -10, 10, 10); // NaN -> min
    writer.writeFixed(5, 5, 5, 6); // min === max
    writer.writeFixed(1.2345, -Math.PI, Math.PI, 10); // угол в 10 бит
    writer.writeFixed(42.375, -100, 100, 14); // координата в 14 бит
    writer.writeFixed(0.3333333, 0, 1, 32); // максимальная точность 32 бит

    const firstBytes = writer.toUint8Array();
    const reader = new BitReader(firstBytes);

    expect(reader.readFixed(-10, 10, 0)).toBe(-10);
    expect(reader.readFixed(-10, 10, 1)).toBe(-10);
    expect(reader.readFixed(-10, 10, 1)).toBe(10);
    expect(reader.readFixed(-10, 10, 10)).toBe(-10);
    expect(reader.readFixed(-10, 10, 10)).toBe(10);
    expect(reader.readFixed(-10, 10, 10)).toBe(-10);
    expect(reader.readFixed(5, 5, 6)).toBe(5);

    const angle = reader.readFixed(-Math.PI, Math.PI, 10);
    expect(angle).toBeCloseTo(1.2345, 2);

    const coord = reader.readFixed(-100, 100, 14);
    expect(coord).toBeCloseTo(42.375, 2);

    const precise = reader.readFixed(0, 1, 32);
    expect(precise).toBeCloseTo(0.3333333, 7);

    // Повторная сериализация восстановленных значений должна дать побайтово тот же буфер
    const writer2 = new BitWriter();
    writer2.writeFixed(-10, -10, 10, 0);
    writer2.writeFixed(-10, -10, 10, 1);
    writer2.writeFixed(10, -10, 10, 1);
    writer2.writeFixed(-10, -10, 10, 10);
    writer2.writeFixed(10, -10, 10, 10);
    writer2.writeFixed(-10, -10, 10, 10);
    writer2.writeFixed(5, 5, 5, 6);
    writer2.writeFixed(angle, -Math.PI, Math.PI, 10);
    writer2.writeFixed(coord, -100, 100, 14);
    writer2.writeFixed(precise, 0, 1, 32);

    expect(writer2.toUint8Array()).toEqual(firstBytes);
  });

  it('round-trips delta-coded integers for compact, unchanged, and fallback cases', () => {
    const writer = new BitWriter();
    const cases: Array<{
      value: number;
      base: number;
      deltaBits: number;
      fullBits: number;
      bits: number;
    }> = [
      // deltaBits = 0: неизменное значение занимает ровно 1 бит
      { value: 100, base: 100, deltaBits: 0, fullBits: 16, bits: 1 },
      // deltaBits = 0: изменённое значение уходит в fallback (1 + 16 бит)
      { value: 101, base: 100, deltaBits: 0, fullBits: 16, bits: 17 },
      // deltaBits = 1: диапазон -1..0
      { value: 9, base: 10, deltaBits: 1, fullBits: 16, bits: 2 },
      { value: 10, base: 10, deltaBits: 1, fullBits: 16, bits: 2 },
      { value: 11, base: 10, deltaBits: 1, fullBits: 16, bits: 17 },
      // deltaBits = 5: диапазон -16..15
      { value: 84, base: 100, deltaBits: 5, fullBits: 16, bits: 6 },
      { value: 115, base: 100, deltaBits: 5, fullBits: 16, bits: 6 },
      { value: 116, base: 100, deltaBits: 5, fullBits: 16, bits: 17 },
      // Экстремальная разность, выходящая за пределы int32
      { value: 2_000_000_000, base: -2_000_000_000, deltaBits: 8, fullBits: 32, bits: 33 },
      { value: -2_000_000_000, base: 2_000_000_000, deltaBits: 8, fullBits: 32, bits: 33 },
    ];

    let totalBits = 0;
    for (const c of cases) {
      writer.writeDelta(c.value, c.base, c.deltaBits, c.fullBits);
      totalBits += c.bits;
      expect(writer.bitLength).toBe(totalBits);
    }

    const reader = new BitReader(writer.toUint8Array());
    for (const c of cases) {
      expect(reader.readDelta(c.base, c.deltaBits, c.fullBits)).toBe(c.value);
    }
  });

  it('round-trips float32, raw bytes, and byte alignment at unaligned offsets', () => {
    const writer = new BitWriter();
    writer.writeBits(0b101, 3);
    writer.writeFloat32(Math.fround(Math.PI));
    writer.writeFloat32(-0);
    writer.writeFloat32(Number.POSITIVE_INFINITY);
    writer.writeFloat32(Number.NEGATIVE_INFINITY);
    writer.writeBytes(new Uint8Array([0x00, 0x7f, 0x80, 0xff]));
    writer.align();
    expect(writer.bitLength % 8).toBe(0);
    writer.writeBits(0xab, 8);

    const bytes = writer.toUint8Array();
    const reader = new BitReader(bytes);
    expect(reader.readBits(3)).toBe(0b101);
    expect(reader.readFloat32()).toBe(Math.fround(Math.PI));
    expect(Object.is(reader.readFloat32(), -0)).toBe(true);
    expect(reader.readFloat32()).toBe(Number.POSITIVE_INFINITY);
    expect(reader.readFloat32()).toBe(Number.NEGATIVE_INFINITY);
    expect(reader.readBytes(4)).toEqual(new Uint8Array([0x00, 0x7f, 0x80, 0xff]));
    reader.align();
    expect(reader.bitOffset % 8).toBe(0);
    expect(reader.readBits(8)).toBe(0xab);
    expect(reader.bitsRemaining).toBe(0);
  });

  it('handles empty stream and returns an independent buffer snapshot', () => {
    const writer = new BitWriter();
    expect(writer.bitLength).toBe(0);
    expect(writer.byteLength).toBe(0);
    expect(writer.toUint8Array()).toEqual(new Uint8Array(0));

    writer.writeBits(0b101, 3);
    const snap1 = writer.toUint8Array();
    writer.writeBits(0b11111, 5);
    const snap2 = writer.toUint8Array();

    expect(snap1).toEqual(new Uint8Array([0b0000_0101]));
    expect(snap2).toEqual(new Uint8Array([0b1111_1101]));
  });

  it('throws RangeError on invalid bit widths, ranges, and EOF', () => {
    const writer = new BitWriter();
    expect(() => writer.writeBits(1, -1)).toThrow(RangeError);
    expect(() => writer.writeBits(1, 33)).toThrow(RangeError);
    expect(() => writer.writeBits(1, 1.5)).toThrow(RangeError);
    expect(() => writer.writeBits(1, Number.NaN)).toThrow(RangeError);
    expect(() => writer.writeFixed(0, 10, 5, 8)).toThrow(RangeError);
    expect(() => writer.writeDelta(1, 0, 32, 32)).toThrow(RangeError);
    expect(() => writer.writeDelta(1, 0, 4, 0)).toThrow(RangeError);

    const reader = new BitReader(new Uint8Array([0xff]));
    expect(reader.readBits(0)).toBe(0);
    expect(reader.readBits(5)).toBe(31);
    expect(() => reader.readBits(4)).toThrow(RangeError);
    expect(() => reader.readBytes(1)).toThrow(RangeError);
    expect(() => reader.readBytes(-1)).toThrow(RangeError);
    expect(() => reader.readFixed(10, 5, 3)).toThrow(RangeError);
    reader.align();
    expect(reader.bitsRemaining).toBe(0);
    expect(() => reader.readBool()).toThrow(RangeError);
  });
});

describe('mulberry32', () => {
  it('produces identical deterministic sequences for identical seeds', () => {
    const a = mulberry32(0x12345678);
    const b = mulberry32(0x12345678);
    const c = mulberry32(0x12345679);

    const seqA = Array.from({ length: 64 }, () => a.nextUint32());
    const seqB = Array.from({ length: 64 }, () => b.nextUint32());
    const seqC = Array.from({ length: 64 }, () => c.nextUint32());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it('normalizes seed to uint32 and respects range/int bounds', () => {
    const a = mulberry32(-1);
    const b = mulberry32(0xffffffff);
    expect(a.state).toBe(0xffffffff);
    expect(a.nextUint32()).toBe(b.nextUint32());

    const rng = mulberry32(42);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const u = rng.next();
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);

      const r = rng.range(-5, 10);
      expect(r).toBeGreaterThanOrEqual(-5);
      expect(r).toBeLessThan(10);

      const k = rng.int(-2, 2);
      expect(Number.isInteger(k)).toBe(true);
      expect(k).toBeGreaterThanOrEqual(-2);
      expect(k).toBeLessThanOrEqual(2);
      seen.add(k);
    }
    expect(seen).toEqual(new Set([-2, -1, 0, 1, 2]));
    expect(() => rng.int(5, 4)).toThrow(RangeError);
  });

  it('round-trips internal state through BitWriter/BitReader with identical future output', () => {
    const original = mulberry32(987654321);
    for (let i = 0; i < 73; i++) original.next();

    // Упаковка состояния в невыровненный поток (как в реальном снапшоте игры)
    const writer = new BitWriter();
    writer.writeBits(0b11011, 5);
    writer.writeBits(original.state, 32);
    writer.writeBool(true);
    const snap = writer.toUint8Array();

    const reader = new BitReader(snap);
    expect(reader.readBits(5)).toBe(0b11011);
    const restoredSeed = reader.readBits(32);
    expect(reader.readBool()).toBe(true);

    const restoredA = mulberry32(restoredSeed);
    const restoredB = mulberry32(0);
    restoredB.state = restoredSeed;

    for (let i = 0; i < 200; i++) {
      const expected = original.next();
      expect(restoredA.next()).toBe(expected);
      expect(restoredB.next()).toBe(expected);
    }
    expect(restoredA.state).toBe(original.state);
    expect(restoredB.state).toBe(original.state);
  });
});

describe('CartridgeGame contract & snapshot determinism', () => {
  it('supports byte-identical serialize → deserialize → serialize and identical N-step progression', () => {
    const createStubGame = (): CartridgeGame => {
      const meta: CartridgeMeta = {
        id: 'stub-game',
        title: 'Stub Game',
        version: 1,
        resolution: [960, 540],
        controlsHint: 'Arrows to move',
      };
      let x = 0;
      let vx = 0;
      let tick = 0;
      const rng = mulberry32(0x5eed);

      return {
        meta,
        init() {
          // no-op in unit test
        },
        loadDefaultState() {
          x = 12.5;
          vx = 2.25;
          tick = 0;
          rng.state = 0x5eed;
        },
        step(dt: number, input: InputSnapshot) {
          const dir =
            (input.keysDown.has('ArrowRight') ? 1 : 0) - (input.keysDown.has('ArrowLeft') ? 1 : 0);
          vx += (dir * 10 + rng.range(-0.5, 0.5)) * dt;
          x += vx * dt;
          tick += 1;
        },
        render() {
          // no-op in unit test
        },
        serializeState(): Uint8Array {
          const w = new BitWriter();
          w.writeBits(tick, 24);
          w.writeBits(rng.state, 32);
          w.writeFloat32(x);
          w.writeFloat32(vx);
          return w.toUint8Array();
        },
        deserializeState(bytes: Uint8Array) {
          const r = new BitReader(bytes);
          tick = r.readBits(24);
          rng.state = r.readBits(32);
          x = r.readFloat32();
          vx = r.readFloat32();
        },
      };
    };

    const input: InputSnapshot = {
      keysDown: new Set(['ArrowRight']),
      pointerX: 0.5,
      pointerY: 0.5,
      pointerButtons: 0,
      wheelDelta: 0,
    };

    const g1 = createStubGame();
    g1.loadDefaultState();
    for (let i = 0; i < 30; i++) g1.step(1 / 60, input);

    // Snap mid-simulation and align float32 quantization via round-trip
    const snapA = g1.serializeState();
    const g2 = createStubGame();
    g2.deserializeState(snapA);
    expect(g2.serializeState()).toEqual(snapA);

    // Sync g1 to exact serialized state (as games using float32/fixed-point do) and step N ticks
    g1.deserializeState(snapA);
    for (let i = 0; i < 120; i++) {
      g1.step(1 / 60, input);
      g2.step(1 / 60, input);
    }
    expect(g2.serializeState()).toEqual(g1.serializeState());
  });
});
