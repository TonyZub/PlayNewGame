/**
 * Адаптер 2D-навигации для Lamplight Pursuit поверх @playnewgame/proc-kit/nav2d.
 * Конвертирует координаты ног (верх платформы в nav2d) <-> центра корпуса преследователя
 * (y_center = y_feet - STALKER_RADIUS) и собирает debug-оверлей графа + маршрутов.
 */

import {
  buildNavGraph,
  findNearestNode,
  findPath,
  getNavDebugSegments,
  type NavEdge as ProcNavEdge,
  type NavGraph as ProcNavGraph,
  type NavNode as ProcNavNode,
  type NavPlatform,
} from '@playnewgame/proc-kit/nav2d';
import { STALKER_GRAVITY, STALKER_RADIUS } from './constants';
import type { LevelData } from './level';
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
}

export type EdgePenaltyFn = (edge: NavEdge, fromNode: NavNode, toNode: NavNode) => number;

/**
 * Строит связный граф платформ шахты через buildNavGraph из @playnewgame/proc-kit/nav2d.
 */
export function buildMineNavGraph(level: LevelData): NavGraph {
  const platforms: NavPlatform[] = [];
  for (let i = 0; i < level.solids.length; i++) {
    const b = level.solids[i];
    // Исключаем сжигаемые баррикады, потолок и внешние стены (y < 60), чтобы не ставить узлы на крышу шахты
    if (b.kind === SOLID_BARRICADE || b.y < 60) continue;
    platforms.push({ x: b.x, y: b.y, w: b.w, h: b.h });
  }

  const raw = buildNavGraph(platforms, {
    maxSpeed: 285,
    jumpSpeed: 760,
    gravity: STALKER_GRAVITY,
    agentWidth: STALKER_RADIUS * 1.8,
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

  const edges: NavEdge[] = raw.edges.map((e: ProcNavEdge) => ({
    id: e.id,
    from: e.from,
    to: e.to,
    kind: e.type,
    cost: Math.fround(e.cost),
    duration: Math.fround(Math.max(0.12, e.duration)),
    apexY: Math.fround(e.apexY - STALKER_RADIUS),
  }));

  return {
    raw,
    nodes,
    edges,
    adjacency: raw.adjacency,
  };
}

/**
 * Находит ближайший узел графа к мировой точке центра корпуса (x, y) через proc-kit/nav2d.
 */
export function findNearestNavNode(graph: NavGraph, x: number, y: number): number {
  const id = findNearestNode(graph.raw, x, y + STALKER_RADIUS);
  return id >= 0 ? id : 0;
}

/**
 * Находит самое дешёвое ребро между двумя узлами (или -1).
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
 * Детерминированный A* поверх @playnewgame/proc-kit/nav2d с динамическими штрафами (фланги / свет).
 */
export function findNavPath(
  graph: NavGraph,
  startId: number,
  goalId: number,
  penaltyFn?: EdgePenaltyFn,
): number[] {
  const res = findPath(
    graph.raw,
    startId,
    goalId,
    penaltyFn
      ? {
          edgePenalty: (e) => penaltyFn(graph.edges[e.id], graph.nodes[e.from], graph.nodes[e.to]),
        }
      : undefined,
  );
  return res.found ? [...res.nodeIds] : [];
}

/**
 * Экспортирует видимые рёбра графа (через getNavDebugSegments из proc-kit/nav2d)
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
