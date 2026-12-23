/**
 * ИИ 4 теневых преследователей на графе 2D-навигации (nav2d):
 * преследование с точными баллистическими прыжками через пропасти (evalBallisticY),
 * фланговые обходы, жёсткое разрешение коллизий со стенами и платформами без залипаний,
 * детерминированный anti-stuck, ослепление под лучом фонаря и Verlet.
 */

import type { GameAudio } from './audio-adapter';
import {
  MAX_FALL_SPEED,
  MAX_PATH_LEN,
  STALKER_BLIND_DECAY,
  STALKER_BLIND_GAIN,
  STALKER_BLIND_GAIN_FOCUSED,
  STALKER_BLIND_THRESHOLD,
  STALKER_GRAVITY,
  STALKER_KILL_DIST,
  STALKER_RADIUS,
  STALKER_RETREAT_SPEED,
  STALKER_SPEED,
  snapFixed,
} from './constants';
import { isSolidActive, MINE_WALL_THICKNESS, type SolidBlock } from './level';
import {
  evalBallisticY,
  findEdgeBetween,
  findNavPath,
  findNearestNavNode,
  type NavEdge,
  type NavGraph,
  type NavNode,
} from './nav-adapter';
import { getLanternOrigin, getLanternParams } from './physics';
import { sampleLanternExposure, segmentAabbHit } from './raycast';
import {
  OUTCOME_CAUGHT,
  OUTCOME_PLAYING,
  SOLID_BARRICADE,
  STALKER_BLINDED,
  STALKER_CHASE,
  STALKER_JUMP,
} from './render-types';
import type { StalkerState, WorldState } from './state';
import { resetStalkerVerlet, stepStalkerVerlet } from './verlet';

const COLLISION_EPS = 0.02;
const X_SKIN_Y = 0.5;
const Y_SKIN_X = 0.25;
const STUCK_TICK_LIMIT = 45;

function overlapsSolid(x: number, y: number, radius: number, b: SolidBlock, eps = 0): boolean {
  const r = radius - eps;
  return x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h;
}

function overlapsSolidXPass(x: number, y: number, radius: number, b: SolidBlock): boolean {
  return (
    x + radius > b.x &&
    x - radius < b.x + b.w &&
    y + radius - X_SKIN_Y > b.y &&
    y - radius + X_SKIN_Y < b.y + b.h
  );
}

function overlapsSolidYPass(x: number, y: number, radius: number, b: SolidBlock): boolean {
  return (
    x + radius - Y_SKIN_X > b.x &&
    x - radius + Y_SKIN_X < b.x + b.w &&
    y + radius > b.y &&
    y - radius < b.y + b.h
  );
}

/**
 * Проверяет, пересекает ли хитбокс преследователя какую-либо активную платформу или внешнюю стену.
 * Используется и в рантайме (инвариант безопасности), и в тестах.
 */
export function isStalkerPenetratingSolids(
  x: number,
  y: number,
  solids: readonly SolidBlock[],
  barricadeIntact: ArrayLike<number>,
  worldW: number,
  worldH: number,
): boolean {
  const minX = MINE_WALL_THICKNESS + STALKER_RADIUS - COLLISION_EPS;
  const maxX = worldW - MINE_WALL_THICKNESS - STALKER_RADIUS + COLLISION_EPS;
  const minY = MINE_WALL_THICKNESS + STALKER_RADIUS - COLLISION_EPS;
  const maxY = worldH - MINE_WALL_THICKNESS - STALKER_RADIUS + COLLISION_EPS;
  if (x < minX || x > maxX || y < minY || y > maxY) return true;

  for (let i = 0; i < solids.length; i++) {
    const b = solids[i];
    if (!isSolidActive(b, barricadeIntact)) continue;
    if (overlapsSolid(x, y, STALKER_RADIUS, b, COLLISION_EPS)) {
      return true;
    }
  }
  return false;
}

/**
 * Проверяет, опирается ли преследователь на активную платформу/пол под ногами.
 */
function hasFloorUnder(
  x: number,
  y: number,
  solids: readonly SolidBlock[],
  barricadeIntact: ArrayLike<number>,
): boolean {
  const probeY = y + 2;
  const halfFoot = STALKER_RADIUS * 0.72;
  for (let i = 0; i < solids.length; i++) {
    const b = solids[i];
    if (!isSolidActive(b, barricadeIntact)) continue;
    if (
      x + halfFoot > b.x &&
      x - halfFoot < b.x + b.w &&
      probeY + STALKER_RADIUS >= b.y &&
      y + STALKER_RADIUS <= b.y + 6
    ) {
      return true;
    }
  }
  return false;
}

