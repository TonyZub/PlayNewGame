# Задача #14 (`core`): Стартовое меню-туториал на паузе и экран Game Over / Restart в `cartridge-core`

## Цель
Улучшить UX запуска всех картриджей (и стартовых, и квиксейвов `F9`): на самой картинке `.png` остаётся чистая игра, а при открытии картриджа симуляция стартует на паузе с аккуратным английским DOM-меню (название, краткий туториал/управление, кнопка `Play` / `Resume`) + единый баннер `Game Over / Victory` с кнопкой `Restart (R)`.

## Источник
Прямой фидбэк пользователя после плейтеста обеих игр.

## Что сделать
1. `packages/cartridge-core/src/types.ts`:
   - В `CartridgeMeta` добавить опциональное поле `tutorial?: string` (короткое описание цели и управления на английском, строки через `\n`).
   - Добавить интерфейс `CartridgeStatusOverlay { title: string; subtitle?: string; actionLabel?: string }`.
   - В `CartridgeGame` добавить опциональный метод `getStatusOverlay?(): CartridgeStatusOverlay | null`.
2. `packages/cartridge-core/src/runtime.ts`:
   - В `BootOptions` добавить `autoStart?: boolean` (по умолчанию `false` в реальном картридже; `true` можно использовать в headless `build-cartridge.ts` и unit-тестах при необходимости).
   - При `bootCartridge`:
     - Отрисовать первый кадр на `#png-canvas` (чтобы под полупрозрачным меню сразу была видна живая сцена, а на `.png` при `build-cartridge` и `Snap` снимался чистый `<canvas>` без DOM-оверлея).
     - Если `!options.autoStart`: держать симуляцию на паузе и показать аккуратный DOM-оверлей `#png-menu` поверх `<canvas>`:
       - Заголовок `meta.title`, бейдж `Saved state` (если загружено из `#png-state` квиксейва), текст `meta.tutorial` (или `meta.controlsHint`), краткая строка горячих клавиш (`R` — Restart, `F9` — Snap `.png`).
       - Кнопка `#png-play` (`Play` для нового старта или `Resume` для квиксейва). Закрытие меню — клик по `#png-play`, `Enter` или `Space` (заодно разблокирует `AudioContext` и снимает паузу).
     - **Game Over / Victory и Restart (`R`):**
       - На каждом кадре проверять `game.getStatusOverlay?.()`. Если возвращён объект — показывать компактный DOM-баннер `#png-status` с `title`, `subtitle` и кнопкой `#png-restart` (`actionLabel ?? 'Restart (R)'`).
       - Клик по `#png-restart` или нажатие `KeyR` (когда нет открытого текстового поля) вызывает `game.loadDefaultState()`, перерисовывает кадр и скрывает `#png-status` (и если был открыт `#png-menu`, закрывает и его).
     - Убедиться, что `Snap` (`F9` / `#png-snap`) продолжает работать корректно как во время игры, так и на паузе (снимая чистый `<canvas>`).
     - Соблюдать Quine-безопасность (0 сырых `</script` и `<!--` в бандле) и компактность (`bootCartridge` минимального веса).
3. `packages/cartridge-core/src/polyglot.test.ts`:
   - Добавить тесты на стартовое меню `#png-menu` (пауза до клика `#png-play`, снятие паузы после клика), `getStatusOverlay()` + `#png-restart` / `KeyR`.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- В отчёте (`sandbox/core/issue-14-report.md`): новый размер `bootCartridge` (min), подтверждение 0 сырых `</script`/`<!--`, описание DOM-селекторов (`#png-menu`, `#png-play`, `#png-status`, `#png-restart`) для `player`.
- Сдать: `crew commit 14 "…"` → `[DONE] #14` для `manager`.
