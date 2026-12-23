import { describe, expect, it } from 'vitest';
import {
  OUTCOME_PLAYING,
  OUTCOME_WON,
  SOLID_BARRICADE,
  SOLID_BEAM,
  SOLID_STONE,
  STALKER_JUMP,
  type LamplightRenderFrame,
} from '../render-types';
import { EntityBatch, buildHudEntities, buildWorldEntities } from './entities';
import { createLamplightRenderer, packVisibleSolids } from './index';
import { ENTITY_FRAG, ENTITY_VERT, FULLSCREEN_VERT, MAX_SOLIDS, SDF_SCENE_FRAG } from './shaders';

function makeSampleFrame(): LamplightRenderFrame {
  return {
    width: 960,
    height: 540,
    worldWidth: 1440,
    worldHeight: 1800,
    cameraX: 240,
    cameraY: 820,
    tick: 180,
    alpha: 0.25,
    outcome: OUTCOME_PLAYING,
    solids: [
      { x: 260, y: 1124, w: 340, h: 30, kind: SOLID_STONE, intact: 1 },
      { x: 610, y: 916, w: 170, h: 18, kind: SOLID_BEAM, intact: 1 },
      { x: 1148, y: 1020, w: 22, h: 84, kind: SOLID_BARRICADE, intact: 0.02 }, // destroyed -> culled
      { x: 0, y: 0, w: 40, h: 40, kind: SOLID_STONE, intact: 1 }, // far offscreen -> culled
    ],
    hero: {
      x: 735,
      y: 1005,
      vx: 245,
      vy: -95,
      halfW: 11,
      halfH: 21,
      facing: 1,
      onGround: false,
      wallSlide: 0,
      runPhase: 0.35,
      lanternX: 726,
      lanternY: 1001,
      lanternAngle: 2.61,
      lanternHalfCone: 0.22,
      lanternRange: 460,
      oil: 0.84,
      flicker: 0.95,
    },
    stalkers: [
      {
        x: 598,
        y: 1068,
        vx: 205,
        vy: -130,
        radius: 16,
        facing: 1,
        mode: STALKER_JUMP,
        blindness: 0.24,
        eyeX: 605,
        eyeY: 1064,
        tailPoints: new Float32Array([590, 1070, 580, 1074, 570, 1079, 560, 1084]),
        limbPoints: new Float32Array([614, 1060, 610, 1080, 584, 1078, 580, 1085]),
      },
    ],
    flasks: [{ x: 920, y: 1076, collected: false, bobPhase: 0.5 }],
    beacon: { x: 720, y: 197, radius: 38, lit: 0 },
  };
}

describe('lamplight-pursuit WebGL2 SDF renderer', () => {
  it('uses valid GLSL ES 3.00 headers in all shaders', () => {
    for (const src of [FULLSCREEN_VERT, SDF_SCENE_FRAG, ENTITY_VERT, ENTITY_FRAG]) {
      expect(src.startsWith('#version 300 es\n')).toBe(true);
    }
  });

  it('culls offscreen solids and destroyed barricades when packing SDF uniforms', () => {
    const frame = makeSampleFrame();
    const boxes = new Float32Array(MAX_SOLIDS * 4);
    const meta = new Float32Array(MAX_SOLIDS * 2);

    const count = packVisibleSolids(
      frame.solids,
      frame.cameraX,
      frame.cameraY,
      frame.width,
      frame.height,
      200,
      boxes,
      meta,
    );
    expect(count).toBe(2);
    // First solid: x=260, w=340 -> cx=430, hw=170; y=1124, h=30 -> cy=1139, hh=15
    expect(boxes[0]).toBe(430);
    expect(boxes[1]).toBe(1139);
    expect(boxes[2]).toBe(170);
    expect(boxes[3]).toBe(15);
    expect(meta[0]).toBe(SOLID_STONE);
    expect(meta[2]).toBe(SOLID_BEAM);
  });

  it('builds finite world and HUD entity vertex batches without NaN', () => {
    const frame = makeSampleFrame();
    const world = new EntityBatch();
    const hud = new EntityBatch();

    buildWorldEntities(world, frame);
    buildHudEntities(hud, frame);
    expect(world.vertexCount).toBeGreaterThan(60);
    expect(world.vertexCount % 3).toBe(0);
    expect(hud.vertexCount).toBeGreaterThan(12);

    let bad = 0;
    for (let i = 0; i < world.vertexCount * 9; i++) {
      if (!Number.isFinite(world.data[i])) bad++;
    }
    expect(bad).toBe(0);

    // Outcome banner adds HUD geometry
    const wonHud = new EntityBatch();
    buildHudEntities(wonHud, { ...frame, outcome: OUTCOME_WON });
    expect(wonHud.vertexCount).toBeGreaterThan(hud.vertexCount);
  });

  it('initializes, renders two passes, and cleanly destroys WebGL2 resources', () => {
    let drawCalls = 0;
    let deletedTextures = 0;
    const noop = () => undefined;
    const gl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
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
      deleteProgram: noop,
      createVertexArray: () => ({}),
      bindVertexArray: noop,
      deleteVertexArray: noop,
      createBuffer: () => ({}),
      bindBuffer: noop,
      bufferData: noop,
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
      uniform2fv: noop,
      uniform4f: noop,
      uniform4fv: noop,
      viewport: noop,
      enable: noop,
      disable: noop,
      blendFunc: noop,
      drawArrays: () => {
        drawCalls++;
      },
    };
    const canvas = {
      getContext: () => gl,
    } as unknown as HTMLCanvasElement;

    const renderer = createLamplightRenderer();
    renderer.init(canvas);
    renderer.render(makeSampleFrame());
    expect(drawCalls).toBe(3); // Pass 1 SDF + Pass 2 World + Pass 2 HUD
    renderer.destroy?.();
    expect(deletedTextures).toBe(3);
  });
});