interface StalkerMoveResult {
  hitX: boolean;
  hitY: boolean;
  onGround: boolean;
}

/**
 * Перемещает преследователя к (targetX, targetY) с сабстепами и раздельным разрешением AABB по X/Y,
 * а также жёстким удержанием внутри стен шахты.
 * Вертикальный допуск X_SKIN_Y предотвращает зацепление за пол при ходьбе;
 * allowLedgeStep плавно поднимает хищника на верхний край платформы при касании верхних 12 px при посадке.
 */
function moveStalkerWithCollisions(
  s: StalkerState,
  targetX: number,
  targetY: number,
  solids: readonly SolidBlock[],
  barricadeIntact: Float32Array,
  worldW: number,
  worldH: number,
  allowLedgeStep = false,
): StalkerMoveResult {
  const totalDx = targetX - s.x;
  const totalDy = targetY - s.y;
  const maxDisp = Math.max(Math.abs(totalDx), Math.abs(totalDy));
  const substeps = Math.max(1, Math.ceil(maxDisp / (STALKER_RADIUS * 0.45)));
  const stepDx = totalDx / substeps;
  const stepDy = totalDy / substeps;

  const minX = MINE_WALL_THICKNESS + STALKER_RADIUS;
  const maxX = worldW - MINE_WALL_THICKNESS - STALKER_RADIUS;
  const minY = MINE_WALL_THICKNESS + STALKER_RADIUS;
  const maxY = worldH - MINE_WALL_THICKNESS - STALKER_RADIUS;

  let hitX = false;
  let hitY = false;
  let onGround = false;

  for (let step = 0; step < substeps; step++) {
    // 1. Ось X (с вертикальным допуском X_SKIN_Y, чтобы не цеплять пол под ногами)
    if (stepDx !== 0) {
      const nextX = Math.fround(s.x + stepDx);
      if (nextX < minX) {
        s.x = minX;
        hitX = true;
      } else if (nextX > maxX) {
        s.x = maxX;
        hitX = true;
      } else {
        s.x = nextX;
      }

      for (let i = 0; i < solids.length; i++) {
        const b = solids[i];
        if (!isSolidActive(b, barricadeIntact)) continue;
        if (overlapsSolidXPass(s.x, s.y, STALKER_RADIUS, b)) {
          // Мягкий заход на край целевой платформы, если задели лишь верхние <= 12 px уступа
          const lipDepth = s.y + STALKER_RADIUS - b.y;
          if (
            allowLedgeStep &&
            lipDepth > 0 &&
            lipDepth <= 12 &&
            !isStalkerPenetratingSolids(
              s.x,
              Math.fround(b.y - STALKER_RADIUS),
              solids,
              barricadeIntact,
              worldW,
              worldH,
            )
          ) {
            s.y = Math.fround(b.y - STALKER_RADIUS);
            onGround = true;
            continue;
          }

          if (stepDx > 0) {
            s.x = Math.fround(b.x - STALKER_RADIUS);
          } else {
            s.x = Math.fround(b.x + b.w + STALKER_RADIUS);
          }
          hitX = true;
        }
      }
    }

    // 2. Ось Y (с горизонтальным допуском Y_SKIN_X, чтобы не цеплять стену при скольжении)
    if (stepDy !== 0) {
      const nextY = Math.fround(s.y + stepDy);
      if (nextY < minY) {
        s.y = minY;
        hitY = true;
      } else if (nextY > maxY) {
        s.y = maxY;
        hitY = true;
        onGround = true;
      } else {
        s.y = nextY;
      }

      for (let i = 0; i < solids.length; i++) {
        const b = solids[i];
        if (!isSolidActive(b, barricadeIntact)) continue;
        if (overlapsSolidYPass(s.x, s.y, STALKER_RADIUS, b)) {
          if (stepDy > 0) {
            s.y = Math.fround(b.y - STALKER_RADIUS);
            onGround = true;
          } else {
            s.y = Math.fround(b.y + b.h + STALKER_RADIUS);
          }
          hitY = true;
        }
      }
    }
  }

  // Финальное выталкивание и удержание внутри границ шахты (инвариант)
  enforceStalkerClearance(s, solids, barricadeIntact, worldW, worldH);
  if (!onGround) {
    onGround = hasFloorUnder(s.x, s.y, solids, barricadeIntact);
  }
  return { hitX, hitY, onGround };
}

/**
 * Гарантирует, что преследователь находится строго внутри стен шахты и вне любых активных блоков.
 * При малом проникновении сверху (<= 14 px) выталкивает наверх платформы, не замораживая движение.
 */
