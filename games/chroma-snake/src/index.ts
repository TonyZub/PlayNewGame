import type { CartridgeGame, InputSnapshot } from '@playnewgame/cartridge-core';
import { gestureDirection, HEIGHT, WIDTH } from './layout';
import { SnakeRenderer } from './render';
import { SnakeState, type Direction } from './state';

const KEY_PAIRS = [
  ['ArrowRight', 'KeyD'],
  ['ArrowDown', 'KeyS'],
  ['ArrowLeft', 'KeyA'],
  ['ArrowUp', 'KeyW'],
] as const;

function mobileControls(onTurn: (dir: Direction) => void): void {
  // The game's optional portrait controls are input only, never part of the captured PNG.
  const style = document.createElement('style');
  style.textContent = `
    #chroma-controls {
      display:none;position:fixed;bottom:max(20px,env(safe-area-inset-bottom));left:50%;
      transform:translateX(-50%);grid-template-columns:repeat(3,62px);grid-template-rows:repeat(2,55px);
      gap:7px;z-index:5;touch-action:none;
    }
    @media(max-aspect-ratio:4/5) and (max-width:700px) {
      html[data-png-ready="1"][data-png-paused="0"] #chroma-controls {display:grid}
    }
    #chroma-controls button {
      display:grid;place-items:center;border:1px solid #435477;border-radius:14px;background:#151f3c;
      color:#f7f8ff;font:700 26px/1 system-ui,sans-serif;touch-action:none;user-select:none;
      -webkit-tap-highlight-color:transparent;
    }
    #chroma-controls button:active {background:#30466e}
  `;
  document.head.appendChild(style);
  const pad = document.createElement('div');
  pad.id = 'chroma-controls';
  pad.setAttribute('aria-label', 'Touch direction controls');
  const buttons: [Direction, string, string, string][] = [
    [3, 'Up', '↑', '1 / 2'],
    [2, 'Left', '←', '2 / 1'],
    [1, 'Down', '↓', '2 / 2'],
    [0, 'Right', '→', '2 / 3'],
  ];
  for (const [dir, name, label, position] of buttons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('aria-label', name);
    button.style.gridArea = position;
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onTurn(dir);
    });
    button.addEventListener('click', (event) => {
      if (event.detail === 0) onTurn(dir);
    });
    pad.appendChild(button);
  }
  document.body.appendChild(pad);
}

export function createGame(): CartridgeGame {
  const state = new SnakeState();
  let renderer: SnakeRenderer | null = null;
  const gestures: Direction[] = [];
  let start: { id: number; position: [number, number] } | null = null;

  function reset(): void {
    state.reset();
    gestures.length = 0;
    start = null;
  }

  function queueGesture(dir: Direction): void {
    if (gestures.length < 4) gestures.push(dir);
  }

  return {
    meta: {
      id: 'chroma-snake',
      title: 'Chroma Snake',
      version: 1,
      resolution: [WIDTH, HEIGHT],
      controlsHint: 'Arrows / WASD | Tap or swipe to turn',
      tutorial:
        'Eat colorful fruit to grow a matching segment.\nAvoid the walls and your own tail.\nArrow keys / WASD, tap toward a turn, swipe, or use the touch pad in portrait.',
    },
    init(canvas, _audio) {
      renderer = new SnakeRenderer(canvas);
      canvas.setAttribute('aria-label', 'Chroma Snake playing field');
      canvas.style.touchAction = 'none';
      if (!document.querySelector('meta[name="viewport"]')) {
        const meta = document.createElement('meta');
        meta.name = 'viewport';
        meta.content = 'width=device-width, initial-scale=1';
        document.head.appendChild(meta);
      }
      const point = (e: PointerEvent): [number, number] => {
        const r = canvas.getBoundingClientRect();
        return [
          ((e.clientX - r.left) * WIDTH) / Math.max(1, r.width),
          ((e.clientY - r.top) * HEIGHT) / Math.max(1, r.height),
        ];
      };
      canvas.addEventListener('pointerdown', (e) => {
        if (!e.isPrimary || e.button !== 0) return;
        start = { id: e.pointerId, position: point(e) };
        if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      });
      canvas.addEventListener('pointerup', (e) => {
        if (!start || start.id !== e.pointerId) return;
        const dir = gestureDirection(start.position, point(e), state.body[0]);
        start = null;
        if (dir !== null) queueGesture(dir);
      });
      canvas.addEventListener('pointercancel', () => {
        start = null;
      });
      if (canvas.id === 'png-canvas') mobileControls(queueGesture);
    },
    loadDefaultState: reset,
    step(_dt: number, input: InputSnapshot) {
      let mask = 0;
      for (let i = 0; i < KEY_PAIRS.length; i++)
        if (KEY_PAIRS[i].some((k) => input.keysDown.has(k))) mask |= 1 << i;
      const pressed = mask & ~state.lastKeyMask;
      state.lastKeyMask = mask;
      for (let i = 0; i < 4; i++) if (pressed & (1 << i)) state.queueTurn(i as Direction);
      for (const dir of gestures) state.queueTurn(dir);
      gestures.length = 0;
      state.step();
    },
    render(_alpha) {
      renderer?.render(state);
    },
    serializeState() {
      return state.serialize();
    },
    deserializeState(bytes) {
      state.deserialize(bytes);
      gestures.length = 0;
      start = null;
    },
    getStatusOverlay() {
      if (state.status === 0) return null;
      return {
        title: state.status === 2 ? 'Board cleared!' : 'Game over',
        subtitle: `Score: ${state.score}  ·  Length: ${state.body.length}`,
        actionLabel: 'Play again (R)',
      };
    },
    onRestart: reset,
    onStatusAction: reset,
  };
}
