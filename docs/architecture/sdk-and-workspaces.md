# Монорепозиторий (npm workspaces) и базовый SDK `cartridge-core`

Документ описывает устройство монорепозитория PlayNewGame, правила подключения пакетов и игр ролями
(`prockit`, `lamplight`, `solar`, `player`), а также контракт `CartridgeGame` и API `bitstream.ts`.
Первоисточник требований — `docs/SPEC.md` (§1, §2, §3.5, §4).
Самодостаточный скилл-гайд для создания новых игр внешними ИИ-чатами — `docs/architecture/create-game-skill.md`.

---

## 1. Структура workspaces и разрешение импортов

В корневом `package.json` объявлены workspaces:

```json
"workspaces": ["packages/*", "games/*"]
```

| Пакет / каталог | Имя пакета | Владелец | Назначение |
|---|---|---|---|
| `packages/cartridge-core/` | `@playnewgame/cartridge-core` | `core` | Контракт `CartridgeGame`, `bitstream`, PNG-кодек, `pnGm`, полиглот, рантайм |
| `packages/proc-kit/` | `@playnewgame/proc-kit` | `prockit` | Процедурный аудио-синтезатор, запекание текстур, `math3d`, `nav2d` |
| `packages/web-player/` | `@playnewgame/web-player` | `player` | Сайт-витрина для GitHub Pages (никогда не попадает в картридж) |
| `games/lamplight-pursuit/` | `@playnewgame/lamplight-pursuit` | `lamplight` (+ `prockit` в `src/render/`) | Картридж №1 (2D) |
| `games/solar-cantilever/` | `@playnewgame/solar-cantilever` | `solar` (+ `prockit` в `src/render/`) | Картридж №2 (3D) |
| `tools/` | *(корневой TS-проект)* | `core` | CLI-сборщик `build-cartridge.ts` и валидатор |
| `tests/e2e/` | *(корневой TS-проект)* | `player` | Playwright E2E-гейты |

### Прямые исходники без промежуточной сборки (`dist/` не нужен для dev/test)

Внутренние пакеты (`@playnewgame/*`) приватные (`"private": true`), используют ESM (`"type": "module"`) и
экспортируют TypeScript-исходники напрямую через `exports`, а также помечают `"sideEffects": false` для
tree-shaking в Vite/Rollup:

- `tsconfig.base.json` задаёт `"moduleResolution": "bundler"` и `"paths"` для `@playnewgame/cartridge-core`,
  `@playnewgame/proc-kit`, `@playnewgame/web-player` (корень `src/index.ts` и подмодули `src/*`).
- `vitest.config.ts` дублирует этот же alias, поэтому Vitest и `tsc` видят новые пакеты сразу после создания
  файлов в `packages/<имя>/src/`.
- Обновление `package-lock.json` (если нужно прилинковать новый workspace в `node_modules` или добавить
  dev-зависимость) выполняется только через `core` (`[ASK]`).

---

## 2. Единые команды качества

Запускаются из корня репозитория:

| Команда | Что делает |
|---|---|
| `npm run typecheck` | Запускает `tsc --noEmit` в корне (`tools/`, `tests/`, конфиги) и `tsc --noEmit` в каждом workspace со скриптом `typecheck`. |
| `npm run lint` | ESLint 9 (strict TypeScript, запрет `any`, `@ts-ignore` только с описанием ≥ 10 символов, `import type`, `--max-warnings 0`). |
| `npm run format:check` | Проверка форматирования Prettier (код и конфиги; `docs/` и `*.md` игнорируются). |
| `npm run format` | Автоформатирование Prettier. |
| `npm test` | Запуск всех юнит-тестов Vitest (`packages/*/src/**/*.test.ts`, `games/*/src/**/*.test.ts`, `tools/**/*.test.ts`; `tests/e2e/` исключены). |
| `npm run build:cartridge -- <game>` | Сборка PNG/HTML-картриджа (`test` / `bouncing-square` / `lamplight-pursuit` / `solar-cantilever`) в `dist/cartridges/<game>.png` (опции: `--out <path>`, `--steps <N>`). |
| `npm run validate -- <file.png>` | Полная валидация картриджа (PNG/CRC32/`IHDR↔IDAT`/`pnGm` round-trip/полиглотный хвост/`DOMParser`/бюджет ≤ 550 КБ; опция `--json`). |
| `npm run dev -- <game>` | Локальный dev-сервер Vite с HMR для удобной разработки игры (опция `--port <N>`). |
| `npm run e2e` | Сквозной Playwright-гейт офлайн-запуска `file://` и Quine-пересохранения (`tests/e2e/`). |

