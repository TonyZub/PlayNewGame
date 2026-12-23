/**
 * Метаданные игры-картриджа (docs/SPEC.md §3.5).
 */
export interface CartridgeMeta {
  /** Стабильный строковый идентификатор игры (например, "lamplight-pursuit"). */
  id: string;
  /** Отображаемое имя игры. */
  title: string;
  /** Версия бинарной схемы сериализации состояния игры. */
  version: number;
  /** Целевой размер кадра [width, height], рекомендуется [960, 540]. */
  resolution: [number, number];
  /** Краткая подсказка по управлению (1 строка). */
  controlsHint: string;
  /** Краткое описание цели и управления на английском (строки через `\n`). */
  tutorial?: string;
}

/**
 * Данные единого DOM-баннера Game Over / Victory поверх канваса.
 */
export interface CartridgeStatusOverlay {
  /** Заголовок баннера (например, "Caught in the Dark", "Beacon Lit!"). */
  title: string;
  /** Опциональное пояснение или подсказка под заголовком. */
  subtitle?: string;
  /** Текст кнопки рестарта (по умолчанию "Restart (R)"). */
  actionLabel?: string;
}

/**
 * Снимок пользовательского ввода на один фиксированный шаг симуляции.
 */
export interface InputSnapshot {
  /** Множество нажатых клавиш (KeyboardEvent.code). */
  keysDown: Set<string>;
  /** Нормализованная координата указателя по X (0..1). */
  pointerX: number;
  /** Нормализованная координата указателя по Y (0..1). */
  pointerY: number;
  /** Битовая маска нажатых кнопок мыши (MouseEvent.buttons). */
  pointerButtons: number;
  /** Накопленная дельта колеса мыши за шаг симуляции. */
  wheelDelta: number;
}

/**
 * Единый контракт игры, упаковываемой в PNG/HTML-картридж (docs/SPEC.md §3.5).
 *
 * Инварианты:
 * - Ноль сетевых запросов и внешних ассетов в рантайме.
 * - Строгий детерминизм: deserializeState(serializeState()) восстанавливает мир
 *   физически и визуально идентично (позиции, скорости, таймеры, ИИ, PRNG).
 */
export interface CartridgeGame {
  readonly meta: CartridgeMeta;

  /** Инициализация WebGL2-контекста, компиляция шейдеров, запекание процедурных текстур. */
  init(canvas: HTMLCanvasElement, audio: AudioContext | null): void;

  /** Загрузка стартового состояния по умолчанию (если стейт не передан). */
  loadDefaultState(): void;

  /** Фиксированный шаг симуляции (dt = 1 / 60). */
  step(dt: number, input: InputSnapshot): void;

  /** Отрисовка кадра в WebGL2 (alpha — коэффициент интерполяции в [0, 1]). */
  render(alpha: number): void;

  /** Полная детерминированная сериализация состояния мира в компактный массив байт. */
  serializeState(): Uint8Array;

  /** Восстановление мира из бинарного слепка. */
  deserializeState(bytes: Uint8Array): void;

  /** Опционально: возврат данных для отладочного оверлея при анимации оживления кадра. */
  getDebugOverlayGeometry?(): Float32Array;

  /** Опционально: данные баннера Game Over / Victory (null во время активной игры). */
  getStatusOverlay?(): CartridgeStatusOverlay | null;

  /**
   * Опционально: действие главной кнопки баннера `#png-status` (и `Enter`/`Space`, когда баннер видим).
   * Если не задан, рантайм вызывает `onRestart?.() ?? loadDefaultState()`.
   */
  onStatusAction?(): void;

  /**
   * Опционально: действие горячей клавиши `R` (например, перезапуск текущего уровня).
   * Если не задан, рантайм вызывает `loadDefaultState()`.
   */
  onRestart?(): void;
}
