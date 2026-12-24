import { BOARD_H, BOARD_W, BOARD_X, BOARD_Y, HEIGHT, TILE, WIDTH, centerOf } from './layout';
import { COLS, ROWS, DX, DY, type SnakeState } from './state';

type Color = readonly [number, number, number];
function rgb(hex: number): Color {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
function tint(c: Color, m: number): Color {
  return [Math.min(1, c[0] * m), Math.min(1, c[1] * m), Math.min(1, c[2] * m)];
}
const BG = rgb(0x060b20);
const BOARD = rgb(0x080f29);
const GRID = rgb(0x34466b);
const EDGE = rgb(0x8296c0);
const WHITE = rgb(0xf7f8ff);
const MUTED = rgb(0x8393b8);
const HEAD = rgb(0x39ee8b);
const PALETTE = [0xff344d, 0xffd622, 0x8bf536, 0x16dbea, 0xa744f5].map(rgb);
const LEAF = rgb(0x64e438);
const STEM = rgb(0x9f6541);

const FONT: Record<string, string> = {
  A: '01110/11011/11011/11111/11011/11011/11011',
  B: '11110/11011/11011/11110/11011/11011/11110',
  C: '01111/11000/11000/11000/11000/11000/01111',
  D: '11110/11011/11011/11011/11011/11011/11110',
  E: '11111/11000/11000/11110/11000/11000/11111',
  F: '11111/11000/11000/11110/11000/11000/11000',
  G: '01111/11000/11000/11011/11011/11011/01111',
  H: '11011/11011/11011/11111/11011/11011/11011',
  I: '111/010/010/010/010/010/111',
  J: '00111/00011/00011/00011/11011/11011/01110',
  K: '11011/11011/11110/11100/11110/11011/11011',
  L: '11000/11000/11000/11000/11000/11000/11111',
  M: '10001/11011/11111/10101/10001/10001/10001',
  N: '11001/11001/11101/10111/10011/10011/10011',
  O: '01110/11011/11011/11011/11011/11011/01110',
  P: '11110/11011/11011/11110/11000/11000/11000',
  Q: '01110/11011/11011/11011/11011/11110/01111',
  R: '11110/11011/11011/11110/11100/11010/11011',
  S: '01111/11000/11000/01110/00011/00011/11110',
  T: '11111/00100/00100/00100/00100/00100/00100',
  U: '11011/11011/11011/11011/11011/11011/01110',
  V: '11011/11011/11011/11011/11011/01010/00100',
  W: '10001/10001/10001/10101/11111/11011/10001',
  X: '11011/11011/01010/00100/01010/11011/11011',
  Y: '11011/11011/01010/00100/00100/00100/00100',
  Z: '11111/00011/00110/01100/11000/11000/11111',
  '0': '01110/11011/11011/11011/11011/11011/01110',
  '1': '010/110/010/010/010/010/111',
  '2': '01110/11011/00011/00110/01100/11000/11111',
  '3': '11110/00011/00011/01110/00011/00011/11110',
  '4': '11011/11011/11011/11111/00011/00011/00011',
  '5': '11111/11000/11000/11110/00011/00011/11110',
  '6': '01111/11000/11000/11110/11011/11011/01110',
  '7': '11111/00011/00011/00110/01100/01100/01100',
  '8': '01110/11011/11011/01110/11011/11011/01110',
  '9': '01110/11011/11011/01111/00011/00011/11110',
  ':': '0/1/1/0/1/1/0',
  '-': '000/000/000/111/000/000/000',
  '/': '00001/00001/00010/00100/01000/10000/10000',
  ' ': '000/000/000/000/000/000/000',
};
const textWidth = (text: string, size: number): number =>
  [...text].reduce((w, c) => w + ((FONT[c]?.split('/')[0].length ?? 3) + 1) * size, 0) - size;

/** A compact solid-color triangle batch; all graphics are generated from geometry. */
class Shapes {
  readonly v: number[] = [];
  vertex(x: number, y: number, c: Color): void {
    this.v.push(x, y, ...c);
  }
  triangle(
    a: readonly [number, number],
    b: readonly [number, number],
    c: readonly [number, number],
    color: Color,
  ): void {
    this.vertex(...a, color);
    this.vertex(...b, color);
    this.vertex(...c, color);
  }
  rect(x: number, y: number, w: number, h: number, c: Color): void {
    this.triangle([x, y], [x + w, y], [x + w, y + h], c);
    this.triangle([x, y], [x + w, y + h], [x, y + h], c);
  }
  fan(x: number, y: number, points: [number, number][], c: Color): void {
    for (let i = 0; i < points.length; i++)
      this.triangle([x, y], points[i], points[(i + 1) % points.length], c);
  }
  round(x: number, y: number, w: number, h: number, radius: number, c: Color): void {
    const r = Math.min(radius, w / 2, h / 2);
    const centers = [
      [x + w - r, y + r],
      [x + w - r, y + h - r],
      [x + r, y + h - r],
      [x + r, y + r],
    ];
    const points: [number, number][] = [];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j <= 6; j++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 2 + (j * Math.PI) / 12;
        points.push([centers[i][0] + Math.cos(angle) * r, centers[i][1] + Math.sin(angle) * r]);
      }
    }
    this.fan(x + w / 2, y + h / 2, points, c);
  }
  ellipse(x: number, y: number, rx: number, ry: number, c: Color, rotation = 0): void {
    const points: [number, number][] = [];
    const cr = Math.cos(rotation),
      sr = Math.sin(rotation);
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI) / 16,
        px = Math.cos(a) * rx,
        py = Math.sin(a) * ry;
      points.push([x + px * cr - py * sr, y + px * sr + py * cr]);
    }
    this.fan(x, y, points, c);
  }
  line(x1: number, y1: number, x2: number, y2: number, w: number, c: Color): void {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len === 0) return;
    const dx = (-(y2 - y1) * w) / (2 * len),
      dy = ((x2 - x1) * w) / (2 * len);
    this.triangle([x1 + dx, y1 + dy], [x2 + dx, y2 + dy], [x2 - dx, y2 - dy], c);
    this.triangle([x1 + dx, y1 + dy], [x2 - dx, y2 - dy], [x1 - dx, y1 - dy], c);
  }
  text(text: string, x: number, y: number, size: number, color: Color | readonly Color[]): void {
    for (const [index, ch] of [...text].entries()) {
      const pattern = (FONT[ch] ?? FONT[' ']).split('/');
      const c =
        typeof color[0] === 'number'
          ? (color as Color)
          : ((color as readonly Color[])[index] ?? WHITE);
      for (const [row, line] of pattern.entries()) {
        // Batch each horizontal run of pixels into one quad.
        for (let i = 0; i < line.length; i++) {
          if (line[i] !== '1') continue;
          const start = i;
          while (i + 1 < line.length && line[i + 1] === '1') i++;
          this.rect(x + start * size, y + row * size, (i - start + 1) * size, size, c);
        }
      }
      x += (pattern[0].length + 1) * size;
    }
  }
}

