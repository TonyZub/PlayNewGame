# Задача #27 (`lamplight` + `solar`): Подключение профилей сенсорного управления в обеих витринных играх

## Зависимости
Выполняется сразу после #26 (`core`: `meta.touchControls` и `#png-touch-controls`).

## Что сделать
- **`lamplight` (`games/lamplight-pursuit/`):**
  - Выставить `touchControls: 'platformer'` в `meta`.
  - Проверить, что на сенсорном экране виртуальные `ArrowLeft` / `ArrowRight` / `Space` / `ShiftLeft` управляют героем, а тап/драг по `<canvas>` направляет луч фонаря без конфликтов.
  - Прогнать `typecheck`, `lint`, `format:check`, `test`, `build:cartridge -- lamplight-pursuit`, `validate` (≤ 350 КБ), закоммитить (`crew commit 27`).
- **`solar` (`games/solar-cantilever/`):**
  - Выставить `touchControls: 'orbit'` в `meta`.
  - Проверить соответствие клавиш стопоров (`KeyQ`/`KeyE` или `Digit1`/`Digit2` — согласовать с `core`!), работу тапа/драга для камеры и противовесов на сенсорном экране.
  - Прогнать `typecheck`, `lint`, `format:check`, `test`, `build:cartridge -- solar-cantilever`, `validate` (≤ 400 КБ), закоммитить (`crew commit 27`).
