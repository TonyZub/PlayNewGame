/**
 * Компактный процедурный аудио-синтезатор на нативном Web Audio API.
 * - Детерминированные буферы белого и розового шума (mulberry32, без Math.random()).
 * - Ленивая активация (unlock) по первому пользовательскому вводу.
 * - Защита от клиппинга: мастер-компрессор + мягкий лимитер-вейвшейпер (пик < 0 dBFS).
 * - Безопасный no-op при `audio = null`.
 */

import { mulberry32 } from '@playnewgame/cartridge-core';

const DEFAULT_WHITE_SEED = 0x504e4757; // 'PNGW'
const DEFAULT_PINK_SEED = 0x504e4750; // 'PNGP'
const MIN_GAIN = 0.0001;
const KNEE = 0.78;
const HEADROOM = 0.17;
const CEIL = 0.95;

export interface ImpactOptions {
  gain?: number;
  freq?: number;
  duration?: number;
  noise?: 'white' | 'pink';
  toneFreq?: number;
  q?: number;
}

export interface SweepOptions {
  gain?: number;
  startFreq?: number;
  endFreq?: number;
  duration?: number;
  wave?: OscillatorType;
  noiseMix?: number;
}

export interface ChimeOptions {
  gain?: number;
  freq?: number;
  detune?: number;
  duration?: number;
  echoDelay?: number;
  echoFeedback?: number;
  cutoff?: number;
}

export interface AmbientOptions {
  gain?: number;
  cutoff?: number;
  q?: number;
  droneFreq?: number;
  fadeIn?: number;
}

export interface AudioSynthOptions {
  masterGain?: number;
  seed?: number;
  noiseDuration?: number;
  autoUnlock?: boolean;
  unlockTarget?: EventTarget | null;
}

export interface AudioSynth {
  readonly enabled: boolean;
  unlock(): void;
  setMasterGain(gain: number): void;
  playImpact(opts?: ImpactOptions): void;
  playSweep(opts?: SweepOptions): void;
  playChime(opts?: ChimeOptions): void;
  startAmbient(opts?: AmbientOptions): void;
  setAmbient(gain: number, cutoff?: number, droneFreq?: number): void;
  stopAmbient(fadeOut?: number): void;
  dispose(): void;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

const opt = (v: number | undefined, def: number, lo: number, hi: number): number =>
  clamp(v ?? def, lo, hi);

const setP = (p: AudioParam, v: number, t: number): void => {
  p.setValueAtTime(v, t);
};
const expP = (p: AudioParam, v: number, t: number): void => {
  p.exponentialRampToValueAtTime(v, t);
};
const tgtP = (p: AudioParam, v: number, t: number, tc: number): void => {
  p.setTargetAtTime(v, t, tc);
};

/** Мягкий C1-лимитер: линеен при `|x| <= 0.78`, плавно сжимает пики ниже `0.95` (< 0 dBFS). */
export function softLimitSample(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const ax = Math.abs(x);
  if (ax <= KNEE) return x;
  const y = Math.min(CEIL, KNEE + HEADROOM * Math.tanh((ax - KNEE) / HEADROOM));
  return x < 0 ? -y : y;
}

/** Строит кривую для `WaveShaperNode`, ограничивающую выход строго в `[-0.95, 0.95]`. */
export function createLimiterCurve(samples = 1025): Float32Array<ArrayBuffer> {
  const n = Math.max(3, samples | 0);
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = softLimitSample((i / (n - 1)) * 2 - 1);
  return curve;
}

/** Генерирует детерминированный буфер белого шума в `[-1, 1]` через `mulberry32`. */
export function generateWhiteNoise(
  length: number,
  seed = DEFAULT_WHITE_SEED,
): Float32Array<ArrayBuffer> {
  const n = Math.max(0, length | 0);
  const out = new Float32Array(n);
  const rng = mulberry32(seed);
  for (let i = 0; i < n; i++) out[i] = rng.next() * 2 - 1;
  return out;
}

/**
 * Генерирует детерминированный бесшовный буфер розового шума (economy-фильтр Келлета)
 * с нормализацией пика до `0.95` (строго в `[-1, 1]`, без `NaN`).
 */
export function generatePinkNoise(
  length: number,
  seed = DEFAULT_PINK_SEED,
): Float32Array<ArrayBuffer> {
  const n = Math.max(0, length | 0);
  const out = new Float32Array(n);
  if (!n) return out;

  const rng = mulberry32(seed);
  let b0 = 0,
    b1 = 0,
    b2 = 0;
  const step = (): number => {
    const w = rng.next() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    return b0 + b1 + b2 + w * 0.1848;
  };

  for (let i = 0; i < 64; i++) step();
  for (let i = 0; i < n; i++) out[i] = step();

  const fade = Math.min(128, n >>> 2);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = out[i] * t + step() * (1 - t);
  }

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) {
    const k = CEIL / peak;
    for (let i = 0; i < n; i++) out[i] *= k;
  }
  return out;
}

