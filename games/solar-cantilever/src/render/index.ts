/**
 * WebGL2 3D-рендер картриджа №2 — Solar Cantilever.
 * Пайплайн (GLSL ES 3.00):
 *  1) Directional Shadow Map (1024×1024 DEPTH_COMPONENT24) от яркого солнца;
 *  2) MRT-проход (960×540: цвет + view-space нормали + 24-бит глубина):
 *     - дневное голубое небо-градиент;
 *     - стилизованное лазурное море с рябью, белой пеной и проекцией теней башни;
 *     - архитектурные 3D-меши с triplanar-бетоном (tex-baker.ts), PCF-тенями и материалами;
 *     - полупрозрачный шлейф падающих противовесов и ghost-превью (только цвет, с depth test);
 *  3) Пост-проход архитектурной обводки Sobel по глубине и нормалям.
 */

import {
  mat3,
  mat4,
  mat4FromTRS,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4NormalMatrix,
  mat4Ortho,
  mat4Perspective,
  quat,
  vec3,
  vec3Normalize,
} from '@playnewgame/proc-kit/math3d';
import { bakeConcrete, uploadTexture2D } from '@playnewgame/proc-kit/tex-baker';
import type {
  MaterialKind,
  MeshData,
  MeshId,
  RenderInstance,
  SolarRenderFrame,
  SolarRenderer,
} from '../types';
import {
  FULLSCREEN_VERT,
  MAX_SPLASHES,
  MESH_FRAG,
  MESH_VERT,
  OUTLINE_FRAG,
  SHADOW_FRAG,
  SHADOW_VERT,
  SKY_FRAG,
  WATER_FRAG,
  WATER_VERT,
} from './shaders';

export type {
  MaterialKind,
  MeshData,
  MeshId,
  RenderCamera,
  RenderInstance,
  SolarRenderFrame,
  SolarRenderer,
  SplashRing,
  TrailSegment,
} from '../types';

const SHADOW_SIZE = 1024;
const DEFAULT_SUN: readonly [number, number, number] = [0.548, 0.777, 0.309];

const MATERIAL_CODE: Record<MaterialKind, number> = {
  concrete: 0,
  metal: 1,
  brass: 2,
  terracotta: 3,
  hydraulic: 4,
  prism: 5,
  panActive: 6,
};

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`Solar shader compile failed: ${log}`);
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
    throw new Error(`Solar program link failed: ${log}`);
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
    throw new Error('Failed to allocate GPU mesh buffers');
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

