import { FOCAL, HEIGHT, LOW_H, LOW_W, MAP_H, MAP_W, MAX_SPRITES, VIEW_H, WIDTH } from './levels';
import { SCENE_FRAGMENT, SCENE_VERTEX, UI_FRAGMENT, UI_VERTEX } from './shaders';
import type { WardState } from './state';

type Color = readonly [number, number, number];
type Point = readonly [number, number];
const rgb = (n: number): Color => [
  ((n >> 16) & 255) / 255,
  ((n >> 8) & 255) / 255,
  (n & 255) / 255,
];
const CREAM = rgb(0xd9c7a4),
  AMBER = rgb(0xeb801c),
  MUTED = rgb(0x898d73),
  GREEN = rgb(0x75dc9b);
const FONT: Record<string, string> = {
  A: '01110/10001/10001/11111/10001/10001/10001',
  B: '11110/10001/10001/11110/10001/10001/11110',
  C: '01111/10000/10000/10000/10000/10000/01111',
  D: '11110/10001/10001/10001/10001/10001/11110',
  E: '11111/10000/10000/11110/10000/10000/11111',
  F: '11111/10000/10000/11110/10000/10000/10000',
  G: '01111/10000/10000/10111/10001/10001/01111',
  H: '10001/10001/10001/11111/10001/10001/10001',
  I: '111/010/010/010/010/010/111',
  J: '00111/00010/00010/00010/10010/10010/01100',
  K: '10001/10010/10100/11000/10100/10010/10001',
  L: '10000/10000/10000/10000/10000/10000/11111',
  M: '10001/11011/10101/10101/10001/10001/10001',
  N: '10001/11001/10101/10011/10001/10001/10001',
  O: '01110/10001/10001/10001/10001/10001/01110',
  P: '11110/10001/10001/11110/10000/10000/10000',
  Q: '01110/10001/10001/10001/10101/10010/01101',
  R: '11110/10001/10001/11110/10100/10010/10001',
  S: '01111/10000/10000/01110/00001/00001/11110',
  T: '11111/00100/00100/00100/00100/00100/00100',
  U: '10001/10001/10001/10001/10001/10001/01110',
  V: '10001/10001/10001/10001/10001/01010/00100',
  W: '10001/10001/10001/10101/10101/11011/10001',
  X: '10001/10001/01010/00100/01010/10001/10001',
  Y: '10001/10001/01010/00100/00100/00100/00100',
  Z: '11111/00001/00010/00100/01000/10000/11111',
  '0': '01110/10001/10011/10101/11001/10001/01110',
  '1': '010/110/010/010/010/010/111',
  '2': '01110/10001/00001/00010/00100/01000/11111',
  '3': '11110/00001/00001/01110/00001/00001/11110',
  '4': '10010/10010/10010/11111/00010/00010/00010',
  '5': '11111/10000/10000/11110/00001/00001/11110',
  '6': '01110/10000/10000/11110/10001/10001/01110',
  '7': '11111/00001/00010/00100/01000/01000/01000',
  '8': '01110/10001/10001/01110/10001/10001/01110',
  '9': '01110/10001/10001/01111/00001/00001/01110',
  ':': '0/1/1/0/1/1/0',
  '-': '000/000/000/111/000/000/000',
  ' ': '000/000/000/000/000/000/000',
};
function measure(text: string, scale = 1): number {
  return (
    Array.from(text).reduce(
      (n, c) => n + ((FONT[c] ?? FONT[' ']).split('/')[0].length + 1) * scale,
      0,
    ) - scale
  );
}
class Batch {
  readonly verts: number[] = [];
  vertex(p: Point, c: Color): void {
    this.verts.push(p[0], p[1], ...c);
  }
  tri(a: Point, b: Point, c: Point, color: Color): void {
    this.vertex(a, color);
    this.vertex(b, color);
    this.vertex(c, color);
  }
  poly(points: readonly Point[], c: Color): void {
    for (let i = 1; i < points.length - 1; i++) this.tri(points[0], points[i], points[i + 1], c);
  }
  rect(x: number, y: number, w: number, h: number, c: Color): void {
    this.poly(
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      c,
    );
  }
  text(text: string, x: number, y: number, scale: number, c: Color): void {
    for (const ch of text) {
      const pattern = (FONT[ch] ?? FONT[' ']).split('/');
      for (let j = 0; j < pattern.length; j++)
        for (let i = 0; i < pattern[j].length; i++) {
          if (pattern[j][i] === '1') this.rect(x + i * scale, y + j * scale, scale, scale, c);
        }
      x += (pattern[0].length + 1) * scale;
    }
  }
  center(text: string, x: number, y: number, scale: number, c: Color): void {
    this.text(text, Math.round(x - measure(text, scale) / 2), y, scale, c);
  }
}

