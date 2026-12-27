# PlayNewGame — AI Game Creator Skill & Guide

> **Purpose:** Self-contained specification and skill guide for external AI assistants (**ChatGPT, Claude, Gemini, Codex, Claude Code, Antigravity**) to design, illustrate, and code a complete, valid PlayNewGame `.png` cartridge package (`games/<game-id>/`) that passes all platform quality gates on the first try.
>
> **Repository:** `https://github.com/TonyZub/PlayNewGame`
> **Raw Skill URL:** `https://raw.githubusercontent.com/TonyZub/PlayNewGame/main/docs/architecture/create-game-skill.md`
> **Live Web Player:** `https://tonyzub.github.io/PlayNewGame/`

---

## Quick Copy-Paste Prompt (Start Here)

Paste one of the prompts below into **ChatGPT, Claude, or Gemini** (works on desktop and mobile) along with your game idea or an attached reference picture.

### English Prompt

```text
You are creating a game cartridge for PlayNewGame (an open-source platform where an entire playable WebGL2 + Web Audio game lives inside a single `.png` image file).
First read and strictly follow the creator skill guide:
https://raw.githubusercontent.com/TonyZub/PlayNewGame/main/docs/architecture/create-game-skill.md

My game idea (or attached image): [DESCRIBE YOUR GAME IDEA OR ATTACH AN IMAGE HERE]

Follow Steps 1-5 of the skill guide:
1. Keep the scope tight and fun for a single procedural WebGL2 + Web Audio cartridge (<= 550 KB `.png`, 0 external libraries/assets/network).
2. If I did not attach an image, generate a crisp 16:9 (960x540) reference concept frame of the opening playable state first.
3. Produce a complete `games/<game-id>/` folder (`package.json`, `tsconfig.json`, `src/index.ts`, modular source files, and Vitest determinism/round-trip tests) implementing `CartridgeGame` from `@playnewgame/cartridge-core`.
4. Include English `meta.tutorial`, mobile `meta.touchControls`, `getStatusOverlay()`, `onStatusAction()`, `onRestart()`, deterministic `mulberry32` + `BitWriter`/`BitReader` serialization, and a safe starting state.
5. Give me the files and exact `npm run build:cartridge`, `npm run validate`, and `npm run e2e` commands to pack and play my `.png` cartridge.
```

### Промпт на русском (RU)

```text
Ты создаёшь игру-картридж для PlayNewGame (открытая платформа, где полноценная WebGL2 + Web Audio игра целиком упакована в один `.png`-файл).
Сначала прочитай и строго соблюдай гайд-скилл разработчика:
https://raw.githubusercontent.com/TonyZub/PlayNewGame/main/docs/architecture/create-game-skill.md

Моя идея игры (или прикреплённая картинка): [ОПИШИ ИДЕЮ ИГРЫ ИЛИ ПРИКРЕПИ КАРТИНКУ]

Выполни шаги 1-5 из гайда:
1. Если идея слишком масштабная (AAA/фотореализм), аккуратно упрости её до компактной и увлекательной процедурной 2D или low-poly 3D аркады/головоломки (<= 550 КБ `.png`, 0 сторонних движков, ассетов и сети).
2. Если я не прикрепил картинку — сначала сгенерируй выразительный референсный стоп-кадр 16:9 (960x540) со стартовой игровой сценой.
3. Создай готовый пакет `games/<game-id>/` (`package.json`, `tsconfig.json`, `src/index.ts`, исходники и Vitest-тесты детерминизма/round-trip) строго по контракту `CartridgeGame` из `@playnewgame/cartridge-core`.
4. Добавь английский `meta.tutorial`, мобильный профиль `meta.touchControls`, `getStatusOverlay()`, `onStatusAction()`, `onRestart()`, детерминированную сериализацию (`mulberry32`, `BitWriter`/`BitReader`) и безопасный старт.
5. Выдай файлы и точные команды `npm run build:cartridge`, `npm run validate` и `npm run e2e`, чтобы собрать `.png`-картридж и запустить его в веб-плеере.
```

