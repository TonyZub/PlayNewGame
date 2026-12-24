# Задача #26 (`core`): Автоопределение устройства и адаптивный Touch-UI в `cartridge-core`

## Цель
Добавить в `@playnewgame/cartridge-core` автоопределение смартфонов/планшетов и встроенный лёгкий DOM-слой сенсорного управления с ручным переключателем (On/Off), чтобы все текущие и будущие картриджи (включая игры пользователей) работали на сенсорных экранах «из коробки» без дублирования кода.

## Что сделать
1. `packages/cartridge-core/src/types.ts`:
   - Добавить тип `TouchControlProfile = 'none' | 'platformer' | 'dpad' | 'orbit' | 'custom'`.
   - Добавить опциональное поле `touchControls?: TouchControlProfile` в `CartridgeMeta` (по умолчанию `'none'`).
   - Добавить опциональное поле `isTouch?: boolean` в `InputSnapshot` (обратно совместимо).
2. `packages/cartridge-core/src/runtime.ts`:
   - Автоопределение сенсорного устройства: `matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0` (плюс авто-включение при первом `pointerType === 'touch'`).
   - Ручной переключатель **`Touch UI`** (`#png-touch-toggle`) в стартовом меню `#png-menu` (для игр с `touchControls` отличным от `'none'`/`'custom'`), позволяющий принудительно включить или выключить сенсорные кнопки на любом устройстве.
   - Защита от системного зума/скролла на мобильных: `touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none` на `html, body, #png-canvas`.
   - Компактный мультитач DOM-оверлей `#png-touch-controls` (виден только во время игры, скрыт при `#png-menu`/`#png-status` и **никогда не попадает на `.png`-картинку**, т. к. снимается только `<canvas>`):
     - Профиль `'platformer'`: слева `◀` (`ArrowLeft`) и `▶` (`ArrowRight`), справа `Jump` (`Space`) и `Focus` (`ShiftLeft`). Тапы/драги по `<canvas>` вне кнопок пробрасываются в `pointerX/pointerY` (наведение фонаря).
     - Профиль `'dpad'`: слева 4 кнопки (`ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`), справа `Action` (`Space`).
     - Профиль `'orbit'`: компактные кнопки снизу по углам — `L Stop` (`KeyQ`), `R Stop` (`KeyE`), `Drop` (`Space`) и `Reset Cam` (`KeyC`), при этом касания `<canvas>` пробрасываются для орбиты/перетаскивания противовесов.
     - Профили `'none'` / `'custom'`: оверлей не создаётся, но `touch-action: none` и проброс touch/pointer на `<canvas>` работают.
   - Каждая сенсорная кнопка использует `pointerdown` / `pointerup` / `pointercancel` + `setPointerCapture` и `stopPropagation()`, чтобы поддерживался одновременный мультитач (движение + прыжок + прицеливание) и нажатие на кнопку не дёргало `pointerX/pointerY` на канвасе.
   - Убедиться, что `bootCartridge` остаётся компактным и содержит 0 сырых `</script` и `<!--`.
3. `packages/cartridge-core/src/polyglot.test.ts` + `docs/architecture/sdk-and-workspaces.md`:
   - Unit-тесты: детекция touch-устройства, скрытие на десктопе по умолчанию, показ при `touchControls !== 'none'` на touch-устройстве, переключение `#png-touch-toggle`, виртуальные кнопки заполняют `keysDown` и не ломают мультитач.
   - Задокументировать `touchControls` и селекторы (`#png-touch-controls`, `#png-touch-toggle`) в `docs/architecture/sdk-and-workspaces.md`.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- В отчёте (`sandbox/core/issue-26-report.md`): новый размер `bootCartridge` (min), 0 сырых `</script`/`<!--`, список селекторов для `player`.
- Сдать: `crew commit 26 "…"` → `[DONE] #26` для `manager`.
