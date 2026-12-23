# Итоговый QA-отчёт релиза PlayNewGame (обновлён в #23)

- **Дата:** 2026-12-23
- **Роль:** `player`

## Сводка бюджета витринных картриджей

| Картридж | Итого | Лимит | Пиксели (PNG/IDAT) | Сейв (`pnGm` + Base64 / raw) | Движок JS | CRC32 / DOMParser / Quine |
|---|---:|---:|---:|---:|---:|---|
| `showcase/lamplight-pursuit.png` | **253.82 КБ** (259,916 Б) | ≤ 350 КБ (жёсткий 550 КБ) | 156.79 КБ (61.8%) | 1.16 КБ (raw 893 Б, `deflate-raw`) | 95.65 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine) |
| `showcase/solar-cantilever.png` *(5 уровней)* | **261.06 КБ** (267,321 Б) | ≤ 400 КБ (жёсткий 550 КБ) | 142.48 КБ (54.6%) | 0.62 КБ (raw 609 Б, `deflate-raw`) | 117.73 КБ | PASS (9/9 validate + `#png-menu` + 3-gen Quine) |

## Пройденные гейты

- `npm run typecheck`: PASS (корень + `@playnewgame/cartridge-core`, `@playnewgame/proc-kit`, `@playnewgame/web-player`, `@playnewgame/lamplight-pursuit`, `@playnewgame/solar-cantilever`).
- `npm run lint`: PASS (`--max-warnings 0`).
- `npm run format:check`: PASS.
- `npm test`: PASS (15 test files, 105/105 tests).
- `npm run build --workspace=@playnewgame/web-player`: PASS (статика GitHub Pages с `cartridges/manifest.json`, содержащим оба обновлённых витринных картриджа).
- `npm run e2e`: PASS (4/4 за `22.1s`: `web-player.spec.ts` + `polyglot-quine.spec.ts` для `test.png`, `lamplight-pursuit.png`, `solar-cantilever.png` — `offline: true`, `file://`, `0 console.error`, `#png-menu` → `#png-play`, `KeyR` restart, `F9` → `test2.png` → `validate` → `test2.html` (`Saved state` + `Resume`) → `#png-snap` → `test3.png` → `validate`).
- `crew scan-secrets`: PASS (0 секретов).
- Визуальная проверка: `showcase/lamplight-pursuit.png` и `showcase/solar-cantilever.png` просмотрены глазами (960×540, чистый кадр без DOM-меню).
