/**
 * WebGL2 3D-рендер картриджа Horizon Drift (960×540, GLSL ES 3.00):
 *  1) Закатное градиентное небо золотого часа с диском солнца и слоистыми облаками;
 *  2) Бесконечный стилизованный террейн (кешируемая скользящая сетка по gridVersion)
 *     с песчаной фактурой tex-baker, длинными фиолетовыми тенями, мягкой контактной тенью
 *     под багги и бесшовной атмосферной дымкой горизонта;
 *  3) 3D-меши: раллийный багги, 4 вращающихся колеса, стоп-сигналы/нитро-сопла,
 *     обелиск и кристалл маяка, песчаные арки, скалы и кристаллы пустыни;
 *  4) Полупрозрачные 3D-эффекты: высокий бирюзовый столб маяка, ленты следов, шлейф пыли и нитро;
 *  5) Компактный векторный 2D HUD (компас маяка, таймер энергии, счёт, спидометр и нитро).
 */

import {
  mat3,
  mat4,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4NormalMatrix,
  mat4Perspective,
  vec3,
  vec3Normalize,
} from '@playnewgame/proc-kit/math3d';
import { bakeConcrete, uploadTexture2D } from '@playnewgame/proc-kit/tex-baker';
import type { HorizonMeshId, HorizonRenderFrame, HorizonRenderer, MeshData } from '../types';
import {
  FX3D_STRIDE_FLOATS,
  Fx3DBatch,
  HUD_STRIDE_FLOATS,
  HudBatch,
  buildHorizonFx3D,
  buildHorizonHud,
} from './fx-hud';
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

export type {
  BuggyRenderState,
  HorizonCameraState,
  HorizonHudState,
  HorizonMeshId,
  HorizonRenderFrame,
  HorizonRenderer,
  LandmarkInstance,
  MeshData,
  TerrainMeshData,
  TrailPoint,
} from '../types';

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`Horizon shader compile failed: ${log}`);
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
    throw new Error(`Horizon program link failed: ${log}`);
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
    throw new Error('Failed to allocate Horizon GPU mesh buffers');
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

interface GlState {
  gl: WebGL2RenderingContext;
  width: number;
  height: number;
  skyProg: WebGLProgram;
  terrainProg: WebGLProgram;
  meshProg: WebGLProgram;
  fxProg: WebGLProgram;
  hudProg: WebGLProgram;
  emptyVao: WebGLVertexArrayObject;
  meshes: Partial<Record<HorizonMeshId, GpuMesh>>;
  // Динамическая сетка террейна (перезаливается только при росте gridVersion!)
  terrainVao: WebGLVertexArrayObject;
  terrainPosBuf: WebGLBuffer;
  terrainNrmBuf: WebGLBuffer;
  terrainIdxBuf: WebGLBuffer;
  terrainIndexCount: number;
  terrainVertCapacity: number;
  terrainGridVersion: number;
  // Батчи FX и HUD
  fxVao: WebGLVertexArrayObject;
  fxVbo: WebGLBuffer;
  fxCapBytes: number;
  hudVao: WebGLVertexArrayObject;
  hudVbo: WebGLBuffer;
  hudCapBytes: number;
  sandTex: WebGLTexture;
  // Uniforms
  skyInvVP: WebGLUniformLocation | null;
  skyCamEye: WebGLUniformLocation | null;
  skySunDir: WebGLUniformLocation | null;
  skyBonusFlash: WebGLUniformLocation | null;
  tViewProj: WebGLUniformLocation | null;
  tCamEye: WebGLUniformLocation | null;
  tSunDir: WebGLUniformLocation | null;
  tBuggyPos: WebGLUniformLocation | null;
  tBuggyGroundY: WebGLUniformLocation | null;
  tBuggyYaw: WebGLUniformLocation | null;
  tBeaconPos: WebGLUniformLocation | null;
  tBeaconPulse: WebGLUniformLocation | null;
  mModel: WebGLUniformLocation | null;
  mViewProj: WebGLUniformLocation | null;
  mNormalMat: WebGLUniformLocation | null;
  mCamEye: WebGLUniformLocation | null;
  mSunDir: WebGLUniformLocation | null;
  mMaterial: WebGLUniformLocation | null;
  mTint: WebGLUniformLocation | null;
  mHighlight: WebGLUniformLocation | null;
  fxViewProj: WebGLUniformLocation | null;
  fxTime: WebGLUniformLocation | null;
  hudRes: WebGLUniformLocation | null;
}

