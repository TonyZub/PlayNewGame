/**
 * Флагманский WebGL2 3D-рендер картриджа Aether Spire (960×540, GLSL ES 3.00):
 *  1) Directional Shadow Map (1024×1024 DEPTH_COMPONENT24, PCF 3×3);
 *  2) MRT-сцена (960×540: Color RGBA8 + Bloom/Emissive RGBA8 + Depth24):
 *     - Пол 3 уникальных биомов (Sunken Cloister, Obsidian Forge, Astral Sanctum) + hazards + 12 точечных светов;
 *     - 19 процедурных 3D-мешей (6 материалов, PCF-тени, 12 светов, hitFlash, chill, HDR emissive);
 *     - Напольные телеграфы атак (circle, line, ring, cone) с заполнением;
 *     - GPU-инстансинг частиц (drawArraysInstanced, до 512 частиц за 1 вызов);
 *     - 3D-дуги 3-ударного комбо и цепные молнии / лучи боссов;
 *  3) Полуразмерный ping-pong Gaussian Bloom (480×270, 2 прохода H+V);
 *  4) Финальный композит (ACES tonemap, биомная цветокоррекция, виньетка, hit/heal/transition flash);
 *  5) Векторный 2D-слой поверх пост-обработки (мировые HP-бары, таблички порталов, HUD, босс-бар и 3 карточки реликвий).
 */

import {
  mat3,
  mat4,
  mat4LookAt,
  mat4Multiply,
  mat4NormalMatrix,
  mat4Ortho,
  mat4Perspective,
  vec3,
  vec3Normalize,
} from '@playnewgame/proc-kit/math3d';
import {
  bakeConcrete,
  bakeStoneMasonry,
  normalMapFromHeight,
  uploadTexture2D,
} from '@playnewgame/proc-kit/tex-baker';
import {
  MAX_FLOOR_SEGMENTS,
  MAX_POINT_LIGHTS,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  type AetherMeshId,
  type AetherRenderFrame,
  type AetherRenderer,
  type HazardKind,
  type MeshData,
} from '../types';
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
  MAX_HAZARDS,
  MESH_FRAG,
  MESH_VERT,
  PARTICLE_FRAG,
  PARTICLE_VERT,
  SHADOW_FRAG,
  SHADOW_VERT,
  TELEGRAPH_FRAG,
  TELEGRAPH_VERT,
} from './shaders';

export type {
  AetherArenaRender,
  AetherBossHud,
  AetherCameraState,
  AetherHudState,
  AetherLightningArc,
  AetherMeshId,
  AetherMeshInstance,
  AetherOwnedRelicView,
  AetherParticle,
  AetherPointLight,
  AetherPortalHint,
  AetherRelicCardView,
  AetherRenderFrame,
  AetherRenderer,
  AetherSlashArc,
  AetherTelegraph,
  AetherWorldBar,
  FloorSegment,
  MeshData,
} from '../types';

const SHADOW_SIZE = 1024;
const MAX_PARTICLES = 512;
const MAX_RENDER_WIDTH = 2560;
const MAX_RENDER_HEIGHT = 1440;
const MAX_HALF_WIDTH = 960;
const MAX_HALF_HEIGHT = 540;

const HAZARD_CODE: Record<HazardKind, number> = {
  lava: 0,
  water: 1,
  void: 2,
};

function clampUnit(v: number): number {
  return Number.isFinite(v) ? (v <= 0 ? 0 : v >= 1 ? 1 : v) : 0;
}

function clampRange(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? (v <= lo ? lo : v >= hi ? hi : v) : lo;
}

function clampRenderSize(w: number, h: number): [number, number] {
  const rw = Number.isFinite(w) && w > 0 ? Math.round(w) : RESOLUTION_WIDTH;
  const rh = Number.isFinite(h) && h > 0 ? Math.round(h) : RESOLUTION_HEIGHT;
  return [
    Math.max(1, Math.min(MAX_RENDER_WIDTH, rw)),
    Math.max(1, Math.min(MAX_RENDER_HEIGHT, rh)),
  ];
}

function computeHalfSize(w: number, h: number): [number, number] {
  const hw = Math.max(1, Math.round(w * 0.5));
  const hh = Math.max(1, Math.round(h * 0.5));
  const scale = Math.min(1, MAX_HALF_WIDTH / hw, MAX_HALF_HEIGHT / hh);
  return [Math.max(1, Math.round(hw * scale)), Math.max(1, Math.round(hh * scale))];
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`Aether shader compile failed: ${log}`);
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('WebGL2 createProgram failed');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) ?? 'unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`Aether program link failed: ${log}`);
  }
  return prog;
}

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  posBuf: WebGLBuffer;
  nrmBuf: WebGLBuffer;
  idxBuf: WebGLBuffer;
  indexCount: number;
}

function createGpuMesh(gl: WebGL2RenderingContext, data: MeshData): GpuMesh {
  const vao = gl.createVertexArray();
  const posBuf = gl.createBuffer();
  const nrmBuf = gl.createBuffer();
  const idxBuf = gl.createBuffer();
  if (!vao || !posBuf || !nrmBuf || !idxBuf) {
    throw new Error('Failed to allocate Aether GPU mesh buffers');
  }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data.normals, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, posBuf, nrmBuf, idxBuf, indexCount: data.indices.length };
}

function deleteGpuMesh(gl: WebGL2RenderingContext, m: GpuMesh): void {
  gl.deleteBuffer(m.posBuf);
  gl.deleteBuffer(m.nrmBuf);
  gl.deleteBuffer(m.idxBuf);
  gl.deleteVertexArray(m.vao);
}

