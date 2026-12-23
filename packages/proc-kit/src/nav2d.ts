/**
 * Компактная система 2D-навигации для платформеров (Y-вниз, мировые пиксели):
 * граф платформ, рёбра walk/fall/jump с проверкой коллизий, детерминированный A* и debug-сегменты.
 */

export interface NavPlatform {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NavAgentConfig {
  maxSpeed: number;
  jumpSpeed: number;
  gravity: number;
  agentWidth: number;
  agentHeight: number;
  nodeSpacing?: number;
  maxFallHeight?: number;
  maxJumpDist?: number;
}

export type NavEdgeType = 'walk' | 'jump' | 'fall';

export interface NavNode {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly platformIndex: number;
  readonly edgeSide: -1 | 0 | 1 | 2;
}

export interface NavEdge {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly type: NavEdgeType;
  readonly vx: number;
  readonly vy: number;
  readonly duration: number;
  readonly cost: number;
  readonly apexY: number;
}

export interface NavGraph {
  readonly nodes: readonly NavNode[];
  readonly edges: readonly NavEdge[];
  readonly adjacency: readonly (readonly number[])[];
}

export interface NavPathOptions {
  nodePenalty?: (node: NavNode) => number;
  edgePenalty?: (edge: NavEdge, from: NavNode, to: NavNode) => number;
  maxIterations?: number;
}

export interface NavPathResult {
  readonly nodeIds: readonly number[];
  readonly edges: readonly NavEdge[];
  readonly totalCost: number;
  readonly found: boolean;
}

export interface NavDebugOptions {
  edgeIds?: readonly number[];
  arcSubdivisions?: number;
  offsetX?: number;
  offsetY?: number;
}

const { max, min, abs, sqrt, hypot } = Math;

export function buildNavGraph(platforms: readonly NavPlatform[], config: NavAgentConfig): NavGraph {
  const maxSpd = max(1, config.maxSpeed),
    jmpSpd = max(1, config.jumpSpeed),
    g = max(1, config.gravity),
    aw = max(2, config.agentWidth),
    hw = aw * 0.4,
    ch = max(2, config.agentHeight) * 0.85,
    spacing = max(16, config.nodeSpacing ?? 96),
    maxFallHeight = config.maxFallHeight ?? Infinity,
    maxJumpH = (jmpSpd * jmpSpd) / (2 * g),
    maxJumpDist = config.maxJumpDist ?? ((2 * jmpSpd) / g) * maxSpd * 1.35;

  const blocked = (cx: number, fy: number, w: number, ignore = -1): boolean => {
    for (let i = 0; i < platforms.length; i++) {
      if (i === ignore) continue;
      const p = platforms[i];
      if (cx + w > p.x && cx - w < p.x + p.w && fy - 2 > p.y && fy - ch < p.y + p.h) return true;
    }
    return false;
  };

  const arcClear = (x0: number, y0: number, vx: number, vy: number, dur: number): boolean => {
    for (let s = 1; s < 6; s++) {
      const t = (dur * s) / 6;
      if (blocked(x0 + vx * t, y0 + vy * t + 0.5 * g * t * t, hw * 0.75)) return false;
    }
    return true;
  };

  const nodes: NavNode[] = [],
    edges: NavEdge[] = [],
    adj: number[][] = [];

  const addEdge = (
    from: number,
    to: number,
    type: NavEdgeType,
    vx: number,
    vy: number,
    duration: number,
    cost: number,
    apexY: number,
  ): void => {
    const id = edges.length;
    edges.push({ id, from, to, type, vx, vy, duration, cost, apexY });
    adj[from].push(id);
  };

  for (let pi = 0; pi < platforms.length; pi++) {
    const p = platforms[pi];
    if (p.w < aw * 0.5 || p.h <= 0) continue;
    const m = min(p.w * 0.5, max(4, aw * 0.45)),
      lx = p.x + m,
      rx = p.x + p.w - m,
      segs = rx - lx < 2 ? 0 : max(1, Math.ceil((rx - lx) / spacing));
    let prev = -1;
    for (let k = 0; k <= segs; k++) {
      const nx = segs ? lx + ((rx - lx) * k) / segs : p.x + p.w * 0.5;
      if (blocked(nx, p.y, hw, pi)) {
        prev = -1;
        continue;
      }
      const id = nodes.length,
        side: -1 | 0 | 1 | 2 = !segs ? 2 : k === 0 ? -1 : k === segs ? 1 : 0;
      nodes.push({ id, x: nx, y: p.y, platformIndex: pi, edgeSide: side });
      adj.push([]);
      if (prev >= 0) {
        const dist = nx - nodes[prev].x;
        if (!blocked((nx + nodes[prev].x) * 0.5, p.y, hw * 0.8, pi)) {
          addEdge(prev, id, 'walk', maxSpd, 0, dist / maxSpd, dist, p.y);
          addEdge(id, prev, 'walk', -maxSpd, 0, dist / maxSpd, dist, p.y);
        }
      }
      prev = id;
    }
  }

  for (const a of nodes) {
    const pa = platforms[a.platformIndex];
    for (const b of nodes) {
      if (a.platformIndex === b.platformIndex) continue;
      const dx = b.x - a.x,
        adx = abs(dx),
        dy = b.y - a.y;
      if (dy > maxFallHeight || -dy > maxJumpH || adx > maxJumpDist) continue;
      if (!a.edgeSide && !b.edgeSide && adx > spacing * 1.5) continue;

      if (dy > 4 && a.edgeSide && (!dx || a.edgeSide === 2 || a.edgeSide * dx > 0)) {
        const dropX = dx >= 0 ? pa.x + pa.w + hw * 0.5 : pa.x - hw * 0.5,
          dropDx = b.x - dropX,
          fallT = sqrt((2 * dy) / g);
        if (
          abs(dropDx) <= maxSpd * fallT &&
          !blocked(dropX, a.y, hw * 0.8) &&
          arcClear(dropX, a.y, dropDx / fallT, 0, fallT)
        ) {
          const t = abs(dropX - a.x) / maxSpd + fallT;
          addEdge(a.id, b.id, 'fall', dx / t, 0, t, hypot(dx, dy) * 1.05, a.y);
          continue;
        }
      }

      const climb = max(0, -dy),
        tMin = adx / maxSpd,
        vJ = min(
          jmpSpd,
          max(sqrt(2 * g * (climb + 18)), tMin > 1e-4 ? 0.5 * g * tMin - dy / tMin : 0),
        ),
        dur = (vJ + sqrt(max(0, vJ * vJ + 2 * g * dy))) / g,
        vx = dur > 1e-4 ? dx / dur : Infinity;
      if (abs(vx) > maxSpd * 1.001 || !arcClear(a.x, a.y, vx, -vJ, dur)) continue;
      addEdge(
        a.id,
        b.id,
        'jump',
        vx,
        -vJ,
        dur,
        hypot(dx, dy) * 1.2 + climb * 0.25,
        a.y - (vJ * vJ) / (2 * g),
      );
    }
  }

  return { nodes, edges, adjacency: adj };
}

export function findNearestNode(graph: NavGraph, x: number, y: number, maxDist = Infinity): number {
  let best = -1,
    bestSq = maxDist * maxDist;
  for (const n of graph.nodes) {
    const dSq = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
    if (dSq < bestSq) {
      bestSq = dSq;
      best = n.id;
    }
  }
  return best;
}

const EMPTY_PATH: NavPathResult = { nodeIds: [], edges: [], totalCost: Infinity, found: false };

export function findPath(
  graph: NavGraph,
  startNodeId: number,
  goalNodeId: number,
  options?: NavPathOptions,
): NavPathResult {
  const { nodes, edges, adjacency } = graph,
    n = nodes.length;
  if (!nodes[startNodeId] || !nodes[goalNodeId]) return EMPTY_PATH;

  const goal = nodes[goalNodeId],
    hOf = (id: number): number => hypot(nodes[id].x - goal.x, nodes[id].y - goal.y),
    gS = new Float64Array(n).fill(Infinity),
    pE = new Int32Array(n).fill(-1),
    st = new Uint8Array(n),
    open = [startNodeId];
  st[startNodeId] = 1;
  gS[startNodeId] = 0;

  const maxIter = options?.maxIterations ?? n * 4 + 64,
    nPen = options?.nodePenalty,
    ePen = options?.edgePenalty;

  for (let iter = 0; open.length && iter < maxIter; iter++) {
    let bestPos = 0,
      cur = open[0],
      bestF = gS[cur] + hOf(cur);
    for (let i = 1; i < open.length; i++) {
      const id = open[i],
        f = gS[id] + hOf(id);
      if (f < bestF - 1e-9 || (abs(f - bestF) <= 1e-9 && id < cur)) {
        bestPos = i;
        cur = id;
        bestF = f;
      }
    }
    open[bestPos] = open[open.length - 1];
    open.pop();

    if (cur === goalNodeId) {
      const nodeIds: number[] = [],
        pathEdges: NavEdge[] = [];
      for (let p = cur; ;) {
        nodeIds.unshift(p);
        const eid = pE[p];
        if (eid < 0) break;
        const e = edges[eid];
        pathEdges.unshift(e);
        p = e.from;
      }
      return { nodeIds, edges: pathEdges, totalCost: gS[cur], found: true };
    }

    st[cur] = 2;
    const fromN = nodes[cur];
    for (const eid of adjacency[cur]) {
      const e = edges[eid],
        next = e.to;
      if (st[next] === 2) continue;
      const toN = nodes[next],
        extra = (nPen ? max(0, nPen(toN)) : 0) + (ePen ? max(0, ePen(e, fromN, toN)) : 0),
        candG = gS[cur] + e.cost + extra;
      if (candG < gS[next] - 1e-9) {
        pE[next] = eid;
        gS[next] = candG;
        if (!st[next]) {
          st[next] = 1;
          open.push(next);
        }
      }
    }
  }
  return EMPTY_PATH;
}

export function getNavDebugSegments(graph: NavGraph, options?: NavDebugOptions): Float32Array {
  const { nodes, edges } = graph,
    sub = max(1, min(16, (options?.arcSubdivisions ?? 4) | 0)),
    ox = options?.offsetX ?? 0,
    oy = options?.offsetY ?? 0,
    ids = options?.edgeIds,
    out: number[] = [],
    len = ids ? ids.length : edges.length;

  for (let i = 0; i < len; i++) {
    const e = ids ? edges[ids[i]] : edges[i];
    if (!e || (!ids && e.type === 'walk' && e.from > e.to)) continue;
    const a = nodes[e.from],
      b = nodes[e.to],
      steps = e.type === 'walk' ? 1 : sub,
      vyT = e.vy * e.duration,
      halfGT2 = b.y - a.y - vyT;
    let px = a.x - ox,
      py = a.y - oy;
    for (let k = 1; k <= steps; k++) {
      const u = k / steps,
        nx = a.x + (b.x - a.x) * u - ox,
        ny = a.y + vyT * u + halfGT2 * u * u - oy;
      out.push(px, py, nx, ny);
      px = nx;
      py = ny;
    }
  }
  return new Float32Array(out);
}
