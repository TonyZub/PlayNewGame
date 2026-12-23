/**
 * WebGL2-рендер картриджа №1 — Lamplight Pursuit.
 * Проход 1: полноэкранный 2D SDF с мягкими raymarched тенями, фактурой камня/туши и пылинками.
 * Проход 2: графические силуэты (герой с плащом и фонарём, преследователи с Verlet и бирюзовыми глазами,
 * колбы масла, сигнальный маяк и минималистичная шкала масла).
 *
 * Чистая функция кадра `LamplightRenderFrame` — никакого скрытого игрового состояния.
 */

import {
  bakePaperGrain,
  bakeStoneMasonry,
  normalMapFromHeight,
  uploadTexture2D,
} from '@playnewgame/proc-kit/tex-baker';
import {
  SOLID_BARRICADE,
  type LamplightRenderFrame,
  type LamplightRenderer,
  type RenderRect,
} from '../render-types';
import { EntityBatch, FLOATS_PER_VERTEX, buildHudEntities, buildWorldEntities } from './entities';
import {
  ENTITY_FRAG,
  ENTITY_VERT,
  FULLSCREEN_VERT,
  MAX_FLASKS,
  MAX_SOLIDS,
  MAX_STALKERS,
  SDF_SCENE_FRAG,
} from './shaders';

export type {
  LamplightRenderFrame,
  LamplightRenderer,
  RenderBeacon,
  RenderFlask,
  RenderHero,
  RenderRect,
  RenderStalker,
} from '../render-types';

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`Lamplight shader compile failed: ${log}`);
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
    throw new Error(`Lamplight program link failed: ${log}`);
  }
  return prog;
}

/**
 * Отбирает видимые и отбрасывающие тень прямоугольники в окне камеры + радиусе света,
 * упаковывая их в zero-alloc буферы для uniform-массивов 2D SDF-шейдера.
 */
export function packVisibleSolids(
  solids: readonly RenderRect[],
  cameraX: number,
  cameraY: number,
  viewW: number,
  viewH: number,
  margin: number,
  outBoxes: Float32Array,
  outMeta: Float32Array,
): number {
  const minX = cameraX - margin;
  const maxX = cameraX + viewW + margin;
  const minY = cameraY - margin;
  const maxY = cameraY + viewH + margin;

  let count = 0;
  for (let i = 0; i < solids.length && count < MAX_SOLIDS; i++) {
    const s = solids[i];
    if (s.kind === SOLID_BARRICADE && s.intact <= 0.05) continue;
    if (s.x + s.w < minX || s.x > maxX || s.y + s.h < minY || s.y > maxY) continue;
    const hw = s.w * 0.5;
    const hh = s.h * 0.5;
    outBoxes[count * 4] = s.x + hw;
    outBoxes[count * 4 + 1] = s.y + hh;
    outBoxes[count * 4 + 2] = hw;
    outBoxes[count * 4 + 3] = hh;
    outMeta[count * 2] = s.kind;
    outMeta[count * 2 + 1] = s.intact;
    count++;
  }
  return count;
}

interface GlState {
  gl: WebGL2RenderingContext;
  sdfProg: WebGLProgram;
  entProg: WebGLProgram;
  emptyVao: WebGLVertexArrayObject;
  entVao: WebGLVertexArrayObject;
  entVbo: WebGLBuffer;
  stoneTex: WebGLTexture;
  stoneNormTex: WebGLTexture;
  paperTex: WebGLTexture;
  // Uniforms Pass 1 (SDF)
  uRes: WebGLUniformLocation | null;
  uCamera: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uLantern: WebGLUniformLocation | null;
  uLantern2: WebGLUniformLocation | null;
  uSolidCount: WebGLUniformLocation | null;
  uSolids: WebGLUniformLocation | null;
  uSolidMeta: WebGLUniformLocation | null;
  uFlaskCount: WebGLUniformLocation | null;
  uFlasks: WebGLUniformLocation | null;
  uBeacon: WebGLUniformLocation | null;
  uStalkers: WebGLUniformLocation | null;
  // Uniforms Pass 2 (Entities)
  eRes: WebGLUniformLocation | null;
  eCamera: WebGLUniformLocation | null;
  eScreenSpace: WebGLUniformLocation | null;
}

