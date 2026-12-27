import { describe, expect, it } from 'vitest';
import { mat4, mat4Identity } from '@playnewgame/proc-kit/math3d';
import type { AetherMeshId, AetherRenderFrame, MeshData } from '../types';
import {
  FX3D_STRIDE_FLOATS,
  Fx3DBatch,
  HUD_STRIDE_FLOATS,
  HudBatch,
  PARTICLE_INST_FLOATS,
  TELEGRAPH_STRIDE_FLOATS,
  TelegraphBatch,
  buildAetherHud,
  buildCombatFx3D,
  buildTelegraphs,
  packParticleInstances,
} from './fx-hud';
import { createAetherRenderer } from './index';
import {
  BLUR_FRAG,
  COMPOSITE_FRAG,
  FLOOR_FRAG,
  FLOOR_VERT,
  FULLSCREEN_VERT,
  FX3D_FRAG,
  FX3D_VERT,
  HUD_FRAG,
  HUD_VERT,
  MESH_FRAG,
  MESH_VERT,
  PARTICLE_FRAG,
  PARTICLE_VERT,
  SHADOW_FRAG,
  SHADOW_VERT,
  TELEGRAPH_FRAG,
  TELEGRAPH_VERT,
} from './shaders';

const ALL_MESHES: readonly AetherMeshId[] = [
  'heroBody',
  'heroBlade',
  'heroShield',
  'enemySkitter',
  'enemySentinel',
  'enemyArcanist',
  'enemyObelisk',
  'enemyReaper',
  'bossWarden',
  'bossColossus',
  'bossArchon',
  'pillar',
  'brazier',
  'anvil',
  'altar',
  'portalArch',
  'portalCore',
  'crystal',
  'orb',
];