### Окружение типов

- `tsconfig.base.json` намеренно задаёт `"lib": ["ES2022", "DOM", "DOM.Iterable"]` и `"types": []`.
  Это защищает код картриджей и пакетов от случайного использования Node-глобалов (`Buffer`, `process` и т. д.).
- Node-типы (`"types": ["node"]`) включены только в корневом `tsconfig.json` для `tools/`, `tests/` и конфигов.
- Юнит-тесты импортируют функции Vitest явно (`import { describe, it, expect } from 'vitest'`), без глобалов.

---

## 3. Шаблоны для других ролей

Чтобы `npm run typecheck`, `npm run lint` и `npm test` автоматически подхватывали новый пакет или игру без
правок корневых конфигов, оформите `package.json` и `tsconfig.json` в своей зоне по шаблонам ниже.

### 3.1. Библиотечный пакет (`prockit` → `packages/proc-kit/`)

`packages/proc-kit/package.json`:

```json
{
  "name": "@playnewgame/proc-kit",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "sideEffects": false,
  "exports": {
    ".": {
      "types": "./src/index.ts",
      "default": "./src/index.ts"
    }
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  }
}
```

`packages/proc-kit/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*.ts"]
}
```

### 3.2. Игра-картридж (`lamplight`, `solar` → `games/<game>/`)

`games/lamplight-pursuit/package.json` (аналогично для `solar-cantilever`):

```json
{
  "name": "@playnewgame/lamplight-pursuit",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "sideEffects": false,
  "scripts": {
    "typecheck": "tsc --noEmit"
  }
}
```

`games/lamplight-pursuit/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*.ts"]
}
```

> Внутренние импорты из SDK и процедурного кита пишутся так:
> ```ts
> import { BitReader, BitWriter, mulberry32, type CartridgeGame } from '@playnewgame/cartridge-core';
> ```
> Для типов обязательно `import type` (включено правило `verbatimModuleSyntax`).
>
> Точка входа `games/<game>/src/index.ts` должна экспортировать фабрику `export function createGame(): CartridgeGame` —
> её автоматически подхватывают `npm run build:cartridge -- <game>` и `npm run dev -- <game>`.

### 3.3. Веб-плеер (`player` → `packages/web-player/`)

`packages/web-player/package.json`:

```json
{
  "name": "@playnewgame/web-player",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "typecheck": "tsc --noEmit"
  }
}
```

`packages/web-player/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*.ts"]
}
```

> Инвариант: ни одна игра и ни `cartridge-core`/`proc-kit` не имеют права импортировать `@playnewgame/web-player`.
> Код `tests/e2e/` и `playwright.config.ts` автоматически покрывается корневым `tsconfig.json`.

---

## 4. Контракт `CartridgeGame` (`packages/cartridge-core/src/types.ts`)

Соответствует `docs/SPEC.md` §3.5. Любое изменение контракта требует согласования с `core` (`[ASK]`) и
уведомления всех игровых ролей (`[FYI]`).

