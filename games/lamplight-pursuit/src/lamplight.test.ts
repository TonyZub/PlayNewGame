import { FIXED_DT, type InputSnapshot } from '@playnewgame/cartridge-core';
import { describe, expect, it } from 'vitest';
import { createGame, type LamplightRenderFrame, type LamplightRenderer } from './index';
import { buildMineNavGraph, findNavPath, findNearestNavNode } from './nav-adapter';
import { OUTCOME_CAUGHT, OUTCOME_PLAYING, OUTCOME_WON, STALKER_BLINDED } from './render-types';
import { createWorldState } from './state';
import { createLamplightAudio, createNoopAudio } from './audio-adapter';
import { stepHero } from './physics';
import { isStalkerPenetratingSolids, setupShowcaseStalkers, stepStalkers } from './ai';
import { GRAVITY, JUMP_SPEED, STALKER_RADIUS, VIEW_HEIGHT, VIEW_WIDTH } from './constants';
import { MINE_WALL_THICKNESS, buildMineLevel } from './level';
import { SOLID_BARRICADE } from './render-types';
import { deserializeWorld, serializeWorld } from './serialize';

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
  renderer: LamplightRenderer;
  lastFrame: () => LamplightRenderFrame | null;
} {
  let frame: LamplightRenderFrame | null = null;
  return {
    renderer: {
      init(): void {},
      render(f: LamplightRenderFrame): void {
        frame = f;
      },
    },
    lastFrame: () => frame,
  };
}

