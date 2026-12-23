/**
 * Адаптер 2D-навигации для Lamplight Pursuit поверх @playnewgame/proc-kit/nav2d.
 * Конвертирует координаты ног (верх платформы в nav2d) <-> центра корпуса преследователя
 * (y_center = y_feet - STALKER_RADIUS), вычисляет физически точную параболическую дугу
 * с запасом высоты над целевой платформой (чтобы хищник заходил сверху и не цеплял край AABB),
 * отбраковывает рёбра с коллизиями и собирает debug-оверлей графа + маршрутов.
 */

import {
  buildNavGraph,
  findPath,
  getNavDebugSegments,
  type NavEdge as ProcNavEdge,
  type NavGraph as ProcNavGraph,
  type NavNode as ProcNavNode,
  type NavPlatform,
} from '@playnewgame/proc-kit/nav2d';
import { STALKER_GRAVITY, STALKER_RADIUS } from './constants';
import { MINE_WALL_THICKNESS, type LevelData, type SolidBlock } from './level';
import { SOLID_BARRICADE } from './render-types';

export type NavEdgeKind = 'walk' | 'fall' | 'jump';

export interface NavNode {
  readonly id: number;
  readonly x: number;
  /** Мировая координата Y центра корпуса преследователя (y_feet - STALKER_RADIUS). */
  readonly y: number;
  readonly platformId: number;
  readonly isEdge: boolean;
}

export interface NavEdge {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly kind: NavEdgeKind;
  readonly cost: number;
  readonly duration: number;
  /** Мировая координата Y вершины баллистической дуги для центра корпуса преследователя. */
  readonly apexY: number;
}

export interface NavGraph {
  readonly raw: ProcNavGraph;
  readonly nodes: readonly NavNode[];
  readonly edges: readonly NavEdge[];
  readonly adjacency: readonly (readonly number[])[];
  /** 1 = узел строго внутри стен и не пересекает статические платформы. */
  readonly validNodes: Uint8Array;
  /** 1 = баллистическая траектория ребра чиста от стен и статических платформ по всей дуге. */
  readonly validEdges: Uint8Array;
}

export type EdgePenaltyFn = (edge: NavEdge, fromNode: NavNode, toNode: NavNode) => number;

const CLEAR_EPS = 0.05;

/**
 * Вычисляет координату Y на точной баллистической параболе от startY до endY
 * с вершиной apexY <= min(startY, endY) при нормированном времени u in [0, 1].
 * При прыжке вверх вершина смещена ближе к цели, поэтому хищник заходит на целевую
 * платформу строго СВЕРХУ и не врезается боком в её край.
 */
export function evalBallisticY(startY: number, endY: number, apexY: number, u: number): number {
  const topY = Math.min(startY, endY);
  const clampedApex = Math.min(apexY, topY - 4);
  const h0 = Math.max(0.5, startY - clampedApex);
  const h1 = Math.max(0.5, endY - clampedApex);
  const s0 = Math.sqrt(h0);
  const s1 = Math.sqrt(h1);
  const b = -2 * (h0 + s0 * s1);
  const c = (s0 + s1) * (s0 + s1);
  return startY + b * u + c * u * u;
}

function isBoxInsideMineAndClearStatic(
  cx: number,
  cy: number,
  radius: number,
  level: LevelData,
  solids: readonly SolidBlock[],
  ignoreSolidIndex = -1,
): boolean {
  const minX = MINE_WALL_THICKNESS + radius - CLEAR_EPS;
  const maxX = level.width - MINE_WALL_THICKNESS - radius + CLEAR_EPS;
  const minY = MINE_WALL_THICKNESS + radius - CLEAR_EPS;
  const maxY = level.height - MINE_WALL_THICKNESS - radius + CLEAR_EPS;
  if (cx < minX || cx > maxX || cy < minY || cy > maxY) return false;

  const r = radius - CLEAR_EPS;
  for (let i = 0; i < solids.length; i++) {
    if (i === ignoreSolidIndex) continue;
    const b = solids[i];
    if (b.kind === SOLID_BARRICADE) continue;
    if (cx + r > b.x && cx - r < b.x + b.w && cy + r > b.y && cy - r < b.y + b.h) {
      return false;
    }
  }
  return true;
}