```ts
export type TouchControlProfile = 'none' | 'platformer' | 'dpad' | 'orbit' | 'custom';

export interface CartridgeMeta {
  id: string;                            // Стабильный строковый ID, например "lamplight-pursuit"
  title: string;                         // Отображаемое имя
  version: number;                       // Версия бинарной схемы сериализации игры
  resolution: [number, number];          // Целевой размер кадра, рекомендуется [960, 540]
  controlsHint: string;                  // Подсказка по управлению (1 строка)
  tutorial?: string;                     // Краткий туториал на английском (строки через \n)
  touchControls?: TouchControlProfile;   // Профиль адаптивного Touch-UI (по умолчанию 'none')
}

export interface CartridgeStatusOverlay {
  title: string;                // Заголовок баннера Game Over / Victory
  subtitle?: string;            // Опциональное пояснение
  actionLabel?: string;         // Текст кнопки рестарта (по умолчанию "Restart (R)")
}

export interface InputSnapshot {
  keysDown: Set<string>;        // Нажатые клавиши (KeyboardEvent.code)
  pointerX: number;             // Нормализованная координата X в [0, 1]
  pointerY: number;             // Нормализованная координата Y в [0, 1]
  pointerButtons: number;       // Битовая маска MouseEvent.buttons
  wheelDelta: number;           // Накопленная дельта колеса за тик
  isTouch?: boolean;            // true на сенсорных устройствах (auto-detect или pointerType === 'touch')
}

export interface CartridgeGame {
  readonly meta: CartridgeMeta;
  init(canvas: HTMLCanvasElement, audio: AudioContext | null): void;
  loadDefaultState(): void;
  step(dt: number, input: InputSnapshot): void;
  render(alpha: number): void;
  serializeState(): Uint8Array;
  deserializeState(bytes: Uint8Array): void;
  getDebugOverlayGeometry?(): Float32Array;
  getStatusOverlay?(): CartridgeStatusOverlay | null;
  onStatusAction?(): void;
  onRestart?(): void;
  resize?(width: number, height: number): void;
}
```

### Opt-in HiDPI/2K авторазрешение канваса (`game.resize?`)

- Если игра **не** реализует `resize?(width, height)`, `canvas.width/height` остаётся фиксированным (`meta.resolution`,
  обычно `960×540`) — 100% обратная совместимость.
- Если игра реализует `resize(width, height)`, рантайм на старте и при изменении размера окна (`window.resize` +
  `ResizeObserver`) вычисляет backing-размер `clientWidth/Height × min(devicePixelRatio, 2)` с сохранением пропорций
  `meta.resolution` в пределах `[meta.resolution .. 2560×1440]`, обновляет `canvas.width/height` и вызывает `game.resize(w, h)`.
- При `Snap (F9)` рантайм синхронно даунскейлит HiDPI-кадр через временный 2D-канвас обратно в `meta.resolution` (`960×540`),
  поэтому вес `IDAT`/`.png` картриджа не растёт (а картинка получает сглаженный SSAA-даунскейл).

### Адаптивный Touch-UI в рантайме (`meta.touchControls`)

Рантайм автоматически определяет сенсорное устройство (`matchMedia('(pointer: coarse)') || navigator.maxTouchPoints > 0`,
плюс авто-активация при первом событии `pointerType === 'touch'`), выставляет `touch-action: none` на `html/body/#png-canvas`
и показывает мультитач-оверлей `#png-touch-controls` только во время активной игры (скрыт на `#png-menu`/`#png-status` и
никогда не попадает на `.png`-картинку). В `#png-menu` для встроенных профилей отображается ручной переключатель
`#png-touch-toggle` (`Touch UI: On` / `Touch UI: Off`).