---

## 1. AI Creator Workflow (Steps 1–5)

When a user invokes this skill, execute these five steps in order:

### Step 1 — Clarify & Scope the Idea (or Inspect User Image)
- Accept either a short text pitch or an image attached by the user.
- **Scope realistically:** PlayNewGame cartridges are compact, procedural WebGL2 + Web Audio games packed into a single `.png` (hard limit **550 KB**). If the user asks for an AAA open-world RPG, photorealistic FPS, or online multiplayer, politely propose a focused, crisp **2D arcade/action/puzzle** or **stylized low-poly 3D** adaptation that captures the same fantasy and plays great in 60 seconds.
- Choose:
  - A lowercase kebab-case `game-id` (e.g., `chroma-snake`, `neon-ricochet`, `orbit-lander`).
  - Core loop, clear win/loss or multi-level progression, and a **safe starting state** (the player must survive at least 2–3 seconds of idle time after closing the start menu).
  - Desktop controls + mobile `meta.touchControls` profile (`'platformer'`, `'dpad'`, `'orbit'`, `'custom'`, or `'none'`).

### Step 2 — Generate a 16:9 (`960×540`) Reference Stop-Frame
- Skip if the user already provided a reference image.
- Generate a bold, readable **16:9** concept image representing the exact opening frame of the game: clear silhouettes, instant visual readability (goal, threat, player), and strong color contrast.
- **Critical rule:** The generated image is a **visual design reference only**. Never embed raster PNG/JPEG/WebP data URIs or external image files inside the game code. Recreate the scene procedurally in WebGL2 (GLSL ES 3.00 shaders, SDF shapes, procedural meshes, or `@playnewgame/proc-kit/tex-baker`).

### Step 3 — Generate the `games/<game-id>/` Package
Create a self-contained workspace folder inside the PlayNewGame monorepo:

```text
games/<game-id>/
├── package.json            # "@playnewgame/<game-id>", type: module, sideEffects: false, typecheck script
├── tsconfig.json           # extends "../../tsconfig.base.json", includes src/**/*.ts
└── src/
    ├── index.ts            # MUST export `export function createGame(): CartridgeGame`
    ├── state.ts            # Deterministic simulation + BitWriter/BitReader serialization (optional split)
    ├── render.ts           # Native WebGL2 (GLSL ES 3.00) renderer (optional split)
    └── <game-id>.test.ts   # Vitest tests: round-trip, 300-tick determinism, status overlay & restart
```

The CLI builder (`tools/build-cartridge.ts`) and dev server (`tools/dev-server.ts`) automatically discover `games/<game-id>/src/index.ts` (or `src/main.ts`) with **zero changes to root configs**.

### Step 4 — Verify All Platform Invariants Before Delivering
Before outputting the final files, verify your code against every rule in Section 2:
1. **Strict TypeScript:** `strict: true`, zero `any`, always `import type` for type-only imports (`verbatimModuleSyntax: true`), zero Node globals (`Buffer`, `process`, `fs`).
2. **Determinism:** zero `Math.random()`, zero `Date.now()` / `performance.now()` in simulation; use `mulberry32` + tick counter; quantize floats (`Math.fround` or `BitWriter.writeFixed`) so `serializeState → deserializeState → serializeState` is **byte-for-byte identical** and **300 ticks** after restore match 300 ticks without saving.
3. **UX & Lifecycle:** fill `meta.title`, `meta.controlsHint`, English `meta.tutorial` (2–4 concise lines separated by `\n`), `meta.touchControls`, `getStatusOverlay()`, `onStatusAction()`, `onRestart()`, and optional `getDebugOverlayGeometry()`.
4. **Audio:** synthesize sound via `@playnewgame/proc-kit/audio-synth` or native Web Audio API; handle `audio === null` safely (headless capture passes `null`); unlock lazily on user input; avoid clipping (peak ≤ 0 dBFS).
5. **Budget:** raw snapshot ≤ 8 KB (aim for 0.1–4 KB), minified JS engine ≤ 120 KB, final `.png` ≤ 550 KB (aim for 80–350 KB).

