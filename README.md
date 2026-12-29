# PlayNewGame (`.png` → Playable Game)

> **A complete WebGL2 game with procedural audio, physics, and deterministic quicksave — packed inside a single standard `.png` image.**

The images below are neither mockups nor static screenshots. Every picture is a **self-contained, playable PlayNewGame cartridge**: each file opens normally in any image viewer, comes alive instantly in the **[playnewgame.dev Web Player](https://playnewgame.dev/)**, and if you download the `.png`, rename it to `.html`, and open it offline (`file://`), the game boots live from the exact freeze-frame shown in the image.

Press **`F9`** (or click **Snap**) at any point while playing, and the cartridge rebuilds itself as a **Quine**, downloading a brand-new `.png` containing your live screenshot and a byte-exact deterministic snapshot of the entire game world.

---

## Live Cartridge Showcase

> **Try it right now:**
> 1. **In your browser:** open **[playnewgame.dev](https://playnewgame.dev/)** to play all **7 showcase games** with **Fullscreen mode** (native Fullscreen API + mobile fallback), an **EN/RU language switch**, a live **X-Ray Byte Inspector**, and the **AI Cartridge Builder** — or drag & drop any `.png` cartridge onto the stage.
> 2. **100% offline (polyglot):** save any image below to disk → rename `.png` to `.html` → open directly in your browser with no internet connection (`file://`).

### Flagship Cartridge

| **Aether Spire** *(Isometric 3D action-roguelike · 3 biomes, multi-segment dungeons, 3 bosses & 16 relics)* |
| :---: |
| [![Aether Spire — Flagship Live PNG Cartridge](showcase/aether-spire.png)](showcase/aether-spire.png) |
| **Size:** `391.52 KB` *(pixels `218.3 KB` · save `529 B` → `337 B` · engine `172.2 KB`)* |
| Flagship 3D action-roguelike built on a custom WebGL2 renderer featuring **real-time planar floor reflections**, **12 dynamic lights**, **Directional Shadow Map**, **Gaussian Bloom + ACES** tone mapping, and **native 2K (`2560×1440`) auto-resolution + FXAA** (cleanly downscaled to `960×540` on `Snap F9`). Fight through **3 biomes × 4 multi-segment walkthrough dungeons & boss arenas**, master a 3-hit melee combo + Aether Cast + i-frame Dash, face 6 enemy archetypes + elites + **3 multi-phase bosses**, draft **16 synergistic relics** (pick 1 of 3), recover with **3 Aether Revives** (*Retry Room* while keeping your relics), and play seamlessly with **mobile touch controls + auto-aim**. |
| **Controls:** `WASD` move · `LMB / J` 3-hit combo · `RMB / K / E` Aether Cast · `Space / Shift` dash · `1–3 / Click` relic draft · `R` restart · **`F9` Snap** |

### Platform Showcase

| **Lamplight Pursuit** *(2D stealth chase)* | **Solar Cantilever** *(3D physics diorama)* |
| :---: | :---: |
| [![Lamplight Pursuit — Live PNG Cartridge](showcase/lamplight-pursuit.png)](showcase/lamplight-pursuit.png) | [![Solar Cantilever — Live PNG Cartridge](showcase/solar-cantilever.png)](showcase/solar-cantilever.png) |
| **Size:** `260.84 KB` *(pixels `156.8 KB` · save `893 B` → `489 B` · engine `102.7 KB`)* | **Size:** `268.29 KB` *(pixels `142.5 KB` · save `609 B` → `253 B` · engine `125.0 KB`)* |
| Underground 2D stealth-platformer with raymarched 2D SDF lantern shadows, procedural ink aesthetics, and 3 shadow stalkers hunting over a 2D navigation graph (`nav2d`). Includes multi-touch mobile controls. | Daylight 3D balance & inertia puzzle (**5 levels**): custom WebGL2 3D renderer, directional shadow map, depth/normal Sobel outlines, procedural meshes, animated water, and mobile Touch UI. |
| **Controls:** `A/D` run · `Space/W` jump & wall-kick · `Mouse` aim lantern · `LMB/Shift` focus · `R` restart · **`F9` Snap** | **Controls:** `Click/Drag` weights & trays · `Drag sky / WASD` orbit camera · `1/2 (Q/E)` stoppers · `R` restart · `N` next level · **`F9` Snap** |

| **Jade Serpent** *(2D temple spline shooter)* | **Horizon Drift** *(3D sunset desert buggy)* |
| :---: | :---: |
| [![Jade Serpent — Live PNG Cartridge](showcase/jade-serpent.png)](showcase/jade-serpent.png) | [![Horizon Drift — Live PNG Cartridge](showcase/horizon-drift.png)](showcase/horizon-drift.png) |
| **Size:** `304.51 KB` *(pixels `203.9 KB` · save `244 B` → `159 B` · engine `100.0 KB`)* | **Size:** `247.24 KB` *(pixels `147.6 KB` · save `205 B` → `105 B` · engine `99.1 KB`)* |
| Temple marble-shooter (**12 handcrafted levels**): spline tracks, 3+ color chains, magnetic pull-backs, cascading combos, Slow / Reverse / Bomb orbs, 3D-shaded marbles, and native touch aiming. | Arcade 3D dune buggy across an endless sunset desert: procedural sliding terrain chunks, 4-wheel suspension physics, drifts, jump ramps with Air bonuses, light-pillar beacons, nitro, and mobile D-Pad. |
| **Controls:** `Mouse / Tap` aim & shoot · `RMB / E / Tap idol` swap orb · `R` restart · **`F9` Snap** | **Controls:** `W/S` or `↑/↓` throttle/brake · `A/D` or `←/→` steer · `Space/Shift` nitro & drift · `R` restart · **`F9` Snap** |

### Built by External AI via the PlayNewGame Skill

Both cartridges below were generated end-to-end by external AI models using the public skill guide [`create-game-skill.md`](docs/architecture/create-game-skill.md):

| **Chroma Snake** *(2D chromatic snake)* | **Vesper Ward** *(3D corridor FPS)* |
| :---: | :---: |
| [![Chroma Snake — Live PNG Cartridge](showcase/chroma-snake.png)](showcase/chroma-snake.png) | [![Vesper Ward — Live PNG Cartridge](showcase/vesper-ward.png)](showcase/vesper-ward.png) |
| **Size:** `56.16 KB` *(pixels `15.3 KB` · save `30 B` → `32 B` · engine `40.5 KB`)* | **Size:** `97.16 KB` *(pixels `31.1 KB` · save `93 B` → `86 B` · engine `65.6 KB`)* |
| Crisp arcade snake in pure WebGL2 where every fruit appends a matching colored segment, featuring procedural visuals, swipe/tap gestures, and a portrait touch pad. | Retro 3D first-person corridor shooter (**3 sectors**): procedural walls and enemies, synthesized weapon SFX and ambience, 360° mouse look, and mobile D-Pad + swipe aiming. |
| **Controls:** `Arrows / WASD` turn · `Tap or swipe` on mobile · `R` restart · **`F9` Snap** | **Controls:** `WASD / ↑↓` move · `Mouse / ←→ / Q-E` look · `LMB / Space` fire · `Touch: D-Pad + swipe + Action` · `R` restart · **`F9` Snap** |

---

## How the PNG/HTML Polyglot & Quine Work

```text
┌───────────────────┬───────────────────────────────┬──────────────────────┬───────────────────────┐
│ PNG Signature     │ IHDR + IDAT (960×540 RGB)     │ pnGm (PG01 + deflate)│ IEND + Reset Guard +  │
│ 89 50 4E 47 ...   │ HTML5-sanitized zlib stream   │ Canonical save state │ #png-state (Base64) + │
│                   │ (blue-channel LSB flip)       │ ≤ 8 KB               │ #png-engine (JS)      │
└───────────────────┴───────────────────────────────┴──────────────────────┴───────────────────────┘
  ↑ PNG decoders stop cleanly at IEND and display the freeze-frame
  ↑ HTML5 parsers skip binary noise until Reset Guard, clear the DOM, and boot #png-engine with #png-state
```

- **Zero runtime dependencies & zero network requests:** strict TypeScript, native WebGL2 (GLSL ES 3.00), Web Audio API, `CompressionStream`, and `DOMParser`. Every texture is baked procedurally at startup and every sound is synthesized in real time.
- **100% valid PNG and 100% working `.html`:** the built-in `DOMParser` sanitizer checks the combined `PNG + HTML_TAIL` byte stream; if compressed `IDAT` bytes accidentally contain HTML-breaking sequences, it flips 1 least-significant bit in a corner pixel's blue channel and re-encodes until verification passes.
- **Strict deterministic quicksaves:** every simulation runs on a fixed `dt = 1/60` step with a deterministic `mulberry32` PRNG and bit-packed state (`BitWriter`/`BitReader`), verified via byte-identical `serialize → deserialize → serialize` round-trip tests.
- **Hard size budget:** each `.png` cartridge stays under **550 KB** (target 180–400 KB), raw state snapshot ≤ **8 KB**, and `web-player` code never leaks into cartridges.

Read the full technical specification in [`docs/SPEC.md`](docs/SPEC.md).

---

## Monorepo Layout

```text
PlayNewGame/
├── packages/
│   ├── cartridge-core/      # Core format: PNG/CRC32, pnGm, polyglot sanitizer, bitstream, 2K resize & Quine runtime
│   ├── proc-kit/            # Reusable procedural modules: audio-synth, tex-baker, math3d, nav2d
│   └── web-player/          # GitHub Pages showcase: gallery, Drag & Drop, Living Photo, Fullscreen, EN/RU, X-Ray, AI Builder
├── games/
│   ├── aether-spire/        # Flagship (isometric 3D action-roguelike: 3 biomes, 3 bosses, 16 relics, planar reflections, 2K + FXAA)
│   ├── lamplight-pursuit/   # Cartridge #1 (2D stealth chase with SDF shadows & nav2d)
│   ├── solar-cantilever/    # Cartridge #2 (3D physics balance diorama, 5 levels)
│   ├── jade-serpent/        # Cartridge #3 (2D temple spline marble-shooter, 12 levels)
│   ├── horizon-drift/       # Cartridge #4 (3D sunset desert arcade buggy)
│   ├── chroma-snake/        # Cartridge #5 (2D chromatic snake — built by external AI via skill)
│   └── vesper-ward/         # Cartridge #6 (3D corridor FPS, 3 sectors — built by external AI via skill)
├── tools/
│   ├── build-cartridge.ts   # CLI .png cartridge bundler (Vite + headless Chromium)
│   ├── validate-cartridge.ts# CLI validator: PNG/CRC32, IHDR↔IDAT, pnGm, DOMParser & byte budget
│   └── dev-server.ts        # Local Vite HMR dev server for cartridge development
├── tests/e2e/               # Playwright E2E gates: offline file://, Quine Snap, mobile touch, web-player + Fullscreen + X-Ray
└── showcase/                # Prebuilt .png cartridges published to playnewgame.dev and README
```

---

## Quick Start & Development Commands

Requirements: **Node.js ≥ 20** (22 recommended).

```bash
npm ci
npx playwright install chromium   # one-time setup for build:cartridge and e2e
```

| Command | Purpose |
| --- | --- |
| `npm run dev -- aether-spire` | Start local Vite HMR dev server for any game (`aether-spire`, `lamplight-pursuit`, `solar-cantilever`, `jade-serpent`, `horizon-drift`, `chroma-snake`, `vesper-ward`, `test`) |
| `npm run build:cartridge -- <game>` | Build a playable `.png` cartridge into `dist/cartridges/<game>.png` |
| `npm run validate -- <file.png>` | Verify PNG/CRC32, `IHDR↔IDAT`, `pnGm` round-trip, HTML5 `DOMParser`, and byte budget |
| `npm run dev --workspace=@playnewgame/web-player` | Run the local web player (`playnewgame.dev`) with Fullscreen mode & X-Ray Inspector |
| `npm run build --workspace=@playnewgame/web-player` | Build static GitHub Pages bundle into `packages/web-player/dist/` |
| `npm run typecheck` | Run strict TypeScript checks across all workspaces |
| `npm run lint` / `npm run format:check` | Run ESLint (`--max-warnings 0`) and Prettier |
| `npm test` | Run Vitest unit suites (codec, polyglot, `proc-kit`, determinism across all 7 games, `web-player`) |
| `npm run e2e` | Run Playwright E2E gates (offline `file://`, Quine `F9` / `#png-snap`, mobile touch, `web-player` + Fullscreen + X-Ray) |

---

## Create Your Own Cartridge with AI

You can build your own self-contained `.png` game directly in **ChatGPT, Claude, or Gemini** — copy the base prompt below, add your game idea or a reference image, and follow the public skill guide [`docs/architecture/create-game-skill.md`](docs/architecture/create-game-skill.md).

1. **Copy the base prompt** below (or click **Copy Prompt** in the **[playnewgame.dev](https://playnewgame.dev/)** web player).
2. **Paste it into ChatGPT / Claude / Gemini** alongside your concept or sketch.
3. **Build and validate the cartridge** (`npm run build:cartridge -- <my-game>` + `npm run validate`), then drop the resulting `.png` straight into the web player.

```text
Read the PlayNewGame cartridge creation skill and SDK contract from this repository:
- Repo: https://github.com/TonyZub/PlayNewGame
- Skill guide: https://github.com/TonyZub/PlayNewGame/blob/main/docs/architecture/create-game-skill.md

Build a new PlayNewGame .png polyglot cartridge in games/<my-game>/ implementing CartridgeGame from @playnewgame/cartridge-core:
- Zero external runtime dependencies, zero network calls, zero raster/audio asset files (strict TypeScript + native WebGL2 + Web Audio API, procedural visuals & audio).
- Strict fixed-timestep determinism (dt = 1/60, mulberry32 + BitWriter/BitReader, no Math.random/Date.now in simulation) with byte-identical serializeState -> deserializeState -> serializeState round-trip (<= 8 KB raw state).
- Include meta.tutorial, meta.touchControls ('platformer' | 'dpad' | 'orbit'), getStatusOverlay(), and an iconic 960x540 start frame (final .png <= 550 KB).
- Verify with: npm run typecheck, npm test, npm run build:cartridge -- <my-game>, npm run validate -- dist/cartridges/<my-game>.png.

My game idea (replace with your description or attach a reference image):
<describe genre, core loop, visual palette, and controls here>
```

---

## Build Your Own Cartridge (Developer Guide)

1. **Create a workspace package in `games/<your-game>/`:**
   Add `package.json` (`"name": "@playnewgame/<your-game>"`, `"type": "module"`, `"sideEffects": false`, `"scripts": { "typecheck": "tsc --noEmit" }`), `tsconfig.json` (`"extends": "../../tsconfig.base.json"`), and an entry point `src/index.ts`. Templates live in [`docs/architecture/sdk-and-workspaces.md`](docs/architecture/sdk-and-workspaces.md).

2. **Implement the `CartridgeGame` contract from `@playnewgame/cartridge-core`:**

   ```ts
   import {
     BitReader,
     BitWriter,
     mulberry32,
     type CartridgeGame,
     type InputSnapshot,
   } from '@playnewgame/cartridge-core';

   export function createGame(): CartridgeGame {
     const rng = mulberry32(0x12345678);
     let x = 480;

     return {
       meta: {
         id: 'my-game',
         title: 'My Game',
         version: 1,
         resolution: [960, 540],
         controlsHint: 'A/D: Move • F9: Snap',
       },
       init(canvas, _audio) {
         /* Initialize WebGL2 context, compile shaders, bake procedural textures */
       },
       loadDefaultState() {
         /* Compose an iconic initial freeze-frame that becomes the .png cover */
       },
       step(dt: number, input: InputSnapshot) {
         /* Fixed-timestep dt = 1/60 simulation using mulberry32 only (no Math.random / Date.now) */
       },
       render(_alpha: number) {
         /* Pure render pass with zero simulation state mutation */
       },
       serializeState(): Uint8Array {
         const w = new BitWriter();
         w.writeFloat32(x);
         w.writeBits(rng.state, 32);
         return w.toUint8Array();
       },
       deserializeState(bytes: Uint8Array) {
         const r = new BitReader(bytes);
         x = r.readFloat32();
         rng.state = r.readBits(32);
       },
     };
   }
   ```

3. **Respect platform invariants:**
   - Use only native browser APIs (WebGL2, Web Audio API) plus `@playnewgame/cartridge-core` / `@playnewgame/proc-kit` — no heavy game engines, external fonts, raster image/audio assets, or network calls.
   - Include a determinism unit test verifying byte-identical `serializeState → deserializeState → serializeState` round-trip and identical simulation output after N `step()` ticks.
   - Keep the final `.png` ≤ **550 KB** (target 180–400 KB) and raw state snapshot ≤ **8 KB**.

4. **Build and run every verification gate:**

   ```bash
   npm run dev -- my-game
   npm run build:cartridge -- my-game
   npm run validate -- dist/cartridges/my-game.png
   CARTRIDGE_PATH=dist/cartridges/my-game.png npm run e2e
   ```

5. **Open a Pull Request:** make sure `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, and `npm run e2e` are green — GitHub Actions enforces the exact same gates.

---

## License

PlayNewGame is released under the **[MIT License](LICENSE)**.
