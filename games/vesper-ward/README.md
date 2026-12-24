# Vesper Ward

An original retro-horror first-person shooter for PlayNewGame. A forgotten underground facility has been overtaken by three species of creature. Clear the ward, find the green extraction gate, and descend to the next level. Three maps, 21 creatures in total, all generated procedurally.

## Controls

| Input | Action |
| --- | --- |
| W / S or Up / Down | Move forward / backward |
| A / D | Strafe |
| Left / Right or Q / E | Turn |
| Move mouse (hold near left/right edge for 360° turn) | Turn / aim on desktop |
| Space or left mouse button | Fire the coil pistol on desktop |
| Mobile D-pad / drag view / Action | Move & turn, aim without firing, fire |
| R | Restart the current ward |
| F9 or Snap | Save the current moment as another playable PNG |

On a phone, landscape orientation is recommended. Space or Action can be held to fire repeatedly. Walk over ammo cells and medkits to collect them. An empty weapon slowly generates a single emergency cell. Once all hostiles are defeated, the exit turns green; approach it to advance. Each new ward starts with full health and a fresh supply of cells.

The stalker is a slow two-hit melee threat, the skitter is a fast one-hit threat, and the floating wailer takes three hits and fires energy bolts. The first few seconds of each level give players time to orient themselves.

## Build and test

Extract this folder into the root of [PlayNewGame](https://github.com/TonyZub/PlayNewGame). Developed against commit `6f757280fb08b71e0f13eb0d296b8691774cccca`.

From the repository root:

```sh
npm install
npx playwright install chromium
npm run dev -- vesper-ward
```

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build:cartridge -- vesper-ward
npm run validate -- dist/cartridges/vesper-ward.png
CARTRIDGE_PATH=dist/cartridges/vesper-ward.png npm run e2e
```

Open the generated PNG in the PlayNewGame web player, or copy it to `vesper-ward.html` and open in a modern browser. It works offline. The PNG and HTML are the same bytes, not separate builds. WebGL2 is required; audio is unlocked after interaction.

## Architecture

- `levels.ts`: tile geometry, layouts and static creature/supply positions.
- `state.ts`: fixed-step deterministic simulation, collision, pathfinding, hitscan, projectile combat, stage progression, PRNG and compact binary state.
- `shaders.ts`: procedural raycaster, sprite silhouettes, lighting and retro surface shading.
- `render.ts`: WebGL2 pipelines, 320×180 internal framebuffer, 960×540 nearest-neighbor expansion, vector gun and pixel HUD.
- `index.ts`: SDK cartridge contract, tutorial, D-pad profile, status overlays and procedural Web Audio effects through the SDK synth. No music, asset files, third-party runtime dependencies or network access.
- `vesper-ward.test.ts`: stage connectivity, initial safety, combat, touch and collision, byte-identical state and deterministic continuation, projectile serialization, progression and pickups.

The snapshot stores all simulation state (including PRNG, enemy coordinates, projectiles, timers, input history and pickup flags). Mutable floating-point state is quantized using `Math.fround` at each simulation write. Audio and graphics do not influence the simulation.
