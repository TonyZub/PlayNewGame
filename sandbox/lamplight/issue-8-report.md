# Отчёт по задаче #8 (`lamplight`): *Lamplight Pursuit* — 2D-геймплей, физика, ИИ и сериализация

## Статус
- **Реализовано и проверено:** вся логика `games/lamplight-pursuit/`, интеграция `@playnewgame/proc-kit/audio-synth`, локальный граф/A* адаптер (`nav-adapter.ts`), временный mock-рендер (`mock-render.ts`), полная детерминированная сериализация, юнит-тесты, сборка картриджа, валидатор и Playwright E2E Quine-гейт.
- **Ожидается для финального `[DONE] #8`:** публикация `@playnewgame/proc-kit/nav2d` от `prockit` (задача `#7`), чтобы переключить `src/nav-adapter.ts` на общий `nav2d` из `proc-kit`.

## Что сделано (`games/lamplight-pursuit/`)
1. **Пакет и контракт:** `package.json` (`@playnewgame/lamplight-pursuit`), `tsconfig.json`, `src/index.ts` (`export function createGame(): CartridgeGame`), `src/render-types.ts` (1-в-1 согласован с `prockit` в `docs/inbox/lamplight/prockit-interfaces.md`).
2. **Уровень шахты (`src/level.ts`):** вертикальная шахта `1440×1800` (6 ярусов, балки, вертикальные стены для wall-jump, 4 сжигаемые лучом баррикады, 8 колб масла, сигнальный маяк наверху) и витринный стартовый кадр 960×540 (герой в середине длинного прыжка над провалом, луч фонаря назад-вниз выхватывает прыгающего преследователя `#0`, в кадре 4 преследователя и колбы масла).
3. **Физика героя и фонаря (`src/physics.ts`, `src/raycast.ts`):** fixed-timestep `1/60` с подшагами против туннелирования, бег/трение, переменная высота прыжка, coyote-time, jump-buffer, wall-slide и wall-jump, наведение фонаря мышью, фокусный режим (ЛКМ / Shift), расход/пополнение масла, детерминированное мерцание, 2D-рейкаст видимости (стены перекрывают свет), сжигание баррикад, зажигание маяка.
4. **ИИ 4 преследователей и Verlet (`src/ai.ts`, `src/nav-adapter.ts`, `src/verlet.ts`):** граф платформ с рёбрами `walk`/`jump`/`fall`, детерминированный A* со штрафами за освещённые участки и занятые другими хищниками узлы (фланговый обход), параболические прыжки через пропасти, ослепление и отступление под прямым лучом фонаря, 6-узловой Verlet-хвост и 4 Verlet-конечности на каждого хищника.
5. **Процедурный звук (`src/audio-adapter.ts`):** интеграция `createAudioSynth` из `@playnewgame/proc-kit/audio-synth` (шаги, прыжок/wall-jump, приземление, подбор колбы, шипение ослепления, разрушение баррикады, зажигание маяка, проигрыш, динамический эмбиент шахты; безопасный no-op при `audio = null`).
6. **Побитовая сериализация (`src/serialize.ts`):** `BitWriter`/`BitReader` (`@playnewgame/cartridge-core`), квантованные `fixed-point` поля (`snapFixed`), битовые флаги, `float32` (`Math.fround`) для кинематики и Verlet, полное сохранение маршрутов и фазы прыжка преследователей. Сырой размер снапшота: **898 Б** (сжатый `deflate-raw`: **665 Б** — в разы меньше бюджета 4 КБ / 8 КБ).
7. **Отладочный оверлей (`getDebugOverlayGeometry()`):** возвращает `Float32Array` видимых рёбер графа `nav2d` (включая параболы прыжков) и активных маршрутов преследователей в экранных координатах.
8. **Временный mock-рендер (`src/mock-render.ts`):** Canvas2D-заглушка в зоне `lamplight` до готовности WebGL2 SDF-рендера от `prockit` в `src/render/`.

## Результаты проверок
- `npm run typecheck`: **PASS** (все workspaces).
- `npm run lint`: **PASS** (`eslint . --max-warnings 0`).
- `npx prettier --check games/lamplight-pursuit/`: **PASS** (в корне `format:check` остались предупреждения только в чужой зоне `games/solar-cantilever/`).
- `npm test` (Vitest): **PASS** — `games/lamplight-pursuit/src/lamplight.test.ts` (8/8 тестов, всего 71/71), включая:
  - байтовый round-trip `serializeState → deserializeState → serializeState` (898 Б ≤ 4096 Б);
  - детерминизм на **N = 300 тиков** после квиксейва в середине активного прыжка и погони (побайтовое совпадение).
- `npm run build:cartridge -- lamplight-pursuit --out sandbox/lamplight/shots/lamplight-showcase.png`: **PASS** — **96.68 КБ** (движок 53.05 КБ, сырой стейт 898 Б, 0 переворотов санитайзера).
- `npm run validate -- sandbox/lamplight/shots/lamplight-showcase.png`: **PASS** (все 9 проверок: PNG/CRC32/IHDR↔IDAT/pnGm/Reset Guard/DOMParser/бюджет).
- `CARTRIDGE_PATH=sandbox/lamplight/shots/lamplight-showcase.png npm run e2e`: **PASS** (офлайн `file://`, F9 Snap → `test2.png` → `test2.html` → `#png-snap` → `test3.png`, 0 `console.error`, 0 сетевых запросов).
- Скриншот стартового кадра `sandbox/lamplight/shots/lamplight-showcase.png` (960×540) просмотрен глазами: герой в прыжке над провалом, луч фонаря назад-вниз ловит прыгающего преследователя `#0`, видны все 4 хищника, колбы масла и баррикада.
