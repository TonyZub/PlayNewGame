import type {
  CartridgeGame,
  CartridgeStatusOverlay,
  InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';
import { HEIGHT, WIDTH } from './levels';
import { WardRenderer } from './render';
import { WARD_STATE_VERSION, WardState, type SoundEvent } from './state';

function sound(synth: AudioSynth, event: SoundEvent): void {
  // Procedural nonmusical effects only. The SDK's master limiter handles overlapping events.
  switch (event) {
    case 'shot':
      synth.playImpact({ freq: 1100, duration: 0.13, gain: 0.43, toneFreq: 95, q: 0.8 });
      synth.playSweep({
        startFreq: 370,
        endFreq: 95,
        duration: 0.1,
        gain: 0.13,
        wave: 'square',
        noiseMix: 0.26,
      });
      break;
    case 'hit':
      synth.playImpact({ noise: 'pink', freq: 475, toneFreq: 130, duration: 0.11, gain: 0.23 });
      break;
    case 'death':
      synth.playSweep({
        startFreq: 280,
        endFreq: 52,
        duration: 0.26,
        gain: 0.2,
        wave: 'sawtooth',
        noiseMix: 0.5,
      });
      break;
    case 'hurt':
      synth.playImpact({ noise: 'pink', freq: 260, toneFreq: 55, duration: 0.2, gain: 0.31 });
      break;
    case 'enemy':
      synth.playSweep({
        startFreq: 210,
        endFreq: 670,
        duration: 0.21,
        gain: 0.16,
        wave: 'triangle',
        noiseMix: 0.45,
      });
      break;
    case 'step':
      synth.playImpact({ noise: 'pink', freq: 270, duration: 0.07, gain: 0.085, toneFreq: 70 });
      break;
    case 'pickup':
      synth.playSweep({ startFreq: 430, endFreq: 950, duration: 0.13, gain: 0.13, wave: 'sine' });
      break;
    case 'gate':
      synth.playImpact({ noise: 'pink', freq: 150, toneFreq: 42, duration: 0.5, gain: 0.26 });
      break;
    case 'empty':
      synth.playImpact({ freq: 2400, duration: 0.045, gain: 0.065 });
      break;
  }
}

export function createGame(): CartridgeGame {
  const state = new WardState();
  let renderer: WardRenderer | null = null;
  let synth: AudioSynth | null = null;
  let ambienceStarted = false;
  return {
    meta: {
      id: 'vesper-ward',
      title: 'Vesper Ward',
      version: WARD_STATE_VERSION,
      resolution: [WIDTH, HEIGHT],
      controlsHint:
        'Mouse (edges turn 360°) / Left-Right / Q-E: aim | WASD / Up-Down: move | Click / Space: fire | Touch: D-pad + drag view + Action',
      tutorial: [
        'Goal: Clear each ward of creatures, then reach the green extraction gate.',
        'Desktop: Move mouse to aim (hold near left/right edge for 360° turn), WASD / Arrows to move, Q/E or Left/Right to turn, Click or Space to fire.',
        'Touch: Use the D-pad to move & turn, drag anywhere on the view to aim without firing, and tap Action to fire.',
        'Supplies & Save: Collect cells and medkits. Press R to retry the current ward, or F9 (Snap) to save this moment into a .png cartridge.',
      ].join('\n'),
      touchControls: 'dpad',
    },
    init(canvas, audio) {
      renderer = new WardRenderer(canvas);
      synth = createAudioSynth(audio, { masterGain: 0.65, seed: 0x56455350 });
    },
    loadDefaultState() {
      state.reset(0);
    },
    step(dt: number, input: InputSnapshot) {
      if (synth && (input.keysDown.size > 0 || input.pointerButtons !== 0)) {
        synth.unlock();
        if (!ambienceStarted) {
          ambienceStarted = true;
          // Low filtered mechanical air and transformer hum, not music.
          synth.startAmbient({ gain: 0.085, cutoff: 180, droneFreq: 38, fadeIn: 1.1 });
        }
      }
      state.step(dt, input);
      if (synth) for (const event of state.events) sound(synth, event);
    },
    render(_alpha) {
      renderer?.render(state);
    },
    serializeState() {
      return state.serialize();
    },
    deserializeState(bytes) {
      state.deserialize(bytes);
    },
    getStatusOverlay(): CartridgeStatusOverlay | null {
      if (state.status === 1)
        return {
          title: 'The ward claimed you',
          subtitle: 'Retry ' + state.level.name.toLowerCase() + ' and keep moving.',
          actionLabel: 'Retry ward (R)',
        };
      if (state.status === 2)
        return {
          title: 'Ward cleared',
          subtitle: 'Extraction secured. Enter the next ward.',
          actionLabel: 'Next ward (Enter)',
        };
      if (state.status === 3)
        return {
          title: 'Signal extinguished',
          subtitle: 'All three wards cleared. You escaped the facility.',
          actionLabel: 'New run (Enter)',
        };
      return null;
    },
    onStatusAction() {
      state.action();
    },
    onRestart() {
      state.reset(state.levelIndex);
    },
  };
}
