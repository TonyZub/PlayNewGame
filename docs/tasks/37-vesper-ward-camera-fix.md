# Задача #37 (`solar`): Фикс управления камерой на ПК и сенсорных экранах в **Vesper Ward** (`games/vesper-ward/`)

## Источник
Плейтест пользователя: в `games/vesper-ward/src/state.ts` камера поворачивается только при зажатой ЛКМ (`drag = (input.pointerButtons & 1) !== 0`), а та же ЛКМ одновременно стреляет.

## Что сделать
1. **Поворот камеры на ПК (`!input.isTouch`) в `games/vesper-ward/src/state.ts`:**
   - Камера должна поворачиваться **всегда по движению мыши** по оси X (без необходимости зажимать ЛКМ): на первом тике после старта/сброса просто запомнить начальный `pointerX` без скачка, а дальше применять дельту `(pointer - this.pointerX) * sensitivity` (с разумным clamp).
   - Добавить мягкий **краевой поворот (edge turn)**, когда курсор у самого левого (`pointerX < 0.12`) или правого (`pointerX > 0.88`) края `<canvas>` (и курсор уже двигался), чтобы игрок мог свободно поворачиваться на 360° без Pointer Lock.
   - Клавиши `ArrowLeft`/`ArrowRight` и `KeyQ`/`KeyE` продолжают работать; ЛКМ (`pointerButtons & 1`) и `Space` стреляют.
2. **Управление на сенсорных экранах (`input.isTouch`):**
   - Оставить `touchControls: 'dpad'` (в нём уже есть `▲/▼` вперёд/назад, `◀/▶` поворот камеры влево/вправо и `Action` (`Space`) для выстрела).
   - Драг пальцем по `<canvas>` (вне D-pad) на сенсорном экране (`input.isTouch && (input.pointerButtons & 1) !== 0`) должен плавно поворачивать камеру **без случайного выстрела** (на `input.isTouch` выстрел идёт по кнопке `Action` / `Space`, а не по `pointerButtons & 1`!).
3. **Обновить `meta.tutorial` / `meta.controlsHint`** в `games/vesper-ward/src/index.ts` (описать новое удобное управление для ПК и мобильных).
4. **Тесты (`games/vesper-ward/src/vesper-ward.test.ts`):**
   - Добавить тест: на ПК движение мыши поворачивает камеру без зажатия ЛКМ и без траты патронов; краевой поворот работает.
   - Добавить тест: на touch-устройстве (`isTouch: true`) драг по экрану поворачивает камеру без выстрела, а виртуальные `ArrowLeft`/`ArrowRight` и `Space` (`Action`) поворачивают и стреляют.
   - Проверить round-trip сериализацию + 300 тиков детерминизма (не сломать схему сериализации или обновить аккуратно!).
5. **Полная проверка:**
   - `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
   - `npm run build:cartridge -- vesper-ward` + `npm run validate -- dist/cartridges/vesper-ward.png` (≤ 550 КБ) + `CARTRIDGE_PATH=dist/cartridges/vesper-ward.png npm run e2e` PASS.
   - Снять скриншот 960×540 в `sandbox/solar/shots/vesper-ward.png` и посмотреть глазами.
   - Закоммитить через `crew commit 37` и сдать `[DONE] #37`.
