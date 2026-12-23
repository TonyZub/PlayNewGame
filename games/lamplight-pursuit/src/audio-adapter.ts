/**
 * Адаптер процедурного аудио для Lamplight Pursuit поверх @playnewgame/proc-kit (audio-synth.ts).
 * Безопасный no-op при audio = null (headless / unit-тесты).
 */

import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';

export interface GameAudio {
  unlock(): void;
  playStep(intensity?: number): void;
  playJump(isWallJump: boolean): void;
  playLand(speed: number): void;
  playPickup(): void;
  playBlindHiss(): void;
  playBarricadeBreak(): void;
  playBeaconLit(): void;
  playCaught(): void;
  updateAmbient(oil: number, danger: number): void;
  dispose(): void;
}

export function createNoopAudio(): GameAudio {
  return {
    unlock(): void {},
    playStep(): void {},
    playJump(): void {},
    playLand(): void {},
    playPickup(): void {},
    playBlindHiss(): void {},
    playBarricadeBreak(): void {},
    playBeaconLit(): void {},
    playCaught(): void {},
    updateAmbient(): void {},
    dispose(): void {},
  };
}

/**
 * Создаёт процедурную звуковую палитру подземной шахты поверх AudioSynth из proc-kit.
 */
export function createLamplightAudio(audioCtx: BaseAudioContext | null): GameAudio {
  const synth: AudioSynth = createAudioSynth(audioCtx, {
    masterGain: 0.72,
    seed: 0x4c414d50,
    autoUnlock: false,
  });

  if (!synth.enabled) return createNoopAudio();

  let ambientStarted = false;
  let lastAmbientTick = -1;

  return {
    unlock(): void {
      synth.unlock();
      if (!ambientStarted) {
        ambientStarted = true;
        synth.startAmbient({
          gain: 0.1,
          cutoff: 220,
          q: 1.1,
          droneFreq: 55,
          fadeIn: 0.6,
        });
      }
    },

    playStep(intensity = 0.7): void {
      const k = Math.max(0.25, Math.min(1, intensity));
      synth.playImpact({
        gain: 0.2 * k,
        freq: 360 + k * 140,
        duration: 0.055,
        noise: 'pink',
        toneFreq: 92,
        q: 1.8,
      });
    },

    playJump(isWallJump: boolean): void {
      synth.playSweep({
        gain: isWallJump ? 0.3 : 0.24,
        startFreq: isWallJump ? 240 : 185,
        endFreq: isWallJump ? 620 : 480,
        duration: 0.14,
        wave: 'triangle',
        noiseMix: 0.35,
      });
    },

    playLand(speed: number): void {
      const k = Math.max(0.2, Math.min(1, speed / 560));
      synth.playImpact({
        gain: 0.18 + k * 0.28,
        freq: 240,
        duration: 0.11,
        noise: 'pink',
        toneFreq: 78,
        q: 1.4,
      });
    },

    playPickup(): void {
      synth.playChime({
        gain: 0.34,
        freq: 659.25, // E5
        detune: 9,
        duration: 0.65,
        echoDelay: 0.14,
        echoFeedback: 0.32,
        cutoff: 3600,
      });
    },

    playBlindHiss(): void {
      synth.playSweep({
        gain: 0.28,
        startFreq: 1650,
        endFreq: 520,
        duration: 0.24,
        wave: 'sawtooth',
        noiseMix: 0.65,
      });
    },

    playBarricadeBreak(): void {
      synth.playImpact({
        gain: 0.45,
        freq: 290,
        duration: 0.26,
        noise: 'white',
        toneFreq: 110,
        q: 0.9,
      });
    },

    playBeaconLit(): void {
      synth.playChime({
        gain: 0.42,
        freq: 523.25, // C5
        detune: 6,
        duration: 1.35,
        echoDelay: 0.22,
        echoFeedback: 0.42,
        cutoff: 4200,
      });
    },

    playCaught(): void {
      synth.playSweep({
        gain: 0.44,
        startFreq: 310,
        endFreq: 68,
        duration: 0.42,
        wave: 'sawtooth',
        noiseMix: 0.45,
      });
    },

    updateAmbient(oil: number, danger: number): void {
      if (!ambientStarted) return;
      // Обновляем параметры эмбиента плавно, не дергая AudioParam чаще ~10 раз/с
      lastAmbientTick = (lastAmbientTick + 1) % 6;
      if (lastAmbientTick !== 0) return;
      const gain = 0.08 + danger * 0.12 + (oil < 0.2 ? 0.04 : 0);
      const cutoff = 180 + danger * 340;
      const drone = 52 + danger * 26;
      synth.setAmbient(gain, cutoff, drone);
    },

    dispose(): void {
      synth.dispose();
    },
  };
}