function enforceStalkerClearance(
  s: StalkerState,
  solids: readonly SolidBlock[],
  barricadeIntact: Float32Array,
  worldW: number,
  worldH: number,
): void {
  const minX = MINE_WALL_THICKNESS + STALKER_RADIUS;
  const maxX = worldW - MINE_WALL_THICKNESS - STALKER_RADIUS;
  const minY = MINE_WALL_THICKNESS + STALKER_RADIUS;
  const maxY = worldH - MINE_WALL_THICKNESS - STALKER_RADIUS;

  if (s.x < minX) s.x = minX;
  else if (s.x > maxX) s.x = maxX;
  if (s.y < minY) s.y = minY;
  else if (s.y > maxY) s.y = maxY;

  for (let pass = 0; pass < 4; pass++) {
    let pushed = false;
    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      if (!isSolidActive(b, barricadeIntact)) continue;
      if (!overlapsSolid(s.x, s.y, STALKER_RADIUS, b, COLLISION_EPS * 0.5)) continue;

      const penLeft = s.x + STALKER_RADIUS - b.x;
      const penRight = b.x + b.w - (s.x - STALKER_RADIUS);
      const penTop = s.y + STALKER_RADIUS - b.y;
      const penBottom = b.y + b.h - (s.y - STALKER_RADIUS);
      const minPen = Math.min(penLeft, penRight, penTop, penBottom);

      if (minPen === penTop || (penTop <= 14 && penTop <= Math.min(penLeft, penRight) + 4)) {
        s.y = Math.fround(b.y - STALKER_RADIUS);
      } else if (minPen === penBottom) {
        s.y = Math.fround(b.y + b.h + STALKER_RADIUS);
      } else if (minPen === penLeft) {
        s.x = Math.fround(b.x - STALKER_RADIUS);
      } else {
        s.x = Math.fround(b.x + b.w + STALKER_RADIUS);
      }

      if (s.x < minX) s.x = minX;
      else if (s.x > maxX) s.x = maxX;
      if (s.y < minY) s.y = minY;
      else if (s.y > maxY) s.y = maxY;
      pushed = true;
    }
    if (!pushed) break;
  }
}

function writePathToStalker(stalker: StalkerState, nodes: readonly number[]): void {
  const len = Math.min(nodes.length, MAX_PATH_LEN);
  stalker.pathLen = len;
  stalker.pathIdx = 0;
  for (let i = 0; i < len; i++) {
    stalker.path[i] = nodes[i];
  }
  stalker.targetNode = len > 0 ? nodes[len - 1] : stalker.currentNode;
}

/**
 * Выбирает целевой узел с фланговым смещением, чтобы 4 хищника не толпились в одной точке.
 */
function pickFlankTargetNode(state: WorldState, graph: NavGraph, stalker: StalkerState): number {
  const hero = state.hero;
  let tx = hero.x;
  let ty = hero.y;

  if (stalker.id === 1) {
    tx = hero.x + hero.vx * 0.48 + hero.facing * 90;
    ty = hero.y + hero.vy * 0.18;
  } else if (stalker.id === 2) {
    tx = hero.x - hero.facing * 130;
    ty = hero.y - 110;
  } else if (stalker.id === 3) {
    tx = hero.x + (stalker.x < hero.x ? -110 : 110);
    ty = hero.y + 45;
  }

  // Если преследователь уже близко к герою — идём прямо на него
  const distSq = (stalker.x - hero.x) ** 2 + (stalker.y - hero.y) ** 2;
  if (distSq < 180 * 180) {
    tx = hero.x;
    ty = hero.y;
  }

  return findNearestNavNode(graph, tx, ty, false);
}

/**
 * Проверяет, перекрывает ли активная баррикада прямое ребро от fromNode к toNode.
 */
