/**
 * Процедурная геометрия и zero-alloc батчи WebGL2-рендера Jade Serpent:
 * - buildTrackMesh: углублённый каменный желоб вдоль сплайна с касательными и длиной дуги;
 * - BallBatch: все 3D-шары цепочки, снаряды и заряды идола в одном draw call;
 * - ShapeBatch: входной портал, золотой череп-приёмник, пушка-идол, линия прицела,
 *   взрывы/искры комбо и компактный векторный HUD (уровень, прогресс, счёт, комбо).
 */

import {
  JADE_ALL_WON,
  JADE_LEVEL_WON,
  JADE_LOST,
  ORB_SPECIAL_BOMB,
  ORB_SPECIAL_NONE,
  type JadeRenderFrame,
} from '../render-types';

/** Палитра 6 самоцветов для искр, хвостов снарядов и колец комбо. */
const ORB_PALETTE: readonly (readonly [number, number, number])[] = [
  [0.14, 0.84, 0.54], // 0 Jade
  [0.96, 0.28, 0.3], // 1 Ruby
  [0.24, 0.62, 1.0], // 2 Sapphire
  [1.0, 0.78, 0.2], // 3 Amber
  [0.76, 0.38, 0.98], // 4 Amethyst
  [0.94, 0.93, 0.84], // 5 Pearl
];

export function getOrbRgb(color: number): readonly [number, number, number] {
  const idx = (((color | 0) % 6) + 6) % 6;
  return ORB_PALETTE[idx];
}

export const TRACK_STRIDE_FLOATS = 6; // x, y, side, arc, tx, ty
export const BALL_STRIDE_FLOATS = 9; // x, y, lx, ly, color, special, roll, angle, flash
export const SHAPE_STRIDE_FLOATS = 10; // x, y, r, g, b, a, lx, ly, kind, extra

/**
 * Строит ленту вершин углублённого каменного желоба по равномерно сэмплированному сплайну.
 */
export function buildTrackMesh(points: Float32Array, halfWidth: number): Float32Array {
  const count = points.length >>> 1;
  if (count < 2) return new Float32Array(0);

  const out = new Float32Array((count - 1) * 6 * TRACK_STRIDE_FLOATS);
  let arc = 0;
  let o = 0;

  // Предрасчёт сглаженных касательных и накопленной длины дуги
  const txArr = new Float32Array(count);
  const tyArr = new Float32Array(count);
  const arcArr = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const iPrev = i > 0 ? i - 1 : 0;
    const iNext = i < count - 1 ? i + 1 : count - 1;
    const dx = points[iNext * 2] - points[iPrev * 2];
    const dy = points[iNext * 2 + 1] - points[iPrev * 2 + 1];
    const len = Math.hypot(dx, dy) || 1;
    txArr[i] = dx / len;
    tyArr[i] = dy / len;
    if (i > 0) {
      arc += Math.hypot(
        points[i * 2] - points[(i - 1) * 2],
        points[i * 2 + 1] - points[(i - 1) * 2 + 1],
      );
    }
    arcArr[i] = arc;
  }

  const pushV = (x: number, y: number, side: number, a: number, tx: number, ty: number): void => {
    out[o++] = x;
    out[o++] = y;
    out[o++] = side;
    out[o++] = a;
    out[o++] = tx;
    out[o++] = ty;
  };

  for (let i = 0; i < count - 1; i++) {
    const x0 = points[i * 2];
    const y0 = points[i * 2 + 1];
    const tx0 = txArr[i];
    const ty0 = tyArr[i];
    const nx0 = -ty0 * halfWidth;
    const ny0 = tx0 * halfWidth;
    const a0 = arcArr[i];

    const x1 = points[(i + 1) * 2];
    const y1 = points[(i + 1) * 2 + 1];
    const tx1 = txArr[i + 1];
    const ty1 = tyArr[i + 1];
    const nx1 = -ty1 * halfWidth;
    const ny1 = tx1 * halfWidth;
    const a1 = arcArr[i + 1];

    pushV(x0 - nx0, y0 - ny0, -1, a0, tx0, ty0);
    pushV(x0 + nx0, y0 + ny0, 1, a0, tx0, ty0);
    pushV(x1 + nx1, y1 + ny1, 1, a1, tx1, ty1);

    pushV(x0 - nx0, y0 - ny0, -1, a0, tx0, ty0);
    pushV(x1 + nx1, y1 + ny1, 1, a1, tx1, ty1);
    pushV(x1 - nx1, y1 - ny1, -1, a1, tx1, ty1);
  }

  return out;
}

/** Zero-alloc буфер вершин для 3D-шаров (6 вершин на шар). */
export class BallBatch {
  data: Float32Array;
  vertexCount = 0;

