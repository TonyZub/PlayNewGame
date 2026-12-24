# Итоговый QA-отчёт релиза PlayNewGame (витрина из 6 игр, #38)

- **Дата:** 2026-12-24
- **Роль:** `player`

## Сводка бюджета 6 витринных картриджей

| Картридж | Итого | Лимит | Пиксели (PNG/IDAT) | Сейв (`pnGm` + Base64 / raw) | Движок JS | CRC32 / DOMParser / Quine / Touch |
|---|---:|---:|---:|---:|---:|---|
| `showcase/lamplight-pursuit.png` | **260.84 КБ** (267,097 Б) | ≤ 350 КБ (жёсткий 550 КБ) | 156.79 КБ (60.1%) | 1.16 КБ (raw 893 Б, `deflate-raw`) | 102.66 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `platformer`) |
| `showcase/solar-cantilever.png` *(5 уровней)* | **268.29 КБ** (274,730 Б) | ≤ 400 КБ (жёсткий 550 КБ) | 142.48 КБ (53.1%) | 0.62 КБ (raw 609 Б, `deflate-raw`) | 124.97 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `orbit`) |
| `showcase/jade-serpent.png` *(12 уровней)* | **304.51 КБ** (311,818 Б) | ≤ 320 КБ (жёсткий 550 КБ) | 203.87 КБ (67.0%) | 0.41 КБ (raw 244 Б, `deflate-raw`) | 100.00 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `custom`) |
| `showcase/horizon-drift.png` | **247.24 КБ** (253,170 Б) | ≤ 380 КБ (жёсткий 550 КБ) | 147.59 КБ (59.7%) | 0.28 КБ (raw 205 Б, `deflate-raw`) | 99.13 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `dpad`) |
| `showcase/chroma-snake.png` *(внешний ИИ)* | **56.16 КБ** (57,506 Б) | ≤ 150 КБ (жёсткий 550 КБ) | 15.31 КБ (27.3%) | 0.11 КБ (raw 30 Б, `deflate-raw`) | 40.51 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + native touch/swipe) |
| `showcase/vesper-ward.png` *(внешний ИИ, 3D FPS)* | **97.16 КБ** (99,488 Б) | ≤ 200 КБ (жёсткий 550 КБ) | 31.11 КБ (32.0%) | 0.24 КБ (raw 93 Б, `deflate-raw`) | 65.58 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `dpad`) |

## Пройденные гейты

- `npm run typecheck`: PASS (корень + все 10 workspaces).
- `npm run lint`: PASS (`--max-warnings 0`).
- `npm run format:check`: PASS.
- `npm test`: PASS (**22** test files, **152/152** tests).
- `npm run build --workspace=@playnewgame/web-player`: PASS (статика GitHub Pages с `cartridges/manifest.json` на все 6 витринных картриджей в симметричной сетке 3×2).
- `npm run e2e`: PASS (**22/22** за `1.8m` по 3 проектам Playwright):
  - `chromium` (desktop, `hasTouch: false`, 8/8): `polyglot-quine.spec.ts` на `test.png` и всех 6 `showcase/*.png` + `web-player.spec.ts` (галерея 6 игр, `chroma-snake` из галереи, `vesper-ward` через file input, X-Ray, `#copy-ai-prompt`).
  - `mobile-landscape` (`844×390`, `hasTouch: true`, 7/7): `mobile-touch.spec.ts` на всех 6 витринных играх (`platformer`, `orbit`, `custom`, `dpad`, `chroma-snake`, `vesper-ward` `dpad`) + мобильный `web-player` без горизонтального переполнения.
  - `mobile-portrait` (`390×844`, `hasTouch: true`, 7/7): те же 7 мобильных гейтов в портретной ориентации.
- `crew scan-secrets`: PASS (0 секретов).
- Визуальная проверка: `showcase/vesper-ward.png` и `sandbox/player/shots/web-player-6games.png` (живой 3D FPS Vesper Ward в sandbox iframe + 3×2 галерея из 6 игр + X-Ray `97.16 КБ` + AI Prompt Builder) просмотрены глазами.
