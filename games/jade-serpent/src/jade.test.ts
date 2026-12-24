import { FIXED_DT, type InputSnapshot } from '@playnewgame/cartridge-core';
import { describe, expect, it } from 'vitest';
import { createJadeAudio, createNoopJadeAudio } from './audio-adapter';
import { LEVEL_COUNT, ORB_DIAMETER, VIEW_HEIGHT, VIEW_WIDTH } from './constants';
import { createGame, type JadeRenderFrame, type JadeRenderer } from './index';
import { LEVEL_BLUEPRINTS, getCompiledTrack, sampleTrack } from './levels';
import {
  JADE_ALL_WON,
  JADE_LEVEL_WON,
  JADE_LOST,
  JADE_PLAYING,
  ORB_SPECIAL_BOMB,
  ORB_SPECIAL_NONE,
  ORB_SPECIAL_REVERSE,
  ORB_SPECIAL_SLOW,
} from './render-types';
import { deserializeJadeWorld, serializeJadeWorld } from './serialize';
import { loadJadeLevel, resolveMatchesAt, stepJadeWorld } from './simulation';
import { createJadeWorldState } from './state';

function makeInput(
  keys: readonly string[] = [],
  pointerX = 0.5,
  pointerY = 0.5,
  pointerButtons = 0,
  isTouch = false,
): InputSnapshot {
  return {
    keysDown: new Set(keys),
    pointerX,
    pointerY,
    pointerButtons,
    wheelDelta: 0,
    isTouch,
  };
}

function createCaptureRenderer(): {
  renderer: JadeRenderer;
  lastFrame: () => JadeRenderFrame | null;
} {
  let frame: JadeRenderFrame | null = null;
  return {
    renderer: {
      init(): void {},
      render(f: JadeRenderFrame): void {
        frame = f;
      },
    },
    lastFrame: () => frame,
  };
}

