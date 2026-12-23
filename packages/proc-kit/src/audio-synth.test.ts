import { describe, expect, it } from 'vitest';
import {
  createAudioSynth,
  createLimiterCurve,
  generatePinkNoise,
  generateWhiteNoise,
  softLimitSample,
} from './audio-synth';

interface MockParam {
  value: number;
  setValueAtTime(v: number, t: number): MockParam;
  linearRampToValueAtTime(v: number, t: number): MockParam;
  exponentialRampToValueAtTime(v: number, t: number): MockParam;
  setTargetAtTime(v: number, t: number, tc: number): MockParam;
  cancelScheduledValues(t: number): MockParam;
}

function makeParam(initial = 0): MockParam {
  const param: MockParam = {
    value: initial,
    setValueAtTime(v: number) {
      expect(Number.isFinite(v)).toBe(true);
      param.value = v;
      return param;
    },
    linearRampToValueAtTime(v: number) {
      expect(Number.isFinite(v)).toBe(true);
      param.value = v;
      return param;
    },
    exponentialRampToValueAtTime(v: number) {
      expect(Number.isFinite(v) && v > 0).toBe(true);
      param.value = v;
      return param;
    },
    setTargetAtTime(v: number) {
      expect(Number.isFinite(v)).toBe(true);
      param.value = v;
      return param;
    },
    cancelScheduledValues() {
      return param;
    },
  };
  return param;
}

interface MockAudioContextHandle {
  ctx: AudioContext;
  stats: {
    resumes: number;
    sourcesStarted: number;
    oscillatorsStarted: number;
    delaysCreated: number;
    disconnected: number;
  };
  setState(state: AudioContextState): void;
}

function createMockAudioContext(
  initialState: AudioContextState = 'running',
): MockAudioContextHandle {
  let state: AudioContextState = initialState;
  const stats = {
    resumes: 0,
    sourcesStarted: 0,
    oscillatorsStarted: 0,
    delaysCreated: 0,
    disconnected: 0,
  };

  const makeNode = () => ({
    connect: () => undefined,
    disconnect: () => {
      stats.disconnected++;
    },
  });

  const ctx = {
    sampleRate: 44100,
    currentTime: 1,
    get state(): AudioContextState {
      return state;
    },
    destination: makeNode(),
    resume(): Promise<void> {
      stats.resumes++;
      state = 'running';
      return Promise.resolve();
    },
    createBuffer(_channels: number, length: number, _sampleRate: number) {
      const data = new Float32Array(length);
      return {
        length,
        getChannelData: () => data,
      };
    },
    createGain: () => ({
      ...makeNode(),
      gain: makeParam(1),
    }),
    createWaveShaper: () => ({
      ...makeNode(),
      curve: null as Float32Array | null,
      oversample: 'none',
    }),
    createDynamicsCompressor: () => ({
      ...makeNode(),
      threshold: makeParam(-24),
      knee: makeParam(30),
      ratio: makeParam(12),
      attack: makeParam(0.003),
      release: makeParam(0.25),
    }),
    createBiquadFilter: () => ({
      ...makeNode(),
      type: 'lowpass',
      frequency: makeParam(350),
      Q: makeParam(1),
    }),
    createBufferSource: () => ({
      ...makeNode(),
      buffer: null as unknown,
      loop: false,
      start: () => {
        stats.sourcesStarted++;
      },
      stop: () => undefined,
    }),
    createOscillator: () => ({
      ...makeNode(),
      type: 'sine',
      frequency: makeParam(440),
      detune: makeParam(0),
      start: () => {
        stats.oscillatorsStarted++;
      },
      stop: () => undefined,
    }),
    createDelay: () => {
      stats.delaysCreated++;
      return {
        ...makeNode(),
        delayTime: makeParam(0),
      };
    },
  };

  return {
    ctx: ctx as unknown as AudioContext,
    stats,
    setState(next: AudioContextState) {
      state = next;
    },
  };
}

