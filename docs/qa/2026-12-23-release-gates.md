# Итоговый QA-отчёт релиза PlayNewGame (витрина из 4 игр, #35)

- **Дата:** 2026-12-24
- **Роль:** `player`

## Сводка бюджета 4 витринных картриджей

| Картридж | Итого | Лимит | Пиксели (PNG/IDAT) | Сейв (`pnGm` + Base64 / raw) | Движок JS | CRC32 / DOMParser / Quine / Touch |
|---|---:|---:|---:|---:|---:|---|
| `showcase/lamplight-pursuit.png` | **260.84 КБ** (267,097 Б) | ≤ 350 КБ (жёсткий 550 КБ) | 156.79 КБ (60.1%) | 1.16 КБ (raw 893 Б, `deflate-raw`) | 102.66 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `platformer`) |
| `showcase/solar-cantilever.png` *(5 уровней)* | **268.29 КБ** (274,730 Б) | ≤ 400 КБ (жёсткий 550 КБ) | 142.48 КБ (53.1%) | 0.62 КБ (raw 609 Б, `deflate-raw`) | 124.97 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `orbit`) |
| `showcase/jade-serpent.png` *(12 уровней)* | **304.51 КБ** (311,818 Б) | ≤ 320 КБ (жёсткий 550 КБ) | 203.87 КБ (67.0%) | 0.41 КБ (raw 244 Б, `deflate-raw`) | 100.00 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `custom`) |
| `showcase/horizon-drift.png` | **247.24 КБ** (253,170 Б) | ≤ 380 КБ (жёсткий 550 КБ) | 147.59 КБ (59.7%) | 0.28 КБ (raw 205 Б, `deflate-raw`) | 99.13 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `dpad`) |

## Пройденные гейты

- `npm run typecheck`: PASS (корень + все 9 workspaces).
- `npm run lint`: PASS (`--max-warnings 0`).
- `npm run format:check`: PASS.
- `npm test`: PASS (**21** test file, **141/141** tests).
- `npm run build --workspace=@playnewgame/web-player`: PASS (статика GitHub Pages с `cartridges/manifest.json` на все 4 витринных картриджа в порядке 2×2).
- `npm run e2e`: PASS (**16/16** за `57.7s` по 3 проектам Playwright):
  - `chromium` (desktop, `hasTouch: false`, 6/6): `polyglot-quine.spec.ts` на `test.png` и всех 4 `showcase/*.png` + `web-player.spec.ts` (галерея 4 игр, `jade-serpent` из галереи, `horizon-drift` через file input, X-Ray, `#copy-ai-prompt`).
  - `mobile-landscape` (`844×390`, `hasTouch: true`, 5/5): `mobile-touch.spec.ts` на всех 4 витринных играх (`platformer`, `orbit`, `custom`, `dpad`) + мобильный `web-player` без горизонтального переполнения.
  - `mobile-portrait` (`390×844`, `hasTouch: true`, 5/5): те же 5 мобильных гейтов в портретной ориентации.
- `crew scan-secrets`: PASS (0 секретов).
- Визуальная проверка: `showcase/jade-serpent.png`, `showcase/horizon-drift.png` и `sandbox/player/shots/web-player-4games.png` (живой 3D-рендер Horizon Drift + 2×2 галерея из 4 игр + X-Ray + AI Prompt Builder) просмотрены глазами.
