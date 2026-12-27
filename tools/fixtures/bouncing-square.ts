/**
 * Тестовая микро-игра Фазы 1 «Прыгающий квадрат» (docs/SPEC.md §7).
 * Нативный WebGL2 (GLSL ES 3.00), строго детерминированная физика и побитовая сериализация.
 */

import {
  BitReader,
  BitWriter,
  mulberry32,
  type CartridgeGame,
  type CartridgeMeta,
  type InputSnapshot,
} from '@playnewgame/cartridge-core';

const WIDTH = 960;
const HEIGHT = 540;
const HALF_SIZE = 44;
const PADDING = 24;
const ACCEL = 520;
const MAX_SPEED = 540;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform vec2 uPos;
uniform vec2 uVel;
uniform float uHalf;
uniform float uHue;

vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

void main() {
  // Координаты пикселя сверху вниз (0..960, 0..540)
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);

  // Глубокий графитовый фон с лёгким радиальным виньетированием и сеткой
  vec2 centered = (px - uRes * 0.5) / uRes.y;
  vec3 bg = mix(vec3(0.09, 0.12, 0.19), vec3(0.05, 0.07, 0.11), clamp(length(centered) * 1.15, 0.0, 1.0));

  vec2 grid = abs(fract(px / 48.0 - 0.5) - 0.5) / (1.0 / 48.0);
  float gridLine = 1.0 - smoothstep(0.0, 1.4, min(grid.x, grid.y));
  bg += vec3(0.05, 0.07, 0.11) * gridLine;

  // Внутренняя рамка арены
  vec2 borderDist = min(px - 24.0, (uRes - 24.0) - px);
  float border = 1.0 - smoothstep(0.0, 2.2, abs(min(borderDist.x, borderDist.y)));
  bg = mix(bg, vec3(0.24, 0.34, 0.48), border * 0.85);

  vec3 accent = hsv2rgb(vec3(uHue, 0.78, 0.96));

  // Мягкий шлейф по направлению движения (3 призрачных квадрата позади)
  vec3 col = bg;
  for (int i = 3; i >= 1; i--) {
    float f = float(i);
    vec2 trailPos = uPos - uVel * (0.022 * f);
    vec2 d = abs(px - trailPos) - vec2(uHalf * (1.0 - 0.07 * f));
    float mask = 1.0 - smoothstep(-1.5, 1.5, max(d.x, d.y));
    col = mix(col, accent * 0.65, mask * (0.28 / f));
  }

  // Тень под квадратом
  vec2 shD = abs(px - (uPos + vec2(8.0, 10.0))) - vec2(uHalf);
  float shadow = 1.0 - smoothstep(-2.0, 10.0, max(shD.x, shD.y));
  col *= (1.0 - shadow * 0.45);

  // Основной квадрат с фаской и светлым контуром
  vec2 sqD = abs(px - uPos) - vec2(uHalf);
  float sdf = max(sqD.x, sqD.y);
  if (sdf <= 1.5) {
    float aa = 1.0 - smoothstep(-1.0, 1.5, sdf);
    vec2 local = (px - uPos) / uHalf;
    float bevel = clamp(1.0 - max(abs(local.x), abs(local.y)), 0.0, 1.0);
    float light = 0.84 + 0.18 * (-local.x * 0.5 - local.y * 0.5);
    vec3 body = accent * light + vec3(0.14) * smoothstep(0.18, 0.0, bevel);
    float rim = 1.0 - smoothstep(0.0, 3.0, abs(sdf + 1.5));
    body = mix(body, vec3(0.98, 0.97, 0.94), rim * 0.7);
    col = mix(col, body, aa);
  }

  // Тонкий световой ореол вокруг квадрата
  float glow = exp(-max(sdf, 0.0) * 0.032) * 0.22;
  col += accent * glow;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2: failed to allocate shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${log}`);
  }
  return shader;
}

export function createGame(): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'test',
    title: 'Bouncing Square',
    version: 1,
    resolution: [WIDTH, HEIGHT],
    controlsHint: 'Arrows/WASD: nudge | Space: boost | R: restart | F9: Snap',
    tutorial:
      'Use Arrow keys or WASD to nudge the bouncing square and Space to boost speed.\nEvery wall bounce deterministically shifts the square hue.\nPress R to restart or F9 to save the live moment as a new .png cartridge.',
    touchControls: 'dpad',
  };

  let gl: WebGL2RenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let viewW = WIDTH;
  let viewH = HEIGHT;
  let uRes: WebGLUniformLocation | null = null;
  let uPos: WebGLUniformLocation | null = null;
  let uVel: WebGLUniformLocation | null = null;
  let uHalf: WebGLUniformLocation | null = null;
  let uHue: WebGLUniformLocation | null = null;

  // Сериализуемое детерминированное состояние (все float квантованы в Math.fround)
  let x = Math.fround(340);
  let y = Math.fround(215);
  let prevX = x;
  let prevY = y;
  let vx = Math.fround(270);
  let vy = Math.fround(195);
  let hue = Math.fround(0.08); // тёплый янтарно-коралловый
  let bounces = 3;
  let tick = 42;
  const rng = mulberry32(0x504e4731);

  return {
    meta,

    init(canvas: HTMLCanvasElement, _audio: AudioContext | null): void {
      const ctx = canvas.getContext('webgl2', { alpha: false, antialias: false });
      if (!ctx) {
        throw new Error('Bouncing Square requires WebGL2');
      }
      const vs = compileShader(ctx, ctx.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(ctx, ctx.FRAGMENT_SHADER, FRAG_SRC);
      const prog = ctx.createProgram();
      if (!prog) throw new Error('WebGL2: failed to create program');
      ctx.attachShader(prog, vs);
      ctx.attachShader(prog, fs);
      ctx.linkProgram(prog);
      ctx.deleteShader(vs);
      ctx.deleteShader(fs);
      if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
        const log = ctx.getProgramInfoLog(prog) ?? 'unknown link error';
        ctx.deleteProgram(prog);
        throw new Error(`WebGL2 program link failed: ${log}`);
      }

      gl = ctx;
      program = prog;
      vao = ctx.createVertexArray();
      uRes = ctx.getUniformLocation(prog, 'uRes');
      uPos = ctx.getUniformLocation(prog, 'uPos');
      uVel = ctx.getUniformLocation(prog, 'uVel');
      uHalf = ctx.getUniformLocation(prog, 'uHalf');
      uHue = ctx.getUniformLocation(prog, 'uHue');
    },

    loadDefaultState(): void {
      x = Math.fround(340);
      y = Math.fround(215);
      prevX = x;
      prevY = y;
      vx = Math.fround(270);
      vy = Math.fround(195);
      hue = Math.fround(0.08);
      bounces = 3;
      tick = 42;
      rng.state = 0x504e4731;
    },

    step(dt: number, input: InputSnapshot): void {
      prevX = x;
      prevY = y;

      const ax =
        (input.keysDown.has('ArrowRight') || input.keysDown.has('KeyD') ? 1 : 0) -
        (input.keysDown.has('ArrowLeft') || input.keysDown.has('KeyA') ? 1 : 0);
      const ay =
        (input.keysDown.has('ArrowDown') || input.keysDown.has('KeyS') ? 1 : 0) -
        (input.keysDown.has('ArrowUp') || input.keysDown.has('KeyW') ? 1 : 0);

      vx = Math.fround(vx + ax * ACCEL * dt);
      vy = Math.fround(vy + ay * ACCEL * dt);

      if (input.keysDown.has('Space')) {
        vx = Math.fround(vx * 1.02);
        vy = Math.fround(vy * 1.02);
      }

      const speed = Math.hypot(vx, vy);
      if (speed > MAX_SPEED) {
        const scale = MAX_SPEED / speed;
        vx = Math.fround(vx * scale);
        vy = Math.fround(vy * scale);
      }

      x = Math.fround(x + vx * dt);
      y = Math.fround(y + vy * dt);

      const minX = PADDING + HALF_SIZE;
      const maxX = WIDTH - PADDING - HALF_SIZE;
      const minY = PADDING + HALF_SIZE;
      const maxY = HEIGHT - PADDING - HALF_SIZE;

      let hit = false;
      if (x < minX) {
        x = Math.fround(minX + (minX - x));
        vx = Math.fround(Math.abs(vx));
        hit = true;
      } else if (x > maxX) {
        x = Math.fround(maxX - (x - maxX));
        vx = Math.fround(-Math.abs(vx));
        hit = true;
      }

      if (y < minY) {
        y = Math.fround(minY + (minY - y));
        vy = Math.fround(Math.abs(vy));
        hit = true;
      } else if (y > maxY) {
        y = Math.fround(maxY - (y - maxY));
        vy = Math.fround(-Math.abs(vy));
        hit = true;
      }

      if (hit) {
        bounces = (bounces + 1) & 0xffffff;
        hue = Math.fround((hue + rng.range(0.11, 0.29)) % 1);
      }
      tick = (tick + 1) >>> 0;
    },

    render(alpha: number): void {
      if (!gl || !program) return;
      const rx = prevX + (x - prevX) * alpha;
      const ry = prevY + (y - prevY) * alpha;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, viewW, viewH);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(uRes, WIDTH, HEIGHT);
      gl.uniform2f(uPos, rx, ry);
      gl.uniform2f(uVel, vx, vy);
      gl.uniform1f(uHalf, HALF_SIZE);
      gl.uniform1f(uHue, hue);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },

    resize(w: number, h: number): void {
      viewW = w;
      viewH = h;
    },

    serializeState(): Uint8Array {
      const w = new BitWriter(40);
      w.writeBits(meta.version, 8);
      w.writeBits(tick, 32);
      w.writeBits(bounces, 24);
      w.writeBits(rng.state, 32);
      w.writeFloat32(x);
      w.writeFloat32(y);
      w.writeFloat32(prevX);
      w.writeFloat32(prevY);
      w.writeFloat32(vx);
      w.writeFloat32(vy);
      w.writeFloat32(hue);
      return w.toUint8Array();
    },

    deserializeState(bytes: Uint8Array): void {
      const r = new BitReader(bytes);
      const ver = r.readBits(8);
      if (ver !== meta.version) {
        throw new Error(`Unsupported Bouncing Square state version: ${ver}`);
      }
      tick = r.readBits(32);
      bounces = r.readBits(24);
      rng.state = r.readBits(32);
      x = r.readFloat32();
      y = r.readFloat32();
      prevX = r.readFloat32();
      prevY = r.readFloat32();
      vx = r.readFloat32();
      vy = r.readFloat32();
      hue = r.readFloat32();
    },

    getDebugOverlayGeometry(): Float32Array {
      const l = x - HALF_SIZE;
      const r = x + HALF_SIZE;
      const t = y - HALF_SIZE;
      const b = y + HALF_SIZE;
      // 4 ребра квадрата + вектор скорости (сегменты [x0, y0, x1, y1])
      return new Float32Array([
        l,
        t,
        r,
        t,
        r,
        t,
        r,
        b,
        r,
        b,
        l,
        b,
        l,
        b,
        l,
        t,
        x,
        y,
        x + vx * 0.25,
        y + vy * 0.25,
      ]);
    },
  };
}
