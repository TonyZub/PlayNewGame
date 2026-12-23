/**
 * ИИ 4 теневых преследователей на графе 2D-навигации (nav2d):
 * преследование с прыжками через пропасти, фланговые обходы,
 * реакция «ослепления» и отступления под лучом фонаря, обновление Verlet.
 */

import type { GameAudio } from './audio-adapter';
import {
  MAX_PATH_LEN,
  STALKER_BLIND_DECAY,
  STALKER_BLIND_GAIN,
  STALKER_BLIND_GAIN_FOCUSED,
  STALKER_BLIND_THRESHOLD,
  STALKER_KILL_DIST,
  STALKER_RETREAT_SPEED,
  STALKER_SPEED,
  snapFixed,
} from './constants';
import {
  findEdgeBetween,
  findNavPath,
  findNearestNavNode,
  type NavEdge,
  type NavGraph,
  type NavNode,
} from './nav-adapter';
import { getLanternOrigin, getLanternParams } from './physics';
import { sampleLanternExposure } from './raycast';
import {
  OUTCOME_CAUGHT,
  OUTCOME_PLAYING,
  STALKER_BLINDED,
  STALKER_CHASE,
  STALKER_JUMP,
} from './render-types';
import type { StalkerState, WorldState } from './state';
import { resetStalkerVerlet, stepStalkerVerlet } from './verlet';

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
    // Перехватчик: целится вперёд по вектору скорости героя
    tx = hero.x + hero.vx * 0.48 + hero.facing * 90;
    ty = hero.y + hero.vy * 0.18;
  } else if (stalker.id === 2) {
    // Верхний фланг: заходит сверху/сзади
    tx = hero.x - hero.facing * 130;
    ty = hero.y - 110;
  } else if (stalker.id === 3) {
    // Боковой обход: смещён в сторону от других хищников
    tx = hero.x + (stalker.x < hero.x ? -110 : 110);
    ty = hero.y + 45;
  }

  // Если преследователь уже совсем близко к герою — идём прямо на него
  const distSq = (stalker.x - hero.x) ** 2 + (stalker.y - hero.y) ** 2;
  if (distSq < 150 * 150) {
    tx = hero.x;
    ty = hero.y;
  }

  return findNearestNavNode(graph, tx, ty);
}

/**
 * Пересчитывает маршрут преследователя по графу с учётом освещённых зон и занятых узлов.
 */
