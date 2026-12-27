/**
 * Процедурный аудио-мост Aether Spire на базе @playnewgame/proc-kit/audio-synth:
 *  - свист 3-ударного комбо, звонкие удары и криты, эфирный выстрел, рывок, молнии, взрывы реликвий;
 *  - рёв и смена фазы боссов, активация алтаря и порталов;
 *  - 3 уникальных эмбиента под каждый биом (Sunken Cloister / Obsidian Forge / Astral Sanctum).
 */

import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';
import type { AetherSoundEvent, AetherState, BiomeId } from './types';

export interface AetherAudio {
  unlock(): void;
  processEvents(events: readonly AetherSoundEvent[], state: AetherState): void;
  dispose(): void;
}

const BIOME_AMBIENT: Record<BiomeId, { gain: number; cutoff: number; droneFreq: number }> = {
  0: { gain: 0.085, cutoff: 320, droneFreq: 68 }, // Sunken Cloister (подводное эхо)
  1: { gain: 0.1, cutoff: 210, droneFreq: 48 }, // Obsidian Forge (гул горнила и лавы)
  2: { gain: 0.08, cutoff: 540, droneFreq: 112 }, // Astral Sanctum (высокий кристальный гул)
};

export function createAetherAudio(audio: AudioContext | null): AetherAudio {
  const synth: AudioSynth = createAudioSynth(audio, {
    masterGain: 0.72,
    seed: 0x41455448,
    autoUnlock: false,
  });
  let ambientStarted = false;
  let lastBiome: BiomeId = 0;

  const ensureAmbient = (biome: BiomeId): void => {
    if (!synth.enabled) return;
    const cfg = BIOME_AMBIENT[biome];
    if (!ambientStarted) {
      ambientStarted = true;
      lastBiome = biome;
      synth.startAmbient({
        gain: cfg.gain,
        cutoff: cfg.cutoff,
        droneFreq: cfg.droneFreq,
        fadeIn: 0.8,
      });
    } else if (biome !== lastBiome) {
      lastBiome = biome;
      synth.setAmbient(cfg.gain, cfg.cutoff, cfg.droneFreq);
    }
  };

  return {
    unlock(): void {
      if (!synth.enabled) return;
      synth.unlock();
      ensureAmbient(lastBiome);
    },

    processEvents(events: readonly AetherSoundEvent[], state: AetherState): void {
      if (!synth.enabled) return;
      if (ambientStarted && state.biome !== lastBiome) {
        ensureAmbient(state.biome);
      }

      for (const ev of events) {
        const g = Math.min(1, Math.max(0.15, ev.intensity));
        const p = ev.pitch ?? 1;
        switch (ev.type) {
          case 'slash':
            synth.playSweep({
              startFreq: 520 * p,
              endFreq: 190 * p,
              duration: 0.09,
              gain: 0.24 * g,
              wave: 'triangle',
              noiseMix: 0.55,
            });
            break;
          case 'slashHeavy':
            synth.playSweep({
              startFreq: 440 * p,
              endFreq: 110 * p,
              duration: 0.17,
              gain: 0.36 * g,
              wave: 'sawtooth',
              noiseMix: 0.6,
            });
            synth.playImpact({ freq: 280, toneFreq: 110, duration: 0.14, gain: 0.32 * g });
            break;
          case 'hit':
            synth.playImpact({
              noise: 'pink',
              freq: 620,
              toneFreq: 165,
              duration: 0.1,
              gain: 0.34 * g,
            });
            break;
          case 'crit':
            synth.playImpact({
              noise: 'white',
              freq: 1400,
              toneFreq: 240,
              duration: 0.14,
              gain: 0.42 * g,
            });
            synth.playChime({ freq: 880, duration: 0.22, gain: 0.22 * g, echoDelay: 0.08 });
            break;
          case 'cast':
            synth.playSweep({
              startFreq: 380 * p,
              endFreq: 980 * p,
              duration: 0.13,
              gain: 0.26 * g,
              wave: 'sine',
              noiseMix: 0.2,
            });
            break;
          case 'dash':
            synth.playSweep({
              startFreq: 880,
              endFreq: 260,
              duration: 0.12,
              gain: 0.26 * g,
              wave: 'triangle',
              noiseMix: 0.65,
            });
            break;
          case 'lightning':
            synth.playSweep({
              startFreq: 1850,
              endFreq: 420,
              duration: 0.11,
              gain: 0.28 * g,
              wave: 'square',
              noiseMix: 0.7,
            });
            break;
          case 'nova':
            synth.playImpact({
              noise: 'pink',
              freq: 240,
              toneFreq: 85,
              duration: 0.26,
              gain: 0.44 * g,
            });
            break;
          case 'hurt':
            synth.playImpact({
              noise: 'pink',
              freq: 220,
              toneFreq: 62,
              duration: 0.22,
              gain: 0.46 * g,
            });
            break;
          case 'shieldBreak':
            synth.playChime({ freq: 720, duration: 0.35, gain: 0.32 * g, detune: 18 });
            synth.playImpact({ noise: 'white', freq: 1100, duration: 0.15, gain: 0.25 * g });
            break;
          case 'kill':
            synth.playSweep({
              startFreq: 320,
              endFreq: 75,
              duration: 0.22,
              gain: 0.28 * g,
              wave: 'sawtooth',
              noiseMix: 0.45,
            });
            break;
          case 'bossRoar':
            synth.playSweep({
              startFreq: 170,
              endFreq: 54,
              duration: 0.55,
              gain: 0.5 * g,
              wave: 'sawtooth',
              noiseMix: 0.5,
            });
            break;
          case 'relicPick':
            synth.playChime({ freq: 587.33, duration: 0.55, gain: 0.34 * g, echoDelay: 0.14 });
            synth.playChime({ freq: 880, duration: 0.6, gain: 0.26 * g, echoDelay: 0.18 });
            break;
          case 'portalOpen':
            synth.playChime({ freq: 440, duration: 0.65, gain: 0.3 * g, echoDelay: 0.18 });
            break;
          case 'portalEnter':
            synth.playSweep({
              startFreq: 260,
              endFreq: 1120,
              duration: 0.35,
              gain: 0.32 * g,
              wave: 'sine',
              noiseMix: 0.15,
            });
            break;
          case 'heal':
            synth.playChime({ freq: 659.25, duration: 0.35, gain: 0.25 * g, echoDelay: 0.1 });
            break;
        }
      }
    },

    dispose(): void {
      synth.dispose();
    },
  };
}