### Step 5 — Deliver Files & Exact Build/Play Commands
Give the user the files (or downloadable archive/patch) and these exact commands from the PlayNewGame repo root:

```bash
# 1. Sync workspace link (required once after adding a new folder under games/)
npm install

# 2. Playtest locally with Vite HMR
npm run dev -- <game-id>

# 3. Run full quality gates
npm run typecheck
npm run lint
npm run format:check
npm test

# 4. Pack the playable PNG/HTML polyglot cartridge (renders 960x540 start frame in Chromium)
npm run build:cartridge -- <game-id>
# Output: dist/cartridges/<game-id>.png

# 5. Validate PNG structure, CRC32, IHDR<->IDAT, pnGm round-trip, HTML5 DOMParser, and <= 550 KB budget
npm run validate -- dist/cartridges/<game-id>.png

# 6. Run offline file:// + F9 Quine + mobile touch E2E gate
CARTRIDGE_PATH=dist/cartridges/<game-id>.png npm run e2e
```

To play the resulting `dist/cartridges/<game-id>.png`:
- **Web Player:** drag & drop the `.png` onto `https://tonyzub.github.io/PlayNewGame/`.
- **Offline:** rename `<game-id>.png` to `<game-id>.html` and open it directly in any modern browser (no internet required; press `F9` or click **Snap** anytime to save your live moment into a brand-new `.png` cartridge!).

---

## 2. Hard Invariants & Size Budgets

Violating any invariant fails automated CI/bundler gates:

| Rule | Requirement |
|---|---|
| **No external engines or heavy libs** | Forbidden: `three`, `pixi.js`, `babylonjs`, `tone`, `phaser`, `playcanvas`, `howler`, `cannon`, `ammo.js`, `matter-js`, `planck`, `unity-webgl`, `godot`, etc. Use only strict TypeScript, native **WebGL2 (GLSL ES 3.00)**, **Web Audio API**, `@playnewgame/cartridge-core`, and `@playnewgame/proc-kit`. |
| **Zero network in runtime** | No CDN links, Google Fonts, `fetch()`, WebSockets, or external assets. Cartridges run with `offline: true` over `file://`. |
| **Zero raster or audio assets** | No `.png`/`.jpg`/`.webp`/`.wav`/`.mp3`/base64 sprites. Generate visuals in WebGL2 shaders or `tex-baker` at `init()`, and synthesize audio procedurally. |
| **Never import `web-player`** | Importing `@playnewgame/web-player` inside a game is blocked at bundle time. |
| **Strict determinism** | No `Math.random()` or wall-clock `Date.now()` in simulation. Save/restore `rng.state` (`mulberry32`) + tick counter; `serialize -> deserialize -> serialize` must match byte-for-byte. |
| **Browser-only types** | `tsconfig.base.json` sets `"types": []` and `"verbatimModuleSyntax": true`. Always use `import type` for types; never reference Node globals (`Buffer`, `process`) in game code. |
| **Snapshot budget** | `serializeState()` output **≤ 8 KB** (target 0.1–4 KB). |
| **Engine JS budget** | Minified bundle (runtime + game) **≤ 120 KB** (`bootCartridge` runtime uses ~24 KB). |
| **Total `.png` budget** | Final cartridge file **≤ 550 KB** (target 80–350 KB). |
| **Target resolution & FPS** | `resolution: [960, 540]` (16:9), fixed timestep `dt = 1 / 60`, smooth 60 FPS. |

---

## 3. SDK Contract (`@playnewgame/cartridge-core`)

`packages/cartridge-core/src/types.ts` defines the exact interface every cartridge must implement:

```ts
export type TouchControlProfile = 'none' | 'platformer' | 'dpad' | 'orbit' | 'custom';

export interface CartridgeMeta {
  id: string;                            // Kebab-case unique ID, e.g. "neon-ricochet"
  title: string;                         // Display title (English)
  version: number;                       // Binary state schema version (start at 1)
  resolution: [number, number];          // Target frame size, e.g. [960, 540]
  controlsHint: string;                  // One-line controls summary (English, ASCII)
  tutorial?: string;                     // 2-4 concise English lines separated by '\n'
  touchControls?: TouchControlProfile;   // Built-in mobile Touch-UI profile (default: 'none')
}

export interface CartridgeStatusOverlay {
  title: string;                         // Banner heading, e.g. "Level 1 Complete!" or "Game Over"
  subtitle?: string;                     // Optional short tip or score summary
  actionLabel?: string;                  // Primary button label (default: "Restart (R)")
}

export interface InputSnapshot {
  keysDown: Set<string>;                 // Active KeyboardEvent.code set (e.g. "ArrowLeft", "KeyW", "Space")
  pointerX: number;                      // Normalized canvas X in [0, 1]
  pointerY: number;                      // Normalized canvas Y in [0, 1]
  pointerButtons: number;                // MouseEvent.buttons bitmask (1 = primary / touch down)
  wheelDelta: number;                    // Accumulated wheel delta for this step (auto-cleared after step)
  isTouch?: boolean;                     // True on touch devices (auto-detected or after touch pointer)
}

export interface CartridgeGame {
  readonly meta: CartridgeMeta;

  /** Create WebGL2 context, compile shaders, bake procedural textures. `audio` may be null in headless capture. */
  init(canvas: HTMLCanvasElement, audio: AudioContext | null): void;

  /** Reset world to its safe, balanced opening state. */
  loadDefaultState(): void;

  /** Fixed-timestep simulation update (`dt = 1 / 60`). Must be 100% deterministic. */
  step(dt: number, input: InputSnapshot): void;

  /** Pure WebGL2 render of current state (`alpha` in [0, 1]). Must draw to default framebuffer (null). */
  render(alpha: number): void;

  /** Deterministic binary snapshot of complete world state (<= 8 KB). */
  serializeState(): Uint8Array;

  /** Restore complete world state from `serializeState()` bytes. */
  deserializeState(bytes: Uint8Array): void;

  /** Optional: line segments [x0, y0, x1, y1, ...] in canvas pixels for the Web Player scanline reveal. */
  getDebugOverlayGeometry?(): Float32Array;

  /** Optional: return a banner object on Game Over / Victory / Level Clear, or `null` during active play. */
  getStatusOverlay?(): CartridgeStatusOverlay | null;

  /** Optional: called on status banner button click or Enter/Space while banner is visible (e.g. Next Level). */
  onStatusAction?(): void;

  /** Optional: called on `R` hotkey (e.g. retry current level without resetting multi-level progress). */
  onRestart?(): void;

  /** Optional (opt-in): adapt WebGL2 viewport/FBOs to HiDPI/2K backing size (up to 2560x1440); Snap auto-downscales to meta.resolution. */
  resize?(width: number, height: number): void;
}
```

### What the Runtime Handles Automatically (`bootCartridge`)
You do **not** need to build pause menus, Game Over modals, touch pads, or save/download buttons yourself:
- **Start Menu (`#png-menu` / `#png-play`):** Cartridges boot paused over the rendered first frame with `meta.title`, `meta.tutorial`, a `Saved state` badge + `Resume` button when loaded from an `F9` quicksave, and a manual `Touch UI: On/Off` toggle (`#png-touch-toggle`). Closing via click/`Enter`/`Space` unlocks Web Audio and starts the `1/60` loop without leaking the key press.
- **Status Banner (`#png-status` / `#png-restart`):** Whenever `getStatusOverlay()` returns an object, the runtime renders a unified Game Over / Victory banner; clicking the button or pressing `Enter`/`Space` triggers `onStatusAction()` (fallback `onRestart()` → `loadDefaultState()`). Pressing `R` anytime triggers `onRestart()` (fallback `loadDefaultState()`).
- **Quine Save (`F9` / `#png-snap`):** Calls `game.render(lastAlpha)`, reads pure RGB pixels directly from `<canvas>` (DOM overlays never leak into the `.png`!), automatically downscales back to `meta.resolution` (`960×540`) if the game opted into HiDPI/2K `resize()`, packs `serializeState()` into `pnGm` + `#png-state`, sanitizes `IDAT`, and downloads `<meta.id>-snap.png`.
- **Opt-in HiDPI/2K Resolution (`resize?(w, h)`):** Implement `resize(width, height)` to render crisply up to `2560×1440` (`clientSize * min(dpr, 2)`, preserving `meta.resolution` aspect ratio) on 2K/Retina displays without inflating `.png` size. Keep logical HUD/gameplay coordinates in `meta.resolution` (`960×540`) and scale only `gl.viewport(0, 0, width, height)` (and offscreen FBOs if used). Games omitting `resize()` stay fixed at `meta.resolution`.
- **Adaptive Multitouch UI (`#png-touch-controls`):** Automatically shown on touch devices during active gameplay (hidden on desktop by default, hidden on `#png-menu`/`#png-status`). All touch buttons isolate `pointerId` so simultaneous movement + jump + canvas aiming works cleanly:

