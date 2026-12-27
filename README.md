# PlayNewGame (`.png` → Playable Game)

> **Целая WebGL2-игра с процедурным звуком, физикой и квиксейвом — внутри одного стандартного `.png`-файла.**

Картинки ниже — не обложки и не скриншоты. Это **настоящие автономные картриджи PlayNewGame**: каждый файл валидно открывается как обычное изображение `.png`, запускается прямо в браузере в **[веб-плеере playnewgame.dev](https://playnewgame.dev/)**, а если скачать картинку, переименовать её в `.html` и открыть локально без интернета — игра оживёт ровно с изображённого стоп-кадра.

Нажмите **`F9`** (или кнопку **Snap**) в любой момент игры — и картридж пересоберёт сам себя (**Quine**), скачав новый `.png` с текущим кадром и полным детерминированным слепком состояния мира.

---

## Живая витрина картриджей

> **Как попробовать прямо сейчас:**
> 1. **В браузере:** откройте **[Веб-плеер PlayNewGame (`playnewgame.dev`)](https://playnewgame.dev/)** и запустите любую из 7 игр или перетащите скачанный `.png` на страницу (доступен X-Ray инспектор чанков).
> 2. **Полностью офлайн (полиглот):** сохраните любую картинку ниже на диск → переименуйте `.png` в `.html` → откройте в браузере без интернета (`file://`).

### Флагманский картридж

| **Aether Spire** *(3D изометрический action-roguelike · 3 биома, 12 арен, 3 босса и 16 реликвий)* |
| :---: |
| [![Aether Spire — флагманский живой PNG-картридж](showcase/aether-spire.png)](showcase/aether-spire.png) |
| **Размер:** `391.52 КБ` *(пиксели `218.3 КБ` · сейв `529 Б` → `337 Б` · движок `172.2 КБ`)* |
| Флагманский 3D action-roguelike с изометрическим WebGL2-рендером (shadow map, bloom, динамический свет от факелов/залпов): 3 биома × 4 комнаты = 12 арен, 3-ударное комбо + Эфирный залп + Рывок с i-frames, 6 врагов + элиты + 3 многофазных босса, 16 реликвий с синергиями (выбор 1 из 3) и нативный мобильный стик + ATK/CAST/DASH. |
| **Управление:** `WASD` движение · `ЛКМ / J` комбо · `ПКМ / K / E` Эфирный залп · `Space / Shift` рывок · `1–3 / Клик` выбор реликвии · `R` рестарт · **`F9` Snap** |

### Витрина платформы

| **Lamplight Pursuit** *(2D стелс-погоня)* | **Solar Cantilever** *(3D физическая диорама)* |
| :---: | :---: |
| [![Lamplight Pursuit — живой PNG-картридж](showcase/lamplight-pursuit.png)](showcase/lamplight-pursuit.png) | [![Solar Cantilever — живой PNG-картридж](showcase/solar-cantilever.png)](showcase/solar-cantilever.png) |
| **Размер:** `260.84 КБ` *(пиксели `156.8 КБ` · сейв `893 Б` → `489 Б` · движок `102.7 КБ`)* | **Размер:** `268.29 КБ` *(пиксели `142.5 КБ` · сейв `609 Б` → `253 Б` · движок `125.0 КБ`)* |
| 2D-аркада в подземной шахте: 2D SDF raymarched-тени от фонаря, процедурная графика туши и 3 теневых хищника на графе 2D-навигации (`nav2d`). Поддерживает сенсорный мультитач Touch-UI. | 3D-головоломка на баланс и инерцию при дневном свете (**5 уровней**): самописный WebGL2 3D-рендер, shadow map, Sobel-обводка по глубине/нормалям, процедурные меши, вода и Touch-UI. |
| **Управление:** `A/D` бег · `Space/W` прыжок и отскок от стен · `Мышь` фонарь · `ЛКМ/Shift` фокус · `R` рестарт · **`F9` Snap** | **Управление:** `Клик/перетаскивание` блоков и чаш · `Перетаскивание неба / WASD` камера · `1/2 (Q/E)` стопоры · `R` рестарт · `N` уровень · **`F9` Snap** |

| **Jade Serpent** *(2D храмовый шутер по сплайну)* | **Horizon Drift** *(3D закатная пустыня и багги)* |
| :---: | :---: |
| [![Jade Serpent — живой PNG-картридж](showcase/jade-serpent.png)](showcase/jade-serpent.png) | [![Horizon Drift — живой PNG-картридж](showcase/horizon-drift.png)](showcase/horizon-drift.png) |
| **Размер:** `304.51 КБ` *(пиксели `203.9 КБ` · сейв `244 Б` → `159 Б` · движок `100.0 КБ`)* | **Размер:** `247.24 КБ` *(пиксели `147.6 КБ` · сейв `205 Б` → `105 Б` · движок `99.1 КБ`)* |
| Храмовый marble-shooter (**12 уровней**): сплайн-трассы, цепочки 3+, магнитные откаты и каскадные комбо, спецшары Slow / Reverse / Bomb, 3D-шейдинг шаров и нативное сенсорное управление. | Аркадный 3D-багги в бесконечной закатной пустыне: процедурный террейн-чанк дюн, 4-колёсная подвеска, дрифт, трамплины с Air-бонусом, маяки со столбом света, нитро и мобильный D-Pad. |
| **Управление:** `Мышь / Тап` прицел и выстрел · `ПКМ / E / Тап по идолу` смена шара · `R` рестарт · **`F9` Snap** | **Управление:** `W/S` или `↑/↓` газ/тормоз · `A/D` или `←/→` руль · `Space/Shift` нитро и дрифт · `R` рестарт · **`F9` Snap** |

### Картриджи, созданные внешним ИИ по скиллу PlayNewGame

Оба картриджа ниже полностью созданы внешним ИИ по публичному гайду [`create-game-skill.md`](docs/architecture/create-game-skill.md):

| **Chroma Snake** *(2D цветная змейка)* | **Vesper Ward** *(3D коридорный FPS)* |
| :---: | :---: |
| [![Chroma Snake — живой PNG-картридж](showcase/chroma-snake.png)](showcase/chroma-snake.png) | [![Vesper Ward — живой PNG-картридж](showcase/vesper-ward.png)](showcase/vesper-ward.png) |
| **Размер:** `56.16 КБ` *(пиксели `15.3 КБ` · сейв `30 Б` → `32 Б` · движок `40.5 КБ`)* | **Размер:** `97.16 КБ` *(пиксели `31.1 КБ` · сейв `93 Б` → `86 Б` · движок `65.6 КБ`)* |
| Минималистичная цветная аркадная змейка на чистом WebGL2: каждый съеденный фрукт добавляет сегмент соответствующего цвета, процедурная графика и нативные жесты свайп/тап + портретный тач-пад. | Ретро 3D коридорный шутер от первого лица (**3 сектора**): процедурные стены и противники, процедурный звук выстрелов/эмбиента, 360° обзор мышью и мобильный D-Pad + свайп-прицеливание. |
| **Управление:** `Стрелки / WASD` поворот · `Тап или свайп` на мобильном · `R` рестарт · **`F9` Snap** | **Управление:** `WASD / ↑↓` движение · `Мышь / ←→ / Q-E` обзор · `ЛКМ / Space` выстрел · `Тач: D-Pad + свайп + Action` · `R` рестарт · **`F9` Snap** |

---

## Как устроен PNG/HTML-полиглот и Quine

```text
┌───────────────────┬───────────────────────────────┬──────────────────────┬───────────────────────┐
│ PNG Signature     │ IHDR + IDAT (960×540 RGB)     │ pnGm (PG01 + deflate)│ IEND + Reset Guard +  │
│ 89 50 4E 47 ...   │ Санитизированы под HTML5      │ Канонический сейв    │ #png-state (Base64) + │
│                   │ (LSB-флип синего канала)      │ ≤ 8 КБ               │ #png-engine (JS)      │
└───────────────────┴───────────────────────────────┴──────────────────────┴───────────────────────┘
  ↑ PNG-декодер читает до IEND и показывает стоп-кадр
  ↑ HTML5-парсер игнорирует мусор до Reset Guard, очищает DOM и запускает #png-engine с #png-state
```

- **Ноль внешних зависимостей и ноль сети в рантайме:** чистый strict TypeScript, нативный WebGL2 (GLSL ES 3.00), Web Audio API, `CompressionStream` и `DOMParser`. Все текстуры запекаются процедурно при старте, весь звук синтезируется.
- **100% валидный PNG и 100% рабочий `.html`:** `DOMParser`-санитайзер проверяет буфер `PNG + HTML_TAIL` и при случайном появлении ломающих HTML-последовательностей внутри `IDAT` флипает 1 младший бит синего канала углового пикселя до полного прохождения проверки.
- **Строгий детерминизм квиксейва:** вся симуляция работает на `dt = 1/60` и детерминированном PRNG `mulberry32`, а состояние пакуется побитово (`BitWriter`/`BitReader`) и проходит round-trip проверку `serialize → deserialize → serialize`.
- **Жёсткий бюджет:** итоговый `.png`-картридж ≤ **550 КБ** (целевой диапазон 180–400 КБ), снапшот состояния ≤ **8 КБ**, код `web-player` никогда не попадает внутрь картриджей.

Полная техническая спецификация — в [`docs/SPEC.md`](docs/SPEC.md).

---

## Структура монорепозитория

```text
PlayNewGame/
├── packages/
│   ├── cartridge-core/      # Ядро формата: PNG/CRC32, pnGm, полиглот-санитайзер, bitstream, Quine-рантайм
│   ├── proc-kit/            # Переиспользуемые процедурные модули: audio-synth, tex-baker, math3d, nav2d
│   └── web-player/          # Сайт-витрина для GitHub Pages: галерея, Drag & Drop, «оживающая фотография», X-Ray
├── games/
│   ├── aether-spire/        # Флагман (изометрический 3D action-roguelike: 3 биома, 3 босса, 16 реликвий)
│   ├── lamplight-pursuit/   # Картридж №1 (2D стелс-погоня со светом и nav2d)
│   ├── solar-cantilever/    # Картридж №2 (3D физическая головоломка-диорама, 5 уровней)
│   ├── jade-serpent/        # Картридж №3 (2D храмовый marble-shooter по сплайну, 12 уровней)
│   ├── horizon-drift/       # Картридж №4 (3D аркадный багги в бесконечной закатной пустыне)
│   ├── chroma-snake/        # Картридж №5 (2D цветная змейка — собрана внешним ИИ по скиллу)
│   └── vesper-ward/         # Картридж №6 (3D коридорный FPS, 3 сектора — собран внешним ИИ по скиллу)
├── tools/
│   ├── build-cartridge.ts   # CLI-сборщик .png-картриджей (Vite + headless Chromium)
│   ├── validate-cartridge.ts# CLI-валидатор PNG/CRC32/IHDR↔IDAT/pnGm/DOMParser/бюджета
│   └── dev-server.ts        # Локальный Vite dev-сервер с HMR для разработки игр
├── tests/e2e/               # Сквозные Playwright-гейты: офлайн file://, Quine Snap, web-player + X-Ray
└── showcase/                # Готовые .png-картриджи для витрины и README
```

---

## Быстрый старт и команды разработки

Требования: **Node.js ≥ 20** (рекомендуется 22).

```bash
npm ci
npx playwright install chromium   # один раз: нужен для build:cartridge и e2e
```

| Команда | Назначение |
| --- | --- |
| `npm run dev -- lamplight-pursuit` | Локальный dev-режим с HMR для выбранной игры (`lamplight-pursuit`, `solar-cantilever`, `test`) |
| `npm run build:cartridge -- <game>` | Собрать готовый `.png`-картридж в `dist/cartridges/<game>.png` |
| `npm run validate -- <file.png>` | Проверить PNG/CRC32, `IHDR↔IDAT`, `pnGm` round-trip, HTML5 DOMParser и бюджет байт |
| `npm run dev --workspace=@playnewgame/web-player` | Запустить локально веб-плеер и X-Ray инспектор |
| `npm run build --workspace=@playnewgame/web-player` | Собрать статику веб-плеера для GitHub Pages (`packages/web-player/dist/`) |
| `npm run typecheck` | Strict TypeScript проверка всех workspaces |
| `npm run lint` / `npm run format:check` | ESLint (`--max-warnings 0`) и Prettier |
| `npm test` | Юнит-тесты Vitest (кодек, полиглот, `proc-kit`, детерминизм обеих игр, `web-player`) |
| `npm run e2e` | Playwright E2E-гейты (офлайн `file://`, Quine `F9` / `#png-snap`, `web-player` + X-Ray) |

---

## Create Your Own Cartridge with AI

Вы можете создать собственную автономную `.png`-игру прямо в **ChatGPT, Claude или Gemini** — достаточно скопировать базовый промпт ниже, добавить описание или картинку-референс игры и воспользоваться полным гайд-скиллом [`docs/architecture/create-game-skill.md`](docs/architecture/create-game-skill.md).

1. **Скопируйте промпт** ниже (или нажмите **«Скопировать промпт»** в [веб-плеере](https://playnewgame.dev/)).
2. **Вставьте в ChatGPT / Claude / Gemini** вместе с идеей или эскизом желаемой игры.
3. **Соберите и проверьте картридж** (`npm run build:cartridge -- <my-game>` + `npm run validate`) и перетащите получившийся `.png` в плеер.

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

## Как создать свой картридж (гайд для разработчиков)

1. **Создайте пакет в `games/<your-game>/`:**
   Добавьте `package.json` (`"name": "@playnewgame/<your-game>"`, `"type": "module"`, `"sideEffects": false`, скрипт `"typecheck": "tsc --noEmit"`), `tsconfig.json` (`"extends": "../../tsconfig.base.json"`) и точку входа `src/index.ts`. Шаблоны — в [`docs/architecture/sdk-and-workspaces.md`](docs/architecture/sdk-and-workspaces.md).

2. **Реализуйте контракт `CartridgeGame` из `@playnewgame/cartridge-core`:**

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
         /* WebGL2-контекст, компиляция шейдеров, процедурные текстуры */
       },
       loadDefaultState() {
         /* Начальный зрелищный стоп-кадр, который станет картинкой .png */
       },
       step(dt: number, input: InputSnapshot) {
         /* Фиксированный шаг dt = 1/60, только mulberry32 (без Math.random/Date.now) */
       },
       render(_alpha: number) {
         /* Чистый рендер без мутации состояния симуляции */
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

3. **Соблюдайте инварианты платформы:**
   - Только нативные API браузера (WebGL2, Web Audio API) и модули `@playnewgame/cartridge-core` / `@playnewgame/proc-kit` — никаких тяжёлых движков, внешних шрифтов, растровых текстур или сетевых запросов.
   - Обязательный unit-тест детерминизма: `serializeState → deserializeState → serializeState` совпадает побайтово, и N шагов `step()` после восстановления дают идентичное состояние.
   - Размер итогового `.png` — до **550 КБ** (целевой 180–400 КБ), сырой сейв — до **8 КБ**.

4. **Соберите и прогоните все гейты:**

   ```bash
   npm run dev -- my-game
   npm run build:cartridge -- my-game
   npm run validate -- dist/cartridges/my-game.png
   CARTRIDGE_PATH=dist/cartridges/my-game.png npm run e2e
   ```

5. **Откройте PR:** убедитесь, что `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` и `npm run e2e` зелёные — GitHub Actions автоматически проверит те же гейты.

---

## Лицензия

Проект распространяется под лицензией **[MIT](LICENSE)**.
