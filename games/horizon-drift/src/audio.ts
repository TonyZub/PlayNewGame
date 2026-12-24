/**
 * Процедурный аудио-мост Horizon Drift поверх @playnewgame/proc-kit/audio-synth:
 * рокот мотора + шелест песка при дрифте (эмбиент), импульс нитро,
 * удар подвески при приземлении, звон сбора маяка и бонуса за прыжок.
 */

import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';
import type { HorizonSoundEvent, HorizonState } from './types';

export interface HorizonAudio {
  readonly enabled: boolean;
  unlock(): void;
  processEvents(events: readonly HorizonSoundEvent[], state: HorizonState): void;
  dispose(): void;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function createHorizonAudio(audio: AudioContext | null): HorizonAudio {
  const synth: AudioSynth = createAudioSynth(audio, {
    masterGain: 0.72,
    seed: 0x484f525a,
  });

  if (synth.enabled) {
    synth.startAmbient({ gain: 0.06, cutoff: 210, q: 0.85, droneFreq: 54, fadeIn: 0.45 });
  }

  return {
    get enabled(): boolean {
      return synth.enabled;
    },

    unlock(): void {
      synth.unlock();
    },

    processEvents(events: readonly HorizonSoundEvent[], state: HorizonState): void {
      if (!synth.enabled) return;

      const b = state.buggy;
      const speedNorm = clamp01(Math.hypot(b.vel[0], b.vel[2]) / 42);
      const driftBoost = b.driftIntensity * 0.12;
      const nitroBoost = b.nitroActive ? 0.08 : 0;
      synth.setAmbient(
        0.055 + speedNorm * 0.14 + driftBoost + nitroBoost,
        200 + speedNorm * 680 + b.driftIntensity * 900 + (b.nitroActive ? 520 : 0),
      );

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const intensity = clamp01(ev.intensity);
        switch (ev.type) {
          case 'nitro':
            synth.playSweep({
              gain: 0.34,
              startFreq: 180,
              endFreq: 680,
              duration: 0.24,
              wave: 'sawtooth',
              noiseMix: 0.55,
            });
            break;
          case 'land':
            synth.playImpact({
              gain: 0.22 + 0.55 * intensity,
              freq: 190 + 140 * intensity,
              duration: 0.16,
              noise: 'pink',
              toneFreq: 72,
              q: 1.4,
            });
            break;
          case 'bump':
            synth.playImpact({
              gain: 0.24 + 0.45 * intensity,
              freq: 280,
              duration: 0.14,
              noise: 'pink',
              toneFreq: 95,
              q: 1.8,
            });
            break;
          case 'driftTick':
            synth.playImpact({
              gain: 0.06 + 0.12 * intensity,
              freq: 920,
              duration: 0.08,
              noise: 'white',
              q: 1.2,
            });
            break;
          case 'airBonus':
            synth.playChime({
              gain: 0.32,
              freq: 659.25, // E5
              detune: 6,
              duration: 0.55,
              echoDelay: 0.14,
              echoFeedback: 0.3,
              cutoff: 3800,
            });
            break;
          case 'beacon': {
            const p = ev.pitch ?? 1;
            synth.playChime({
              gain: 0.44,
              freq: 523.25 * p,
              detune: 7,
              duration: 0.95,
              echoDelay: 0.16,
              echoFeedback: 0.42,
              cutoff: 4000,
            });
            synth.playChime({
              gain: 0.3,
              freq: 783.99 * p,
              detune: 9,
              duration: 1.05,
              echoDelay: 0.22,
              echoFeedback: 0.36,
              cutoff: 4400,
            });
            break;
          }
        }
      }
    },

    dispose(): void {
      synth.dispose();
    },
  };
}