| `meta.touchControls` | Virtual Buttons (`keysDown` codes) | Canvas Touch Routing |
|---|---|---|
| `'platformer'` | Left: `◀` (`ArrowLeft`), `▶` (`ArrowRight`); Right: `Focus` (`ShiftLeft`), `Jump` (`Space`) | Tap/drag outside buttons → `pointerX`/`pointerY` (aiming) |
| `'dpad'` | Left: 4-way D-Pad (`ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`); Right: `Action` (`Space`) | Tap/drag forwarded |
| `'orbit'` | Left: `L Stop` (`KeyQ`), `R Stop` (`KeyE`); Right: `Reset Cam` (`KeyC`), `Drop` (`Space`) | Tap/drag → `pointerButtons = 1` (camera orbit / dragging) |
| `'custom'` / `'none'` | No built-in overlay created | `touch-action: none` + full pointer/touch forwarding enabled |

---

## 4. Available Platform Modules (Tree-Shakeable)

Import only what your game uses (`sideEffects: false` keeps bundles tiny):

### `@playnewgame/cartridge-core`
- **`BitWriter` / `BitReader`** (`@playnewgame/cartridge-core/bitstream`):
  - `writeBits(v, bits)` / `readBits(bits)` (`0..32` unsigned)
  - `writeSigned(v, bits)` / `readSigned(bits)` (`0..32` signed)
  - `writeBool(v)` / `readBool()` (1 bit)
  - `writeFixed(v, min, max, bits)` / `readFixed(min, max, bits)` (clamped, byte-idempotent quantized float)
  - `writeDelta(v, base, deltaBits, fullBits?)` / `readDelta(base, deltaBits, fullBits?)`
  - `writeFloat32(v)` / `readFloat32()` (exact IEEE-754 float32 at any bit alignment)
  - `writeBytes(u8)` / `readBytes(len)`, `align()`, `toUint8Array()`
- **`mulberry32(seed)`** → `Prng` with `.state` (get/set `uint32` for save/restore), `.next()` `[0, 1)`, `.nextUint32()`, `.range(min, max)`, `.int(min, max)` (inclusive).
- **`FIXED_DT`** (`1 / 60`) and contract types (`CartridgeGame`, `CartridgeMeta`, `CartridgeStatusOverlay`, `InputSnapshot`, `TouchControlProfile`).

### `@playnewgame/proc-kit` (Total full kit ≤ 15 KB minified)
- **`@playnewgame/proc-kit/audio-synth`**: `createAudioSynth(audioCtx, options?)` — lazy-unlock Web Audio synth with soft limiter (`playImpact`, `playSweep`, `playChime`, `startAmbient`, `setAmbient`, `stopAmbient`, `unlock`, `dispose`), safe when `audioCtx` is `null`.
- **`@playnewgame/proc-kit/math3d`**: compact zero-alloc `vec3*`, `mat4*`, `quat*`, `mat3` math for 3D games.
- **`@playnewgame/proc-kit/tex-baker`**: `bakePaperGrain`, `bakeStoneMasonry`, `bakeConcrete`, `normalMapFromHeight`, `uploadTexture2D` (fast 256×256 procedural WebGL2 textures at `init()`).
- **`@playnewgame/proc-kit/nav2d`**: `buildNavGraph`, `findNearestNode`, `findPath`, `getNavDebugSegments` (2D platformer A* pathfinding with jump/fall arcs).

