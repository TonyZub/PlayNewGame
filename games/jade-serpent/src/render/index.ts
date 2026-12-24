/**
 * WebGL2 2D-рендер картриджа Jade Serpent (960×540, GLSL ES 3.00):
 *  1) Резной тёплый храмовый камень (tex-baker: stone + normalMap + paper) с нефритово-золотой рамкой;
 *  2) Кешированный углублённый каменный желоб сплайн-трассы с рельефной тенью и эффектами Slow/Reverse/Danger;
 *  3) Портал, золотой череп-приёмник, линия прицела и поворачивающийся идол-пушка;
 *  4) Глянцевые 3D-шары со сферическим освещением, катящимися резными символами 6 цветов и свечением спецшаров;
 *  5) Эффекты взрывов/искр комбо и компактный векторный HUD (уровень, прогресс, счёт, комбо).
 */

import {
  bakePaperGrain,
  bakeStoneMasonry,
  normalMapFromHeight,
  uploadTexture2D,
} from '@playnewgame/proc-kit/tex-baker';
import type { JadeRenderFrame, JadeRenderer } from '../render-types';
import {
  BALL_STRIDE_FLOATS,
  BallBatch,
  SHAPE_STRIDE_FLOATS,
  ShapeBatch,
  TRACK_STRIDE_FLOATS,
  buildJadeFrameBatches,
  buildTrackMesh,
} from './geometry';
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

export type {
  JadeRenderFrame,
  JadeRenderer,
  RenderJadeBurst,
  RenderJadeOrb,
  RenderJadeShooter,
  RenderJadeShot,
} from '../render-types';

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`Jade shader compile failed: ${log}`);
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
    throw new Error(`Jade program link failed: ${log}`);
  }
  return prog;
}

interface GlState {
  gl: WebGL2RenderingContext;
  bgProg: WebGLProgram;
  trackProg: WebGLProgram;
  ballProg: WebGLProgram;
  shapeProg: WebGLProgram;
  emptyVao: WebGLVertexArrayObject;
  trackVao: WebGLVertexArrayObject;
  trackVbo: WebGLBuffer;
  trackVertCount: number;
  cachedTrackKey: string;
  ballVao: WebGLVertexArrayObject;
  ballVbo: WebGLBuffer;
  ballCapBytes: number;
  shapeVao: WebGLVertexArrayObject;
  shapeVbo: WebGLBuffer;
  shapeCapBytes: number;
  stoneTex: WebGLTexture;
  stoneNormTex: WebGLTexture;
  paperTex: WebGLTexture;
  // Uniforms
  bgRes: WebGLUniformLocation | null;
  bgTime: WebGLUniformLocation | null;
  bgSlow: WebGLUniformLocation | null;
  bgReverse: WebGLUniformLocation | null;
  bgSkullPos: WebGLUniformLocation | null;
  bgShooterPos: WebGLUniformLocation | null;
  bgDanger: WebGLUniformLocation | null;
  trRes: WebGLUniformLocation | null;
  trTime: WebGLUniformLocation | null;
  trLen: WebGLUniformLocation | null;
  trSlow: WebGLUniformLocation | null;
  trReverse: WebGLUniformLocation | null;
  trDanger: WebGLUniformLocation | null;
  bRes: WebGLUniformLocation | null;
  bTime: WebGLUniformLocation | null;
  sRes: WebGLUniformLocation | null;
}

