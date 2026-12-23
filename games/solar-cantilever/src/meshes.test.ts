import { describe, expect, it } from 'vitest';
import { LEVELS } from './levels';
import { generateLevelMeshes, validateMeshData } from './meshes';
import type { MeshData, MeshId } from './types';

const ALL_MESH_IDS: readonly MeshId[] = [
  'pier',
  'hinge',
  'cantileverConcrete',
  'cantileverMetal',
  'panBowl',
  'stopperCylinder',
  'stopperPiston',
  'prismBase',
  'prismCrystal',
  'ball',
  'block',
];

function computeSignedVolume(mesh: MeshData): number {
  const { positions: p, indices: idx } = mesh;
  let vol6 = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const ax = p[a],
      ay = p[a + 1],
      az = p[a + 2];
    const bx = p[b],
      by = p[b + 1],
      bz = p[b + 2];
    const cx = p[c],
      cy = p[c + 1],
      cz = p[c + 2];
    vol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return vol6 / 6;
}

describe('procedural 3D meshes (Solar Cantilever)', () => {
  it('generates valid indexed meshes with unit normals for all 5 tower levels', () => {
    expect(LEVELS.length).toBe(5);
    for (const level of LEVELS) {
      const t0 = performance.now();
      const meshes = generateLevelMeshes(level);
      const elapsedMs = performance.now() - t0;

      expect(elapsedMs).toBeLessThan(100);

      let totalVerts = 0;
      let totalTris = 0;
      for (const id of ALL_MESH_IDS) {
        const res = validateMeshData(meshes[id]);
        expect(res.valid, `${level.name}/${id}: ${res.reason ?? ''}`).toBe(true);
        expect(res.vertexCount).toBeGreaterThan(0);
        expect(res.triangleCount).toBeGreaterThan(0);
        totalVerts += res.vertexCount;
        totalTris += res.triangleCount;
      }

      // Компактный бюджет геометрии для стабильных 60 FPS на WebGL2
      expect(totalVerts).toBeLessThan(15000);
      expect(totalTris).toBeGreaterThan(400);
    }
  });

  it('produces outward-facing CCW winding on closed procedural primitives', () => {
    const meshes = generateLevelMeshes(LEVELS[0]);
    for (const id of [
      'hinge',
      'prismCrystal',
      'ball',
      'block',
      'stopperCylinder',
      'stopperPiston',
    ] as const) {
      const vol = computeSignedVolume(meshes[id]);
      expect(vol, `${id} signed volume should be positive (CCW outward)`).toBeGreaterThan(0.01);
    }
  });

  it('carves a real physical and visual bridge gap on the left span of Level 0', () => {
    const level0 = LEVELS[0];
    // Проверяем отсутствие плит в зоне разрыва моста x ∈ (-3.10, -1.85)
    const inGap = level0.deckSegments.some((seg) => seg.minX < -2.5 && seg.maxX > -2.5);
    expect(inGap).toBe(false);
  });
});
