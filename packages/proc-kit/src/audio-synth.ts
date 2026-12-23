/**
 * Компактный процедурный аудио-синтезатор на нативном Web Audio API.
 * Детерминированный белый/розовый шум (mulberry32), ленивый unlock, мягкий мастер-лимитер (< 0 dBFS),
 * безопасный no-op при `audio = null`.
 */

import { mulberry32 } from '@playnewgame/cartridge-core';

const WHITE_SEED = 0x504e4757;
const PINK_SEED = 0x504e4750;
const MIN_G = 0.0001;
const KNEE = 0.78;
const HEAD = 0.17;
const CEIL = 0.95;
const { max, min, abs } = Math;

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

const clamp = (v: number, lo: number, hi: number): number => (v >= hi ? hi : v > lo ? v : lo);
const cl = (v: number | undefined, d: number, lo = 0, hi = 1): number => clamp(v ?? d, lo, hi);
const clHz = (v: number | undefined, d: number): number => cl(v, d, 20, 16000);
const clDur = (v: number | undefined, d: number): number => cl(v, d, 0.015, 3);

export function softLimitSample(x: number): number {
  if (x !== x) return 0;
  const ax = abs(x);
  if (ax <= KNEE) return x;
  const y = min(CEIL, KNEE + HEAD * Math.tanh((ax - KNEE) / HEAD));
  return x < 0 ? -y : y;
}

export function createLimiterCurve(samples = 1025): Float32Array<ArrayBuffer> {
  const n = max(3, samples | 0),
    c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = softLimitSample((i / (n - 1)) * 2 - 1);
  return c;
}

export function generateWhiteNoise(length: number, seed = WHITE_SEED): Float32Array<ArrayBuffer> {
  const n = max(0, length | 0),
    out = new Float32Array(n),
    rng = mulberry32(seed);
  for (let i = 0; i < n; i++) out[i] = rng.next() * 2 - 1;
  return out;
}

export function generatePinkNoise(length: number, seed = PINK_SEED): Float32Array<ArrayBuffer> {
  const n = max(0, length | 0),
    out = new Float32Array(n);
  if (!n) return out;
  const rng = mulberry32(seed);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    peak = 0;
  const step = (): number => {
    const w = rng.next() * 2 - 1;
    b0 = 0.998 * b0 + w * 0.099;
    b1 = 0.963 * b1 + w * 0.297;
    b2 = 0.57 * b2 + w * 1.053;
    return b0 + b1 + b2 + w * 0.185;
  };
  for (let i = -64; i < n; i++) {
    const v = step();
    if (i >= 0) out[i] = v;
  }
  const fade = min(128, n >>> 2);
  for (let i = 0; i < fade; i++) out[i] = out[i] * (i / fade) + step() * (1 - i / fade);
  for (let i = 0; i < n; i++) peak = max(peak, abs(out[i]));
  if (peak > 0) for (let i = 0; i < n; i++) out[i] *= CEIL / peak;
  return out;
}

const noop = (): void => {};
const NOOP_SYNTH = /*#__PURE__*/ new Proxy(
  { enabled: false },
  { get: (t, k) => (k === 'enabled' ? t.enabled : noop) },
) as unknown as AudioSynth;

