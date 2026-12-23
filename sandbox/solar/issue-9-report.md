# Отчёт по задаче #9 (`solar`): *Solar Cantilever* — процедурные 3D-меши, физика и сериализация

## Что реализовано

Пакет `@playnewgame/solar-cantilever` в `games/solar-cantilever/` (без записи в `src/render/`, который принадлежит `prockit`):

- `games/solar-cantilever/package.json`, `games/solar-cantilever/tsconfig.json` — workspace-конфигурация (`"sideEffects": false`, strict TypeScript без Node-глобалов).
- `games/solar-cantilever/src/types.ts` — типы состояния, конфигураций башен и согласованный с `prockit` контракт 3D-рендера (`MeshData`, `MeshId`, `MaterialKind`, `RenderInstance` с `castShadow`, `RenderCamera`, `TrailSegment`, `SplashRing`, `SolarRenderFrame` с `sunDir`, `SolarRenderer`).
- `games/solar-cantilever/src/levels.ts` — 3 процедурные конфигурации башен (`Solar Arch`, `Twin Channel`, `High Spire`) с единым источником геометрии для мешей и коллизий. Уровень 0 задаёт витринный стоп-кадр: крен консоли `+25°` влево (`roll = +0.436332 rad`), тяжёлый блок на левой чаше, падающий в воздухе оранжевый противовес со шлейфом справа над правой чашей и латунный шар, катящийся по наклонному желобу к разрыву моста (`x ∈ (-4.60, -3.35)`).
- `games/solar-cantilever/src/meshes.ts` — процедурный генератор 11 индексированных 3D-мешей (`pier`, `hinge`, `cantileverConcrete`, `cantileverMetal`, `panBowl`, `stopperCylinder`, `stopperPiston`, `prismBase`, `prismCrystal`, `ball`, `block`) с фасками 45°, split-нормалями под directional shadow map и Sobel-обводку, арочными пролётами и гравированными поясками на латунном шаре для визуального чтения качения.
- `games/solar-cantilever/src/camera.ts` — сферическая орбитальная камера (вращение мышью/WASD/стрелками, зум колесом), матрицы `view`/`proj`/`viewProj`/`invViewProj` через `@playnewgame/proc-kit/math3d` и 3D-raycasting (`screenToRay`, `raySphereIntersect`, `rayPlaneYIntersect`, `projectWorldToScreen`).
- `games/solar-cantilever/src/physics.ts` — детерминированная 3D-физика на fixed-timestep (`dt = 1/60`, 2 подшага, `Math.fround`-канонизация, zero `Math.random`/`Date.now`):
  - консоль `roll`/`pitch` с возвратным моментом, демпфированием, крутящим моментом от шара и противовесов и двумя гидравлическими стопорами (`1`/`Q`, `2`/`E` или клик по штоку);
  - качение сплошного латунного шара (`5/7 g` с учётом момента инерции шара, sphere-vs-AABB в локальной СК консоли, трение качения, сцепление `ω = (n × v_t) / R`, детект попадания в приёмник-призму и падения в море со всплеском);
  - перетаскивание, сброс (`3`–`6`, `Space`, клик/драг мышью), падение со шлейфом и фиксация противовесов на 4 боковых чашах с передачей импульса удара.
- `games/solar-cantilever/src/scene.ts` — сборка `SolarRenderFrame` с интерполяцией `alpha ∈ [0, 1]`, телескопической кинематикой гидравлических стопоров, ghost-превью при перетаскивании и `buildDebugOverlayGeometry()` (2D-проекция каркаса консоли, осей, векторов сил и момента для эффекта «оживающей фотографии»).
- `games/solar-cantilever/src/audio.ts` — интеграция процедурного синтезатора `@playnewgame/proc-kit/audio-synth` (море + рокот качения шара, удар противовеса, переключение гидравлики, звон призмы, всплеск; безопасный no-op при `audio = null`).
- `games/solar-cantilever/src/serialize.ts` — побитовая сериализация через `BitWriter` / `BitReader` (`@playnewgame/cartridge-core`): уровень, камера, консоль, стопоры, шар, все противовесы (позиции, кватернионы, скорости, фиксация, шлейфы), всплески, состояние ввода, фаза волн, таймеры и `mulberry32`.
- `games/solar-cantilever/src/index.ts` — фабрика `createGame(options?: { renderer?: SolarRenderer }): CartridgeGame` (с минимальной no-shader заглушкой до подключения `src/render/` от `prockit`).
- Юнит-тесты: `src/meshes.test.ts`, `src/physics.test.ts`, `src/serialize.test.ts`.

## Результаты проверок

- `npm run typecheck`: **PASS** (все 6 workspaces, strict TS).
- `npm run lint`: **PASS** (`eslint . --max-warnings 0`).
- `npm run format:check`: **PASS** (`prettier --check .`).
- `npm test`: **PASS** (13/13 файлов, 92/92 тестов зелёные, включая 14/14 тестов `games/solar-cantilever/src/`):
  - валидность 11 мешей на всех 3 уровнях, единичные нормали, положительный ориентированный объём (CCW) и наличие разрыва моста;
  - стартовая поза ~25° с падающим блоком, посадка на правую чашу, падение шара в море без коррекции, выравнивание стопором/противовесами и победа в призме, орбитальная камера и raycast-пикинг, стабильность 300 тиков на всех уровнях;
  - побайтовый round-trip `serialize → deserialize → serialize` на всех 3 уровнях (размер сырого сейва **689 Б** ≤ 4 КБ), побайтовая идентичность после **300 тиков** с мид-флайт квиксейва и **900 тиков** со старта 25°;
  - контракт `CartridgeGame`, инжектируемый `SolarRenderer` и `getDebugOverlayGeometry()`.
- Пробная сборка и валидация полиглота (`npm run build:cartridge -- solar-cantilever --out sandbox/solar/solar-cantilever-preview.png` + `npm run validate`): **PASS** (все 9 проверок зелёные):
  - Engine JS: **70.99 КБ** (в бюджете 80–120 КБ),
  - Raw state: **689 Б** (`deflate-raw` в `pnGm`: **398 Б**),
  - Total preview PNG: **74.83 КБ** (с заглушкой рендера; финальная сборка и скриншот — после подключения `src/render/` от `prockit`).

## Координация
- `prockit`: согласованы API `@playnewgame/proc-kit` (`math3d`, `audio-synth`) и контракт `games/solar-cantilever/src/render/` (`docs/inbox/prockit/solar-render-contract.md` ↔ `docs/inbox/solar/prockit-interfaces.md`).
- `core`: отправлен `[ASK]` о готовности `games/solar-cantilever/src/index.ts` для проверки/регистрации в `tools/game-registry.ts`.
