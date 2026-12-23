## Отчёт по задаче #6 (`@playnewgame/proc-kit` — `math3d.ts` и `audio-synth.ts`)

### Что сделано
1. **Оформлен пакет `packages/proc-kit/` (`@playnewgame/proc-kit`):**
   - `packages/proc-kit/package.json` (`"sideEffects": false`, ESM-экспорты `.`, `./math3d`, `./audio-synth`, скрипт `typecheck`), `tsconfig.json`, `src/index.ts`.
2. **`packages/proc-kit/src/math3d.ts` (~320 строк, column-major для WebGL2, zero-alloc `out`, aliasing-safe):**
   - `Vec3`: `vec3`, `vec3Set`, `vec3Copy`, `vec3Add`, `vec3Sub`, `vec3Scale`, `vec3ScaleAndAdd`, `vec3Dot`, `vec3Cross`, `vec3LenSq`, `vec3Len`, `vec3Dist`, `vec3Normalize`, `vec3Lerp`, `vec3TransformMat4`, `vec3TransformDirection`.
   - `Mat4` / `Mat3`: `mat3`, `mat4`, `mat4Identity`, `mat4Copy`, `mat4Multiply`, `mat4Perspective`, `mat4Ortho`, `mat4LookAt`, `mat4Translate`, `mat4Scale`, `mat4RotateX/Y/Z`, `mat4Rotate`, `mat4FromTRS`, `mat4Invert`, `mat4NormalMatrix`.
   - `Quat`: `quat`, `quatIdentity`, `quatCopy`, `quatNormalize`, `quatConjugate`, `quatFromAxisAngle`, `quatFromEuler` (`Rz * Ry * Rx`), `quatMultiply`, `quatSlerp` (кратчайшая дуга), `quatToMat4`, `quatRotateVec3`.
   - Юнит-тесты `packages/proc-kit/src/math3d.test.ts` (9 тестов): тождества, ассоциативность, aliasing-safety, обращение матриц и вырожденные случаи, ортогональность `normalMatrix` при неравномерном масштабе, проекции WebGL2 NDC `[-1, 1]`, ортонормированность `lookAt`, round-trip кватернионов и `slerp`.
3. **`packages/proc-kit/src/audio-synth.ts` (Web Audio API, детерминированный шум, анти-клиппинг):**
   - Предсгенерированные детерминированные буферы белого (`generateWhiteNoise`) и бесшовного розового (`generatePinkNoise`, economy-фильтр Келлета с прогревом и кроссфейдом) шума через `mulberry32` из `@playnewgame/cartridge-core` (0 `Math.random()`).
   - Ленивая активация `unlock()` (автопривязка к `pointerdown`/`keydown` с отпиской в `dispose()`); события при `suspended` не копятся, а эмбиент запускается сразу после `unlock()`.
   - Двойная защита от клиппинга на мастер-шине: `DynamicsCompressorNode (−6 dB, 12:1)` + `WaveShaperNode` (`softLimitSample` / `createLimiterCurve`, потолок `0.95 < 0 dBFS`).
   - Фабрика событий: `playImpact`, `playSweep`, `playChime` (с 2-tap эхо), `startAmbient` / `setAmbient` / `stopAmbient`, `setMasterGain`, `dispose`.
   - Безопасный no-op при `audio = null` (`enabled: false`).
   - Юнит-тесты `packages/proc-kit/src/audio-synth.test.ts` (5 тестов): детерминизм шума, отсутствие `NaN` и выхода за `[-1, 1]`, кривая лимитера, no-op при `null`, отложенный `unlock` и санитизация некорректных параметров.
4. **Документация и согласования с игровыми ролями:**
   - `docs/proc/proc-kit.md` — полная справка API `math3d.ts` и `audio-synth.ts`.
   - Согласованы контракты `proc-kit` и `src/render/` с `lamplight` (`docs/inbox/lamplight/prockit-interfaces.md`) и `solar` (`docs/inbox/solar/prockit-interfaces.md`).

### Замеры минифицированного размера (Vite/esbuild, `minify: 'esbuild'`, `preserveEntrySignatures: 'strict'`)
| Модуль | Минифицированный размер (ESM, все экспорты) |
|---|---:|
| `packages/proc-kit/src/math3d.ts` | **5 908 Б (5.77 КБ)** |
| `packages/proc-kit/src/audio-synth.ts` *(ext `@playnewgame/cartridge-core`)* | **5 771 Б (5.64 КБ)** |
| Суммарно `#6` (`packages/proc-kit/src/index.ts`) | **11 764 Б (11.49 КБ)** |

*(Tree-shaking проверен: пустой импорт из пакета сжимается Rollup до 1 Б благодаря `"sideEffects": false`. В задаче `#7` проконтролируем, чтобы сумма всех 4 модулей `math3d + audio-synth + tex-baker + nav2d` укладывалась в ≤ 15 КБ.)*

### Проверка звука без клиппинга (`OfflineAudioContext` в headless Chromium)
- Стресс-тест: 2 сек рендера (`44100 Hz`, 88 200 сэмплов), 36 одновременных максимальных событий (`12× impact + 12× sweep + 12× chime`) поверх активного эмбиента (`masterGain = 1.0`).
- Результат: `peak = 0.9262` (**−0.67 dBFS ≤ 0 dBFS**), `rms = 0.2104`, `nanCount = 0`.

### Вывод проверок
- `npm run typecheck` (включая `@playnewgame/proc-kit`) — **PASS (exit 0)**
- `npm run lint` (`eslint . --max-warnings 0`) — **PASS (exit 0)**
- `npx prettier --check packages/proc-kit/` — **PASS (exit 0)** *(корневой `format:check` видит рабочие правки `lamplight`/`solar` вне нашей зоны; все файлы `packages/proc-kit/` отформатированы строго по Prettier)*
- `npm test` (Vitest) — **PASS (71/71 тестов, включая 14/14 в `packages/proc-kit/`)**
