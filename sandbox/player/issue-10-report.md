# Отчёт по задаче #10 (`player`): `@playnewgame/web-player`

- **Дата:** 2026-12-23
- **Роль:** `player`
- **ТЗ:** `docs/tasks/10-web-player.md` (`docs/SPEC.md` §1, §6, §7)

## Что сделано

1. **Пакет `@playnewgame/web-player` (`packages/web-player/`)**:
   - `package.json`, `tsconfig.json`, `index.html`, `vite.config.ts` (`base: './'` для GitHub Pages, плагин каталога `cartridgesCatalogPlugin`, подхватывающий `.png` из `showcase/` и `dist/cartridges/` и генерирующий `cartridges/manifest.json`).
   - Код `web-player` полностью изолирован и не импортируется в картриджи.
2. **`src/sandbox-host.ts`**:
   - Разбор любого `.png` через `parsePolyglot` (`@playnewgame/cartridge-core`, `verifyCrc: false` для полной X-Ray диагностики даже при битом CRC).
   - `buildSandboxSrcdoc` и `SandboxHost`: запуск извлечённого полиглота в изолированном `<iframe sandbox="allow-scripts allow-downloads" referrerpolicy="no-referrer">` без `allow-same-origin` и без зависимости от исходников конкретной игры.
3. **`src/dropzone.ts`**:
   - Drag & Drop (на сцену и окно) + выбор `.png` через диалог.
   - Галерея картриджей (`loadGalleryManifest`, `renderGallery`) с превью-картинками, кнопками «Запустить» и «Скачать `.png`» для офлайн-проверки.
   - Эффект «оживающей фотографии» (`LivingPhotoTransition`): `150 мс` статичной картинки 1-в-1 → `250 мс` сканирующей линии с векторным отладочным оверлеем → бесшовная подмена живым sandbox `iframe`.
4. **`src/xray-inspector.ts`**:
   - `buildXRayReport` + сворачиваемая панель `XRayInspector`: таблица секций (`IHDR`, `IDAT`, `pnGm`, `IEND`, `POLYGLOT_TAIL`) со смещением (hex), размером и статусом `CRC32`.
   - Визуальная шкала бюджета байтов (**Пиксели / Сжатый сейв / Движок**) + шкала доли от лимита 550 КБ.
   - Индикатор «Полиглот-совместимость проверена» и кнопка «Скачать `.png`».
5. **`src/main.ts`, `src/styles.css`, `src/index.ts`**:
   - Тёмный адаптивный интерфейс витрины, панель управления сценой и сворачиваемый X-Ray сайдбар.
6. **Тесты и CI**:
   - `packages/web-player/src/xray-inspector.test.ts` — 7 unit-тестов (валидный полиглот, битый CRC32, обычный PNG без `pnGm`, не-PNG, `srcdoc` + `SandboxHost`, DOM `XRayInspector`, форматирование и манифест галереи).
   - `tests/e2e/web-player.spec.ts` — Playwright E2E-тест собранной статики (`dist/cartridges/test.png`, переход «оживающей фотографии» → `live`, `sandbox="allow-scripts allow-downloads"`, живой `#png-canvas` `960×540`, X-Ray таблица/бюджет/сворачивание/скачивание, 0 `console.error`).
   - `.github/workflows/ci.yml` — добавлен шаг `npm run build --workspace=@playnewgame/web-player` перед `npm run e2e`.

## Результаты проверок

| Проверка | Команда | Результат |
|---|---|---|
| Typecheck (корень + `web-player`) | `npx tsc --noEmit` & `npm run typecheck --workspace=@playnewgame/web-player` | PASS (в корневом `npm run typecheck` сейчас есть незавершённая правка другой роли в `games/lamplight-pursuit`) |
| Lint (`web-player`, `tests/e2e`, `playwright.config.ts`) | `npx eslint packages/web-player tests/e2e playwright.config.ts --max-warnings 0` | PASS (`0 warnings`) |
| Format | `npx prettier --check packages/web-player tests/e2e playwright.config.ts .github/workflows/ci.yml` | PASS |
| Unit tests (`web-player` + `cartridge-core` + `tools`) | `npx vitest run packages/web-player packages/cartridge-core tools` | PASS (`49/49`) |
| Production build (GitHub Pages static) | `npm run build --workspace=@playnewgame/web-player` | PASS (`index.html` 0.43 КБ, CSS 13.09 КБ / 3.26 КБ gz, JS 30.09 КБ / 11.17 КБ gz, `cartridges/test.png` + `manifest.json`) |
| Playwright E2E | `npm run e2e` | PASS (`2/2`: `web-player.spec.ts` 7.8s + `polyglot-quine.spec.ts` 13.4s) |
| Secret scan | `crew scan-secrets` | PASS (0 секретов) |
| Визуальная проверка | `sandbox/player/shots/web-player-live.png` | Просмотрено глазами: живой WebGL2-канвас в sandbox iframe, галерея с `test.png`, X-Ray (66.9% / 0.2% / 32.9%, 67.55 КБ / 550 КБ, все 5 секций `IHDR`/`IDAT`/`pnGm`/`IEND`/`POLYGLOT_TAIL`, без обрезаний) |