  constructor(maxBalls = 256) {
    this.data = new Float32Array(maxBalls * 6 * BALL_STRIDE_FLOATS);
  }

  clear(): void {
    this.vertexCount = 0;
  }

  private ensure(extraVerts: number): void {
    const need = (this.vertexCount + extraVerts) * BALL_STRIDE_FLOATS;
    if (need <= this.data.length) return;
    const grown = new Float32Array(Math.max(need, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }

  addBall(
    cx: number,
    cy: number,
    radius: number,
    color: number,
    special: number,
    rollPhase: number,
    tangentAngle: number,
    flash: number,
  ): void {
    this.ensure(6);
    const pad = 1.45;
    const r = radius * pad;
    const d = this.data;
    let o = this.vertexCount * BALL_STRIDE_FLOATS;
    const v = (dx: number, dy: number, lx: number, ly: number): void => {
      d[o++] = cx + dx;
      d[o++] = cy + dy;
      d[o++] = lx;
      d[o++] = ly;
      d[o++] = color;
      d[o++] = special;
      d[o++] = rollPhase;
      d[o++] = tangentAngle;
      d[o++] = flash;
    };
    v(-r, -r, -pad, -pad);
    v(r, -r, pad, -pad);
    v(r, r, pad, pad);
    v(-r, -r, -pad, -pad);
    v(r, r, pad, pad);
    v(-r, r, -pad, pad);
    this.vertexCount += 6;
  }
}

/** Zero-alloc векторный батч сглаженных фигур, колец, капсул и HUD. */
export class ShapeBatch {
  data: Float32Array;
  vertexCount = 0;

  constructor(initialVerts = 8192) {
    this.data = new Float32Array(initialVerts * SHAPE_STRIDE_FLOATS);
  }

  clear(): void {
    this.vertexCount = 0;
  }

  private ensure(extraVerts: number): void {
    const need = (this.vertexCount + extraVerts) * SHAPE_STRIDE_FLOATS;
    if (need <= this.data.length) return;
    const grown = new Float32Array(Math.max(need, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }

  private push(
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    a: number,
    lx: number,
    ly: number,
    kind: number,
    extra: number,
  ): void {
    const o = this.vertexCount * SHAPE_STRIDE_FLOATS;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = r;
    d[o + 3] = g;
    d[o + 4] = b;
    d[o + 5] = a;
    d[o + 6] = lx;
    d[o + 7] = ly;
    d[o + 8] = kind;
    d[o + 9] = extra;
    this.vertexCount++;
  }

  tri(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.ensure(3);
    this.push(x0, y0, r, g, b, a, 0, 0, 0, 0);
    this.push(x1, y1, r, g, b, a, 0, 0, 0, 0);
    this.push(x2, y2, r, g, b, a, 0, 0, 0, 0);
  }

  quad(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.ensure(6);
    this.push(x0, y0, r, g, b, a, 0, 0, 0, 0);
    this.push(x1, y1, r, g, b, a, 0, 0, 0, 0);
    this.push(x2, y2, r, g, b, a, 0, 0, 0, 0);
    this.push(x0, y0, r, g, b, a, 0, 0, 0, 0);
    this.push(x2, y2, r, g, b, a, 0, 0, 0, 0);
    this.push(x3, y3, r, g, b, a, 0, 0, 0, 0);
  }

  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.quad(x, y, x + w, y, x + w, y + h, x, y + h, r, g, b, a);
  }

  /** Круг (`extra=0`), мягкий ореол (`extra<0`, напр. -2.0) или кольцо (`extra∈(0,1)`). */
  circle(
    cx: number,
    cy: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    a: number,
    extra = 0,
  ): void {
    if (radius <= 0.1 || a <= 0.004) return;
    this.ensure(6);
    this.push(cx - radius, cy - radius, r, g, b, a, -1, -1, 1, extra);
    this.push(cx + radius, cy - radius, r, g, b, a, 1, -1, 1, extra);
    this.push(cx + radius, cy + radius, r, g, b, a, 1, 1, 1, extra);
    this.push(cx - radius, cy - radius, r, g, b, a, -1, -1, 1, extra);
    this.push(cx + radius, cy + radius, r, g, b, a, 1, 1, 1, extra);
    this.push(cx - radius, cy + radius, r, g, b, a, -1, 1, 1, extra);
  }

  /** Сглаженный отрезок-капсула. */
  capsule(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    if (radius <= 0.1 || a <= 0.004) return;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) {
      this.circle(x0, y0, radius, r, g, b, a, 0);
      return;
    }
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty * radius;
    const ny = tx * radius;
    const halfRatio = (len * 0.5) / radius;
    const ex = tx * radius;
    const ey = ty * radius;

    this.ensure(6);
    const ax = x0 - ex;
    const ay = y0 - ey;
    const bx = x1 + ex;
    const by = y1 + ey;
    const lx = halfRatio + 1;

    this.push(ax - nx, ay - ny, r, g, b, a, -lx, -1, 2, halfRatio);
    this.push(bx - nx, by - ny, r, g, b, a, lx, -1, 2, halfRatio);
    this.push(bx + nx, by + ny, r, g, b, a, lx, 1, 2, halfRatio);
    this.push(ax - nx, ay - ny, r, g, b, a, -lx, -1, 2, halfRatio);
    this.push(bx + nx, by + ny, r, g, b, a, lx, 1, 2, halfRatio);
    this.push(ax + nx, ay + ny, r, g, b, a, -lx, 1, 2, halfRatio);
  }

  /** Правильный многоугольник (например, резной восьмиугольник идола или ромб). */
  polygon(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    sides: number,
    rot: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const step = (Math.PI * 2) / sides;
    for (let i = 0; i < sides; i++) {
      const a0 = i * step;
      const a1 = (i + 1) * step;
      const lx0 = Math.cos(a0) * rx;
      const ly0 = Math.sin(a0) * ry;
      const lx1 = Math.cos(a1) * rx;
      const ly1 = Math.sin(a1) * ry;
      this.tri(
        cx,
        cy,
        cx + lx0 * c - ly0 * s,
        cy + lx0 * s + ly0 * c,
        cx + lx1 * c - ly1 * s,
        cy + lx1 * s + ly1 * c,
        r,
        g,
        b,
        a,
      );
    }
  }
}

/** Локальное преобразование в мировые координаты вокруг (cx, cy) с поворотом angle. */
function makeTransform(cx: number, cy: number, angle: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {
    x: (lx: number, ly: number): number => cx + lx * c - ly * s,
    y: (lx: number, ly: number): number => cy + lx * s + ly * c,
  };
}

/** Входной храмовый портал в начале трассы (под шарами). */
function buildPortal(batch: ShapeBatch, frame: JadeRenderFrame): void {
  const tf = makeTransform(frame.portalX, frame.portalY, frame.portalAngle);
  // Мягкая тень и тёмная полость входа под сводом
  batch.circle(frame.portalX + 2, frame.portalY + 3, 27, 0.04, 0.03, 0.02, 0.48, -1.6);
  batch.circle(frame.portalX, frame.portalY, 23, 0.05, 0.04, 0.03, 0.98);
  // Резная нефритово-золотая арка поверх задней части портала
  batch.quad(
    tf.x(-22, -27),
    tf.y(-22, -27),
    tf.x(10, -25),
    tf.y(10, -25),
    tf.x(10, 25),
    tf.y(10, 25),
    tf.x(-22, 27),
    tf.y(-22, 27),
    0.08,
    0.32,
    0.24,
    1.0,
  );
  batch.quad(
    tf.x(-18, -22),
    tf.y(-18, -22),
    tf.x(6, -20),
    tf.y(6, -20),
    tf.x(6, 20),
    tf.y(6, 20),
    tf.x(-18, 22),
    tf.y(-18, 22),
    0.15,
    0.55,
    0.41,
    1.0,
  );
  // Золотой замковый гребень арки и нефритовый ромб
  batch.capsule(tf.x(8, -23), tf.y(8, -23), tf.x(8, 23), tf.y(8, 23), 3.4, 0.86, 0.68, 0.28, 1);
  batch.polygon(tf.x(-6, 0), tf.y(-6, 0), 7.2, 5.2, 4, frame.portalAngle, 0.96, 0.8, 0.34, 1);
}

/** Золотой храмовый череп-приёмник в конце трассы (тревожно светится и раскрывает пасть). */
function buildSkullShrine(batch: ShapeBatch, frame: JadeRenderFrame, time: number): void {
  const danger = Math.max(0, Math.min(1, frame.skullDanger));
  const pulse = 0.55 + 0.45 * Math.sin(time * (4.5 + danger * 9.0));
  // Череп смотрит навстречу цепочке (противоположно касательной трассы)
  const tf = makeTransform(frame.skullX, frame.skullY, frame.skullAngle + Math.PI);

  // Мягкая тень и тревожная волна вокруг приёмника
  batch.circle(frame.skullX + 3, frame.skullY + 4, 34, 0.04, 0.03, 0.02, 0.52, -1.6);
  if (danger > 0.04) {
    const waveR = 30 + ((time * 1.4) % 1) * 34;
    batch.circle(
      frame.skullX,
      frame.skullY,
      waveR,
      0.98,
      0.22,
      0.1,
      danger * 0.62 * (1 - ((time * 1.4) % 1)),
      0.78,
    );
    batch.circle(
      frame.skullX,
      frame.skullY,
      38 + danger * 12,
      0.95,
      0.24,
      0.08,
      danger * 0.44 * pulse,
      -2.0,
    );
  }

  // Тёмная бездна приёмника, куда втягиваются шары
  batch.circle(frame.skullX, frame.skullY, 24, 0.06, 0.04, 0.03, 0.98);
  batch.circle(frame.skullX, frame.skullY, 26, 0.72, 0.54, 0.2, 0.92, 0.82);

  // Резная золотая маска-череп (смещена чуть глубже конца трассы, пасть открывается на встречу шарам)
  const jawOpen = 3 + danger * 7;
  // Черепная коробка (тёмная бронзовая подложка + полированное золото)
  batch.polygon(
    tf.x(-6, 0),
    tf.y(-6, 0),
    25,
    23,
    8,
    frame.skullAngle + Math.PI,
    0.48,
    0.34,
    0.12,
    1,
  );
  batch.polygon(
    tf.x(-5, 0),
    tf.y(-5, 0),
    21.5,
    19.5,
    8,
    frame.skullAngle + Math.PI,
    0.86,
    0.67,
    0.25,
    1,
  );

  // Раздвигающиеся золотые челюсти / клыки со стороны трассы
  batch.quad(
    tf.x(6, -15 - jawOpen * 0.3),
    tf.y(6, -15 - jawOpen * 0.3),
    tf.x(20, -10 - jawOpen * 0.4),
    tf.y(20, -10 - jawOpen * 0.4),
    tf.x(17, -4 - jawOpen * 0.2),
    tf.y(17, -4 - jawOpen * 0.2),
    tf.x(5, -6),
    tf.y(5, -6),
    0.92,
    0.74,
    0.3,
    1,
  );
  batch.quad(
    tf.x(6, 15 + jawOpen * 0.3),
    tf.y(6, 15 + jawOpen * 0.3),
    tf.x(20, 10 + jawOpen * 0.4),
    tf.y(20, 10 + jawOpen * 0.4),
    tf.x(17, 4 + jawOpen * 0.2),
    tf.y(17, 4 + jawOpen * 0.2),
    tf.x(5, 6),
    tf.y(5, 6),
    0.92,
    0.74,
    0.3,
    1,
  );

  // Светящаяся пасть между челюстями
  const mouthR = 0.2 + danger * 0.78;
  const mouthG = 0.56 * (1 - danger) + 0.16 * danger;
  const mouthB = 0.42 * (1 - danger) + 0.06 * danger;
  batch.circle(
    tf.x(11, 0),
    tf.y(11, 0),
    7.5 + danger * 3,
    mouthR,
    mouthG,
    mouthB,
    0.85 * pulse,
    -1.6,
  );

  // Глазницы черепа (спокойный нефрит -> тревожный алый при опасности!)
  const eyeR = 0.16 * (1 - danger) + 1.0 * danger;
  const eyeG = 0.9 * (1 - danger) + 0.24 * danger;
  const eyeB = 0.62 * (1 - danger) + 0.1 * danger;
  for (const s of [-1, 1]) {
    const ex = tf.x(1, s * 8.5);
    const ey = tf.y(1, s * 8.5);
    batch.circle(ex, ey, 5.4, 0.14, 0.09, 0.04, 1);
    batch.circle(ex, ey, 3.6, eyeR, eyeG, eyeB, 0.96);
    batch.circle(ex, ey, 9.0, eyeR, eyeG, eyeB, (0.28 + danger * 0.52) * pulse, -1.8);
  }

  // Нефритовый камень во лбу черепа
  batch.polygon(
    tf.x(-11, 0),
    tf.y(-11, 0),
    6.2,
    4.4,
    4,
    frame.skullAngle + Math.PI,
    0.16,
    0.84,
    0.56,
    1,
  );
}

/** Прицельная золотая линия от пушки-идола до цели. */
function buildAimSight(batch: ShapeBatch, frame: JadeRenderFrame): void {
  const sh = frame.shooter;
  const dx = sh.aimEndX - sh.x;
  const dy = sh.aimEndY - sh.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 42) return;

  const ux = dx / dist;
  const uy = dy / dist;
  const [cr, cg, cb] = getOrbRgb(sh.currentColor);

  const startDist = 36;
  const step = 16;
  for (let d = startDist; d < dist - 8; d += step) {
    const frac = (d - startDist) / Math.max(dist - startDist, 1);
    const alpha = (1 - frac * 0.65) * 0.55;
    const rad = 2.6 - frac * 1.1;
    batch.circle(sh.x + ux * d, sh.y + uy * d, rad, 0.98, 0.88, 0.52, alpha);
  }

  // Тонкое кольцо прицела в точке попадания
  batch.circle(sh.aimEndX, sh.aimEndY, 7.5, cr, cg, cb, 0.62, 0.62);
  batch.circle(sh.aimEndX, sh.aimEndY, 2.6, 1.0, 0.95, 0.78, 0.85);
}

/** Пушка-идол с поворотом, отдачей и гнездом «следующего шара». */
function buildIdolCannon(batch: ShapeBatch, balls: BallBatch, frame: JadeRenderFrame): void {
  const sh = frame.shooter;
  const tf = makeTransform(sh.x, sh.y, sh.angle);
  const kick = sh.recoil * 7;

  // Мягкая тень постамента на каменном полу
  batch.circle(sh.x + 4, sh.y + 5, 42, 0.04, 0.03, 0.02, 0.48, -1.6);

  // Статичное резное каменное основание-постамент с золотым ободом
  batch.circle(sh.x, sh.y, 35, 0.24, 0.2, 0.14, 0.96);
  batch.circle(sh.x, sh.y, 34, 0.78, 0.62, 0.26, 0.92, 0.88);
  batch.circle(sh.x, sh.y, 28, 0.12, 0.34, 0.26, 0.96);

  // Поворачивающееся тело нефритового идола (змеино-лягушачья маска храма)
  const cx = tf.x(-kick * 0.45, 0);
  const cy = tf.y(-kick * 0.45, 0);
  // Тёмно-нефритовый силуэт корпуса
  batch.polygon(cx, cy, 30, 27, 8, sh.angle, 0.06, 0.28, 0.2, 1);
  // Резной светлый нефрит корпуса
  batch.polygon(cx, cy, 26, 23, 8, sh.angle, 0.14, 0.58, 0.43, 1);

  // Золотые скулы / наплечники по бокам дула
  for (const s of [-1, 1]) {
    batch.quad(
      tf.x(-4 - kick * 0.5, s * 17),
      tf.y(-4 - kick * 0.5, s * 17),
      tf.x(22 - kick, s * 19),
      tf.y(22 - kick, s * 19),
      tf.x(26 - kick, s * 11),
      tf.y(26 - kick, s * 11),
      tf.x(0 - kick * 0.5, s * 10),
      tf.y(0 - kick * 0.5, s * 10),
      0.84,
      0.66,
      0.26,
      1,
    );
    // Золотые глаза идола, смотрящие в сторону выстрела
    const ex = tf.x(7 - kick * 0.5, s * 13);
    const ey = tf.y(7 - kick * 0.5, s * 13);
    batch.circle(ex, ey, 4.8, 0.07, 0.16, 0.12, 1);
    batch.circle(ex, ey, 3.0, 1.0, 0.82, 0.28, 1);
  }

  // Тёмное гнездо пасти (под текущим шаром)
  batch.circle(tf.x(20 - kick, 0), tf.y(20 - kick, 0), 15.5, 0.07, 0.06, 0.04, 0.94);

  // Резное золотое гнездо «следующего шара» на короне идола (на затылке)
  const nextX = tf.x(-15 - kick * 0.3, 0);
  const nextY = tf.y(-15 - kick * 0.3, 0);
  batch.circle(nextX, nextY, 12.2, 0.84, 0.66, 0.26, 0.96);
  batch.circle(nextX, nextY, 9.8, 0.07, 0.06, 0.05, 0.96);

  // Текущий шар в пасти и следующий шар в гнезде короны (рисуются в BallBatch с полным 3D-глянцем!)
  balls.addBall(
    tf.x(21 - kick, 0),
    tf.y(21 - kick, 0),
    15,
    sh.currentColor,
    sh.currentSpecial,
    0,
    sh.angle,
    sh.recoil * 0.35,
  );
  balls.addBall(nextX, nextY, 9.2, sh.nextColor, ORB_SPECIAL_NONE, 0, sh.angle, 0);

  // Подсказка зоны Swap (для тач-управления или когда swapRadius выделен отдельно от центра)
  if (sh.swapRadius > 4 && (frame.isTouch || Math.hypot(sh.swapX - sh.x, sh.swapY - sh.y) > 20)) {
    const sx = sh.swapX;
    const sy = sh.swapY;
    const sr = sh.swapRadius;
    batch.circle(sx, sy, sr, 0.09, 0.24, 0.19, 0.72);
    batch.circle(sx, sy, sr, 0.88, 0.72, 0.32, 0.9, 0.84);
    // Символ двух стрелок обмена внутри кнопки
    batch.capsule(sx - 7, sy - 4, sx + 7, sy - 4, 1.8, 0.96, 0.86, 0.48, 0.95);
    batch.capsule(sx + 3, sy - 8, sx + 7, sy - 4, 1.8, 0.96, 0.86, 0.48, 0.95);
    batch.capsule(sx - 7, sy + 4, sx + 7, sy + 4, 1.8, 0.96, 0.86, 0.48, 0.95);
    batch.capsule(sx - 3, sy + 8, sx - 7, sy + 4, 1.8, 0.96, 0.86, 0.48, 0.95);
  }
}

/** Искры, шлейфы снарядов и расширяющиеся кольца комбо-взрывов. */
function buildFx(batch: ShapeBatch, frame: JadeRenderFrame): void {
  // Светящиеся кометные хвосты за летящими снарядами
  for (let i = 0; i < frame.shots.length; i++) {
    const s = frame.shots[i];
    const spd = Math.hypot(s.vx, s.vy);
    if (spd < 1) continue;
    const ux = s.vx / spd;
    const uy = s.vy / spd;
    const [cr, cg, cb] = getOrbRgb(s.color);
    for (let k = 1; k <= 4; k++) {
      const dist = k * 9;
      const alpha = (1 - k * 0.2) * 0.45;
      batch.circle(
        s.x - ux * dist,
        s.y - uy * dist,
        s.radius * (0.95 - k * 0.15),
        cr,
        cg,
        cb,
        alpha,
        -1.5,
      );
    }
  }

  // Взрывы, ударные кольца и радиальные искры (полностью детерминированные!)
  for (let i = 0; i < frame.bursts.length; i++) {
    const b = frame.bursts[i];
    const t = Math.max(0, Math.min(1, b.age));
    const inv = 1 - t;
    const isBomb = b.special === ORB_SPECIAL_BOMB;
    const [cr, cg, cb] = isBomb ? [1.0, 0.62, 0.18] : getOrbRgb(b.color);
    const comboBoost = Math.min(1.6, 1 + Math.max(0, b.combo - 1) * 0.18);
    const maxR = Math.max(24, b.radius) * comboBoost;

    // Яркая вспышка в центре
    if (t < 0.45) {
      const f = 1 - t / 0.45;
      batch.circle(b.x, b.y, maxR * (0.45 + t * 0.8), 1.0, 0.94, 0.72, f * 0.72, -1.8);
    }

    // Расширяющееся золотое + самоцветное кольцо комбо
    const ringR = maxR * (0.28 + t * 0.95);
    batch.circle(b.x, b.y, ringR, cr, cg, cb, inv * 0.92, 0.74 + t * 0.16);
    if (b.combo >= 2 || isBomb) {
      batch.circle(b.x, b.y, ringR * 0.78, 1.0, 0.86, 0.36, inv * 0.85, 0.82);
    }

    // Радиальные осколки-искры
    const sparkCount = isBomb ? 14 : Math.min(12, 6 + b.combo * 2);
    const baseAngle = ((b.x * 0.13 + b.y * 0.29 + b.color * 1.1) % 6.283) + 0.2;
    for (let k = 0; k < sparkCount; k++) {
      const ang = baseAngle + (k / sparkCount) * Math.PI * 2;
      const dist = maxR * (0.25 + t * (0.85 + (k % 3) * 0.18));
      const sx = b.x + Math.cos(ang) * dist;
      const sy = b.y + Math.sin(ang) * dist;
      const tail = Math.max(2, 10 * inv);
      const isGold = k % 2 === 0;
      batch.capsule(
        sx - Math.cos(ang) * tail,
        sy - Math.sin(ang) * tail,
        sx,
        sy,
        (isBomb ? 3.2 : 2.3) * (0.45 + 0.55 * inv),
        isGold ? 1.0 : cr,
        isGold ? 0.86 : cg,
        isGold ? 0.38 : cb,
        inv * 0.95,
      );
    }
  }
}

/**
 * Компактные векторные глифы (3×5 сетка отрезков) для чёткого WebGL2 HUD без внешних шрифтов.
 * Каждый отрезок задан четвёркой `[x0, y0, x1, y1]` в нормированных координатах [0..1] × [0..1].
 */
const GLYPH_SEGMENTS: Record<string, readonly (readonly [number, number, number, number])[]> = {
  '0': [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
  ],
  '1': [[0.65, 0, 0.65, 1]],
  '2': [
    [0, 0, 1, 0],
    [1, 0, 1, 0.5],
    [1, 0.5, 0, 0.5],
    [0, 0.5, 0, 1],
    [0, 1, 1, 1],
  ],
  '3': [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [0, 0.5, 1, 0.5],
    [0, 1, 1, 1],
  ],
  '4': [
    [0, 0, 0, 0.5],
    [0, 0.5, 1, 0.5],
    [1, 0, 1, 1],
  ],
  '5': [
    [1, 0, 0, 0],
    [0, 0, 0, 0.5],
    [0, 0.5, 1, 0.5],
    [1, 0.5, 1, 1],
    [1, 1, 0, 1],
  ],
  '6': [
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [1, 1, 1, 0.5],
    [1, 0.5, 0, 0.5],
  ],
  '7': [
    [0, 0, 1, 0],
    [1, 0, 0.55, 1],
  ],
  '8': [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
    [0, 0.5, 1, 0.5],
  ],
  '9': [
    [1, 0.5, 0, 0.5],
    [0, 0.5, 0, 0],
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
  ],
  '/': [[0.9, 0, 0.1, 1]],
  X: [
    [0.05, 0.1, 0.95, 0.95],
    [0.95, 0.1, 0.05, 0.95],
  ],
  L: [
    [0, 0, 0, 1],
    [0, 1, 0.95, 1],
  ],
  V: [
    [0, 0, 0.5, 1],
    [0.5, 1, 1, 0],
  ],
};

function drawText(
  batch: ShapeBatch,
  text: string,
  x: number,
  y: number,
  glyphW: number,
  glyphH: number,
  stroke: number,
  r: number,
  g: number,
  b: number,
  a: number,
): number {
  let cursor = x;
  const step = glyphW + stroke * 2.5;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') {
      cursor += glyphW * 0.7;
      continue;
    }
    const segs = GLYPH_SEGMENTS[ch];
    if (segs) {
      for (let k = 0; k < segs.length; k++) {
        const s = segs[k];
        batch.capsule(
          cursor + s[0] * glyphW,
          y + s[1] * glyphH,
          cursor + s[2] * glyphW,
          y + s[3] * glyphH,
          stroke,
          r,
          g,
          b,
          a,
        );
      }
    }
    cursor += step;
  }
  return cursor;
}