export function replanStalker(state: WorldState, graph: NavGraph, stalker: StalkerState): void {
  const startNode = findNearestNavNode(graph, stalker.x, stalker.y);
  const goalNode = pickFlankTargetNode(state, graph, stalker);
  stalker.currentNode = startNode;

  const origin = getLanternOrigin(state.hero);
  const lantern = getLanternParams(state.hero);

  // Собираем узлы, по которым уже идут другие хищники, чтобы развести маршруты по флангам
  const occupiedNodes = new Set<number>();
  for (let i = 0; i < state.stalkers.length; i++) {
    const other = state.stalkers[i];
    if (other.id === stalker.id) continue;
    occupiedNodes.add(other.currentNode);
    if (other.pathIdx + 1 < other.pathLen) {
      occupiedNodes.add(other.path[other.pathIdx + 1]);
    }
  }

  const penaltyFn = (_edge: NavEdge, fromNode: NavNode, toNode: NavNode): number => {
    let penalty = 0;
    if (occupiedNodes.has(toNode.id)) {
      penalty += 95;
    }
    // Избегаем освещённых участков луча (особенно фланговые преследователи)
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

  const path = findNavPath(graph, startNode, goalNode, penaltyFn);
  writePathToStalker(stalker, path);
  stalker.activeEdge = -1;
}

/**
 * Расставляет 4 преследователей в витринном стартовом кадре:
 * #0 пойман лучом фонаря в середине прыжка через провал с левого яруса!
 * #1 карабкается снизу слева, #2 обходит по верхней правой балке, #3 караулит справа.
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
  }> = [
    // #0 — В ПРЫЖКЕ через провал с левого уступа (x ~ 580 -> 826), пойман лучом!
    {
      x: 598,
      y: 1068,
      vx: 205,
      vy: -130,
      facing: 1,
      mode: STALKER_JUMP,
      blindness: 0.24,
      tailDx: -1,
      tailDy: 0.45,
    },
    // #1 — на нижнем левом ярусе, карабкается к центру
    {
      x: 410,
      y: 1274,
      vx: 145,
      vy: 0,
      facing: 1,
      mode: STALKER_CHASE,
      blindness: 0,
      tailDx: -1,
      tailDy: 0.1,
    },
    // #2 — фланговый преследователь на верхней правой платформе
    {
      x: 980,
      y: 928,
      vx: -135,
      vy: 0,
      facing: -1,
      mode: STALKER_CHASE,
      blindness: 0,
      tailDx: 1,
      tailDy: 0.15,
    },
    // #3 — преследователь на нижне-правом ярусе, заходит снизу справа
    {
      x: 1030,
      y: 1259,
      vx: -125,
      vy: 0,
      facing: -1,
      mode: STALKER_CHASE,
      blindness: 0,
      tailDx: 1,
      tailDy: 0.08,
    },
  ];

  for (let i = 0; i < state.stalkers.length; i++) {
    const s = state.stalkers[i];
    const cfg = configs[i];
    s.x = Math.fround(cfg.x);
    s.y = Math.fround(cfg.y);
    s.prevX = s.x;
    s.prevY = s.y;
    s.vx = Math.fround(cfg.vx);
    s.vy = Math.fround(cfg.vy);
    s.facing = cfg.facing;
    s.mode = cfg.mode;
    s.blindness = snapFixed(cfg.blindness, 0, 1, 8);
    s.hissCooldown = 0;
    s.repathTimer = snapFixed(0.15 + i * 0.08, 0, 1, 8);
    s.currentNode = findNearestNavNode(graph, s.x, s.y);
    s.activeEdge = -1;

    replanStalker(state, graph, s);

    if (i === 0) {
      // Настраиваем точную параболическую дугу прыжка через центральный провал
      const fromNode = findNearestNavNode(graph, 575, 1108);
      const toNode = findNearestNavNode(graph, 830, 1088);
      const a = graph.nodes[fromNode];
      const b = graph.nodes[toNode];
      s.mode = STALKER_JUMP;
      s.currentNode = fromNode;
      s.targetNode = toNode;
      s.activeEdge = findEdgeBetween(graph, fromNode, toNode);
      s.jumpStartX = a.x;
      s.jumpStartY = a.y;
      s.jumpEndX = b.x;
      s.jumpEndY = b.y;
      s.jumpApexY = Math.fround(Math.min(a.y, b.y) - 82);
      s.jumpDuration = Math.fround(0.68);
      s.jumpT = Math.fround(0.11);
      // Позиция на дуге в момент t = jumpT / jumpDuration
      const u = s.jumpT / s.jumpDuration;
      const lift = Math.max(0, Math.min(a.y, b.y) - s.jumpApexY);
      s.x = Math.fround(a.x + (b.x - a.x) * u);
      s.y = Math.fround(a.y + (b.y - a.y) * u - 4 * lift * u * (1 - u));
      s.prevX = s.x;
      s.prevY = s.y;
      writePathToStalker(s, [fromNode, toNode]);
    }

    resetStalkerVerlet(s, cfg.tailDx, cfg.tailDy);
  }
}

function advanceAlongEdge(stalker: StalkerState, graph: NavGraph, dt: number): void {
  if (stalker.pathLen < 2 || stalker.pathIdx >= stalker.pathLen - 1) {
    // Дошли до конца пути — смещаемся к узлу currentNode
    const target = graph.nodes[stalker.currentNode];
    if (target) {
      const dx = target.x - stalker.x;
      const dy = target.y - stalker.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 2) {
        const step = Math.min(dist, STALKER_SPEED * dt);
        stalker.vx = Math.fround((dx / dist) * STALKER_SPEED);
        stalker.vy = Math.fround((dy / dist) * STALKER_SPEED);
        stalker.x = Math.fround(stalker.x + (dx / dist) * step);
        stalker.y = Math.fround(stalker.y + (dy / dist) * step);
        if (Math.abs(dx) > 1) stalker.facing = dx > 0 ? 1 : -1;
      } else {
        stalker.vx = 0;
        stalker.vy = 0;
      }
    }
    return;
  }

  const fromId = stalker.path[stalker.pathIdx];
  const toId = stalker.path[stalker.pathIdx + 1];
  const edgeId = findEdgeBetween(graph, fromId, toId);
  if (edgeId < 0) {
    stalker.pathIdx++;
    stalker.currentNode = toId;
    return;
  }

  const edge = graph.edges[edgeId];
  const toNode = graph.nodes[toId];
  stalker.activeEdge = edgeId;

  if (edge.kind === 'walk') {
    const dx = toNode.x - stalker.x;
    const dy = toNode.y - stalker.y;
    const dist = Math.hypot(dx, dy);
    const speed = STALKER_SPEED * (1 - stalker.blindness * 0.45);
    const step = speed * dt;
    if (dist <= step + 2) {
      stalker.x = toNode.x;
      stalker.y = toNode.y;
      stalker.currentNode = toId;
      stalker.pathIdx++;
      stalker.activeEdge = -1;
    } else {
      stalker.vx = Math.fround((dx / dist) * speed);
      stalker.vy = Math.fround((dy / dist) * speed);
      stalker.x = Math.fround(stalker.x + (dx / dist) * step);
      stalker.y = Math.fround(stalker.y + (dy / dist) * step);
      if (Math.abs(dx) > 1) stalker.facing = dx > 0 ? 1 : -1;
    }
  } else {
    // Переходим в фазу прыжка/падения по предрасчитанной параболической дуге
    stalker.mode = STALKER_JUMP;
    stalker.jumpStartX = stalker.x;
    stalker.jumpStartY = stalker.y;
    stalker.jumpEndX = toNode.x;
    stalker.jumpEndY = toNode.y;
    stalker.jumpApexY = edge.apexY;
    stalker.jumpDuration = Math.fround(Math.max(0.22, edge.duration));
    stalker.jumpT = 0;
    if (Math.abs(toNode.x - stalker.x) > 1) {
      stalker.facing = toNode.x > stalker.x ? 1 : -1;
    }
  }
}

/**
 * Шаг симуляции всех преследователей: проверка луча фонаря, навигация, прыжки, Verlet, контакт с героем.
 */
export function stepStalkers(
  state: WorldState,
  graph: NavGraph,
  dt: number,
  audio: GameAudio,
): number {
  const hero = state.hero;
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

    // 1. Проверка попадания в концентрированный луч фонаря
    const exposure = sampleLanternExposure(
      state.level.solids,
      state.barricadeIntact,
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

    // 2. Движение по состояниям
    if (s.mode === STALKER_JUMP) {
      // В прыжке завершаем параболу (под ярким лучом прыжок чуть замедляется)
      const timeScale = s.blindness >= STALKER_BLIND_THRESHOLD ? 0.72 : 1;
      s.jumpT = Math.fround(s.jumpT + dt * timeScale);
      const dur = Math.max(0.1, s.jumpDuration);
      const u = Math.min(1, s.jumpT / dur);
      const lift = Math.max(0, Math.min(s.jumpStartY, s.jumpEndY) - s.jumpApexY);

      const nx = Math.fround(s.jumpStartX + (s.jumpEndX - s.jumpStartX) * u);
      const ny = Math.fround(
        s.jumpStartY + (s.jumpEndY - s.jumpStartY) * u - 4 * lift * u * (1 - u),
      );
      s.vx = Math.fround((nx - s.x) / dt);
      s.vy = Math.fround((ny - s.y) / dt);
      s.x = nx;
      s.y = ny;

      if (u >= 1) {
        s.x = s.jumpEndX;
        s.y = s.jumpEndY;
        s.vx = 0;
        s.vy = 0;
        if (s.pathIdx + 1 < s.pathLen) {
          s.pathIdx++;
          s.currentNode = s.path[s.pathIdx];
        } else {
          s.currentNode = findNearestNavNode(graph, s.x, s.y);
        }
        s.activeEdge = -1;
        s.mode = s.blindness >= STALKER_BLIND_THRESHOLD ? STALKER_BLINDED : STALKER_CHASE;
        s.repathTimer = 0;
      }
    } else if (s.blindness >= STALKER_BLIND_THRESHOLD) {
      // Ослеплён на платформе: замирает / пятится от источника света в пределах своей платформы
      s.mode = STALKER_BLINDED;
      const awayDir = s.x >= origin.x ? 1 : -1;
      s.facing = -awayDir; // смотрит на фонарь, жмурясь
      const curNode = graph.nodes[s.currentNode];
      if (curNode) {
        // Пятимся к соседнему узлу той же платформы в сторону от света
        const adj = graph.adjacency[curNode.id];
        let retreatTarget: NavNode | null = null;
        for (let a = 0; a < adj.length; a++) {
          const e = graph.edges[adj[a]];
          if (e.kind !== 'walk') continue;
          const cand = graph.nodes[e.to];
          if ((cand.x - s.x) * awayDir > 4) {
            retreatTarget = cand;
            break;
          }
        }
        if (retreatTarget) {
          const dx = retreatTarget.x - s.x;
          const step = Math.min(
            Math.abs(dx),
            STALKER_RETREAT_SPEED * dt * (0.4 + s.blindness * 0.6),
          );
          s.vx = Math.fround(Math.sign(dx) * (step / dt));
          s.vy = 0;
          s.x = Math.fround(s.x + Math.sign(dx) * step);
          if (Math.abs(retreatTarget.x - s.x) < 4) {
            s.currentNode = retreatTarget.id;
          }
        } else {
          s.vx = 0;
          s.vy = 0;
        }
      }
    } else {
      // Активная охота по графу
      s.mode = STALKER_CHASE;
      s.repathTimer = snapFixed(Math.max(0, s.repathTimer - dt), 0, 1, 8);
      if (s.repathTimer <= 0 || s.pathIdx >= s.pathLen - 1) {
        replanStalker(state, graph, s);
        s.repathTimer = snapFixed(0.32 + (i % 2) * 0.08, 0, 1, 8);
      }
      advanceAlongEdge(s, graph, dt);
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
