# Задача #10 (`player`): `@playnewgame/web-player` — галерея, Drag & Drop, «оживающая фотография», sandbox и X-Ray

## Цель
Реализовать веб-плеер `@playnewgame/web-player` (`packages/web-player/`) с галереей картриджей, Drag & Drop, анимацией «оживающей фотографии», безопасным запуском любого PNG-полиглота в изолированном `iframe` и сворачиваемой панелью X-Ray инспектора.

## Источник
- `docs/SPEC.md` §1 (код `web-player` никогда не попадает в картриджи), §6 (все 5 требований веб-плеера и X-Ray инспектора), §7 (Фаза 5 DoD).
- `docs/architecture/sdk-and-workspaces.md` (структура workspace).

## Что сделать
1. Оформить `packages/web-player/` (`package.json` `@playnewgame/web-player`, `tsconfig.json`, `index.html`, `vite.config.ts`, `src/`).
2. `src/dropzone.ts`:
   - Drag & Drop любого `.png`-картриджа с диска + выбор файла через диалог.
   - Галерея картриджей (сейчас поддерживает `test.png` и список из `showcase/`, с кнопками «Запустить» и «Скачать `.png`»).
   - Эффект «оживающей фотографии»: 150 мс статичная картинка 1-в-1 → 250 мс сканирующая линия с векторным оверлеем → бесшовная подмена живым `iframe`-канвасом.
3. `src/sandbox-host.ts`:
   - Разбор `.png` через `parsePolyglot` из `@playnewgame/cartridge-core`.
   - Изолированный запуск полиглота в `iframe` (`sandbox="allow-scripts allow-downloads"`) без прямой зависимости от исходников конкретной игры.
4. `src/xray-inspector.ts`:
   - Сворачиваемая панель X-Ray: таблица всех секций/чанков (`IHDR`, `IDAT`, `pnGm`, `IEND`, `POLYGLOT_TAIL`) со смещением, размером и статусом `CRC32`.
   - Визуальная шкала распределения бюджета файла: **Пиксели (%) / Сжатый сейв (%) / Движок (%)** + доля от лимита 550 КБ.
   - Индикатор «Полиглот-совместимость проверена» и кнопка «Скачать `.png`».
5. Тесты и визуальная проверка:
   - Unit-тесты X-Ray / разбора картриджей.
   - Playwright-проверка загрузки `dist/cartridges/test.png` в веб-плеер и X-Ray; скриншот интерфейса в `sandbox/player/shots/` (проверить глазами!).

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- Веб-плеер собирается в статику для GitHub Pages (`vite build`), принимает `dist/cartridges/test.png`, оживляет его в sandbox `iframe` и корректно показывает X-Ray.
- Скриншот просмотрен глазами.
- Сдать: отчёт в `sandbox/player/issue-10-report.md` → `crew commit 10 "…"` → `[DONE] #10` для `manager` (в `crew board` сейчас можно не ходить из-за GitHub GraphQL rate limit).
