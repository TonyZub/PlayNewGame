# Задача #20 (`solar`): Прогрессия из 5 уровней-головоломок и Next Level / Retry в *Solar Cantilever*

## Зависимости
Выполняется сразу после #19 (`core`: `onStatusAction()` и `onRestart()`).

## Источник
Плейтест пользователя: «добавим несколько уровней для второй игры-головоломки, а то сейчас всё заканчивается после прохождения 1 уровня».

## Что сделать
1. `games/solar-cantilever/src/levels.ts`:
   - Расширить набор уровней до **5 разнообразных, возрастающих по сложности уровней-головоломок** (на базе существующих 3 + 2 новых: например, 1 — знакомство с балансом и стопором, 2 — перепрыгивание/перекат через разрыв моста, 3 — асимметричная консоль и тяжёлые/лёгкие противовесы, 4 — двойной стопор и точный импульс, 5 — финал с 2D-балансом pitch + roll и узкой дорожкой к призме).
   - На **каждом** из 5 уровней обеспечить **устойчивый старт** (300 тиков бездействия без падения шара в море).
2. `games/solar-cantilever/src/index.ts`:
   - Реализовать `onStatusAction()` и `onRestart()` из `CartridgeGame`:
     - При `state.status === 'won'` на уровнях `0..N-2`: `getStatusOverlay()` возвращает `{ title: 'Level X/5 Complete!', subtitle: '<название следующего уровня или подсказка>', actionLabel: 'Next Level (Enter)' }`, а `onStatusAction()` загружает следующий уровень (`levelIndex + 1`) и вызывает `syncMeshesForCurrentLevel()`.
     - При `state.status === 'won'` на последнем уровне (`N-1`): `{ title: 'All 5 Towers Balanced!', subtitle: 'Every cantilever solved.', actionLabel: 'Play Again (Enter)' }`, `onStatusAction()` сбрасывает на уровень 1.
     - При `state.status === 'lost'`: `{ title: 'Ball Lost at Sea (Level X/5)', subtitle: '...', actionLabel: 'Retry Level (R)' }`, `onStatusAction()` и `onRestart()` перезапускают **текущий** уровень (не сбрасывая на 1-й!).
     - Указать в `meta.tutorial`, что в игре 5 уровней (и `R` — перезапуск текущего уровня).
3. Сериализация и тесты (`serialize.ts`, `physics.test.ts`, `serialize.test.ts`):
   - Проверить, что `levelIndex` (0..4) корректно сериализуется/десериализуется (включая `syncMeshesForCurrentLevel()`).
   - Тесты: устойчивый старт (300 тиков) на всех 5 уровнях, переход `won → onStatusAction()` на следующий уровень (и цикл с 5-го на 1-й), `lost → onRestart()` остаётся на текущем уровне, round-trip + 300 тиков детерминизма.
4. Сборка `npm run build:cartridge -- solar-cantilever` и `npm run validate` (вес ≤ 400 КБ).

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- `build:cartridge` + `validate` PASS, размер ≤ 400 КБ.
- Сдать: отчёт в `sandbox/solar/issue-20-report.md` → `crew commit 20 "…"` → `[DONE] #20` для `manager`.
