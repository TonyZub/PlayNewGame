/**
 * Симуляция Jade Serpent (fixed-timestep 1/60):
 * движение цепочки по длине дуги s, стрельба, вставка шаров, взрыв 3+,
 * магнитный откат краёв разрыва (gap pullback), цепные комбо, спецшары (Slow/Reverse/Bomb)
 * и бесшовное управление для мыши/клавиатуры и мобильного тап/драга.
 */

import type { InputSnapshot } from '@playnewgame/cartridge-core';
import type { JadeAudio } from './audio-adapter';
import {
  BOMB_RADIUS,
  BURST_DURATION,
  COMBO_DISPLAY_DURATION,
  DEFAULT_RNG_SEED,
  LEVEL_COUNT,
  MATCH_MIN_COUNT,
  MAX_BURSTS,
  MAX_CHAIN_ORBS,
  MAX_SHOTS,
  ORB_DIAMETER,
  ORB_RADIUS,
  PULLBACK_SPEED,
  RECOIL_DECAY,
  REVERSE_DURATION,
  REVERSE_SPEED,
  SHOOTER_RADIUS,
  SHOT_COOLDOWN,
  SHOT_SPEED,
  SLOW_DURATION,
  SLOW_FACTOR,
  SWAP_ZONE_RADIUS,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  snapFixed,
} from './constants';
import { getCompiledTrack, sampleTrack, type TrackSample } from './levels';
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
import type { ChainOrb, JadeWorldState } from './state';

const tmpSample: TrackSample = { x: 0, y: 0, angle: 0 };
const tmpSample2: TrackSample = { x: 0, y: 0, angle: 0 };

function pushBurst(
  state: JadeWorldState,
  x: number,
  y: number,
  color: number,
  special: number,
  radius: number,
  combo: number,
): void {
  if (state.bursts.length >= MAX_BURSTS) {
    state.bursts.shift();
  }
  state.bursts.push({
    x: Math.fround(x),
    y: Math.fround(y),
    color,
    special,
    age: 0,
    radius: Math.fround(radius),
    combo,
  });
}

function nextSpecialForSpawn(spawnIndex: number, specialEvery: number): number {
  if (spawnIndex > 0 && spawnIndex % specialEvery === 0) {
    const cycle = (Math.floor(spawnIndex / specialEvery) - 1) % 3;
    return cycle === 0 ? ORB_SPECIAL_SLOW : cycle === 1 ? ORB_SPECIAL_REVERSE : ORB_SPECIAL_BOMB;
  }
  return ORB_SPECIAL_NONE;
}

/**
 * Генерирует цвет для нового шара цепочки: слегка склеивает пары для динамичной игры,
 * но на стартовом заполнении не допускает 3+ одинаковых подряд.
 */
function pickChainSpawnColor(
  state: JadeWorldState,
  preventTriple: boolean,
  prev1: number,
  prev2: number,
): number {
  const colors = state.track.blueprint.colorCount;
  if (!preventTriple && prev1 >= 0 && state.rng.next() < 0.36) {
    return prev1;
  }
  let c = state.rng.int(0, colors - 1);
  if (preventTriple && prev1 >= 0 && prev2 >= 0 && c === prev1 && c === prev2) {
    c = (c + 1 + state.rng.int(0, colors - 2)) % colors;
  }
  return c;
}

/**
 * Выбирает цвет для пушки исключительно из цветов, присутствующих на поле (или из палитры уровня).
 */
export function pickShooterColor(state: JadeWorldState): number {
  const present: number[] = [];
  let mask = 0;
  for (let i = 0; i < state.orbs.length; i++) {
    const c = state.orbs[i].color;
    const bit = 1 << c;
    if ((mask & bit) === 0) {
      mask |= bit;
      present.push(c);
    }
  }
  if (present.length === 0) {
    return state.rng.int(0, state.track.blueprint.colorCount - 1);
  }
  return present[state.rng.int(0, present.length - 1)];
}

function ensureShooterColorsValid(state: JadeWorldState): void {
  if (state.orbs.length === 0) return;
  let mask = 0;
  for (let i = 0; i < state.orbs.length; i++) {
    mask |= 1 << state.orbs[i].color;
  }
  if ((mask & (1 << state.shooter.currentColor)) === 0) {
    state.shooter.currentColor = pickShooterColor(state);
  }
  if ((mask & (1 << state.shooter.nextColor)) === 0) {
    state.shooter.nextColor = pickShooterColor(state);
  }
}

