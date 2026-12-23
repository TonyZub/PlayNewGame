# Задача #15 (`lamplight`): Безопасный старт, английский туториал и экран Game Over / Restart для *Lamplight Pursuit*

## Зависимости
Выполняется сразу после #14 (`core`: `meta.tutorial`, `#png-menu`, `getStatusOverlay()`).

## Источник
Прямой фидбэк пользователя: «сложно играть, т.к. стартует в промежутке игры; нужны состояния на старте + краткий английский туториал + понятно, как начать заново, когда тебя поймал монстр».

## Что сделать
1. Обновить стартовое состояние `loadDefaultState()` в `games/lamplight-pursuit/`:
   - Герой стоит **устойчиво на стартовой платформе** (не в воздухе над пропастью!), луч фонаря красиво и выразительно освещает шахту и ближайшую платформу/хищника вдали, создавая всё ещё сильный нуарный стоп-кадр 960×540.
   - Все теневые преследователи находятся на безопасной дистанции (у игрока есть 2–3 секунды освоиться после закрытия меню).
2. Заполнить в `meta` (на английском):
   - `controlsHint`: краткая строка управления (`A/D or Arrows: Move · W/Space: Jump & Wall-Jump · Mouse: Aim Lantern · R: Restart · F9: Save .png`).
   - `tutorial`: 3 коротких понятных пункта (цель — добраться до сигнального маяка; луч фонаря отгоняет теневых хищников и расходует масло — собирай колбы; `R` перезапускает уровень, `F9` сохраняет текущий момент в новый `.png`).
3. Реализовать `getStatusOverlay()` из `CartridgeGame`:
   - При поимке монстром / исчерпании здоровья: `{ title: 'Caught in the Dark', subtitle: 'A shadow stalker reached you. Aim your lantern to hold them back.', actionLabel: 'Restart (R)' }`.
   - При достижении маяка (победе): `{ title: 'Beacon Lit!', subtitle: 'You escaped the mine.', actionLabel: 'Play Again (R)' }`.
   - Во время активной игры возвращать `null`.
4. Обновить юнит-тесты (round-trip + 300 тиков детерминизма, проверка `getStatusOverlay()` при проигрыше/победе и рестарте).
5. Пересобрать `npm run build:cartridge -- lamplight-pursuit`, проверить `validate` (≤ 350 КБ), снять скриншот 960×540 в `sandbox/lamplight/shots/lamplight-start.png` и **посмотреть глазами**.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- `build:cartridge` + `validate` PASS, размер ≤ 350 КБ, скриншот стартового кадра чистый, атмосферный и безопасный для старта.
- Сдать: отчёт в `sandbox/lamplight/issue-15-report.md` → `crew commit 15 "…"` → `[DONE] #15` для `manager`.
