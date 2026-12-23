# Итоговый QA-отчёт релиза PlayNewGame (обновлён в #17)

- **Дата:** 2026-12-23
- **Роль:** `player`

## Сводка бюджета витринных картриджей

| Картридж | Итого | Лимит | Пиксели (PNG/IDAT) | Сейв (`pnGm` + Base64 / raw) | Движок JS | CRC32 / DOMParser / Quine |
|---|---:|---:|---:|---:|---:|---|
| `showcase/lamplight-pursuit.png` | **247.60 КБ** (253,544 Б) | ≤ 350 КБ (жёсткий 550 КБ) | 157.38 КБ (63.6%) | 1.15 КБ (raw 876 Б, `deflate-raw`) | 88.84 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine) |
| `showcase/solar-cantilever.png` | **255.74 КБ** (261,880 Б) | ≤ 400 КБ (жёсткий 550 КБ) | 142.42 КБ (55.7%) | 0.62 КБ (raw 609 Б, `deflate-raw`) | 112.47 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine) |

## Пройденные гейты

- `npm run typecheck`: PASS (корень + `@playnewgame/cartridge-core`, `@playnewgame/proc-kit`, `@playnewgame/web-player`, `@playnewgame/lamplight-pursuit`, `@playnewgame/solar-cantilever`).
- `npm run lint`: PASS (`--max-warnings 0`).
- `npm run format:check`: PASS.
- `npm test`: PASS (15 test files, 101/101 tests).
- `npm run build --workspace=@playnewgame/web-player`: PASS (статика GitHub Pages с `cartridges/manifest.json`, содержащим оба обновлённых витринных картриджа).
- `npm run e2e`: PASS (4/4: `web-player.spec.ts` + `polyglot-quine.spec.ts` для `test.png`, `lamplight-pursuit.png`, `solar-cantilever.png` — `offline: true`, `file://`, `0 console.error`, `#png-menu` → `#png-play`, `KeyR` restart, `F9` → `test2.png` → `validate` → `test2.html` (`Saved state` + `Resume`) → `#png-snap` → `test3.png` → `validate`).
- `crew scan-secrets`: PASS (0 секретов).
- Визуальная проверка: `sandbox/player/shots/start-menu.png`, `showcase/lamplight-pursuit.png`, `showcase/solar-cantilever.png`, `sandbox/player/shots/web-player-showcase.png`.
