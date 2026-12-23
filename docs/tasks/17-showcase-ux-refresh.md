# Задача #17 (`player`): Обновление `showcase/*.png` и E2E-тестов под стартовое меню и Restart

## Зависимости
Выполняется после #14 (`core`), #15 (`lamplight`) и #16 (`solar`).

## Что сделать
1. Пересобрать оба витринных картриджа (`npm run build:cartridge -- lamplight-pursuit` и `npm run build:cartridge -- solar-cantilever`), прогнать `npm run validate` и обновить `showcase/lamplight-pursuit.png` и `showcase/solar-cantilever.png` (и актуализировать их размеры в `README.md`, если изменились).
2. Обновить `tests/e2e/polyglot-quine.spec.ts` и `tests/e2e/web-player.spec.ts`:
   - Проверять, что при открытии картриджа (и при открытии квиксейва `test2.html`) появляется стартовое меню `#png-menu`, после клика по `#png-play` оно закрывается и симуляция идёт.
   - Проверять, что `F9` / `#png-snap` по-прежнему порождает валидный Quine-картридж с чистым `<canvas>` (без DOM-меню на картинке).
3. Пересобрать `web-player`, прогнать полный `npm run e2e` (4/4), снять скриншот открытого картриджа со стартовым меню в `sandbox/player/shots/start-menu.png` и **посмотреть глазами**.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run validate` на обоих `showcase/*.png`, `npm run e2e` — все зелёные.
- `crew scan-secrets` — 0 секретов.
- Сдать: отчёт в `sandbox/player/issue-17-report.md` → `crew commit 17 "…"` → `[DONE] #17` для `manager`.