function edgeHitsActiveBarricade(
  fromNode: NavNode,
  toNode: NavNode,
  solids: readonly SolidBlock[],
  barricadeIntact: Float32Array,
): boolean {
  for (let i = 0; i < solids.length; i++) {
    const b = solids[i];
    if (b.kind !== SOLID_BARRICADE || !isSolidActive(b, barricadeIntact)) continue;
    if (
      segmentAabbHit(
        fromNode.x,
        fromNode.y,
        toNode.x,
        toNode.y,
        b.x - STALKER_RADIUS,
        b.y - STALKER_RADIUS,
        b.w + STALKER_RADIUS * 2,
        b.h + STALKER_RADIUS * 2,
      ) >= 0
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Пересчитывает маршрут преследователя по графу с учётом освещённых зон, занятых узлов,
 * активных баррикад и временно избегаемого ребра (avoidEdge).
 */
export function replanStalker(state: WorldState, graph: NavGraph, stalker: StalkerState): void {
  const grounded = hasFloorUnder(stalker.x, stalker.y, state.level.solids, state.barricadeIntact);
  const startNode = findNearestNavNode(graph, stalker.x, stalker.y, grounded);
  let goalNode = pickFlankTargetNode(state, graph, stalker);
  stalker.currentNode = startNode;

  // Если фланговая цель совпала со стартовым узлом, а герой далеко — целимся прямо в героя
  if (goalNode === startNode) {
    goalNode = findNearestNavNode(graph, state.hero.x, state.hero.y, false);
  }

  const origin = getLanternOrigin(state.hero);
  const lantern = getLanternParams(state.hero);

  const occupiedNodes = new Set<number>();
  for (let i = 0; i < state.stalkers.length; i++) {
    const other = state.stalkers[i];
    if (other.id === stalker.id) continue;
    occupiedNodes.add(other.currentNode);
    if (other.pathIdx + 1 < other.pathLen) {
      occupiedNodes.add(other.path[other.pathIdx + 1]);
    }
  }

  const avoidId = stalker.avoidTimer > 0 ? stalker.avoidEdge : -1;

  const penaltyFn = (edge: NavEdge, fromNode: NavNode, toNode: NavNode): number => {
    if (edgeHitsActiveBarricade(fromNode, toNode, state.level.solids, state.barricadeIntact)) {
      return Infinity;
    }
    let penalty = 0;
    if (edge.id === avoidId) {
      penalty += 900;
    }
    if (occupiedNodes.has(toNode.id)) {
      penalty += 95;
    }
    const mx = (fromNode.x + toNode.x) * 0.5;
    const my = (fromNode.y + toNode.y) * 0.5;
    const lit = sampleLanternExposure(
      state.level.solids,
      state.barricadeIntact,
      origin.x,
      origin.y,
      state.hero.lanternAngle,
      lantern.halfCone,
      lantern.range,
      state.hero.oil,
      mx,
      my,
    );
    if (lit > 0.05) {
      penalty += lit * (stalker.id === 0 ? 110 : 210);
    }
    return penalty;
  };

  let path = findNavPath(graph, startNode, goalNode, penaltyFn);

  // Резервный поиск напрямую к герою без мягких штрафов (чтобы хищник не замирал с пустым путём)
  if (path.length < 2) {
    const directGoal = findNearestNavNode(graph, state.hero.x, state.hero.y, false);
    if (directGoal !== startNode) {
      path = findNavPath(graph, startNode, directGoal, (edge, fromNode, toNode) => {
        if (edgeHitsActiveBarricade(fromNode, toNode, state.level.solids, state.barricadeIntact)) {
          return Infinity;
        }
        return edge.id === avoidId ? 600 : 0;
      });
    }
  }

  writePathToStalker(stalker, path);
  stalker.activeEdge = -1;
}

/**
 * Расставляет 4 преследователей на безопасной дистанции для стартового стоп-кадра:
 * у игрока есть 2–3+ секунды освоиться после закрытия меню, при этом в кадре 960x540
 * читаются угроза вдали за провалом, бирюзовые глаза и вертикальная глубина шахты.
 */
export function setupShowcaseStalkers(state: WorldState, graph: NavGraph): void {
  const configs: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    facing: number;
    mode: number;
    blindness: number;
    tailDx: number;
    tailDy: number;
    repathDelay: number;
  }> = [
    // #0 — по ту сторону провала на правом разрушенном ярусе (вдали в свете фонаря)
    {
      x: 1005,
      y: 1104 - STALKER_RADIUS,
      vx: 0,
      vy: 0,
      facing: -1,
      mode: STALKER_CHASE,
      blindness: 0.14,
      tailDx: 1,
      tailDy: 0.15,
      repathDelay: 0.45,
    },
    // #1 — на нижне-правом ярусе в тенях
    {
      x: 970,
      y: 1275 - STALKER_RADIUS,
      vx: 0,
      vy: 0,
      facing: -1,
      mode: STALKER_CHASE,
      blindness: 0,
      tailDx: 1,
      tailDy: 0.1,
      repathDelay: 0.55,
    },
    // #2 — фланговый преследователь на верхнем правом ярусе
    {
      x: 1030,
      y: 944 - STALKER_RADIUS,
      vx: 0,
      vy: 0,
      facing: -1,
      mode: STALKER_CHASE,
      blindness: 0,
      tailDx: 1,
      tailDy: 0.12,
      repathDelay: 0.65,
    },
    // #3 — глубоко в нижней галерее под провалом (поднимается снизу в ходе погони)
    {
      x: 520,
      y: 1468 - STALKER_RADIUS,
      vx: 0,
      vy: 0,
      facing: 1,
      mode: STALKER_CHASE,
      blindness: 0,
      tailDx: -1,
      tailDy: 0.08,
      repathDelay: 0.75,
    },
  ];

  for (let i = 0; i < state.stalkers.length; i++) {
    const s = state.stalkers[i];
    const cfg = configs[i];
    s.x = Math.fround(cfg.x);
    s.y = Math.fround(cfg.y);
    enforceStalkerClearance(
      s,
      state.level.solids,
      state.barricadeIntact,
      state.level.width,
      state.level.height,
    );
    s.prevX = s.x;
    s.prevY = s.y;
    s.vx = Math.fround(cfg.vx);
    s.vy = Math.fround(cfg.vy);
    s.facing = cfg.facing;
    s.mode = cfg.mode;
    s.blindness = snapFixed(cfg.blindness, 0, 1, 8);
    s.hissCooldown = 0;
    s.repathTimer = snapFixed(cfg.repathDelay, 0, 1, 8);
    s.currentNode = findNearestNavNode(graph, s.x, s.y, true);
    s.activeEdge = -1;
    s.stuckTicks = 0;
    s.avoidEdge = -1;
    s.avoidTimer = 0;
    s.jumpT = 0;
    s.jumpDuration = 0;
    s.jumpStartX = 0;
    s.jumpStartY = 0;
    s.jumpEndX = 0;
    s.jumpEndY = 0;
    s.jumpApexY = 0;

    replanStalker(state, graph, s);
    resetStalkerVerlet(s, cfg.tailDx, cfg.tailDy);
  }
}

/**
 * Детерминированный anti-stuck: если хищник не может завершить ребро или стоит на месте
 * более STUCK_TICK_LIMIT тиков вне ослепления — помечает проблемное ребро, мягко отступает
 * на 16 px в свободную сторону на платформе (или к ближайшему узлу) и перепланирует маршрут.
 */
function triggerAntiStuck(state: WorldState, graph: NavGraph, s: StalkerState): void {
  const solids = state.level.solids;
  const intact = state.barricadeIntact;
  const worldW = state.level.width;
  const worldH = state.level.height;

  if (s.activeEdge >= 0) {
    s.avoidEdge = s.activeEdge;
    s.avoidTimer = snapFixed(2.2, 0, 3, 8);
  }

  // Пробуем отойти на 16 px к центру шахты (или в противоположную сторону), сохраняя опору
  const preferDir = s.x < worldW * 0.5 ? 1 : -1;
  const dirs = [preferDir, -preferDir];
  for (let d = 0; d < dirs.length; d++) {
    const dir = dirs[d];
    const probeX = Math.fround(s.x + dir * 16);
    if (
      hasFloorUnder(probeX, s.y, solids, intact) &&
      !isStalkerPenetratingSolids(probeX, s.y, solids, intact, worldW, worldH)
    ) {
      moveStalkerWithCollisions(s, probeX, s.y, solids, intact, worldW, worldH, true);
      s.facing = dir;
      break;
    }
  }

  // Если всё ещё нет пути с текущей позиции — мягкий отскок вверх-вбок, чтобы сойти с застрявшего уступа
  s.mode = STALKER_CHASE;
  s.activeEdge = -1;
  s.pathLen = 0;
  s.pathIdx = 0;
  s.stuckTicks = 0;
  s.currentNode = findNearestNavNode(graph, s.x, s.y, true);
  replanStalker(state, graph, s);
  s.repathTimer = snapFixed(0.25, 0, 1, 8);
}

function advanceAlongEdge(
  state: WorldState,
  stalker: StalkerState,
  graph: NavGraph,
  dt: number,
): void {
  const solids = state.level.solids;
  const intact = state.barricadeIntact;
  const worldW = state.level.width;
  const worldH = state.level.height;

  // Если хищник оказался в воздухе (например, после прерванного прыжка) — падаем с гравитацией
  if (!hasFloorUnder(stalker.x, stalker.y, solids, intact)) {
    stalker.vy = Math.fround(
      Math.min(MAX_FALL_SPEED, Math.max(0, stalker.vy) + STALKER_GRAVITY * dt),
    );
    const res = moveStalkerWithCollisions(
      stalker,
      Math.fround(stalker.x + stalker.vx * dt * 0.4),
      Math.fround(stalker.y + stalker.vy * dt),
      solids,
      intact,
      worldW,
      worldH,
      false,
    );
    if (res.hitX) stalker.vx = 0;
    if (res.onGround) {
      stalker.vy = 0;
      stalker.currentNode = findNearestNavNode(graph, stalker.x, stalker.y, true);
      stalker.repathTimer = 0;
    }
    return;
  }

  stalker.vy = 0;

  if (stalker.pathLen < 2 || stalker.pathIdx >= stalker.pathLen - 1) {
    // Дошли до конца пути: если герой на этой же высоте — преследуем его напрямую вдоль платформы
    const hero = state.hero;
    if (Math.abs(hero.y - stalker.y) <= 28 && Math.abs(hero.x - stalker.x) > 8) {
      const dir = Math.sign(hero.x - stalker.x);
      const step = STALKER_SPEED * dt;
      const probeX = Math.fround(stalker.x + dir * (step + STALKER_RADIUS * 0.4));
      if (hasFloorUnder(probeX, stalker.y, solids, intact)) {
        const res = moveStalkerWithCollisions(
          stalker,
          Math.fround(stalker.x + dir * step),
          stalker.y,
          solids,
          intact,
          worldW,
          worldH,
          false,
        );
        stalker.vx = res.hitX ? 0 : Math.fround(dir * STALKER_SPEED);
        stalker.facing = dir;
        return;
      }
    }

    // Иначе смещаемся к узлу currentNode на той же платформе и сразу перепланируемся
    const target = graph.nodes[stalker.currentNode];
    if (target && Math.abs(target.y - stalker.y) <= 10) {
      const dx = target.x - stalker.x;
      if (Math.abs(dx) > 4) {
        const step = Math.min(Math.abs(dx), STALKER_SPEED * dt);
        const dir = Math.sign(dx);
        const res = moveStalkerWithCollisions(
          stalker,
          Math.fround(stalker.x + dir * step),
          stalker.y,
          solids,
          intact,
          worldW,
          worldH,
          false,
        );
        stalker.vx = res.hitX ? 0 : Math.fround(dir * STALKER_SPEED);
        stalker.facing = dir;
        return;
      }
    }

    stalker.vx = 0;
    stalker.repathTimer = 0;
    return;
  }

  const fromId = stalker.path[stalker.pathIdx];
  const toId = stalker.path[stalker.pathIdx + 1];
  const edgeId = findEdgeBetween(graph, fromId, toId);
  if (edgeId < 0) {
    stalker.pathLen = 0;
    stalker.repathTimer = 0;
    return;
  }

  const edge = graph.edges[edgeId];
  const fromNode = graph.nodes[fromId];
  const toNode = graph.nodes[toId];
  stalker.activeEdge = edgeId;

  if (edge.kind === 'walk') {
    if (Math.abs(toNode.y - stalker.y) > 12) {
      stalker.currentNode = findNearestNavNode(graph, stalker.x, stalker.y, true);
      stalker.pathLen = 0;
      stalker.repathTimer = 0;
      return;
    }

    const dx = toNode.x - stalker.x;
    const speed = STALKER_SPEED * (1 - stalker.blindness * 0.45);
    const step = speed * dt;

    if (Math.abs(dx) <= step + 2) {
      const res = moveStalkerWithCollisions(
        stalker,
        toNode.x,
        toNode.y,
        solids,
        intact,
        worldW,
        worldH,
        true,
      );
      if (res.hitX) {
        stalker.avoidEdge = edgeId;
        stalker.avoidTimer = snapFixed(1.8, 0, 3, 8);
        stalker.vx = 0;
        stalker.pathLen = 0;
        stalker.repathTimer = 0;
      } else {
        stalker.currentNode = toId;
        stalker.pathIdx++;
        stalker.activeEdge = -1;
      }
    } else {
      const dir = Math.sign(dx);
      const res = moveStalkerWithCollisions(
        stalker,
        Math.fround(stalker.x + dir * step),
        stalker.y,
        solids,
        intact,
        worldW,
        worldH,
        false,
      );
      if (res.hitX) {
        stalker.avoidEdge = edgeId;
        stalker.avoidTimer = snapFixed(1.8, 0, 3, 8);
        stalker.vx = 0;
        stalker.pathLen = 0;
        stalker.repathTimer = 0;
      } else {
        stalker.vx = Math.fround(dir * speed);
        stalker.facing = dir;
      }
    }
  } else {
    // Перед прыжком доходим до стартового узла ребра на текущей платформе
    if (Math.abs(fromNode.y - stalker.y) <= 12 && Math.abs(fromNode.x - stalker.x) > 10) {
      const dir = Math.sign(fromNode.x - stalker.x);
      const step = Math.min(Math.abs(fromNode.x - stalker.x), STALKER_SPEED * dt);
      const res = moveStalkerWithCollisions(
        stalker,
        Math.fround(stalker.x + dir * step),
        stalker.y,
        solids,
        intact,
        worldW,
        worldH,
        false,
      );
      if (res.hitX) {
        stalker.avoidEdge = edgeId;
        stalker.avoidTimer = snapFixed(1.8, 0, 3, 8);
        stalker.pathLen = 0;
        stalker.repathTimer = 0;
      } else {
        stalker.vx = Math.fround(dir * STALKER_SPEED);
        stalker.facing = dir;
      }
      return;
    }

    // Стартуем баллистический прыжок/спуск по проверенной дуге evalBallisticY
    stalker.mode = STALKER_JUMP;
    stalker.jumpStartX = stalker.x;
    stalker.jumpStartY = stalker.y;
    stalker.jumpEndX = toNode.x;
    stalker.jumpEndY = toNode.y;
    stalker.jumpApexY = edge.apexY;
    stalker.jumpDuration = Math.fround(Math.max(0.24, edge.duration));
    stalker.jumpT = 0;
    if (Math.abs(toNode.x - stalker.x) > 1) {
      stalker.facing = toNode.x > stalker.x ? 1 : -1;
    }
  }
}

/**
 * Шаг симуляции всех преследователей: проверка луча фонаря, навигация с баллистическими прыжками
 * и сабстеп-коллизиями, anti-stuck, Verlet и контакт с героем.
 */
export function stepStalkers(
  state: WorldState,
  graph: NavGraph,
  dt: number,
  audio: GameAudio,
): number {
  const hero = state.hero;
  const solids = state.level.solids;
  const intact = state.barricadeIntact;
  const worldW = state.level.width;
  const worldH = state.level.height;
  const origin = getLanternOrigin(hero);
  const lantern = getLanternParams(hero);
  let maxDanger = 0;

  for (let i = 0; i < state.stalkers.length; i++) {
    const s = state.stalkers[i];
    s.prevX = s.x;
    s.prevY = s.y;

    if (s.hissCooldown > 0) {
      s.hissCooldown = snapFixed(Math.max(0, s.hissCooldown - dt), 0, 2, 8);
    }
    if (s.avoidTimer > 0) {
      s.avoidTimer = snapFixed(Math.max(0, s.avoidTimer - dt), 0, 3, 8);
      if (s.avoidTimer <= 0) {
        s.avoidEdge = -1;
      }
    }

    // 1. Проверка попадания в концентрированный луч фонаря
    const exposure = sampleLanternExposure(
      solids,
      intact,
      origin.x,
      origin.y,
      hero.lanternAngle,
      lantern.halfCone,
      lantern.range,
      hero.oil,
      s.x,
      s.y,
    );

    const prevBlind = s.blindness;
    if (exposure > 0.05) {
      const gain = hero.lanternFocused ? STALKER_BLIND_GAIN_FOCUSED : STALKER_BLIND_GAIN;
      s.blindness = snapFixed(Math.min(1, s.blindness + exposure * gain * dt), 0, 1, 8);
      if (
        prevBlind < STALKER_BLIND_THRESHOLD &&
        s.blindness >= STALKER_BLIND_THRESHOLD &&
        s.hissCooldown <= 0
      ) {
        audio.playBlindHiss();
        s.hissCooldown = snapFixed(1.1, 0, 2, 8);
      }
    } else {
      s.blindness = snapFixed(Math.max(0, s.blindness - STALKER_BLIND_DECAY * dt), 0, 1, 8);
    }

    // 2. Движение по состояниям (все перемещения идут через moveStalkerWithCollisions)
    if (s.mode === STALKER_JUMP) {
      const timeScale = s.blindness >= STALKER_BLIND_THRESHOLD ? 0.72 : 1;
      s.jumpT = Math.fround(s.jumpT + dt * timeScale);
      const dur = Math.max(0.1, s.jumpDuration);
      const u = Math.min(1, s.jumpT / dur);

      const desiredX = Math.fround(s.jumpStartX + (s.jumpEndX - s.jumpStartX) * u);
      const desiredY = Math.fround(evalBallisticY(s.jumpStartY, s.jumpEndY, s.jumpApexY, u));

      const startX = s.x;
      const startY = s.y;
      const res = moveStalkerWithCollisions(
        s,
        desiredX,
        desiredY,
        solids,
        intact,
        worldW,
        worldH,
        u >= 0.65,
      );
      s.vx = Math.fround((s.x - startX) / dt);
      s.vy = Math.fround((s.y - startY) / dt);

      const reachedTarget =
        u >= 1 || (u >= 0.75 && res.onGround && Math.abs(s.y - s.jumpEndY) <= 10);
      const blockedEarly = !reachedTarget && (res.hitX || res.hitY) && u < 0.88;

      if (reachedTarget || blockedEarly) {
        s.vx = 0;
        if (blockedEarly) {
          s.vy = Math.fround(Math.max(0, s.vy));
          if (s.activeEdge >= 0) {
            s.avoidEdge = s.activeEdge;
            s.avoidTimer = snapFixed(1.8, 0, 3, 8);
          }
          s.pathLen = 0;
          s.currentNode = findNearestNavNode(graph, s.x, s.y, res.onGround);
        } else {
          s.vy = 0;
          if (s.pathIdx + 1 < s.pathLen) {
            s.pathIdx++;
            s.currentNode = s.path[s.pathIdx];
          } else {
            s.currentNode = findNearestNavNode(graph, s.x, s.y, true);
          }
        }
        s.activeEdge = -1;
        s.mode = s.blindness >= STALKER_BLIND_THRESHOLD ? STALKER_BLINDED : STALKER_CHASE;
        s.repathTimer = snapFixed(blockedEarly ? 0.12 : 0, 0, 1, 8);
      }
    } else if (s.blindness >= STALKER_BLIND_THRESHOLD) {
      // Ослеплён: сбрасываем счётчик залипания (пауза от света — ожидаемое поведение)
      s.mode = STALKER_BLINDED;
      s.stuckTicks = 0;
      const awayDir = s.x >= origin.x ? 1 : -1;
      s.facing = -awayDir;

      if (!hasFloorUnder(s.x, s.y, solids, intact)) {
        s.vy = Math.fround(Math.min(MAX_FALL_SPEED, Math.max(0, s.vy) + STALKER_GRAVITY * dt));
        const res = moveStalkerWithCollisions(
          s,
          s.x,
          Math.fround(s.y + s.vy * dt),
          solids,
          intact,
          worldW,
          worldH,
          false,
        );
        s.vx = 0;
        if (res.onGround) {
          s.vy = 0;
          s.currentNode = findNearestNavNode(graph, s.x, s.y, true);
        }
      } else {
        s.vy = 0;
        const step = STALKER_RETREAT_SPEED * dt * (0.4 + s.blindness * 0.6);
        const probeX = Math.fround(s.x + awayDir * (step + STALKER_RADIUS * 0.5));
        if (hasFloorUnder(probeX, s.y, solids, intact)) {
          const beforeX = s.x;
          moveStalkerWithCollisions(
            s,
            Math.fround(s.x + awayDir * step),
            s.y,
            solids,
            intact,
            worldW,
            worldH,
            false,
          );
          s.vx = Math.fround((s.x - beforeX) / dt);
          s.currentNode = findNearestNavNode(graph, s.x, s.y, true);
        } else {
          s.vx = 0;
        }
      }
    } else {
      // Активная охота по графу
      s.mode = STALKER_CHASE;
      s.repathTimer = snapFixed(Math.max(0, s.repathTimer - dt), 0, 1, 8);
      if (s.repathTimer <= 0 || s.pathLen < 2 || s.pathIdx >= s.pathLen - 1) {
        if (hasFloorUnder(s.x, s.y, solids, intact)) {
          replanStalker(state, graph, s);
          s.repathTimer = snapFixed(0.32 + (i % 2) * 0.08, 0, 1, 8);
        }
      }
      advanceAlongEdge(state, s, graph, dt);
    }

    // Финальная страховка: ни один хищник не может оказаться за стеной или внутри твёрдого блока
    enforceStalkerClearance(s, solids, intact, worldW, worldH);

    // Детерминированный anti-stuck при активном преследовании вне ослепления
    if (s.mode !== STALKER_BLINDED) {
      const moved = Math.hypot(s.x - s.prevX, s.y - s.prevY);
      if (moved < 0.75) {
        s.stuckTicks = Math.min(255, s.stuckTicks + 1);
        if (s.stuckTicks >= STUCK_TICK_LIMIT) {
          triggerAntiStuck(state, graph, s);
        }
      } else {
        s.stuckTicks = 0;
      }
    }

    // 3. Обновляем Verlet хвоста и конечностей
    stepStalkerVerlet(s, state.tick, hero.x, hero.y, dt);

    // 4. Оценка опасности и столкновение с героем
    const dist = Math.hypot(s.x - hero.x, s.y - hero.y);
    const danger = Math.max(0, Math.min(1, 1 - dist / 420));
    if (danger > maxDanger) maxDanger = danger;

    if (
      state.outcome === OUTCOME_PLAYING &&
      s.blindness < STALKER_BLIND_THRESHOLD &&
      dist < STALKER_KILL_DIST
    ) {
      state.outcome = OUTCOME_CAUGHT;
      audio.playCaught();
    }
  }

  return maxDanger;
}
