import { describe, expect, it } from 'vitest';
import {
  buildNavGraph,
  findNearestNode,
  findPath,
  getNavDebugSegments,
  type NavAgentConfig,
  type NavPlatform,
} from './nav2d';

const AGENT: NavAgentConfig = {
  maxSpeed: 220,
  jumpSpeed: 520,
  gravity: 1100,
  agentWidth: 24,
  agentHeight: 36,
  nodeSpacing: 90,
};

describe('nav2d — platformer navigation graph & A*', () => {
  it('builds walk, jump, and fall edges across gaps and tiers while respecting ceilings/walls', () => {
    const platforms: NavPlatform[] = [
      // 0: lower-left platform
      { x: 0, y: 400, w: 200, h: 24 },
      // 1: lower-right across a 110px gap
      { x: 310, y: 400, w: 220, h: 24 },
      // 2: upper-center tier reachable by jump from platform 0 or 1
      { x: 180, y: 310, w: 180, h: 20 },
      // 3: deep pit platform reachable by fall from platform 1
      { x: 560, y: 540, w: 180, h: 24 },
      // 4: unreachable sky platform (too high for jumpSpeed=520, gravity=1100 -> maxJumpH ≈ 123px)
      { x: 180, y: 80, w: 140, h: 20 },
    ];

    const graph = buildNavGraph(platforms, AGENT);
    expect(graph.nodes.length).toBeGreaterThan(8);

    const hasWalk = graph.edges.some((e) => e.type === 'walk');
    const hasJump = graph.edges.some((e) => e.type === 'jump');
    const hasFall = graph.edges.some((e) => e.type === 'fall');
    expect(hasWalk).toBe(true);
    expect(hasJump).toBe(true);
    expect(hasFall).toBe(true);

    // Path from lower-left (0) to lower-right (1) across gap
    const start = findNearestNode(graph, 20, 400);
    const goalRight = findNearestNode(graph, 500, 400);
    const gapPath = findPath(graph, start, goalRight);
    expect(gapPath.found).toBe(true);
    expect(gapPath.nodeIds[0]).toBe(start);
    expect(gapPath.nodeIds[gapPath.nodeIds.length - 1]).toBe(goalRight);
    expect(gapPath.edges.some((e) => e.type === 'jump')).toBe(true);

    // Path from upper-center (2) down to deep pit (3)
    const upper = findNearestNode(graph, 270, 310);
    const pit = findNearestNode(graph, 650, 540);
    const dropPath = findPath(graph, upper, pit);
    expect(dropPath.found).toBe(true);
    expect(dropPath.edges.some((e) => e.type === 'fall' || e.type === 'jump')).toBe(true);

    // Unreachable sky platform returns found = false
    const sky = findNearestNode(graph, 250, 80);
    const noPath = findPath(graph, start, sky);
    expect(noPath.found).toBe(false);
    expect(noPath.nodeIds).toEqual([]);
  });

  it('blocks jumps obstructed by a solid vertical wall', () => {
    const platforms: NavPlatform[] = [
      { x: 0, y: 300, w: 140, h: 20 },
      { x: 220, y: 300, w: 140, h: 20 },
      // Tall wall completely sealing the gap between 140 and 220
      { x: 170, y: 40, w: 24, h: 320 },
    ];

    const graph = buildNavGraph(platforms, AGENT);
    const left = findNearestNode(graph, 60, 300);
    const right = findNearestNode(graph, 300, 300);
    const res = findPath(graph, left, right);
    expect(res.found).toBe(false);
  });

  it('supports deterministic tie-breaking and dynamic penalties for flanking / light avoidance', () => {
    // Symmetric diamond: start -> upper route OR lower route -> goal
    const platforms: NavPlatform[] = [
      { x: 0, y: 300, w: 120, h: 20 },
      { x: 160, y: 240, w: 120, h: 20 }, // upper branch (y=240)
      { x: 160, y: 360, w: 120, h: 20 }, // lower branch (y=360)
      { x: 320, y: 300, w: 120, h: 20 },
    ];
    const graph = buildNavGraph(platforms, AGENT);
    const start = findNearestNode(graph, 40, 300);
    const goal = findNearestNode(graph, 400, 300);

    const p1 = findPath(graph, start, goal);
    const p2 = findPath(graph, start, goal);
    expect(p1.found).toBe(true);
    expect(p1.nodeIds).toEqual(p2.nodeIds);
    expect(p1.totalCost).toBe(p2.totalCost);

    // Heavily penalize the upper branch -> A* must detour via the lower branch
    const lowerOnly = findPath(graph, start, goal, {
      nodePenalty: (node) => (node.y < 260 ? 5000 : 0),
    });
    expect(lowerOnly.found).toBe(true);
    expect(lowerOnly.nodeIds.every((id) => graph.nodes[id].y >= 260)).toBe(true);
    expect(lowerOnly.nodeIds.some((id) => graph.nodes[id].y > 320)).toBe(true);

    // Heavily penalize the lower branch -> A* must take the upper branch
    const upperOnly = findPath(graph, start, goal, {
      nodePenalty: (node) => (node.y > 320 ? 5000 : 0),
    });
    expect(upperOnly.found).toBe(true);
    expect(upperOnly.nodeIds.some((id) => graph.nodes[id].y < 260)).toBe(true);
  });

  it('exports valid parabolic debug segments for full graph and selected path', () => {
    const platforms: NavPlatform[] = [
      { x: 0, y: 300, w: 160, h: 20 },
      { x: 240, y: 260, w: 160, h: 20 },
    ];
    const graph = buildNavGraph(platforms, AGENT);
    const allSegs = getNavDebugSegments(graph, { arcSubdivisions: 4 });
    expect(allSegs.length).toBeGreaterThan(0);
    expect(allSegs.length % 4).toBe(0);
    for (let i = 0; i < allSegs.length; i++) {
      expect(Number.isFinite(allSegs[i])).toBe(true);
    }

    const start = findNearestNode(graph, 40, 300);
    const goal = findNearestNode(graph, 360, 260);
    const path = findPath(graph, start, goal);
    expect(path.found).toBe(true);

    const pathSegs = getNavDebugSegments(graph, {
      edgeIds: path.edges.map((e) => e.id),
      arcSubdivisions: 4,
      offsetX: 10,
      offsetY: 20,
    });
    expect(pathSegs.length).toBeGreaterThanOrEqual(path.edges.length * 4);
    expect(pathSegs.length % 4).toBe(0);
  });
});
