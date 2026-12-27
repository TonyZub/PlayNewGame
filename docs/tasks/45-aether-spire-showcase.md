# Задача #45 (`player`): Флагманский релиз **Aether Spire** на `playnewgame.dev` (`showcase/`, `web-player`, `README.md`, CI/Pages)

## Зависимости
Выполняется после #43 (`solar`) и #44 (`prockit`).

## Что сделать
1. Собрать `npm run build:cartridge -- aether-spire`, прогнать `npm run validate`, положить в `showcase/aether-spire.png` (≤ 550 КБ).
2. Добавить **Aether Spire** в галерею `packages/web-player/` (первой, флагманской карточкой в каталоге с EN и RU описанием в `i18n.ts` и `vite.config.ts`).
3. Обновить `README.md`, `.github/workflows/ci.yml`, `.github/workflows/pages.yml`, `docs/qa/2026-12-23-release-gates.md` и E2E-тесты (десктоп + мобайл) по всем 7 играм.
4. Прогнать `typecheck`, `lint`, `format:check`, `test`, `validate`, `web-player build`, `npm run e2e`, `crew scan-secrets`, просмотреть скриншот витрины в `sandbox/player/shots/web-player-aether.png` глазами, закоммитить (`crew commit 45`) и сдать `[DONE] #45`.