---

## 5. Minimal Working Starter Template

Copy and expand this starter template for `games/<game-id>/`:

### `games/<game-id>/package.json`

```json
{
  "name": "@playnewgame/neon-dodge",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "sideEffects": false,
  "scripts": {
    "typecheck": "tsc --noEmit"
  }
}
```

### `games/<game-id>/tsconfig.json`

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*.ts"]
}
```

### `games/<game-id>/src/index.ts`

```ts
import {
  BitReader,
  BitWriter,
  mulberry32,
  type CartridgeGame,
  type CartridgeMeta,
  type CartridgeStatusOverlay,
  type InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';

const WIDTH = 960;
const HEIGHT = 540;
const STATE_VERSION = 1;
const PLAYER_SPEED = 320;
const TARGET_SCORE = 5;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform vec2 uPlayer;
uniform vec2 uOrb;
void main() {
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  vec3 col = mix(vec3(0.06, 0.09, 0.15), vec3(0.11, 0.16, 0.24), vUv.y);
  float dPlayer = length(px - uPlayer) - 22.0;
  float dOrb = length(px - uOrb) - 14.0;
  col = mix(col, vec3(0.96, 0.65, 0.18), 1.0 - smoothstep(-1.5, 1.5, dPlayer));
  col = mix(col, vec3(0.22, 0.88, 0.82), 1.0 - smoothstep(-1.5, 1.5, dOrb));
  fragColor = vec4(col, 1.0);
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2: failed to create shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

export function createGame(): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'neon-dodge',
    title: 'Neon Dodge',
    version: STATE_VERSION,
    resolution: [WIDTH, HEIGHT],
    controlsHint: 'Arrows/WASD: Move | R: Restart | F9: Snap',
    tutorial:
      'Collect 5 cyan energy orbs to win.\nMove with Arrow keys / WASD or the on-screen D-Pad.\nPress R to restart or F9 to save this moment into a new .png cartridge.',
    touchControls: 'dpad',
  };

  let gl: WebGL2RenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let uRes: WebGLUniformLocation | null = null;
  let uPlayer: WebGLUniformLocation | null = null;
  let uOrb: WebGLUniformLocation | null = null;
  let synth: AudioSynth | null = null;

  let px = Math.fround(WIDTH * 0.35);
  let py = Math.fround(HEIGHT * 0.5);
  let prevPx = px;
  let prevPy = py;
  let orbX = Math.fround(WIDTH * 0.7);
  let orbY = Math.fround(HEIGHT * 0.5);
  let score = 0;
  let status: 0 | 1 = 0; // 0 = playing, 1 = won
  let tick = 0;
  const rng = mulberry32(0x1a2b3c4d);

  const reset = (): void => {
    px = Math.fround(WIDTH * 0.35);
    py = Math.fround(HEIGHT * 0.5);
    prevPx = px;
    prevPy = py;
    orbX = Math.fround(WIDTH * 0.7);
    orbY = Math.fround(HEIGHT * 0.5);
    score = 0;
    status = 0;
    tick = 0;
    rng.state = 0x1a2b3c4d;
  };

  return {
    meta,

    init(canvas: HTMLCanvasElement, audio: AudioContext | null): void {
      const ctx = canvas.getContext('webgl2', { alpha: false, antialias: false });
      if (!ctx) throw new Error('WebGL2 required');
      const vs = compileShader(ctx, ctx.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(ctx, ctx.FRAGMENT_SHADER, FRAG_SRC);
      const prog = ctx.createProgram();
      if (!prog) throw new Error('WebGL2: failed to create program');
      ctx.attachShader(prog, vs);
      ctx.attachShader(prog, fs);
      ctx.linkProgram(prog);
      ctx.deleteShader(vs);
      ctx.deleteShader(fs);
      gl = ctx;
      program = prog;
      vao = ctx.createVertexArray();
      uRes = ctx.getUniformLocation(prog, 'uRes');
      uPlayer = ctx.getUniformLocation(prog, 'uPlayer');
      uOrb = ctx.getUniformLocation(prog, 'uOrb');
      synth = createAudioSynth(audio);
    },

    loadDefaultState: reset,

    step(dt: number, input: InputSnapshot): void {
      if (input.keysDown.size > 0 || input.pointerButtons !== 0) {
        synth?.unlock();
      }
      prevPx = px;
      prevPy = py;
      if (status !== 0) {
        tick = (tick + 1) >>> 0;
        return;
      }

      const dx =
        (input.keysDown.has('ArrowRight') || input.keysDown.has('KeyD') ? 1 : 0) -
        (input.keysDown.has('ArrowLeft') || input.keysDown.has('KeyA') ? 1 : 0);
      const dy =
        (input.keysDown.has('ArrowDown') || input.keysDown.has('KeyS') ? 1 : 0) -
        (input.keysDown.has('ArrowUp') || input.keysDown.has('KeyW') ? 1 : 0);
      const len = Math.hypot(dx, dy);
      if (len > 0) {
        px = Math.fround(Math.max(30, Math.min(WIDTH - 30, px + (dx / len) * PLAYER_SPEED * dt)));
        py = Math.fround(Math.max(30, Math.min(HEIGHT - 30, py + (dy / len) * PLAYER_SPEED * dt)));
      }

      if (Math.hypot(px - orbX, py - orbY) < 36) {
        score += 1;
        synth?.playChime({ freq: 520 + score * 60, duration: 0.18, gain: 0.25 });
        if (score >= TARGET_SCORE) {
          status = 1;
        } else {
          orbX = Math.fround(rng.range(80, WIDTH - 80));
          orbY = Math.fround(rng.range(80, HEIGHT - 80));
        }
      }
      tick = (tick + 1) >>> 0;
    },

    render(alpha: number): void {
      if (!gl || !program) return;
      const rx = prevPx + (px - prevPx) * alpha;
      const ry = prevPy + (py - prevPy) * alpha;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, WIDTH, HEIGHT);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(uRes, WIDTH, HEIGHT);
      gl.uniform2f(uPlayer, rx, ry);
      gl.uniform2f(uOrb, orbX, orbY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },

    serializeState(): Uint8Array {
      const w = new BitWriter(40);
      w.writeBits(STATE_VERSION, 8);
      w.writeBits(tick, 32);
      w.writeBits(score, 8);
      w.writeBits(status, 2);
      w.writeBits(rng.state, 32);
      w.writeFloat32(px);
      w.writeFloat32(py);
      w.writeFloat32(prevPx);
      w.writeFloat32(prevPy);
      w.writeFloat32(orbX);
      w.writeFloat32(orbY);
      return w.toUint8Array();
    },

    deserializeState(bytes: Uint8Array): void {
      const r = new BitReader(bytes);
      const ver = r.readBits(8);
      if (ver !== STATE_VERSION) throw new Error(`Unsupported state version: ${ver}`);
      tick = r.readBits(32);
      score = r.readBits(8);
      status = r.readBits(2) === 1 ? 1 : 0;
      rng.state = r.readBits(32);
      px = r.readFloat32();
      py = r.readFloat32();
      prevPx = r.readFloat32();
      prevPy = r.readFloat32();
      orbX = r.readFloat32();
      orbY = r.readFloat32();
    },

    getStatusOverlay(): CartridgeStatusOverlay | null {
      if (status === 1) {
        return {
          title: 'All Orbs Collected!',
          subtitle: `Cleared in ${(tick / 60).toFixed(1)}s.`,
          actionLabel: 'Play Again (Enter)',
        };
      }
      return null;
    },

    onStatusAction: reset,
    onRestart: reset,

    getDebugOverlayGeometry(): Float32Array {
      return new Float32Array([px, py, orbX, orbY]);
    },
  };
}
```

### `games/<game-id>/src/neon-dodge.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputSnapshot } from '@playnewgame/cartridge-core';
import { createGame } from './index';