function drawFruit(s: Shapes, p: number, id: number): void {
  const [x, y] = centerOf(p);
  const c = PALETTE[id];
  if (id === 0) {
    // apple
    s.ellipse(x - 7, y + 3, 12, 15, c, -0.18);
    s.ellipse(x + 7, y + 3, 12, 15, c, 0.18);
    s.ellipse(x - 10, y - 4, 3.7, 5.5, tint(c, 1.2), 0.6);
  } else if (id === 1) {
    // lemon
    s.ellipse(x, y + 1, 19, 13, c, -0.45);
    s.ellipse(x - 16, y + 9, 4.5, 3.8, c);
    s.ellipse(x + 16, y - 7, 4.5, 3.8, c);
    s.ellipse(x - 7, y - 5, 8, 3, tint(c, 1.13), -0.45);
  } else if (id === 2) {
    // pear
    s.ellipse(x, y + 8, 15, 13, c);
    s.ellipse(x, y - 2, 10.5, 14, c);
    s.ellipse(x - 5, y + 5, 4, 7, tint(c, 1.15), 0.35);
  } else if (id === 3) {
    // blueberry
    s.ellipse(x, y + 1, 16, 16, c);
    s.ellipse(x - 6, y - 6, 5, 4, tint(c, 1.15), -0.7);
    const star: [number, number][] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 5.5 : 2.4;
      star.push([x + Math.cos(a) * r, y - 12 + Math.sin(a) * r]);
    }
    s.fan(x, y - 12, star, rgb(0x167294));
  } else {
    // grape bunch
    for (const [px, py] of [
      [-11, -4],
      [0, -6],
      [11, -4],
      [-6, 5],
      [6, 5],
      [0, 14],
    ]) {
      s.ellipse(x + px, y + py, 8, 8, c);
      s.ellipse(x + px - 2, y + py - 2, 2, 2, tint(c, 1.22));
    }
  }
  s.line(x - 1, y - 13, x - 4, y - 19, 2.5, STEM);
  s.ellipse(x + 5, y - 16, 7, 3.7, LEAF, -0.48);
}