/** Создаёт WebGL2-рендер для картриджа *Lamplight Pursuit*. */
export function createLamplightRenderer(): LamplightRenderer {
  let state: GlState | null = null;

  // Переиспользуемые zero-alloc буферы кадра
  const solidBoxes = new Float32Array(MAX_SOLIDS * 4);
  const solidMeta = new Float32Array(MAX_SOLIDS * 2);
  const flaskBuf = new Float32Array(MAX_FLASKS * 4);
  const stalkerBuf = new Float32Array(MAX_STALKERS * 4);
  const worldBatch = new EntityBatch();
  const hudBatch = new EntityBatch();

  const destroy = (): void => {
    if (!state) return;
    const { gl } = state;
    gl.deleteTexture(state.stoneTex);
    gl.deleteTexture(state.stoneNormTex);
    gl.deleteTexture(state.paperTex);
    gl.deleteBuffer(state.entVbo);
    gl.deleteVertexArray(state.emptyVao);
    gl.deleteVertexArray(state.entVao);
    gl.deleteProgram(state.sdfProg);
    gl.deleteProgram(state.entProg);
    state = null;
  };

  return {
    init(canvas: HTMLCanvasElement): void {
      destroy();
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        depth: false,
        stencil: false,
        antialias: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) {
        throw new Error('WebGL2 context is required for Lamplight Pursuit');
      }

      const sdfProg = linkProgram(gl, FULLSCREEN_VERT, SDF_SCENE_FRAG);
      const entProg = linkProgram(gl, ENTITY_VERT, ENTITY_FRAG);

      const emptyVao = gl.createVertexArray();
      const entVao = gl.createVertexArray();
      const entVbo = gl.createBuffer();
      if (!emptyVao || !entVao || !entVbo) {
        throw new Error('Failed to allocate WebGL2 VAO/VBO');
      }

      // Настройка атрибутов 2D-батча (9 float на вершину)
      gl.bindVertexArray(entVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, entVbo);
      gl.bufferData(gl.ARRAY_BUFFER, worldBatch.data.byteLength, gl.DYNAMIC_DRAW);
      const stride = FLOATS_PER_VERTEX * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 32);
      gl.bindVertexArray(null);

      // Процедурные бесшовные текстуры (запекаются один раз при init, < 25 мс)
      const stone = bakeStoneMasonry(256, 0x4c4d5031);
      const stoneNorm = normalMapFromHeight(stone.heightMap, 256, 256, 2.6);
      const paper = bakePaperGrain(256, 0x4c4d5032);

      const stoneTex = uploadTexture2D(gl, stone.rgba, 256, 256);
      const stoneNormTex = uploadTexture2D(gl, stoneNorm, 256, 256);
      const paperTex = uploadTexture2D(gl, paper.rgba, 256, 256);

      // Привязка сэмплеров к слотам 0, 1, 2
      gl.useProgram(sdfProg);
      gl.uniform1i(gl.getUniformLocation(sdfProg, 'uStoneTex'), 0);
      gl.uniform1i(gl.getUniformLocation(sdfProg, 'uStoneNorm'), 1);
      gl.uniform1i(gl.getUniformLocation(sdfProg, 'uPaperTex'), 2);

      state = {
        gl,
        sdfProg,
        entProg,
        emptyVao,
        entVao,
        entVbo,
        stoneTex,
        stoneNormTex,
        paperTex,
        uRes: gl.getUniformLocation(sdfProg, 'uRes'),
        uCamera: gl.getUniformLocation(sdfProg, 'uCamera'),
        uTime: gl.getUniformLocation(sdfProg, 'uTime'),
        uLantern: gl.getUniformLocation(sdfProg, 'uLantern'),
        uLantern2: gl.getUniformLocation(sdfProg, 'uLantern2'),
        uSolidCount: gl.getUniformLocation(sdfProg, 'uSolidCount'),
        uSolids: gl.getUniformLocation(sdfProg, 'uSolids[0]'),
        uSolidMeta: gl.getUniformLocation(sdfProg, 'uSolidMeta[0]'),
        uFlaskCount: gl.getUniformLocation(sdfProg, 'uFlaskCount'),
        uFlasks: gl.getUniformLocation(sdfProg, 'uFlasks[0]'),
        uBeacon: gl.getUniformLocation(sdfProg, 'uBeacon'),
        uStalkers: gl.getUniformLocation(sdfProg, 'uStalkers[0]'),
        eRes: gl.getUniformLocation(entProg, 'uRes'),
        eCamera: gl.getUniformLocation(entProg, 'uCamera'),
        eScreenSpace: gl.getUniformLocation(entProg, 'uScreenSpace'),
      };
    },

    render(frame: LamplightRenderFrame): void {
      if (!state) return;
      const s = state;
      const { gl } = s;
      const { width, height, cameraX, cameraY, hero, beacon } = frame;
      const time = (frame.tick + frame.alpha) / 60;

      gl.viewport(0, 0, width, height);

      // 1. Упаковываем видимые прямоугольники, колбы и преследователей
      const solidCount = packVisibleSolids(
        frame.solids,
        cameraX,
        cameraY,
        width,
        height,
        Math.max(220, hero.lanternRange * 0.75),
        solidBoxes,
        solidMeta,
      );

      const flaskCount = Math.min(frame.flasks.length, MAX_FLASKS);
      for (let i = 0; i < flaskCount; i++) {
        const f = frame.flasks[i];
        flaskBuf[i * 4] = f.x;
        flaskBuf[i * 4 + 1] = f.y;
        flaskBuf[i * 4 + 2] = f.collected ? 0 : 1;
        flaskBuf[i * 4 + 3] = f.bobPhase;
      }

      stalkerBuf.fill(0);
      const stalkerCount = Math.min(frame.stalkers.length, MAX_STALKERS);
      for (let i = 0; i < stalkerCount; i++) {
        const st = frame.stalkers[i];
        stalkerBuf[i * 4] = st.x;
        stalkerBuf[i * 4 + 1] = st.y;
        stalkerBuf[i * 4 + 2] = st.blindness;
        stalkerBuf[i * 4 + 3] = 1;
      }

      // 2. Проход 1: полноэкранный 2D SDF-свет, мягкие тени, камень/балки и пылинки
      gl.disable(gl.BLEND);
      gl.useProgram(s.sdfProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.stoneTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, s.stoneNormTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, s.paperTex);

      gl.uniform2f(s.uRes, width, height);
      gl.uniform2f(s.uCamera, cameraX, cameraY);
      gl.uniform1f(s.uTime, time);
      gl.uniform4f(
        s.uLantern,
        hero.lanternX,
        hero.lanternY,
        hero.lanternAngle,
        hero.lanternHalfCone,
      );
      gl.uniform4f(s.uLantern2, hero.lanternRange, hero.oil, hero.flicker, 0);
      gl.uniform1i(s.uSolidCount, solidCount);
      if (solidCount > 0) {
        gl.uniform4fv(s.uSolids, solidBoxes);
        gl.uniform2fv(s.uSolidMeta, solidMeta);
      }
      gl.uniform1i(s.uFlaskCount, flaskCount);
      if (flaskCount > 0) gl.uniform4fv(s.uFlasks, flaskBuf);
      gl.uniform4f(s.uBeacon, beacon.x, beacon.y, beacon.radius, beacon.lit);
      gl.uniform4fv(s.uStalkers, stalkerBuf);

      gl.bindVertexArray(s.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 3. Проход 2: графические силуэты мира + минималистичный HUD
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(s.entProg);
      gl.uniform2f(s.eRes, width, height);
      gl.uniform2f(s.eCamera, cameraX, cameraY);
      gl.bindVertexArray(s.entVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, s.entVbo);

      buildWorldEntities(worldBatch, frame);
      if (worldBatch.vertexCount > 0) {
        gl.uniform1f(s.eScreenSpace, 0);
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          0,
          worldBatch.data.subarray(0, worldBatch.vertexCount * FLOATS_PER_VERTEX),
        );
        gl.drawArrays(gl.TRIANGLES, 0, worldBatch.vertexCount);
      }

      buildHudEntities(hudBatch, frame);
      if (hudBatch.vertexCount > 0) {
        gl.uniform1f(s.eScreenSpace, 1);
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          0,
          hudBatch.data.subarray(0, hudBatch.vertexCount * FLOATS_PER_VERTEX),
        );
        gl.drawArrays(gl.TRIANGLES, 0, hudBatch.vertexCount);
      }

      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    },

    destroy,
  };
}
