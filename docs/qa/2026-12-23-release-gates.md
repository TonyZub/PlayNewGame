# Итоговый QA-отчёт релиза PlayNewGame (Фаза 5, #13)

- **Дата:** 2026-12-23
- **Роль:** `player`

## Сводка бюджета витринных картриджей

| Картридж | Итого | Лимит | Пиксели (PNG/IDAT) | Сейв (`pnGm` + Base64 / raw) | Движок JS | CRC32 / DOMParser / Quine |
|---|---:|---:|---:|---:|---:|---|
| `showcase/lamplight-pursuit.png` | **249.97 КБ** (255,972 Б) | ≤ 350 КБ (жёсткий 550 КБ) | 164.81 КБ (65.9%) | 1.56 КБ (raw 899 Б, `deflate-raw`) | 83.37 КБ | PASS (9/9 validate + 3-gen Quine) |
| `showcase/solar-cantilever.png` | **262.02 КБ** (268,307 Б) | ≤ 400 КБ (жёсткий 550 КБ) | 154.39 КБ (58.9%) | 0.95 КБ (raw 689 Б, `deflate-raw`) | 106.45 КБ | PASS (9/9 validate + 3-gen Quine) |

## Пройденные гейты

- `npm run typecheck`: PASS (корень + `@playnewgame/cartridge-core`, `@playnewgame/proc-kit`, `@playnewgame/web-player`, `@playnewgame/lamplight-pursuit`, `@playnewgame/solar-cantilever`).
- `npm run lint`: PASS (`--max-warnings 0`).
- `npm run format:check`: PASS.
- `npm test`: PASS (15 test files, 98/98 tests).
- `npm run build --workspace=@playnewgame/web-player`: PASS (статика GitHub Pages с `cartridges/manifest.json`, содержащим оба витринных картриджа).
- `npm run e2e`: PASS (4/4: `web-player.spec.ts` + `polyglot-quine.spec.ts` для `test.png`, `lamplight-pursuit.png`, `solar-cantilever.png` — `offline: true`, `file://`, `0 console.error`, `F9` → `test2.png` → `validate` → `test2.html` → `#png-snap` → `test3.png` → `validate`).
- `crew scan-secrets`: PASS (0 секретов).
- Визуальная проверка: `showcase/lamplight-pursuit.png`, `showcase/solar-cantilever.png`, `sandbox/player/shots/web-player-showcase.png`.