/**
 * Загружает выбранный уровень (0..11) в безопасное, зрелищное стартовое состояние.
 */
export function loadJadeLevel(state: JadeWorldState, levelIndex: number, keepScore = false): void {
  const track = getCompiledTrack(levelIndex);
  const bp = track.blueprint;

  state.levelIndex = track.index;
  state.track = track;
  state.tick = 0;
  state.rng.state = (DEFAULT_RNG_SEED ^ Math.imul(track.index + 1, 0x9e3779b1)) >>> 0;
  state.outcome = JADE_PLAYING;
  if (!keepScore) {
    state.score = 0;
  }
  state.combo = 0;
  state.comboTimer = 0;
  state.slowTimer = 0;
  state.reverseTimer = 0;
  state.orbs.length = 0;
  state.shots.length = 0;
  state.bursts.length = 0;

  // Наполняем начальную змею (orbs[0] = хвост у портала, orbs[len-1] = голова)
  // Так чтобы на стартовом кадре цепочка красиво закручивалась, но была далеко от черепа (> 55% трассы)
  const initialCount = Math.min(
    bp.initialCount,
    Math.floor((track.totalLength * 0.42) / ORB_DIAMETER),
  );
  const colors: number[] = [];
  for (let i = 0; i < initialCount; i++) {
    const p1 = i >= 1 ? colors[i - 1] : -1;
    const p2 = i >= 2 ? colors[i - 2] : -1;
    colors.push(pickChainSpawnColor(state, true, p1, p2));
  }

  for (let i = 0; i < initialCount; i++) {
    const s = Math.fround((i + 1) * ORB_DIAMETER);
    // В начальной цепочке один спецшар заметен сразу на стоп-кадре (на позиции ~2/3 цепочки)
    const special =
      i === Math.floor(initialCount * 0.65)
        ? ORB_SPECIAL_BOMB
        : i === Math.floor(initialCount * 0.3)
          ? ORB_SPECIAL_SLOW
          : ORB_SPECIAL_NONE;
    state.orbs.push({
      s,
      prevS: s,
      color: colors[i],
      special,
      insertFlash: 0,
    });
  }

  state.spawnedCount = initialCount;
  state.remainingToSpawn = Math.max(0, bp.totalOrbs - initialCount);

  // Наводим пушку на середину стартовой змеи для выразительного стоп-кадра
  const aimOrb = state.orbs[Math.floor(state.orbs.length * 0.55)];
  sampleTrack(track, aimOrb ? aimOrb.s : track.totalLength * 0.25, tmpSample);
  const startAngle = Math.atan2(tmpSample.y - bp.shooterY, tmpSample.x - bp.shooterX);

  const sh = state.shooter;
  sh.angle = snapFixed(startAngle, -Math.PI, Math.PI, 11);
  sh.recoil = 0;
  sh.cooldown = 0;
  sh.currentColor = aimOrb ? aimOrb.color : 0;
  sh.nextColor = pickShooterColor(state);
  if (sh.nextColor === sh.currentColor && bp.colorCount > 1) {
    sh.nextColor = (sh.currentColor + 1) % bp.colorCount;
  }
  sh.currentSpecial = ORB_SPECIAL_NONE;
  sh.fireHeldPrev = false;
  sh.swapHeldPrev = false;
  sh.touchAiming = false;
  sh.touchStartX = snapFixed(0.5, 0, 1, 12);
  sh.touchStartY = snapFixed(0.5, 0, 1, 12);
  sh.pointerAimActive = false;
  sh.lastPointerX = snapFixed(0.5, 0, 1, 12);
  sh.lastPointerY = snapFixed(0.5, 0, 1, 12);
}

/**
 * Поддерживает плотную упаковку шаров без перекрытий, толкая передние шары вперёд.
 */
function enforceForwardSpacing(orbs: ChainOrb[], startIdx = 0): void {
  for (let i = Math.max(0, startIdx); i < orbs.length - 1; i++) {
    const minNext = Math.fround(orbs[i].s + ORB_DIAMETER);
    if (orbs[i + 1].s < minNext) {
      orbs[i + 1].s = minNext;
    }
  }
}

