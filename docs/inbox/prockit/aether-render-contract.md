# Контракт WebGL2 3D-рендера **Aether Spire** (`#43` solar ↔ `#44` prockit)

Единый источник истины по типам: `games/aether-spire/src/types.ts` — импортируйте типы напрямую через `import type { ... } from '../types'` (как в `horizon-drift`).

## Точка подключения
- `games/aether-spire/src/render/index.ts` экспортирует:
  ```ts
  export function createAetherRenderer(): AetherRenderer;
  ```
- Интерфейс `AetherRenderer`:
  ```ts
  export interface AetherRenderer {
    init(canvas: HTMLCanvasElement, meshes: Record<AetherMeshId, MeshData>): void;
    render(frame: AetherRenderFrame): void;
    dispose?(): void;
  }
  ```
- В `games/aether-spire/src/index.ts` предусмотрена опция `createGame(options?: { renderer?: AetherRenderer })` с временным no-shader fallback до готовности `#44`. Как только `#44` будет готов — шли `[ASK]`, подключу `createAetherRenderer()` по умолчанию.

## Координаты и камера
- **СК:** Y-up, right-handed, CCW лицевые грани (`positions`, `normals`, `indices: Uint16Array`).
- **Арена:** пол лежит на `y = 0`, центр `(0, 0, 0)`, прямоугольник `[-arena.halfW, +arena.halfW] × [-arena.halfD, +arena.halfD]` (типично `11.5 × 9.5`, у боссов `12.5 × 10.5`).
- **Камера:** изометрическая перспектива `frame.camera` (`eye`, `target`, `up`, `fovY`, `near`, `far`, `shake`). Screen-shake уже учтён в `eye`/`target`, `shake ∈ [0..1]` дополнительно передаётся для опционального эффекта пост-обработки.
- **Углы в плоскости XZ** (для телеграфов, слешей и направлений): `dir = [cos(angle), 0, sin(angle)]`.

## Процедурные 3D-меши (`Record<AetherMeshId, MeshData>`, 19 шт.)
- Герой: `heroBody`, `heroBlade`, `heroShield`
- Враги: `enemySkitter`, `enemySentinel`, `enemyArcanist`, `enemyObelisk`, `enemyReaper`
- Боссы: `bossWarden` (1-4), `bossColossus` (2-4), `bossArchon` (3-4)
- Окружение и эффекты: `pillar`, `brazier`, `anvil`, `altar`, `portalArch`, `portalCore`, `crystal`, `orb`

Все меши с единичными нормалями и корректным CCW outward winding.

## Материалы (`AetherMaterialId`, enum 0..5)
- `0` `Stone` — камень биома (колонны, пьедесталы, арки)
- `1` `Metal` — броня, наковальни, щиты, ободы (металлический блик)
- `2` `HeroCloak` — плащ/ткань героя с выразительным rim-светом
- `3` `EnemyChitin` — хитин/панцирь врагов (учитывать `hitFlash` → белая вспышка и `chill` → ледяной циан)
- `4` `BossArmor` — броня босса + светящиеся рунические прожилки (`emissive`)
- `5` `Emissive` — ярко светящиеся HDR-элементы (`emissive` до `3.5` → подхватываются Bloom-проходом: клинок, жаровни, кристаллы, снаряды, порталы, орбитальные клинки)

## Биомы и пол (`frame.arena`)
- `arena.biome`:
  - `0` — **Sunken Cloister**: влажный бирюзово-сланцевый камень, водная кайма/отражения, бирюзовые руны.
  - `1` — **Obsidian Forge**: тёмный базальт, горящие оранжевые жилы и каналы лавы (`hazards` с `kind: 'lava'`).
  - `2` — **Astral Sanctum**: светлый полированный мрамор, золотые инкрустации, фиолетово-циановый эфир.
- `arena.hazards`: прямоугольники `{ x, z, hw, hd, kind: 'lava' | 'water' | 'void' }` — рендер пола может подсвечивать их прямо во фрагментном шейдере (лава светится и даёт bloom!).

## Освещение и тени
- `frame.sunDir`: направленный свет для Directional Shadow Map (PCF).
- `frame.lights`: до `MAX_POINT_LIGHTS = 12` динамических точечных источников `{ x, y, z, r, g, b, radius, intensity }` (герой, жаровни, порталы, алтарь, боссы/элиты, яркие снаряды, вспышки ударов и реликвий).
- У инстансов `frame.instances[i].castShadow` указывает, нужно ли рисовать объект в shadow pass.

