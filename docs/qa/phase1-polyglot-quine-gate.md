# QA-отчёт Фазы 1: Playwright E2E-гейт полиглота/Quine и GitHub Actions CI (#5)

- **Дата:** 2026-12-23
- **Роль:** `player`
- **Задача:** [#5](https://github.com/TonyZub/PlayNewGame/issues/5)
- **Базовый коммит ядра:** `e396ef3` (`#4`, тестовый картридж «Прыгающий квадрат»)

## Артефакты гейта

- `playwright.config.ts` — конфигурация headless Chromium (WebGL2 SwiftShader, `acceptDownloads: true`, viewport `960×540`).
- `tests/e2e/polyglot-quine.spec.ts` — сквозной гейт (поддерживает `CARTRIDGE_PATH` / `CARTRIDGE_PATHS`, по умолчанию `dist/cartridges/test.png`):
  1. Проверка сигнатуры PNG, лимита `≤ 550 КБ` и прогон `npm run validate`.
  2. Копирование `.png → .html`, открытие по `file://` в `offline: true`, контроль `0 console.error`, `0 pageerror`, `0` внешних сетевых запросов (`file:/blob:/data:/about:` only), `html[data-png-ready="1"]`, очищенного DOM и живого `#png-canvas` (6 `requestAnimationFrame`).
  3. Триггер Quine `Snap` клавишей `F9`, перехват скачивания `test2.png`, повторный прогон `npm run validate`.
  4. Повторное офлайн-открытие `test2.png` как `test2.html` по `file://`, триггер `Snap` кликом на `#png-snap[data-png-snap]`, перехват и валидация `test3.png`.
- `.github/workflows/ci.yml` — CI-workflow на `push`/`pull_request` в `main` (`npm ci`, `typecheck`, `lint`, `format:check`, `test`, установка Chromium, `build:cartridge -- test`, `validate`, `e2e`, артефакты Playwright при падении).

## Результаты проверок

| Проверка | Команда | Результат |
|---|---|---|
| Typecheck | `npm run typecheck` | PASS |
| Lint | `npm run lint` | PASS (`0 warnings`) |
| Format | `npm run format:check` | PASS |
| Unit tests | `npm test` | PASS (`42/42`) |
| Build test cartridge | `npm run build:cartridge -- test` | PASS (`69,169 B / 67.55 KB`, 0 sanitizer flips) |
| Validate cartridge | `npm run validate -- dist/cartridges/test.png` | PASS (`9/9` checks) |
| Playwright E2E gate | `npm run e2e` | PASS (`1/1`, gen1 → F9 → gen2 → `#png-snap` → gen3, 7.3s) |

## Вывод валидатора (`dist/cartridges/test.png`)

```text
[PASS] Cartridge validation: test.png
  ✓ size-budget: 69,169 B (67.55 KB) <= 550 KB
  ✓ png-signature: Valid 8-byte PNG signature
  ✓ chunk-crc32: All 4 chunks passed CRC32
  ✓ ihdr-idat: 960x540 8-bit RGB (colorType=2), 1,555,200 RGB bytes decoded
  ✓ pngm-roundtrip: PG01 gameIdHash=0xafd071e5, raw=40 B, stored=34 B (deflate-raw=true)
  ✓ polyglot-reset-guard: HTML Reset Guard present after IEND
  ✓ polyglot-state-mirror: #png-state Base64 mirror matches canonical pnGm (64 B)
  ✓ polyglot-engine: #png-engine present (22,513 B (21.99 KB))
  ✓ polyglot-html5-domparser: DOMParser (iso-8859-1 -> text/html) verified #png-state and #png-engine byte-for-byte
  Chunks:
    - IHDR @ 8 (25 B, crc=0xb63f502c OK)
    - IDAT @ 33 (46257 B, crc=0x16458046 OK)
    - pnGm @ 46290 (59 B, crc=0xf5530b1d OK)
    - IEND @ 46349 (12 B, crc=0xae426082 OK)
  Byte budget breakdown:
    - Pixels (PNG/IDAT):  46,302 B (45.22 KB) (66.9%)
    - State (pnGm+b64):   123 B (0.12 KB) (0.2%) [raw state: 40 B]
    - Engine + HTML tail: 22,744 B (22.21 KB) (32.9%) [engine JS: 22,513 B (21.99 KB)]
    - Total:              69,169 B (67.55 KB) / 550.00 KB (12.3% of hard limit)
```
