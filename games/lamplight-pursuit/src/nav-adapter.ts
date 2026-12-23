/**
 * Адаптер 2D-навигации для платформеров (Lamplight Pursuit).
 * Строит связный граф платформ (узлы краёв/сегментов, рёбра walk/fall/jump с параболическими дугами)
 * и выполняет быстрый детерминированный A* с поддержкой динамических штрафов на рёбра.
 *
 * После выхода packages/proc-kit/src/nav2d.ts (#7) этот адаптер напрямую делегирует в @playnewgame/proc-kit.
 */

import { STALKER_GRAVITY, STALKER_JUMP_SPEED, STALKER_RADIUS, STALKER_SPEED } from './constants';
import type { LevelData, SolidBlock } from './level';
import { SOLID_BARRICADE } from './render-types';

export type NavEdgeKind = 'walk' | 'fall' | 'jump';

export interface NavNode {
  id: number;
  x: number;
  y: number;
  platformId: number;
  isEdge: boolean;
}

export interface NavEdge {
  id: number;
  from: number;
  to: number;
  kind: NavEdgeKind;
  cost: number;
  duration: number;
  apexY: number;
}

export interface NavGraph {
  nodes: readonly NavNode[];
  edges: readonly NavEdge[];
  adjacency: readonly (readonly number[])[];
}

export type EdgePenaltyFn = (edge: NavEdge, fromNode: NavNode, toNode: NavNode) => number;

const NODE_STEP = 110;
const EDGE_MARGIN = 18;
const MAX_JUMP_H = (STALKER_JUMP_SPEED * STALKER_JUMP_SPEED) / (2 * STALKER_GRAVITY); // ~117 px -> буфер

function isPointBlockedBySolid(
  x: number,
  y: number,
  solids: readonly SolidBlock[],
  ignoreIndex: number,
): boolean {
  for (let i = 0; i < solids.length; i++) {
    if (i === ignoreIndex) continue;
    const b = solids[i];
    if (b.kind === SOLID_BARRICADE) continue;
    if (
      x + STALKER_RADIUS * 0.7 > b.x &&
      x - STALKER_RADIUS * 0.7 < b.x + b.w &&
      y + STALKER_RADIUS * 0.7 > b.y &&
      y - STALKER_RADIUS * 0.7 < b.y + b.h
    ) {
      return true;
    }
  }
  return false;
}

function isArcClear(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  apexY: number,
  solids: readonly SolidBlock[],
): boolean {
  const samples = 5;
  for (let s = 1; s < samples; s++) {
    const u = s / samples;
    const px = x0 + (x1 - x0) * u;
    const linearY = y0 + (y1 - y0) * u;
    const lift = Math.max(0, Math.min(y0, y1) - apexY);
    const py = linearY - 4 * lift * u * (1 - u);
    if (isPointBlockedBySolid(px, py, solids, -1)) {
      return false;
    }
  }
  return true;
}

/**
 * Строит связный граф платформ по геометрии шахты.
 */