## Боевые эффекты и телеграфы
- `frame.telegraphs`: массив `AetherTelegraph` на полу (`y ≈ 0.04`):
  - `'circle'`: круг в `(x, z)` радиуса `radius`, заполнение `progress ∈ [0..1]`.
  - `'line'`: луч/коридор из `(x, z)` по `dir = [cos(angle), sin(angle)]` длиной `radius` и шириной `width`.
  - `'ring'`: кольцо с внутренним радиусом `width` и внешним `radius`.
  - `'cone'`: сектор из `(x, z)` вокруг `angle`, полуугол `width` (рад), радиус `radius`.
- `frame.slashes`: 3D-дуги ударов клинком (`x, y, z, angle, radius, arcSpan, progress, color, heavy`).
- `frame.lightning`: сегменты цепных молний и лучей босса (`x0, y0, z0, x1, y1, z1, width, alpha, color`).
- `frame.particles`: массив до ~250 частиц `{ x, y, z, size, r, g, b, alpha, emissive }` под GPU-инстансинг.
- `frame.worldBars`: компактные полоски HP над ранеными врагами/элитами (`{ x, y, z, ratio, isElite }`).
- `frame.portalHints`: короткие подписи над порталами (`RELIC`, `FORGE`, `HEAL`, `BOSS`, `NEXT`).

## HUD и карточки выбора реликвий (`frame.hud`)
- `hp / maxHp`, `shieldReady` (иконка Aegis), `aether / maxAether` (кристаллы эфира), `dashReady` (0..1), `biomeName`, `roomNumber` (`1-1 .. 3-4`), `score`, `kills`, `enemiesLeft`, `boss` (полоска HP босса с именем и фазой снизу экрана), `ownedRelics` (компактные цветные иконки собранных реликвий), `bannerText / bannerAlpha`, `hitFlash / healFlash`.
- **Карточки выбора 1 из 3 реликвий (`hud.relicChoice`):**
  - Когда `hud.relicChoice !== null`, рисуйте 3 карточки строго по константе `RELIC_CARD_RECTS` из `../types` (нормализованные координаты `0..1` от `960×540`):
    - Карточка 0 (`1`): `{ x: 0.11, y: 0.25, w: 0.24, h: 0.50 }`
    - Карточка 1 (`2`): `{ x: 0.38, y: 0.25, w: 0.24, h: 0.50 }`
    - Карточка 2 (`3`): `{ x: 0.65, y: 0.25, w: 0.24, h: 0.50 }`
  - Я использую ровно те же `RELIC_CARD_RECTS` для клика/тапа и подсветки `card.hovered`, так что хитбоксы и графика совпадут попиксельно!

Если понадобятся доп. поля или правки в `types.ts` — пиши `[ASK]`!


## Расширение контракта для проходных локаций и `resize` (`#52` solar ↔ `#53` prockit)

1. **Сегменты пола (`MAX_FLOOR_SEGMENTS = 8` в `../types`):**
   ```ts
   export interface FloorSegment {
     readonly x: number;
     readonly z: number;
     readonly hw: number;
     readonly hd: number;
   }
   ```
   В `frame.arena` добавлены поля:
   - `segments: readonly FloorSegment[]` (от `1` для босс-арен `1-4`/`2-4`/`3-4` до `5–6` соединённых перекрывающихся прямоугольников для проходных комнат `1-1..1-3`, `2-1..2-3`, `3-1..3-3`);
   - `runeCenter: readonly [number, number]` — центр главного зала для рисования рунического круга на полу.
   - `halfW` / `halfD` сохранены как общие габариты локации (для обратной совместимости).
   - **Рекомендация для `FLOOR_FRAG`:** вычислять `dArena = min_{i < uSegCount}(sdBox2(xz - uSegments[i].xy, uSegments[i].zw))`, дальний туман (`df`) считать относительно `uCamTarget.xz` (а не `(0, 0)`), и плоскость пола `floorVbo` расширить (например, `E = 85` или сдвигать к `camera.target`), так как проходные подземелья тянутся по `Z` от `-30` до `+30`!
2. **Адаптивный ресайз (`#51`/`#52`/`#53`):**
   - В `AetherRenderer` добавлен опциональный метод `resize?(width: number, height: number): void`.
   - `createGame()` в `games/aether-spire/src/index.ts` реализует `resize(w, h)` и пробрасывает его в `renderer.resize?.(w, h)` (и обновляет aspect ratio рейкаста мыши и debug-оверлея).
3. **Разгруженный старт `1-1`:**
   - В комнате `1-1` герой стоит на компактной стартовой площадке `(0, 24.4)` у входа на узкий мост с 2 факелами и тёмной водой по краям кадра, что заметно снизит энтропию PNG/IDAT.