function isArcClearStatic(
  a: NavNode,
  b: NavNode,
  apexY: number,
  kind: NavEdgeKind,
  level: LevelData,
  solidIndexByPlatform: readonly number[],
): boolean {
  const samples = kind === 'walk' ? 6 : 16;
  const checkRadius = STALKER_RADIUS - 0.5;
  const fromSolid = solidIndexByPlatform[a.platformId] ?? -1;
  const toSolid = solidIndexByPlatform[b.platformId] ?? -1;

  for (let s = 1; s < samples; s++) {
    const u = s / samples;
    const px = a.x + (b.x - a.x) * u;
    const py = kind === 'walk' ? a.y + (b.y - a.y) * u : evalBallisticY(a.y, b.y, apexY, u);

    // Игнорируем только стартовую платформу в самый момент отрыва (s=1)
    // и целевую платформу в самый момент касания (s=samples-1), а не по всей дуге!
    const ignoreIdx =
      kind === 'walk' ? fromSolid : s === 1 ? fromSolid : s === samples - 1 ? toSolid : -1;

    if (!isBoxInsideMineAndClearStatic(px, py, checkRadius, level, level.solids, ignoreIdx)) {
      return false;
    }
  }
  return true;
}

/**
 * Подбирает безопасную вершину дуги apexY для прыжка/падения с достаточным запасом над целевой платформой.
 * Возвращает валидный apexY или NaN, если чистой дуги без столкновений не существует.
 */
function resolveSafeArcApex(
  a: NavNode,
  b: NavNode,
  rawApexY: number,
  kind: NavEdgeKind,
  level: LevelData,
  solidIndexByPlatform: readonly number[],
): number {
  if (kind === 'walk') {
    return isArcClearStatic(a, b, a.y, 'walk', level, solidIndexByPlatform) ? a.y : Number.NaN;
  }

  const topY = Math.min(a.y, b.y);
  const candidates: number[] =
    kind === 'fall'
      ? [topY - 22, topY - 34, topY - 14]
      : [Math.min(rawApexY, topY - 38), topY - 52, topY - 26, topY - 68];

  for (let i = 0; i < candidates.length; i++) {
    const apex = Math.fround(candidates[i]);
    if (apex < MINE_WALL_THICKNESS + STALKER_RADIUS + 2) continue;
    if (isArcClearStatic(a, b, apex, kind, level, solidIndexByPlatform)) {
      return apex;
    }
  }
  return Number.NaN;
}

/**
 * Строит связный граф платформ шахты через buildNavGraph из @playnewgame/proc-kit/nav2d
 * и отфильтровывает узлы/дуги, задевающие боковые стены или перекрытия.
 */
export function buildMineNavGraph(level: LevelData): NavGraph {
  const platforms: NavPlatform[] = [];
  const solidIndexByPlatform: number[] = [];
  for (let i = 0; i < level.solids.length; i++) {
    const b = level.solids[i];
    // Исключаем сжигаемые баррикады, потолок и внешние стены (y < 60), чтобы не ставить узлы на крышу шахты
    if (b.kind === SOLID_BARRICADE || b.y < 60) continue;
    platforms.push({ x: b.x, y: b.y, w: b.w, h: b.h });
    solidIndexByPlatform.push(i);
  }

  const raw = buildNavGraph(platforms, {
    maxSpeed: 285,
    jumpSpeed: 760,
    gravity: STALKER_GRAVITY,
    agentWidth: STALKER_RADIUS * 2,
    agentHeight: STALKER_RADIUS * 2,
    nodeSpacing: 110,
    maxFallHeight: 280,
    maxJumpDist: 360,
  });

  const nodes: NavNode[] = raw.nodes.map((n: ProcNavNode) => ({
    id: n.id,
    x: Math.fround(n.x),
    y: Math.fround(n.y - STALKER_RADIUS),
    platformId: n.platformIndex,
    isEdge: n.edgeSide !== 0,
  }));

  const validNodes = new Uint8Array(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    validNodes[i] = isBoxInsideMineAndClearStatic(n.x, n.y, STALKER_RADIUS, level, level.solids)
      ? 1
      : 0;
  }

  const edges: NavEdge[] = [];
  const validEdges = new Uint8Array(raw.edges.length);
  const adjacency: number[][] = Array.from({ length: nodes.length }, () => []);

  for (let i = 0; i < raw.edges.length; i++) {
    const e: ProcNavEdge = raw.edges[i];
    const fromNode = nodes[e.from];
    const toNode = nodes[e.to];
    const rawApex = e.apexY - STALKER_RADIUS;

    let chosenApex = Math.fround(rawApex);
    if (validNodes[e.from] && validNodes[e.to]) {
      const safeApex = resolveSafeArcApex(
        fromNode,
        toNode,
        rawApex,
        e.type,
        level,
        solidIndexByPlatform,
      );
      if (!Number.isNaN(safeApex)) {
        chosenApex = safeApex;
        validEdges[i] = 1;
        adjacency[e.from].push(i);
      }
    }

    // Длительность прыжка согласована с физическим временем параболы
    let dur = Math.max(0.12, e.duration);
    if (e.type !== 'walk' && validEdges[i]) {
      const h0 = Math.max(4, fromNode.y - chosenApex);
      const h1 = Math.max(4, toNode.y - chosenApex);
      const tPhys = Math.sqrt((2 * h0) / STALKER_GRAVITY) + Math.sqrt((2 * h1) / STALKER_GRAVITY);
      const tHoriz = Math.abs(toNode.x - fromNode.x) / 270;
      dur = Math.max(0.24, Math.min(0.95, Math.max(tPhys, tHoriz)));
    }

    edges.push({
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.type,
      cost: Math.fround(e.cost),
      duration: Math.fround(dur),
      apexY: chosenApex,
    });
  }

  return {
    raw,
    nodes,
    edges,
    adjacency,
    validNodes,
    validEdges,
  };
}

