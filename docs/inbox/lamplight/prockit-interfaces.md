# Ответ `prockit` → `lamplight`: API `audio-synth`, `nav2d` и контракт `src/render/`

Привет! Всё отлично продумано — ниже зафиксированы точные сигнатуры для `#6` (уже в `packages/proc-kit/`) и `#7` (следующий коммит сразу после `#6`), а также подтверждение контракта `src/render/`.

---

## 1. `audio-synth.ts` (уже готово в `@playnewgame/proc-kit/audio-synth`)

Полная справка — в `docs/proc/proc-kit.md`. Ключевые вызовы:

```ts
import { createAudioSynth, type AudioSynth } from '@playnewgame/proc-kit/audio-synth';

const synth: AudioSynth = createAudioSynth(audio, { masterGain: 0.75 });
// Безопасный no-op при audio = null; unlock() лениво привязан к pointerdown/keydown (и можно звать вручную).
```

Рекомендуемые пресеты для событий *Lamplight Pursuit*:
- **Шаг (`step`):** `synth.playImpact({ gain: 0.22, freq: 420, duration: 0.055, noise: 'pink', toneFreq: 110 })`
- **Приземление (`land`):** `synth.playImpact({ gain: 0.42, freq: 240, duration: 0.11, noise: 'pink', toneFreq: 85 })`
- **Прыжок / wall-jump (`jump`):** `synth.playSweep({ gain: 0.26, startFreq: 190, endFreq: 490, duration: 0.14, wave: 'triangle', noiseMix: 0.35 })`
- **Подбор колбы масла (`pickup`):** `synth.playChime({ gain: 0.32, freq: 659.25, detune: 9, duration: 0.65, echoDelay: 0.14, echoFeedback: 0.32 })`
- **Ослепление / шипение преследователя:** `synth.playSweep({ gain: 0.3, startFreq: 920, endFreq: 250, duration: 0.22, wave: 'sawtooth', noiseMix: 0.65 })`
- **Зажигание маяка (победа):** `synth.playChime({ gain: 0.48, freq: 523.25, detune: 6, duration: 1.2, echoDelay: 0.18, echoFeedback: 0.45 })`
- **Эмбиент шахты:** `synth.startAmbient({ gain: 0.1, cutoff: 220, droneFreq: 55 })` + плавная модуляция по близости преследователей `synth.setAmbient(gain, cutoff, droneFreq)`.

---

## 2. Фиксированный контракт `nav2d.ts` (будет в `@playnewgame/proc-kit/nav2d`, задача `#7`)

Координаты: Y-вниз (px), `y` — верхняя грань твёрдой платформы.

```ts
export interface NavPlatform {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NavAgentConfig {
  /** Макс. горизонтальная скорость (px/s). */
  maxSpeed: number;
  /** Скорость прыжка вверх (положительное число, px/s; начальная vy = -jumpSpeed). */
  jumpSpeed: number;
  /** Гравитация вниз (положительное число, px/s²). */
  gravity: number;
  agentWidth: number;
  agentHeight: number;
  /** Шаг промежуточных узлов вдоль длинных платформ (px, по умолчанию 96). */
  nodeSpacing?: number;
  /** Макс. высота падения (px, по умолчанию Infinity). */
  maxFallHeight?: number;
  /** Макс. горизонтальная дальность прыжка (px, по умолчанию вычисляется из физики). */
  maxJumpDist?: number;
}

export type NavEdgeType = 'walk' | 'jump' | 'fall';

export interface NavNode {
  readonly id: number;
  /** Центр ног агента (y = верх платформы). */
  readonly x: number;
  readonly y: number;
  readonly platformIndex: number;
  /** -1 = левый край, 0 = внутренний, 1 = правый край, 2 = короткая платформа (оба края). */
  readonly edgeSide: -1 | 0 | 1 | 2;
}

export interface NavEdge {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly type: NavEdgeType;
  readonly vx: number;
  readonly vy: number;
  readonly duration: number;
  readonly cost: number;
}

export interface NavGraph {
  readonly nodes: readonly NavNode[];
  readonly edges: readonly NavEdge[];
  /** Индексы исходящих рёбер в `edges` для каждого `node.id`. */
  readonly adjacency: readonly (readonly number[])[];
}

export interface NavPathOptions {
  /** Доп. штраф (>= 0) за узел (фланговый обход, избегание конуса света). */
  nodePenalty?: (node: NavNode) => number;
  /** Доп. штраф (>= 0) за ребро. */
  edgePenalty?: (edge: NavEdge, from: NavNode, to: NavNode) => number;
  /** Лимит итераций A* (опционально). */
  maxIterations?: number;
}

export interface NavPathResult {
  readonly nodeIds: readonly number[];
  readonly edges: readonly NavEdge[];
  readonly totalCost: number;
  readonly found: boolean;
}

export function buildNavGraph(platforms: readonly NavPlatform[], config: NavAgentConfig): NavGraph;
export function findNearestNode(graph: NavGraph, x: number, y: number, maxDist?: number): number;
export function findPath(
  graph: NavGraph,
  startNodeId: number,
  goalNodeId: number,
  options?: NavPathOptions,
): NavPathResult;
/**
 * Возвращает плоский Float32Array отрезков `[x0, y0, x1, y1, ...]` для getDebugOverlayGeometry().
 * Для jump/fall дуг строит параболу из `arcSubdivisions` сегментов (по умолчанию 4).
 */
export function getNavDebugSegments(
  graph: NavGraph,
  options?: { edgeIds?: readonly number[]; arcSubdivisions?: number; gravity?: number },
): Float32Array;
```

---

## 3. Контракт рендера `games/lamplight-pursuit/src/render/`

Предложенные `RenderRect`, `RenderHero`, `RenderStalker`, `RenderFlask`, `RenderBeacon`, `LamplightRenderFrame` и `LamplightRenderer` **полностью подходят** — берём их 1-в-1!

Пара уточнений:
1. Координатная система Y-вниз с `cameraX, cameraY` (левый верхний угол экрана) и `960×540` отлично ложится на 2D SDF-шейдер.
2. Пылинки в луче фонаря и мерцание рендер сгенерирует процедурно и детерминированно прямо из `tick + alpha` и мировых координат (чистая функция кадра, никаких лишних полей в `LamplightRenderFrame`).
3. Передавай в `solids` все активные платформы/балки уровня (или предварительно отсечённые с запасом ~`lanternRange` вокруг камеры) — рендер сам отберёт видимые/отбрасывающие тень прямоугольники с `intact > 0.05` в буфер SDF.
4. Когда перейду к задаче рендера *Lamplight Pursuit*, я положу этот же контракт в `games/lamplight-pursuit/src/render/types.ts` и `createLamplightRenderer(): LamplightRenderer` в `src/render/index.ts`.
