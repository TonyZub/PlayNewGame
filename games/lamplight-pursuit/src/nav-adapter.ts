/**
 * Адаптер 2D-навигации для Lamplight Pursuit поверх @playnewgame/proc-kit/nav2d.
 * Конвертирует координаты ног (верх платформы в nav2d) <-> центра корпуса преследователя
 * (y_center = y_feet - STALKER_RADIUS), отбраковывает рёбра, пересекающие стены/платформы,
 * и собирает debug-оверлей графа + маршрутов.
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
  /** Мировая координата Y вершины дуги для центра корпуса преследователя. */
  readonly apexY: number;
}

export interface NavGraph {
  readonly raw: ProcNavGraph;
  readonly nodes: readonly NavNode[];
  readonly edges: readonly NavEdge[];
  readonly adjacency: readonly (readonly number[])[];
  /** 1 = узел строго внутри стен и не пересекает статические платформы. */
  readonly validNodes: Uint8Array;
  /** 1 = траектория ребра чиста от стен и статических платформ по всей дуге. */
  readonly validEdges: Uint8Array;
}

export type EdgePenaltyFn = (edge: NavEdge, fromNode: NavNode, toNode: NavNode) => number;

const CLEAR_EPS = 0.05;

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
  const samples = kind === 'walk' ? 6 : 12;
  const lift = kind === 'walk' ? 0 : Math.max(0, Math.min(a.y, b.y) - apexY);
  const checkRadius = STALKER_RADIUS - 1.0;
  const fromSolid = solidIndexByPlatform[a.platformId] ?? -1;
  const toSolid = solidIndexByPlatform[b.platformId] ?? -1;

  for (let s = 1; s < samples; s++) {
    const u = s / samples;
    const px = a.x + (b.x - a.x) * u;
    const py = a.y + (b.y - a.y) * u - 4 * lift * u * (1 - u);
    const ignoreIdx =
      kind === 'walk' ? fromSolid : s <= 2 ? fromSolid : s >= samples - 2 ? toSolid : -1;
    if (!isBoxInsideMineAndClearStatic(px, py, checkRadius, level, level.solids, ignoreIdx)) {
      return false;
    }
  }
  return true;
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

  const edges: NavEdge[] = raw.edges.map((e: ProcNavEdge) => {
    const baseApex = e.apexY - STALKER_RADIUS;
    // Для падений добавляем небольшой вынос вверх (12 px), чтобы хищник чисто сходил с края уступа
    const apexY = e.type === 'fall' ? Math.min(nodes[e.from].y, nodes[e.to].y) - 12 : baseApex;
    return {
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.type,
      cost: Math.fround(e.cost),
      duration: Math.fround(Math.max(0.12, e.duration)),
      apexY: Math.fround(apexY),
    };
  });

  const validEdges = new Uint8Array(edges.length);
  const adjacency: number[][] = Array.from({ length: nodes.length }, () => []);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (!validNodes[e.from] || !validNodes[e.to]) continue;
    if (
      !isArcClearStatic(nodes[e.from], nodes[e.to], e.apexY, e.kind, level, solidIndexByPlatform)
    ) {
      continue;
    }
    validEdges[i] = 1;
    adjacency[e.from].push(i);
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
 */
export function findNearestNavNode(graph: NavGraph, x: number, y: number): number {
  let best = -1;
  let bestSq = Infinity;
  for (let i = 0; i < graph.nodes.length; i++) {
    if (!graph.validNodes[i]) continue;
    const n = graph.nodes[i];
    const dx = n.x - x;
    const dy = n.y - y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestSq) {
      bestSq = dSq;
      best = n.id;
    }
  }
  return best >= 0 ? best : 0;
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
 * и динамическими штрафами (фланги / свет / активные баррикады).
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