/**
 * Активирует спецэффект сработавшего шара (Slow / Reverse / Bomb).
 */
function activateSpecial(
  state: JadeWorldState,
  special: number,
  x: number,
  y: number,
  audio: JadeAudio,
): void {
  if (special === ORB_SPECIAL_SLOW) {
    state.slowTimer = snapFixed(SLOW_DURATION, 0, SLOW_DURATION, 8);
    pushBurst(state, x, y, 2, ORB_SPECIAL_SLOW, 46, Math.max(1, state.combo));
    audio.playSlow();
  } else if (special === ORB_SPECIAL_REVERSE) {
    state.reverseTimer = snapFixed(REVERSE_DURATION, 0, REVERSE_DURATION, 8);
    pushBurst(state, x, y, 4, ORB_SPECIAL_REVERSE, 48, Math.max(1, state.combo));
    audio.playReverse();
  } else if (special === ORB_SPECIAL_BOMB) {
    triggerBombExplosion(state, x, y, audio);
  }
}

/**
 * Детонирует бомбу в точке (bx, by): уничтожает все шары цепочки в радиусе BOMB_RADIUS.
 */
export function triggerBombExplosion(
  state: JadeWorldState,
  bx: number,
  by: number,
  audio: JadeAudio,
): number {
  pushBurst(state, bx, by, 3, ORB_SPECIAL_BOMB, BOMB_RADIUS, Math.max(1, state.combo));
  audio.playBomb();

  const rSq = BOMB_RADIUS * BOMB_RADIUS;
  const triggeredSpecials: Array<{ special: number; x: number; y: number }> = [];
  let removed = 0;

  for (let i = state.orbs.length - 1; i >= 0; i--) {
    const o = state.orbs[i];
    sampleTrack(state.track, o.s, tmpSample);
    const dx = tmpSample.x - bx;
    const dy = tmpSample.y - by;
    if (dx * dx + dy * dy <= rSq) {
      pushBurst(
        state,
        tmpSample.x,
        tmpSample.y,
        o.color,
        ORB_SPECIAL_NONE,
        26,
        Math.max(1, state.combo),
      );
      if (o.special === ORB_SPECIAL_SLOW || o.special === ORB_SPECIAL_REVERSE) {
        triggeredSpecials.push({ special: o.special, x: tmpSample.x, y: tmpSample.y });
      }
      state.orbs.splice(i, 1);
      removed++;
    }
  }

  if (removed > 0) {
    state.combo = Math.min(15, Math.max(1, state.combo + 1));
    state.comboTimer = snapFixed(COMBO_DISPLAY_DURATION, 0, COMBO_DISPLAY_DURATION, 8);
    state.score = (state.score + removed * 30 * state.combo) >>> 0;
    ensureShooterColorsValid(state);
  }

  for (let i = 0; i < triggeredSpecials.length; i++) {
    const sp = triggeredSpecials[i];
    activateSpecial(state, sp.special, sp.x, sp.y, audio);
  }

  return removed;
}

/**
 * Ищет непрерывный ряд одинакового цвета вокруг pivotIdx в пределах касающейся группы.
 * Если длина >= 3 — взрывает шары, начисляет очки с множителем комбо и активирует спецшары.
 */
export function resolveMatchesAt(
  state: JadeWorldState,
  pivotIdx: number,
  audio: JadeAudio,
  fromPullback: boolean,
): number {
  const orbs = state.orbs;
  if (pivotIdx < 0 || pivotIdx >= orbs.length) return 0;

  const targetColor = orbs[pivotIdx].color;
  let lo = pivotIdx;
  while (
    lo > 0 &&
    orbs[lo - 1].color === targetColor &&
    orbs[lo].s - orbs[lo - 1].s <= ORB_DIAMETER + 3
  ) {
    lo--;
  }

  let hi = pivotIdx;
  while (
    hi < orbs.length - 1 &&
    orbs[hi + 1].color === targetColor &&
    orbs[hi + 1].s - orbs[hi].s <= ORB_DIAMETER + 3
  ) {
    hi++;
  }

  const count = hi - lo + 1;
  if (count < MATCH_MIN_COUNT) return 0;

  state.combo = Math.min(15, fromPullback ? state.combo + 1 : Math.max(1, state.combo + 1));
  state.comboTimer = snapFixed(COMBO_DISPLAY_DURATION, 0, COMBO_DISPLAY_DURATION, 8);
  state.score = (state.score + count * 25 * state.combo) >>> 0;

  const specials: Array<{ special: number; x: number; y: number }> = [];
  for (let i = lo; i <= hi; i++) {
    const o = orbs[i];
    sampleTrack(state.track, o.s, tmpSample);
    pushBurst(state, tmpSample.x, tmpSample.y, o.color, o.special, 28, state.combo);
    if (o.special !== ORB_SPECIAL_NONE) {
      specials.push({ special: o.special, x: tmpSample.x, y: tmpSample.y });
    }
  }

  orbs.splice(lo, count);
  audio.playPop(state.combo, count);

  for (let i = 0; i < specials.length; i++) {
    const sp = specials[i];
    activateSpecial(state, sp.special, sp.x, sp.y, audio);
  }

  ensureShooterColorsValid(state);
  return count;
}