export function buildMineNavGraph(level: LevelData): NavGraph {
  const nodes: NavNode[] = [];
  const edges: NavEdge[] = [];
  const platformNodeRanges: Array<{ start: number; end: number; solidIndex: number }> = [];

  // 1. Генерируем узлы на верхних гранях всех горизонтальных платформ/балок
  for (let sIdx = 0; sIdx < level.solids.length; sIdx++) {
    const b = level.solids[sIdx];
    // Пропускаем внешние стены, потолок, узкие вертикальные колонны и баррикады
    if (b.kind === SOLID_BARRICADE) continue;
    if (b.w < 72 || b.y < 60) continue;
    if (b.h > b.w) continue; // вертикальная стена/колонна

    const leftX = Math.max(48 + EDGE_MARGIN, b.x + EDGE_MARGIN);
    const rightX = Math.min(level.width - 48 - EDGE_MARGIN, b.x + b.w - EDGE_MARGIN);
    if (rightX <= leftX + 8) continue;

    const standY = Math.fround(b.y - STALKER_RADIUS);
    const span = rightX - leftX;
    const segs = Math.max(1, Math.round(span / NODE_STEP));

    const startId = nodes.length;
    for (let k = 0; k <= segs; k++) {
      const nx = Math.fround(leftX + (span * k) / segs);
      if (isPointBlockedBySolid(nx, standY, level.solids, sIdx)) continue;
      nodes.push({
        id: nodes.length,
        x: nx,
        y: standY,
        platformId: sIdx,
        isEdge: k === 0 || k === segs,
      });
    }
    const endId = nodes.length;
    if (endId > startId) {
      platformNodeRanges.push({ start: startId, end: endId, solidIndex: sIdx });
    }
  }

  const adjacency: number[][] = Array.from({ length: nodes.length }, () => []);

  const addEdge = (
    from: number,
    to: number,
    kind: NavEdgeKind,
    cost: number,
    duration: number,
    apexY: number,
  ): void => {
    const id = edges.length;
    edges.push({
      id,
      from,
      to,
      kind,
      cost: Math.fround(cost),
      duration: Math.fround(duration),
      apexY: Math.fround(apexY),
    });
    adjacency[from].push(id);
  };

  // 2. Двунаправленные рёбра ходьбы вдоль каждой платформы
  for (let p = 0; p < platformNodeRanges.length; p++) {
    const range = platformNodeRanges[p];
    for (let i = range.start; i < range.end - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const dist = Math.abs(b.x - a.x);
      if (dist > NODE_STEP * 1.75) continue;
      const dur = Math.max(0.08, dist / STALKER_SPEED);
      addEdge(a.id, b.id, 'walk', dist, dur, Math.min(a.y, b.y));
      addEdge(b.id, a.id, 'walk', dist, dur, Math.min(a.y, b.y));
    }
  }

  // 3. Рёбра прыжков и падений между разными платформами (предрасчитанные параболические дуги)
  const maxJumpUp = MAX_JUMP_H + 92; // гибкие теневые хищники прыгают на один ярус вверх (~205 px)
  const maxDropDown = 260;
  const maxHorizJump = 330;

  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = 0; j < nodes.length; j++) {
      if (i === j) continue;
      const b = nodes[j];
      if (a.platformId === b.platformId) continue;

      const dx = Math.abs(b.x - a.x);
      const dy = b.y - a.y; // > 0 вниз, < 0 вверх

      if (dx > maxHorizJump) continue;
      if (dy < -maxJumpUp || dy > maxDropDown) continue;

      // Для чистоты графа соединяем либо краевые узлы, либо очень близкие перепрыжки
      if (!a.isEdge && !b.isEdge && dx > 140) continue;

      // Оценка достижимости по вертикали и горизонтали
      const climb = Math.max(0, -dy);
      if (dx + climb * 1.15 > 410) continue;

      const isFall = dy > 56 && dx < 165;
      const kind: NavEdgeKind = isFall ? 'fall' : 'jump';
      const arcLift = isFall ? 14 : Math.min(95, 36 + dx * 0.16 + climb * 0.18);
      const apexY = Math.min(a.y, b.y) - arcLift;

      if (!isArcClear(a.x, a.y, b.x, b.y, apexY, level.solids)) continue;

      const dist = Math.hypot(dx, dy);
      const speed = isFall ? STALKER_SPEED * 1.25 : STALKER_SPEED * 1.05;
      const duration = Math.max(0.24, Math.min(0.95, dist / speed + arcLift * 0.0022));
      // Прыжки чуть дороже ходьбы, чтобы ИИ не прыгал без нужды
      const cost = dist * (isFall ? 1.08 : 1.28) + (climb > 0 ? climb * 0.35 : 0);
      addEdge(a.id, b.id, kind, cost, duration, apexY);
    }
  }

  return { nodes, edges, adjacency };
}

/**
 * Находит ближайший узел графа к мировой точке (x, y) с детерминированным tie-breaking по id.
 */
export function findNearestNavNode(graph: NavGraph, x: number, y: number): number {
  let bestId = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    const dx = n.x - x;
    const dy = n.y - y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = n.id;
    }
  }
  return bestId;
}

/**
 * Находит ближайшее ребро между двумя узлами (или -1).
 */
export function findEdgeBetween(graph: NavGraph, fromId: number, toId: number): number {
  const adj = graph.adjacency[fromId];
  if (!adj) return -1;
  let best = -1;
  let bestCost = Infinity;
  for (let i = 0; i < adj.length; i++) {
    const e = graph.edges[adj[i]];
    if (e.to === toId && e.cost < bestCost) {
      bestCost = e.cost;
      best = e.id;
    }
  }
  return best;
}

/**
 * Детерминированный A* поверх графа платформ с опциональной функцией штрафов (фланги / свет).
 * Возвращает последовательность ID узлов [start, ..., goal] или [] если путь не найден.
 */
