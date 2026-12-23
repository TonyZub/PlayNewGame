# Задача #13 (`player`): Финальный релиз — `showcase/`, `README.md`, `CONTRIBUTING.md` и GitHub Pages

## Цель
Собрать и оформить публичную витрину PlayNewGame под MIT: положить оба готовых `.png`-картриджа в `showcase/`, оформить `README.md` и `CONTRIBUTING.md`, настроить автодеплой на GitHub Pages и прогнать полный E2E-гейт на обоих витринных картриджах.

## Источник
- `docs/SPEC.md` §1, §6, §7 (Фаза 5 DoD), §8 (CI-гейты).
- Запрос пользователя: публичный MIT-репозиторий с высоким качеством архитектуры и удобным гайдом для разработчиков («как сделать свой картридж»).

## Что сделать
1. **`showcase/`**:
   - Пересобрать оба витринных картриджа (`npm run build:cartridge -- lamplight-pursuit` и `npm run build:cartridge -- solar-cantilever`), проверить через `npm run validate` и скопировать в `showcase/lamplight-pursuit.png` и `showcase/solar-cantilever.png`.
   - Убедиться, что `.gitattributes` держит `.png` как binary без преобразований EOL.
2. **Публичный `README.md`** (в корне репозитория):
   - Яркое и лаконичное описание PlayNewGame: как работает PNG/HTML-полиглот + Quine (`F9` / Snap).
   - **Живая витрина прямо в README:** оба картриджа `showcase/lamplight-pursuit.png` и `showcase/solar-cantilever.png` рядом в таблице с их реальным размером, описанием, управлением и инструкцией «скачай картинку → переименуй в `.html` → играй офлайн» + ссылка на GitHub Pages плеер (`https://tonyzub.github.io/PlayNewGame/`).
   - Краткая карта монорепозитория (`packages/*`, `games/*`, `tools/`), команды разработки (`dev`, `build:cartridge`, `validate`, `test`, `e2e`) и блок про MIT-лицензию.
   - Краткий гайд «Как создать свой картридж» (раздел в `README.md` или `docs/qa/` — помни свою зону записи: `README.md`, `docs/qa/`, `packages/web-player/`, `showcase/`, `.github/`, `tests/e2e/`).
3. **GitHub Actions & Pages**:
   - `.github/workflows/pages.yml`: сборка `lamplight-pursuit`, `solar-cantilever` и `@playnewgame/web-player` и деплой статики на GitHub Pages (`actions/configure-pages`, `upload-pages-artifact`, `deploy-pages`).
   - `.github/workflows/ci.yml`: прогонять `build:cartridge` + `validate` + `e2e` на `test`, `lamplight-pursuit` и `solar-cantilever`, плюс `web-player` build и `web-player.spec.ts`.
4. **Проверка витрины `web-player` с обеими играми**:
   - Обновить/расширить `tests/e2e/web-player.spec.ts` (или `polyglot-quine.spec.ts`), чтобы E2E проверял `showcase/lamplight-pursuit.png` и `showcase/solar-cantilever.png` (офлайн `file://` + Quine `Snap` + X-Ray).
   - Снять скриншот собранного `web-player` с обеими играми в галерее (`sandbox/player/shots/web-player-showcase.png`) и **посмотреть глазами**.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- `npm run validate` PASS на обоих `showcase/*.png` (`lamplight-pursuit.png` ≤ 350 КБ, `solar-cantilever.png` ≤ 400 КБ).
- `npm run e2e` зелёный (включая оба витринных картриджа и `web-player`).
- `npm run build --workspace=@playnewgame/web-player` собирает статику с обоими картриджами в `manifest.json`.
- `crew scan-secrets` чист; скриншот `sandbox/player/shots/web-player-showcase.png` просмотрен глазами.
- Сдать: отчёт в `sandbox/player/issue-13-report.md` → `crew commit 13 "…"` → `[DONE] #13` для `manager`.
