# Итоговый QA-отчёт релиза PlayNewGame (обновлён в #28)

- **Дата:** 2026-12-24
- **Роль:** `player`

## Сводка бюджета витринных картриджей

| Картридж | Итого | Лимит | Пиксели (PNG/IDAT) | Сейв (`pnGm` + Base64 / raw) | Движок JS | CRC32 / DOMParser / Quine / Touch |
|---|---:|---:|---:|---:|---:|---|
| `showcase/lamplight-pursuit.png` | **260.84 КБ** (267,097 Б) | ≤ 350 КБ (жёсткий 550 КБ) | 156.79 КБ (60.1%) | 1.16 КБ (raw 893 Б, `deflate-raw`) | 102.66 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `platformer`) |
| `showcase/solar-cantilever.png` *(5 уровней)* | **268.29 КБ** (274,730 Б) | ≤ 400 КБ (жёсткий 550 КБ) | 142.48 КБ (53.1%) | 0.62 КБ (raw 609 Б, `deflate-raw`) | 124.97 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine + Touch `orbit`) |

## Пройденные гейты

- `npm run typecheck`: PASS (корень + все 7 workspaces).
- `npm run lint`: PASS (`--max-warnings 0`).
- `npm run format:check`: PASS.
- `npm test`: PASS (16 test files, 116/116 tests).
- `npm run build --workspace=@playnewgame/web-player`: PASS (статика GitHub Pages с `cartridges/manifest.json` для обоих витринных картриджей).
- `npm run e2e`: PASS (**10/10** за `33.1s` по 3 проектам Playwright):
  - `chromium` (desktop, `hasTouch: false`): `polyglot-quine.spec.ts` (`test.png`, `lamplight-pursuit.png`, `solar-cantilever.png` — проверка скрытого `#png-touch-controls`, `#png-menu` → `#png-play`, `KeyR`, 3-gen Quine) + `web-player.spec.ts`.
  - `mobile-landscape` (`844×390`, `hasTouch: true`, `isMobile: true`): `mobile-touch.spec.ts` (`lamplight-pursuit` `platformer`, `solar-cantilever` `orbit` — `#png-touch-toggle`, автопоявление `#png-touch-controls`, тапы по виртуальным кнопкам и `<canvas>`, чистый мобильный `Snap` + `validate` + `web-player` без горизонтального переполнения).
  - `mobile-portrait` (`390×844`, `hasTouch: true`, `isMobile: true`): те же 3 мобильных гейта в портретной ориентации.
- `crew scan-secrets`: PASS (0 секретов).
- Визуальная проверка: `sandbox/player/shots/mobile-touch-controls.png` (`844×390` landscape) и `sandbox/player/shots/mobile-web-player-portrait.png` (`390×844` portrait) просмотрены глазами.