/** Компактный, чёткий храмовый HUD: уровень 1/12, полоска прогресса, счёт и комбо. */
function buildHud(batch: ShapeBatch, frame: JadeRenderFrame, time: number): void {
  const w = frame.width;

  // Верхняя центральная панель прогресса до победы
  const barW = 248;
  const barH = 12;
  const barX = (w - barW) * 0.5;
  const barY = 16;

  // Подложка-плашка
  batch.rect(barX - 10, barY - 6, barW + 20, barH + 12, 0.08, 0.14, 0.11, 0.78);
  batch.capsule(barX - 8, barY - 6, barX + barW + 8, barY - 6, 1.2, 0.84, 0.66, 0.28, 0.88);
  batch.capsule(
    barX - 8,
    barY + barH + 6,
    barX + barW + 8,
    barY + barH + 6,
    1.2,
    0.84,
    0.66,
    0.28,
    0.88,
  );

  // Желоб прогресс-бара
  batch.rect(barX, barY, barW, barH, 0.05, 0.07, 0.06, 0.94);
  const prog = Math.max(0, Math.min(1, frame.progress));
  if (prog > 0.004) {
    const fillW = barW * prog;
    batch.rect(barX, barY + 1, fillW, barH - 2, 0.16, 0.78, 0.52, 0.96);
    batch.rect(barX, barY + 1, fillW, 3.5, 0.62, 0.96, 0.72, 0.65);
    // Золотой бегунок прогресса
    batch.circle(barX + fillW, barY + barH * 0.5, 5.5, 0.98, 0.82, 0.32, 0.98);
  }
  // Ромбики по краям полоски
  batch.polygon(barX - 10, barY + barH * 0.5, 6, 6, 4, 0, 0.88, 0.7, 0.3, 0.96);
  batch.polygon(barX + barW + 10, barY + barH * 0.5, 6, 6, 4, 0, 0.88, 0.7, 0.3, 0.96);

  // Левая плашка: уровень `LV 1/12` + индикаторы Slow/Reverse
  const lvlText = `LV ${frame.levelIndex + 1}/${frame.levelCount}`;
  const leftW = Math.max(108, lvlText.length * 12.2 + 26);
  batch.rect(20, 10, leftW, 28, 0.08, 0.14, 0.11, 0.78);
  batch.capsule(22, 10, 18 + leftW, 10, 1.2, 0.84, 0.66, 0.28, 0.88);
  batch.capsule(22, 38, 18 + leftW, 38, 1.2, 0.84, 0.66, 0.28, 0.88);
  batch.polygon(31, 24, 5.5, 5.5, 4, 0, 0.18, 0.84, 0.56, 0.98);
  drawText(batch, lvlText, 43, 18, 7.6, 12, 1.45, 0.97, 0.87, 0.54, 0.98);

  // Активные полоски эффектов под плашкой уровня
  let effY = 44;
  if (frame.slowTimer > 0.01) {
    batch.rect(22, effY, 84, 5, 0.06, 0.1, 0.12, 0.82);
    batch.rect(22, effY, 84 * Math.min(1, frame.slowTimer), 5, 0.32, 0.9, 1.0, 0.96);
    effY += 8;
  }
  if (frame.reverseTimer > 0.01) {
    batch.rect(22, effY, 84, 5, 0.06, 0.12, 0.09, 0.82);
    batch.rect(22, effY, 84 * Math.min(1, frame.reverseTimer), 5, 0.24, 0.96, 0.58, 0.96);
  }

  // Правая плашка: счёт + бейдж комбо (x2+)
  const scoreStr = `${Math.max(0, Math.floor(frame.score))}`;
  const scoreW = Math.max(96, scoreStr.length * 12.4 + 28);
  const rightX = w - 20 - scoreW;
  batch.rect(rightX, 10, scoreW, 28, 0.08, 0.14, 0.11, 0.78);
  batch.capsule(rightX + 2, 10, w - 22, 10, 1.2, 0.84, 0.66, 0.28, 0.88);
  batch.capsule(rightX + 2, 38, w - 22, 38, 1.2, 0.84, 0.66, 0.28, 0.88);
  batch.circle(rightX + 12, 24, 4.5, 0.98, 0.78, 0.22, 0.98);
  drawText(batch, scoreStr, rightX + 24, 18, 8.0, 12, 1.5, 0.98, 0.95, 0.84, 0.98);

  if (frame.combo >= 2 && (frame.comboTimer > 0.01 || frame.combo >= 2)) {
    const comboStr = `X${frame.combo}`;
    const pulse = 0.88 + 0.12 * Math.sin(time * 12);
    const cw = comboStr.length * 13 + 22;
    const cx = rightX - cw - 10;
    batch.rect(cx, 10, cw, 28, 0.28, 0.14, 0.04, 0.88);
    batch.capsule(cx + 2, 10, cx + cw - 2, 10, 1.4, 1.0, 0.78, 0.26, 0.96);
    batch.capsule(cx + 2, 38, cx + cw - 2, 38, 1.4, 1.0, 0.78, 0.26, 0.96);
    drawText(batch, comboStr, cx + 11, 17, 8.6 * pulse, 13 * pulse, 1.65, 1.0, 0.88, 0.34, 1);
  }

  // Тонкая золотая/алая рамка исхода (текст победы/поражения выводит DOM-оверлей cartridge-core)
  if (frame.outcome === JADE_LEVEL_WON || frame.outcome === JADE_ALL_WON) {
    batch.rect(0, 0, w, 4, 0.98, 0.84, 0.32, 0.85);
    batch.rect(0, frame.height - 4, w, 4, 0.98, 0.84, 0.32, 0.85);
  } else if (frame.outcome === JADE_LOST) {
    batch.rect(0, 0, w, 4, 0.92, 0.22, 0.14, 0.85);
    batch.rect(0, frame.height - 4, w, 4, 0.92, 0.22, 0.14, 0.85);
  }
}