export function createAudioSynth(
  audio: BaseAudioContext | null,
  options?: AudioSynthOptions,
): AudioSynth {
  if (!audio) return NOOP_SYNTH;

  const ctx = audio,
    offline = 'startRendering' in ctx,
    now = (): number => ctx.currentTime,
    seed = options?.seed ?? WHITE_SEED,
    frames = max(64, Math.round(ctx.sampleRate * cl(options?.noiseDuration, 2, 0.1, 8))),
    toBuf = (fn: (n: number, s: number) => Float32Array, s: number): AudioBuffer => {
      const b = ctx.createBuffer(1, frames, ctx.sampleRate);
      b.getChannelData(0).set(fn(frames, s));
      return b;
    },
    whiteBuf = toBuf(generateWhiteNoise, seed),
    pinkBuf = toBuf(generatePinkNoise, (seed ^ 0x9e3779b9) >>> 0);

  const wire = (...nodes: AudioNode[]): void => {
    for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  };
  const mkGain = (v?: number): GainNode => {
    const g = ctx.createGain();
    if (v !== undefined) g.gain.value = v;
    return g;
  };

  const master = mkGain(cl(options?.masterGain, 0.75)),
    limiter = ctx.createWaveShaper();
  limiter.curve = createLimiterCurve();
  limiter.oversample = 'none';
  wire(master, limiter, ctx.destination);

  let disposed = false,
    ambNoise: AudioBufferSourceNode | null = null,
    ambFilter: BiquadFilterNode | null = null,
    ambGain: GainNode | null = null,
    ambDrone: OscillatorNode | null = null,
    aOn = false,
    aG = 0.12,
    aCut = 260,
    aQ = 0.8,
    aDf = 0,
    aFade = 0.5;

  const ready = (): boolean =>
    !disposed && ctx.state !== 'closed' && (offline || ctx.state === 'running');
  const gate = (v: number | undefined, d: number): number => (ready() ? cl(v, d) : 0);
  const setP = (p: AudioParam, v: number, t = now()): void => {
    p.setValueAtTime(v, t);
  };
  const linP = (p: AudioParam, v: number, t: number): void => {
    p.linearRampToValueAtTime(v, t);
  };
  const expP = (p: AudioParam, v: number, t: number): void => {
    p.exponentialRampToValueAtTime(v, t);
  };
  const tgtP = (p: AudioParam, v: number): void => {
    p.setTargetAtTime(v, now(), 0.06);
  };
  const mkNoise = (white: boolean, loop = false): AudioBufferSourceNode => {
    const s = ctx.createBufferSource();
    s.buffer = white ? whiteBuf : pinkBuf;
    s.loop = loop;
    return s;
  };
  const mkFilter = (type: BiquadFilterType, f: number, q: number): BiquadFilterNode => {
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    setP(flt.frequency, f);
    flt.Q.value = q;
    return flt;
  };
  const mkOsc = (type: OscillatorType, f: number): OscillatorNode => {
    const o = ctx.createOscillator();
    o.type = type;
    setP(o.frequency, f);
    return o;
  };
  const mkEnv = (peak: number, dur: number): GainNode => {
    const t = now(),
      g = mkGain(),
      gp = g.gain;
    setP(gp, MIN_G, t);
    linP(gp, peak, t + 0.008);
    expP(gp, MIN_G, t + dur);
    g.connect(master);
    return g;
  };
  const fire = (src: AudioScheduledSourceNode, dst: AudioNode, dur: number): void => {
    const t = now();
    src.connect(dst);
    src.start(t);
    src.stop(t + dur + 0.015);
  };
  const burstNoise = (
    white: boolean,
    f0: number,
    f1: number,
    q: number,
    peak: number,
    dur: number,
  ): void => {
    const flt = mkFilter('bandpass', f0, q);
    if (f1) expP(flt.frequency, f1, now() + dur);
    flt.connect(mkEnv(peak, dur));
    fire(mkNoise(white), flt, dur);
  };
  const burstOsc = (
    wave: OscillatorType,
    f0: number,
    f1: number,
    peak: number,
    dur: number,
  ): void => {
    const osc = mkOsc(wave, f0);
    expP(osc.frequency, f1, now() + dur);
    fire(osc, mkEnv(peak, dur), dur);
  };

  const applyAmbient = (): void => {
    if (!aOn || !ready()) return;
    const t = now();
    if (ambFilter && ambGain) {
      tgtP(ambFilter.frequency, aCut);
      tgtP(ambFilter.Q, aQ);
      tgtP(ambGain.gain, aG);
      if (ambDrone && aDf >= 20) tgtP(ambDrone.frequency, aDf);
      return;
    }
    ambNoise = mkNoise(false, true);
    ambFilter = mkFilter('lowpass', aCut, aQ);
    ambGain = mkGain();
    setP(ambGain.gain, MIN_G, t);
    linP(ambGain.gain, max(MIN_G, aG), t + aFade);
    wire(ambNoise, ambFilter, ambGain, master);
    ambNoise.start(t);
    if (aDf >= 20) {
      ambDrone = mkOsc('sine', aDf);
      wire(ambDrone, mkGain(0.35), ambGain);
      ambDrone.start(t);
    }
  };

  const tgt =
    options?.unlockTarget !== undefined
      ? options.unlockTarget
      : (globalThis as unknown as Partial<EventTarget>);
  const bindUnlock = (on: boolean): void => {
    const fn = on ? tgt?.addEventListener : tgt?.removeEventListener;
    if (fn) for (const e of ['pointerdown', 'keydown']) fn.call(tgt, e, unlock);
  };

  const unlock = (): void => {
    if (disposed || ctx.state === 'closed') return;
    if (ctx.state === 'suspended' && 'resume' in ctx) {
      void (ctx as AudioContext).resume().then(applyAmbient).catch(noop);
    } else applyAmbient();
    if (ctx.state === 'running') bindUnlock(false);
  };
  if (!offline && options?.autoUnlock !== false) bindUnlock(true);

  const stopAmbient = (fadeOut = 0.25): void => {
    aOn = false;
    if (!ambGain) return;
    const t = now(),
      dur = clDur(fadeOut, 0.25),
      gp = ambGain.gain;
    gp.cancelScheduledValues(t);
    setP(gp, max(MIN_G, gp.value), t);
    expP(gp, MIN_G, t + dur);
    for (const s of [ambNoise, ambDrone]) {
      if (s)
        try {
          s.stop(t + dur + 0.01);
        } catch {
          /* stopped */
        }
    }
    ambNoise = ambFilter = ambGain = ambDrone = null;
  };

  return {
    enabled: true,
    unlock,

    setMasterGain(gain: number): void {
      if (!disposed) setP(master.gain, clamp(gain, 0, 1));
    },

    playImpact(o = {}): void {
      const g = gate(o.gain, 0.5);
      if (g <= MIN_G) return;
      const dur = clDur(o.duration, 0.12),
        tf = min(o.toneFreq ?? 0, 1000);
      burstNoise(o.noise === 'white', clHz(o.freq, 320), 0, cl(o.q, 1.5, 0.2, 16), g, dur);
      if (tf >= 20) burstOsc('sine', tf, max(20, tf * 0.45), g * 0.7, dur);
    },

    playSweep(o = {}): void {
      const g = gate(o.gain, 0.35);
      if (g <= MIN_G) return;
      const f0 = clHz(o.startFreq, 220),
        f1 = clHz(o.endFreq, 660),
        dur = clDur(o.duration, 0.18),
        mix = cl(o.noiseMix, 0.25);
      burstOsc(o.wave ?? 'triangle', f0, f1, g * (1 - mix * 0.4), dur);
      if (mix > 0.01) burstNoise(true, max(80, f0), max(80, f1), 2, g * mix, dur);
    },

    playChime(o = {}): void {
      const g = gate(o.gain, 0.35);
      if (g <= MIN_G) return;
      const freq = clHz(o.freq, 587.33),
        det = cl(o.detune, 7, 0, 100),
        dur = clDur(o.duration, 0.7),
        delay = cl(o.echoDelay, 0.16, 0, 0.8),
        fb = cl(o.echoFeedback, 0.35, 0, 0.65),
        flt = mkFilter('lowpass', clHz(o.cutoff, 3200), 2.5),
        env = mkEnv(g * 0.5, dur);
      flt.connect(env);
      for (const d of [-det, det]) {
        const osc = mkOsc('sine', freq);
        osc.detune.value = d;
        fire(osc, flt, dur);
      }
      if ('createDelay' in ctx && delay > 0.01 && fb > 0.01) {
        let prev: AudioNode = env;
        for (let i = 0; i < 2; i++) {
          const dn = ctx.createDelay(1),
            gn = mkGain(fb);
          dn.delayTime.value = delay;
          wire(prev, dn, gn, master);
          prev = gn;
        }
      }
    },

    startAmbient(o = {}): void {
      if (disposed || ctx.state === 'closed') return;
      aOn = true;
      aG = cl(o.gain, 0.12, 0, 0.5);
      aCut = cl(o.cutoff, 260, 40, 8000);
      aQ = cl(o.q, 0.8, 0.1, 12);
      aDf = cl(o.droneFreq, 0, 0, 600);
      aFade = clDur(o.fadeIn, 0.5);
      applyAmbient();
    },

    setAmbient(gain: number, cutoff?: number, droneFreq?: number): void {
      if (disposed || !aOn) return;
      aG = clamp(gain, 0, 0.5);
      if (cutoff !== undefined) aCut = clamp(cutoff, 40, 8000);
      if (droneFreq !== undefined) aDf = clamp(droneFreq, 0, 600);
      if (ambGain) applyAmbient();
    },

    stopAmbient,

    dispose(): void {
      if (disposed) return;
      disposed = true;
      bindUnlock(false);
      stopAmbient(0.01);
      master.disconnect();
      limiter.disconnect();
    },
  };
}
