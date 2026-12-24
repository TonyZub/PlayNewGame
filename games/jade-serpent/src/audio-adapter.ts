/**
 * Процедурный аудио-синтезатор для Jade Serpent поверх @playnewgame/proc-kit/audio-synth.
 * Безопасный no-op при audio = null (headless / unit-тесты).
 */

import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';

export interface JadeAudio {
  unlock(): void;
  playFire(): void;
  playSwap(): void;
  playInsert(): void;
  playPop(combo: number, count: number): void;
  playSlow(): void;
  playReverse(): void;
  playBomb(): void;
  playWin(): void;
  playLose(): void;
  dispose(): void;
}

export function createNoopJadeAudio(): JadeAudio {
  return {
    unlock(): void {},
    playFire(): void {},
    playSwap(): void {},
    playInsert(): void {},
    playPop(): void {},
    playSlow(): void {},
    playReverse(): void {},
    playBomb(): void {},
    playWin(): void {},
    playLose(): void {},
    dispose(): void {},
  };
}

// Пентатоническая шкала для нарастающего звона комбо-взрывов (нефритовый ксилофон/колокольчики)
const COMBO_FREQS = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export function createJadeAudio(audioCtx: BaseAudioContext | null): JadeAudio {
  const synth: AudioSynth = createAudioSynth(audioCtx, {
    masterGain: 0.72,
    seed: 0x4a414445,
    autoUnlock: false,
  });

  if (!synth.enabled) return createNoopJadeAudio();

  return {
    unlock(): void {
      synth.unlock();
    },

    playFire(): void {
      synth.playSweep({
        gain: 0.28,
        startFreq: 260,
        endFreq: 680,
        duration: 0.11,
        wave: 'triangle',
        noiseMix: 0.3,
      });
    },

    playSwap(): void {
      synth.playImpact({
        gain: 0.22,
        freq: 760,
        duration: 0.05,
        noise: 'white',
        toneFreq: 340,
        q: 2.2,
      });
    },

    playInsert(): void {
      synth.playImpact({
        gain: 0.28,
        freq: 520,
        duration: 0.065,
        noise: 'pink',
        toneFreq: 210,
        q: 2.0,
      });
    },

    playPop(combo: number, count: number): void {
      const idx = Math.max(0, Math.min(COMBO_FREQS.length - 1, combo - 1));
      const freq = COMBO_FREQS[idx];
      synth.playChime({
        gain: Math.min(0.42, 0.26 + count * 0.025),
        freq,
        detune: 8,
        duration: 0.48,
        echoDelay: 0.12,
        echoFeedback: 0.28,
        cutoff: 4200,
      });
    },

    playSlow(): void {
      synth.playSweep({
        gain: 0.32,
        startFreq: 640,
        endFreq: 190,
        duration: 0.34,
        wave: 'sine',
        noiseMix: 0.15,
      });
    },

    playReverse(): void {
      synth.playSweep({
        gain: 0.34,
        startFreq: 240,
        endFreq: 860,
        duration: 0.28,
        wave: 'triangle',
        noiseMix: 0.2,
      });
    },

    playBomb(): void {
      synth.playImpact({
        gain: 0.52,
        freq: 180,
        duration: 0.32,
        noise: 'pink',
        toneFreq: 82,
        q: 1.0,
      });
    },

    playWin(): void {
      synth.playChime({
        gain: 0.45,
        freq: 783.99,
        detune: 6,
        duration: 1.15,
        echoDelay: 0.18,
        echoFeedback: 0.42,
        cutoff: 4800,
      });
    },

    playLose(): void {
      synth.playSweep({
        gain: 0.42,
        startFreq: 320,
        endFreq: 74,
        duration: 0.48,
        wave: 'sawtooth',
        noiseMix: 0.35,
      });
    },

    dispose(): void {
      synth.dispose();
    },
  };
}
