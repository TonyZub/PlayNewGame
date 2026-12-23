/**
 * Компактный побитовый кодек (BitWriter / BitReader) и детерминированный PRNG mulberry32
 * для детерминированной сериализации состояния игр в чанк pnGm (docs/SPEC.md §2, §4).
 */

let f32: DataView | null = null;
const f32View = (): DataView => (f32 ??= new DataView(new ArrayBuffer(4)));

const fail = (msg: string): never => {
  throw new RangeError(msg);
};

const checkBits = (bits: number, min: number, max: number): void => {
  if (bits < min || bits > max || (bits | 0) !== bits) fail(`bits:${bits}`);
};

const checkRange = (min: number, max: number): void => {
  if (max < min) fail('range');
};

const maskOf = (bits: number): number => (bits === 32 ? 0xffffffff : (1 << bits) - 1);

/**
 * Побитовый буфер записи (LSB-first внутри байта) с автоматическим расширением.
 */
export class BitWriter {
  /** Буфер байт. */
  private b: Uint8Array;
  /** Текущая позиция записи в битах. */
  private p = 0;

  constructor(initialCapacity = 64) {
    this.b = new Uint8Array(initialCapacity > 0 ? initialCapacity | 0 : 1);
  }

  /** Число записанных бит. */
  get bitLength(): number {
    return this.p;
  }

  /** Число байт, необходимых для хранения записанных бит. */
  get byteLength(): number {
    return (this.p + 7) >>> 3;
  }

  /** Записывает беззнаковое целое произвольной битности (0..32). */
  writeBits(value: number, bits: number): void {
    checkBits(bits, 0, 32);
    if (bits === 0) return;

    let v = bits < 32 ? value & ((1 << bits) - 1) : value >>> 0;
    let rem = bits;
    while (rem > 0) {
      const i = this.p >>> 3;
      const off = this.p & 7;
      if (i >= this.b.length) {
        let cap = this.b.length;
        while (cap <= i) cap <<= 1;
        const next = new Uint8Array(cap);
        next.set(this.b);
        this.b = next;
      }
      const take = rem < 8 - off ? rem : 8 - off;
      this.b[i] |= (v & ((1 << take) - 1)) << off;
      v >>>= take;
      this.p += take;
      rem -= take;
    }
  }

  /** Записывает знаковое целое в дополнительном коде (0..32 бит). */
  writeSigned(value: number, bits: number): void {
    this.writeBits(value, bits);
  }

  /** Записывает 1-битовый булев флаг. */
  writeBool(value: boolean): void {
    this.writeBits(value ? 1 : 0, 1);
  }

  /**
   * Записывает вещественное число из диапазона [min, max] в фиксированной точке (0..32 бит).
   * Значения вне диапазона и NaN безопасно ограничиваются границами [min, max].
   */
  writeFixed(value: number, min: number, max: number, bits: number): void {
    checkBits(bits, 0, 32);
    checkRange(min, max);
    if (bits === 0) return;
    const clamped = value >= max ? max : value > min ? value : min;
    const q = max === min ? 0 : Math.round(((clamped - min) / (max - min)) * maskOf(bits));
    this.writeBits(q, bits);
  }

  /**
   * Дельта-кодирование целого относительно опорного значения base:
   * 1 бит флага + знаковая дельта (deltaBits) если помещается, иначе полное значение (fullBits).
   */
  writeDelta(value: number, base: number, deltaBits: number, fullBits = 32): void {
    checkBits(deltaBits, 0, 31);
    checkBits(fullBits, 1, 32);
    const diff = value - base;
    const lim = deltaBits > 0 ? 1 << (deltaBits - 1) : 0;
    const fits =
      deltaBits === 0 ? diff === 0 : Number.isInteger(diff) && diff >= -lim && diff < lim;
    this.writeBool(fits);
    this.writeBits(fits ? diff : value, fits ? deltaBits : fullBits);
  }

  /** Записывает IEEE-754 float32 (32 бита, little-endian, допускает невыровненную позицию). */
  writeFloat32(value: number): void {
    const v = f32View();
    v.setFloat32(0, value, true);
    this.writeBits(v.getUint32(0, true), 32);
  }

  /** Записывает произвольный массив байт по 8 бит на байт. */
  writeBytes(bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) this.writeBits(bytes[i], 8);
  }

  /** Выравнивает позицию записи до границы следующего байта, дополняя нулями. */
  align(): void {
    const rem = this.p & 7;
    if (rem) this.p += 8 - rem;
  }

  /** Возвращает компактную копию записанных байт (нулевые биты в неполном последнем байте). */
  toUint8Array(): Uint8Array {
    const len = this.byteLength;
    const out = new Uint8Array(len);
    out.set(this.b.subarray(0, Math.min(len, this.b.length)));
    return out;
  }
}

