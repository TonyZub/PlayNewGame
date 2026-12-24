# Задача #29 (`core`): Скилл и гайд для создания игр внешними ИИ-чатами (`docs/architecture/create-game-skill.md`)

## Цель
Создать самодостаточный, компактный и предельно чёткий скилл-документ `docs/architecture/create-game-skill.md`, на который пользователи смогут ссылаться прямо из ChatGPT / Claude / Gemini (или подключать в Codex/Claude Code), чтобы ИИ сам сгенерировал картинку игры (или взял картинку пользователя) и собрал под неё валидный пакет `games/<id>/`, проходящий все гейты PlayNewGame с первого раза.

## Что сделать
1. Создать `docs/architecture/create-game-skill.md` (на английском — основной язык для всех LLM и MIT-репозитория, с краткими комментариями):
   - **Workflow для ИИ-чата (шаги 1–5):**
     1. Уточнить идею или принять картинку пользователя (мягко упростить нереалистичные AAA/фотореализм-запросы до компактной 2D или low-poly 3D аркады/головоломки).
     2. Сгенерировать референсный стоп-кадр 16:9 (`960×540`) с безопасным, но выразительным стартовым состоянием (если пользователь не прислал свою картинку).
     3. Сгенерировать папку `games/<game-id>/` (`package.json`, `tsconfig.json`, `src/index.ts`, `src/*.ts`, `src/*.test.ts`) строго по контракту `CartridgeGame`.
     4. Проверить детерминизм, стартовое меню (`meta.tutorial`), экран конца раунда (`getStatusOverlay`, `onStatusAction`, `onRestart`), мобильный профиль (`meta.touchControls`) и бюджет размера.
     5. Выдать пользователю архив/файлы и команды сборки (`npm run build:cartridge -- <game-id>`, `npm run validate`, `npm run e2e`).
   - **Жёсткие инварианты и бюджет:** WebGL2 (GLSL ES 3.00), Web Audio / `@playnewgame/proc-kit`, 0 сети, 0 внешних движков и растровых ассетов, детерминизм (`mulberry32`, `Math.fround`, 0 `Math.random()`/`Date.now()`), лимиты (сейв ≤ 8 КБ, движок ≤ 120 КБ, `.png` ≤ 550 КБ).
   - **Актуальный контракт `CartridgeGame` + `CartridgeMeta`** (включая `tutorial`, `touchControls`, `getStatusOverlay`, `onStatusAction`, `onRestart`, `getDebugOverlayGeometry`) и карта модулей `@playnewgame/cartridge-core` и `@playnewgame/proc-kit`.
   - **Минимальный рабочий шаблон** `package.json`, `tsconfig.json`, `src/index.ts` и round-trip теста.
   - **Готовый короткий Copy-Paste промпт** в самом начале документа (версия EN и версия RU), чтобы пользователь мог скопировать его в один клик.
2. Убедиться, что `npm run format:check`, `crew scan-secrets` зелёные, закоммитить через `crew commit 29` и сдать `[DONE] #29`.
