import { describe, expect, it } from 'vitest';
import { mat4, mat4Identity } from '@playnewgame/proc-kit/math3d';
import type { HorizonMeshId, HorizonRenderFrame, MeshData } from '../types';
import {
  FX3D_STRIDE_FLOATS,
  Fx3DBatch,
  HUD_STRIDE_FLOATS,
  HudBatch,
  buildHorizonFx3D,
  buildHorizonHud,
} from './fx-hud';
import { createHorizonRenderer } from './index';
import {
  FULLSCREEN_VERT,
  FX3D_FRAG,
  FX3D_VERT,
  HUD_FRAG,
  HUD_VERT,
  MESH_FRAG,
  MESH_VERT,
  SKY_FRAG,
  TERRAIN_FRAG,
  TERRAIN_VERT,
} from './shaders';

const ALL_MESHES: readonly HorizonMeshId[] = [
  'buggyBody',
  'buggyTrim',
  'buggyLights',
  'wheel',
  'beaconBase',
  'beaconCrystal',
  'arch',
  'rock',
  'crystal',
];

function makeTriMesh(): MeshData {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function makeMeshMap(): Record<HorizonMeshId, MeshData> {
  const out = {} as Record<HorizonMeshId, MeshData>;
  for (const id of ALL_MESHES) out[id] = makeTriMesh();
  return out;
}

function makeSampleFrame(gridVersion = 1): HorizonRenderFrame {
  const id = mat4Identity(mat4());
  return {
    camera: {
      eye: [0, 6.2, 10.5],
      target: [0, 2.0, -8.0],
      up: [0, 1, 0],
      fovY: 0.9,
      near: 0.4,
      far: 260,
    },
    terrain: {
      ...makeTriMesh(),
      gridVersion,
    },
    buggy: {
      pos: [0, 1.5, 0],
      groundY: 1.0,
      yaw: 0,
      bodyModel: id,
      wheelModels: [id, id, id, id],
      speed: 24,
      speedNorm: 0.55,
      braking: false,
      nitroActive: true,
      driftIntensity: 0.6,
      grounded: true,
    },
    beacon: {
      pos: [12, 2, -92],
      baseModel: id,
      crystalModel: id,
      pulse: 0.7,
    },
    landmarks: [
      { mesh: 'arch', model: id, tint: 0.4 },
      { mesh: 'crystal', model: id, tint: 0.8 },
    ],
    trail: [
      { x: 0, y: 1.0, z: 4, yaw: 0, alpha: 0.3, drift: 0.5, nitro: true },
      { x: 0, y: 1.0, z: 2, yaw: 0, alpha: 0.7, drift: 0.6, nitro: true },
    ],
    hud: {
      timeLeft: 42,
      maxTime: 90,
      score: 1250,
      beaconsCollected: 2,
      nitro: 0.75,
      speedKmh: 88,
      compassAngle: 0.25,
      beaconDistance: 92,
      airTime: 0.5,
      bonusFlash: 0.2,
    },
    elapsedTime: 3.2,
    sunDir: [-0.21, 0.24, -0.948],
  };
}

describe('horizon-drift WebGL2 sunset 3D renderer', () => {
  it('uses valid GLSL ES 3.00 headers in all shaders', () => {
    const shaders = [
      FULLSCREEN_VERT,
      SKY_FRAG,
      TERRAIN_VERT,
      TERRAIN_FRAG,
      MESH_VERT,
      MESH_FRAG,
      FX3D_VERT,
      FX3D_FRAG,
      HUD_VERT,
      HUD_FRAG,
    ];
    for (const src of shaders) {
      expect(src.startsWith('#version 300 es\n')).toBe(true);
    }
  });

  it('builds finite 3D FX and 2D HUD batches without NaN', () => {
    const frame = makeSampleFrame();
    const fx = new Fx3DBatch();
    const hud = new HudBatch();
    buildHorizonFx3D(fx, frame);
    buildHorizonHud(hud, frame, 960, 540);

    expect(fx.vertexCount).toBeGreaterThan(30);
    expect(hud.vertexCount).toBeGreaterThan(60);

    let bad = 0;
    for (let i = 0; i < fx.vertexCount * FX3D_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(fx.data[i])) bad++;
    }
    for (let i = 0; i < hud.vertexCount * HUD_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(hud.data[i])) bad++;
    }
    expect(bad).toBe(0);
  });

  it('runs all 5 passes, caches terrain upload by gridVersion, and disposes resources', () => {
    let drawArraysCalls = 0;
    let drawElementsCalls = 0;
    let terrainUploads = 0;
    let deletedTextures = 0;
    let deletedPrograms = 0;
    const noop = () => undefined;

    const gl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      ELEMENT_ARRAY_BUFFER: 0x8893,
      STATIC_DRAW: 0x88e4,
      DYNAMIC_DRAW: 0x88e8,
      FLOAT: 0x1406,
      UNSIGNED_SHORT: 0x1403,
      TRIANGLES: 0x0004,
      DEPTH_TEST: 0x0b71,
      CULL_FACE: 0x0b44,
      BACK: 0x0405,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      DEPTH_BUFFER_BIT: 0x0100,
      TEXTURE0: 0x84c0,
      TEXTURE_2D: 0x0de1,
      FRAMEBUFFER: 0x8d40,
      createShader: () => ({}),
      shaderSource: noop,
      compileShader: noop,
      getShaderParameter: () => true,
      deleteShader: noop,
      createProgram: () => ({}),
      attachShader: noop,
      linkProgram: noop,
      getProgramParameter: () => true,
      deleteProgram: () => {
        deletedPrograms++;
      },
      createVertexArray: () => ({}),
      bindVertexArray: noop,
      deleteVertexArray: noop,
      createBuffer: () => ({}),
      bindBuffer: noop,
      bufferData: (_target: number, data: unknown) => {
        if (data instanceof Float32Array && data.length === 9) terrainUploads++;
      },
      bufferSubData: (_target: number, _off: number, data: unknown) => {
        if (data instanceof Float32Array && data.length === 9) terrainUploads++;
      },
      deleteBuffer: noop,
      enableVertexAttribArray: noop,
      vertexAttribPointer: noop,
      createTexture: () => ({}),
      bindTexture: noop,
      texImage2D: noop,
      texParameteri: noop,
      generateMipmap: noop,
      deleteTexture: () => {
        deletedTextures++;
      },
      bindFramebuffer: noop,
      activeTexture: noop,
      useProgram: noop,
      getUniformLocation: () => ({}),
      uniform1i: noop,
      uniform1f: noop,
      uniform2f: noop,
      uniform3f: noop,
      uniformMatrix3fv: noop,
      uniformMatrix4fv: noop,
      viewport: noop,
      enable: noop,
      disable: noop,
      cullFace: noop,
      depthMask: noop,
      blendFunc: noop,
      clear: noop,
      drawArrays: () => {
        drawArraysCalls++;
      },
      drawElements: () => {
        drawElementsCalls++;
      },
    };
    const canvas = {
      width: 960,
      height: 540,
      getContext: () => gl,
    } as unknown as HTMLCanvasElement;

    const renderer = createHorizonRenderer();
    renderer.init(canvas, makeMeshMap());
    const f1 = makeSampleFrame(1);
    renderer.render(f1);
    renderer.render(f1); // same gridVersion -> zero extra terrain uploads!
    renderer.render(makeSampleFrame(2)); // gridVersion bumped -> 2 bufferSubData calls (pos + nrm)

    // 3 frames * (sky + fx + hud) = 9 drawArrays
    expect(drawArraysCalls).toBe(9);
    // 3 frames * (terrain 1 + landmarks 2 + beacon 2 + buggy 3 + wheels 4 = 12) = 36 drawElements
    expect(drawElementsCalls).toBe(36);
    // Initial 9 meshes (18) + initial terrain (2) + gridVersion=2 subData (2) = 22
    expect(terrainUploads).toBe(22);

    renderer.dispose?.();
    expect(deletedTextures).toBe(1);
    expect(deletedPrograms).toBe(5);
  });
});
