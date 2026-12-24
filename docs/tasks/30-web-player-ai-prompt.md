# Задача #30 (`player`): Блок «Create Your Own Cartridge with AI» с кнопкой Copy Prompt в `web-player` и `README.md`

## Цель
Добавить на сайт `@playnewgame/web-player` и в `README.md` понятный блок для пользователей: как создать собственную `.png`-игру прямо в своём ChatGPT / Claude / Gemini (со ссылкой на наш репозиторий и скилл `docs/architecture/create-game-skill.md`) + кнопка **«Скопировать промпт»**.

## Что сделать
1. В `packages/web-player/` (`src/main.ts`, `src/styles.css`, при желании отдельный `src/ai-prompt.ts`):
   - Добавить аккуратную сворачиваемую или компактную карточку **«Создай свою игру с ИИ»** ниже галереи картриджей (не загромождая главный плеер и сохраняя отличную мобильную вёрстку!):
     - 3 коротких шага: (1) Скопируйте базовый промпт → (2) Вставьте в ChatGPT / Claude / Gemini с описанием или картинкой желаемой игры → (3) Соберите `.png` и перетащите его сюда в плеер.
     - Отображение готового базового промпта (с прямой ссылкой на `https://github.com/TonyZub/PlayNewGame` и `docs/architecture/create-game-skill.md`) + кнопка **`#copy-ai-prompt` («Скопировать промпт»)** с подтверждением («Скопировано!»), плюс ссылка «Открыть полный гайд-скилл на GitHub».
2. В `README.md`:
   - Добавить лаконичный раздел **Create Your Own Cartridge with AI** с готовым Copy-Paste промптом и ссылкой на `docs/architecture/create-game-skill.md`.
3. Тесты и визуальная проверка:
   - Добавить проверку секции и кнопки `#copy-ai-prompt` в `tests/e2e/web-player.spec.ts`.
   - Снять скриншот в `sandbox/player/shots/web-player-ai-prompt.png` и **посмотреть глазами** (desktop и mobile).
   - Прогнать `typecheck`, `lint`, `format:check`, `test`, `web-player build`, `e2e`, `crew scan-secrets`, закоммитить (`crew commit 30`) и сдать `[DONE] #30`.
