/**
 * Адаптивный мультитач-слой для Aether Spire (`touchControls: 'custom'`):
 *  - виртуальный аналоговый стик слева (8 направлений -> WASD);
 *  - 3 тактильные кнопки справа: ATK (KeyJ), CAST (KeyK), DASH (Space);
 *  - отображается ТОЛЬКО при активной игре на сенсорном экране (скрывается в паузе,
 *    на статус-баннере и на экране выбора 1 из 3 реликвий, чтобы тапы шли на карточки!).
 *  - живёт в DOM поверх <canvas>, поэтому никогда не попадает в пиксели .png при Snap (F9).
 */

import type { InputSnapshot } from '@playnewgame/cartridge-core';
import type { AetherState } from './types';

export interface AetherTouchLayer {
  sync(state: AetherState, input: InputSnapshot): InputSnapshot;
  dispose(): void;
}

const OVERLAY_ID = 'aether-touch-overlay';

export function createAetherTouchLayer(): AetherTouchLayer {
  if (typeof document === 'undefined' || !document.body) {
    return {
      sync: (_state, input) => input,
      dispose: () => {},
    };
  }

  const root = document.createElement('div');
  root.id = OVERLAY_ID;
  root.hidden = true;
  root.style.cssText =
    'position:fixed;left:0;right:0;bottom:0;z-index:15;display:none;justify-content:space-between;align-items:flex-end;padding:0 max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));pointer-events:none;box-sizing:border-box;user-select:none;-webkit-user-select:none;touch-action:none';

  // Левая зона: виртуальный аналоговый стик
  const stickBase = document.createElement('div');
  stickBase.setAttribute('data-aether-stick', '');
  stickBase.style.cssText =
    'position:relative;width:118px;height:118px;border-radius:50%;border:2px solid rgba(110,235,255,0.38);background:rgba(10,16,26,0.52);backdrop-filter:blur(4px);pointer-events:auto;touch-action:none';

  const stickKnob = document.createElement('div');
  stickKnob.style.cssText =
    'position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;border:2px solid rgba(140,245,255,0.75);background:rgba(42,196,232,0.55);pointer-events:none';
  stickBase.appendChild(stickKnob);

  // Правая зона: ATK, CAST, DASH
  const rightGroup = document.createElement('div');
  rightGroup.style.cssText =
    'display:grid;grid-template-columns:repeat(2,64px);grid-template-rows:repeat(2,64px);gap:10px;pointer-events:none';

  const heldKeys = new Set<string>();
  const btnPointers = new Map<number, { code: string; el: HTMLButtonElement; baseBg: string }>();

  const makeBtn = (
    code: string,
    label: string,
    area: string,
    bg: string,
    border: string,
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.setAttribute('data-aether-btn', code);
    btn.style.cssText = `grid-area:${area};width:64px;height:64px;border-radius:50%;border:2px solid ${border};background:${bg};color:#f4f8ff;font:700 13px/1 system-ui,sans-serif;pointer-events:auto;touch-action:none;backdrop-filter:blur(4px)`;
    const onDown = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      try {
        btn.setPointerCapture?.(e.pointerId);
      } catch {
        /* ignore */
      }
      btnPointers.set(e.pointerId, { code, el: btn, baseBg: bg });
      heldKeys.add(code);
      btn.style.background = 'rgba(245,175,35,0.85)';
      btn.style.color = '#10151f';
    };
    const onUp = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      const entry = btnPointers.get(e.pointerId);
      if (!entry) return;
      btnPointers.delete(e.pointerId);
      let stillHeld = false;
      for (const v of btnPointers.values()) {
        if (v.code === entry.code) {
          stillHeld = true;
          break;
        }
      }
      if (!stillHeld) {
        heldKeys.delete(entry.code);
        entry.el.style.background = entry.baseBg;
        entry.el.style.color = '#f4f8ff';
      }
    };
    btn.addEventListener('pointerdown', onDown);
    btn.addEventListener('pointerup', onUp);
    btn.addEventListener('pointercancel', onUp);
    btn.addEventListener('lostpointercapture', onUp);
    rightGroup.appendChild(btn);
    return btn;
  };

  makeBtn('KeyK', 'CAST', '1 / 2', 'rgba(130,68,235,0.68)', 'rgba(202,148,255,0.75)');
  makeBtn('Space', 'DASH', '2 / 1', 'rgba(26,158,196,0.68)', 'rgba(110,238,255,0.75)');
  makeBtn('KeyJ', 'ATK', '2 / 2', 'rgba(220,74,52,0.74)', 'rgba(255,168,128,0.82)');

  // Логика виртуального стика
  let stickPointerId: number | null = null;
  let stickDx = 0;
  let stickDz = 0;

  const updateStick = (clientX: number, clientY: number): void => {
    const rect = stickBase.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 1e-4) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    stickKnob.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
    stickDx = maxR > 0 ? dx / maxR : 0;
    stickDz = maxR > 0 ? dy / maxR : 0;
  };

  const resetStick = (): void => {
    stickPointerId = null;
    stickDx = 0;
    stickDz = 0;
    stickKnob.style.transform = 'translate(0px,0px)';
  };

  const onStickDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (stickPointerId !== null) return;
    stickPointerId = e.pointerId;
    try {
      stickBase.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    updateStick(e.clientX, e.clientY);
  };
  const onStickMove = (e: PointerEvent): void => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };
  const onStickUp = (e: PointerEvent): void => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    e.stopPropagation();
    resetStick();
  };

  stickBase.addEventListener('pointerdown', onStickDown);
  stickBase.addEventListener('pointermove', onStickMove);
  stickBase.addEventListener('pointerup', onStickUp);
  stickBase.addEventListener('pointercancel', onStickUp);
  stickBase.addEventListener('lostpointercapture', onStickUp);

  root.appendChild(stickBase);
  root.appendChild(rightGroup);
  document.body.appendChild(root);

  const clearAll = (): void => {
    resetStick();
    for (const entry of btnPointers.values()) {
      entry.el.style.background = entry.baseBg;
      entry.el.style.color = '#f4f8ff';
    }
    btnPointers.clear();
    heldKeys.clear();
  };

  return {
    sync(state: AetherState, input: InputSnapshot): InputSnapshot {
      const paused = document.documentElement.dataset.pngPaused === '1';
      const show =
        Boolean(input.isTouch) && !paused && state.status === 'playing' && state.phase !== 'relic';
      if (show) {
        if (root.hidden) {
          root.hidden = false;
          root.style.display = 'flex';
        }
      } else if (!root.hidden) {
        clearAll();
        root.hidden = true;
        root.style.display = 'none';
      }

      if (!show && heldKeys.size === 0 && stickDx === 0 && stickDz === 0) {
        return input;
      }

      const merged = new Set(input.keysDown);
      for (const code of heldKeys) merged.add(code);
      if (stickDx > 0.28) merged.add('KeyD');
      else if (stickDx < -0.28) merged.add('KeyA');
      if (stickDz < -0.28) merged.add('KeyW');
      else if (stickDz > 0.28) merged.add('KeyS');

      return {
        keysDown: merged,
        pointerX: input.pointerX,
        pointerY: input.pointerY,
        pointerButtons: input.pointerButtons,
        wheelDelta: input.wheelDelta,
        isTouch: input.isTouch,
      };
    },

    dispose(): void {
      clearAll();
      stickBase.removeEventListener('pointerdown', onStickDown);
      stickBase.removeEventListener('pointermove', onStickMove);
      stickBase.removeEventListener('pointerup', onStickUp);
      stickBase.removeEventListener('pointercancel', onStickUp);
      stickBase.removeEventListener('lostpointercapture', onStickUp);
      root.remove();
    },
  };
}
