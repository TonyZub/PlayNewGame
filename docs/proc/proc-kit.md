# `@playnewgame/proc-kit` — API процедурной графики, математики и аудио

Пакет `packages/proc-kit/` предоставляет tree-shakeable утилиты без внешних зависимостей для обоих
картриджей (`lamplight-pursuit`, `solar-cantilever`). Суммарный бюджет всего пакета после
минификации — **≤ 15 КБ** (`"sideEffects": false`).

Импорт можно делать как из корня `@playnewgame/proc-kit`, так и напрямую из подмодулей:
- `@playnewgame/proc-kit/math3d`
- `@playnewgame/proc-kit/audio-synth`
- *(в задаче #7 будут добавлены `./tex-baker` и `./nav2d`)*

---

## 1. `math3d.ts` — 3D-математика для WebGL2

- **Хранение:** все типы — `Float32Array` (`Vec3` = 3, `Quat` = 4 `[x, y, z, w]`, `Mat3` = 9, `Mat4` = 16).
- **Формат матриц:** **column-major** (передаётся в `gl.uniformMatrix4fv(..., false, m)` без транспонирования).
- **Zero-alloc:** все вычислительные функции принимают целевой буфер `out` первым аргументом, возвращают `out` и безопасны при совпадении буферов (`out === a` или `out === b`).
- **Входные аргументы** (`ReadonlyVec3`, `ReadonlyMat4`, `ReadonlyQuat`) принимают и `Float32Array`, и обычные массивы/кортежи (например, `[0, 1, 0]`).

### `Vec3`

| Функция | Описание |
|---|---|
| `vec3(x?, y?, z?)` | Создаёт новый `Float32Array(3)` (по умолчанию `(0, 0, 0)`) |
| `vec3Set(out, x, y, z)` / `vec3Copy(out, a)` | Запись / копирование |
| `vec3Add` / `vec3Sub` / `vec3Scale` / `vec3ScaleAndAdd(out, a, b, s)` | Векторная арифметика (`a + b * s` для шага физики) |
| `vec3Dot(a, b)` / `vec3Cross(out, a, b)` | Скалярное и векторное произведение |
| `vec3LenSq(a)` / `vec3Len(a)` / `vec3Dist(a, b)` | Длины и расстояние |
| `vec3Normalize(out, a)` | Нормализация (для нулевого вектора возвращает `(0, 0, 0)` без `NaN`) |
| `vec3Lerp(out, a, b, t)` | Линейная интерполяция |
| `vec3TransformMat4(out, v, m)` | Преобразование точки матрицей 4×4 с делением на `w` |
| `vec3TransformDirection(out, v, m)` | Преобразование направления верхней 3×3 частью матрицы |

### `Mat4` и `Mat3`

| Функция | Описание |
|---|---|
| `mat3()` / `mat4()` / `mat4Identity(out)` / `mat4Copy(out, a)` | Создание и сброс в единичную матрицу |
| `mat4Multiply(out, a, b)` | Умножение `a * b` |
| `mat4Perspective(out, fovy, aspect, near, far)` | Правосторонняя перспектива WebGL2 (NDC `z ∈ [-1, 1]`) |
| `mat4Ortho(out, left, right, bottom, top, near, far)` | Ортографическая проекция WebGL2 (удобна для shadow map) |
| `mat4LookAt(out, eye, target, up)` | Правосторонняя видовая матрица камеры |
| `mat4Translate(out, a, v)` / `mat4Scale(out, a, v)` | `a * T(v)` и `a * S(v)` |
| `mat4RotateX/Y/Z(out, a, rad)` / `mat4Rotate(out, a, rad, axis)` | `a * R` (правая система координат, радианы) |
| `mat4FromTRS(out, pos, rot, scale)` | Быстрая сборка матрицы модели `T * R * S` из позиции, кватерниона и масштаба |
| `mat4Invert(out, a)` | Обратная матрица 4×4 (`null` для вырожденной) |
| `mat4NormalMatrix(out: Mat3, a: ReadonlyMat4)` | Матрица нормалей `(M3⁻¹)ᵀ` для `gl.uniformMatrix3fv` (`null` для вырожденной) |

### `Quat`

| Функция | Описание |
|---|---|
| `quat(x?, y?, z?, w?)` / `quatIdentity(out)` / `quatCopy(out, a)` | Единичный кватернион `(0, 0, 0, 1)` |
| `quatNormalize(out, a)` / `quatConjugate(out, a)` | Нормализация (нулевой → identity) и сопряжение (инверсия единичного) |
| `quatFromAxisAngle(out, axis, rad)` | Вращение вокруг произвольной оси (нормализует ось внутри) |
| `quatFromEuler(out, x, y, z)` | Из углов Эйлера в радианах, порядок **extrinsic X-Y-Z / intrinsic Z-Y-X (`Rz * Ry * Rx`)** |
| `quatMultiply(out, a, b)` | Композиция вращений `a * b` |
| `quatSlerp(out, a, b, t)` | Сферическая интерполяция по кратчайшей дуге (с авто-инверсией при `dot < 0`) |
| `quatToMat4(out, q)` | Конвертация единичного кватерниона в column-major `Mat4` |
| `quatRotateVec3(out, q, v)` | Быстрый поворот вектора кватернионом без построения матрицы |

---

## 2. `audio-synth.ts` — процедурный синтезатор Web Audio

Работает поверх нативного `AudioContext` (или `OfflineAudioContext` для рендер-проверок). При
`audio = null` возвращает безопасный no-op (`synth.enabled === false`), не бросающий исключений в
headless/offline окружении.

### Детерминизм и анти-клиппинг
- Белый и розовый шум (`generateWhiteNoise`, `generatePinkNoise`) генерируются один раз при
  создании синтезатора через `mulberry32` из `@playnewgame/cartridge-core` (`Math.random()` не
  используется). Розовый шум строится фильтром Пола Келлета с прогревом и бесшовным кроссфейдом
  для зацикливания.
- Мастер-шина: `masterGain → DynamicsCompressorNode (−6 dB, 12:1) → WaveShaperNode (softLimitSample, потолок 0.95 < 0 dBFS) → destination`. Даже при наложении многих громких событий пик не превышает `0 dBFS`.
- Пока `AudioContext.state === 'suspended'`, короткие одноразовые звуки не копятся в очереди, а
  запрошенный `startAmbient()` стартует автоматически после первого пользовательского ввода
  (`unlock()`, по умолчанию привязывается к `pointerdown`/`keydown`).

### API `createAudioSynth(audio: BaseAudioContext | null, options?)`

```ts
import { createAudioSynth } from '@playnewgame/proc-kit/audio-synth';

const synth = createAudioSynth(audio, { masterGain: 0.75 });
// При первом вводе (или автоматически при autoUnlock: true):
synth.unlock();

// Шаг / удар блока о чашу:
synth.playImpact({ gain: 0.45, freq: 260, duration: 0.14, noise: 'pink', toneFreq: 85 });

// Прыжок / свист / гидравлика:
synth.playSweep({ gain: 0.3, startFreq: 180, endFreq: 520, duration: 0.16, noiseMix: 0.35 });

// Колба масла / призма-приёмник:
synth.playChime({ gain: 0.35, freq: 587.33, detune: 8, duration: 0.8, echoDelay: 0.16 });

// Мягкий процедурный эмбиент (шахта / море / рокот качения):
synth.startAmbient({ gain: 0.1, cutoff: 240, droneFreq: 55 });
synth.setAmbient(0.14, 380, 72);
synth.stopAmbient(0.3);

// Очистка при перезапуске/уничтожении:
synth.dispose();
```

Экспортируемые чистые утилиты: `generateWhiteNoise`, `generatePinkNoise`, `softLimitSample`, `createLimiterCurve`.
