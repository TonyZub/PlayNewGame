/**
 * Аудио-мост Solar Cantilever поверх @playnewgame/proc-kit/audio-synth.
 * Синтезирует все звуки процедурно (море + рокот катящегося шара, удар противовеса,
 * переключение гидравлических стопоров, звон призмы, всплеск воды) без внешних файлов.
 */

import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';
import type { SolarState, SoundEvent } from './types';

export interface SolarAudio {
  readonly enabled: boolean;
  unlock(): void;
  processEvents(events: readonly SoundEvent[], state: SolarState): void;
  dispose(): void;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function createSolarAudio(audio: AudioContext | null): SolarAudio {
  const synth: AudioSynth = createAudioSynth(audio, {
    masterGain: 0.72,
    seed: 0x534f4c41,
  });

  if (synth.enabled) {
    synth.startAmbient({ gain: 0.08, cutoff: 260, q: 0.7, droneFreq: 62, fadeIn: 0.4 });
  }

  return {
    get enabled(): boolean {
      return synth.enabled;
    },

    unlock(): void {
      synth.unlock();
    },

    processEvents(events: readonly SoundEvent[], state: SolarState): void {
      if (!synth.enabled) return;

      // Модуляция мягкого фонового шума моря и рокота катящегося латунного шара
      const ballSpeed =
        state.ball.onDeck && !state.ball.inPrism && !state.ball.inWater
          ? Math.hypot(state.ball.vel[0], state.ball.vel[2])
          : 0;
      const speedFactor = clamp01(ballSpeed / 6.5);
      synth.setAmbient(0.075 + speedFactor * 0.14, 250 + speedFactor * 520);

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const intensity = clamp01(ev.intensity);
        switch (ev.type) {
          case 'impact': {
            const p = ev.pitch ?? 1;
            synth.playImpact({
              gain: 0.2 + 0.62 * intensity,
              freq: (220 + 180 * intensity) * p,
              duration: 0.14,
              noise: 'pink',
              toneFreq: 82 * p,
              q: 1.6,
            });
            break;
          }
          case 'roll': {
            const p = ev.pitch ?? 1;
            synth.playImpact({
              gain: 0.06 + 0.14 * intensity,
              freq: 170 * p,
              duration: 0.07,
              noise: 'pink',
              toneFreq: 68 * p,
              q: 2.2,
            });
            break;
          }
          case 'hydraulic': {
            const locked = (ev.pitch ?? 1) >= 1;
            synth.playSweep({
              gain: 0.28,
              startFreq: locked ? 150 : 320,
              endFreq: locked ? 340 : 140,
              duration: 0.14,
              wave: 'triangle',
              noiseMix: 0.45,
            });
            break;
          }
          case 'pickup': {
            synth.playSweep({
              gain: 0.18,
              startFreq: 260,
              endFreq: 420,
              duration: 0.09,
              wave: 'sine',
              noiseMix: 0.15,
            });
            break;
          }
          case 'prism': {
            synth.playChime({
              gain: 0.42,
              freq: 523.25, // C5
              detune: 6,
              duration: 1.05,
              echoDelay: 0.18,
              echoFeedback: 0.42,
              cutoff: 3600,
            });
            synth.playChime({
              gain: 0.28,
              freq: 783.99, // G5
              detune: 8,
              duration: 1.15,
              echoDelay: 0.24,
              echoFeedback: 0.36,
              cutoff: 4200,
            });
            break;
          }
          case 'splash': {
            synth.playImpact({
              gain: 0.25 + 0.35 * intensity,
              freq: 620,
              duration: 0.32,
              noise: 'white',
              q: 0.8,
              toneFreq: 68,
            });
            synth.playSweep({
              gain: 0.18 * intensity + 0.06,
              startFreq: 380,
              endFreq: 95,
              duration: 0.24,
              wave: 'sine',
              noiseMix: 0.7,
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