describe('Jade Serpent — 12 temple splines, chain combos, specials, touch, and determinism', () => {
  it('compiles all 12 temple spline tracks cleanly with valid bounds, clearance, and progression', () => {
    expect(LEVEL_BLUEPRINTS.length).toBe(LEVEL_COUNT);

    for (let i = 0; i < LEVEL_COUNT; i++) {
      const track = getCompiledTrack(i);
      const bp = track.blueprint;

      expect(track.totalLength).toBeGreaterThan(1200);
      expect(track.trackPoints.length).toBe(360);
      expect(bp.colorCount).toBeGreaterThanOrEqual(4);
      expect(bp.colorCount).toBeLessThanOrEqual(6);
      expect(bp.name.toLowerCase()).not.toContain('zuma');

      // Таблица длин дуги строго монотонна, координаты внутри экрана
      for (let k = 0; k < track.lutS.length; k++) {
        if (k > 0) expect(track.lutS[k]).toBeGreaterThanOrEqual(track.lutS[k - 1]);
        expect(track.lutX[k]).toBeGreaterThanOrEqual(36);
        expect(track.lutX[k]).toBeLessThanOrEqual(VIEW_WIDTH - 36);
        expect(track.lutY[k]).toBeGreaterThanOrEqual(52);
        expect(track.lutY[k]).toBeLessThanOrEqual(VIEW_HEIGHT - 36);
      }

      // Пушка-идол не перекрывается желобом трассы
      let minShooterDist = Infinity;
      for (let k = 0; k < track.trackPoints.length; k += 2) {
        const d = Math.hypot(
          track.trackPoints[k] - bp.shooterX,
          track.trackPoints[k + 1] - bp.shooterY,
        );
        if (d < minShooterDist) minShooterDist = d;
      }
      expect(minShooterDist, `Track ${i} (${bp.name}) idol clearance`).toBeGreaterThanOrEqual(42);
    }

    // Прогрессия: уровень 1 имеет 4 цвета и более спокойную скорость, уровень 12 — 6 цветов и выше скорость
    expect(LEVEL_BLUEPRINTS[0].colorCount).toBe(4);
    expect(LEVEL_BLUEPRINTS[LEVEL_COUNT - 1].colorCount).toBe(6);
    expect(LEVEL_BLUEPRINTS[LEVEL_COUNT - 1].baseSpeed).toBeGreaterThan(
      LEVEL_BLUEPRINTS[0].baseSpeed,
    );
  });

  it('starts in a safe, vibrant opening frame with English tutorial and 3s idle breathing room', () => {
    const cap = createCaptureRenderer();
    const game = createGame({ renderer: cap.renderer });
    game.init({} as HTMLCanvasElement, null);
    game.loadDefaultState();
    game.render(0);

    const frame = cap.lastFrame();
    expect(frame).not.toBeNull();
    if (!frame) return;

    expect(game.meta.id).toBe('jade-serpent');
    expect(game.meta.resolution).toEqual([960, 540]);
    expect(game.meta.touchControls).toBe('custom');
    expect((game.meta.tutorial ?? '').toLowerCase()).not.toContain('zuma');
    expect(game.meta.controlsHint.toLowerCase()).not.toContain('zuma');
    const lines = (game.meta.tutorial ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    expect(lines.length).toBe(3);

    expect(frame.orbs.length).toBeGreaterThanOrEqual(18);
    expect(frame.skullDanger).toBe(0);
    expect(frame.outcome).toBe(JADE_PLAYING);
    expect(game.getStatusOverlay?.()).toBeNull();

    // 180 тиков без ввода — игрок не проигрывает, цепочка плавно катится
    const idle = makeInput([]);
    for (let t = 0; t < 180; t++) {
      game.step(FIXED_DT, idle);
    }
    game.render(0);
    expect(cap.lastFrame()?.outcome).toBe(JADE_PLAYING);
    expect(game.getStatusOverlay?.()).toBeNull();
  });

  it('inserts fired orb into chain and pops 3+ matching orbs with score increase', () => {
    const audio = createNoopJadeAudio();
    const state = createJadeWorldState(0);
    loadJadeLevel(state, 0, false);

    // Собираем короткую цепочку: [0, 0, 1] прямо напротив пушки
    state.remainingToSpawn = 0;
    state.orbs = [
      { s: 300, prevS: 300, color: 0, special: ORB_SPECIAL_NONE, insertFlash: 0 },
      {
        s: 300 + ORB_DIAMETER,
        prevS: 300 + ORB_DIAMETER,
        color: 0,
        special: ORB_SPECIAL_NONE,
        insertFlash: 0,
      },
      {
        s: 300 + ORB_DIAMETER * 2,
        prevS: 300 + ORB_DIAMETER * 2,
        color: 1,
        special: ORB_SPECIAL_NONE,
        insertFlash: 0,
      },
    ];

    const targetPos = { x: 0, y: 0, angle: 0 };
    sampleTrack(state.track, state.orbs[1].s, targetPos);
    const px = targetPos.x / VIEW_WIDTH;
    const py = targetPos.y / VIEW_HEIGHT;

    state.shooter.currentColor = 0;
    state.shooter.nextColor = 1;
    state.shooter.cooldown = 0;

    // Выстрел по ЛКМ в пару шаров цвета 0
    stepJadeWorld(state, FIXED_DT, makeInput([], px, py, 1, false), audio);
    expect(state.shots.length).toBe(1);

    // Прогоняем полёт снаряда до попадания и взрыва 3 шаров цвета 0
    for (let t = 0; t < 45; t++) {
      stepJadeWorld(state, FIXED_DT, makeInput([], px, py, 0, false), audio);
    }

    expect(state.shots.length).toBe(0);
    expect(state.orbs.length).toBe(1);
    expect(state.orbs[0].color).toBe(1);
    expect(state.score).toBeGreaterThanOrEqual(75);
  });

  it('triggers magnetic gap pullback and chain combo when matching colors frame a gap', () => {
    const audio = createNoopJadeAudio();
    const state = createJadeWorldState(0);
    loadJadeLevel(state, 0, false);
    state.remainingToSpawn = 0;

    // Конфигурация [Red, Red, Blue, Blue, Blue, Red, Green]
    state.orbs = [
      { s: 200, prevS: 200, color: 1, special: 0, insertFlash: 0 },
      { s: 200 + ORB_DIAMETER, prevS: 200 + ORB_DIAMETER, color: 1, special: 0, insertFlash: 0 },
      {
        s: 200 + ORB_DIAMETER * 2,
        prevS: 200 + ORB_DIAMETER * 2,
        color: 2,
        special: 0,
        insertFlash: 0,
      },
      {
        s: 200 + ORB_DIAMETER * 3,
        prevS: 200 + ORB_DIAMETER * 3,
        color: 2,
        special: 0,
        insertFlash: 0,
      },
      {
        s: 200 + ORB_DIAMETER * 4,
        prevS: 200 + ORB_DIAMETER * 4,
        color: 2,
        special: 0,
        insertFlash: 0,
      },
      {
        s: 200 + ORB_DIAMETER * 5,
        prevS: 200 + ORB_DIAMETER * 5,
        color: 1,
        special: 0,
        insertFlash: 0,
      },
      {
        s: 200 + ORB_DIAMETER * 6,
        prevS: 200 + ORB_DIAMETER * 6,
        color: 0,
        special: 0,
        insertFlash: 0,
      },
    ];

    // Взрываем среднюю тройку Blue -> образуется разрыв между [Red, Red] и [Red, Green]
    const popped1 = resolveMatchesAt(state, 3, audio, false);
    expect(popped1).toBe(3);
    expect(state.combo).toBe(1);
    expect(state.orbs.length).toBe(4);

    // Прогоняем 30 тиков — передний Red должен притянуться магнитом назад и взорвать тройку Red в комбо x2!
    let peakCombo = state.combo;
    for (let t = 0; t < 30; t++) {
      stepJadeWorld(state, FIXED_DT, makeInput([]), audio);
      if (state.combo > peakCombo) peakCombo = state.combo;
    }

    expect(peakCombo).toBeGreaterThanOrEqual(2);
    expect(state.orbs.length).toBe(1);
    expect(state.orbs[0].color).toBe(0);
    expect(state.score).toBeGreaterThanOrEqual(75 + 150);
  });

  it('activates Slow, Reverse, and Bomb special orbs deterministically', () => {
    const audio = createNoopJadeAudio();

    // 1. Slow
    const stSlow = createJadeWorldState(0);
    loadJadeLevel(stSlow, 0, false);
    stSlow.remainingToSpawn = 0;
    stSlow.orbs = [
      { s: 300, prevS: 300, color: 0, special: ORB_SPECIAL_SLOW, insertFlash: 0 },
      { s: 332, prevS: 332, color: 0, special: 0, insertFlash: 0 },
      { s: 364, prevS: 364, color: 0, special: 0, insertFlash: 0 },
      { s: 460, prevS: 460, color: 2, special: 0, insertFlash: 0 },
    ];
    resolveMatchesAt(stSlow, 0, audio, false);
    expect(stSlow.slowTimer).toBeGreaterThan(4);

    // 2. Reverse откатывает цепочку назад
    const stRev = createJadeWorldState(0);
    loadJadeLevel(stRev, 0, false);
    stRev.remainingToSpawn = 0;
    stRev.orbs = [
      { s: 300, prevS: 300, color: 1, special: ORB_SPECIAL_REVERSE, insertFlash: 0 },
      { s: 332, prevS: 332, color: 1, special: 0, insertFlash: 0 },
      { s: 364, prevS: 364, color: 1, special: 0, insertFlash: 0 },
      { s: 520, prevS: 520, color: 3, special: 0, insertFlash: 0 },
    ];
    resolveMatchesAt(stRev, 0, audio, false);
    expect(stRev.reverseTimer).toBeGreaterThan(2);
    const sBefore = stRev.orbs[0].s;
    for (let t = 0; t < 20; t++) {
      stepJadeWorld(stRev, FIXED_DT, makeInput([]), audio);
    }
    expect(stRev.orbs[0].s).toBeLessThan(sBefore - 30);

    // 3. Bomb уничтожает соседние шары разных цветов в радиусе взрыва
    const stBomb = createJadeWorldState(0);
    loadJadeLevel(stBomb, 0, false);
    stBomb.remainingToSpawn = 0;
    stBomb.orbs = [
      { s: 300, prevS: 300, color: 2, special: 0, insertFlash: 0 },
      { s: 332, prevS: 332, color: 0, special: ORB_SPECIAL_BOMB, insertFlash: 0 },
      { s: 364, prevS: 364, color: 0, special: 0, insertFlash: 0 },
      { s: 396, prevS: 396, color: 0, special: 0, insertFlash: 0 },
      { s: 428, prevS: 428, color: 3, special: 0, insertFlash: 0 },
      { s: 900, prevS: 900, color: 1, special: 0, insertFlash: 0 },
    ];
    resolveMatchesAt(stBomb, 2, audio, false);
    // Соседние шары (color 2 на s=300 и color 3 на s=428) уничтожены взрывом, дальний (s=900) уцелел
    expect(stBomb.orbs.length).toBe(1);
    expect(stBomb.orbs[0].s).toBe(900);
  });

  it('supports touch tap/drag aim-and-release fire, idol tap swap, and level transitions', () => {
    const audio = createJadeAudio(null);
    expect(() => {
      audio.unlock();
      audio.playFire();
      audio.playSwap();
      audio.playInsert();
      audio.playPop(2, 3);
      audio.playSlow();
      audio.playReverse();
      audio.playBomb();
      audio.playWin();
      audio.playLose();
      audio.dispose();
    }).not.toThrow();

    const state = createJadeWorldState(0);
    loadJadeLevel(state, 0, false);
    const bp = state.track.blueprint;

    // Тап по центру идола на сенсорном экране -> смена шара без выстрела
    const c0 = state.shooter.currentColor;
    const c1 = state.shooter.nextColor;
    const idolPx = bp.shooterX / VIEW_WIDTH;
    const idolPy = bp.shooterY / VIEW_HEIGHT;
    stepJadeWorld(state, FIXED_DT, makeInput([], idolPx, idolPy, 1, true), audio);
    stepJadeWorld(state, FIXED_DT, makeInput([], idolPx, idolPy, 0, true), audio);
    expect(state.shooter.currentColor).toBe(c1);
    expect(state.shooter.nextColor).toBe(c0);
    expect(state.shots.length).toBe(0);

    // Драг пальцем вне идола -> прицел без выстрела, отпускание -> выстрел!
    stepJadeWorld(state, FIXED_DT, makeInput([], 0.85, 0.25, 1, true), audio);
    expect(state.shots.length).toBe(0);
    stepJadeWorld(state, FIXED_DT, makeInput([], 0.85, 0.25, 0, true), audio);
    expect(state.shots.length).toBe(1);

    // Переходы Next Level / Retry / All 12 Won через CartridgeGame
    const game = createGame();
    game.loadDefaultState();
    expect(game.getStatusOverlay?.()).toBeNull();

    // Победа на уровне 1 -> Next Level (2/12)
    const winLv1 = createJadeWorldState(0);
    loadJadeLevel(winLv1, 0, false);
    winLv1.outcome = JADE_LEVEL_WON;
    winLv1.score = 1200;
    game.deserializeState(serializeJadeWorld(winLv1));
    expect(game.getStatusOverlay?.()?.title).toContain('Temple 1 Cleared');
    expect(game.getStatusOverlay?.()?.actionLabel).toContain('2/12');
    game.onStatusAction?.();
    expect(game.getStatusOverlay?.()).toBeNull();
    const afterNext = createJadeWorldState(0);
    deserializeJadeWorld(afterNext, game.serializeState());
    expect(afterNext.levelIndex).toBe(1);
    expect(afterNext.score).toBe(1200);

    // Поражение на уровне 2 -> Retry оставляет уровень 2
    afterNext.outcome = JADE_LOST;
    game.deserializeState(serializeJadeWorld(afterNext));
    expect(game.getStatusOverlay?.()?.title).toContain('Skull');
    game.onRestart?.();
    const afterRetry = createJadeWorldState(0);
    deserializeJadeWorld(afterRetry, game.serializeState());
    expect(afterRetry.levelIndex).toBe(1);
    expect(afterRetry.outcome).toBe(JADE_PLAYING);

    // Победа на уровне 12 -> Play Again сбрасывает на уровень 1
    const winAll = createJadeWorldState(11);
    loadJadeLevel(winAll, 11, false);
    winAll.outcome = JADE_ALL_WON;
    game.deserializeState(serializeJadeWorld(winAll));
    expect(game.getStatusOverlay?.()?.title).toContain('All 12 Temples');
    game.onStatusAction?.();
    const afterReset = createJadeWorldState(0);
    deserializeJadeWorld(afterReset, game.serializeState());
    expect(afterReset.levelIndex).toBe(0);
    expect(afterReset.outcome).toBe(JADE_PLAYING);
  });

  it('satisfies byte-for-byte round-trip serialization (<= 4 KB) and 300-tick determinism', () => {
    const gameA = createGame();
    gameA.loadDefaultState();

    const script = (t: number): InputSnapshot => {
      const angle = (t * 0.11) % (Math.PI * 2);
      const px = Math.max(0.05, Math.min(0.95, 0.5 + Math.cos(angle) * 0.35));
      const py = Math.max(0.1, Math.min(0.9, 0.5 + Math.sin(angle) * 0.35));
      const fire = t % 24 === 8 ? 1 : 0;
      const keys = t % 55 === 20 ? ['KeyE'] : [];
      return makeInput(keys, px, py, fire, false);
    };

    // Прогоняем 70 тиков с выстрелами, вставками и сменой шаров
    for (let t = 0; t < 70; t++) {
      gameA.step(FIXED_DT, script(t));
    }

    const snap = gameA.serializeState();
    expect(snap.byteLength).toBeGreaterThan(60);
    expect(snap.byteLength).toBeLessThanOrEqual(4096);

    const gameB = createGame();
    gameB.deserializeState(snap);
    expect(gameB.serializeState()).toEqual(snap);

    // 300 тиков после восстановления обязаны побайтово совпасть с непрерывной симуляцией
    for (let t = 70; t < 370; t++) {
      const inp = script(t);
      gameA.step(FIXED_DT, inp);
      gameB.step(FIXED_DT, inp);
    }

    expect(gameB.serializeState()).toEqual(gameA.serializeState());

    // Проверка отладочной геометрии
    const dbg = gameA.getDebugOverlayGeometry?.();
    expect(dbg).toBeInstanceOf(Float32Array);
    if (dbg) {
      expect(dbg.length).toBeGreaterThan(100);
      expect(dbg.length % 4).toBe(0);
      for (let i = 0; i < dbg.length; i++) {
        expect(Number.isFinite(dbg[i])).toBe(true);
      }
    }
  });
});
