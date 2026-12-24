/**
 * 12 процедурных храмовых сплайн-трасс для Jade Serpent.
 * Каждая трасса задаётся компактным набором контрольных точек Catmull-Rom,
 * параметризуется по длине дуги (arc-length LUT) и даёт детерминированное
 * сэмплирование позиции (x, y) и касательной (angle) в O(log N).
 */

import { VIEW_HEIGHT, VIEW_WIDTH } from './constants';

export interface LevelBlueprint {
  readonly name: string;
  readonly colorCount: number; // 4..6
  readonly baseSpeed: number; // px/s
  readonly totalOrbs: number; // сколько шаров нужно выкатить/очистить для победы
  readonly initialCount: number; // сколько шаров уже на трассе на старте (красивый стоп-кадр)
  readonly specialEvery: number; // частота появления спецшаров
  readonly shooterX: number;
  readonly shooterY: number;
  /** Контрольные точки [x0, y0, x1, y1, ...] в координатах 960x540 */
  readonly controls: readonly number[];
}

export interface TrackSample {
  x: number;
  y: number;
  angle: number;
}

export interface CompiledTrack {
  readonly index: number;
  readonly blueprint: LevelBlueprint;
  readonly totalLength: number;
  /** Плотная таблица длины дуги: s[i], x[i], y[i], angle[i] */
  readonly lutS: Float32Array;
  readonly lutX: Float32Array;
  readonly lutY: Float32Array;
  readonly lutAngle: Float32Array;
  /** Компактный полилайн [x0, y0, x1, y1, ...] для рендера желоба трассы */
  readonly trackPoints: Float32Array;
  readonly portalX: number;
  readonly portalY: number;
  readonly portalAngle: number;
  readonly skullX: number;
  readonly skullY: number;
  readonly skullAngle: number;
}

