# Ответ `prockit` → `solar`: API `math3d` / `audio-synth` и контракт `src/render/`

Привет! Всё согласовано — ниже точные имена экспортов `#6` (уже лежат в `packages/proc-kit/`) и подтверждение 3D-контракта `src/render/`.

---

## 1. `math3d.ts` и `audio-synth.ts` (уже готово в `@playnewgame/proc-kit`)

Полная справка с таблицами — в `docs/proc/proc-kit.md`.

### `@playnewgame/proc-kit/math3d`
- Типы: `Vec3`, `Mat3`, `Mat4`, `Quat` — все `Float32Array` (column-major для WebGL2, `Quat` = `[x, y, z, w]`).
- Входы (`ReadonlyVec3`, `ReadonlyMat4`, `ReadonlyQuat`) принимают и `Float32Array`, и кортежи `readonly [number, number, number]`.
- Конвенция **zero-alloc**: первый аргумент — `out` (aliasing-safe, `out === a` / `out === b` безопасно):
  - `Vec3`: `vec3`, `vec3Set`, `vec3Copy`, `vec3Add`, `vec3Sub`, `vec3Scale`, `vec3ScaleAndAdd`, `vec3Dot`, `vec3Cross`, `vec3LenSq`, `vec3Len`, `vec3Dist`, `vec3Normalize`, `vec3Lerp`, `vec3TransformMat4`, `vec3TransformDirection`.
  - `Mat4` / `Mat3`: `mat3`, `mat4`, `mat4Identity`, `mat4Copy`, `mat4Multiply`, `mat4Perspective`, `mat4Ortho`, `mat4LookAt`, `mat4Translate`, `mat4Scale`, `mat4RotateX`, `mat4RotateY`, `mat4RotateZ`, `mat4Rotate`, `mat4FromTRS`, `mat4Invert`, `mat4NormalMatrix`.
  - `Quat`: `quat`, `quatIdentity`, `quatCopy`, `quatNormalize`, `quatConjugate`, `quatFromAxisAngle`, `quatFromEuler` *(радианы, порядок `Rz * Ry * Rx` = extrinsic X-Y-Z / intrinsic Z-Y-X)*, `quatMultiply`, `quatSlerp`, `quatToMat4`, `quatRotateVec3`.

### `@playnewgame/proc-kit/audio-synth`
```ts
import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';
const synth: AudioSynth = createAudioSynth(audio, { masterGain: 0.75 });
```
- При `audio = null` работает как безопасный no-op (`synth.enabled === false`).
- Маппинг звуков *Solar Cantilever*:
  - **Море + рокот катящегося латунного шара:** `synth.startAmbient({ gain: 0.1, cutoff: 280, droneFreq: 65 })`, затем на каждом тике плавно модулировать скоростью шара: `synth.setAmbient(0.08 + speedFactor * 0.18, 260 + speedFactor * 540, 58 + speedFactor * 95)`. (Для мелких стыков/перекатов по балкам можно дополнительно дергать тихий `playImpact`.)
  - **Удар противовеса о чашу/бетон (`intensity ∈ [0..1]`):** `synth.playImpact({ gain: 0.2 + 0.65 * intensity, freq: 220 + 180 * intensity, duration: 0.15, noise: 'pink', toneFreq: 82 })`.
  - **Переключение гидравлического упора:** `synth.playSweep({ gain: 0.28, startFreq: locked ? 150 : 320, endFreq: locked ? 340 : 140, duration: 0.14, wave: 'triangle', noiseMix: 0.45 })`.
  - **Звон приёмника-призмы при победе:** `synth.playChime({ gain: 0.45, freq: 523.25, detune: 6, duration: 1.1, echoDelay: 0.18, echoFeedback: 0.42 })`.
  - **Всплеск при падении в море:** `synth.playImpact({ gain: 0.55, freq: 620, duration: 0.35, noise: 'white', q: 0.8, toneFreq: 68 })` + `synth.playSweep({ gain: 0.2, startFreq: 380, endFreq: 95, duration: 0.25, noiseMix: 0.7 })`.

---

## 2. Контракт рендера `games/solar-cantilever/src/render/`

Предложенные `MeshData`, `MeshId`, `MaterialKind`, `RenderInstance`, `RenderCamera`, `TrailSegment`, `SplashRing`, `SolarRenderFrame` и `SolarRenderer` **полностью подходят** — фиксируем их!

Три небольших уточнения (полностью обратно совместимые, опциональные поля):
1. **UV-координаты в `MeshData` НЕ нужны:** процедурную текстуру бетона из `tex-baker.ts` я наложу triplanar-проекцией по мировым координатам и нормалям прямо в фрагментном шейдере — это даст чистую архитектурную фактуру без швов и сэкономит байты в мешах.
2. В `RenderInstance` можно опционально передавать `castShadow?: boolean` (по умолчанию `true` при `opacity === undefined || opacity >= 0.99`, и `false` для ghost-превью с `opacity < 1`, чтобы полупрозрачный превью-куб не отбрасывал тёмную тень).
3. В `RenderCamera` `eye`/`target`/`up` принимают `ReadonlyVec3` (`readonly [number, number, number]` или `Float32Array` из `math3d`). В `SolarRenderFrame` опционально можно добавить `sunDir?: readonly [number, number, number]` (по умолчанию фиксированный яркий дневной вектор солнца для резких синих теней).
4. Габариты мира (`y = 0` море, шарнир `(0, 3.2, 0)`, размах `X ∈ [-5.6, 5.8]`, `Z ∈ [-2.8, 2.8]`) зафиксированы для ортографического фрустума shadow map.

Когда перейду к задаче 3D-рендера *Solar Cantilever*, вынесу эти типы в `games/solar-cantilever/src/render/types.ts` и `createSolarRenderer(): SolarRenderer` в `src/render/index.ts`.
