# Задача #7 (`prockit`): `@playnewgame/proc-kit` — `tex-baker.ts` и `nav2d.ts`

## Цель
Реализовать процедурный генератор текстур `tex-baker.ts` и систему 2D-навигации для платформеров `nav2d.ts` в `@playnewgame/proc-kit`.

## Зависимости
Выполняется сразу после #6 (`packages/proc-kit/`).

## Источник
- `docs/SPEC.md` §1 (ноль растровых ассетов, бюджет `proc-kit` ≤ 15 КБ min), §4 (`tex-baker.ts`, `nav2d.ts`), §7 (Фаза 2 DoD: текстуры < 30 мс, весь `proc-kit` ≤ 15 КБ min).

## Что сделать
1. `packages/proc-kit/src/tex-baker.ts`:
   - Запекание бесшовных процедурных текстур `256×256` (RGBA `Uint8Array` + helper загрузки в `WebGL2RenderingContext`): зерно бумаги/туши, каменная кладка, бетонная фактура.
   - Генерация карты нормалей (`normalMapFromHeight`) фильтром Собеля из карты высот.
   - Строгий детерминизм (только `mulberry32` / хеш-шум, никакого `Math.random()`).
   - Unit-тесты `src/tex-baker.test.ts`: детерминизм, бесшовность краёв, валидные нормали, бенчмарк времени запекания (< 30 мс на текстуру).
2. `packages/proc-kit/src/nav2d.ts`:
   - Связный граф платформ для 2D-платформеров: сегменты платформ, узлы краёв, предрасчитанные рёбра ходьбы, падения и параболических прыжков (с проверкой достижимости по гравитации/скорости).
   - Быстрый детерминированный A* поверх графа (`findPath`) с детерминированным tie-breaking.
   - Экспорт отладочной геометрии рёбер/узлов (для `getDebugOverlayGeometry()` в *Lamplight Pursuit*).
   - Unit-тесты `src/nav2d.test.ts`: построение графа, нахождение пути с прыжками через пропасти и спуском, детерминизм маршрута.
3. Обновить `packages/proc-kit/src/index.ts`, `package.json` (`./tex-baker`, `./nav2d`) и `docs/proc/proc-kit.md`.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- Суммарный минифицированный размер всего `@playnewgame/proc-kit` (`math3d` + `audio-synth` + `tex-baker` + `nav2d`) ≤ **15 КБ**.
- Время запекания текстуры `256×256` < **30 мс**.
- Сдать: отчёт в `sandbox/prockit/issue-7-report.md` → `crew commit 7 "…"` → `[DONE] #7` для `manager`.
