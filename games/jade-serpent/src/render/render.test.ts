import { describe, expect, it } from 'vitest';
import {
  JADE_PLAYING,
  ORB_SPECIAL_BOMB,
  ORB_SPECIAL_NONE,
  ORB_SPECIAL_SLOW,
  type JadeRenderFrame,
} from '../render-types';
import {
  BALL_STRIDE_FLOATS,
  BallBatch,
  SHAPE_STRIDE_FLOATS,
  ShapeBatch,
  TRACK_STRIDE_FLOATS,
  buildJadeFrameBatches,
  buildTrackMesh,
} from './geometry';
import { createJadeRenderer } from './index';
import {
  BALL_FRAG,
  BALL_VERT,
  BG_FRAG,
  FULLSCREEN_VERT,
  SHAPE_FRAG,
  SHAPE_VERT,
  TRACK_FRAG,
  TRACK_VERT,
} from './shaders';

function makeSampleFrame(): JadeRenderFrame {
  const trackPoints = new Float32Array([120, 120, 320, 140, 560, 180, 760, 320, 720, 440]);
  return {
    width: 960,
    height: 540,
    tick: 120,
    alpha: 0.5,
    levelIndex: 0,
    levelCount: 12,
    levelName: 'Temple Spiral',
    colorCount: 4,
    progress: 0.42,
    score: 2450,
    combo: 3,
    comboTimer: 0.8,
    slowTimer: 0.4,
    reverseTimer: 0.0,
    outcome: JADE_PLAYING,
    isTouch: false,
    trackPoints,
    trackLength: 820,
    portalX: 120,
    portalY: 120,
    portalAngle: 0.1,
    skullX: 720,
    skullY: 440,
    skullAngle: 1.9,
    skullDanger: 0.35,
    shooter: {
      x: 480,
      y: 280,
      angle: -0.7,
      recoil: 0.2,
      currentColor: 0,
      nextColor: 3,
      currentSpecial: ORB_SPECIAL_NONE,
      aimEndX: 600,
      aimEndY: 180,
      swapX: 480,
      swapY: 280,
      swapRadius: 24,
    },
    orbs: [
      {
        x: 240,
        y: 132,
        angle: 0.1,
        rollPhase: 1.2,
        radius: 16,
        color: 0,
        special: ORB_SPECIAL_NONE,
        insertFlash: 0,
      },
      {
        x: 272,
        y: 136,
        angle: 0.1,
        rollPhase: 3.2,
        radius: 16,
        color: 1,
        special: ORB_SPECIAL_SLOW,
        insertFlash: 0.5,
      },
    ],
    shots: [
      {
        x: 520,
        y: 245,
        vx: 420,
        vy: -340,
        radius: 16,
        color: 2,
        special: ORB_SPECIAL_NONE,
      },
    ],
    bursts: [
      {
        x: 340,
        y: 150,
        color: 3,
        special: ORB_SPECIAL_BOMB,
        age: 0.35,
        radius: 54,
        combo: 3,
      },
    ],
  };
}

describe('jade-serpent WebGL2 temple renderer', () => {
  it('uses valid GLSL ES 3.00 headers in all shaders', () => {
    const shaders = [
      FULLSCREEN_VERT,
      BG_FRAG,
      TRACK_VERT,
      TRACK_FRAG,
      BALL_VERT,
      BALL_FRAG,
      SHAPE_VERT,
      SHAPE_FRAG,
    ];
    for (const src of shaders) {
      expect(src.startsWith('#version 300 es\n')).toBe(true);
    }
  });

  it('builds finite track groove ribbon and frame batches without NaN', () => {
    const frame = makeSampleFrame();
    const track = buildTrackMesh(frame.trackPoints, 23);
    expect(track.length).toBe(4 * 6 * TRACK_STRIDE_FLOATS);
    let bad = 0;
    for (let i = 0; i < track.length; i++) if (!Number.isFinite(track[i])) bad++;
    expect(bad).toBe(0);

    const under = new ShapeBatch();
    const balls = new BallBatch();
    const over = new ShapeBatch();
    buildJadeFrameBatches(under, balls, over, frame);

    expect(under.vertexCount).toBeGreaterThan(60);
    // 2 cannon orbs + 2 chain orbs + 1 shot = 5 balls * 6 verts
    expect(balls.vertexCount).toBe(5 * 6);
    expect(over.vertexCount).toBeGreaterThan(60);

    for (let i = 0; i < under.vertexCount * SHAPE_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(under.data[i])) bad++;
    }
    for (let i = 0; i < balls.vertexCount * BALL_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(balls.data[i])) bad++;
    }
    for (let i = 0; i < over.vertexCount * SHAPE_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(over.data[i])) bad++;
    }
    expect(bad).toBe(0);
  });

  it('initializes, renders 5 passes, caches track VBO, and cleanly destroys GPU resources', () => {
    let drawCalls = 0;
    let deletedTextures = 0;
    let deletedPrograms = 0;
    let staticUploads = 0;
    const noop = () => undefined;

    const gl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      STATIC_DRAW: 0x88e4,
      DYNAMIC_DRAW: 0x88e8,
      FLOAT: 0x1406,
      TRIANGLES: 0x0004,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      TEXTURE_2D: 0x0de1,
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
      bufferData: (_target: number, _data: unknown, usage: number) => {
        if (usage === 0x88e4) staticUploads++;
      },
      bufferSubData: noop,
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
      activeTexture: noop,
      useProgram: noop,
      getUniformLocation: () => ({}),
      uniform1i: noop,
      uniform1f: noop,
      uniform2f: noop,
      viewport: noop,
      enable: noop,
      disable: noop,
      blendFunc: noop,
      drawArrays: () => {
        drawCalls++;
      },
    };
    const canvas = { getContext: () => gl } as unknown as HTMLCanvasElement;

    const renderer = createJadeRenderer();
    renderer.init(canvas);
    const frame = makeSampleFrame();
    renderer.render(frame);
    renderer.render(frame);

    // 5 passes per frame * 2 frames = 10 drawArrays; track uploaded statically only once!
    expect(drawCalls).toBe(10);
    expect(staticUploads).toBe(1);

    renderer.destroy?.();
    expect(deletedTextures).toBe(3);
    expect(deletedPrograms).toBe(4);
  });
});