/** Создаёт WebGL2-рендер для картриджа *Jade Serpent*. */
export function createJadeRenderer(): JadeRenderer {
  let state: GlState | null = null;
  const underShapes = new ShapeBatch(4096);
  const balls = new BallBatch(256);
  const overShapes = new ShapeBatch(4096);

  const destroy = (): void => {
    if (!state) return;
    const { gl } = state;
    gl.deleteTexture(state.stoneTex);
    gl.deleteTexture(state.stoneNormTex);
    gl.deleteTexture(state.paperTex);
    gl.deleteBuffer(state.trackVbo);
    gl.deleteBuffer(state.ballVbo);
    gl.deleteBuffer(state.shapeVbo);
    gl.deleteVertexArray(state.emptyVao);
    gl.deleteVertexArray(state.trackVao);
    gl.deleteVertexArray(state.ballVao);
    gl.deleteVertexArray(state.shapeVao);
    gl.deleteProgram(state.bgProg);
    gl.deleteProgram(state.trackProg);
    gl.deleteProgram(state.ballProg);
    gl.deleteProgram(state.shapeProg);
    state = null;
  };

  const drawShapeBatch = (s: GlState, batch: ShapeBatch): void => {
    if (batch.vertexCount === 0) return;
    const { gl } = s;
    const byteLen = batch.vertexCount * SHAPE_STRIDE_FLOATS * 4;
    const view = batch.data.subarray(0, batch.vertexCount * SHAPE_STRIDE_FLOATS);
    gl.bindVertexArray(s.shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.shapeVbo);
    if (byteLen > s.shapeCapBytes) {
      s.shapeCapBytes = Math.max(byteLen, s.shapeCapBytes * 2);
      gl.bufferData(gl.ARRAY_BUFFER, s.shapeCapBytes, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
    gl.drawArrays(gl.TRIANGLES, 0, batch.vertexCount);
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
        throw new Error('WebGL2 context is required for Jade Serpent');
      }

      const bgProg = linkProgram(gl, FULLSCREEN_VERT, BG_FRAG);
      const trackProg = linkProgram(gl, TRACK_VERT, TRACK_FRAG);
      const ballProg = linkProgram(gl, BALL_VERT, BALL_FRAG);
      const shapeProg = linkProgram(gl, SHAPE_VERT, SHAPE_FRAG);

      const emptyVao = gl.createVertexArray();
      const trackVao = gl.createVertexArray();
      const trackVbo = gl.createBuffer();
      const ballVao = gl.createVertexArray();
      const ballVbo = gl.createBuffer();
      const shapeVao = gl.createVertexArray();
      const shapeVbo = gl.createBuffer();
      if (!emptyVao || !trackVao || !trackVbo || !ballVao || !ballVbo || !shapeVao || !shapeVbo) {
        throw new Error('Failed to allocate Jade WebGL2 buffers');
      }

      // VAO 1: Желоб трассы (6 floats: x, y, side, arc, tx, ty)
      const tStride = TRACK_STRIDE_FLOATS * 4;
      gl.bindVertexArray(trackVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, trackVbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, tStride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, tStride, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, tStride, 12);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, tStride, 16);

      // VAO 2: 3D-шары (9 floats: x, y, lx, ly, color, special, roll, angle, flash)
      const ballCapBytes = 256 * 6 * BALL_STRIDE_FLOATS * 4;
      const bStride = BALL_STRIDE_FLOATS * 4;
      gl.bindVertexArray(ballVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, ballVbo);
      gl.bufferData(gl.ARRAY_BUFFER, ballCapBytes, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, bStride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, bStride, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, bStride, 16);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, bStride, 24);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, bStride, 32);

      // VAO 3: Векторные формы/FX/HUD (10 floats: x, y, r, g, b, a, lx, ly, kind, extra)
      const shapeCapBytes = 8192 * SHAPE_STRIDE_FLOATS * 4;
      const sStride = SHAPE_STRIDE_FLOATS * 4;
      gl.bindVertexArray(shapeVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, shapeVbo);
      gl.bufferData(gl.ARRAY_BUFFER, shapeCapBytes, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, sStride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, sStride, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, sStride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, sStride, 32);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, sStride, 36);
      gl.bindVertexArray(null);

      // Запекаем бесшовные процедурные фактуры камня и рельефа один раз при init (~5 мс суммарно)
      const stone = bakeStoneMasonry(256, 0x4a444531);
      const stoneNorm = normalMapFromHeight(stone.heightMap, 256, 256, 2.2);
      const paper = bakePaperGrain(256, 0x4a444532);
      const stoneTex = uploadTexture2D(gl, stone.rgba, 256, 256);
      const stoneNormTex = uploadTexture2D(gl, stoneNorm, 256, 256);
      const paperTex = uploadTexture2D(gl, paper.rgba, 256, 256);

      gl.useProgram(bgProg);
      gl.uniform1i(gl.getUniformLocation(bgProg, 'uStoneTex'), 0);
      gl.uniform1i(gl.getUniformLocation(bgProg, 'uStoneNorm'), 1);
      gl.uniform1i(gl.getUniformLocation(bgProg, 'uPaperTex'), 2);

      state = {
        gl,
        bgProg,
        trackProg,
        ballProg,
        shapeProg,
        emptyVao,
        trackVao,
        trackVbo,
        trackVertCount: 0,
        cachedTrackKey: '',
        ballVao,
        ballVbo,
        ballCapBytes,
        shapeVao,
        shapeVbo,
        shapeCapBytes,
        stoneTex,
        stoneNormTex,
        paperTex,
        bgRes: gl.getUniformLocation(bgProg, 'uRes'),
        bgTime: gl.getUniformLocation(bgProg, 'uTime'),
        bgSlow: gl.getUniformLocation(bgProg, 'uSlow'),
        bgReverse: gl.getUniformLocation(bgProg, 'uReverse'),
        bgSkullPos: gl.getUniformLocation(bgProg, 'uSkullPos'),
        bgShooterPos: gl.getUniformLocation(bgProg, 'uShooterPos'),
        bgDanger: gl.getUniformLocation(bgProg, 'uDanger'),
        trRes: gl.getUniformLocation(trackProg, 'uRes'),
        trTime: gl.getUniformLocation(trackProg, 'uTime'),
        trLen: gl.getUniformLocation(trackProg, 'uTrackLen'),
        trSlow: gl.getUniformLocation(trackProg, 'uSlow'),
        trReverse: gl.getUniformLocation(trackProg, 'uReverse'),
        trDanger: gl.getUniformLocation(trackProg, 'uDanger'),
        bRes: gl.getUniformLocation(ballProg, 'uRes'),
        bTime: gl.getUniformLocation(ballProg, 'uTime'),
        sRes: gl.getUniformLocation(shapeProg, 'uRes'),
      };
    },

    render(frame: JadeRenderFrame): void {
      if (!state) return;
      const s = state;
      const { gl } = s;
      const time = (frame.tick + frame.alpha) / 60;

      // Кешируем геометрию каменного желоба при смене уровня/сплайна
      const pts = frame.trackPoints;
      const trackKey =
        pts.length >= 4
          ? `${frame.levelIndex}:${pts.length}:${pts[0].toFixed(1)}:${pts[pts.length - 1].toFixed(1)}`
          : 'empty';
      if (trackKey !== s.cachedTrackKey) {
        s.cachedTrackKey = trackKey;
        const orbRad = frame.orbs.length > 0 ? frame.orbs[0].radius : 16;
        const trackVerts = buildTrackMesh(pts, orbRad * 1.46);
        s.trackVertCount = trackVerts.length / TRACK_STRIDE_FLOATS;
        gl.bindBuffer(gl.ARRAY_BUFFER, s.trackVbo);
        gl.bufferData(gl.ARRAY_BUFFER, trackVerts, gl.STATIC_DRAW);
      }

      gl.viewport(0, 0, frame.width, frame.height);

      // ПРОХОД 1: Храмовый резной камень + нефритово-золотая рамка
      gl.disable(gl.BLEND);
      gl.useProgram(s.bgProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.stoneTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, s.stoneNormTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, s.paperTex);

      gl.uniform2f(s.bgRes, frame.width, frame.height);
      gl.uniform1f(s.bgTime, time);
      gl.uniform1f(s.bgSlow, frame.slowTimer);
      gl.uniform1f(s.bgReverse, frame.reverseTimer);
      gl.uniform2f(s.bgSkullPos, frame.skullX, frame.skullY);
      gl.uniform2f(s.bgShooterPos, frame.shooter.x, frame.shooter.y);
      gl.uniform1f(s.bgDanger, frame.skullDanger);

      gl.bindVertexArray(s.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ПРОХОД 2: Углублённый каменный желоб сплайн-трассы
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      if (s.trackVertCount > 0) {
        gl.useProgram(s.trackProg);
        gl.uniform2f(s.trRes, frame.width, frame.height);
        gl.uniform1f(s.trTime, time);
        gl.uniform1f(s.trLen, frame.trackLength);
        gl.uniform1f(s.trSlow, frame.slowTimer);
        gl.uniform1f(s.trReverse, frame.reverseTimer);
        gl.uniform1f(s.trDanger, frame.skullDanger);
        gl.bindVertexArray(s.trackVao);
        gl.drawArrays(gl.TRIANGLES, 0, s.trackVertCount);
      }

      // Собираем векторные и сферические батчи кадра
      buildJadeFrameBatches(underShapes, balls, overShapes, frame);

      // ПРОХОД 3: Портал, золотой череп, линия прицела, идол-пушка
      gl.useProgram(s.shapeProg);
      gl.uniform2f(s.sRes, frame.width, frame.height);
      drawShapeBatch(s, underShapes);

      // ПРОХОД 4: Все глянцевые 3D-шары (цепочка, снаряды, заряд и следующий шар идола)
      if (balls.vertexCount > 0) {
        const byteLen = balls.vertexCount * BALL_STRIDE_FLOATS * 4;
        const view = balls.data.subarray(0, balls.vertexCount * BALL_STRIDE_FLOATS);
        gl.useProgram(s.ballProg);
        gl.uniform2f(s.bRes, frame.width, frame.height);
        gl.uniform1f(s.bTime, time);
        gl.bindVertexArray(s.ballVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.ballVbo);
        if (byteLen > s.ballCapBytes) {
          s.ballCapBytes = Math.max(byteLen, s.ballCapBytes * 2);
          gl.bufferData(gl.ARRAY_BUFFER, s.ballCapBytes, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
        gl.drawArrays(gl.TRIANGLES, 0, balls.vertexCount);
      }

      // ПРОХОД 5: Хвосты снарядов, кольца/искры комбо-взрывов и компактный HUD
      gl.useProgram(s.shapeProg);
      gl.uniform2f(s.sRes, frame.width, frame.height);
      drawShapeBatch(s, overShapes);
      gl.bindVertexArray(null);
    },

    destroy,
  };
}