export const LEVEL_BLUEPRINTS: readonly LevelBlueprint[] = [
  // 1. Temple Spiral — классическая широкая спираль вокруг центрального идола
  {
    name: 'Temple Spiral',
    colorCount: 4,
    baseSpeed: 54,
    totalOrbs: 52,
    initialCount: 22,
    specialEvery: 11,
    shooterX: 480,
    shooterY: 288,
    controls: [
      72, 92, 260, 74, 520, 74, 780, 92, 878, 178, 882, 336, 804, 456, 610, 488, 340, 488, 146, 446,
      92, 330, 128, 200, 270, 148, 520, 144, 725, 176, 774, 290, 710, 392, 540, 412, 340, 396, 244,
      314, 286, 224,
    ],
  },
  // 2. Serpent Eight — плавная восьмёрка вокруг двух храмовых дворов
  {
    name: 'Serpent Eight',
    colorCount: 4,
    baseSpeed: 58,
    totalOrbs: 56,
    initialCount: 22,
    specialEvery: 11,
    shooterX: 480,
    shooterY: 432,
    controls: [
      82, 118, 220, 82, 390, 108, 495, 228, 615, 336, 785, 354, 876, 258, 868, 134, 748, 82, 595,
      116, 485, 232, 368, 342, 198, 358, 96, 286, 104, 184, 236, 152, 365, 218,
    ],
  },
  // 3. River Switchback — храмовые террасы зигзагом сверху вниз
  {
    name: 'River Switchback',
    colorCount: 4,
    baseSpeed: 60,
    totalOrbs: 60,
    initialCount: 23,
    specialEvery: 10,
    shooterX: 152,
    shooterY: 286,
    controls: [
      86, 86, 360, 84, 670, 84, 866, 116, 874, 182, 710, 206, 440, 204, 295, 232, 304, 306, 510,
      324, 785, 324, 876, 372, 858, 456, 650, 482, 360, 480, 180, 464,
    ],
  },
  // 4. Jade Twin Coil — двойной серпантин с двумя полукольцами
  {
    name: 'Jade Twin Coil',
    colorCount: 5,
    baseSpeed: 63,
    totalOrbs: 64,
    initialCount: 24,
    specialEvery: 11,
    shooterX: 480,
    shooterY: 278,
    controls: [
      884, 92, 680, 76, 420, 78, 175, 104, 86, 204, 98, 356, 196, 464, 410, 486, 675, 480, 852, 416,
      882, 292, 796, 182, 625, 148, 360, 152, 208, 224, 206, 344, 336, 404, 580, 402, 738, 344, 734,
      250,
    ],
  },
  // 5. Sun Temple Cross — четырёхлепестковый храмовый крест
  {
    name: 'Sun Temple Cross',
    colorCount: 5,
    baseSpeed: 66,
    totalOrbs: 66,
    initialCount: 24,
    specialEvery: 10,
    shooterX: 480,
    shooterY: 286,
    controls: [
      332, 76, 628, 76, 688, 148, 798, 158, 882, 226, 882, 348, 796, 412, 688, 420, 624, 486, 336,
      486, 272, 420, 162, 412, 82, 346, 82, 226, 166, 158, 272, 152, 356, 188, 604, 188, 674, 286,
      604, 384, 360, 384,
    ],
  },
  // 6. Sandglass Sanctum — песочные часы с перехватом в центре
  {
    name: 'Sandglass Sanctum',
    colorCount: 5,
    baseSpeed: 69,
    totalOrbs: 70,
    initialCount: 24,
    specialEvery: 10,
    shooterX: 164,
    shooterY: 284,
    controls: [
      110, 92, 410, 78, 755, 86, 876, 148, 844, 228, 635, 256, 445, 278, 635, 310, 848, 342, 876,
      432, 745, 486, 415, 486, 155, 466, 255, 396, 470, 390, 695, 408, 745, 360, 560, 326, 360, 284,
      560, 212, 735, 166, 515, 146, 290, 154,
    ],
  },
  // 7. Emerald Canyon — глубокие шпильки каньона
  {
    name: 'Emerald Canyon',
    colorCount: 5,
    baseSpeed: 72,
    totalOrbs: 72,
    initialCount: 25,
    specialEvery: 10,
    shooterX: 480,
    shooterY: 286,
    controls: [
      88, 466, 86, 290, 96, 128, 198, 78, 298, 134, 292, 304, 210, 422, 338, 484, 510, 466, 650,
      478, 774, 414, 702, 296, 702, 136, 796, 80, 880, 142, 882, 320, 868, 464, 730, 488, 560, 412,
      400, 412, 348, 304, 376, 168, 540, 144, 628, 220,
    ],
  },
  // 8. Lotus Crown — зубчатая золотая корона вокруг нижнего святилища
  {
    name: 'Lotus Crown',
    colorCount: 5,
    baseSpeed: 74,
    totalOrbs: 74,
    initialCount: 25,
    specialEvery: 10,
    shooterX: 480,
    shooterY: 360,
    controls: [
      78, 434, 96, 240, 178, 92, 292, 194, 404, 84, 480, 168, 556, 84, 668, 194, 782, 92, 864, 240,
      882, 434, 760, 486, 608, 464, 718, 386, 762, 260, 662, 244, 560, 224, 480, 246, 400, 224, 298,
      244, 206, 270, 242, 396, 356, 474,
    ],
  },
  // 9. Dragon Ribbon — диагональная лента дракона (6 цветов!)
  {
    name: 'Dragon Ribbon',
    colorCount: 6,
    baseSpeed: 76,
    totalOrbs: 76,
    initialCount: 25,
    specialEvery: 9,
    shooterX: 480,
    shooterY: 282,
    controls: [
      82, 94, 290, 82, 545, 92, 815, 86, 882, 158, 795, 224, 595, 168, 345, 166, 134, 224, 84, 326,
      166, 432, 380, 484, 660, 482, 858, 432, 880, 326, 772, 276, 675, 366, 515, 412, 315, 394, 216,
      322, 286, 244,
    ],
  },
  // 10. Obsidian Clover — трёхлепестковый трилистник
  {
    name: 'Obsidian Clover',
    colorCount: 6,
    baseSpeed: 79,
    totalOrbs: 78,
    initialCount: 25,
    specialEvery: 9,
    shooterX: 480,
    shooterY: 304,
    controls: [
      390, 92, 480, 74, 576, 92, 628, 174, 742, 148, 860, 198, 882, 312, 820, 426, 696, 472, 578,
      432, 480, 484, 382, 432, 264, 472, 140, 426, 78, 312, 100, 198, 218, 148, 332, 174, 382, 198,
      578, 198, 694, 268, 692, 368, 576, 394,
    ],
  },
  // 11. Monsoon Vortex — стремительный вихрь с обратным витком
  {
    name: 'Monsoon Vortex',
    colorCount: 6,
    baseSpeed: 82,
    totalOrbs: 82,
    initialCount: 26,
    specialEvery: 9,
    shooterX: 500,
    shooterY: 286,
    controls: [
      884, 466, 876, 266, 858, 104, 680, 76, 425, 76, 170, 96, 82, 196, 88, 368, 194, 472, 430, 486,
      675, 470, 788, 382, 796, 232, 706, 146, 510, 144, 300, 160, 184, 250, 196, 364, 326, 412, 540,
      412, 688, 356, 696, 254, 616, 206, 410, 208, 316, 278,
    ],
  },
  // 12. Golden Citadel — финальная спираль-лабиринт вокруг цитадели
  {
    name: 'Golden Citadel',
    colorCount: 6,
    baseSpeed: 86,
    totalOrbs: 88,
    initialCount: 26,
    specialEvery: 9,
    shooterX: 480,
    shooterY: 286,
    controls: [
      76, 82, 480, 76, 882, 84, 884, 286, 880, 482, 480, 488, 80, 480, 78, 290, 128, 152, 315, 134,
      645, 134, 816, 164, 824, 306, 780, 424, 595, 432, 345, 430, 172, 392, 156, 270, 238, 196, 475,
      192, 705, 206, 738, 306, 672, 374, 485, 378, 310, 358, 274, 276,
    ],
  },
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Компилирует Catmull-Rom трассу в таблицу длины дуги (arc-length LUT) и полилайн для рендера.
 */
export function compileTrack(levelIndex: number): CompiledTrack {
  const idx =
    ((levelIndex % LEVEL_BLUEPRINTS.length) + LEVEL_BLUEPRINTS.length) % LEVEL_BLUEPRINTS.length;
  const bp = LEVEL_BLUEPRINTS[idx];
  const pts = bp.controls;
  const count = pts.length >>> 1;
  const stepsPerSeg = 20;
  const totalSamples = (count - 1) * stepsPerSeg + 1;

  const lutX = new Float32Array(totalSamples);
  const lutY = new Float32Array(totalSamples);
  const lutS = new Float32Array(totalSamples);
  const lutAngle = new Float32Array(totalSamples);

  const getX = (i: number): number => pts[Math.max(0, Math.min(count - 1, i)) * 2];
  const getY = (i: number): number => pts[Math.max(0, Math.min(count - 1, i)) * 2 + 1];

  let outIdx = 0;
  let accumS = 0;

  for (let seg = 0; seg < count - 1; seg++) {
    const x0 = getX(seg - 1);
    const y0 = getY(seg - 1);
    const x1 = getX(seg);
    const y1 = getY(seg);
    const x2 = getX(seg + 1);
    const y2 = getY(seg + 1);
    const x3 = getX(seg + 2);
    const y3 = getY(seg + 2);

    const kMax = seg === count - 2 ? stepsPerSeg : stepsPerSeg - 1;
    for (let k = 0; k <= kMax; k++) {
      const t = k / stepsPerSeg;
      const x = Math.max(36, Math.min(VIEW_WIDTH - 36, catmullRom(x0, x1, x2, x3, t)));
      const y = Math.max(52, Math.min(VIEW_HEIGHT - 36, catmullRom(y0, y1, y2, y3, t)));
      if (outIdx > 0) {
        accumS += Math.hypot(x - lutX[outIdx - 1], y - lutY[outIdx - 1]);
      }
      lutX[outIdx] = Math.fround(x);
      lutY[outIdx] = Math.fround(y);
      lutS[outIdx] = Math.fround(accumS);
      outIdx++;
    }
  }

  for (let i = 0; i < totalSamples; i++) {
    const prev = Math.max(0, i - 1);
    const next = Math.min(totalSamples - 1, i + 1);
    lutAngle[i] = Math.fround(Math.atan2(lutY[next] - lutY[prev], lutX[next] - lutX[prev]));
  }

  const totalLength = lutS[totalSamples - 1];

  // Равномерный полилайн (~180 точек) для красивой отрисовки каменного желоба
  const polyCount = 180;
  const trackPoints = new Float32Array(polyCount * 2);
  const tmp: TrackSample = { x: 0, y: 0, angle: 0 };
  const tempTrack: CompiledTrack = {
    index: idx,
    blueprint: bp,
    totalLength,
    lutS,
    lutX,
    lutY,
    lutAngle,
    trackPoints,
    portalX: lutX[0],
    portalY: lutY[0],
    portalAngle: lutAngle[0],
    skullX: lutX[totalSamples - 1],
    skullY: lutY[totalSamples - 1],
    skullAngle: lutAngle[totalSamples - 1],
  };

  for (let i = 0; i < polyCount; i++) {
    const s = (totalLength * i) / (polyCount - 1);
    sampleTrack(tempTrack, s, tmp);
    trackPoints[i * 2] = tmp.x;
    trackPoints[i * 2 + 1] = tmp.y;
  }

  return tempTrack;
}

/**
 * Сэмплирует позицию и касательную трассы по длине дуги s (px) за O(log N).
 */
export function sampleTrack(track: CompiledTrack, s: number, out: TrackSample): void {
  const lutS = track.lutS;
  const n = lutS.length;
  if (s <= 0) {
    out.x = track.lutX[0];
    out.y = track.lutY[0];
    out.angle = track.lutAngle[0];
    return;
  }
  if (s >= track.totalLength) {
    out.x = track.lutX[n - 1];
    out.y = track.lutY[n - 1];
    out.angle = track.lutAngle[n - 1];
    return;
  }

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (lutS[mid] <= s) lo = mid;
    else hi = mid;
  }

  const span = lutS[hi] - lutS[lo];
  const t = span > 1e-5 ? (s - lutS[lo]) / span : 0;
  out.x = Math.fround(track.lutX[lo] + (track.lutX[hi] - track.lutX[lo]) * t);
  out.y = Math.fround(track.lutY[lo] + (track.lutY[hi] - track.lutY[lo]) * t);

  let da = track.lutAngle[hi] - track.lutAngle[lo];
  if (da > Math.PI) da -= Math.PI * 2;
  else if (da < -Math.PI) da += Math.PI * 2;
  out.angle = Math.fround(track.lutAngle[lo] + da * t);
}

/**
 * Кэш всех 12 скомпилированных трасс (создаётся лениво один раз, 0 аллокаций в рантайме).
 */
const trackCache: Array<CompiledTrack | null> = Array.from(
  { length: LEVEL_BLUEPRINTS.length },
  () => null,
);

export function getCompiledTrack(levelIndex: number): CompiledTrack {
  const idx =
    ((levelIndex % LEVEL_BLUEPRINTS.length) + LEVEL_BLUEPRINTS.length) % LEVEL_BLUEPRINTS.length;
  let t = trackCache[idx];
  if (!t) {
    t = compileTrack(idx);
    trackCache[idx] = t;
  }
  return t;
}
