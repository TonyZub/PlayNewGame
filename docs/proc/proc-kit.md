# `@playnewgame/proc-kit` — API процедурной графики, математики, навигации и аудио

Пакет `packages/proc-kit/` предоставляет tree-shakeable модули без внешних зависимостей для обоих
картриджей (*Lamplight Pursuit* и *Solar Cantilever*). Суммарный бюджет всего пакета после
минификации — **≤ 15 КБ** (`"sideEffects": false`).

Поддерживаются как корневой импорт `@playnewgame/proc-kit`, так и подмодули:
- `@playnewgame/proc-kit/math3d`
- `@playnewgame/proc-kit/audio-synth`
- `@playnewgame/proc-kit/tex-baker`
- `@playnewgame/proc-kit/nav2d`

---

## 1. `math3d.ts` — 3D-математика для WebGL2

- **Хранение:** `Float32Array` (`Vec3` = 3, `Quat` = 4 `[x, y, z, w]`, `Mat3` = 9, `Mat4` = 16).
- **Формат матриц:** **column-major** (для `gl.uniformMatrix4fv(..., false, m)`).
- **Zero-alloc:** вычислительные функции принимают целевой буфер `out` первым аргументом, возвращают `out` и безопасны при совпадении буферов (`out === a` / `out === b`).
- **Входы** (`ReadonlyVec3`, `ReadonlyMat4`, `ReadonlyQuat`) принимают и `Float32Array`, и кортежи (например, `[0, 1, 0]`).

### `Vec3`

| Функция | Описание |
|---|---|
| `vec3(x?, y?, z?)` | Новый `Float32Array(3)` (по умолчанию `(0, 0, 0)`) |
| `vec3Set(out, x, y, z)` / `vec3Copy(out, a)` | Запись / копирование |
| `vec3Add` / `vec3Sub` / `vec3Scale` / `vec3ScaleAndAdd(out, a, b, s)` | Векторная арифметика (`a + b * s`) |
| `vec3Dot(a, b)` / `vec3Cross(out, a, b)` | Скалярное и векторное произведение |
| `vec3LenSq(a)` / `vec3Len(a)` / `vec3Dist(a, b)` | Длины и расстояние |
| `vec3Normalize(out, a)` | Нормализация (нулевой → `(0, 0, 0)` без `NaN`) |
| `vec3Lerp(out, a, b, t)` | Линейная интерполяция |
| `vec3TransformMat4(out, v, m)` | Точка через `Mat4` с делением на `w` |
| `vec3TransformDirection(out, v, m)` | Направление через верхнюю `3×3` часть `Mat4` |

### `Mat4` и `Mat3`

| Функция | Описание |
|---|---|
| `mat3()` / `mat4()` / `mat4Identity(out)` / `mat4Copy(out, a)` | Создание и сброс в единичную матрицу |
| `mat4Multiply(out, a, b)` | Умножение `a * b` |
| `mat4Perspective(out, fovy, aspect, near, far)` | Правосторонняя перспектива WebGL2 (NDC `z ∈ [-1, 1]`) |
| `mat4Ortho(out, left, right, bottom, top, near, far)` | Ортографическая проекция WebGL2 (для shadow map) |
| `mat4LookAt(out, eye, target, up)` | Правосторонняя видовая матрица камеры |
| `mat4Translate(out, a, v)` / `mat4Scale(out, a, v)` | `a * T(v)` и `a * S(v)` |
| `mat4RotateX/Y/Z(out, a, rad)` / `mat4Rotate(out, a, rad, axis)` | `a * R` (правая система координат, радианы) |
| `mat4FromTRS(out, pos, rot, scale)` | Сборка матрицы модели `T * R * S` |
| `mat4Invert(out, a)` | Обратная матрица 4×4 (`null` при вырождении) |
| `mat4NormalMatrix(out: Mat3, a: ReadonlyMat4)` | Матрица нормалей `(M3⁻¹)ᵀ` для `gl.uniformMatrix3fv` (`null` при вырождении) |

### `Quat`

| Функция | Описание |
|---|---|
| `quat(x?, y?, z?, w?)` / `quatIdentity(out)` / `quatCopy(out, a)` | Единичный кватернион `(0, 0, 0, 1)` |
| `quatNormalize(out, a)` / `quatConjugate(out, a)` | Нормализация (нулевой → identity) и сопряжение |
| `quatFromAxisAngle(out, axis, rad)` | Вращение вокруг произвольной оси |
| `quatFromEuler(out, x, y, z)` | Углы Эйлера в радианах, порядок **extrinsic X-Y-Z / intrinsic Z-Y-X (`Rz * Ry * Rx`)** |
| `quatMultiply(out, a, b)` | Композиция вращений `a * b` |
| `quatSlerp(out, a, b, t)` | Сферическая интерполяция по кратчайшей дуге |
| `quatToMat4(out, q)` | Конвертация единичного кватерниона в column-major `Mat4` |
| `quatRotateVec3(out, q, v)` | Быстрый поворот вектора кватернионом |

---

## 2. `audio-synth.ts` — процедурный синтезатор Web Audio

Работает поверх нативного `AudioContext` (или `OfflineAudioContext` для проверок). При
`audio = null` возвращает безопасный no-op (`synth.enabled === false`).

- Детерминированные буферы белого (`generateWhiteNoise`) и бесшовного розового (`generatePinkNoise`)
  шума через `mulberry32` из `@playnewgame/cartridge-core` (ноль `Math.random()`).