describe('audio-synth — deterministic noise & limiter', () => {
  it('generates byte-identical white noise within [-1, 1] without NaN', () => {
    const a = generateWhiteNoise(4096, 12345);
    const b = generateWhiteNoise(4096, 12345);
    const c = generateWhiteNoise(4096, 54321);

    expect(a).toEqual(b);
    expect(a).not.toEqual(c);

    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < a.length; i++) {
      const s = a[i];
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(-1);
      expect(s).toBeLessThanOrEqual(1);
      if (s < min) min = s;
      if (s > max) max = s;
    }
    expect(min).toBeLessThan(-0.9);
    expect(max).toBeGreaterThan(0.9);
  });

  it('generates byte-identical pink noise within [-1, 1] without NaN and handles edge lengths', () => {
    const a = generatePinkNoise(8192, 9876);
    const b = generatePinkNoise(8192, 9876);
    const c = generatePinkNoise(8192, 6789);

    expect(a).toEqual(b);
    expect(a).not.toEqual(c);

    let peak = 0;
    for (let i = 0; i < a.length; i++) {
      const s = a[i];
      expect(Number.isFinite(s)).toBe(true);
      expect(Math.abs(s)).toBeLessThanOrEqual(1);
      if (Math.abs(s) > peak) peak = Math.abs(s);
    }
    expect(peak).toBeCloseTo(0.95, 3);

    // Edge cases: empty and tiny buffers
    expect(generatePinkNoise(0)).toHaveLength(0);
    const tiny = generatePinkNoise(3, 1);
    expect(tiny).toHaveLength(3);
    for (let i = 0; i < tiny.length; i++) {
      expect(Number.isFinite(tiny[i])).toBe(true);
      expect(Math.abs(tiny[i])).toBeLessThanOrEqual(1);
    }
  });

  it('soft-limits all samples strictly below 0 dBFS (<= 0.95) without NaN', () => {
    const samples = [-100, -5, -1, -0.8, -0.5, 0, 0.5, 0.8, 1, 5, 100, Number.NaN, Infinity];
    for (const x of samples) {
      const y = softLimitSample(x);
      expect(Number.isFinite(y)).toBe(true);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.95);
    }
    // Linear pass-through in normal listening range
    expect(softLimitSample(0.5)).toBe(0.5);
    expect(softLimitSample(-0.7)).toBe(-0.7);

    // Limiter curve properties (monotone, odd-symmetric, bounded)
    const curve = createLimiterCurve(513);
    expect(curve).toHaveLength(513);
    for (let i = 0; i < curve.length; i++) {
      expect(Number.isFinite(curve[i])).toBe(true);
      expect(Math.abs(curve[i])).toBeLessThanOrEqual(0.95);
      if (i > 0) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]);
    }
    expect(curve[256]).toBeCloseTo(0, 6);
  });
});

describe('audio-synth — AudioSynth lifecycle and null safety', () => {
  it('operates as a safe no-op when audio context is null', () => {
    const synth = createAudioSynth(null);
    expect(synth.enabled).toBe(false);
    expect(() => {
      synth.unlock();
      synth.setMasterGain(0.5);
      synth.playImpact({ gain: 0.8, toneFreq: 90 });
      synth.playSweep({ startFreq: 200, endFreq: 600 });
      synth.playChime({ freq: 523.25 });
      synth.startAmbient({ gain: 0.2, droneFreq: 60 });
      synth.setAmbient(0.1, 300);
      synth.stopAmbient(0.1);
      synth.dispose();
    }).not.toThrow();
  });

  it('defers events while suspended, unlocks lazily on gesture, and starts pending ambient', async () => {
    const mock = createMockAudioContext('suspended');
    const target = new EventTarget();
    const synth = createAudioSynth(mock.ctx, {
      noiseDuration: 0.2,
      unlockTarget: target,
    });

    expect(synth.enabled).toBe(true);

    // One-shots while suspended must not pile up before user gesture
    synth.playImpact({ gain: 0.5, toneFreq: 80 });
    synth.playSweep();
    synth.playChime();
    expect(mock.stats.sourcesStarted).toBe(0);
    expect(mock.stats.oscillatorsStarted).toBe(0);

    // Ambient requested while suspended is deferred until unlock
    synth.startAmbient({ gain: 0.15, droneFreq: 55 });
    expect(mock.stats.sourcesStarted).toBe(0);

    // First user keydown triggers lazy unlock and launches deferred ambient
    target.dispatchEvent(new Event('keydown'));
    await Promise.resolve();
    expect(mock.stats.resumes).toBe(1);
    expect(mock.stats.sourcesStarted).toBe(1);
    expect(mock.stats.oscillatorsStarted).toBe(1);

    // Now one-shots fire normally (including sanitized invalid/NaN values)
    synth.playImpact({ gain: 0.6, freq: 300, toneFreq: 90 });
    synth.playSweep({ startFreq: Number.NaN, endFreq: -10, duration: 0.15, noiseMix: 0.4 });
    synth.playChime({ freq: 659.25, echoDelay: 0.15, echoFeedback: 0.35 });
    expect(mock.stats.sourcesStarted).toBe(3); // ambient + impact + sweep noise
    expect(mock.stats.oscillatorsStarted).toBe(5); // drone + impact tone + sweep osc + 2 chime oscs
    expect(mock.stats.delaysCreated).toBe(2);

    synth.setAmbient(0.08, 180, 72);
    synth.stopAmbient(0.1);
    synth.dispose();
    expect(mock.stats.disconnected).toBeGreaterThanOrEqual(2);
  });
});
