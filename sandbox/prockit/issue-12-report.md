## Отчёт по задаче #12 (*Solar Cantilever* — WebGL2 3D-рендер, shadow map, Sobel outline и вода)

### Что сделано
1. **Реализован трёхпроходный WebGL2 (GLSL ES 3.00) 3D-рендер `games/solar-cantilever/src/render/`:**
   - `games/solar-cantilever/src/render/shaders.ts`:
     - **Проход 1 (`SHADOW_VERT` / `SHADOW_FRAG`):** Directional Shadow Map `1024×1024` (`DEPTH_COMPONENT24`, `POLYGON_OFFSET_FILL`) от яркого дневного солнца, охватывающая всю башню, опору, чаши, падающий блок и причал.
     - **Проход 2 (MRT `960×540`: `RGBA8` цвет + `RGBA8` view-space нормаль + `DEPTH_COMPONENT24` глубина):**
       - `SKY_FRAG`: светлое дневное средиземноморское небо-градиент с мягким солнечным ореолом и слоистыми облачными полосами у горизонта.
       - `WATER_VERT` / `WATER_FRAG`: стилизованное лазурное море с вытянутыми геометрическими волнами, солнечными бликами, 3×3 PCF-проекцией кобальтовых теней башни на воду, графичной белой пеной вокруг центральной опоры, перемычки и переднего причала, динамическими кольцами всплесков (`MAX_SPLASHES = 8`) и бесшовной дымкой горизонта.
       - `MESH_VERT` / `MESH_FRAG`: архитектурный рендер всех 7 материалов (`concrete`, `metal`, `brass`, `terracotta`, `hydraulic`, `prism`, `panActive`), бесшовная triplanar-проекция процедурной бетонной фактуры `bakeConcrete(256)` из `@playnewgame/proc-kit/tex-baker`, 3×3 PCF-тени с холодным синим заполняющим светом неба и лазурным рефлексом от моря, металлический блик/отражение неба на латунном шаре, а также полупрозрачный проход (`drawBuffers([COLOR_ATTACHMENT0, NONE])`) для шлейфа падающего блока и ghost-превью без порчи буфера нормалей/глубины.
     - **Проход 3 (`OUTLINE_FRAG`):** пост-проход архитектурной обводки 3×3 Sobel по линеаризованной глубине и view-space нормалям (тёмно-синяя архитектурная тушь, подавление обводки на небе и линии горизонта, единая солнечная тоновая кривая без виньетирования).
   - `games/solar-cantilever/src/render/index.ts`:
     - `createSolarRenderer(): SolarRenderer` по контракту `games/solar-cantilever/src/types.ts` (`init`, `updateMeshes`, `render`, `dispose`), zero-alloc в кадре, чистая функция `SolarRenderFrame` (переживает Quine-квиксейв побайтово).
   - `games/solar-cantilever/src/render/render.test.ts` (2 юнит-теста): проверка заголовков `#version 300 es` всех 9 шейдеров, полного цикла проходов (`shadow` + `MRT` + `translucent/trail` + `Sobel`) и корректного освобождения GPU-ресурсов.
2. **Интеграция с `solar`:**
   - По `[ASK]` роль `solar` подключила `createSolarRenderer()` рендером по умолчанию в `games/solar-cantilever/src/index.ts` и уточнила композицию/геометрию стартового кадра (коммит `ef3ca0e`).
3. **Визуальная проверка (960×540):**
   - Финальный картридж `dist/cartridges/solar-cantilever.png` скопирован в `sandbox/prockit/shots/solar-cantilever.png` и проверен глазами: радикальный дневной контраст с мрачной шахтой *Lamplight Pursuit* — ясное голубое небо с бесшовным горизонтом, лазурное море с белыми кольцами пены вокруг опоры и причала и кобальтовой тенью наклонённой башни, тёплый кремовый бетон с чёткими холодными тенями под арками, открытый разрыв моста, сверкающий латунный шар в движении, яркие терракотовые противовесы на причале/чаше и падающий куб со шлейфом у светящейся бирюзовой призмы, чистая архитектурная Sobel-обводка без артефактов.

### Вывод валидатора (`dist/cartridges/solar-cantilever.png`)
```text
[PASS] Cartridge validation: solar-cantilever.png
  ✓ size-budget: 268,307 B (262.02 KB) <= 550 KB
  ✓ png-signature: Valid 8-byte PNG signature
  ✓ chunk-crc32: All 4 chunks passed CRC32
  ✓ ihdr-idat: 960x540 8-bit RGB (colorType=2), 1,555,200 RGB bytes decoded
  ✓ pngm-roundtrip: PG01 gameIdHash=0xa2883c2a, raw=689 B, stored=399 B (deflate-raw=true)
  ✓ polyglot-reset-guard: HTML Reset Guard present after IEND
  ✓ polyglot-state-mirror: #png-state Base64 mirror matches canonical pnGm (552 B)
  ✓ polyglot-engine: #png-engine present (109,008 B (106.45 KB))
  ✓ polyglot-html5-domparser: DOMParser (iso-8859-1 -> text/html) verified #png-state and #png-engine byte-for-byte
  Byte budget breakdown:
    - Pixels (PNG/IDAT):  158,092 B (154.39 KB) (58.9%)
    - State (pnGm+b64):   976 B (0.95 KB) (0.4%) [raw state: 689 B]
    - Engine + HTML tail: 109,239 B (106.68 KB) (40.7%) [engine JS: 109,008 B (106.45 KB)]
    - Total:              268,307 B (262.02 KB) / 550.00 KB (47.6% of hard limit; <= 400 KB DoD)
```

### Вывод проверок
- `npm run typecheck` — **PASS (exit 0)**
- `npm run lint` (`eslint . --max-warnings 0`) — **PASS (exit 0)**
- `npm run format:check` (`prettier --check .`) — **PASS (exit 0)**
- `npm test` (Vitest) — **PASS (15/15 файлов, 98/98 тестов)**
- `npm run build:cartridge -- solar-cantilever` + `npm run validate -- dist/cartridges/solar-cantilever.png` — **PASS (262.02 КБ ≤ 400 КБ, 0 sanitizer flips)**
- `CARTRIDGE_PATH=dist/cartridges/solar-cantilever.png npm run e2e` — **PASS (2/2, включая офлайн `file://` → `F9` Snap Quine → `test2.png` → validate → reload `test2.html`)**
- Производительность рендера (headless SwiftShader): `initMs ≈ 32.3 мс`, `renderMs ≈ 0.34 мс` (CPU submit), `0` ошибок WebGL2/console.
