## Отчёт по задаче #11 (*Lamplight Pursuit* — WebGL2 2D SDF-рендер и шейдеры)

### Что сделано
1. **Реализован двухпроходный WebGL2 (GLSL ES 3.00) рендер `games/lamplight-pursuit/src/render/`:**
   - `games/lamplight-pursuit/src/render/shaders.ts`:
     - **Проход 1 (полноэкранный 2D SDF кьяроскуро):** `sdBox` с фаской, 2D raymarched мягкие тени (`softShadow`, penumbra Inigo Quilez) от направленного янтарного луча фонаря (включая отбрасывание мягкой тени от прыгающего преследователя на заднюю кладку!), процедурные бесшовные текстуры кладки/нормалей/бумаги из `@playnewgame/proc-kit/tex-baker` (запекаются один раз при `init()`), шахтные стойки и цепи на заднем плане, 2 слоя дрейфующих пылинок в освещённом конусе, плотные чёрные силуэты платформ/балок/баррикад с янтарным контровым ободком со стороны света и холодным шиферно-синим верхним кантом в темноте, вторичный свет от колб масла и сигнального маяка.
     - **Проход 2 (сглаженные силуэты графического романа):** круги, мягкие радиальные ореолы, капсулы и прямоугольники (`ENTITY_VERT` / `ENTITY_FRAG`).
   - `games/lamplight-pursuit/src/render/entities.ts`:
     - Zero-alloc `EntityBatch` для героя (динамичная поза прыжка/бега/wall-slide, развевающийся заострённый плащ, штрихи движения, латунный фонарь), 4 теневых преследователей (Verlet-хвосты, мускулистые суставчатые лапы, раскосые бирюзовые глаза с ореолом, реакция ослепления в луче), колб масла, сигнального маяка и диегетической шкалы масла в левом верхнем углу.
   - `games/lamplight-pursuit/src/render/index.ts`:
     - `createLamplightRenderer(): LamplightRenderer`, zero-alloc отсечение видимых прямоугольников `packVisibleSolids`, чистая функция кадра `LamplightRenderFrame` (без скрытого состояния, переживает Quine-квиксейв побайтово).
   - `games/lamplight-pursuit/src/render/render.test.ts` (4 юнит-теста): GLSL ES 3.00 заголовки, culling прямоугольников/разрушенных баррикад, генерация батчей без `NaN`, жизненный цикл WebGL2-ресурсов.
2. **Интеграция с `lamplight`:**
   - `lamplight` подключил `createLamplightRenderer()` как дефолтный рендер в `games/lamplight-pursuit/src/index.ts`.
3. **Визуальная проверка (960×540):**
   - Картридж сохранён и просмотрен глазами в `sandbox/prockit/shots/lamplight-pursuit.png`: герой-курьер с развевающимся плащом в прыжке над провалом, сфокусированный янтарный луч с пылинками режет кьяроскуро-мрак, мягкие тени от сломанного уступа и прыгающего преследователя #0 ложатся на каменную кладку, в темноте на остальных ярусах проступают бирюзовые глаза хищников, на правом уступе и верхней балке светятся колбы масла.

### Вывод валидатора (`dist/cartridges/lamplight-pursuit.png`)
```text
[PASS] Cartridge validation: lamplight-pursuit.png
  ✓ size-budget: 255,972 B (249.97 KB) <= 550 KB
  ✓ png-signature: Valid 8-byte PNG signature
  ✓ chunk-crc32: All 4 chunks passed CRC32
  ✓ ihdr-idat: 960x540 8-bit RGB (colorType=2), 1,555,200 RGB bytes decoded
  ✓ pngm-roundtrip: PG01 gameIdHash=0x1309201e, raw=899 B, stored=668 B (deflate-raw=true)
  ✓ polyglot-reset-guard: HTML Reset Guard present after IEND
  ✓ polyglot-state-mirror: #png-state Base64 mirror matches canonical pnGm (908 B)
  ✓ polyglot-engine: #png-engine present (85,375 B (83.37 KB))
  ✓ polyglot-html5-domparser: DOMParser (iso-8859-1 -> text/html) verified #png-state and #png-engine byte-for-byte
  Byte budget breakdown:
    - Pixels (PNG/IDAT):  168,765 B (164.81 KB) (65.9%)
    - State (pnGm+b64):   1,601 B (1.56 KB) (0.6%) [raw state: 899 B]
    - Engine + HTML tail: 85,606 B (83.60 KB) (33.4%) [engine JS: 85,375 B (83.37 KB)]
    - Total:              255,972 B (249.97 KB) / 550.00 KB (45.4% of hard limit; <= 350 KB DoD)
```

### Вывод проверок
- `npm run typecheck` — **PASS (exit 0)**
- `npm run lint` (`eslint . --max-warnings 0`) — **PASS (exit 0)**
- `npm run format:check` (`prettier --check .`) — **PASS (exit 0)**
- `npm test` (Vitest) — **PASS (14/14 файлов, 96/96 тестов)**
- `npm run build:cartridge -- lamplight-pursuit` + `npm run validate -- dist/cartridges/lamplight-pursuit.png` — **PASS (249.97 КБ ≤ 350 КБ, 0 sanitizer flips)**
- `CARTRIDGE_PATH=dist/cartridges/lamplight-pursuit.png npm run e2e` — **PASS (2/2, включая офлайн `file://` → `F9` Quine → `test2.png` → validate → reload `test2.html`)**
- Производительность рендера (headless SwiftShader): `renderMs ≈ 0.33 мс` (CPU submit), `0` ошибок WebGL2/console.
