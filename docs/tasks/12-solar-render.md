# Задача #12 (`prockit`): *Solar Cantilever* — 3D-рендер, shadow map, Sobel outline и вода (`games/solar-cantilever/src/render/`)

## Цель
Реализовать самописный WebGL2 3D-рендер и шейдеры для картриджа №2 **Solar Cantilever** в `games/solar-cantilever/src/render/`, обеспечив яркую дневную архитектурную эстетику в духе *Monument Valley* (радикальный визуальный контраст с *Lamplight Pursuit*).

## Зависимости
Выполняется сразу после #11 (`lamplight-pursuit/src/render/`).

## Источник
- `docs/SPEC.md` §5 (Solar Cantilever: яркий дневной свет, кремовый бетон, терракотовые противовесы, латунный шар, лазурное море с белой пеной, Directional Shadow Map, Sobel edge outline по глубине и нормалям), §7 (Фаза 4 DoD: 60 FPS, ≤ 400 КБ).
- Контракт с `solar`: `docs/inbox/prockit/solar-render-contract.md`.

## Что сделать
1. Реализовать `games/solar-cantilever/src/render/` по контракту `docs/inbox/prockit/solar-render-contract.md` с использованием `math3d.ts` и `tex-baker.ts` (бетонная фактура) из `@playnewgame/proc-kit`.
2. WebGL2 3D-пайплайн (GLSL ES 3.00):
   - Проход Directional Shadow Map от яркого дневного солнца (чёткие контрастные тени с холодным синим заполняющим светом).
   - Основной проход с буферами цвета, нормалей и глубины (MRT) + кремовый бетон с фактурой, терракотово-оранжевые противовесы, металлический блик латунного шара.
   - Пост-проход обводки по буферу нормалей и глубины (Sobel edge detection).
   - Шейдер голубого неба-градиента и стилизованного лазурного моря с геометрической рябью и белой пеной вокруг центральной опоры.
3. Если нужно подключить новый рендер в `games/solar-cantilever/src/index.ts` (зона `solar`) — отправь `[ASK]` в `solar`.
4. Собрать `npm run build:cartridge -- solar-cantilever`, прогнать `npm run validate -- dist/cartridges/solar-cantilever.png` и `CARTRIDGE_PATH=dist/cartridges/solar-cantilever.png npm run e2e`, сохранить скриншот 960×540 в `sandbox/prockit/shots/solar-cantilever.png` и **посмотреть глазами**.

## Критерий приёмки (DoD)
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` зелёные.
- `npm run build:cartridge -- solar-cantilever` + `validate` + `e2e` PASS; итоговый `.png` ≤ **400 КБ**.
- Скриншот 960×540 в `sandbox/prockit/shots/solar-cantilever.png` радикально контрастирует с *Lamplight Pursuit*.
- Сдать: отчёт в `sandbox/prockit/issue-12-report.md` → `crew commit 12 "…"` → `[DONE] #12` для `manager`.