describe('Lamplight Pursuit — showcase, physics, AI, and deterministic serialization', () => {
  it('initializes safe grounded start with distant stalkers, English tutorial, and 3s breathing room', () => {
    const cap = createCaptureRenderer();
    const game = createGame({ renderer: cap.renderer });
    game.init({} as HTMLCanvasElement, null);
    game.loadDefaultState();
    game.render(0);

    const frame = cap.lastFrame();
    expect(frame).not.toBeNull();
    if (!frame) return;

    expect(game.meta.id).toBe('lamplight-pursuit');
    expect(game.meta.resolution).toEqual([960, 540]);
    expect(game.meta.touchControls).toBe('platformer');
    expect(game.meta.controlsHint).toContain('R: Restart');
    expect(game.meta.controlsHint).toContain('F9');
    expect(game.meta.tutorial).toBeTruthy();
    const tutorialLines = (game.meta.tutorial ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    expect(tutorialLines.length).toBe(3);

    // Герой устойчиво стоит на стартовой платформе с полным запасом масла
    expect(frame.hero.onGround).toBe(true);
    expect(frame.hero.vx).toBe(0);
    expect(frame.hero.vy).toBe(0);
    expect(frame.hero.oil).toBeGreaterThan(0.9);
    expect(frame.stalkers.length).toBe(4);
    expect(frame.stalkers[0].tailPoints.length).toBe(12);
    expect(frame.stalkers[0].limbPoints.length).toBe(8);
    expect(game.getStatusOverlay?.()).toBeNull();

    // Герой и дальний преследователь #0 читаемы в окне 960x540
    const heroScreenX = frame.hero.x - frame.cameraX;
    const heroScreenY = frame.hero.y - frame.cameraY;
    expect(heroScreenX).toBeGreaterThan(80);
    expect(heroScreenX).toBeLessThan(880);
    expect(heroScreenY).toBeGreaterThan(60);
    expect(heroScreenY).toBeLessThan(480);

    const s0ScreenX = frame.stalkers[0].x - frame.cameraX;
    const s0ScreenY = frame.stalkers[0].y - frame.cameraY;
    expect(s0ScreenX).toBeGreaterThan(40);
    expect(s0ScreenX).toBeLessThan(920);
    expect(s0ScreenY).toBeGreaterThan(40);
    expect(s0ScreenY).toBeLessThan(500);

    // Все хищники стартуют на безопасной дистанции (> 300 px)
    for (const st of frame.stalkers) {
      expect(Math.hypot(st.x - frame.hero.x, st.y - frame.hero.y)).toBeGreaterThan(300);
    }

    // Без ввода игрок стоит на платформе и гарантированно выживает минимум 3 секунды (180 тиков)
    const idle = makeInput([]);
    for (let t = 0; t < 180; t++) {
      game.step(FIXED_DT, idle);
    }
    game.render(0);
    const after3s = cap.lastFrame();
    expect(after3s).not.toBeNull();
    expect(after3s?.outcome).toBe(OUTCOME_PLAYING);
    expect(after3s?.hero.onGround).toBe(true);
    expect(game.getStatusOverlay?.()).toBeNull();
  });

  it('returns proper getStatusOverlay() on Game Over, Victory, and resets cleanly on restart', () => {
    const game = createGame();
    game.loadDefaultState();
    expect(game.getStatusOverlay?.()).toBeNull();

    // Имитируем проигрыш (OUTCOME_CAUGHT) через сериализованное состояние
    const caughtState = createWorldState();
    caughtState.outcome = OUTCOME_CAUGHT;
    game.deserializeState(serializeWorld(caughtState));
    expect(game.getStatusOverlay?.()).toEqual({
      title: 'Caught in the Dark',
      subtitle: 'A shadow stalker reached you. Aim your lantern to hold them back.',
      actionLabel: 'Restart (R)',
    });

    // Рестарт по KeyR возвращает в активную игру и очищает оверлей
    game.step(FIXED_DT, makeInput(['KeyR']));
    expect(game.getStatusOverlay?.()).toBeNull();

    // Имитируем победу (OUTCOME_WON)
    const wonState = createWorldState();
    wonState.outcome = OUTCOME_WON;
    wonState.beaconLit = 1;
    game.deserializeState(serializeWorld(wonState));
    expect(game.getStatusOverlay?.()).toEqual({
      title: 'Beacon Lit!',
      subtitle: 'You escaped the mine.',
      actionLabel: 'Play Again (R)',
    });

    // loadDefaultState() (вызывается кнопкой Restart / KeyR в runtime.ts) сбрасывает оверлей
    game.loadDefaultState();
    expect(game.getStatusOverlay?.()).toBeNull();
  });

  it('builds a connected nav2d platform graph and finds jump/fall paths across mine tiers', () => {
    const level = buildMineLevel(0x4c414d50);
    const graph = buildMineNavGraph(level);

    expect(graph.nodes.length).toBeGreaterThan(30);
    expect(graph.edges.length).toBeGreaterThan(60);

    const hasJumpEdge = graph.edges.some((e) => e.kind === 'jump');
    const hasFallEdge = graph.edges.some((e) => e.kind === 'fall');
    expect(hasJumpEdge).toBe(true);
    expect(hasFallEdge).toBe(true);

    // Путь от нижне-левого яруса до правого яруса через провал
    const start = findNearestNavNode(graph, 410, 1274);
    const goal = findNearestNavNode(graph, 960, 1088);
    const path = findNavPath(graph, start, goal);
    expect(path.length).toBeGreaterThan(2);
    expect(path[0]).toBe(start);
    expect(path[path.length - 1]).toBe(goal);

    // Связность nav2d от стартовой платформы до самого верха (Зал сигнального маяка, y = 250)
    const startLedgeNode = findNearestNavNode(graph, 455, 1124 - STALKER_RADIUS);
    const beaconHallNode = findNearestNavNode(graph, level.beacon.x, 250 - STALKER_RADIUS);
    const summitPath = findNavPath(graph, startLedgeNode, beaconHallNode);
    expect(summitPath.length).toBeGreaterThan(4);
    expect(summitPath[0]).toBe(startLedgeNode);
    expect(summitPath[summitPath.length - 1]).toBe(beaconHallNode);

    // Проверка лёгкого подъёма обычными прыжками (без обязательных wall-jump):
    // BFS по горизонтальным платформам с шагом вверх <= 92 px (при H_max ~ 115 px) и зазором <= 185 px
    const maxJumpH = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    expect(maxJumpH).toBeGreaterThan(110);
    const ledges = level.solids.filter(
      (b) => b.kind !== SOLID_BARRICADE && b.y >= 100 && b.w >= 100 && b.h <= 40,
    );
    const startIdx = ledges.findIndex((b) => b.y === 1124 && b.x <= 455 && b.x + b.w >= 455);
    const beaconIdx = ledges.findIndex((b) => b.y === 250 && b.x <= 720 && b.x + b.w >= 720);
    expect(startIdx).toBeGreaterThanOrEqual(0);
    expect(beaconIdx).toBeGreaterThanOrEqual(0);

    const visited = new Set<number>([startIdx]);
    const queue: number[] = [startIdx];
    while (queue.length > 0) {
      const ci = queue.shift() as number;
      const a = ledges[ci];
      for (let j = 0; j < ledges.length; j++) {
        if (visited.has(j)) continue;
        const b = ledges[j];
        const climb = a.y - b.y; // > 0 вверх
        if (climb > 92 || climb < -260) continue;
        const horizGap = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
        if (horizGap > 185) continue;
        visited.add(j);
        queue.push(j);
      }
    }
    expect(visited.has(beaconIdx)).toBe(true);

    // В любом окне камеры видимых блоков <= MAX_SOLIDS (36) для SDF-шейдера
    for (let cy = 0; cy <= level.height - VIEW_HEIGHT; cy += 90) {
      for (let cx = 0; cx <= level.width - VIEW_WIDTH; cx += 120) {
        const visCount = level.solids.filter(
          (s) =>
            s.x + s.w >= cx - 270 &&
            s.x <= cx + VIEW_WIDTH + 270 &&
            s.y + s.h >= cy - 270 &&
            s.y <= cy + VIEW_HEIGHT + 270,
        ).length;
        expect(visCount).toBeLessThanOrEqual(36);
      }
    }
  });

  it('keeps all stalkers strictly inside mine walls and outside solid platforms over 600 ticks', () => {
    const audio = createNoopAudio();
    const state = createWorldState();
    const graph = buildMineNavGraph(state.level);
    setupShowcaseStalkers(state, graph);

    const minX = MINE_WALL_THICKNESS + STALKER_RADIUS - 0.05;
    const maxX = state.level.width - MINE_WALL_THICKNESS - STALKER_RADIUS + 0.05;
    const minY = MINE_WALL_THICKNESS + STALKER_RADIUS - 0.05;
    const maxY = state.level.height - MINE_WALL_THICKNESS - STALKER_RADIUS + 0.05;

    for (let t = 0; t < 600; t++) {
      // Активное движение героя, прыжки и наведение луча фонаря прямо на ближайшего хищника
      const keys: string[] = [];
      if (t % 120 < 55) keys.push('KeyD');
      else if (t % 120 < 105) keys.push('KeyA');
      if (t % 42 === 4 || t % 42 === 5) keys.push('Space');
      if (t % 30 < 18) keys.push('ShiftLeft');

      // Целимся лучом в одного из хищников, чтобы провоцировать ослепление и отступление у краёв/стен
      const focusStalker = state.stalkers[Math.floor(t / 75) % state.stalkers.length];
      const px = Math.max(0, Math.min(1, (focusStalker.x - state.camera.x) / VIEW_WIDTH));
      const py = Math.max(0, Math.min(1, (focusStalker.y - state.camera.y) / VIEW_HEIGHT));

      // Поддерживаем масло и статус игры, чтобы хищники охотились все 600 тиков подряд
      state.hero.oil = 0.85;
      state.outcome = OUTCOME_PLAYING;

      stepHero(state, FIXED_DT, makeInput(keys, px, py, t % 20 < 10 ? 1 : 0), audio);
      stepStalkers(state, graph, FIXED_DT, audio);
      state.tick++;

      for (const s of state.stalkers) {
        expect(Number.isFinite(s.x)).toBe(true);
        expect(Number.isFinite(s.y)).toBe(true);
        expect(s.x).toBeGreaterThanOrEqual(minX);
        expect(s.x).toBeLessThanOrEqual(maxX);
        expect(s.y).toBeGreaterThanOrEqual(minY);
        expect(s.y).toBeLessThanOrEqual(maxY);
        expect(
          isStalkerPenetratingSolids(
            s.x,
            s.y,
            state.level.solids,
            state.barricadeIntact,
            state.level.width,
            state.level.height,
          ),
        ).toBe(false);
      }
    }
  });

  it('prevents stalkers from getting stuck or freezing over 900 ticks of multi-tier chase', () => {
    const audio = createNoopAudio();
    const state = createWorldState();
    const graph = buildMineNavGraph(state.level);
    setupShowcaseStalkers(state, graph);

    const immobileStreak = new Int32Array(state.stalkers.length);
    const maxImmobileStreak = new Int32Array(state.stalkers.length);
    const totalMoved = new Float64Array(state.stalkers.length);

    // Герой меняет ярусы каждые 300 тиков (Ярус 3 -> Ярус 2 -> Ярус 1), чтобы хищники постоянно строили и проходили маршруты
    const heroWaypoints = [
      { x: 455, y: 1124 - 21 },
      { x: 410, y: 956 - 21 },
      { x: 960, y: 768 - 21 },
    ];

    for (let t = 0; t < 900; t++) {
      if (t === 0 || t === 300 || t === 600) {
        const wp = heroWaypoints[Math.floor(t / 300)];
        state.hero.x = wp.x;
        state.hero.y = wp.y;
        state.hero.vx = 0;
        state.hero.vy = 0;
        state.hero.onGround = true;
      }

      // Фонарь выключен/слабый (oil = 0), чтобы проверять чистое преследование без пауз от ослепления
      state.hero.oil = 0;
      state.outcome = OUTCOME_PLAYING;

      stepStalkers(state, graph, FIXED_DT, audio);
      state.tick++;

      for (let i = 0; i < state.stalkers.length; i++) {
        const s = state.stalkers[i];
        expect(
          isStalkerPenetratingSolids(
            s.x,
            s.y,
            state.level.solids,
            state.barricadeIntact,
            state.level.width,
            state.level.height,
          ),
        ).toBe(false);

        const stepDist = Math.hypot(s.x - s.prevX, s.y - s.prevY);
        totalMoved[i] += stepDist;

        const distToHero = Math.hypot(s.x - state.hero.x, s.y - state.hero.y);
        if (s.mode !== STALKER_BLINDED && distToHero > 40) {
          if (stepDist < 0.6) {
            immobileStreak[i]++;
            if (immobileStreak[i] > maxImmobileStreak[i]) {
              maxImmobileStreak[i] = immobileStreak[i];
            }
          } else {
            immobileStreak[i] = 0;
          }
        } else {
          immobileStreak[i] = 0;
        }
      }
    }

    for (let i = 0; i < state.stalkers.length; i++) {
      expect(maxImmobileStreak[i]).toBeLessThanOrEqual(90);
      expect(totalMoved[i]).toBeGreaterThan(600);
    }
  });

  it('allows stalkers to cleanly jump up and climb onto higher platforms when hero is above', () => {
    const audio = createNoopAudio();
    const state = createWorldState();
    const graph = buildMineNavGraph(state.level);
    setupShowcaseStalkers(state, graph);

    // Герой на Ярусе 1 справа (y = 768), хищник #0 стартует на Ярусе 3 справа (y = 1104)
    state.hero.x = 940;
    state.hero.y = 768 - 21;
    state.hero.vx = 0;
    state.hero.vy = 0;
    state.hero.onGround = true;
    state.hero.oil = 0;

    const s0 = state.stalkers[0];
    const startY = s0.y; // 1088
    let highestY = startY;

    for (let t = 0; t < 360; t++) {
      state.outcome = OUTCOME_PLAYING;
      stepStalkers(state, graph, FIXED_DT, audio);
      state.tick++;

      expect(
        isStalkerPenetratingSolids(
          s0.x,
          s0.y,
          state.level.solids,
          state.barricadeIntact,
          state.level.width,
          state.level.height,
        ),
      ).toBe(false);

      if (s0.y < highestY) {
        highestY = s0.y;
      }
    }

    // Хищник реально допрыгивает на более высокие ярусы (сокращая вертикальный разрыв минимум на 150 px)
    expect(startY - highestY).toBeGreaterThanOrEqual(150);
    expect(s0.y).toBeLessThan(960);
  });

  it('supports coyote-time, jump-buffer, wall-jump, oil pickup, barricade burning, and beacon victory', () => {
    const audio = createNoopAudio();
    const state = createWorldState();

    // 1. Ставим героя на правый край левой платформы (x = 260..615, y = 1124) и сходим с края -> coyote-time
    state.hero.x = 610;
    state.hero.y = 1124 - 21;
    state.hero.vx = 220;
    state.hero.vy = 0;
    state.hero.onGround = true;

    // Бежим 4 тика вправо — герой сошёл с платформы в воздух, но coyoteTimer ещё активен
    for (let i = 0; i < 4; i++) {
      stepHero(state, FIXED_DT, makeInput(['KeyD']), audio);
    }
    expect(state.hero.onGround).toBe(false);
    expect(state.hero.coyoteTimer).toBeGreaterThan(0);

    // Нажимаем прыжок в воздухе в окно coyote-time -> должен подпрыгнуть вверх!
    stepHero(state, FIXED_DT, makeInput(['KeyD', 'Space']), audio);
    expect(state.hero.vy).toBeLessThan(-400);

    // 2. Wall-jump от центральной вертикальной колонны (x = 665..693, y = 596..762)
    state.hero.x = 693 + 11;
    state.hero.y = 665;
    state.hero.vx = -60;
    state.hero.vy = 180;
    state.hero.onGround = false;
    state.hero.coyoteTimer = 0;
    state.hero.jumpHeldPrev = false;

    stepHero(state, FIXED_DT, makeInput(['KeyA']), audio);
    expect(state.hero.wallSlide).toBe(-1);

    stepHero(state, FIXED_DT, makeInput(['Space']), audio);
    expect(state.hero.vx).toBeGreaterThan(250);
    expect(state.hero.vy).toBeLessThan(-400);

    // 3. Сбор колбы масла (#0 на x=920, y=1076)
    state.hero.oil = 0.4;
    state.hero.x = 920;
    state.hero.y = 1076;
    state.hero.vx = 0;
    state.hero.vy = 0;
    stepHero(state, FIXED_DT, makeInput([]), audio);
    expect((state.flaskMask & 1) !== 0).toBe(true);
    expect(state.hero.oil).toBeGreaterThan(0.75);

    // 4. Сжигание баррикады #0 (x=1148, y=1020..1104) направленным лучом фонаря
    state.hero.x = 1050;
    state.hero.y = 1062;
    state.hero.facing = 1;
    state.hero.lanternAngle = 0; // прямо вправо на баррикаду #0
    state.hero.pointerAimActive = false;
    state.hero.oil = 0.9;
    const intactBefore = state.barricadeIntact[0];
    for (let i = 0; i < 60; i++) {
      stepHero(state, FIXED_DT, makeInput(['ShiftLeft']), audio);
    }
    expect(state.barricadeIntact[0]).toBeLessThan(intactBefore);
    expect(state.barricadeIntact[0]).toBeLessThanOrEqual(0.05);

    // 5. Зажигание сигнального маяка (победа)
    state.outcome = OUTCOME_PLAYING;
    state.hero.x = state.level.beacon.x;
    state.hero.y = state.level.beacon.y;
    state.hero.oil = 0.8;
    for (let i = 0; i < 60; i++) {
      stepHero(state, FIXED_DT, makeInput([]), audio);
    }
    expect(state.outcome).toBe(OUTCOME_WON);
    expect(state.beaconLit).toBe(1);
  });

  it('blinds stalkers under direct lantern light but not through stone walls', () => {
    const audio = createNoopAudio();
    const state = createWorldState();
    const graph = buildMineNavGraph(state.level);

    // Ставим героя и преследователя #0 на одной открытой платформе (ярус 3 справа, y = 1104)
    state.hero.x = 880;
    state.hero.y = 1104 - 21;
    state.hero.facing = 1;
    state.hero.lanternAngle = 0;
    state.hero.oil = 0.9;
    state.hero.lanternFocused = true;

    const s0 = state.stalkers[0];
    s0.x = 1020;
    s0.y = 1104 - 16;
    s0.mode = 0;
    s0.blindness = 0;
    s0.currentNode = findNearestNavNode(graph, s0.x, s0.y);

    // Преследователь #1 спрятан за каменной стеной x=220..248 на другой стороне
    const s1 = state.stalkers[1];
    s1.x = 140;
    s1.y = 1120 - 16;
    s1.mode = 0;
    s1.blindness = 0;
    s1.currentNode = findNearestNavNode(graph, s1.x, s1.y);

    for (let i = 0; i < 30; i++) {
      stepStalkers(state, graph, FIXED_DT, audio);
      state.tick++;
    }

    expect(s0.blindness).toBeGreaterThan(0.35);
    expect(s0.mode).toBe(STALKER_BLINDED);
    expect(s1.blindness).toBe(0);
  });

  it('supports jump-buffer on landing, variable jump height cut, caught outcome, and safe null audio', () => {
    const audio = createLamplightAudio(null);
    expect(() => {
      audio.unlock();
      audio.playStep();
      audio.playJump(true);
      audio.playLand(300);
      audio.playPickup();
      audio.playBlindHiss();
      audio.playBarricadeBreak();
      audio.playBeaconLit();
      audio.playCaught();
      audio.updateAmbient(0.5, 0.4);
      audio.dispose();
    }).not.toThrow();

    const state = createWorldState();
    const graph = buildMineNavGraph(state.level);

    // Jump-buffer: нажимаем прыжок за 3 тика до приземления на правый уступ (y = 1104)
    state.hero.x = 900;
    state.hero.y = 1104 - 21 - 14;
    state.hero.vx = 0;
    state.hero.vy = 260;
    state.hero.onGround = false;
    state.hero.coyoteTimer = 0;
    state.hero.jumpHeldPrev = false;

    // 1-й тик: нажали Space в воздухе -> взведён jumpBufferTimer
    stepHero(state, FIXED_DT, makeInput(['Space']), audio);
    expect(state.hero.jumpBufferTimer).toBeGreaterThan(0);

    // Следующие тики: герой касается земли и мгновенно отскакивает вверх
    let bouncedUp = false;
    for (let i = 0; i < 6; i++) {
      stepHero(state, FIXED_DT, makeInput(['Space']), audio);
      if (state.hero.vy < -400) {
        bouncedUp = true;
        break;
      }
    }
    expect(bouncedUp).toBe(true);

    // Variable jump height cut: раннее отпускание Space подрезает вертикальную скорость
    const vyBeforeCut = state.hero.vy;
    stepHero(state, FIXED_DT, makeInput([]), audio);
    expect(state.hero.vy).toBeGreaterThan(vyBeforeCut * 0.75);

    // Контакт с неослеплённым преследователем -> OUTCOME_CAUGHT
    state.outcome = OUTCOME_PLAYING;
    state.hero.oil = 0;
    state.stalkers[0].x = state.hero.x + 4;
    state.stalkers[0].y = state.hero.y;
    state.stalkers[0].blindness = 0;
    state.stalkers[0].mode = 0;
    stepStalkers(state, graph, FIXED_DT, audio);
    expect(state.outcome).toBe(OUTCOME_CAUGHT);
  });

  it('supports platformer touch controls (ArrowLeft/Right/Space/ShiftLeft) alongside touch-drag lantern aim', () => {
    const audio = createNoopAudio();
    const state = createWorldState();
    state.hero.x = 455;
    state.hero.y = 1124 - 21;
    state.hero.vx = 0;
    state.hero.vy = 0;
    state.hero.onGround = true;
    state.hero.oil = 0.9;
    state.camera.x = 160;
    state.camera.y = 825;

    // 1. Тап/драг по канвасу на сенсорном экране (isTouch: true, pointerButtons: 1) вместе с ArrowRight:
    // герой бежит вправо, фонарь наводится вверх-вправо, но фокус НЕ включается случайно без ShiftLeft
    const angleBefore = state.hero.lanternAngle;
    for (let i = 0; i < 6; i++) {
      stepHero(state, FIXED_DT, makeInput(['ArrowRight'], 0.8, 0.15, 1, true), audio);
    }
    expect(state.hero.vx).toBeGreaterThan(150);
    expect(state.hero.lanternAngle).not.toBe(angleBefore);
    expect(state.hero.lanternAngle).toBeLessThan(-0.15);
    expect(state.hero.lanternFocused).toBe(false);

    // 2. Удержание виртуальной кнопки Focus (ShiftLeft) + Jump (Space) одновременно с наведением тачем
    stepHero(
      state,
      FIXED_DT,
      makeInput(['ArrowLeft', 'Space', 'ShiftLeft'], 0.2, 0.25, 1, true),
      audio,
    );
    expect(state.hero.vy).toBeLessThan(-400);
    expect(state.hero.lanternFocused).toBe(true);
    expect(Math.abs(state.hero.lanternAngle)).toBeGreaterThan(1.5);
  });

  it('exports valid debug overlay geometry for nav2d graph and active stalker routes', () => {
    const game = createGame();
    game.loadDefaultState();
    const geom = game.getDebugOverlayGeometry?.();
    expect(geom).toBeInstanceOf(Float32Array);
    if (!geom) return;
    expect(geom.length).toBeGreaterThan(20);
    expect(geom.length % 4).toBe(0);
    for (let i = 0; i < geom.length; i++) {
      expect(Number.isFinite(geom[i])).toBe(true);
    }
  });

  it('satisfies byte-for-byte round-trip serialization within 4 KB budget', () => {
    const game = createGame();
    game.loadDefaultState();

    const snap1 = game.serializeState();
    expect(snap1.byteLength).toBeGreaterThan(100);
    expect(snap1.byteLength).toBeLessThanOrEqual(4096);

    const game2 = createGame();
    game2.deserializeState(snap1);
    const snap2 = game2.serializeState();

    expect(snap2).toEqual(snap1);
  });

  it('produces byte-for-byte identical simulation over 300 ticks after mid-jump quicksave restore', () => {
    const gameA = createGame();
    gameA.loadDefaultState();

    // Прогоняем 45 тиков активной погони и прыжков до момента квиксейва
    const scriptForTick = (t: number): InputSnapshot => {
      const keys: string[] = [];
      if (t % 90 < 48) keys.push('KeyD');
      else if (t % 90 < 78) keys.push('KeyA');
      if (t % 37 === 5 || t % 37 === 6 || t % 37 === 7) keys.push('Space');
      if (t % 50 < 22) keys.push('ShiftLeft');

      const px = 0.25 + 0.5 * ((t % 60) / 60);
      const py = 0.3 + 0.4 * (((t * 7) % 50) / 50);
      const buttons = t % 40 < 15 ? 1 : 0;
      return makeInput(keys, px, py, buttons);
    };

    for (let t = 0; t < 45; t++) {
      gameA.step(FIXED_DT, scriptForTick(t));
    }

    // Делаем квиксейв прямо в середине активной симуляции
    const snapshot = gameA.serializeState();
    expect(snapshot.byteLength).toBeLessThanOrEqual(4096);

    // Восстанавливаем во второй экземпляр игры
    const gameB = createGame();
    gameB.deserializeState(snapshot);
    expect(gameB.serializeState()).toEqual(snapshot);

    // Прогоняем 300 тиков на обоих экземплярах с одинаковым вводом
    for (let t = 45; t < 345; t++) {
      const inp = scriptForTick(t);
      gameA.step(FIXED_DT, inp);
      gameB.step(FIXED_DT, inp);
    }

    const finalA = gameA.serializeState();
    const finalB = gameB.serializeState();
    expect(finalB).toEqual(finalA);

    // Также проверяем прямой world round-trip при изменённом layoutSeed
    const customState = createWorldState(0x12345678);
    const bytes = serializeWorld(customState);
    const restored = createWorldState(0x4c414d50);
    const changed = deserializeWorld(restored, bytes);
    expect(changed).toBe(true);
    expect(serializeWorld(restored)).toEqual(bytes);
  });
});