/** Наполняет батчи под-слоя (портал, череп, прицел, идол), 3D-шаров и верхнего слоя (эффекты + HUD). */
export function buildJadeFrameBatches(
  underShapes: ShapeBatch,
  balls: BallBatch,
  overShapes: ShapeBatch,
  frame: JadeRenderFrame,
): void {
  underShapes.clear();
  balls.clear();
  overShapes.clear();

  const time = (frame.tick + frame.alpha) / 60;

  // Слой под шарами: портал, золотой череп-приёмник, прицельная линия, корпус идола
  buildPortal(underShapes, frame);
  buildSkullShrine(underShapes, frame, time);
  buildAimSight(underShapes, frame);
  buildIdolCannon(underShapes, balls, frame);

  // Все шары цепочки (от хвоста к голове или в порядке массива) + летящие снаряды
  for (let i = 0; i < frame.orbs.length; i++) {
    const o = frame.orbs[i];
    balls.addBall(o.x, o.y, o.radius, o.color, o.special, o.rollPhase, o.angle, o.insertFlash);
  }
  for (let i = 0; i < frame.shots.length; i++) {
    const s = frame.shots[i];
    const ang = Math.atan2(s.vy, s.vx);
    balls.addBall(s.x, s.y, s.radius, s.color, s.special, time * 14, ang, 0.12);
  }

  // Верхний слой: хвосты снарядов, кольца/искры комбо-взрывов и компактный HUD
  buildFx(overShapes, frame);
  buildHud(overShapes, frame, time);
}