/**
 * Выстреливает текущий шар из пушки-идола по направлению shooter.angle.
 */
export function fireOrb(state: JadeWorldState, audio: JadeAudio): boolean {
  const sh = state.shooter;
  if (sh.cooldown > 0 || state.shots.length >= MAX_SHOTS) return false;

  const bp = state.track.blueprint;
  const dirX = Math.cos(sh.angle);
  const dirY = Math.sin(sh.angle);
  const muzzle = SHOOTER_RADIUS + ORB_RADIUS * 0.45;
  const sx = Math.fround(bp.shooterX + dirX * muzzle);
  const sy = Math.fround(bp.shooterY + dirY * muzzle);

  state.shots.push({
    x: sx,
    y: sy,
    prevX: sx,
    prevY: sy,
    vx: Math.fround(dirX * SHOT_SPEED),
    vy: Math.fround(dirY * SHOT_SPEED),
    color: sh.currentColor,
    special: sh.currentSpecial,
  });

  sh.currentColor = sh.nextColor;
  sh.nextColor = pickShooterColor(state);
  sh.currentSpecial = ORB_SPECIAL_NONE;
  sh.cooldown = snapFixed(SHOT_COOLDOWN, 0, SHOT_COOLDOWN, 8);
  sh.recoil = 1;
  audio.playFire();
  return true;
}

/**
 * Меняет местами текущий и следующий шар в пушке.
 */
export function swapOrbs(state: JadeWorldState, audio: JadeAudio): void {
  const sh = state.shooter;
  const tmp = sh.currentColor;
  sh.currentColor = sh.nextColor;
  sh.nextColor = tmp;
  audio.playSwap();
}

/**
 * Вычисляет точку конца тонкого прицельного луча (до первого шара или границы экрана).
 */
export function computeAimEndpoint(state: JadeWorldState): { x: number; y: number } {
  const bp = state.track.blueprint;
  const dirX = Math.cos(state.shooter.angle);
  const dirY = Math.sin(state.shooter.angle);
  let bestT = 320;

  // Ограничиваем границами экрана
  if (dirX > 1e-4) bestT = Math.min(bestT, (VIEW_WIDTH - 24 - bp.shooterX) / dirX);
  else if (dirX < -1e-4) bestT = Math.min(bestT, (24 - bp.shooterX) / dirX);
  if (dirY > 1e-4) bestT = Math.min(bestT, (VIEW_HEIGHT - 24 - bp.shooterY) / dirY);
  else if (dirY < -1e-4) bestT = Math.min(bestT, (24 - bp.shooterY) / dirY);

  // Проверяем ближайшее пересечение луча с шарами цепочки
  const hitR = ORB_RADIUS * 1.85;
  const hitRSq = hitR * hitR;
  for (let i = 0; i < state.orbs.length; i++) {
    sampleTrack(state.track, state.orbs[i].s, tmpSample2);
    const ox = tmpSample2.x - bp.shooterX;
    const oy = tmpSample2.y - bp.shooterY;
    const proj = ox * dirX + oy * dirY;
    if (proj <= SHOOTER_RADIUS || proj >= bestT) continue;
    const perpSq = ox * ox + oy * oy - proj * proj;
    if (perpSq <= hitRSq) {
      bestT = Math.max(SHOOTER_RADIUS, proj - Math.sqrt(Math.max(0, hitRSq - perpSq)));
    }
  }

  return {
    x: Math.fround(bp.shooterX + dirX * bestT),
    y: Math.fround(bp.shooterY + dirY * bestT),
  };
}

