# Задача #35 (`player`): Витрина из 4 игр — `showcase/`, `web-player`, `README.md`, CI и Pages

## Цель
Добавить обе новые игры (**Jade Serpent** и **Horizon Drift**) в публичную витрину `showcase/`, в галерею `@playnewgame/web-player`, в `README.md`, в CI (`ci.yml`) и в автодеплой GitHub Pages (`pages.yml`), и прогнать полный E2E-гейт (десктоп + мобайл).

## Что сделать
1. **`showcase/`:**
   - Собрать `npm run build:cartridge -- jade-serpent` и `npm run build:cartridge -- horizon-drift`, прогнать `npm run validate` на обоих и положить в `showcase/jade-serpent.png` (≤ 320 КБ) и `showcase/horizon-drift.png` (≤ 380 КБ).
2. **`packages/web-player/`:**
   - Добавить метаданные/описания для `jade-serpent.png` и `horizon-drift.png` в каталог галереи (`vite.config.ts` / `dropzone.ts`), чтобы все 4 витринные игры (*Lamplight Pursuit*, *Solar Cantilever*, *Jade Serpent*, *Horizon Drift*) красиво отображались в сетке 2×2 на десктопе и в ленте на мобильном.
3. **`README.md` и workflows (`.github/workflows/ci.yml`, `pages.yml`):**
   - Обновить витринную таблицу в `README.md` (все 4 `.png`-картриджа с реальными размерами, описаниями и управлением).
   - В `ci.yml` и `pages.yml` добавить сборку и валидацию `jade-serpent` и `horizon-drift` (плюс E2E-прогон на всех витринных картриджах).
4. **Проверка и визуальный контроль:**
   - Прогнать `typecheck`, `lint`, `format:check`, `test`, `validate` на всех 4 `showcase/*.png`, `web-player build`, `npm run e2e`, `crew scan-secrets`.
   - Снять скриншот витрины с 4 играми в `sandbox/player/shots/web-player-4games.png` и **посмотреть глазами**.
   - Закоммитить через `crew commit 35` и сдать `[DONE] #35`.