function makeTriMesh(): MeshData {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function makeMeshMap(): Record<AetherMeshId, MeshData> {
  const out = {} as Record<AetherMeshId, MeshData>;
  for (const id of ALL_MESHES) out[id] = makeTriMesh();
  return out;
}

function makeSampleFrame(withRelicCards = false): AetherRenderFrame {
  const id = mat4Identity(mat4());
  return {
    camera: {
      eye: [12, 16, 14],
      target: [0, 0.8, 0],
      up: [0, 1, 0],
      fovY: 0.65,
      near: 0.4,
      far: 90,
      shake: 0.15,
    },
    arena: {
      biome: 0,
      room: 0,
      halfW: 11.5,
      halfD: 9.5,
      segments: [
        { x: 0, z: 16, hw: 4.2, hd: 5.0 },
        { x: 0, z: 7, hw: 2.6, hd: 5.5 },
        { x: 0, z: -4, hw: 11.5, hd: 8.5 },
      ],
      runeCenter: [0, -4],
      hazards: [{ x: 4, z: -2, hw: 2, hd: 1.2, kind: 'water' }],
      roomCleared: false,
      transitionFlash: 0,
    },
    sunDir: [0.42, 0.82, 0.39],
    instances: [
      {
        mesh: 'heroBody',
        model: id,
        material: 2,
        color: [0.18, 0.78, 0.88],
        emissive: 0.2,
        hitFlash: 0,
        chill: 0,
        castShadow: true,
      },
      {
        mesh: 'heroBlade',
        model: id,
        material: 5,
        color: [0.28, 0.96, 1.0],
        emissive: 2.2,
        hitFlash: 0,
        chill: 0,
        castShadow: false,
      },
      {
        mesh: 'bossWarden',
        model: id,
        material: 4,
        color: [0.22, 0.84, 0.82],
        emissive: 1.1,
        hitFlash: 0.4,
        chill: 0.3,
        castShadow: true,
      },
    ],
    lights: [
      { x: 0, y: 2.2, z: 0, r: 0.25, g: 0.92, b: 1.0, radius: 9, intensity: 1.4 },
      { x: -6, y: 2.5, z: -4, r: 1.0, g: 0.62, b: 0.2, radius: 11, intensity: 1.6 },
    ],
    telegraphs: [
      {
        kind: 'circle',
        x: 3,
        z: -2,
        angle: 0,
        radius: 2.5,
        width: 0,
        progress: 0.65,
        color: [1, 0.28, 0.18],
      },
      {
        kind: 'line',
        x: -3,
        z: 1,
        angle: 0.4,
        radius: 7,
        width: 1.2,
        progress: 0.4,
        color: [1, 0.45, 0.15],
      },
      {
        kind: 'ring',
        x: 0,
        z: -4,
        angle: 0,
        radius: 4.5,
        width: 2.4,
        progress: 0.8,
        color: [0.9, 0.2, 0.3],
      },
      {
        kind: 'cone',
        x: 2,
        z: 3,
        angle: -0.6,
        radius: 4,
        width: 0.5,
        progress: 0.5,
        color: [1, 0.3, 0.2],
      },
    ],
    slashes: [
      {
        x: 0,
        y: 1.1,
        z: 0,
        angle: 0.2,
        radius: 2.8,
        arcSpan: 1.9,
        progress: 0.3,
        color: [0.32, 0.96, 1.0],
        heavy: true,
      },
    ],
    lightning: [
      {
        x0: 0,
        y0: 1.2,
        z0: 0,
        x1: 4.5,
        y1: 1.2,
        z1: -2.2,
        width: 0.22,
        alpha: 0.9,
        color: [0.45, 0.94, 1.0],
      },
    ],
    particles: [
      { x: 0.5, y: 1.4, z: -0.5, size: 0.32, r: 0.3, g: 0.95, b: 1.0, alpha: 0.9, emissive: 2.0 },
      { x: -1.0, y: 0.9, z: 0.4, size: 0.25, r: 1.0, g: 0.72, b: 0.25, alpha: 0.8, emissive: 1.6 },
    ],
    worldBars: [{ x: 3, y: 2.4, z: -2, ratio: 0.62, isElite: true }],
    portalHints: [{ x: -4, y: 3.1, z: -8, label: 'RELIC', color: [0.3, 0.96, 0.86], active: true }],
    hud: {
      hp: 84,
      maxHp: 100,
      shieldReady: true,
      aether: 3,
      maxAether: 4,
      dashReady: 1.0,
      biome: 0,
      biomeName: 'SUNKEN CLOISTER',
      roomNumber: 1,
      score: 1850,
      kills: 9,
      comboStep: 3,
      enemiesLeft: 4,
      boss: { name: 'WARDEN OF TIDES', hp: 420, maxHp: 600, phase: 2, maxPhase: 2 },
      ownedRelics: [
        { id: 0, name: 'CHAIN LIGHTNING', color: [0.35, 0.92, 1.0], level: 2 },
        { id: 8, name: 'AEGIS SHIELD', color: [0.96, 0.82, 0.32], level: 1 },
      ],
      relicChoice: withRelicCards
        ? [
            {
              id: 0,
              keyLabel: '1',
              name: 'CHAIN LIGHTNING',
              tag: 'STORM',
              desc: 'ARCS TO NEARBY FOES',
              color: [0.32, 0.92, 1.0],
              nextLevel: 2,
              hovered: true,
            },
            {
              id: 2,
              keyLabel: '2',
              name: 'ORBITING BLADES',
              tag: 'BLADE',
              desc: 'SPINNING AETHER RING',
              color: [0.98, 0.78, 0.28],
              nextLevel: 1,
              hovered: false,
            },
            {
              id: 4,
              keyLabel: '3',
              name: 'VAMPIRIC EDGE',
              tag: 'BLOOD',
              desc: 'HEAL ON FINISHER HIT',
              color: [0.96, 0.26, 0.34],
              nextLevel: 1,
              hovered: false,
            },
          ]
        : null,
      bannerText: 'SUNKEN CLOISTER 1-1',
      bannerAlpha: 0.8,
      hitFlash: 0.1,
      healFlash: 0,
    },
    elapsedTime: 4.5,
  };
}

describe('aether-spire flagship WebGL2 3D renderer', () => {
  it('uses valid GLSL ES 3.00 headers in all shaders', () => {
    const shaders = [
      FULLSCREEN_VERT,
      SHADOW_VERT,
      SHADOW_FRAG,
      FLOOR_VERT,
      FLOOR_FRAG,
      MESH_VERT,
      MESH_FRAG,
      TELEGRAPH_VERT,
      TELEGRAPH_FRAG,
      PARTICLE_VERT,
      PARTICLE_FRAG,
      FX3D_VERT,
      FX3D_FRAG,
      BLUR_FRAG,
      COMPOSITE_FRAG,
      HUD_VERT,
      HUD_FRAG,
    ];
    for (const src of shaders) {
      expect(src.startsWith('#version 300 es\n')).toBe(true);
    }
  });

  it('builds finite telegraphs, instanced particles, combat FX, boss HUD and 3 relic cards', () => {
    const frame = makeSampleFrame(true);
    const tg = new TelegraphBatch();
    const fx = new Fx3DBatch();
    const hud = new HudBatch();
    const pBuf = new Float32Array(16 * PARTICLE_INST_FLOATS);

    buildTelegraphs(tg, frame);
    buildCombatFx3D(fx, frame);
    const pCount = packParticleInstances(pBuf, frame, 16);
    buildAetherHud(hud, frame, mat4Identity(mat4()), 960, 540);

    expect(tg.vertexCount).toBe(4 * 6);
    expect(fx.vertexCount).toBeGreaterThan(70);
    expect(pCount).toBe(2);
    expect(hud.vertexCount).toBeGreaterThan(200);

    let bad = 0;
    for (let i = 0; i < tg.vertexCount * TELEGRAPH_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(tg.data[i])) bad++;
    }
    for (let i = 0; i < fx.vertexCount * FX3D_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(fx.data[i])) bad++;
    }
    for (let i = 0; i < pCount * PARTICLE_INST_FLOATS; i++) {
      if (!Number.isFinite(pBuf[i])) bad++;
    }
    for (let i = 0; i < hud.vertexCount * HUD_STRIDE_FLOATS; i++) {
      if (!Number.isFinite(hud.data[i])) bad++;
    }
    expect(bad).toBe(0);
  });

  it('executes shadow, MRT, instanced particles, ping-pong bloom, composite & HUD passes and disposes cleanly', () => {
    let drawArraysCalls = 0;
    let drawElementsCalls = 0;
    let instancedCalls = 0;
    let deletedTextures = 0;
    let deletedFbos = 0;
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
      UNSIGNED_BYTE: 0x1401,
      UNSIGNED_SHORT: 0x1403,
      UNSIGNED_INT: 0x1405,
      TRIANGLES: 0x0004,
      DEPTH_TEST: 0x0b71,
      CULL_FACE: 0x0b44,
      BACK: 0x0405,
      CW: 0x0900,
      CCW: 0x0901,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      POLYGON_OFFSET_FILL: 0x8037,
      COLOR_BUFFER_BIT: 0x4000,
      DEPTH_BUFFER_BIT: 0x0100,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      TEXTURE3: 0x84c3,
      TEXTURE4: 0x84c4,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      NEAREST: 0x2600,
      LINEAR: 0x2601,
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
      bufferSubData: noop,
      deleteBuffer: noop,
      enableVertexAttribArray: noop,
      vertexAttribPointer: noop,
      vertexAttribDivisor: noop,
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
      drawBuffers: noop,
      readBuffer: noop,
      activeTexture: noop,
      useProgram: noop,
      getUniformLocation: () => ({}),
      uniform1i: noop,
      uniform1f: noop,
      uniform1fv: noop,
      uniform2f: noop,
      uniform3f: noop,
      uniform4fv: noop,
      uniformMatrix3fv: noop,
      uniformMatrix4fv: noop,
      viewport: noop,
      enable: noop,
      disable: noop,
      cullFace: noop,
      frontFace: noop,
      colorMask: noop,
      depthMask: noop,
      blendFunc: noop,
      polygonOffset: noop,
      clearColor: noop,
      clear: noop,
      drawArrays: () => {
        drawArraysCalls++;
      },
      drawArraysInstanced: () => {
        instancedCalls++;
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

    const renderer = createAetherRenderer();
    renderer.init(canvas, makeMeshMap());
    renderer.render(makeSampleFrame(false));

    // drawArrays: refl fx3d (1) + floor (1) + telegraphs (1) + fx3d (1) + 4 bloom blur passes + composite (1) + hud (1) = 10
    expect(drawArraysCalls).toBe(10);
    // drawArraysInstanced: GPU-instanced particles = 1
    expect(instancedCalls).toBe(1);
    // drawElements: shadow pass (2 castShadow) + reflection pass (3) + MRT meshes (3) = 8
    expect(drawElementsCalls).toBe(8);

    renderer.dispose?.();
    // stoneTex, stoneNormTex, concreteTex, shadowDepthTex, reflColorTex, reflDepthTex, sceneColorTex, sceneBloomTex, sceneDepthTex, bloomTexA, bloomTexB = 11
    expect(deletedTextures).toBe(11);
    expect(deletedFbos).toBe(5);
    expect(deletedPrograms).toBe(9);
  });

  it('clamps non-finite/out-of-range flash uniforms and avoids FBO-texture aliasing across biome transitions (#49)', () => {
    const noop = () => undefined;
    const fboAttachments = new Map<object, Set<object>>();
    const boundTexByUnit = new Map<number, object | null>();
    const uniformValues = new Map<string, number[]>();
    let activeFbo: object | null = null;
    let activeTexUnit = 0x84c0;
    let colorMaskOk = false;
    let depthMaskState = true;
    let blendEnabled = false;
    let frontFaceState = 0x0901;
    let aliasingViolations = 0;

    const checkNoAliasing = (): void => {
      if (!activeFbo) return;
      const attached = fboAttachments.get(activeFbo);
      if (!attached) return;
      for (const tex of boundTexByUnit.values()) {
        if (tex && attached.has(tex)) aliasingViolations++;
      }
    };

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
      UNSIGNED_BYTE: 0x1401,
      UNSIGNED_SHORT: 0x1403,
      UNSIGNED_INT: 0x1405,
      TRIANGLES: 0x0004,
      DEPTH_TEST: 0x0b71,
      CULL_FACE: 0x0b44,
      BACK: 0x0405,
      CW: 0x0900,
      CCW: 0x0901,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      POLYGON_OFFSET_FILL: 0x8037,
      COLOR_BUFFER_BIT: 0x4000,
      DEPTH_BUFFER_BIT: 0x0100,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      TEXTURE3: 0x84c3,
      TEXTURE4: 0x84c4,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      NEAREST: 0x2600,
      LINEAR: 0x2601,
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
      vertexAttribDivisor: noop,
      createTexture: () => ({}),
      bindTexture: (_target: number, tex: object | null) => {
        boundTexByUnit.set(activeTexUnit, tex);
      },
      texImage2D: noop,
      texParameteri: noop,
      generateMipmap: noop,
      deleteTexture: noop,
      createFramebuffer: () => ({}),
      bindFramebuffer: (_target: number, fbo: object | null) => {
        activeFbo = fbo;
      },
      framebufferTexture2D: (
        _target: number,
        _attachment: number,
        _texTarget: number,
        tex: object | null,
      ) => {
        if (!activeFbo || !tex) return;
        let set = fboAttachments.get(activeFbo);
        if (!set) {
          set = new Set();
          fboAttachments.set(activeFbo, set);
        }
        set.add(tex);
      },
      deleteFramebuffer: noop,
      drawBuffers: noop,
      readBuffer: noop,
      activeTexture: (unit: number) => {
        activeTexUnit = unit;
      },
      useProgram: noop,
      getUniformLocation: (_prog: object, name: string) => ({ name }),
      uniform1i: noop,
      uniform1f: (loc: { name: string } | null, v: number) => {
        if (!loc) return;
        const arr = uniformValues.get(loc.name) ?? [];
        arr.push(v);
        uniformValues.set(loc.name, arr);
      },
      uniform1fv: noop,
      uniform2f: noop,
      uniform3f: noop,
      uniform4fv: noop,
      uniformMatrix3fv: noop,
      uniformMatrix4fv: noop,
      viewport: noop,
      enable: (cap: number) => {
        if (cap === 0x0be2) blendEnabled = true;
      },
      disable: (cap: number) => {
        if (cap === 0x0be2) blendEnabled = false;
      },
      cullFace: noop,
      frontFace: (mode: number) => {
        frontFaceState = mode;
      },
      colorMask: (r: boolean, g: boolean, b: boolean, a: boolean) => {
        colorMaskOk = r && g && b && a;
      },
      depthMask: (flag: boolean) => {
        depthMaskState = flag;
      },
      blendFunc: noop,
      polygonOffset: noop,
      clearColor: noop,
      clear: () => {
        checkNoAliasing();
      },
      drawArrays: () => {
        checkNoAliasing();
      },
      drawArraysInstanced: () => {
        checkNoAliasing();
      },
      drawElements: () => {
        checkNoAliasing();
      },
    };
    const canvas = {
      width: 960,
      height: 540,
      getContext: () => gl,
    } as unknown as HTMLCanvasElement;

    const renderer = createAetherRenderer();
    renderer.init(canvas, makeMeshMap());

    // Simulate multi-frame biome transitions 0 -> 1 -> 2 -> 0 with extreme/NaN flash & emissive inputs
    const biomes: readonly (0 | 1 | 2)[] = [0, 1, 2, 0];
    for (let i = 0; i < biomes.length; i++) {
      const f = makeSampleFrame(i === 1);
      f.arena.biome = biomes[i];
      f.hud.biome = biomes[i];
      if (i === 0) {
        f.hud.hitFlash = 5.0;
        f.hud.healFlash = -2.0;
        f.arena.transitionFlash = Number.POSITIVE_INFINITY;
        f.camera.shake = Number.NaN;
        f.instances[0].hitFlash = Number.NaN;
        f.instances[0].chill = 3.5;
        f.instances[0].emissive = 99;
      } else if (i === 1) {
        f.hud.hitFlash = Number.NaN;
        f.hud.healFlash = 4.2;
        f.arena.transitionFlash = 2.5;
        f.camera.shake = -1;
      }
      renderer.render(f);
      expect(colorMaskOk).toBe(true);
      expect(depthMaskState).toBe(true);
      expect(blendEnabled).toBe(false);
      expect(frontFaceState).toBe(0x0901);
    }

    expect(aliasingViolations).toBe(0);
    for (const name of ['uHitFlash', 'uHealFlash', 'uTransitionFlash', 'uShake', 'uChill']) {
      const vals = uniformValues.get(name) ?? [];
      expect(vals.length).toBeGreaterThan(0);
      for (const v of vals) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    for (const v of uniformValues.get('uEmissive') ?? []) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(4);
    }

    renderer.dispose?.();
  });

  it('supports multi-segment walkthrough floors (up to 8), 2K resize with 960x540 half-res FBO caps, FXAA uInvRes, and logical 960x540 HUD (#53)', () => {
    const noop = () => undefined;
    const texSizes: Array<[number, number]> = [];
    const viewports: Array<[number, number]> = [];
    const uniform1iVals = new Map<string, number[]>();
    const uniform2fVals = new Map<string, Array<[number, number]>>();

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
      UNSIGNED_BYTE: 0x1401,
      UNSIGNED_SHORT: 0x1403,
      UNSIGNED_INT: 0x1405,
      TRIANGLES: 0x0004,
      DEPTH_TEST: 0x0b71,
      CULL_FACE: 0x0b44,
      BACK: 0x0405,
      CW: 0x0900,
      CCW: 0x0901,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      POLYGON_OFFSET_FILL: 0x8037,
      COLOR_BUFFER_BIT: 0x4000,
      DEPTH_BUFFER_BIT: 0x0100,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      TEXTURE3: 0x84c3,
      TEXTURE4: 0x84c4,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      NEAREST: 0x2600,
      LINEAR: 0x2601,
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
      vertexAttribDivisor: noop,
      createTexture: () => ({}),
      bindTexture: noop,
      texImage2D: (_t: number, _l: number, _i: number, w: number, h: number) => {
        texSizes.push([w, h]);
      },
      texParameteri: noop,
      generateMipmap: noop,
      deleteTexture: noop,
      createFramebuffer: () => ({}),
      bindFramebuffer: noop,
      framebufferTexture2D: noop,
      deleteFramebuffer: noop,
      drawBuffers: noop,
      readBuffer: noop,
      activeTexture: noop,
      useProgram: noop,
      getUniformLocation: (_prog: object, name: string) => ({ name }),
      uniform1i: (loc: { name: string } | null, v: number) => {
        if (!loc) return;
        const arr = uniform1iVals.get(loc.name) ?? [];
        arr.push(v);
        uniform1iVals.set(loc.name, arr);
      },
      uniform1f: noop,
      uniform1fv: noop,
      uniform2f: (loc: { name: string } | null, x: number, y: number) => {
        if (!loc) return;
        const arr = uniform2fVals.get(loc.name) ?? [];
        arr.push([x, y]);
        uniform2fVals.set(loc.name, arr);
      },
      uniform3f: noop,
      uniform4fv: noop,
      uniformMatrix3fv: noop,
      uniformMatrix4fv: noop,
      viewport: (_x: number, _y: number, w: number, h: number) => {
        viewports.push([w, h]);
      },
      enable: noop,
      disable: noop,
      cullFace: noop,
      frontFace: noop,
      colorMask: noop,
      depthMask: noop,
      blendFunc: noop,
      polygonOffset: noop,
      clearColor: noop,
      clear: noop,
      drawArrays: noop,
      drawArraysInstanced: noop,
      drawElements: noop,
    };
    const canvas = {
      width: 960,
      height: 540,
      getContext: () => gl,
    } as unknown as HTMLCanvasElement;

    const renderer = createAetherRenderer();
    renderer.init(canvas, makeMeshMap());

    // Resize up to 4K -> clamped to 2560x1440 scene FBO, half-res bloom/refl capped at 960x540
    texSizes.length = 0;
    renderer.resize?.(3840, 2160);
    expect(texSizes.filter(([w, h]) => w === 2560 && h === 1440).length).toBe(3); // sceneColor, sceneBloom, sceneDepth
    expect(texSizes.filter(([w, h]) => w === 960 && h === 540).length).toBe(4); // reflColor, reflDepth, bloomA, bloomB

    // Render with 10 segments (clamped to MAX_FLOOR_SEGMENTS = 8) at 2K
    viewports.length = 0;
    const frame2k = makeSampleFrame(false);
    frame2k.arena.segments = Array.from({ length: 10 }, (_, i) => ({
      x: 0,
      z: 24 - i * 6,
      hw: 3.5,
      hd: 4.0,
    }));
    renderer.render(frame2k);

    expect(uniform1iVals.get('uSegCount')?.at(-1)).toBe(8);
    expect(viewports).toContainEqual([2560, 1440]);
    expect(viewports).toContainEqual([960, 540]);
    const invRes = uniform2fVals.get('uInvRes')?.at(-1);
    expect(invRes?.[0]).toBeCloseTo(1 / 2560, 7);
    expect(invRes?.[1]).toBeCloseTo(1 / 1440, 7);
    // Floor uRes uses full backing 2560x1440, while vector HUD uRes stays logical 960x540
    const resVals = uniform2fVals.get('uRes') ?? [];
    expect(resVals).toContainEqual([2560, 1440]);
    expect(resVals).toContainEqual([960, 540]);

    // Auto-detect canvas shrink back to 960x540 (e.g. Snap F9)
    texSizes.length = 0;
    (canvas as { width: number; height: number }).width = 1920;
    (canvas as { width: number; height: number }).height = 1080;
    renderer.render(frame2k);
    expect(texSizes.filter(([w, h]) => w === 1920 && h === 1080).length).toBe(3);
    // bloom/refl remained 960x540 -> no unnecessary half-res reallocation!
    expect(texSizes.filter(([w, h]) => w === 960 && h === 540).length).toBe(0);

    renderer.dispose?.();
  });
});