| Профиль `touchControls` | Виртуальные кнопки (`[data-png-key]`) | Ввод на `<canvas>` |
|---|---|---|
| `'platformer'` | Слева `◀` (`ArrowLeft`), `▶` (`ArrowRight`); справа `Focus` (`ShiftLeft`), `Jump` (`Space`) | Тап/драг вне кнопок -> `pointerX/pointerY` (прицеливание) |
| `'dpad'` | Слева крестовина (`ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`); справа `Action` (`Space`) | Тап/драг пробрасывается |
| `'orbit'` | Слева `L Stop` (`KeyQ`), `R Stop` (`KeyE`); справа `Reset Cam` (`KeyC`), `Drop` (`Space`) | Тап/драг -> орбита камеры и перетаскивание противовесов |
| `'none'` / `'custom'` | Оверлей `#png-touch-controls` и `#png-touch-toggle` не создаются | `touch-action: none` и проброс pointer/touch работают |

DOM-селекторы для QA/E2E: `#png-touch-controls` (`[data-png-touch-profile]`), `[data-png-key="<code>"]`,
`#png-touch-toggle` (`[data-png-touch-toggle]`, `aria-pressed`), `html[data-png-touch="1"|"0"]`.

### Обязательные свойства реализации игры

1. **Фиксированный шаг:** `step(dt, input)` вызывается рантаймом с постоянным `dt = 1 / 60`.
2. **Чистый рендер:** `render(alpha)` рисует мир по текущему состоянию и коэффициенту интерполяции
   `alpha ∈ [0, 1]`, не мутируя симуляцию и не храня скрытого игрового состояния.
3. **Детерминизм и квиксейв:** `serializeState() → deserializeState() → serializeState()` обязан давать
   побайтово идентичный буфер, а N шагов `step()` после восстановления — то же состояние мира, что без
   сохранения. Запрещены `Math.random()` и `Date.now()` в симуляции.
4. **Бюджет снапшота:** `serializeState()` должен укладываться в ≤ 8 КБ (целевые значения для игр: 2–4 КБ).

---

## 5. Побитовая сериализация и PRNG (`packages/cartridge-core/src/bitstream.ts`)

`BitWriter` и `BitReader` упаковывают данные в компактный LSB-first поток бит с автоматическим расширением
буфера и без зависимости от порядка свойств объектов.

| Метод (`BitWriter` / `BitReader`) | Назначение |
|---|---|
| `writeBits(v, bits)` / `readBits(bits)` | Беззнаковое целое произвольной битности `0..32` |
| `writeSigned(v, bits)` / `readSigned(bits)` | Знаковое целое в дополнительном коде `0..32` бит |
| `writeBool(v)` / `readBool()` | 1-битовый флаг |
| `writeFixed(v, min, max, bits)` / `readFixed(min, max, bits)` | Квантованный `float` из `[min, max]` (например, угол в 10 бит, координата в 14 бит); безопасный clamp и побайтовая идемпотентность |
| `writeDelta(v, base, deltaBits, fullBits?)` / `readDelta(base, deltaBits, fullBits?)` | Дельта-кодирование целого: 1 бит флага + знаковая дельта (`0..31` бит), либо полный fallback (`1..32` бит) |
| `writeFloat32(v)` / `readFloat32()` | Точный IEEE-754 `float32` (32 бита, работает на любом битовом смещении) |
| `writeBytes(u8)` / `readBytes(len)` | Произвольный массив байт |
| `align()` | Выравнивание до следующей границы байта (дополнение нулями) |
| `toUint8Array()` | Компактная копия записанных байт |

### Детерминированный PRNG `mulberry32`

```ts
import { BitReader, BitWriter, mulberry32 } from '@playnewgame/cartridge-core';

const rng = mulberry32(0x12345678);
const x = rng.next();       // [0, 1)
const v = rng.range(-1, 1); // [-1, 1)
const n = rng.int(0, 3);    // 0 | 1 | 2 | 3

// Сохранение в снапшот:
const w = new BitWriter();
w.writeBits(rng.state, 32);

// Восстановление из снапшота:
const r = new BitReader(w.toUint8Array());
const restored = mulberry32(r.readBits(32)); // или existingRng.state = r.readBits(32)
```