/**
 * Находит ближайший валидный узел графа к мировой точке центра корпуса (x, y).
 * Если preferSameElevation = true, сначала ищет узел на той же высоте (|dy| <= 14 px),
 * чтобы стоящий на платформе хищник не «привязывался» к узлу другого яруса.
 */
export function findNearestNavNode(
  graph: NavGraph,
  x: number,
  y: number,
  preferSameElevation = false,
): number {
  let bestSame = -1;
  let bestSameSq = Infinity;
  let bestAny = -1;
  let bestAnySq = Infinity;

  for (let i = 0; i < graph.nodes.length; i++) {
    if (!graph.validNodes[i]) continue;
    const n = graph.nodes[i];
    const dx = n.x - x;
    const dy = n.y - y;
    const dSq = dx * dx + dy * dy;
    if (preferSameElevation && Math.abs(dy) <= 14 && dSq < bestSameSq) {
      bestSameSq = dSq;
      bestSame = n.id;
    }
    if (dSq < bestAnySq) {
      bestAnySq = dSq;
      bestAny = n.id;
    }
  }
  if (preferSameElevation && bestSame >= 0) return bestSame;
  return bestAny >= 0 ? bestAny : 0;
}

/**
 * Находит самое дешёвое валидное ребро между двумя узлами (или -1).
 */
export function findEdgeBetween(graph: NavGraph, fromId: number, toId: number): number {
  const adj = graph.adjacency[fromId];
  if (!adj) return -1;
  let best = -1;
  let bestCost = Infinity;
  for (let i = 0; i < adj.length; i++) {
    const eid = adj[i];
    if (!graph.validEdges[eid]) continue;
    const e = graph.edges[eid];
    if (e.to === toId && e.cost < bestCost) {
      bestCost = e.cost;
      best = e.id;
    }
  }
  return best;
}

/**
 * Детерминированный A* поверх @playnewgame/proc-kit/nav2d с отбраковкой невалидных рёбер
 * и динамическими штрафами (фланги / свет / активные баррикады / временно избегаемое ребро).
 */
export function findNavPath(
  graph: NavGraph,
  startId: number,
  goalId: number,
  penaltyFn?: EdgePenaltyFn,
): number[] {
  const res = findPath(graph.raw, startId, goalId, {
    edgePenalty: (e) => {
      if (!graph.validEdges[e.id]) return Infinity;
      return penaltyFn ? penaltyFn(graph.edges[e.id], graph.nodes[e.from], graph.nodes[e.to]) : 0;
    },
  });
  return res.found ? [...res.nodeIds] : [];
}

/**
 * Экспортирует видимые валидные рёбра графа (через getNavDebugSegments из proc-kit/nav2d)
 * и активные маршруты преследователей в экранных координатах [x0, y0, x1, y1, ...].
 */
export function buildNavDebugOverlay(
  graph: NavGraph,
  cameraX: number,
  cameraY: number,
  viewW: number,
  viewH: number,
  activeRoutes: readonly { path: Int16Array; pathLen: number; pathIdx: number }[],
): Float32Array {
  const margin = 80;
  const visibleEdgeIds: number[] = [];

  for (let i = 0; i < graph.edges.length; i++) {
    if (!graph.validEdges[i]) continue;
    const e = graph.edges[i];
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
    visibleEdgeIds.push(e.id);
  }

  // Добавляем активные рёбра маршрутов преследователей поверх графа
  for (let r = 0; r < activeRoutes.length; r++) {
    const route = activeRoutes[r];
    for (let k = Math.max(0, route.pathIdx); k < route.pathLen - 1; k++) {
      const eid = findEdgeBetween(graph, route.path[k], route.path[k + 1]);
      if (eid >= 0) visibleEdgeIds.push(eid);
    }
  }

  return getNavDebugSegments(graph.raw, {
    edgeIds: visibleEdgeIds,
    arcSubdivisions: 4,
    offsetX: cameraX,
    offsetY: cameraY + STALKER_RADIUS,
  });
}
