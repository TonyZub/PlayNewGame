# Отчёт по задаче #8 (`lamplight`): *Lamplight Pursuit* — 2D-геймплей, физика, ИИ на `nav2d` и сериализация

## Статус
**ГОТОВО (`[DONE] #8`).** Все требования ТЗ (`docs/tasks/08-lamplight-gameplay.md`) и критерии приёмки выполнены.

## Что сделано (`games/lamplight-pursuit/`)
1. **Пакет и точка входа:** `package.json` (`@playnewgame/lamplight-pursuit`), `tsconfig.json`, `src/index.ts` (`export function createGame(): CartridgeGame`), `src/render-types.ts` (контракт `LamplightRenderFrame` / `LamplightRenderer` 1-в-1 согласован с `prockit` в `docs/inbox/lamplight/prockit-interfaces.md`).
2. **Уровень вертикальной шахты (`src/level.ts`):** `1440×1800`, 6 ярусов, каменные платформы, несущие балки, вертикальные стены под wall-jump, 4 сжигаемые лучом фонаря баррикады, 8 колб масла, сигнальный маяк на вершине; витринный стартовый кадр 960×540 (герой в прыжке над провалом, луч фонаря назад-вниз ловит прыгающего преследователя `#0`, видны все 4 хищника и колбы масла).
3. **Физика героя и фонаря (`src/physics.ts`, `src/raycast.ts`):** fixed-timestep `1/60` с подшагами против туннелирования, бег/трение, переменная высота прыжка, coyote-time, jump-buffer, wall-slide и wall-jump, наведение луча мышью, фокусный режим (ЛКМ / Shift), расход/пополнение масла, детерминированное мерцание, 2D-рейкаст видимости (стены перекрывают свет), сжигание баррикад, зажигание маяка.
4. **ИИ 4 преследователей на `@playnewgame/proc-kit/nav2d` и Verlet (`src/ai.ts`, `src/nav-adapter.ts`, `src/verlet.ts`):**
   - `nav-adapter.ts` напрямую использует `buildNavGraph`, `findNearestNode`, `findPath` и `getNavDebugSegments` из `@playnewgame/proc-kit/nav2d` (граф шахты: **135 узлов, 595 рёбер** `walk`/`jump`/`fall`).
   - Фланговые обходы и избегание освещённых участков через `edgePenalty`, параболические прыжки через пропасти, ослепление и отступление под прямым лучом фонаря, 6-узловой Verlet-хвост и 4 Verlet-конечности на каждого преследователя.
5. **Процедурный звук (`src/audio-adapter.ts`):** интеграция `createAudioSynth` из `@playnewgame/proc-kit/audio-synth` (шаги, прыжок/wall-jump, приземление, колба, шипение ослепления, разрушение баррикады, зажигание маяка, проигрыш, динамический эмбиент шахты; безопасный no-op при `audio = null`).
6. **Полная детерминированная сериализация (`src/serialize.ts`):** `BitWriter`/`BitReader` (`@playnewgame/cartridge-core`), `fixed-point` (`snapFixed`), битовые флаги, `float32` (`Math.fround`) для кинематики и Verlet, полное сохранение графового состояния/маршрутов и фазы прыжка преследователей. Сырой размер снапшота: **899 Б** (сжатый `deflate-raw`: **668 Б**, бюджет ≤ 4 КБ).
7. **Отладочный оверлей (`getDebugOverlayGeometry()`):** экспортирует `Float32Array` видимых рёбер графа `nav2d` (с параболами прыжков через `getNavDebugSegments`) и активных маршрутов преследователей в экранных координатах.
8. **Временный mock-рендер (`src/mock-render.ts`):** Canvas2D-заглушка в зоне `lamplight` до подключения WebGL2 SDF-рендера от `prockit` в `src/render/`.

## Результаты проверок
- `npm run typecheck`: **PASS** (все workspaces).
- `npm run lint`: **PASS** (`eslint . --max-warnings 0`).
- `npm run format:check`: **PASS** (все файлы репозитория).
- `npm test` (Vitest): **PASS** — **13 файлов, 92/92 тестов**, включая `games/lamplight-pursuit/src/lamplight.test.ts` (8/8):
  - побайтовый round-trip `serializeState → deserializeState → serializeState` (**899 Б** ≤ 4096 Б);
  - детерминизм на **N = 300 тиков** после квиксейва в середине активного прыжка и погони (побайтовое совпадение).
- `npm run build:cartridge -- lamplight-pursuit --out sandbox/lamplight/shots/lamplight-showcase.png`: **PASS** — **95.36 КБ** (движок 51.67 КБ, сырой стейт 899 Б, 0 переворотов санитайзера).
- `npm run validate -- sandbox/lamplight/shots/lamplight-showcase.png`: **PASS** (все 9 проверок: PNG/CRC32/IHDR↔IDAT/pnGm/Reset Guard/DOMParser/бюджет).
- `CARTRIDGE_PATH=sandbox/lamplight/shots/lamplight-showcase.png npm run e2e`: **PASS** (офлайн `file://`, F9 Snap → `test2.png` → `test2.html` → `#png-snap` → `test3.png`, 0 `console.error`, 0 сетевых запросов).
- Скриншот стартового кадра `sandbox/lamplight/shots/lamplight-showcase.png` (960×540) просмотрен глазами.
