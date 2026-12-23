# Задача #11 (`prockit`): *Lamplight Pursuit* — 2D SDF-рендер и шейдеры (`games/lamplight-pursuit/src/render/`)

## Цель
Реализовать WebGL2-рендер и шейдеры 2D SDF-освещения для картриджа №1 **Lamplight Pursuit** в `games/lamplight-pursuit/src/render/`, заменив временный рендер на полноценную графику кьяроскуро/нуар из `docs/SPEC.md` §5.

## Источник
- `docs/SPEC.md` §5 (Lamplight Pursuit: палитра нуар/кьяроскуро, 2D SDF мягкие тени от луча фонаря, контурная обводка, пылинки в луче, бирюзовые глаза в темноте), §7 (Фаза 3 DoD: 60 FPS, ≤ 350 КБ).
- Контракт с `lamplight`: см. `games/lamplight-pursuit/src/` и `docs/inbox/lamplight/prockit-interfaces.md`.

## Что сделать
1. Реализовать `games/lamplight-pursuit/src/render/` (включая `index.ts`, шейдеры GLSL ES 3.00 и запекание процедурной фактуры камня/туши через `tex-baker.ts` из `@playnewgame/proc-kit`).
2. Полноэкранный WebGL2-проход 2D SDF:
   - Мягкие raymarched тени от направленного тёплого янтарного луча фонаря героя.
   - Плотные чёрные силуэты платформ, балок и лестниц со светлым контровым ободком со стороны света и процедурной фактурой камня/туши внутри луча.
   - Дрейфующие частицы пыли в конусе света; вне луча — глубокий угольно-шиферный мрак, в котором проступают холодные бирюзовые глаза и тонкие силуэты преследователей (включая Verlet-хвосты), а также мягкое свечение колб масла и сигнального маяка.
   - Читаемый, эффектный стартовый кадр 960×540 (герой в прыжке, луч фонаря назад-вниз на прыгающего преследователя).
3. Если нужно подключить новый рендер в `games/lamplight-pursuit/src/index.ts` (зона `lamplight`) — отправь `[ASK]` в `lamplight` (или согласуй точный экспорт `createLamplightRenderer` в `src/render/index.ts`).
4. Собрать `npm run build:cartridge -- lamplight-pursuit`, прогнать `npm run validate -- dist/cartridges/lamplight-pursuit.png` и `CARTRIDGE_PATH=dist/cartridges/lamplight-pursuit.png npm run e2e`, сохранить скриншот 960×540 в `sandbox/prockit/shots/lamplight-pursuit.png` и **посмотреть глазами**.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- `npm run build:cartridge -- lamplight-pursuit` + `validate` + `e2e` PASS; итоговый `.png` ≤ **350 КБ**.
- Скриншот 960×540 в `sandbox/prockit/shots/lamplight-pursuit.png` соответствует нуар/кьяроскуро эстетике `docs/SPEC.md` §5.
- Сдать: отчёт в `sandbox/prockit/issue-11-report.md` → `crew commit 11 "…"` → `[DONE] #11` для `manager`.