export function findNavPath(
  graph: NavGraph,
  startId: number,
  goalId: number,
  penaltyFn?: EdgePenaltyFn,
): number[] {
  const n = graph.nodes.length;
  if (startId < 0 || startId >= n || goalId < 0 || goalId >= n) return [];
  if (startId === goalId) return [startId];

  const goal = graph.nodes[goalId];
  const gScore = new Float64Array(n);
  const fScore = new Float64Array(n);
  const cameFrom = new Int32Array(n);
  const inOpen = new Uint8Array(n);
  const closed = new Uint8Array(n);

  gScore.fill(Infinity);
  fScore.fill(Infinity);
  cameFrom.fill(-1);

  const openList: number[] = [startId];
  inOpen[startId] = 1;
  gScore[startId] = 0;
  fScore[startId] = Math.hypot(graph.nodes[startId].x - goal.x, graph.nodes[startId].y - goal.y);

  while (openList.length > 0) {
    // Детерминированный выбор узла с минимальным fScore (при равенстве — меньший ID)
    let bestPos = 0;
    let cur = openList[0];
    let bestF = fScore[cur];
    for (let i = 1; i < openList.length; i++) {
      const id = openList[i];
      const f = fScore[id];
      if (f < bestF - 1e-6 || (Math.abs(f - bestF) <= 1e-6 && id < cur)) {
        bestF = f;
        cur = id;
        bestPos = i;
      }
    }

    openList[bestPos] = openList[openList.length - 1];
    openList.pop();
    inOpen[cur] = 0;

    if (cur === goalId) {
      const path: number[] = [];
      let p = cur;
      while (p !== -1) {
        path.push(p);
        p = cameFrom[p];
      }
      path.reverse();
      return path;
    }

    closed[cur] = 1;
    const fromNode = graph.nodes[cur];
    const adj = graph.adjacency[cur];
    for (let i = 0; i < adj.length; i++) {
      const e = graph.edges[adj[i]];
      const next = e.to;
      if (closed[next]) continue;

      const toNode = graph.nodes[next];
      const extra = penaltyFn ? penaltyFn(e, fromNode, toNode) : 0;
      const tentativeG = gScore[cur] + e.cost + extra;

      if (tentativeG < gScore[next]) {
        cameFrom[next] = cur;
        gScore[next] = tentativeG;
        fScore[next] = tentativeG + Math.hypot(toNode.x - goal.x, toNode.y - goal.y);
        if (!inOpen[next]) {
          inOpen[next] = 1;
          openList.push(next);
        }
      }
    }
  }

  return [];
}

/**
 * Экспортирует видимые рёбра графа и активные маршруты преследователей в формате [x0, y0, x1, y1, ...]
 * в экранных координатах (0..960, 0..540) для getDebugOverlayGeometry().
 */
export function buildNavDebugOverlay(
  graph: NavGraph,
  cameraX: number,
  cameraY: number,
  viewW: number,
  viewH: number,
  activeRoutes: readonly { path: Int16Array; pathLen: number; pathIdx: number }[],
): Float32Array {
  const segs: number[] = [];
  const margin = 80;

  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    // Чтобы не дублировать двунаправленные рёбра walk
    if (e.kind === 'walk' && e.from > e.to) continue;
    const a = graph.nodes[e.from];
    const b = graph.nodes[e.to];
    const ax = a.x - cameraX;
    const ay = a.y - cameraY;
    const bx = b.x - cameraX;
    const by = b.y - cameraY;

    if (
      (ax < -margin && bx < -margin) ||
      (ax > viewW + margin && bx > viewW + margin) ||
      (ay < -margin && by < -margin) ||
      (ay > viewH + margin && by > viewH + margin)
    ) {
      continue;
    }

    if (e.kind === 'walk') {
      segs.push(ax, ay, bx, by);
    } else {
      // Двухсегментная парабола для визуализации прыжка/падения
      const mx = (ax + bx) * 0.5;
      const my = e.apexY - cameraY;
      segs.push(ax, ay, mx, my, mx, my, bx, by);
    }
  }

  // Активные маршруты преследователей (поверх графа)
  for (let r = 0; r < activeRoutes.length; r++) {
    const route = activeRoutes[r];
    for (let k = Math.max(0, route.pathIdx); k < route.pathLen - 1; k++) {
      const a = graph.nodes[route.path[k]];
      const b = graph.nodes[route.path[k + 1]];
      if (!a || !b) continue;
      segs.push(a.x - cameraX, a.y - cameraY, b.x - cameraX, b.y - cameraY);
    }
  }

  return new Float32Array(segs);
}