/** Создаёт WebGL2 3D-рендер для картриджа *Horizon Drift*. */
export function createHorizonRenderer(): HorizonRenderer {
  let state: GlState | null = null;

  // Переиспользуемые матрицы и батчи (zero-alloc на 60 FPS)
  const viewMat = mat4();
  const projMat = mat4();
  const viewProjMat = mat4();
  const invViewProjMat = mat4();
  const normalMat3 = mat3();
  const sunVec = vec3();
  const fxBatch = new Fx3DBatch(2048);
  const hudBatch = new HudBatch(4096);

  const dispose = (): void => {
    if (!state) return;
    const { gl } = state;
    for (const id of Object.keys(state.meshes) as HorizonMeshId[]) {
      const m = state.meshes[id];
      if (m) deleteGpuMesh(gl, m);
    }
    gl.deleteTexture(state.sandTex);
    gl.deleteBuffer(state.terrainPosBuf);
    gl.deleteBuffer(state.terrainNrmBuf);
    gl.deleteBuffer(state.terrainIdxBuf);
    gl.deleteVertexArray(state.terrainVao);
    gl.deleteBuffer(state.fxVbo);
    gl.deleteVertexArray(state.fxVao);
    gl.deleteBuffer(state.hudVbo);
    gl.deleteVertexArray(state.hudVao);
    gl.deleteVertexArray(state.emptyVao);
    gl.deleteProgram(state.skyProg);
    gl.deleteProgram(state.terrainProg);
    gl.deleteProgram(state.meshProg);
    gl.deleteProgram(state.fxProg);
    gl.deleteProgram(state.hudProg);
    state = null;
  };

  return {
    init(canvas: HTMLCanvasElement, initialMeshes: Record<HorizonMeshId, MeshData>): void {
      dispose();
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        depth: true,
        stencil: false,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      if (!gl) {
        throw new Error('WebGL2 context is required for Horizon Drift');
      }

      const width = canvas.width || 960;
      const height = canvas.height || 540;

      const skyProg = linkProgram(gl, FULLSCREEN_VERT, SKY_FRAG);
      const terrainProg = linkProgram(gl, TERRAIN_VERT, TERRAIN_FRAG);
      const meshProg = linkProgram(gl, MESH_VERT, MESH_FRAG);
      const fxProg = linkProgram(gl, FX3D_VERT, FX3D_FRAG);
      const hudProg = linkProgram(gl, HUD_VERT, HUD_FRAG);

      const emptyVao = gl.createVertexArray();
      const terrainVao = gl.createVertexArray();
      const terrainPosBuf = gl.createBuffer();
      const terrainNrmBuf = gl.createBuffer();
      const terrainIdxBuf = gl.createBuffer();
      const fxVao = gl.createVertexArray();
      const fxVbo = gl.createBuffer();
      const hudVao = gl.createVertexArray();
      const hudVbo = gl.createBuffer();
      if (
        !emptyVao ||
        !terrainVao ||
        !terrainPosBuf ||
        !terrainNrmBuf ||
        !terrainIdxBuf ||
        !fxVao ||
        !fxVbo ||
        !hudVao ||
        !hudVbo
      ) {
        throw new Error('Failed to allocate Horizon WebGL2 objects');
      }

      // Статические процедурные 3D-меши (багги, 4 колеса, маяк, арки, скалы, кристаллы)
      const gpuMeshes: Partial<Record<HorizonMeshId, GpuMesh>> = {};
      for (const id of Object.keys(initialMeshes) as HorizonMeshId[]) {
        gpuMeshes[id] = createGpuMesh(gl, initialMeshes[id]);
      }

      // VAO динамической сетки террейна
      gl.bindVertexArray(terrainVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, terrainPosBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, terrainNrmBuf);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, terrainIdxBuf);

      // VAO 3D-эффектов (10 floats: pos3, color4, uv2, kind1)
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

      // VAO 2D HUD (10 floats: pos2, color4, local2, kind1, extra1)
      const hudCapBytes = 4096 * HUD_STRIDE_FLOATS * 4;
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

      // Процедурная фактура песка и песчаника (запекается один раз за ~2 мс!)
      const sand = bakeConcrete(256, 0x48525a31);
      const sandTex = uploadTexture2D(gl, sand.rgba, 256, 256);

      gl.useProgram(terrainProg);
      gl.uniform1i(gl.getUniformLocation(terrainProg, 'uSandTex'), 0);
      gl.useProgram(meshProg);
      gl.uniform1i(gl.getUniformLocation(meshProg, 'uSandTex'), 0);

      state = {
        gl,
        width,
        height,
        skyProg,
        terrainProg,
        meshProg,
        fxProg,
        hudProg,
        emptyVao,
        meshes: gpuMeshes,
        terrainVao,
        terrainPosBuf,
        terrainNrmBuf,
        terrainIdxBuf,
        terrainIndexCount: 0,
        terrainVertCapacity: 0,
        terrainGridVersion: -1,
        fxVao,
        fxVbo,
        fxCapBytes,
        hudVao,
        hudVbo,
        hudCapBytes,
        sandTex,
        skyInvVP: gl.getUniformLocation(skyProg, 'uInvViewProj'),
        skyCamEye: gl.getUniformLocation(skyProg, 'uCamEye'),
        skySunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
        skyBonusFlash: gl.getUniformLocation(skyProg, 'uBonusFlash'),
        tViewProj: gl.getUniformLocation(terrainProg, 'uViewProj'),
        tCamEye: gl.getUniformLocation(terrainProg, 'uCamEye'),
        tSunDir: gl.getUniformLocation(terrainProg, 'uSunDir'),
        tBuggyPos: gl.getUniformLocation(terrainProg, 'uBuggyPos'),
        tBuggyGroundY: gl.getUniformLocation(terrainProg, 'uBuggyGroundY'),
        tBuggyYaw: gl.getUniformLocation(terrainProg, 'uBuggyYaw'),
        tBeaconPos: gl.getUniformLocation(terrainProg, 'uBeaconPos'),
        tBeaconPulse: gl.getUniformLocation(terrainProg, 'uBeaconPulse'),
        mModel: gl.getUniformLocation(meshProg, 'uModel'),
        mViewProj: gl.getUniformLocation(meshProg, 'uViewProj'),
        mNormalMat: gl.getUniformLocation(meshProg, 'uNormalMat'),
        mCamEye: gl.getUniformLocation(meshProg, 'uCamEye'),
        mSunDir: gl.getUniformLocation(meshProg, 'uSunDir'),
        mMaterial: gl.getUniformLocation(meshProg, 'uMaterial'),
        mTint: gl.getUniformLocation(meshProg, 'uTint'),
        mHighlight: gl.getUniformLocation(meshProg, 'uHighlight'),
        fxViewProj: gl.getUniformLocation(fxProg, 'uViewProj'),
        fxTime: gl.getUniformLocation(fxProg, 'uTime'),
        hudRes: gl.getUniformLocation(hudProg, 'uRes'),
      };
    },

    render(frame: HorizonRenderFrame): void {
      if (!state) return;
      const s = state;
      const { gl, width, height } = s;
      const { camera, terrain, buggy, beacon, landmarks } = frame;

      // Матрицы камеры и солнца
      mat4LookAt(viewMat, camera.eye, camera.target, camera.up);
      mat4Perspective(projMat, camera.fovY, width / height, camera.near, camera.far);
      mat4Multiply(viewProjMat, projMat, viewMat);
      mat4Invert(invViewProjMat, viewProjMat);
      vec3Normalize(sunVec, frame.sunDir);

      // Обновляем GPU-буфер террейна ТОЛЬКО при сдвиге сетки (gridVersion)
      if (terrain.gridVersion !== s.terrainGridVersion) {
        s.terrainGridVersion = terrain.gridVersion;
        const posLen = terrain.positions.length;
        if (posLen !== s.terrainVertCapacity) {
          s.terrainVertCapacity = posLen;
          s.terrainIndexCount = terrain.indices.length;
          gl.bindVertexArray(s.terrainVao);
          gl.bindBuffer(gl.ARRAY_BUFFER, s.terrainPosBuf);
          gl.bufferData(gl.ARRAY_BUFFER, terrain.positions, gl.DYNAMIC_DRAW);
          gl.bindBuffer(gl.ARRAY_BUFFER, s.terrainNrmBuf);
          gl.bufferData(gl.ARRAY_BUFFER, terrain.normals, gl.DYNAMIC_DRAW);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, s.terrainIdxBuf);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, terrain.indices, gl.STATIC_DRAW);
        } else {
          gl.bindBuffer(gl.ARRAY_BUFFER, s.terrainPosBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, terrain.positions);
          gl.bindBuffer(gl.ARRAY_BUFFER, s.terrainNrmBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, terrain.normals);
        }
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      // ---------------------------------------------------------------
      // ПРОХОД 1: Закатное небо золотого часа + диск солнца
      // ---------------------------------------------------------------
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      gl.useProgram(s.skyProg);
      gl.uniformMatrix4fv(s.skyInvVP, false, invViewProjMat);
      gl.uniform3f(s.skyCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
      gl.uniform3f(s.skySunDir, sunVec[0], sunVec[1], sunVec[2]);
      gl.uniform1f(s.skyBonusFlash, frame.hud.bonusFlash);
      gl.bindVertexArray(s.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ---------------------------------------------------------------
      // ПРОХОД 2: Бесконечный стилизованный террейн + тень багги + дымка
      // ---------------------------------------------------------------
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.sandTex);

      if (s.terrainIndexCount > 0) {
        gl.useProgram(s.terrainProg);
        gl.uniformMatrix4fv(s.tViewProj, false, viewProjMat);
        gl.uniform3f(s.tCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
        gl.uniform3f(s.tSunDir, sunVec[0], sunVec[1], sunVec[2]);
        gl.uniform3f(s.tBuggyPos, buggy.pos[0], buggy.pos[1], buggy.pos[2]);
        gl.uniform1f(s.tBuggyGroundY, buggy.groundY);
        gl.uniform1f(s.tBuggyYaw, buggy.yaw);
        gl.uniform3f(s.tBeaconPos, beacon.pos[0], beacon.pos[1], beacon.pos[2]);
        gl.uniform1f(s.tBeaconPulse, beacon.pulse);
        gl.bindVertexArray(s.terrainVao);
        gl.drawElements(gl.TRIANGLES, s.terrainIndexCount, gl.UNSIGNED_SHORT, 0);
      }

      // ---------------------------------------------------------------
      // ПРОХОД 3: 3D-меши (ориентиры, маяк, багги и 4 вращающихся колеса)
      // ---------------------------------------------------------------
      gl.useProgram(s.meshProg);
      gl.uniformMatrix4fv(s.mViewProj, false, viewProjMat);
      gl.uniform3f(s.mCamEye, camera.eye[0], camera.eye[1], camera.eye[2]);
      gl.uniform3f(s.mSunDir, sunVec[0], sunVec[1], sunVec[2]);

      const drawMesh = (
        id: HorizonMeshId,
        model: Float32Array,
        material: number,
        tint = 0.5,
        highlight = 0,
      ): void => {
        const gm = s.meshes[id];
        if (!gm) return;
        if (!mat4NormalMatrix(normalMat3, model)) return;
        gl.uniformMatrix4fv(s.mModel, false, model);
        gl.uniformMatrix3fv(s.mNormalMat, false, normalMat3);
        gl.uniform1i(s.mMaterial, material);
        gl.uniform1f(s.mTint, tint);
        gl.uniform1f(s.mHighlight, highlight);
        gl.bindVertexArray(gm.vao);
        gl.drawElements(gl.TRIANGLES, gm.indexCount, gl.UNSIGNED_SHORT, 0);
      };

      // Ориентиры пустыни (арки, скалы, кристаллы)
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        drawMesh(lm.mesh, lm.model, lm.mesh === 'crystal' ? 7 : 6, lm.tint, 0);
      }

      // Целевой маяк (обелиск + вращающийся светящийся кристалл)
      drawMesh('beaconBase', beacon.baseModel, 4, 0, beacon.pulse);
      drawMesh('beaconCrystal', beacon.crystalModel, 5, 0, beacon.pulse);

      // Багги (корпус, каркас/спойлер, стоп-сигналы/нитро-сопла, 4 колеса)
      drawMesh('buggyBody', buggy.bodyModel, 0, 0, 0);
      drawMesh('buggyTrim', buggy.bodyModel, 1, 0, 0);
      drawMesh('buggyLights', buggy.bodyModel, 2, buggy.braking ? 1 : 0, buggy.nitroActive ? 1 : 0);
      for (let i = 0; i < 4; i++) {
        drawMesh('wheel', buggy.wheelModels[i], 3, 0, 0);
      }

      // ---------------------------------------------------------------
      // ПРОХОД 4: Полупрозрачные 3D-эффекты (столб маяка, следы, пыль, нитро)
      // ---------------------------------------------------------------
      buildHorizonFx3D(fxBatch, frame);
      if (fxBatch.vertexCount > 0) {
        const byteLen = fxBatch.vertexCount * FX3D_STRIDE_FLOATS * 4;
        const view = fxBatch.data.subarray(0, fxBatch.vertexCount * FX3D_STRIDE_FLOATS);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.CULL_FACE);
        gl.depthMask(false);

        gl.useProgram(s.fxProg);
        gl.uniformMatrix4fv(s.fxViewProj, false, viewProjMat);
        gl.uniform1f(s.fxTime, frame.elapsedTime);
        gl.bindVertexArray(s.fxVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.fxVbo);
        if (byteLen > s.fxCapBytes) {
          s.fxCapBytes = Math.max(byteLen, s.fxCapBytes * 2);
          gl.bufferData(gl.ARRAY_BUFFER, s.fxCapBytes, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
        gl.drawArrays(gl.TRIANGLES, 0, fxBatch.vertexCount);
        gl.depthMask(true);
      }

      // ---------------------------------------------------------------
      // ПРОХОД 5: Компактный закатный 2D HUD (компас, таймер, счёт, спидометр, нитро)
      // ---------------------------------------------------------------
      buildHorizonHud(hudBatch, frame, width, height);
      if (hudBatch.vertexCount > 0) {
        const byteLen = hudBatch.vertexCount * HUD_STRIDE_FLOATS * 4;
        const view = hudBatch.data.subarray(0, hudBatch.vertexCount * HUD_STRIDE_FLOATS);
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        gl.useProgram(s.hudProg);
        gl.uniform2f(s.hudRes, width, height);
        gl.bindVertexArray(s.hudVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.hudVbo);
        if (byteLen > s.hudCapBytes) {
          s.hudCapBytes = Math.max(byteLen, s.hudCapBytes * 2);
          gl.bufferData(gl.ARRAY_BUFFER, s.hudCapBytes, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
        gl.drawArrays(gl.TRIANGLES, 0, hudBatch.vertexCount);
      }
      gl.bindVertexArray(null);
    },

    dispose,
  };
}