function createColorAttachment(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error('Failed to create color texture');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

function createDepthTexture(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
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

interface GlState {
  gl: WebGL2RenderingContext;
  width: number;
  height: number;
  shadowProg: WebGLProgram;
  skyProg: WebGLProgram;
  waterProg: WebGLProgram;
  meshProg: WebGLProgram;
  outlineProg: WebGLProgram;
  emptyVao: WebGLVertexArrayObject;
  waterVao: WebGLVertexArrayObject;
  waterVbo: WebGLBuffer;
  meshes: Partial<Record<MeshId, GpuMesh>>;
  concreteTex: WebGLTexture;
  shadowFbo: WebGLFramebuffer;
  shadowDepthTex: WebGLTexture;
  mrtFbo: WebGLFramebuffer;
  colorTex: WebGLTexture;
  normalTex: WebGLTexture;
  depthTex: WebGLTexture;
  // Uniforms
  sLightMVP: WebGLUniformLocation | null;
  skyInvVP: WebGLUniformLocation | null;
  skyCamEye: WebGLUniformLocation | null;
  skySunDir: WebGLUniformLocation | null;
  skyWinGlow: WebGLUniformLocation | null;
  wViewProj: WebGLUniformLocation | null;
  wLightVP: WebGLUniformLocation | null;
  wView: WebGLUniformLocation | null;
  wCamEye: WebGLUniformLocation | null;
  wSunDir: WebGLUniformLocation | null;
  wWavePhase: WebGLUniformLocation | null;
  wSplashes: WebGLUniformLocation | null;
  wSplashCount: WebGLUniformLocation | null;
  mModel: WebGLUniformLocation | null;
  mViewProj: WebGLUniformLocation | null;
  mView: WebGLUniformLocation | null;
  mLightVP: WebGLUniformLocation | null;
  mNormalMat: WebGLUniformLocation | null;
  mCamEye: WebGLUniformLocation | null;
  mSunDir: WebGLUniformLocation | null;
  mMaterial: WebGLUniformLocation | null;
  mHighlight: WebGLUniformLocation | null;
  mOpacity: WebGLUniformLocation | null;
  mWinGlow: WebGLUniformLocation | null;
  oTexelSize: WebGLUniformLocation | null;
  oNear: WebGLUniformLocation | null;
  oFar: WebGLUniformLocation | null;
}

/** Создаёт WebGL2 3D-рендер для картриджа *Solar Cantilever*. */
export function createSolarRenderer(): SolarRenderer {
  let state: GlState | null = null;

  // Переиспользуемые матрицы и буферы (zero-alloc на 60 FPS)
  const viewMat = mat4();
  const projMat = mat4();
  const viewProjMat = mat4();
  const invViewProjMat = mat4();
  const lightViewMat = mat4();
  const lightProjMat = mat4();
  const lightVPMat = mat4();
  const lightMVPMat = mat4();
  const normalMat3 = mat3();
  const sunVec = vec3();
  const lightEyeVec = vec3();
  const trailModelMat = mat4();
  const identityQuat = quat(0, 0, 0, 1);
  const splashBuf = new Float32Array(MAX_SPLASHES * 4);
  const opaqueList: RenderInstance[] = [];
  const translucentList: RenderInstance[] = [];

  const dispose = (): void => {
    if (!state) return;
    const { gl } = state;
    for (const key of Object.keys(state.meshes) as MeshId[]) {
      const m = state.meshes[key];
      if (m) deleteGpuMesh(gl, m);
    }
    gl.deleteTexture(state.concreteTex);
    gl.deleteTexture(state.shadowDepthTex);
    gl.deleteTexture(state.colorTex);
    gl.deleteTexture(state.normalTex);
    gl.deleteTexture(state.depthTex);
    gl.deleteFramebuffer(state.shadowFbo);
    gl.deleteFramebuffer(state.mrtFbo);
    gl.deleteBuffer(state.waterVbo);
    gl.deleteVertexArray(state.waterVao);
    gl.deleteVertexArray(state.emptyVao);
    gl.deleteProgram(state.shadowProg);
    gl.deleteProgram(state.skyProg);
    gl.deleteProgram(state.waterProg);
    gl.deleteProgram(state.meshProg);
    gl.deleteProgram(state.outlineProg);
    state = null;
  };

  return {
    init(canvas: HTMLCanvasElement, initialMeshes: Record<MeshId, MeshData>): void {
      dispose();
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        depth: false,
        stencil: false,
        antialias: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) {
        throw new Error('WebGL2 context is required for Solar Cantilever');
      }

      const width = canvas.width || 960;
      const height = canvas.height || 540;

      const shadowProg = linkProgram(gl, SHADOW_VERT, SHADOW_FRAG);
      const skyProg = linkProgram(gl, FULLSCREEN_VERT, SKY_FRAG);
      const waterProg = linkProgram(gl, WATER_VERT, WATER_FRAG);
      const meshProg = linkProgram(gl, MESH_VERT, MESH_FRAG);
      const outlineProg = linkProgram(gl, FULLSCREEN_VERT, OUTLINE_FRAG);

      const emptyVao = gl.createVertexArray();
      const waterVao = gl.createVertexArray();
      const waterVbo = gl.createBuffer();
      if (!emptyVao || !waterVao || !waterVbo) {
        throw new Error('Failed to allocate Solar VAO/VBO');
      }

      // Большая водная плоскость y = 0 (CCW вверх) до самого горизонта
      const E = 112;
      const waterVerts = new Float32Array([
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
      gl.bindVertexArray(waterVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, waterVbo);
      gl.bufferData(gl.ARRAY_BUFFER, waterVerts, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      // Загружаем процедурные 3D-меши в GPU
      const gpuMeshes: Partial<Record<MeshId, GpuMesh>> = {};
      for (const id of Object.keys(initialMeshes) as MeshId[]) {
        gpuMeshes[id] = createGpuMesh(gl, initialMeshes[id]);
      }

      // Бесшовная процедурная фактура бетона (запекается один раз за ~10 мс)
      const concrete = bakeConcrete(256, 0x534f4c31);
      const concreteTex = uploadTexture2D(gl, concrete.rgba, 256, 256);

      // FBO 1: Directional Shadow Map (1024×1024)
      const shadowFbo = gl.createFramebuffer();
      const shadowDepthTex = createDepthTexture(gl, SHADOW_SIZE, SHADOW_SIZE);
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

      // FBO 2: MRT Color + View Normal + 24-bit Depth (960×540)
      const mrtFbo = gl.createFramebuffer();
      const colorTex = createColorAttachment(gl, width, height);
      const normalTex = createColorAttachment(gl, width, height);
      const depthTex = createDepthTexture(gl, width, height);
      if (!mrtFbo) throw new Error('Failed to create MRT FBO');
      gl.bindFramebuffer(gl.FRAMEBUFFER, mrtFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, normalTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      // Привязка текстурных слотов шейдеров
      gl.useProgram(waterProg);
      gl.uniform1i(gl.getUniformLocation(waterProg, 'uShadowMap'), 0);

      gl.useProgram(meshProg);
      gl.uniform1i(gl.getUniformLocation(meshProg, 'uShadowMap'), 0);
      gl.uniform1i(gl.getUniformLocation(meshProg, 'uConcreteTex'), 1);

      gl.useProgram(outlineProg);
      gl.uniform1i(gl.getUniformLocation(outlineProg, 'uColorTex'), 0);
      gl.uniform1i(gl.getUniformLocation(outlineProg, 'uNormalTex'), 1);
      gl.uniform1i(gl.getUniformLocation(outlineProg, 'uDepthTex'), 2);

      state = {
        gl,
        width,
        height,
        shadowProg,
        skyProg,
        waterProg,
        meshProg,
        outlineProg,
        emptyVao,
        waterVao,
        waterVbo,
        meshes: gpuMeshes,
        concreteTex,
        shadowFbo,
        shadowDepthTex,
        mrtFbo,
        colorTex,
        normalTex,
        depthTex,
        sLightMVP: gl.getUniformLocation(shadowProg, 'uLightMVP'),
        skyInvVP: gl.getUniformLocation(skyProg, 'uInvViewProj'),
        skyCamEye: gl.getUniformLocation(skyProg, 'uCamEye'),
        skySunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
        skyWinGlow: gl.getUniformLocation(skyProg, 'uWinGlow'),
        wViewProj: gl.getUniformLocation(waterProg, 'uViewProj'),
        wLightVP: gl.getUniformLocation(waterProg, 'uLightVP'),
        wView: gl.getUniformLocation(waterProg, 'uView'),
        wCamEye: gl.getUniformLocation(waterProg, 'uCamEye'),
        wSunDir: gl.getUniformLocation(waterProg, 'uSunDir'),
        wWavePhase: gl.getUniformLocation(waterProg, 'uWavePhase'),
        wSplashes: gl.getUniformLocation(waterProg, 'uSplashes[0]'),
        wSplashCount: gl.getUniformLocation(waterProg, 'uSplashCount'),
        mModel: gl.getUniformLocation(meshProg, 'uModel'),
        mViewProj: gl.getUniformLocation(meshProg, 'uViewProj'),
        mView: gl.getUniformLocation(meshProg, 'uView'),
        mLightVP: gl.getUniformLocation(meshProg, 'uLightVP'),
        mNormalMat: gl.getUniformLocation(meshProg, 'uNormalMat'),
        mCamEye: gl.getUniformLocation(meshProg, 'uCamEye'),
        mSunDir: gl.getUniformLocation(meshProg, 'uSunDir'),
        mMaterial: gl.getUniformLocation(meshProg, 'uMaterial'),
        mHighlight: gl.getUniformLocation(meshProg, 'uHighlight'),
        mOpacity: gl.getUniformLocation(meshProg, 'uOpacity'),
        mWinGlow: gl.getUniformLocation(meshProg, 'uWinGlow'),
        oTexelSize: gl.getUniformLocation(outlineProg, 'uTexelSize'),
        oNear: gl.getUniformLocation(outlineProg, 'uNear'),
        oFar: gl.getUniformLocation(outlineProg, 'uFar'),
      };
    },

    updateMeshes(updated: Partial<Record<MeshId, MeshData>>): void {
      if (!state) return;
      const { gl } = state;
      for (const id of Object.keys(updated) as MeshId[]) {
        const data = updated[id];
        if (!data) continue;
        const old = state.meshes[id];
        if (old) deleteGpuMesh(gl, old);
        state.meshes[id] = createGpuMesh(gl, data);
      }
    },

    render(frame: SolarRenderFrame): void {
      if (!state) return;
      const s = state;
      const { gl, width, height } = s;
      const { camera, instances, trails, splashes, wavePhase, winGlow } = frame;

      // 1. Матрицы камеры и направленного солнечного света
      mat4LookAt(viewMat, camera.eye, camera.target, camera.up);
      mat4Perspective(projMat, camera.fovY, width / height, camera.near, camera.far);
      mat4Multiply(viewProjMat, projMat, viewMat);
      mat4Invert(invViewProjMat, viewProjMat);

      vec3Normalize(sunVec, frame.sunDir ?? DEFAULT_SUN);
      lightEyeVec[0] = sunVec[0] * 19;
      lightEyeVec[1] = 3.2 + sunVec[1] * 19;
      lightEyeVec[2] = 0.8 + sunVec[2] * 19;
      mat4LookAt(lightViewMat, lightEyeVec, [0, 3.2, 0.8], [0, 1, 0]);
      mat4Ortho(lightProjMat, -9.5, 9.5, -8.5, 9.5, 2.0, 38.0);
      mat4Multiply(lightVPMat, lightProjMat, lightViewMat);

      // Разделяем непрозрачные и полупрозрачные инстансы
      opaqueList.length = 0;
      translucentList.length = 0;
      for (let i = 0; i < instances.length; i++) {
        const inst = instances[i];
        if ((inst.opacity ?? 1) < 0.98) translucentList.push(inst);
        else opaqueList.push(inst);
      }

      // ---------------------------------------------------------------
      // ПРОХОД 1: Directional Shadow Map (1024×1024)
      // ---------------------------------------------------------------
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
      for (let i = 0; i < opaqueList.length; i++) {
        const inst = opaqueList[i];
        if (inst.castShadow === false) continue;
        const gm = s.meshes[inst.mesh];
        if (!gm) continue;
        mat4Multiply(lightMVPMat, lightVPMat, inst.model);
        gl.uniformMatrix4fv(s.sLightMVP, false, lightMVPMat);
        gl.bindVertexArray(gm.vao);
        gl.drawElements(gl.TRIANGLES, gm.indexCount, gl.UNSIGNED_SHORT, 0);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // ---------------------------------------------------------------
      // ПРОХОД 2: MRT-сцена (960×540 — небо, море, непрозрачные 3D-меши)
      // ---------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.mrtFbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, width, height);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      // 2а. Дневное небо-градиент
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.useProgram(s.skyProg);
      gl.uniformMatrix4fv(s.skyInvVP, false, invViewProjMat);
      gl.uniform3f(s.skyCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
      gl.uniform3f(s.skySunDir, sunVec[0], sunVec[1], sunVec[2]);
      gl.uniform1f(s.skyWinGlow, winGlow);
      gl.bindVertexArray(s.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2б. Стилизованное лазурное море с тенями башни, пеной и всплесками
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.shadowDepthTex);

      const splashCount = Math.min(splashes.length, MAX_SPLASHES);
      for (let i = 0; i < splashCount; i++) {
        const sp = splashes[i];
        splashBuf[i * 4] = sp.x;
        splashBuf[i * 4 + 1] = sp.z;
        splashBuf[i * 4 + 2] = sp.radius;
        splashBuf[i * 4 + 3] = sp.alpha;
      }

      gl.useProgram(s.waterProg);
      gl.uniformMatrix4fv(s.wViewProj, false, viewProjMat);
      gl.uniformMatrix4fv(s.wLightVP, false, lightVPMat);
      gl.uniformMatrix4fv(s.wView, false, viewMat);
      gl.uniform3f(s.wCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
      gl.uniform3f(s.wSunDir, sunVec[0], sunVec[1], sunVec[2]);
      gl.uniform1f(s.wWavePhase, wavePhase);
      gl.uniform1i(s.wSplashCount, splashCount);
      if (splashCount > 0) gl.uniform4fv(s.wSplashes, splashBuf);
      gl.bindVertexArray(s.waterVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 2в. Непрозрачные 3D-меши архитектуры, шара и противовесов
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, s.concreteTex);

      gl.useProgram(s.meshProg);
      gl.uniformMatrix4fv(s.mViewProj, false, viewProjMat);
      gl.uniformMatrix4fv(s.mView, false, viewMat);
      gl.uniformMatrix4fv(s.mLightVP, false, lightVPMat);
      gl.uniform3f(s.mCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
      gl.uniform3f(s.mSunDir, sunVec[0], sunVec[1], sunVec[2]);
      gl.uniform1f(s.mWinGlow, winGlow);

      const drawMeshInstance = (
        meshId: MeshId,
        model: Float32Array,
        material: MaterialKind,
        highlight: number,
        opacity: number,
      ): void => {
        const gm = s.meshes[meshId];
        if (!gm) return;
        if (!mat4NormalMatrix(normalMat3, model)) return;
        gl.uniformMatrix4fv(s.mModel, false, model);
        gl.uniformMatrix3fv(s.mNormalMat, false, normalMat3);
        gl.uniform1i(s.mMaterial, MATERIAL_CODE[material]);
        gl.uniform1f(s.mHighlight, highlight);
        gl.uniform1f(s.mOpacity, opacity);
        gl.bindVertexArray(gm.vao);
        gl.drawElements(gl.TRIANGLES, gm.indexCount, gl.UNSIGNED_SHORT, 0);
      };

      for (let i = 0; i < opaqueList.length; i++) {
        const inst = opaqueList[i];
        drawMeshInstance(inst.mesh, inst.model, inst.material, inst.highlight ?? 0, 1);
      }

      // 2г. Полупрозрачные шлейфы падения противовесов и ghost-превью
      // Пишем только в COLOR_ATTACHMENT0, сохраняя чистые нормали/глубину для Sobel!
      if (translucentList.length > 0 || trails.length > 0) {
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);

        for (let i = 0; i < trails.length; i++) {
          const tr = trails[i];
          const stretchY = 1 + Math.min(1.6, Math.abs(tr.vel[1]) * 0.14);
          mat4FromTRS(trailModelMat, tr.pos, identityQuat, [
            tr.scale * 0.72,
            tr.scale * 0.55 * stretchY,
            tr.scale * 0.72,
          ]);
          drawMeshInstance(
            'block',
            trailModelMat,
            'terracotta',
            0.35,
            Math.min(0.86, tr.intensity * 0.92),
          );
        }

        for (let i = 0; i < translucentList.length; i++) {
          const inst = translucentList[i];
          drawMeshInstance(
            inst.mesh,
            inst.model,
            inst.material,
            inst.highlight ?? 0,
            inst.opacity ?? 0.5,
          );
        }

        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      // ---------------------------------------------------------------
      // ПРОХОД 3: Пост-проход архитектурной обводки Sobel -> экран
      // ---------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);

      gl.useProgram(s.outlineProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.colorTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, s.normalTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, s.depthTex);

      gl.uniform2f(s.oTexelSize, 1 / width, 1 / height);
      gl.uniform1f(s.oNear, camera.near);
      gl.uniform1f(s.oFar, camera.far);

      gl.bindVertexArray(s.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    },

    dispose,
  };
}