const noop = (): void => {};
const NOOP_SYNTH: AudioSynth = {
  enabled: false,
  unlock: noop,
  setMasterGain: noop,
  playImpact: noop,
  playSweep: noop,
  playChime: noop,
  startAmbient: noop,
  setAmbient: noop,
  stopAmbient: noop,
  dispose: noop,
};

const stopSafe = (n: AudioScheduledSourceNode | null, t: number): void => {
  if (!n) return;
  try {
    n.stop(t);
  } catch {
    /* already stopped */
  }
};

/** Создаёт процедурный синтезатор поверх `AudioContext` / `OfflineAudioContext` или no-op при `null`. */
export function createAudioSynth(
  audio: BaseAudioContext | null,
  options?: AudioSynthOptions,
): AudioSynth {
  if (!audio) return NOOP_SYNTH;

  const ctx = audio;
  const offline = 'startRendering' in ctx;
  const seed = options?.seed ?? DEFAULT_WHITE_SEED;
  const frames = Math.max(64, Math.round(ctx.sampleRate * opt(options?.noiseDuration, 2, 0.1, 8)));

  const toBuf = (samples: Float32Array): AudioBuffer => {
    const b = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    b.getChannelData(0).set(samples);
    return b;
  };
  const whiteBuf = toBuf(generateWhiteNoise(frames, seed));
  const pinkBuf = toBuf(generatePinkNoise(frames, (seed ^ 0x9e3779b9) >>> 0));

  const master = ctx.createGain();
  master.gain.value = opt(options?.masterGain, 0.75, 0, 1);

  const limiter = ctx.createWaveShaper();
  limiter.curve = createLimiterCurve();
  limiter.oversample = 'none';

  const wire = (...nodes: AudioNode[]): void => {
    for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  };

  let comp: DynamicsCompressorNode | null = null;
  if (typeof ctx.createDynamicsCompressor === 'function') {
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6;
    comp.knee.value = 6;
    comp.ratio.value = 12;
    comp.attack.value = 0.002;
    comp.release.value = 0.08;
    wire(master, comp, limiter, ctx.destination);
  } else {
    wire(master, limiter, ctx.destination);
  }

  let disposed = false;
  let ambNoise: AudioBufferSourceNode | null = null;
  let ambFilter: BiquadFilterNode | null = null;
  let ambGain: GainNode | null = null;
  let ambDrone: OscillatorNode | null = null;
  let ambCfg: AmbientOptions | null = null;
  let unbindUnlock: (() => void) | null = null;

  const ready = (): boolean =>
    !disposed && ctx.state !== 'closed' && (offline || ctx.state === 'running');

  const mkNoise = (kind: 'white' | 'pink', loop: boolean): AudioBufferSourceNode => {
    const s = ctx.createBufferSource();
    s.buffer = kind === 'white' ? whiteBuf : pinkBuf;
    s.loop = loop;
    return s;
  };

  const mkFilter = (
    type: BiquadFilterType,
    freq: number,
    q: number,
    now: number,
  ): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    setP(f.frequency, freq, now);
    setP(f.Q, q, now);
    return f;
  };

  const mkOsc = (type: OscillatorType, freq: number, now: number): OscillatorNode => {
    const o = ctx.createOscillator();
    o.type = type;
    setP(o.frequency, freq, now);
    return o;
  };

  const mkEnv = (peak: number, atk: number, dur: number, now: number): GainNode => {
    const g = ctx.createGain();
    setP(g.gain, MIN_GAIN, now);
    g.gain.linearRampToValueAtTime(peak, now + atk);
    expP(g.gain, MIN_GAIN, now + dur);
    g.connect(master);
    return g;
  };

  const fire = (src: AudioScheduledSourceNode, dest: AudioNode, now: number, dur: number): void => {
    src.connect(dest);
    src.start(now);
    src.stop(now + dur + 0.015);
  };

  const burstNoise = (
    kind: 'white' | 'pink',
    f0: number,
    f1: number,
    q: number,
    peak: number,
    atk: number,
    dur: number,
    now: number,
  ): void => {
    const flt = mkFilter('bandpass', f0, q, now);
    if (f1 > 0) expP(flt.frequency, f1, now + dur);
    flt.connect(mkEnv(peak, atk, dur, now));
    fire(mkNoise(kind, false), flt, now, dur);
  };

  const burstOsc = (
    wave: OscillatorType,
    f0: number,
    f1: number,
    peak: number,
    atk: number,
    dur: number,
    now: number,
  ): void => {
    const osc = mkOsc(wave, f0, now);
    expP(osc.frequency, f1, now + dur);
    fire(osc, mkEnv(peak, atk, dur, now), now, dur);
  };

  const launchAmbient = (o: AmbientOptions): void => {
    const now = ctx.currentTime;
    const g = opt(o.gain, 0.12, 0, 0.5);
    const cut = opt(o.cutoff, 260, 40, 8000);
    const q = opt(o.q, 0.8, 0.1, 12);
    const df = opt(o.droneFreq, 0, 0, 600);
    const fadeIn = opt(o.fadeIn, 0.5, 0.01, 5);

    if (ambFilter && ambGain) {
      tgtP(ambFilter.frequency, cut, now, 0.08);
      tgtP(ambFilter.Q, q, now, 0.08);
      tgtP(ambGain.gain, g, now, 0.08);
      if (ambDrone && df >= 20) tgtP(ambDrone.frequency, df, now, 0.08);
      return;
    }

    ambNoise = mkNoise('pink', true);
    ambFilter = mkFilter('lowpass', cut, q, now);
    ambGain = ctx.createGain();
    setP(ambGain.gain, MIN_GAIN, now);
    ambGain.gain.linearRampToValueAtTime(Math.max(MIN_GAIN, g), now + fadeIn);
    wire(ambNoise, ambFilter, ambGain, master);
    ambNoise.start(now);

    if (df >= 20) {
      ambDrone = mkOsc('sine', df, now);
      const dg = ctx.createGain();
      setP(dg.gain, 0.35, now);
      wire(ambDrone, dg, ambGain);
      ambDrone.start(now);
    }
  };

  const flush = (): void => {
    if (ambCfg && ready()) {
      const cfg = ambCfg;
      ambCfg = null;
      launchAmbient(cfg);
    }
  };

  const unlock = (): void => {
    if (disposed || ctx.state === 'closed') return;
    if (ctx.state === 'suspended' && 'resume' in ctx && typeof ctx.resume === 'function') {
      void (ctx as AudioContext).resume().then(flush).catch(noop);
    } else {
      flush();
    }
    if (unbindUnlock && ctx.state === 'running') {
      unbindUnlock();
      unbindUnlock = null;
    }
  };

  if (!offline && options?.autoUnlock !== false) {
    const tgt =
      options?.unlockTarget !== undefined
        ? options.unlockTarget
        : (globalThis as unknown as Partial<EventTarget>);
    if (tgt && typeof tgt.addEventListener === 'function') {
      const evs = ['pointerdown', 'keydown'] as const;
      const onEv = (): void => unlock();
      for (const ev of evs) tgt.addEventListener(ev, onEv, { passive: true });
      unbindUnlock = (): void => {
        for (const ev of evs) tgt.removeEventListener?.(ev, onEv);
      };
    }
  }

  const stopAmbient = (fadeOut = 0.25): void => {
    ambCfg = null;
    if (!ambGain) return;
    const now = ctx.currentTime;
    const dur = clamp(fadeOut, 0.01, 3);
    const gp = ambGain.gain;
    gp.cancelScheduledValues(now);
    setP(gp, Math.max(MIN_GAIN, gp.value), now);
    expP(gp, MIN_GAIN, now + dur);
    setP(gp, 0, now + dur + 0.005);
    stopSafe(ambNoise, now + dur + 0.01);
    stopSafe(ambDrone, now + dur + 0.01);
    ambNoise = ambFilter = ambGain = ambDrone = null;
  };

  return {
    enabled: true,
    unlock,

    setMasterGain(gain: number): void {
      if (!disposed) setP(master.gain, clamp(gain, 0, 1), ctx.currentTime);
    },

    playImpact(o?: ImpactOptions): void {
      const g = opt(o?.gain, 0.5, 0, 1);
      if (!ready() || g <= MIN_GAIN) return;
      const now = ctx.currentTime;
      const dur = opt(o?.duration, 0.12, 0.015, 1.5);
      burstNoise(
        o?.noise ?? 'pink',
        opt(o?.freq, 320, 30, 12000),
        0,
        opt(o?.q, 1.5, 0.2, 16),
        g,
        0.003,
        dur,
        now,
      );
      const tone = opt(o?.toneFreq, 0, 0, 1000);
      if (tone >= 20) burstOsc('sine', tone, Math.max(20, tone * 0.45), g * 0.7, 0.004, dur, now);
    },

    playSweep(o?: SweepOptions): void {
      const g = opt(o?.gain, 0.35, 0, 1);
      if (!ready() || g <= MIN_GAIN) return;
      const now = ctx.currentTime;
      const f0 = opt(o?.startFreq, 220, 20, 14000);
      const f1 = opt(o?.endFreq, 660, 20, 14000);
      const dur = opt(o?.duration, 0.18, 0.02, 2);
      const mix = opt(o?.noiseMix, 0.25, 0, 1);

      burstOsc(o?.wave ?? 'triangle', f0, f1, g * (1 - mix * 0.4), 0.01, dur, now);
      if (mix > 0.01) {
        burstNoise('white', Math.max(80, f0), Math.max(80, f1), 2, g * mix, 0.015, dur, now);
      }
    },

    playChime(o?: ChimeOptions): void {
      const g = opt(o?.gain, 0.35, 0, 1);
      if (!ready() || g <= MIN_GAIN) return;
      const now = ctx.currentTime;
      const freq = opt(o?.freq, 587.33, 40, 10000);
      const detune = opt(o?.detune, 7, 0, 100);
      const dur = opt(o?.duration, 0.7, 0.05, 3);
      const delay = opt(o?.echoDelay, 0.16, 0, 0.8);
      const fb = opt(o?.echoFeedback, 0.35, 0, 0.65);

      const flt = mkFilter('lowpass', opt(o?.cutoff, 3200, 100, 16000), 2.5, now);
      const env = mkEnv(g * 0.5, 0.008, dur, now);
      flt.connect(env);

      for (const d of [-detune, detune]) {
        const osc = mkOsc('sine', freq, now);
        setP(osc.detune, d, now);
        fire(osc, flt, now, dur);
      }

      if (delay > 0.01 && fb > 0.01 && typeof ctx.createDelay === 'function') {
        let prev: AudioNode = env;
        for (let i = 0; i < 2; i++) {
          const dn = ctx.createDelay(1);
          setP(dn.delayTime, delay, now);
          const gn = ctx.createGain();
          setP(gn.gain, fb, now);
          wire(prev, dn, gn, master);
          prev = gn;
        }
      }
    },

    startAmbient(o?: AmbientOptions): void {
      if (disposed || ctx.state === 'closed') return;
      const cfg = o ?? {};
      if (!ready()) {
        ambCfg = cfg;
        return;
      }
      ambCfg = null;
      launchAmbient(cfg);
    },

    setAmbient(gain: number, cutoff?: number, droneFreq?: number): void {
      if (disposed) return;
      if (ambCfg) {
        ambCfg = {
          ...ambCfg,
          gain,
          cutoff: cutoff ?? ambCfg.cutoff,
          droneFreq: droneFreq ?? ambCfg.droneFreq,
        };
        return;
      }
      if (!ambGain || !ambFilter) return;
      const now = ctx.currentTime;
      tgtP(ambGain.gain, clamp(gain, 0, 0.5), now, 0.05);
      if (cutoff !== undefined) tgtP(ambFilter.frequency, clamp(cutoff, 40, 8000), now, 0.05);
      if (droneFreq !== undefined && ambDrone && droneFreq >= 20) {
        tgtP(ambDrone.frequency, clamp(droneFreq, 20, 600), now, 0.05);
      }
    },

    stopAmbient,

    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (unbindUnlock) {
        unbindUnlock();
        unbindUnlock = null;
      }
      stopAmbient(0.01);
      master.disconnect();
      if (comp) comp.disconnect();
      limiter.disconnect();
    },
  };
}