const makeInput = (keys: string[] = []): InputSnapshot => ({
  keysDown: new Set(keys),
  pointerX: 0.5,
  pointerY: 0.5,
  pointerButtons: 0,
  wheelDelta: 0,
});

describe('Neon Dodge determinism & lifecycle', () => {
  it('round-trips state byte-identically and matches over 300 ticks', () => {
    const g1 = createGame();
    g1.loadDefaultState();
    for (let i = 0; i < 90; i++) {
      g1.step(FIXED_DT, makeInput(i < 45 ? ['ArrowRight'] : ['ArrowUp']));
    }

    const snap = g1.serializeState();
    expect(snap.length).toBeLessThanOrEqual(8 * 1024);

    const g2 = createGame();
    g2.deserializeState(snap);
    expect(g2.serializeState()).toEqual(snap);

    for (let i = 0; i < 300; i++) {
      const inp = makeInput(i % 40 < 20 ? ['KeyD'] : ['KeyS']);
      g1.step(FIXED_DT, inp);
      g2.step(FIXED_DT, inp);
    }
    expect(g2.serializeState()).toEqual(g1.serializeState());
  });

  it('starts safely without Game Over during 180 idle ticks and resets cleanly', () => {
    const g = createGame();
    g.loadDefaultState();
    for (let i = 0; i < 180; i++) g.step(FIXED_DT, makeInput());
    expect(g.getStatusOverlay?.()).toBeNull();
    g.onRestart?.();
    expect(g.getStatusOverlay?.()).toBeNull();
  });
});
```

---

## 6. Common Pitfalls (Read Before Generating Code)

1. **Always use `import type`:** `tsconfig.base.json` enables `verbatimModuleSyntax: true` and ESLint enforces `consistent-type-imports`. Mixing value and type imports without `type` fails `npm run typecheck` and `npm run lint`.
2. **Quantize float state in `step()`:** Storing JS `float64` variables into `writeFloat32()` without wrapping state updates in `Math.fround(...)` (or `writeFixed`) causes tiny rounding drift after `deserializeState()` that breaks the 300-tick determinism test.
3. **Always pass `{ alpha: false }` to `getContext('webgl2')` and bind `null` FBO in `render()`:** Prevents premultiplied-alpha artifacts or blank captures when `build-cartridge.ts` or `F9` Snap calls `gl.readPixels()`.
4. **Do not intercept `R` or `F9` globally inside the game:** `runtime.ts` already handles `R` (calling `game.onRestart?.()`) and `F9` (triggering Quine Snap).
5. **Keep opening state safe:** Never spawn the player falling into a pit or colliding with an enemy on frame 1; the showcase `.png` should look dynamic while still giving the player 2–3 seconds to orient after clicking **Play**.
6. **Avoid raw `</script` or `<!--` inside string literals:** Your bundle is embedded inside `<script id="png-engine">...</script>` and verified by an HTML5 `DOMParser`.
7. **3D / First-Person Camera & Touch Aiming (Lesson from *Vesper Ward*):** Do not depend on `requestPointerLock()` (unreliable in sandboxed `iframe`s and `file://`) and do not require desktop players to hold LMB just to turn the camera. On desktop (`!input.isTouch`), rotate camera yaw/pitch directly from mouse movement (`pointerX`/`pointerY` delta) without holding LMB, plus add gentle continuous edge-turning near the left/right edges for full 360° turning. On touch devices (`input.isTouch`), separate aiming/turning (finger drag on `<canvas>` / D-Pad) from firing (dedicated `Action`/`Space` button) — never bind `pointerButtons & 1` to fire while `input.isTouch` is true, so rotating the camera never triggers accidental shots.