/**
 * Один фиксированный шаг симуляции Jade Serpent (dt = 1/60).
 */
export function stepJadeWorld(
  state: JadeWorldState,
  dt: number,
  input: InputSnapshot,
  audio: JadeAudio,
): void {
  const sh = state.shooter;
  const bp = state.track.blueprint;

  if (input.isTouch) {
    sh.isTouch = true;
  }

  if (input.keysDown.size > 0 || input.pointerButtons !== 0) {
    audio.unlock();
  }

  // Сохраняем prevS / prevX / prevY для интерполяции render(alpha)
  for (let i = 0; i < state.orbs.length; i++) {
    state.orbs[i].prevS = state.orbs[i].s;
    if (state.orbs[i].insertFlash > 0) {
      state.orbs[i].insertFlash = snapFixed(
        Math.max(0, state.orbs[i].insertFlash - dt * 4.5),
        0,
        1,
        8,
      );
    }
  }
  for (let i = 0; i < state.shots.length; i++) {
    state.shots[i].prevX = state.shots[i].x;
    state.shots[i].prevY = state.shots[i].y;
  }

  // Обновляем таймеры взрывов/комбо (даже при победе/поражении, чтобы кольца доиграли)
  for (let i = state.bursts.length - 1; i >= 0; i--) {
    const b = state.bursts[i];
    b.age = snapFixed(b.age + dt / BURST_DURATION, 0, 1, 8);
    if (b.age >= 1) {
      state.bursts.splice(i, 1);
    }
  }
  if (state.comboTimer > 0) {
    state.comboTimer = snapFixed(Math.max(0, state.comboTimer - dt), 0, COMBO_DISPLAY_DURATION, 8);
    if (state.comboTimer <= 0) {
      state.combo = 0;
    }
  }
  if (sh.recoil > 0) {
    sh.recoil = snapFixed(Math.max(0, sh.recoil - dt * RECOIL_DECAY), 0, 1, 8);
  }
  if (sh.cooldown > 0) {
    sh.cooldown = snapFixed(Math.max(0, sh.cooldown - dt), 0, SHOT_COOLDOWN, 8);
  }

  if (state.outcome !== JADE_PLAYING) {
    state.tick = (state.tick + 1) >>> 0;
    return;
  }

  // 1. Ввод: прицеливание, стрельба и смена шара (мышь + клавиатура + мобильный тап/драг)
  const pxQuant = snapFixed(input.pointerX, 0, 1, 12);
  const pyQuant = snapFixed(input.pointerY, 0, 1, 12);
  const worldPx = pxQuant * VIEW_WIDTH;
  const worldPy = pyQuant * VIEW_HEIGHT;
  const distToIdol = Math.hypot(worldPx - bp.shooterX, worldPy - bp.shooterY);

  const primaryDown = (input.pointerButtons & 1) !== 0;
  const secondaryDown = (input.pointerButtons & 2) !== 0;
  const spaceDown = input.keysDown.has('Space');
  const swapKeyDown =
    secondaryDown ||
    input.keysDown.has('KeyE') ||
    input.keysDown.has('ShiftLeft') ||
    input.keysDown.has('ShiftRight');

  const swapPressed = swapKeyDown && !sh.swapHeldPrev;
  sh.swapHeldPrev = swapKeyDown;
  if (swapPressed) {
    swapOrbs(state, audio);
  }

  // Наведение пушки (десктоп: при движении мыши; тач: во время удержания пальца вне идола)
  const pointerMoved = pxQuant !== sh.lastPointerX || pyQuant !== sh.lastPointerY;
  if (pointerMoved || primaryDown) {
    sh.pointerAimActive = true;
    sh.lastPointerX = pxQuant;
    sh.lastPointerY = pyQuant;
  }

  if (sh.isTouch) {
    // Мобильный режим: зажали палец вне идола -> прицел, отпустили -> выстрел; тап по идолу -> смена шара
    if (primaryDown && !sh.fireHeldPrev) {
      if (distToIdol <= SWAP_ZONE_RADIUS) {
        swapOrbs(state, audio);
        sh.touchAiming = false;
      } else {
        sh.touchAiming = true;
        sh.touchStartX = pxQuant;
        sh.touchStartY = pyQuant;
        sh.angle = snapFixed(
          Math.atan2(worldPy - bp.shooterY, worldPx - bp.shooterX),
          -Math.PI,
          Math.PI,
          11,
        );
      }
    } else if (primaryDown && sh.touchAiming) {
      if (distToIdol > 10) {
        sh.angle = snapFixed(
          Math.atan2(worldPy - bp.shooterY, worldPx - bp.shooterX),
          -Math.PI,
          Math.PI,
          11,
        );
      }
    } else if (!primaryDown && sh.touchAiming) {
      sh.touchAiming = false;
      if (distToIdol > SWAP_ZONE_RADIUS * 0.75) {
        fireOrb(state, audio);
      }
    }
    if (spaceDown && !sh.fireHeldPrev) {
      fireOrb(state, audio);
    }
    sh.fireHeldPrev = primaryDown || spaceDown;
  } else {
    // Десктоп: мышь постоянно наводит, ЛКМ / Space стреляет, клик по центру идола меняет шар
    if (sh.pointerAimActive && distToIdol > 6) {
      sh.angle = snapFixed(
        Math.atan2(worldPy - bp.shooterY, worldPx - bp.shooterX),
        -Math.PI,
        Math.PI,
        11,
      );
    }
    const fireDown = primaryDown || spaceDown;
    if (fireDown && !sh.fireHeldPrev) {
      if (primaryDown && !spaceDown && distToIdol <= SWAP_ZONE_RADIUS) {
        swapOrbs(state, audio);
      } else {
        fireOrb(state, audio);
      }
    }
    sh.fireHeldPrev = fireDown;
  }

  // 2. Таймеры эффектов спецшаров
  if (state.slowTimer > 0) {
    state.slowTimer = snapFixed(Math.max(0, state.slowTimer - dt), 0, SLOW_DURATION, 8);
  }
  if (state.reverseTimer > 0) {
    state.reverseTimer = snapFixed(Math.max(0, state.reverseTimer - dt), 0, REVERSE_DURATION, 8);
  }

  // 3. Движение цепочки шаров по трассе и спавн из портала
  const orbs = state.orbs;
  if (state.reverseTimer > 0) {
    // Эффект Reverse: вся цепочка плавно откатывается назад к порталу
    const backDelta = Math.fround(REVERSE_SPEED * dt);
    for (let i = 0; i < orbs.length; i++) {
      const minS = Math.fround(i * ORB_DIAMETER);
      orbs[i].s = Math.fround(Math.max(minS, orbs[i].s - backDelta));
    }
  } else {
    const speed = bp.baseSpeed * (state.slowTimer > 0 ? SLOW_FACTOR : 1);
    const pushDelta = Math.fround(speed * dt);

    if (orbs.length > 0) {
      // Двигаем хвост (задний непрерывный сегмент); передние сегменты за разрывом ждут, пока их догонят или притянет магнитом
      orbs[0].s = Math.fround(orbs[0].s + pushDelta);
      enforceForwardSpacing(orbs, 0);
    }

    // Спавним новые шары из портала, пока remainingToSpawn > 0
    while (
      state.remainingToSpawn > 0 &&
      orbs.length < MAX_CHAIN_ORBS &&
      (orbs.length === 0 || orbs[0].s >= ORB_DIAMETER)
    ) {
      const newS = orbs.length === 0 ? 0 : Math.fround(orbs[0].s - ORB_DIAMETER);
      const p1 = orbs.length >= 1 ? orbs[0].color : -1;
      const p2 = orbs.length >= 2 ? orbs[1].color : -1;
      const color = pickChainSpawnColor(state, false, p1, p2);
      state.spawnedCount++;
      state.remainingToSpawn--;
      const special = nextSpecialForSpawn(state.spawnedCount, bp.specialEvery);
      orbs.unshift({
        s: newS,
        prevS: newS,
        color,
        special,
        insertFlash: 0,
      });
    }
  }

  // 4. Магнитный откат краёв разрыва одного цвета (Gap Pullback + Цепные комбо!)
  for (let i = 0; i < orbs.length - 1; i++) {
    const gap = orbs[i + 1].s - orbs[i].s;
    if (gap > ORB_DIAMETER + 0.5 && orbs[i].color === orbs[i + 1].color) {
      // Находим конец переднего непрерывного сегмента, начиная с i + 1
      let segEnd = i + 1;
      while (
        segEnd < orbs.length - 1 &&
        orbs[segEnd + 1].s - orbs[segEnd].s <= ORB_DIAMETER + 1.5
      ) {
        segEnd++;
      }

      const pull = Math.min(gap - ORB_DIAMETER, PULLBACK_SPEED * dt);
      for (let k = i + 1; k <= segEnd; k++) {
        orbs[k].s = Math.fround(orbs[k].s - pull);
      }

      // Разрыв схлопнулся -> проверяем цепное комбо!
      if (orbs[i + 1].s <= orbs[i].s + ORB_DIAMETER + 0.5) {
        orbs[i + 1].s = Math.fround(orbs[i].s + ORB_DIAMETER);
        enforceForwardSpacing(orbs, i + 1);
        const popped = resolveMatchesAt(state, i + 1, audio, true);
        if (popped > 0) {
          // После взрыва индексы сдвинулись — начинаем с безопасного индекса
          i = Math.max(-1, i - 2);
        }
      }
    }
  }

  // 5. Полёт снарядов и вставка в цепочку (с сабстепом против туннелирования)
  const hitDistSq = ORB_DIAMETER * 0.92 * (ORB_DIAMETER * 0.92);
  for (let si = state.shots.length - 1; si >= 0; si--) {
    const shot = state.shots[si];
    const substeps = 2;
    const subDt = dt / substeps;
    let collided = false;

    for (let step = 0; step < substeps && !collided; step++) {
      shot.x = Math.fround(shot.x + shot.vx * subDt);
      shot.y = Math.fround(shot.y + shot.vy * subDt);

      // Поиск ближайшего шара цепочки в радиусе попадания
      let bestIdx = -1;
      let bestDistSq = hitDistSq;
      for (let oi = 0; oi < orbs.length; oi++) {
        sampleTrack(state.track, orbs[oi].s, tmpSample);
        const dx = shot.x - tmpSample.x;
        const dy = shot.y - tmpSample.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = oi;
        }
      }

      if (bestIdx >= 0) {
        collided = true;
        state.shots.splice(si, 1);

        if (shot.special === ORB_SPECIAL_BOMB) {
          triggerBombExplosion(state, shot.x, shot.y, audio);
          break;
        }

        const hitOrb = orbs[bestIdx];
        sampleTrack(state.track, hitOrb.s, tmpSample);
        const tx = Math.cos(tmpSample.angle);
        const ty = Math.sin(tmpSample.angle);
        const dot = (shot.x - tmpSample.x) * tx + (shot.y - tmpSample.y) * ty;

        const insertIdx = dot >= 0 ? bestIdx + 1 : bestIdx;
        const insertS = dot >= 0 ? Math.fround(hitOrb.s + ORB_DIAMETER) : Math.fround(hitOrb.s);

        if (orbs.length < MAX_CHAIN_ORBS) {
          orbs.splice(insertIdx, 0, {
            s: insertS,
            prevS: insertS,
            color: shot.color,
            special: shot.special,
            insertFlash: 1,
          });
          enforceForwardSpacing(orbs, Math.max(0, insertIdx - 1));
          audio.playInsert();
          // Новый выстрел начинает новую серию комбо
          state.combo = 0;
          resolveMatchesAt(state, insertIdx, audio, false);
        }
      }
    }

    // Выход за пределы экрана — удаляем снаряд
    if (
      !collided &&
      (shot.x < -ORB_DIAMETER ||
        shot.x > VIEW_WIDTH + ORB_DIAMETER ||
        shot.y < -ORB_DIAMETER ||
        shot.y > VIEW_HEIGHT + ORB_DIAMETER)
    ) {
      state.shots.splice(si, 1);
    }
  }

  // 6. Условия победы и поражения
  if (orbs.length > 0 && orbs[orbs.length - 1].s >= state.track.totalLength - 4) {
    state.outcome = JADE_LOST;
    audio.playLose();
  } else if (state.remainingToSpawn === 0 && orbs.length === 0 && state.shots.length === 0) {
    state.outcome = state.levelIndex + 1 >= LEVEL_COUNT ? JADE_ALL_WON : JADE_LEVEL_WON;
    state.score = (state.score + 500 + state.levelIndex * 100) >>> 0;
    audio.playWin();
  }

  state.tick = (state.tick + 1) >>> 0;
}
