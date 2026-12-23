# Задача #6 (`prockit`): `@playnewgame/proc-kit` — `math3d.ts` и `audio-synth.ts`

## Цель
Создать пакет `@playnewgame/proc-kit` (`packages/proc-kit/`) и реализовать базовые модули `math3d.ts` и `audio-synth.ts`.

## Источник
- `docs/SPEC.md` §1 (жёсткие инварианты, бюджет `proc-kit` ≤ 15 КБ min), §2 (`packages/proc-kit/`), §4 (`audio-synth.ts`, `math3d.ts`).
- `docs/architecture/sdk-and-workspaces.md` §3.1 (шаблон `package.json` и `tsconfig.json` для `packages/proc-kit/`).

## Что сделать
1. Оформить `packages/proc-kit/package.json` (`@playnewgame/proc-kit`, `"sideEffects": false`, ESM-экспорты `.` и подмодулей `./math3d`, `./audio-synth`, скрипт `typecheck`), `tsconfig.json` и `src/index.ts`.
2. `packages/proc-kit/src/math3d.ts`:
   - Минималистичная tree-shakeable 3D-математика (~300 строк): `Vec3`, `Mat4` (column-major для WebGL2: perspective, ortho, lookAt, multiply, invert, normalMatrix, translate/rotate/scale), `Quat` (fromAxisAngle, fromEuler, multiply, slerp, toMat4, rotateVec3).
   - Zero-alloc мутирующие варианты (`out`) для 60 FPS без GC-пауз.
   - Unit-тесты `src/math3d.test.ts` (тождества матриц/кватернионов, ортогональность, проекции, round-trip).
3. `packages/proc-kit/src/audio-synth.ts`:
   - Компактный процедурный аудио-синтезатор на Web Audio API с ленивой активацией (`unlock()`) по первому клику/клавише.
   - Предсгенерированные детерминированные буферы белого и розового шума (через `mulberry32` из `@playnewgame/cartridge-core`, без `Math.random()`).
   - Фабрика коротких событий без клиппинга (мастер-лимитер / `DynamicsCompressorNode` или мягкий gain-ограничитель): удар/шаг, свист/прыжок, резонансный звон/эхо, мягкий эмбиент.
   - Безопасная работа при `audio = null` (no-op без падений в headless/offline).
   - Unit-тесты `src/audio-synth.test.ts` (детерминизм буферов шума, отсутствие `NaN`/выхода за `[-1, 1]`, безопасный no-op при `null`).
4. Краткая документация API в `docs/proc/proc-kit.md`.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- В отчёте (`sandbox/prockit/issue-6-report.md`): замер минифицированного размера `math3d.ts` и `audio-synth.ts` (цель всего `proc-kit` ≤ 15 КБ min).
- Сдать: `crew commit 6 "…"` → `[DONE] #6` для `manager` (в `crew board` сейчас можно не ходить из-за GitHub GraphQL rate limit).