function createColorTex(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error('Failed to create color texture');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

function createDepthTex(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error('Failed to create depth texture');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.DEPTH_COMPONENT24,
    w,
    h,
    0,
    gl.DEPTH_COMPONENT,
    gl.UNSIGNED_INT,
    null,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

function resizeColorTex(gl: WebGL2RenderingContext, tex: WebGLTexture, w: number, h: number): void {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
}

function resizeDepthTex(gl: WebGL2RenderingContext, tex: WebGLTexture, w: number, h: number): void {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.DEPTH_COMPONENT24,
    w,
    h,
    0,
    gl.DEPTH_COMPONENT,
    gl.UNSIGNED_INT,
    null,
  );
}

interface GlState {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  bloomW: number;
  bloomH: number;
  lastCanvasW: number;
  lastCanvasH: number;
  // 9 программ пайплайна
  shadowProg: WebGLProgram;
  floorProg: WebGLProgram;
  meshProg: WebGLProgram;
  telegraphProg: WebGLProgram;
  particleProg: WebGLProgram;
  fxProg: WebGLProgram;
  blurProg: WebGLProgram;
  compositeProg: WebGLProgram;
  hudProg: WebGLProgram;
  // VAOs & VBOs
  emptyVao: WebGLVertexArrayObject;
  floorVao: WebGLVertexArrayObject;
  floorVbo: WebGLBuffer;
  meshes: Partial<Record<AetherMeshId, GpuMesh>>;
  telegraphVao: WebGLVertexArrayObject;
  telegraphVbo: WebGLBuffer;
  telegraphCapBytes: number;
  particleVao: WebGLVertexArrayObject;
  particleQuadVbo: WebGLBuffer;
  particleInstVbo: WebGLBuffer;
  fxVao: WebGLVertexArrayObject;
  fxVbo: WebGLBuffer;
  fxCapBytes: number;
  hudVao: WebGLVertexArrayObject;
  hudVbo: WebGLBuffer;
  hudCapBytes: number;
  // Процедурные текстуры (tex-baker)
  stoneTex: WebGLTexture;
  stoneNormTex: WebGLTexture;
  concreteTex: WebGLTexture;
  // FBOs: Shadow, Planar Reflection (480×270), MRT Scene+Bloom, Ping-Pong Bloom A/B
  shadowFbo: WebGLFramebuffer;
  shadowDepthTex: WebGLTexture;
  reflFbo: WebGLFramebuffer;
  reflColorTex: WebGLTexture;
  reflDepthTex: WebGLTexture;
  sceneFbo: WebGLFramebuffer;
  sceneColorTex: WebGLTexture;
  sceneBloomTex: WebGLTexture;
  sceneDepthTex: WebGLTexture;
  bloomFboA: WebGLFramebuffer;
  bloomTexA: WebGLTexture;
  bloomFboB: WebGLFramebuffer;
  bloomTexB: WebGLTexture;
  // Uniforms
  sLightMVP: WebGLUniformLocation | null;
  flViewProj: WebGLUniformLocation | null;
  flLightVP: WebGLUniformLocation | null;
  flCamEye: WebGLUniformLocation | null;
  flSunDir: WebGLUniformLocation | null;
  flRes: WebGLUniformLocation | null;
  flCamTarget: WebGLUniformLocation | null;
  flRuneCenter: WebGLUniformLocation | null;
  flTime: WebGLUniformLocation | null;
  flBiome: WebGLUniformLocation | null;
  flSegCount: WebGLUniformLocation | null;
  flSegments: WebGLUniformLocation | null;
  flRoomCleared: WebGLUniformLocation | null;
  flHazardCount: WebGLUniformLocation | null;
  flHazards: WebGLUniformLocation | null;
  flHazardKinds: WebGLUniformLocation | null;
  flLightCount: WebGLUniformLocation | null;
  flLightPosRad: WebGLUniformLocation | null;
  flLightColInt: WebGLUniformLocation | null;
  mModel: WebGLUniformLocation | null;
  mViewProj: WebGLUniformLocation | null;
  mLightVP: WebGLUniformLocation | null;
  mNormalMat: WebGLUniformLocation | null;
  mCamEye: WebGLUniformLocation | null;
  mSunDir: WebGLUniformLocation | null;
  mBiome: WebGLUniformLocation | null;
  mMaterial: WebGLUniformLocation | null;
  mColor: WebGLUniformLocation | null;
  mEmissive: WebGLUniformLocation | null;
  mHitFlash: WebGLUniformLocation | null;
  mChill: WebGLUniformLocation | null;
  mTime: WebGLUniformLocation | null;
  mLightCount: WebGLUniformLocation | null;
  mLightPosRad: WebGLUniformLocation | null;
  mLightColInt: WebGLUniformLocation | null;
  tgViewProj: WebGLUniformLocation | null;
  tgTime: WebGLUniformLocation | null;
  ptViewProj: WebGLUniformLocation | null;
  ptCamRight: WebGLUniformLocation | null;
  ptCamUp: WebGLUniformLocation | null;
  fxViewProj: WebGLUniformLocation | null;
  blStep: WebGLUniformLocation | null;
  coInvRes: WebGLUniformLocation | null;
  coBiome: WebGLUniformLocation | null;
  coHitFlash: WebGLUniformLocation | null;
  coHealFlash: WebGLUniformLocation | null;
  coTransFlash: WebGLUniformLocation | null;
  coShake: WebGLUniformLocation | null;
  hudRes: WebGLUniformLocation | null;
}

/** Создаёт флагманский WebGL2 3D-рендер для картриджа *Aether Spire*. */
export function createAetherRenderer(): AetherRenderer {
  let state: GlState | null = null;

  // Переиспользуемые матрицы и буферы (zero-alloc на 60 FPS)
  const viewMat = mat4();
  const projMat = mat4();
  const viewProjMat = mat4();
  const reflViewProjMat = mat4();
  const lightViewMat = mat4();
  const lightProjMat = mat4();
  const lightVPMat = mat4();
  const lightMVPMat = mat4();
  const normalMat3 = mat3();
  const sunVec = vec3();
  const lightEyeVec = vec3();
  const lightPosRadBuf = new Float32Array(MAX_POINT_LIGHTS * 4);
  const lightColIntBuf = new Float32Array(MAX_POINT_LIGHTS * 4);
  const segRectsBuf = new Float32Array(MAX_FLOOR_SEGMENTS * 4);
  const hazardRectsBuf = new Float32Array(MAX_HAZARDS * 4);
  const hazardKindsBuf = new Float32Array(MAX_HAZARDS);
  const particleInstBuf = new Float32Array(MAX_PARTICLES * PARTICLE_INST_FLOATS);
  const telegraphBatch = new TelegraphBatch(64);
  const fxBatch = new Fx3DBatch(2048);
  const hudBatch = new HudBatch(8192);

  const dispose = (): void => {
    if (!state) return;
    const { gl } = state;
    for (const id of Object.keys(state.meshes) as AetherMeshId[]) {
      const m = state.meshes[id];
      if (m) deleteGpuMesh(gl, m);
    }
    gl.deleteTexture(state.stoneTex);
    gl.deleteTexture(state.stoneNormTex);
    gl.deleteTexture(state.concreteTex);
    gl.deleteTexture(state.shadowDepthTex);
    gl.deleteTexture(state.reflColorTex);
    gl.deleteTexture(state.reflDepthTex);
    gl.deleteTexture(state.sceneColorTex);
    gl.deleteTexture(state.sceneBloomTex);
    gl.deleteTexture(state.sceneDepthTex);
    gl.deleteTexture(state.bloomTexA);
    gl.deleteTexture(state.bloomTexB);
    gl.deleteFramebuffer(state.shadowFbo);
    gl.deleteFramebuffer(state.reflFbo);
    gl.deleteFramebuffer(state.sceneFbo);
    gl.deleteFramebuffer(state.bloomFboA);
    gl.deleteFramebuffer(state.bloomFboB);
    gl.deleteBuffer(state.floorVbo);
    gl.deleteBuffer(state.telegraphVbo);
    gl.deleteBuffer(state.particleQuadVbo);
    gl.deleteBuffer(state.particleInstVbo);
    gl.deleteBuffer(state.fxVbo);
    gl.deleteBuffer(state.hudVbo);
    gl.deleteVertexArray(state.emptyVao);
    gl.deleteVertexArray(state.floorVao);
    gl.deleteVertexArray(state.telegraphVao);
    gl.deleteVertexArray(state.particleVao);
    gl.deleteVertexArray(state.fxVao);
    gl.deleteVertexArray(state.hudVao);
    gl.deleteProgram(state.shadowProg);
    gl.deleteProgram(state.floorProg);
    gl.deleteProgram(state.meshProg);
    gl.deleteProgram(state.telegraphProg);
    gl.deleteProgram(state.particleProg);
    gl.deleteProgram(state.fxProg);
    gl.deleteProgram(state.blurProg);
    gl.deleteProgram(state.compositeProg);
    gl.deleteProgram(state.hudProg);
    state = null;
  };

  const resizeTargets = (s: GlState, rawW: number, rawH: number): void => {
    const [nw, nh] = clampRenderSize(rawW, rawH);
    if (nw === s.width && nh === s.height) return;
    const [bw, bh] = computeHalfSize(nw, nh);
    const { gl } = s;
    gl.activeTexture(gl.TEXTURE0);
    resizeColorTex(gl, s.sceneColorTex, nw, nh);
    resizeColorTex(gl, s.sceneBloomTex, nw, nh);
    resizeDepthTex(gl, s.sceneDepthTex, nw, nh);
    if (bw !== s.bloomW || bh !== s.bloomH) {
      resizeColorTex(gl, s.reflColorTex, bw, bh);
      resizeDepthTex(gl, s.reflDepthTex, bw, bh);
      resizeColorTex(gl, s.bloomTexA, bw, bh);
      resizeColorTex(gl, s.bloomTexB, bw, bh);
      s.bloomW = bw;
      s.bloomH = bh;
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    s.width = nw;
    s.height = nh;
  };

  return {
    init(canvas: HTMLCanvasElement, initialMeshes: Record<AetherMeshId, MeshData>): void {
      dispose();
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        depth: false,
        stencil: false,
        antialias: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) {
        throw new Error('WebGL2 context is required for Aether Spire');
      }

      const [width, height] = clampRenderSize(
        canvas.width || RESOLUTION_WIDTH,
        canvas.height || RESOLUTION_HEIGHT,
      );
      const [bloomW, bloomH] = computeHalfSize(width, height);

      const shadowProg = linkProgram(gl, SHADOW_VERT, SHADOW_FRAG);
      const floorProg = linkProgram(gl, FLOOR_VERT, FLOOR_FRAG);
      const meshProg = linkProgram(gl, MESH_VERT, MESH_FRAG);
      const telegraphProg = linkProgram(gl, TELEGRAPH_VERT, TELEGRAPH_FRAG);
      const particleProg = linkProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);
      const fxProg = linkProgram(gl, FX3D_VERT, FX3D_FRAG);
      const blurProg = linkProgram(gl, FULLSCREEN_VERT, BLUR_FRAG);
      const compositeProg = linkProgram(gl, FULLSCREEN_VERT, COMPOSITE_FRAG);
      const hudProg = linkProgram(gl, HUD_VERT, HUD_FRAG);

      const emptyVao = gl.createVertexArray();
      const floorVao = gl.createVertexArray();
      const floorVbo = gl.createBuffer();
      const telegraphVao = gl.createVertexArray();
      const telegraphVbo = gl.createBuffer();
      const particleVao = gl.createVertexArray();
      const particleQuadVbo = gl.createBuffer();
      const particleInstVbo = gl.createBuffer();
      const fxVao = gl.createVertexArray();
      const fxVbo = gl.createBuffer();
      const hudVao = gl.createVertexArray();
      const hudVbo = gl.createBuffer();
      if (
        !emptyVao ||
        !floorVao ||
        !floorVbo ||
        !telegraphVao ||
        !telegraphVbo ||
        !particleVao ||
        !particleQuadVbo ||
        !particleInstVbo ||
        !fxVao ||
        !fxVbo ||
        !hudVao ||
        !hudVbo
      ) {
        throw new Error('Failed to allocate Aether WebGL2 buffers');
      }

      // 1. Большая плоскость пола арены и окружения (y = 0, CCW вверх)
      const E = 52;
      const floorVerts = new Float32Array([
        -E,
        0,
        E,
        E,
        0,
        E,
        E,
        0,
        -E,
        -E,
        0,
        E,
        E,
        0,
        -E,
        -E,
        0,
        -E,
      ]);
      gl.bindVertexArray(floorVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, floorVbo);
      gl.bufferData(gl.ARRAY_BUFFER, floorVerts, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

      // 2. Статические 3D-меши (19 шт.)
      const gpuMeshes: Partial<Record<AetherMeshId, GpuMesh>> = {};
      for (const id of Object.keys(initialMeshes) as AetherMeshId[]) {
        gpuMeshes[id] = createGpuMesh(gl, initialMeshes[id]);
      }

      // 3. VAO телеграфов (12 floats: pos3, local2, color3, params4)
      const telegraphCapBytes = 64 * 6 * TELEGRAPH_STRIDE_FLOATS * 4;
      const tgStride = TELEGRAPH_STRIDE_FLOATS * 4;
      gl.bindVertexArray(telegraphVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, telegraphVbo);
      gl.bufferData(gl.ARRAY_BUFFER, telegraphCapBytes, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, tgStride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, tgStride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, tgStride, 20);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, tgStride, 32);

      // 4. VAO GPU-инстансинга частиц (drawArraysInstanced!)
      const quadVerts = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
      const pStride = PARTICLE_INST_FLOATS * 4;
      gl.bindVertexArray(particleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, particleQuadVbo);
      gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, particleInstVbo);
      gl.bufferData(gl.ARRAY_BUFFER, MAX_PARTICLES * pStride, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, pStride, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, pStride, 16);
      gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, pStride, 32);
      gl.vertexAttribDivisor(3, 1);

      // 5. VAO 3D-дуг слешей и цепных молний (10 floats: pos3, color4, uv2, kind1)
      const fxCapBytes = 2048 * FX3D_STRIDE_FLOATS * 4;
      const fxStride = FX3D_STRIDE_FLOATS * 4;
      gl.bindVertexArray(fxVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, fxVbo);
      gl.bufferData(gl.ARRAY_BUFFER, fxCapBytes, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, fxStride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, fxStride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, fxStride, 28);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, fxStride, 36);

      // 6. VAO 2D HUD (10 floats: pos2, color4, local2, kind1, extra1)
      const hudCapBytes = 8192 * HUD_STRIDE_FLOATS * 4;
      const hudStride = HUD_STRIDE_FLOATS * 4;
      gl.bindVertexArray(hudVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, hudVbo);
      gl.bufferData(gl.ARRAY_BUFFER, hudCapBytes, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, hudStride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, hudStride, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, hudStride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, hudStride, 32);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, hudStride, 36);
      gl.bindVertexArray(null);

      // Процедурные фактуры (@playnewgame/proc-kit/tex-baker, ~5 мс суммарно)
      const stone = bakeStoneMasonry(256, 0x41455431);
      const stoneNorm = normalMapFromHeight(stone.heightMap, 256, 256, 2.4);
      const concrete = bakeConcrete(256, 0x41455432);
      const stoneTex = uploadTexture2D(gl, stone.rgba, 256, 256);
      const stoneNormTex = uploadTexture2D(gl, stoneNorm, 256, 256);
      const concreteTex = uploadTexture2D(gl, concrete.rgba, 256, 256);

      // FBO 1: Directional Shadow Map (1024×1024)
      const shadowFbo = gl.createFramebuffer();
      const shadowDepthTex = createDepthTex(gl, SHADOW_SIZE, SHADOW_SIZE);
      if (!shadowFbo) throw new Error('Failed to create shadow FBO');
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.DEPTH_ATTACHMENT,
        gl.TEXTURE_2D,
        shadowDepthTex,
        0,
      );
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);

      // FBO 1b: Half-Res Planar Floor Reflection (480×270, отражение 3D-сцены относительно y = 0)
      const reflFbo = gl.createFramebuffer();
      const reflColorTex = createColorTex(gl, bloomW, bloomH);
      const reflDepthTex = createDepthTex(gl, bloomW, bloomH);
      if (!reflFbo) throw new Error('Failed to create reflection FBO');
      gl.bindFramebuffer(gl.FRAMEBUFFER, reflFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflColorTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, reflDepthTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);

      // FBO 2: MRT Scene Color + Bloom Mask + Depth24 (960×540)
      const sceneFbo = gl.createFramebuffer();
      const sceneColorTex = createColorTex(gl, width, height);
      const sceneBloomTex = createColorTex(gl, width, height);
      const sceneDepthTex = createDepthTex(gl, width, height);
      if (!sceneFbo) throw new Error('Failed to create MRT scene FBO');
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        sceneColorTex,
        0,
      );
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT1,
        gl.TEXTURE_2D,
        sceneBloomTex,
        0,
      );
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, sceneDepthTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

      // FBO 3 & 4: Half-Res Ping-Pong Bloom (480×270)
      const bloomFboA = gl.createFramebuffer();
      const bloomTexA = createColorTex(gl, bloomW, bloomH);
      const bloomFboB = gl.createFramebuffer();
      const bloomTexB = createColorTex(gl, bloomW, bloomH);
      if (!bloomFboA || !bloomFboB) throw new Error('Failed to create Bloom FBOs');
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bloomTexA, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboB);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bloomTexB, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      // Привязка текстурных слотов
      gl.useProgram(floorProg);
      gl.uniform1i(gl.getUniformLocation(floorProg, 'uShadowMap'), 0);
      gl.uniform1i(gl.getUniformLocation(floorProg, 'uStoneTex'), 1);
      gl.uniform1i(gl.getUniformLocation(floorProg, 'uStoneNorm'), 2);
      gl.uniform1i(gl.getUniformLocation(floorProg, 'uConcreteTex'), 3);
      gl.uniform1i(gl.getUniformLocation(floorProg, 'uReflTex'), 4);

      gl.useProgram(meshProg);
      gl.uniform1i(gl.getUniformLocation(meshProg, 'uShadowMap'), 0);
      gl.uniform1i(gl.getUniformLocation(meshProg, 'uConcreteTex'), 3);

      gl.useProgram(blurProg);
      gl.uniform1i(gl.getUniformLocation(blurProg, 'uTex'), 0);

      gl.useProgram(compositeProg);
      gl.uniform1i(gl.getUniformLocation(compositeProg, 'uSceneTex'), 0);
      gl.uniform1i(gl.getUniformLocation(compositeProg, 'uBloomTex'), 1);

      state = {
        gl,
        canvas,
        width,
        height,
        bloomW,
        bloomH,
        lastCanvasW: canvas.width,
        lastCanvasH: canvas.height,
        shadowProg,
        floorProg,
        meshProg,
        telegraphProg,
        particleProg,
        fxProg,
        blurProg,
        compositeProg,
        hudProg,
        emptyVao,
        floorVao,
        floorVbo,
        meshes: gpuMeshes,
        telegraphVao,
        telegraphVbo,
        telegraphCapBytes,
        particleVao,
        particleQuadVbo,
        particleInstVbo,
        fxVao,
        fxVbo,
        fxCapBytes,
        hudVao,
        hudVbo,
        hudCapBytes,
        stoneTex,
        stoneNormTex,
        concreteTex,
        shadowFbo,
        shadowDepthTex,
        reflFbo,
        reflColorTex,
        reflDepthTex,
        sceneFbo,
        sceneColorTex,
        sceneBloomTex,
        sceneDepthTex,
        bloomFboA,
        bloomTexA,
        bloomFboB,
        bloomTexB,
        sLightMVP: gl.getUniformLocation(shadowProg, 'uLightMVP'),
        flViewProj: gl.getUniformLocation(floorProg, 'uViewProj'),
        flLightVP: gl.getUniformLocation(floorProg, 'uLightVP'),
        flCamEye: gl.getUniformLocation(floorProg, 'uCamEye'),
        flSunDir: gl.getUniformLocation(floorProg, 'uSunDir'),
        flRes: gl.getUniformLocation(floorProg, 'uRes'),
        flCamTarget: gl.getUniformLocation(floorProg, 'uCamTarget'),
        flRuneCenter: gl.getUniformLocation(floorProg, 'uRuneCenter'),
        flTime: gl.getUniformLocation(floorProg, 'uTime'),
        flBiome: gl.getUniformLocation(floorProg, 'uBiome'),
        flSegCount: gl.getUniformLocation(floorProg, 'uSegCount'),
        flSegments: gl.getUniformLocation(floorProg, 'uSegments[0]'),
        flRoomCleared: gl.getUniformLocation(floorProg, 'uRoomCleared'),
        flHazardCount: gl.getUniformLocation(floorProg, 'uHazardCount'),
        flHazards: gl.getUniformLocation(floorProg, 'uHazards[0]'),
        flHazardKinds: gl.getUniformLocation(floorProg, 'uHazardKinds[0]'),
        flLightCount: gl.getUniformLocation(floorProg, 'uLightCount'),
        flLightPosRad: gl.getUniformLocation(floorProg, 'uLightPosRad[0]'),
        flLightColInt: gl.getUniformLocation(floorProg, 'uLightColInt[0]'),
        mModel: gl.getUniformLocation(meshProg, 'uModel'),
        mViewProj: gl.getUniformLocation(meshProg, 'uViewProj'),
        mLightVP: gl.getUniformLocation(meshProg, 'uLightVP'),
        mNormalMat: gl.getUniformLocation(meshProg, 'uNormalMat'),
        mCamEye: gl.getUniformLocation(meshProg, 'uCamEye'),
        mSunDir: gl.getUniformLocation(meshProg, 'uSunDir'),
        mBiome: gl.getUniformLocation(meshProg, 'uBiome'),
        mMaterial: gl.getUniformLocation(meshProg, 'uMaterial'),
        mColor: gl.getUniformLocation(meshProg, 'uColor'),
        mEmissive: gl.getUniformLocation(meshProg, 'uEmissive'),
        mHitFlash: gl.getUniformLocation(meshProg, 'uHitFlash'),
        mChill: gl.getUniformLocation(meshProg, 'uChill'),
        mTime: gl.getUniformLocation(meshProg, 'uTime'),
        mLightCount: gl.getUniformLocation(meshProg, 'uLightCount'),
        mLightPosRad: gl.getUniformLocation(meshProg, 'uLightPosRad[0]'),
        mLightColInt: gl.getUniformLocation(meshProg, 'uLightColInt[0]'),
        tgViewProj: gl.getUniformLocation(telegraphProg, 'uViewProj'),
        tgTime: gl.getUniformLocation(telegraphProg, 'uTime'),
        ptViewProj: gl.getUniformLocation(particleProg, 'uViewProj'),
        ptCamRight: gl.getUniformLocation(particleProg, 'uCamRight'),
        ptCamUp: gl.getUniformLocation(particleProg, 'uCamUp'),
        fxViewProj: gl.getUniformLocation(fxProg, 'uViewProj'),
        blStep: gl.getUniformLocation(blurProg, 'uStep'),
        coInvRes: gl.getUniformLocation(compositeProg, 'uInvRes'),
        coBiome: gl.getUniformLocation(compositeProg, 'uBiome'),
        coHitFlash: gl.getUniformLocation(compositeProg, 'uHitFlash'),
        coHealFlash: gl.getUniformLocation(compositeProg, 'uHealFlash'),
        coTransFlash: gl.getUniformLocation(compositeProg, 'uTransitionFlash'),
        coShake: gl.getUniformLocation(compositeProg, 'uShake'),
        hudRes: gl.getUniformLocation(hudProg, 'uRes'),
      };
    },

    resize(width: number, height: number): void {
      if (!state) return;
      resizeTargets(state, width, height);
      state.lastCanvasW = state.canvas.width;
      state.lastCanvasH = state.canvas.height;
    },

    render(frame: AetherRenderFrame): void {
      if (!state) return;
      const s = state;
      if (s.canvas.width !== s.lastCanvasW || s.canvas.height !== s.lastCanvasH) {
        s.lastCanvasW = s.canvas.width;
        s.lastCanvasH = s.canvas.height;
        if (s.canvas.width > 0 && s.canvas.height > 0) {
          resizeTargets(s, s.canvas.width, s.canvas.height);
        }
      }
      const { gl, width, height, bloomW, bloomH } = s;
      const { camera, arena, instances, lights } = frame;

      // 1. Матрицы изометрической камеры, зеркального отражения y = 0 и направленного света
      mat4LookAt(viewMat, camera.eye, camera.target, camera.up);
      mat4Perspective(projMat, camera.fovY, width / height, camera.near, camera.far);
      mat4Multiply(viewProjMat, projMat, viewMat);
      // Отражение мира относительно плоскости пола y = 0: viewProj * diag(1, -1, 1, 1)
      reflViewProjMat.set(viewProjMat);
      reflViewProjMat[4] = -viewProjMat[4];
      reflViewProjMat[5] = -viewProjMat[5];
      reflViewProjMat[6] = -viewProjMat[6];
      reflViewProjMat[7] = -viewProjMat[7];

      vec3Normalize(sunVec, frame.sunDir);
      lightEyeVec[0] = camera.target[0] + sunVec[0] * 26;
      lightEyeVec[1] = camera.target[1] + sunVec[1] * 26;
      lightEyeVec[2] = camera.target[2] + sunVec[2] * 26;
      mat4LookAt(lightViewMat, lightEyeVec, camera.target, [0, 1, 0]);
      mat4Ortho(lightProjMat, -16.5, 16.5, -15.5, 15.5, 2.0, 56.0);
      mat4Multiply(lightVPMat, lightProjMat, lightViewMat);

      // Упаковка до 12 динамических точечных источников света
      const lightCount = Math.min(lights.length, MAX_POINT_LIGHTS);
      for (let i = 0; i < lightCount; i++) {
        const l = lights[i];
        const o = i * 4;
        lightPosRadBuf[o] = l.x;
        lightPosRadBuf[o + 1] = l.y;
        lightPosRadBuf[o + 2] = l.z;
        lightPosRadBuf[o + 3] = 1 / Math.max(0.25, l.radius);
        lightColIntBuf[o] = l.r;
        lightColIntBuf[o + 1] = l.g;
        lightColIntBuf[o + 2] = l.b;
        lightColIntBuf[o + 3] = l.intensity;
      }

      // Упаковка соединённых сегментов пола проходной локации (1..8, fallback на halfW/halfD)
      const segs = arena.segments;
      let segCount = segs && segs.length > 0 ? Math.min(segs.length, MAX_FLOOR_SEGMENTS) : 0;
      if (segCount > 0) {
        for (let i = 0; i < segCount; i++) {
          const sg = segs[i];
          const o = i * 4;
          segRectsBuf[o] = sg.x;
          segRectsBuf[o + 1] = sg.z;
          segRectsBuf[o + 2] = sg.hw;
          segRectsBuf[o + 3] = sg.hd;
        }
      } else {
        segCount = 1;
        segRectsBuf[0] = 0;
        segRectsBuf[1] = 0;
        segRectsBuf[2] = arena.halfW;
        segRectsBuf[3] = arena.halfD;
      }
      const runeCx = arena.runeCenter ? arena.runeCenter[0] : 0;
      const runeCz = arena.runeCenter ? arena.runeCenter[1] : 0;

      // Упаковка опасных зон пола (лава / вода / эфирный разлом)
      const hazardCount = Math.min(arena.hazards.length, MAX_HAZARDS);
      for (let i = 0; i < hazardCount; i++) {
        const hz = arena.hazards[i];
        const o = i * 4;
        hazardRectsBuf[o] = hz.x;
        hazardRectsBuf[o + 1] = hz.z;
        hazardRectsBuf[o + 2] = hz.hw;
        hazardRectsBuf[o + 3] = hz.hd;
        hazardKindsBuf[i] = HAZARD_CODE[hz.kind];
      }

      // ---------------------------------------------------------------
      // ПРОХОД 1: Directional Shadow Map (1024×1024)
      // ---------------------------------------------------------------
      gl.colorMask(true, true, true, true);
      gl.frontFace(gl.CCW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, s.shadowFbo);
      gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(2.0, 4.0);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      gl.useProgram(s.shadowProg);
      for (let i = 0; i < instances.length; i++) {
        const inst = instances[i];
        if (!inst.castShadow) continue;
        const gm = s.meshes[inst.mesh];
        if (!gm) continue;
        mat4Multiply(lightMVPMat, lightVPMat, inst.model);
        gl.uniformMatrix4fv(s.sLightMVP, false, lightMVPMat);
        gl.bindVertexArray(gm.vao);
        gl.drawElements(gl.TRIANGLES, gm.indexCount, gl.UNSIGNED_SHORT, 0);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // Заранее собираем боевые 3D-дуги и молнии (рисуем их и в отражении пола, и в основном кадре!)
      buildCombatFx3D(fxBatch, frame);
      const drawMeshesPass = (vp: Float32Array): void => {
        gl.useProgram(s.meshProg);
        gl.uniformMatrix4fv(s.mViewProj, false, vp);
        gl.uniformMatrix4fv(s.mLightVP, false, lightVPMat);
        gl.uniform3f(s.mCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
        gl.uniform3f(s.mSunDir, sunVec[0], sunVec[1], sunVec[2]);
        gl.uniform1i(s.mBiome, arena.biome);
        gl.uniform1f(s.mTime, frame.elapsedTime);
        gl.uniform1i(s.mLightCount, lightCount);
        if (lightCount > 0) {
          gl.uniform4fv(s.mLightPosRad, lightPosRadBuf);
          gl.uniform4fv(s.mLightColInt, lightColIntBuf);
        }
        for (let i = 0; i < instances.length; i++) {
          const inst = instances[i];
          const gm = s.meshes[inst.mesh];
          if (!gm) continue;
          if (!mat4NormalMatrix(normalMat3, inst.model)) continue;
          gl.uniformMatrix4fv(s.mModel, false, inst.model);
          gl.uniformMatrix3fv(s.mNormalMat, false, normalMat3);
          gl.uniform1i(s.mMaterial, inst.material);
          gl.uniform3f(s.mColor, inst.color[0], inst.color[1], inst.color[2]);
          gl.uniform1f(s.mEmissive, clampRange(inst.emissive, 0, 4));
          gl.uniform1f(s.mHitFlash, clampUnit(inst.hitFlash));
          gl.uniform1f(s.mChill, clampUnit(inst.chill));
          gl.bindVertexArray(gm.vao);
          gl.drawElements(gl.TRIANGLES, gm.indexCount, gl.UNSIGNED_SHORT, 0);
        }
      };

      const drawFx3DPass = (vp: Float32Array, upload: boolean): void => {
        if (fxBatch.vertexCount === 0) return;
        gl.useProgram(s.fxProg);
        gl.uniformMatrix4fv(s.fxViewProj, false, vp);
        gl.bindVertexArray(s.fxVao);
        if (upload) {
          const byteLen = fxBatch.vertexCount * FX3D_STRIDE_FLOATS * 4;
          const view = fxBatch.data.subarray(0, fxBatch.vertexCount * FX3D_STRIDE_FLOATS);
          gl.bindBuffer(gl.ARRAY_BUFFER, s.fxVbo);
          if (byteLen > s.fxCapBytes) {
            s.fxCapBytes = Math.max(byteLen, s.fxCapBytes * 2);
            gl.bufferData(gl.ARRAY_BUFFER, s.fxCapBytes, gl.DYNAMIC_DRAW);
          }
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
        }
        gl.drawArrays(gl.TRIANGLES, 0, fxBatch.vertexCount);
      };

      // ---------------------------------------------------------------
      // ПРОХОД 1b: Планарное отражение 3D-сцены в полуразрешении (480×270)
      // ---------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.reflFbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.viewport(0, 0, bloomW, bloomH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.shadowDepthTex);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, s.concreteTex);
      gl.frontFace(gl.CW);
      drawMeshesPass(reflViewProjMat);
      gl.frontFace(gl.CCW);

      if (fxBatch.vertexCount > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.CULL_FACE);
        gl.depthMask(false);
        drawFx3DPass(reflViewProjMat, true);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      // ---------------------------------------------------------------
      // ПРОХОД 2: MRT-сцена (960×540 — цвет + HDR Bloom-маска + Depth24)
      // ---------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.sceneFbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // 2а. Пол биома + реальные планарные отражения + hazards + 12 точечных светов
      gl.disable(gl.CULL_FACE);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.shadowDepthTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, s.stoneTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, s.stoneNormTex);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, s.concreteTex);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, s.reflColorTex);

      gl.useProgram(s.floorProg);
      gl.uniformMatrix4fv(s.flViewProj, false, viewProjMat);
      gl.uniformMatrix4fv(s.flLightVP, false, lightVPMat);
      gl.uniform3f(s.flCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
      gl.uniform3f(s.flSunDir, sunVec[0], sunVec[1], sunVec[2]);
      gl.uniform2f(s.flRes, width, height);
      gl.uniform2f(s.flCamTarget, camera.target[0], camera.target[2]);
      gl.uniform2f(s.flRuneCenter, runeCx, runeCz);
      gl.uniform1f(s.flTime, frame.elapsedTime);
      gl.uniform1i(s.flBiome, arena.biome);
      gl.uniform1i(s.flSegCount, segCount);
      gl.uniform4fv(s.flSegments, segRectsBuf);
      gl.uniform1f(s.flRoomCleared, arena.roomCleared ? 1 : 0);
      gl.uniform1i(s.flHazardCount, hazardCount);
      if (hazardCount > 0) {
        gl.uniform4fv(s.flHazards, hazardRectsBuf);
        gl.uniform1fv(s.flHazardKinds, hazardKindsBuf);
      }
      gl.uniform1i(s.flLightCount, lightCount);
      if (lightCount > 0) {
        gl.uniform4fv(s.flLightPosRad, lightPosRadBuf);
        gl.uniform4fv(s.flLightColInt, lightColIntBuf);
      }
      gl.bindVertexArray(s.floorVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);

      // 2б. Напольные телеграфы атак (прямо на полу под персонажами!)
      buildTelegraphs(telegraphBatch, frame);
      if (telegraphBatch.vertexCount > 0) {
        const byteLen = telegraphBatch.vertexCount * TELEGRAPH_STRIDE_FLOATS * 4;
        const view = telegraphBatch.data.subarray(
          0,
          telegraphBatch.vertexCount * TELEGRAPH_STRIDE_FLOATS,
        );
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.useProgram(s.telegraphProg);
        gl.uniformMatrix4fv(s.tgViewProj, false, viewProjMat);
        gl.uniform1f(s.tgTime, frame.elapsedTime);
        gl.bindVertexArray(s.telegraphVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.telegraphVbo);
        if (byteLen > s.telegraphCapBytes) {
          s.telegraphCapBytes = Math.max(byteLen, s.telegraphCapBytes * 2);
          gl.bufferData(gl.ARRAY_BUFFER, s.telegraphCapBytes, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
        gl.drawArrays(gl.TRIANGLES, 0, telegraphBatch.vertexCount);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      // 2в. 3D-меши героя, врагов, боссов, колонн, жаровен, алтаря и порталов
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      drawMeshesPass(viewProjMat);

      // 2г. 3D-дуги 3-ударного комбо и цепные молнии / лучи боссов (VBO уже загружен!)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      drawFx3DPass(viewProjMat, false);

      // 2д. GPU-инстансинг частиц (1 вызов drawArraysInstanced на сотни искр и осколков!)
      const pCount = packParticleInstances(particleInstBuf, frame, MAX_PARTICLES);
      if (pCount > 0) {
        gl.useProgram(s.particleProg);
        gl.uniformMatrix4fv(s.ptViewProj, false, viewProjMat);
        // Базис камеры (right, up) прямо из column-major viewMat
        gl.uniform3f(s.ptCamRight, viewMat[0], viewMat[4], viewMat[8]);
        gl.uniform3f(s.ptCamUp, viewMat[1], viewMat[5], viewMat[9]);
        gl.bindVertexArray(s.particleVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.particleInstVbo);
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          0,
          particleInstBuf.subarray(0, pCount * PARTICLE_INST_FLOATS),
        );
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, pCount);
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);

      // ---------------------------------------------------------------
      // ПРОХОД 3: Полуразмерный Ping-Pong Gaussian Bloom (480×270, 2× H+V)
      // ---------------------------------------------------------------
      gl.disable(gl.DEPTH_TEST);
      gl.viewport(0, 0, bloomW, bloomH);
      gl.useProgram(s.blurProg);
      gl.bindVertexArray(s.emptyVao);
      gl.activeTexture(gl.TEXTURE0);

      for (let pass = 0; pass < 2; pass++) {
        const spread = pass === 0 ? 1.0 : 1.85;
        // Горизонтальный проход -> bloomFboA
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.bloomFboA);
        gl.bindTexture(gl.TEXTURE_2D, pass === 0 ? s.sceneBloomTex : s.bloomTexB);
        gl.uniform2f(s.blStep, spread / bloomW, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // Вертикальный проход -> bloomFboB
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.bloomFboB);
        gl.bindTexture(gl.TEXTURE_2D, s.bloomTexA);
        gl.uniform2f(s.blStep, 0, spread / bloomH);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);

      // ---------------------------------------------------------------
      // ПРОХОД 4: Финальный композит (Scene + Bloom + ACES + биом-грейд)
      // ---------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.useProgram(s.compositeProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.sceneColorTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, s.bloomTexB);
      gl.uniform2f(s.coInvRes, 1 / width, 1 / height);
      gl.uniform1i(s.coBiome, arena.biome);
      gl.uniform1f(s.coHitFlash, clampUnit(frame.hud.hitFlash));
      gl.uniform1f(s.coHealFlash, clampUnit(frame.hud.healFlash));
      gl.uniform1f(s.coTransFlash, clampUnit(arena.transitionFlash));
      gl.uniform1f(s.coShake, clampUnit(camera.shake));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);

      // ---------------------------------------------------------------
      // ПРОХОД 5: Чёткий векторный HUD, мировые бары и 3 карточки реликвий
      // Логическая сетка всегда 960×540, растеризация в полный viewport (до 2560×1440) -> идеально резкий текст!
      // ---------------------------------------------------------------
      buildAetherHud(hudBatch, frame, viewProjMat, RESOLUTION_WIDTH, RESOLUTION_HEIGHT);
      if (hudBatch.vertexCount > 0) {
        const byteLen = hudBatch.vertexCount * HUD_STRIDE_FLOATS * 4;
        const view = hudBatch.data.subarray(0, hudBatch.vertexCount * HUD_STRIDE_FLOATS);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(s.hudProg);
        gl.uniform2f(s.hudRes, RESOLUTION_WIDTH, RESOLUTION_HEIGHT);
        gl.bindVertexArray(s.hudVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.hudVbo);
        if (byteLen > s.hudCapBytes) {
          s.hudCapBytes = Math.max(byteLen, s.hudCapBytes * 2);
          gl.bufferData(gl.ARRAY_BUFFER, s.hudCapBytes, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
        gl.drawArrays(gl.TRIANGLES, 0, hudBatch.vertexCount);
        gl.disable(gl.BLEND);
      }
      gl.bindVertexArray(null);
    },

    dispose,
  };
}
