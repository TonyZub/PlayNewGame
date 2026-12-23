# Задача #8 (`lamplight`): *Lamplight Pursuit* — геймплей, физика, ИИ на `nav2d` и сериализация

## Цель
Реализовать 2D-геймплей, физику платформера, ИИ преследователей на `nav2d`, полную детерминированную сериализацию и стартовый стоп-кадр картриджа №1 **Lamplight Pursuit** (`games/lamplight-pursuit/`).

## Источник
- `docs/SPEC.md` §1 (инварианты, бюджет ≤ 350 КБ, сейв ≤ 8 КБ, детерминизм), §5 (Lamplight Pursuit), §7 (Фаза 3 DoD).
- `docs/architecture/sdk-and-workspaces.md` §3.2 (шаблон игры и точка входа `export function createGame(): CartridgeGame`).

## Зоны и стыки
- Твоя зона: `games/lamplight-pursuit/` **кроме** `src/render/` (рендер и шейдеры делает `prockit` в отдельной задаче).
- Отправь `[ASK]` в `prockit` для согласования интерфейса рендера (`src/render/`) и уточнения API `nav2d` / `audio-synth` (`#6` и `#7` сейчас в работе у `prockit`). Пока `prockit` дописывает `proc-kit` и `src/render/`, реализуй структуру пакета, уровень, физику героя, Verlet, сериализацию и временный локальный mock-рендер (в своей зоне) для тестов.
- Когда `src/index.ts` будет готов, отправь `[ASK]` в `core` для регистрации `"lamplight-pursuit"` в `tools/game-registry.ts`.

## Что сделать
1. Оформить `games/lamplight-pursuit/package.json` (`@playnewgame/lamplight-pursuit`), `tsconfig.json`, `src/index.ts` (`createGame(): CartridgeGame`).
2. Уровень вертикальной подземной шахты-лабиринта: платформы, балки, пропасти, колбы масла, сигнальный маяк (цель), стартовая сцена-витрина (герой в прыжке над провалом, луч фонаря светит назад-вниз на прыгающего преследователя).
3. Физика и управление героя: бег, прыжок, wall-jump, coyote-time, jump-buffer, направленный луч фонаря за указателем мыши, расход и пополнение масла.
4. ИИ 3–4 теневых преследователей на `nav2d` из `@playnewgame/proc-kit`: преследование по графу с прыжками через пропасти, фланговые обходы, реакция «ослепления»/отступления при попадании в луч фонаря, процедурные точки хвоста/конечностей (Verlet).
5. Интеграция процедурных звуков из `audio-synth.ts` (`@playnewgame/proc-kit`).
6. Полная детерминированная побитовая сериализация через `BitWriter`/`BitReader` (~2–3 КБ): раскладка/состояние уровня, игрок, таймеры, фонарь, все преследователи (включая фазы графа/прыжка и Verlet), колбы, камера, счётчик тиков, состояние `mulberry32`.
7. `getDebugOverlayGeometry()` — отдаёт рёбра графа `nav2d` и активные маршруты преследователей.
8. Unit-тесты `src/*.test.ts`: round-trip `serialize → deserialize → serialize` побайтово совпадает, и N=300 тиков симуляции после восстановления дают побайтово идентичный результат.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- Round-trip + 300 тиков детерминизма зелёные; размер сырого сейва ≤ 4 КБ.
- Сдать: отчёт в `sandbox/lamplight/issue-8-report.md` → `crew commit 8 "…"` → `[DONE] #8` для `manager` (в `crew board` сейчас можно не ходить из-за GitHub GraphQL rate limit).