const VS = `#version 300 es
in vec2 aPosition; in vec3 aColor; out vec3 vColor;
void main(){ gl_Position=vec4(aPosition.x/480.0-1.0,1.0-aPosition.y/270.0,0.0,1.0); vColor=aColor; }`;
const FS = `#version 300 es
precision mediump float; in vec3 vColor; out vec4 fragColor;
void main(){fragColor=vec4(vColor,1.0);}`;

function shader(gl: WebGL2RenderingContext, kind: number, src: string): WebGLShader {
  const sh = gl.createShader(kind);
  if (!sh) throw new Error('Unable to create shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(sh) ?? 'Shader compile failure');
  return sh;
}

export class SnakeRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly buffer: WebGLBuffer;
  private readonly vao: WebGLVertexArrayObject;
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('Chroma Snake requires WebGL2');
    this.gl = gl;
    const program = gl.createProgram(),
      buffer = gl.createBuffer(),
      vao = gl.createVertexArray();
    if (!program || !buffer || !vao) throw new Error('Could not allocate renderer');
    this.program = program;
    this.buffer = buffer;
    this.vao = vao;
    const vs = shader(gl, gl.VERTEX_SHADER, VS),
      fs = shader(gl, gl.FRAGMENT_SHADER, FS);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? 'Shader link failure');
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const pos = gl.getAttribLocation(program, 'aPosition'),
      color = gl.getAttribLocation(program, 'aColor');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(color);
    gl.vertexAttribPointer(color, 3, gl.FLOAT, false, 20, 8);
  }
  render(state: SnakeState): void {
    const s = new Shapes();
    s.round(
      BOARD_X - 3,
      BOARD_Y - 3,
      BOARD_W + 6,
      BOARD_H + 6,
      10,
      state.status === 1 ? rgb(0xb55874) : EDGE,
    );
    s.round(BOARD_X, BOARD_Y, BOARD_W, BOARD_H, 7, BOARD);
    for (let x = 1; x < COLS; x++) s.rect(BOARD_X + x * TILE - 0.65, BOARD_Y, 1.3, BOARD_H, GRID);
    for (let y = 1; y < ROWS; y++) s.rect(BOARD_X, BOARD_Y + y * TILE - 0.65, BOARD_W, 1.3, GRID);

    s.text('SCORE: ' + state.score, BOARD_X, 16, 2.55, WHITE);
    const title = 'CHROMA SNAKE';
    s.text(title, (WIDTH - textWidth(title, 3.8)) / 2, 10, 3.8, [
      PALETTE[0],
      PALETTE[1],
      PALETTE[2],
      PALETTE[3],
      PALETTE[4],
      rgb(0xf16dc5),
      WHITE,
      WHITE,
      WHITE,
      WHITE,
      WHITE,
      WHITE,
      WHITE,
    ]);
    const hint = 'ARROWS / WASD  -  TAP OR SWIPE';
    s.text(hint, (WIDTH - textWidth(hint, 1.5)) / 2, 521, 1.5, MUTED);
    const length = 'LENGTH: ' + state.body.length;
    s.text(length, BOARD_X + BOARD_W - textWidth(length, 1.5), 521, 1.5, MUTED);

    for (const fruit of state.fruits) drawFruit(s, fruit.cell, fruit.color);
    for (let i = state.body.length - 1; i >= 0; i--) {
      const [x, y] = centerOf(state.body[i]);
      const color = i === 0 ? HEAD : PALETTE[state.colors[i - 1]];
      const size = TILE - 5.5;
      s.round(x - size / 2, y - size / 2 + 1, size, size, 11, tint(color, 0.65));
      s.round(x - size / 2, y - size / 2 - 1, size, size - 2, 11, color);
      if (i === 0) {
        const dx = DX[state.direction],
          dy = DY[state.direction];
        for (const offset of [-10, 10]) {
          const ex = x + offset,
            ey = y - 4;
          s.ellipse(ex, ey, 8, 8, WHITE);
          s.ellipse(ex + dx * 3, ey + dy * 3, 4.6, 4.6, rgb(0x090e20));
        }
      }
    }
    const gl = this.gl;
    gl.viewport(0, 0, WIDTH, HEIGHT);
    gl.clearColor(...BG, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.v), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, s.v.length / 5);
  }
}
