# Задача #28 (`player`): Мобильный/планшетный E2E-гейт в пайплайне и обновление `showcase/*.png`

## Зависимости
Выполняется после #26 (`core`) и #27 (`lamplight` + `solar`).

## Что сделать
1. **Мобильный гейт в `tests/e2e/` и `playwright.config.ts`:**
   - Добавить в E2E-пайплайн проверку на эмулированном смартфоне (`hasTouch: true`, `isMobile: true`, viewport `844×390` landscape и `390×844` portrait):
     - На десктопе `#png-touch-controls` по умолчанию скрыт.
     - На смартфоне (`hasTouch: true`) после тапа по `#png-play` автоматически появляется `#png-touch-controls` (для `lamplight-pursuit` и `solar-cantilever`), тапы по виртуальным кнопкам работают без `console.error` / `pageerror`, а переключатель `#png-touch-toggle` корректно включает/выключает слой.
     - Квиксейв `Snap` с мобильного устройства по-прежнему снимает чистый `<canvas>` (без DOM-кнопок на картинке) и проходит `validate`.
2. **Обновление `showcase/*.png` и `web-player`:**
   - Пересобрать `showcase/lamplight-pursuit.png` и `showcase/solar-cantilever.png`, проверить `validate` (9/9) и размеры в `README.md`.
   - Проверить адаптивность `web-player` на мобильном экране, снять скриншот мобильного картриджа с активным `#png-touch-controls` в `sandbox/player/shots/mobile-touch-controls.png` и **посмотреть глазами**.
3. Прогнать полный `typecheck`, `lint`, `format:check`, `test`, `web-player build`, `e2e`, `crew scan-secrets` и сдать `[DONE] #28`.