function drawHUD(b: Batch, s: WardState): void {
  const ox = Math.round(s.moving ? Math.sin((s.walkPhase * Math.PI) / 128) * 3 : 0);
  const oy = Math.round(
    (s.moving ? Math.abs(Math.sin((s.walkPhase * Math.PI) / 128)) * 2 : 0) + s.muzzle * 0.8,
  );
  const x = 160 + ox,
    y = oy;
  const polygon = (points: readonly Point[], color: number) =>
    b.poly(
      points.map(([px, py]) => [x + px, y + py]),
      rgb(color),
    );
  const rect = (rx: number, ry: number, w: number, h: number, c: number) =>
    b.rect(x + rx, y + ry, w, h, rgb(c));
  // Angular fictional industrial emitter and gloved hands.
  polygon(
    [
      [-32, 160],
      [-25, 148],
      [-16, 141],
      [-11, 160],
    ],
    0x222321,
  );
  polygon(
    [
      [32, 160],
      [25, 148],
      [16, 141],
      [11, 160],
    ],
    0x222321,
  );
  polygon(
    [
      [-30, 160],
      [-23, 148],
      [-18, 146],
      [-13, 160],
    ],
    0x79684c,
  );
  polygon(
    [
      [30, 160],
      [23, 148],
      [18, 146],
      [13, 160],
    ],
    0x756247,
  );
  polygon(
    [
      [-23, 160],
      [-21, 135],
      [-15, 114],
      [-8, 105],
      [8, 105],
      [15, 114],
      [21, 135],
      [23, 160],
    ],
    0x101513,
  );
  polygon(
    [
      [-20, 160],
      [-18, 135],
      [-12, 114],
      [-7, 108],
      [7, 108],
      [12, 114],
      [18, 135],
      [20, 160],
    ],
    0x36463f,
  );
  polygon(
    [
      [-19, 152],
      [-16, 135],
      [-10, 117],
      [-7, 121],
      [-12, 143],
      [-12, 160],
    ],
    0x65726b,
  );
  polygon(
    [
      [19, 152],
      [16, 135],
      [10, 117],
      [7, 121],
      [12, 143],
      [12, 160],
    ],
    0x1c2926,
  );
  polygon(
    [
      [-11, 160],
      [-10, 130],
      [-7, 117],
      [7, 117],
      [10, 130],
      [11, 160],
    ],
    0x171e1a,
  );
  rect(-4, 101, 8, 7, 0x151c18);
  rect(-3, 102, 6, 4, 0x6c7971);
  rect(-2, 103, 4, 3, 0x293a32);
  polygon(
    [
      [-9, 109],
      [-7, 111],
      [7, 111],
      [9, 109],
      [8, 105],
      [-8, 105],
    ],
    0x37473d,
  );
  rect(-8, 112, 16, 3, 0x1b2320);
  for (let i = 0; i < 3; i++) {
    const width = 13 + i * 2,
      yy = 117 + i * 5;
    rect(-width / 2, yy, width, 4, 0x77350f);
    rect(-width / 2 + 1, yy, width - 2, 2, s.ammo === 0 ? 0x503124 : 0xe87920);
    rect(-width / 2 + 4, yy, width - 8, 1, s.ammo === 0 ? 0x795745 : 0xffbc4c);
  }
  rect(-11, 133, 22, 27, 0x526056);
  rect(-9, 135, 18, 25, 0x161e1b);
  rect(-6, 138, 12, 12, 0x333d32);
  rect(-4, 140, 8, 7, s.ammo === 0 ? 0x5d3322 : 0xcf6518);
  rect(-2, 142, 4, 3, s.ammo === 0 ? 0x613c27 : 0xffb43a);
  rect(-8, 152, 16, 8, 0x2e3831);
  rect(-7, 154, 14, 6, 0x161c19);
  if (s.muzzle > 0) {
    polygon(
      [
        [0, 83],
        [3, 98],
        [11, 93],
        [7, 102],
        [15, 106],
        [4, 109],
        [0, 116],
        [-5, 107],
        [-13, 105],
        [-7, 101],
        [-10, 93],
        [-3, 97],
      ],
      0xe66c13,
    );
    polygon(
      [
        [0, 91],
        [4, 102],
        [8, 106],
        [2, 110],
        [-4, 106],
        [-7, 103],
      ],
      0xffca55,
    );
    rect(-2, 101, 4, 5, 0xfff5bf);
  }

  // Restrained HUD with readable pixel glyphs; no HTML overlays baked into the frame.
  b.rect(0, VIEW_H, LOW_W, LOW_H - VIEW_H, rgb(0x0b0f0c));
  b.rect(0, VIEW_H, LOW_W, 1, rgb(0x74705a));
  // Keep essential information within the central safe zone: the SDK's
  // touch buttons occupy the lower corners on landscape phones.
  b.rect(56, VIEW_H + 2, 60, 17, rgb(0x1d231d));
  b.rect(118, VIEW_H + 2, 84, 17, rgb(0x141a15));
  b.rect(204, VIEW_H + 2, 60, 17, rgb(0x1d231d));
  b.rect(57, VIEW_H + 3, 58, 15, rgb(0x101510));
  b.rect(119, VIEW_H + 3, 82, 15, rgb(0x101510));
  b.rect(205, VIEW_H + 3, 58, 15, rgb(0x101510));
  b.text('HP', 60, 166, 1, CREAM);
  const hp = String(s.health);
  b.text(hp, 111 - measure(hp, 1.5), 164, 1.5, s.health < 35 ? rgb(0xff4c34) : AMBER);
  b.text('CELLS', 209, 166, 1, CREAM);
  const ammo = String(s.ammo);
  b.text(ammo, 260 - measure(ammo, 1.5), 164, 1.5, s.ammo === 0 ? rgb(0xef4530) : AMBER);
  b.center('0' + (s.levelIndex + 1) + ' ' + s.level.name, 160, 162, 1, CREAM);
  const objective =
    s.remaining === 0 ? 'EXIT UNSEALED' : s.ammo === 0 ? 'RECHARGING' : 'CLEAR THE WARD';
  b.center(
    objective,
    160,
    171,
    1,
    s.remaining === 0 ? GREEN : s.ammo === 0 ? rgb(0xf45b38) : AMBER,
  );
  b.rect(4, 3, 69, 13, rgb(0x10150f));
  b.text('VESPER WARD', 6, 5, 1, CREAM);
  b.rect(6, 13, 62, 1, rgb(0x9c3f19));
  const threats = 'THREATS ' + String(s.remaining).padStart(2, '0');
  const tw = measure(threats);
  b.rect(274 - tw - 4, 3, tw + 7, 12, rgb(0x10150f));
  b.text(threats, 274 - tw, 5, 1, s.remaining === 0 ? GREEN : MUTED);
  if (s.flash > 0) {
    b.center('GATE UNSEALED', 160, 23, 1, GREEN);
  }
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Could not create WebGL2 shader');
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(sh) ?? 'Shader compilation failed');
  return sh;
}
function program(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram {
  const p = gl.createProgram();
  if (!p) throw new Error('Could not create program');
  const vs = compile(gl, gl.VERTEX_SHADER, vert),
    fs = compile(gl, gl.FRAGMENT_SHADER, frag);
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(p) ?? 'Program link failed');
  return p;
}
interface Sprite {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  kind: number;
  anim: number;
  hit: number;
}
export class WardRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly scene: WebGLProgram;
  private readonly ui: WebGLProgram;
  private readonly sceneVAO: WebGLVertexArrayObject;
  private readonly uiVAO: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly fbo: WebGLFramebuffer;
  private readonly mapTex: WebGLTexture;
  private readonly locations: Record<string, WebGLUniformLocation | null>;
  private readonly rects = new Float32Array(MAX_SPRITES * 4);
  private readonly spriteData = new Float32Array(MAX_SPRITES * 4);
  private lastLevel = -1;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('Vesper Ward requires WebGL2');
    this.gl = gl;
    this.scene = program(gl, SCENE_VERTEX, SCENE_FRAGMENT);
    this.ui = program(gl, UI_VERTEX, UI_FRAGMENT);
    const fbo = gl.createFramebuffer(),
      colorTex = gl.createTexture(),
      mapTex = gl.createTexture();
    const sceneVAO = gl.createVertexArray(),
      uiVAO = gl.createVertexArray(),
      vbo = gl.createBuffer();
    if (!fbo || !colorTex || !mapTex || !sceneVAO || !uiVAO || !vbo)
      throw new Error('WebGL2 resource allocation failed');
    this.fbo = fbo;
    this.mapTex = mapTex;
    this.sceneVAO = sceneVAO;
    this.uiVAO = uiVAO;
    this.vbo = vbo;
    gl.bindTexture(gl.TEXTURE_2D, colorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, LOW_W, LOW_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('Incomplete pixel framebuffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, mapTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindVertexArray(uiVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const ap = gl.getAttribLocation(this.ui, 'aPos'),
      ac = gl.getAttribLocation(this.ui, 'aColor');
    gl.enableVertexAttribArray(ap);
    gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(ac);
    gl.vertexAttribPointer(ac, 3, gl.FLOAT, false, 20, 8);
    this.locations = Object.fromEntries(
      [
        'uMap',
        'uPos',
        'uDir',
        'uLevel',
        'uTick',
        'uFlash',
        'uHurt',
        'uOpen',
        'uCount',
        'uRect[0]',
        'uSprite[0]',
      ].map((n) => [n, gl.getUniformLocation(this.scene, n)]),
    );
  }

  private project(s: WardState, dx: number, dy: number): Sprite[] {
    const out: Sprite[] = [];
    const add = (
      px: number,
      py: number,
      height: number,
      width: number,
      lift: number,
      kind: number,
      anim = 0,
      hit = 0,
    ) => {
      const x = px - s.x,
        y = py - s.y,
        d = x * dx + y * dy;
      if (d < 0.14 || d > 20) return;
      const cx = 160 + ((-x * dy + y * dx) * FOCAL) / d,
        w = (width * FOCAL) / d,
        h = (height * FOCAL) / d;
      const top = 80 - ((height + lift - 0.78) * FOCAL) / d;
      if (cx + w / 2 < 0 || cx - w / 2 > LOW_W || top + h < 0 || top > VIEW_H) return;
      out.push({ x: cx - w / 2, y: top, z: d, w, h, kind, anim, hit });
    };
    for (const e of s.enemies) {
      const anim = (s.tick + e.phase) * 0.12;
      if (e.hp === 0) add(e.x, e.y, 0.18, 0.92, 0, 6);
      else {
        const h = [1.48, 0.72, 1.35][e.kind],
          w = [0.91, 1.04, 0.9][e.kind];
        const lift = e.kind === 2 ? 0.17 + Math.sin(anim * 0.33) * 0.035 : 0;
        add(e.x, e.y, h, w, lift, e.kind, anim, e.hit > 0 ? 1 : 0);
      }
    }
    for (const [i, [x, y, kind]] of s.level.pickups.entries())
      if (!s.pickups[i]) add(x, y, 0.33, 0.48, 0, 3 + kind);
    for (const bolt of s.bolts) add(bolt.x, bolt.y, 0.21, 0.21, 0.71, 5);
    return out.sort((a, b) => b.z - a.z).slice(0, MAX_SPRITES);
  }

  render(s: WardState): void {
    const gl = this.gl,
      u = this.locations;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, LOW_W, LOW_H);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.scene);
    gl.bindVertexArray(this.sceneVAO);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.mapTex);
    if (this.lastLevel !== s.levelIndex) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8UI,
        MAP_W,
        MAP_H,
        0,
        gl.RED_INTEGER,
        gl.UNSIGNED_BYTE,
        s.level.map,
      );
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      this.lastLevel = s.levelIndex;
    }
    const dx = Math.cos(s.angle),
      dy = Math.sin(s.angle),
      sprites = this.project(s, dx, dy);
    this.rects.fill(0);
    this.spriteData.fill(0);
    for (const [i, sprite] of sprites.entries()) {
      this.rects.set([sprite.x, sprite.y, sprite.w, sprite.h], i * 4);
      this.spriteData.set([sprite.z, sprite.kind, sprite.anim, sprite.hit], i * 4);
    }
    gl.uniform1i(u.uMap, 0);
    gl.uniform2f(u.uPos, s.x, s.y);
    gl.uniform2f(u.uDir, dx, dy);
    gl.uniform1i(u.uLevel, s.levelIndex);
    gl.uniform1f(u.uTick, s.tick);
    gl.uniform1f(u.uFlash, s.muzzle / 7);
    gl.uniform1f(u.uHurt, s.hurt / 15);
    gl.uniform1f(u.uOpen, s.remaining === 0 ? 1 : 0);
    gl.uniform1i(u.uCount, sprites.length);
    gl.uniform4fv(u['uRect[0]'], this.rects);
    gl.uniform4fv(u['uSprite[0]'], this.spriteData);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const b = new Batch();
    drawHUD(b, s);
    gl.useProgram(this.ui);
    gl.bindVertexArray(this.uiVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.verts), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, b.verts.length / 5);
    // Native nearest-neighbor framebuffer upscaling, 320x180 -> 960x540.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, LOW_W, LOW_H, 0, 0, WIDTH, HEIGHT, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}
