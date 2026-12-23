import { describe, expect, it } from 'vitest';
import { mat4, mat4Identity } from '@playnewgame/proc-kit/math3d';
import type { MeshData, MeshId, SolarRenderFrame } from '../types';
import { createSolarRenderer } from './index';
import {
  FULLSCREEN_VERT,
  MESH_FRAG,
  MESH_VERT,
  OUTLINE_FRAG,
  SHADOW_FRAG,
  SHADOW_VERT,
  SKY_FRAG,
  WATER_FRAG,
  WATER_VERT,
} from './shaders';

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

function makeTriMesh(): MeshData {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function makeAllMeshes(): Record<MeshId, MeshData> {
  const out = {} as Record<MeshId, MeshData>;
  for (const id of ALL_MESH_IDS) out[id] = makeTriMesh();
  return out;
}

function makeSampleFrame(): SolarRenderFrame {
  return {
    camera: {
      eye: [9.5, 7.8, 12.2],
      target: [0, 3.6, 0.4],
      up: [0, 1, 0],
      fovY: 0.7,
      near: 0.2,
      far: 120,
    },
    instances: [
      { mesh: 'pier', model: mat4Identity(mat4()), material: 'concrete' },
      { mesh: 'ball', model: mat4Identity(mat4()), material: 'brass', highlight: 0.4 },
      {
        mesh: 'block',
        model: mat4Identity(mat4()),
        material: 'panActive',
        highlight: 0.9,
        opacity: 0.38,
        castShadow: false,
      },
    ],
    trails: [{ pos: [3.2, 6.2, 0], vel: [0, -4.5, 0], scale: 0.85, intensity: 0.6 }],
    splashes: [{ x: 1.8, z: -0.9, radius: 1.2, alpha: 0.7 }],
    wavePhase: 1.4,
    cantileverRoll: -0.18,
    cantileverPitch: 0.04,
    winGlow: 0.2,
    sunDir: [0.548, 0.777, 0.309],
  };
}

describe('solar-cantilever WebGL2 3D renderer', () => {
  it('uses valid GLSL ES 3.00 headers in all shaders', () => {
    const shaders = [
      FULLSCREEN_VERT,
      SHADOW_VERT,
      SHADOW_FRAG,
      SKY_FRAG,
      WATER_VERT,
      WATER_FRAG,
      MESH_VERT,
      MESH_FRAG,
      OUTLINE_FRAG,
    ];
    for (const src of shaders) {
      expect(src.startsWith('#version 300 es\n')).toBe(true);
    }
  });

  it('runs shadow, MRT, translucent/trail, and Sobel passes and cleans up GPU resources', () => {
    let drawElementsCalls = 0;
    let drawArraysCalls = 0;
    let deletedTextures = 0;
    let deletedFbos = 0;
    let deletedPrograms = 0;
    let drawBuffersCalls = 0;
    const noop = () => undefined;

    const gl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      ELEMENT_ARRAY_BUFFER: 0x8893,
      STATIC_DRAW: 0x88e4,
      FLOAT: 0x1406,
      UNSIGNED_BYTE: 0x1401,
      UNSIGNED_SHORT: 0x1403,
      UNSIGNED_INT: 0x1405,
      TRIANGLES: 0x0004,
      DEPTH_TEST: 0x0b71,
      CULL_FACE: 0x0b44,
      BACK: 0x0405,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      POLYGON_OFFSET_FILL: 0x8037,
      DEPTH_BUFFER_BIT: 0x0100,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      NEAREST: 0x2600,
      LINEAR: 0x2601,
      LINEAR_MIPMAP_LINEAR: 0x2703,
      REPEAT: 0x2901,
      CLAMP_TO_EDGE: 0x812f,
      RGBA: 0x1908,
      RGBA8: 0x8058,
      DEPTH_COMPONENT: 0x1902,
      DEPTH_COMPONENT24: 0x81a6,
      FRAMEBUFFER: 0x8d40,
      COLOR_ATTACHMENT0: 0x8ce0,
      COLOR_ATTACHMENT1: 0x8ce1,
      DEPTH_ATTACHMENT: 0x8d00,
      NONE: 0,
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
      bufferData: noop,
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
      createFramebuffer: () => ({}),
      bindFramebuffer: noop,
      framebufferTexture2D: noop,
      deleteFramebuffer: () => {
        deletedFbos++;
      },
      drawBuffers: () => {
        drawBuffersCalls++;
      },
      readBuffer: noop,
      activeTexture: noop,
      useProgram: noop,
      getUniformLocation: () => ({}),
      uniform1i: noop,
      uniform1f: noop,
      uniform2f: noop,
      uniform3f: noop,
      uniform4fv: noop,
      uniformMatrix3fv: noop,
      uniformMatrix4fv: noop,
      viewport: noop,
      enable: noop,
      disable: noop,
      cullFace: noop,
      depthMask: noop,
      blendFunc: noop,
      polygonOffset: noop,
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

    const renderer = createSolarRenderer();
    renderer.init(canvas, makeAllMeshes());
    renderer.updateMeshes?.({ cantileverConcrete: makeTriMesh() });
    renderer.render(makeSampleFrame());

    // drawArrays: sky (1) + water (1) + Sobel outline (1) = 3
    expect(drawArraysCalls).toBe(3);
    // drawElements: shadow pass (2 opaque) + MRT opaque (2) + trail (1) + translucent ghost (1) = 6
    expect(drawElementsCalls).toBe(6);
    expect(drawBuffersCalls).toBeGreaterThanOrEqual(4);

    renderer.dispose?.();
    // concreteTex + shadowDepthTex + colorTex + normalTex + depthTex = 5
    expect(deletedTextures).toBe(5);
    expect(deletedFbos).toBe(2);
    expect(deletedPrograms).toBe(5);
  });
});