- Мастер-шина с мягким C1-лимитером (`WaveShaperNode` + `softLimitSample` / `createLimiterCurve`,
  потолок `0.95 < 0 dBFS`): гарантирует отсутствие клиппинга даже при наложении десятков голосов.
- Ленивый `unlock()` по первому `pointerdown`/`keydown`; события при `suspended` не копятся, а
  запрошенный `startAmbient()` запускается сразу после активации.

```ts
import { createAudioSynth } from '@playnewgame/proc-kit/audio-synth';

const synth = createAudioSynth(audio, { masterGain: 0.75 });
synth.unlock();
synth.playImpact({ gain: 0.45, freq: 260, duration: 0.14, noise: 'pink', toneFreq: 85 });
synth.playSweep({ gain: 0.3, startFreq: 180, endFreq: 520, duration: 0.16, noiseMix: 0.35 });
synth.playChime({ gain: 0.35, freq: 587.33, detune: 8, duration: 0.8, echoDelay: 0.16 });
synth.startAmbient({ gain: 0.1, cutoff: 240, droneFreq: 55 });
synth.setAmbient(0.14, 380, 72);
synth.stopAmbient(0.3);
synth.dispose();
```

---

## 3. `tex-baker.ts` — процедурные бесшовные текстуры и карты нормалей

Запускается один раз в `init()` (~6–11 мс на текстуру `256×256` в браузере, бюджет < 30 мс).
Строгий детерминизм (`mulberry32` + периодический целочисленный хеш-шум на торе).

| Функция | Назначение |
|---|---|
| `bakePaperGrain(size = 256, seed?)` | Бесшовная фактура бумаги и потёртой туши (*Lamplight Pursuit*). Возвращает `BakedTexture` (`{ width, height, rgba, heightMap }`) |
| `bakeStoneMasonry(size = 256, seed?)` | Бесшовная каменная кладка со швами раствора и сколами (*Lamplight Pursuit*) |
| `bakeConcrete(size = 256, seed?)` | Бесшовный архитектурный бетон с порами и швами опалубки (*Solar Cantilever*) |
| `normalMapFromHeight(height, width, heightPx = width, strength = 2.5)` | Бесшовная карта нормалей (RGBA `Uint8Array`) фильтром Собеля 3×3 с тороидальным wrap |
| `uploadTexture2D(gl, rgba, width, height, options?)` | Загрузка RGBA-текстуры в `WebGL2RenderingContext` (`wrap: 'repeat' \| 'clamp'`, `filter: 'linear' \| 'nearest'`, `mipmap: true`) |

```ts
import { bakeStoneMasonry, normalMapFromHeight, uploadTexture2D } from '@playnewgame/proc-kit/tex-baker';

const stone = bakeStoneMasonry(256);
const stoneTex = uploadTexture2D(gl, stone.rgba, stone.width, stone.height);
const normalRgba = normalMapFromHeight(stone.heightMap, stone.width, stone.height, 2.5);
const normalTex = uploadTexture2D(gl, normalRgba, stone.width, stone.height);
```

---

## 4. `nav2d.ts` — 2D-навигация для платформеров

Координатная система: мировые пиксели **Y-вниз** (`+X` вправо, `+Y` вниз); `NavNode.y` — верхняя
грань платформы (уровень опоры агента).

| Функция | Назначение |
|---|---|
| `buildNavGraph(platforms, config)` | Строит связный граф платформ (`NavGraph`: `nodes`, `edges`, `adjacency`): краевые и промежуточные узлы, двунаправленные рёбра `walk`, падения с краёв `fall` и физические параболические прыжки `jump` (с проверкой достижимости по `maxSpeed`/`jumpSpeed`/`gravity` и проверкой коллизий дуги со всеми платформами). Каждое ребро содержит `{ id, from, to, type, vx, vy, duration, cost, apexY }`. |
| `findNearestNode(graph, x, y, maxDist?)` | Ближайший узел к `(x, y)` с детерминированным tie-breaking по `id` (или `-1`). |
| `findPath(graph, startId, goalId, options?)` | Быстрый детерминированный A* (tie-breaking по `(f, id)`). Поддерживает `nodePenalty`, `edgePenalty` (≥ 0 — для флангового обхода и избегания луча фонаря) и `maxIterations`. Возвращает `{ nodeIds, edges, totalCost, found }`. |
| `getNavDebugSegments(graph, options?)` | Экспортирует плоский `Float32Array` отрезков `[x0, y0, x1, y1, ...]` (с аппроксимацией парабол `arcSubdivisions`, фильтром `edgeIds` и смещением камеры `offsetX`/`offsetY`) для `getDebugOverlayGeometry()`. |

```ts
import { buildNavGraph, findNearestNode, findPath, getNavDebugSegments } from '@playnewgame/proc-kit/nav2d';

const graph = buildNavGraph(platforms, {
  maxSpeed: 220,
  jumpSpeed: 520,
  gravity: 1100,
  agentWidth: 24,
  agentHeight: 36,
});
const from = findNearestNode(graph, stalker.x, stalker.y);
const to = findNearestNode(graph, hero.x, hero.y);
const res = findPath(graph, from, to, {
  edgePenalty: (_edge, a, b) => (isLit(a, b) ? 200 : 0),
});
const debugLines = getNavDebugSegments(graph, {
  edgeIds: res.edges.map((e) => e.id),
  offsetX: cameraX,
  offsetY: cameraY,
});
```
