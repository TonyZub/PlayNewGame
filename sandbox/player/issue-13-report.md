# Отчёт по задаче #13 (`player`): Финальный релиз — `showcase/`, `README.md`, GitHub Pages и полные E2E-гейты

- **Дата:** 2026-12-23
- **Роль:** `player`
- **ТЗ:** `docs/tasks/13-release-showcase-pages.md` (`docs/SPEC.md` §1, §6, §7, §8)

## Что сделано

1. **Витринные картриджи (`showcase/`):**
   - Пересобраны и провалидированы оба картриджа, скопированы в `showcase/` (`.gitattributes` фиксирует `*.png binary`):
     - `showcase/lamplight-pursuit.png` — **255,972 Б (249.97 КБ)** ≤ 350 КБ (пиксели 164.81 КБ / 65.9%, сейв 899 Б → 668 Б / 0.6%, движок JS 83.37 КБ / 33.4%, 0 sanitizer flips, 9/9 PASS).
     - `showcase/solar-cantilever.png` — **268,307 Б (262.02 КБ)** ≤ 400 КБ (пиксели 154.39 КБ / 58.9%, сейв 689 Б → 399 Б / 0.4%, движок JS 106.45 КБ / 40.7%, 0 sanitizer flips, 9/9 PASS).
2. **Публичный `README.md`:**
   - Живая витрина с обеими картинками `showcase/lamplight-pursuit.png` и `showcase/solar-cantilever.png` рядом, реальными размерами, управлением, инструкцией «скачай → переименуй в `.html` → играй офлайн» и ссылкой на GitHub Pages (`https://tonyzub.github.io/PlayNewGame/`).
   - Схема формата PNG/HTML-полиглота и Quine (`F9` / Snap), карта монорепозитория, таблица команд разработки, гайд **«Как создать свой картридж»** под MIT и блок лицензии.
3. **GitHub Actions (CI и Pages):**
   - `.github/workflows/pages.yml` — сборка и валидация `lamplight-pursuit` и `solar-cantilever`, сборка `@playnewgame/web-player` и деплой статики на GitHub Pages (`actions/configure-pages@v5`, `upload-pages-artifact@v3`, `deploy-pages@v4`).
   - `.github/workflows/ci.yml` — полный прогон `typecheck`, `lint`, `format:check`, `test`, сборка и валидация `test`, `lamplight-pursuit`, `solar-cantilever` и `showcase/*.png`, сборка `web-player` и `npm run e2e` по всем трём картриджам + `web-player.spec.ts`.
4. **Веб-плеер и E2E-гейты:**
   - `packages/web-player/vite.config.ts` — при наличии `showcase/*.png` публикует в `manifest.json` строго отсортированную витрину (`lamplight-pursuit.png`, `solar-cantilever.png`).
   - `packages/web-player/src/styles.css` — расширена колонка X-Ray (`416px`) и подогнаны отступы таблицы, чтобы длинные размеры (`154.34 КБ`) и бейджи `CRC32` отображались без обрезания.
   - `tests/e2e/polyglot-quine.spec.ts` — по умолчанию прогоняет офлайн `file://` + Quine (`F9` → `test2.png` → `validate` → `test2.html` → `#png-snap` → `test3.png`) на обоих `showcase/*.png` (с проверкой целевых бюджетов ≤ 350 КБ / ≤ 400 КБ) и `dist/cartridges/test.png`.
   - `tests/e2e/web-player.spec.ts` — проверяет обе витринные игры в галерее (`960×540` превью), запуск `lamplight-pursuit` из галереи и `solar-cantilever` через file input в изолированном `iframe` (`sandbox="allow-scripts allow-downloads"`), X-Ray инспектор, скачивание и сворачивание.

## Результаты проверок

| Проверка | Результат |
|---|---|
| `npm run typecheck` | PASS (все 6 workspaces) |
| `npm run lint` | PASS (`0 warnings`) |
| `npm run format:check` | PASS |
| `npm test` | PASS (`15` файлов, `98/98` тестов) |
| `npm run validate -- showcase/lamplight-pursuit.png` | PASS (`249.97 КБ`, 9/9) |
| `npm run validate -- showcase/solar-cantilever.png` | PASS (`262.02 КБ`, 9/9) |
| `npm run build --workspace=@playnewgame/web-player` | PASS (`manifest.json`: `lamplight-pursuit.png`, `solar-cantilever.png`; JS 11.17 КБ gz, CSS 3.26 КБ gz) |
| `npm run e2e` | PASS (`4/4`: `web-player.spec.ts` + `polyglot-quine.spec.ts` на `test.png`, `lamplight-pursuit.png`, `solar-cantilever.png`) |
| `crew scan-secrets` | PASS (0 секретов) |
| Визуальная проверка | Просмотрены `showcase/lamplight-pursuit.png`, `showcase/solar-cantilever.png` и `sandbox/player/shots/web-player-showcase.png` — живой 3D-рендер, обе игры в галерее, полная таблица X-Ray и CRC32 без обрезаний |
