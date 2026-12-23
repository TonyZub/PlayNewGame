## Отчёт по задаче #7 (`@playnewgame/proc-kit` — `tex-baker.ts` и `nav2d.ts`)

### Что сделано
1. **`packages/proc-kit/src/tex-baker.ts`:**
   - Детерминированное запекание бесшовных процедурных текстур `256×256` (RGBA `Uint8Array` + бесшовная `heightMap` на `mulberry32` и периодическом целочисленном хеш-шуме на торе, 0 `Math.random()`):
     - `bakePaperGrain` — волокнистое зерно бумаги и потёртой туши (*Lamplight Pursuit*);
     - `bakeStoneMasonry` — ряды каменной кладки со смещением, швами раствора и сколами (*Lamplight Pursuit*);
     - `bakeConcrete` — архитектурный кремовый бетон с порами и швами опалубки (*Solar Cantilever*).
   - `normalMapFromHeight` — генерация бесшовной карты нормалей фильтром Собеля 3×3 с тороидальным зацикливанием краёв.
   - `uploadTexture2D` — загрузка RGBA-текстуры в `WebGL2RenderingContext` (`REPEAT`/`CLAMP_TO_EDGE`, `LINEAR`/`NEAREST`, мипмапы).
   - Юнит-тесты `packages/proc-kit/src/tex-baker.test.ts` (3 теста): побайтовый детерминизм, бесшовность границ по X/Y, валидные единичные нормали (`nz > 0`, `|n| ≈ 1`), WebGL2 upload, бенчмарк времени запекания `< 30 мс`.
2. **`packages/proc-kit/src/nav2d.ts`:**
   - `buildNavGraph` — связный граф платформ для 2D-платформеров (Y-вниз): краевые и промежуточные узлы с проверкой габарита агента, двунаправленные рёбра `walk`, падения с краёв `fall` и физические параболические прыжки `jump` (проверка достижимости по `maxSpeed`/`jumpSpeed`/`gravity` и проверка отсутствия коллизий траектории со всеми платформами).
   - `findNearestNode` — ближайший узел с детерминированным tie-breaking по `id`.
   - `findPath` — быстрый детерминированный A* (tie-breaking по `(f, id)`) с поддержкой динамических штрафов `nodePenalty` и `edgePenalty` (для флангового обхода и избегания луча фонаря в *Lamplight Pursuit*).
   - `getNavDebugSegments` — экспорт плоского `Float32Array` отрезков `[x0, y0, x1, y1, ...]` с параболической аппроксимацией дуг для `getDebugOverlayGeometry()`.
   - Юнит-тесты `packages/proc-kit/src/nav2d.test.ts` (4 теста): перепрыжки через пропасти и ярусы, спуск в яму, блокировка вертикальной стеной, недостижимые платформы, детерминизм и обход штрафов, валидные debug-сегменты.
3. **Оптимизация бюджета размера всего `@playnewgame/proc-kit` ≤ 15 КБ min:**
   - Ужаты внутренние хелперы `math3d.ts` (5.77 → 4.50 КБ) и `audio-synth.ts` (5.64 → 4.60 КБ) при полном сохранении публичного API и всех тестов (включая `OfflineAudioContext` без клиппинга).
   - Обновлены `packages/proc-kit/package.json` (`./tex-baker`, `./nav2d`), `packages/proc-kit/src/index.ts` и `docs/proc/proc-kit.md`.

### Замеры минифицированного размера (Vite/esbuild, `minify: 'esbuild'`, `preserveEntrySignatures: 'strict'`)
| Модуль | Минифицированный размер (ESM, все экспорты) |
|---|---:|
| `packages/proc-kit/src/math3d.ts` | **4 610 Б (4.50 КБ)** |
| `packages/proc-kit/src/audio-synth.ts` *(ext `@playnewgame/cartridge-core`)* | **4 707 Б (4.60 КБ)** |
| `packages/proc-kit/src/tex-baker.ts` *(ext `@playnewgame/cartridge-core`)* | **2 371 Б (2.32 КБ)** |
| `packages/proc-kit/src/nav2d.ts` | **3 400 Б (3.32 КБ)** |
| **Весь `@playnewgame/proc-kit` (`src/index.ts`, все 4 модуля)** | **15 260 Б (14.90 КБ ≤ 15.00 КБ)** |

*(Без таблицы ESM-реэкспортов `export{...}` — как при сборке IIFE-картриджа — тело всех 4 модулей весит ~14.0 КБ; благодаря `"sideEffects": false` каждая игра забирает только используемые модули.)*

### Бенчмарк запекания `256×256` (headless Chromium, бюджет < 30 мс)
| Текстура | Время запекания |
|---|---:|
| `bakePaperGrain(256)` | **9.7 мс** |
| `bakeStoneMasonry(256)` | **10.6 мс** |
| `bakeConcrete(256)` | **9.7 мс** |
| `normalMapFromHeight(256×256)` | **6.2 мс** |

### Проверка звука без клиппинга (`OfflineAudioContext`, 36 одновременных голосов + эмбиент)
- `peak = 0.9262` (**−0.67 dBFS ≤ 0 dBFS**), `rms = 0.2504`, `nanCount = 0`.

### Вывод проверок
- `npm run typecheck` (корень + все 5 workspaces) — **PASS (exit 0)**
- `npm run lint` (`eslint . --max-warnings 0`) — **PASS (exit 0)**
- `npm run format:check` (`prettier --check .`) — **PASS (exit 0)**
- `npm test` (Vitest) — **PASS (13/13 файлов, 92/92 тестов, включая 21/21 в `packages/proc-kit/`)**