/**
 * Побитовый ридер (LSB-first внутри байта), парный к BitWriter.
 */
export class BitReader {
  /** Исходный буфер байт. */
  private readonly b: Uint8Array;
  /** Текущая позиция чтения в битах. */
  private p = 0;

  constructor(data: Uint8Array) {
    this.b = data;
  }

  /** Текущая позиция чтения в битах. */
  get bitOffset(): number {
    return this.p;
  }

  /** Число непрочитанных бит до конца буфера. */
  get bitsRemaining(): number {
    return this.b.length * 8 - this.p;
  }

  /** Читает беззнаковое целое произвольной битности (0..32). */
  readBits(bits: number): number {
    checkBits(bits, 0, 32);
    if (bits === 0) return 0;
    if (bits > this.bitsRemaining) fail('eof');

    let out = 0;
    let shift = 0;
    let rem = bits;
    while (rem > 0) {
      const off = this.p & 7;
      const take = rem < 8 - off ? rem : 8 - off;
      const chunk = (this.b[this.p >>> 3] >>> off) & ((1 << take) - 1);
      out = (out | (chunk << shift)) >>> 0;
      shift += take;
      this.p += take;
      rem -= take;
    }
    return out;
  }

  /** Читает знаковое целое в дополнительном коде (0..32 бит). */
  readSigned(bits: number): number {
    if (bits === 0) return 0;
    const s = 32 - bits;
    return (this.readBits(bits) << s) >> s;
  }

  /** Читает 1-битовый булев флаг. */
  readBool(): boolean {
    return this.readBits(1) !== 0;
  }

  /** Читает вещественное число из диапазона [min, max], упакованное в bits бит. */
  readFixed(min: number, max: number, bits: number): number {
    checkBits(bits, 0, 32);
    checkRange(min, max);
    if (bits === 0) return min;
    const q = this.readBits(bits);
    return max === min ? min : min + (q / maskOf(bits)) * (max - min);
  }

  /** Декодирует значение, записанное через BitWriter.writeDelta. */
  readDelta(base: number, deltaBits: number, fullBits = 32): number {
    checkBits(deltaBits, 0, 31);
    checkBits(fullBits, 1, 32);
    return this.readBool() ? base + this.readSigned(deltaBits) : this.readSigned(fullBits);
  }

  /** Читает IEEE-754 float32 (32 бита, little-endian). */
  readFloat32(): number {
    const v = f32View();
    v.setUint32(0, this.readBits(32), true);
    return v.getFloat32(0, true);
  }

  /** Читает length байт (по 8 бит, допускает невыровненную позицию). */
  readBytes(length: number): Uint8Array {
    if (length < 0 || (length | 0) !== length) fail('len');
    if (length * 8 > this.bitsRemaining) fail('eof');
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = this.readBits(8);
    return out;
  }

  /** Пропускает биты до границы следующего байта. */
  align(): void {
    const rem = this.p & 7;
    if (rem) this.readBits(8 - rem);
  }
}

/**
 * Детерминированный генератор псевдослучайных чисел с сериализуемым 32-битным состоянием.
 */
export interface Prng {
  /** Текущее внутреннее uint32-состояние генератора (сохранять через writeBits(rng.state, 32)). */
  state: number;
  /** Следующее беззнаковое 32-битное целое в [0, 0xFFFFFFFF]. */
  nextUint32(): number;
  /** Следующее вещественное в полуинтервале [0, 1). */
  next(): number;
  /** Следующее вещественное в полуинтервале [min, max). */
  range(min: number, max: number): number;
  /** Следующее целое в отрезке [min, max] включительно. */
  int(min: number, max: number): number;
}

/**
 * Создаёт детерминированный PRNG на алгоритме Mulberry32.
 * Для квиксейва достаточно сохранить и восстановить uint32-поле `rng.state`.
 */
export function mulberry32(seed: number): Prng {
  let s = seed >>> 0;

  const nextUint32 = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const next = (): number => nextUint32() / 4294967296;

  return {
    get state(): number {
      return s >>> 0;
    },
    set state(v: number) {
      s = v >>> 0;
    },
    nextUint32,
    next,
    range: (min: number, max: number): number => min + next() * (max - min),
    int: (min: number, max: number): number => {
      checkRange(min, max);
      return min + Math.floor(next() * (max - min + 1));
    },
  };
}
