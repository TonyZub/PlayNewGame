# Задача #19 (`core`): Поддержка `onStatusAction()` и `onRestart()` в `CartridgeGame` для многоуровневых игр

## Цель
Дать многоуровневым играм (начиная с *Solar Cantilever*) возможность:
- по кнопке на баннере `#png-status` (и `Enter`/`Space`, когда баннер открыт) переходить на **следующий уровень** при победе или повторять **текущий уровень** при проигрыше;
- по клавише `R` перезапускать **текущий уровень** (не сбрасывая прогресс на уровень 1).

## Что сделать
1. `packages/cartridge-core/src/types.ts`:
   - Добавить два опциональных метода в `CartridgeGame` (100% обратно совместимо):
     - `onStatusAction?(): void;` — действие главной кнопки статус-баннера `#png-status` (если не задан, fallback на `onRestart?.() ?? loadDefaultState()`).
     - `onRestart?(): void;` — действие горячей клавиши `R` (если не задан, fallback на `loadDefaultState()`).
2. `packages/cartridge-core/src/runtime.ts`:
   - Клик по `#png-restart` (и `Enter`/`Space`, когда `#png-status` видим и `#png-menu` скрыт) вызывает `game.onStatusAction ? game.onStatusAction() : (game.onRestart ? game.onRestart() : game.loadDefaultState())`, перерисовывает кадр и обновляет статус-баннер.
   - Клавиша `KeyR` вызывает `game.onRestart ? game.onRestart() : game.loadDefaultState()`, перерисовывает кадр и скрывает `#png-menu`/`#png-status`.
3. `packages/cartridge-core/src/polyglot.test.ts`:
   - Добавить тест на `onStatusAction()` (клик `#png-restart` и `Enter`) и `onRestart()` (`KeyR`).

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- Сохранены компактность `bootCartridge` и 0 сырых `</script`/`<!--`.
- Сдать: отчёт в `sandbox/core/issue-19-report.md` → `crew commit 19 "…"` → `[DONE] #19` для `manager`.
