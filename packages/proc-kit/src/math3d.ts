/**
 * Минималистичная tree-shakeable 3D-математика для WebGL2 (column-major).
 * Все вычислительные функции принимают `out` первым аргументом (zero-alloc, aliasing-safe).
 */

export type Vec3 = Float32Array;
export type Mat3 = Float32Array;
export type Mat4 = Float32Array;
export type Quat = Float32Array;
export type ReadonlyVec3 = ArrayLike<number>;
export type ReadonlyMat4 = ArrayLike<number>;
export type ReadonlyQuat = ArrayLike<number>;

const EPS = 1e-12;
const TMP_Q = /*#__PURE__*/ new Float32Array(4);
const TMP_M = /*#__PURE__*/ new Float32Array(16);
const TMP_M2 = /*#__PURE__*/ new Float32Array(16);
const TMP_X = /*#__PURE__*/ new Float32Array(3);
const TMP_Y = /*#__PURE__*/ new Float32Array(3);
const TMP_Z = /*#__PURE__*/ new Float32Array(3);

// ---------------------------------------------------------------------------
// Vec3
// ---------------------------------------------------------------------------

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return vec3Set(new Float32Array(3), x, y, z);
}

export function vec3Set(out: Vec3, x: number, y: number, z: number): Vec3 {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

export function vec3Copy(out: Vec3, a: ReadonlyVec3): Vec3 {
  return vec3Set(out, a[0], a[1], a[2]);
}

export function vec3Add(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  return vec3Set(out, a[0] + b[0], a[1] + b[1], a[2] + b[2]);
}

export function vec3Sub(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  return vec3Set(out, a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function vec3Scale(out: Vec3, a: ReadonlyVec3, s: number): Vec3 {
  return vec3Set(out, a[0] * s, a[1] * s, a[2] * s);
}

export function vec3ScaleAndAdd(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3, s: number): Vec3 {
  return vec3Set(out, a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s);
}

export function vec3Dot(a: ReadonlyVec3, b: ReadonlyVec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vec3Cross(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  const ax = a[0],
    ay = a[1],
    az = a[2],
    bx = b[0],
    by = b[1],
    bz = b[2];
  return vec3Set(out, ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
}

export function vec3LenSq(a: ReadonlyVec3): number {
  return vec3Dot(a, a);
}

export function vec3Len(a: ReadonlyVec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vec3Dist(a: ReadonlyVec3, b: ReadonlyVec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function vec3Normalize(out: Vec3, a: ReadonlyVec3): Vec3 {
  const len = vec3Len(a);
  return len > EPS ? vec3Scale(out, a, 1 / len) : vec3Set(out, 0, 0, 0);
}

export function vec3Lerp(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3, t: number): Vec3 {
  return vec3Set(out, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

/** Преобразует точку `v` матрицей `m` с перспективным делением на `w`. */
export function vec3TransformMat4(out: Vec3, v: ReadonlyVec3, m: ReadonlyMat4): Vec3 {
  const x = v[0],
    y = v[1],
    z = v[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
  return vec3Set(
    out,
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
  );
}

/** Преобразует вектор направления `v` верхней 3×3 частью матрицы `m` (без переноса). */
export function vec3TransformDirection(out: Vec3, v: ReadonlyVec3, m: ReadonlyMat4): Vec3 {
  const x = v[0],
    y = v[1],
    z = v[2];
  return vec3Set(
    out,
    m[0] * x + m[4] * y + m[8] * z,
    m[1] * x + m[5] * y + m[9] * z,
    m[2] * x + m[6] * y + m[10] * z,
  );
}

// ---------------------------------------------------------------------------
// Mat3 & Mat4 (column-major для WebGL2)
// ---------------------------------------------------------------------------

export function mat3(): Mat3 {
  const out = new Float32Array(9);
  out[0] = out[4] = out[8] = 1;
  return out;
}

export function mat4(): Mat4 {
  return mat4Identity(new Float32Array(16));
}

export function mat4Identity(out: Mat4): Mat4 {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

export function mat4Copy(out: Mat4, a: ReadonlyMat4): Mat4 {
  for (let i = 0; i < 16; i++) out[i] = a[i];
  return out;
}

export function mat4Multiply(out: Mat4, a: ReadonlyMat4, b: ReadonlyMat4): Mat4 {
  mat4Copy(TMP_M2, a);
  for (let c = 0; c < 16; c += 4) {
    const b0 = b[c],
      b1 = b[c + 1],
      b2 = b[c + 2],
      b3 = b[c + 3];
    for (let r = 0; r < 4; r++) {
      out[c + r] = b0 * TMP_M2[r] + b1 * TMP_M2[4 + r] + b2 * TMP_M2[8 + r] + b3 * TMP_M2[12 + r];
    }
  }
  return out;
}

/** Правосторонняя матрица перспективы WebGL2 (NDC z ∈ [-1, 1]). */
export function mat4Perspective(
  out: Mat4,
  fovy: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 {
  const f = 1 / Math.tan(fovy * 0.5);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

/** Правосторонняя ортографическая матрица WebGL2 (NDC z ∈ [-1, 1], для shadow map). */
export function mat4Ortho(
  out: Mat4,
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number,
): Mat4 {
  const lr = 1 / (left - right);
  const bt = 1 / (bottom - top);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = -2 * lr;
  out[5] = -2 * bt;
  out[10] = 2 * nf;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = (far + near) * nf;
  out[15] = 1;
  return out;
}

/** Правосторонняя видовая матрица камеры (`eye` смотрит на `target`). */
export function mat4LookAt(
  out: Mat4,
  eye: ReadonlyVec3,
  target: ReadonlyVec3,
  up: ReadonlyVec3,
): Mat4 {
  vec3Sub(TMP_Z, eye, target);
  if (vec3Len(TMP_Z) <= EPS) return mat4Identity(out);
  vec3Normalize(TMP_Z, TMP_Z);
  vec3Normalize(TMP_X, vec3Cross(TMP_X, up, TMP_Z));
  vec3Cross(TMP_Y, TMP_Z, TMP_X);

  for (let i = 0; i < 3; i++) {
    out[i * 4] = TMP_X[i];
    out[i * 4 + 1] = TMP_Y[i];
    out[i * 4 + 2] = TMP_Z[i];
    out[i * 4 + 3] = 0;
  }
  out[12] = -vec3Dot(TMP_X, eye);
  out[13] = -vec3Dot(TMP_Y, eye);
  out[14] = -vec3Dot(TMP_Z, eye);
  out[15] = 1;
  return out;
}

export function mat4Translate(out: Mat4, a: ReadonlyMat4, v: ReadonlyVec3): Mat4 {
  const x = v[0],
    y = v[1],
    z = v[2];
  if (out !== a) for (let i = 0; i < 12; i++) out[i] = a[i];
  for (let i = 0; i < 4; i++) out[12 + i] = a[i] * x + a[4 + i] * y + a[8 + i] * z + a[12 + i];
  return out;
}

export function mat4Scale(out: Mat4, a: ReadonlyMat4, v: ReadonlyVec3): Mat4 {
  const x = v[0],
    y = v[1],
    z = v[2];
  for (let i = 0; i < 4; i++) {
    out[i] = a[i] * x;
    out[i + 4] = a[i + 4] * y;
    out[i + 8] = a[i + 8] * z;
    out[i + 12] = a[i + 12];
  }
  return out;
}

function rotCols(out: Mat4, a: ReadonlyMat4, cA: number, cB: number, rad: number): Mat4 {
  const s = Math.sin(rad),
    c = Math.cos(rad);
  if (out !== a) mat4Copy(out, a);
  for (let i = 0; i < 4; i++) {
    const u = a[i + cA],
      v = a[i + cB];
    out[i + cA] = u * c + v * s;
    out[i + cB] = v * c - u * s;
  }
  return out;
}

export function mat4RotateX(out: Mat4, a: ReadonlyMat4, rad: number): Mat4 {
  return rotCols(out, a, 4, 8, rad);
}

export function mat4RotateY(out: Mat4, a: ReadonlyMat4, rad: number): Mat4 {
  return rotCols(out, a, 8, 0, rad);
}

export function mat4RotateZ(out: Mat4, a: ReadonlyMat4, rad: number): Mat4 {
  return rotCols(out, a, 0, 4, rad);
}

export function mat4Rotate(out: Mat4, a: ReadonlyMat4, rad: number, axis: ReadonlyVec3): Mat4 {
  return mat4Multiply(out, a, quatToMat4(TMP_M, quatFromAxisAngle(TMP_Q, axis, rad)));
}

/** Собирает матрицу модели `T * R * S` из позиции, кватерниона и масштаба. */
export function mat4FromTRS(
  out: Mat4,
  pos: ReadonlyVec3,
  rot: ReadonlyQuat,
  scale: ReadonlyVec3,
): Mat4 {
  mat4Scale(out, quatToMat4(out, rot), scale);
  out[12] = pos[0];
  out[13] = pos[1];
  out[14] = pos[2];
  return out;
}

/** Обратная матрица 4×4 методом Гаусса-Жордана с выбором главного элемента (`null` при вырождении). */
export function mat4Invert(out: Mat4, a: ReadonlyMat4): Mat4 | null {
  mat4Copy(TMP_M2, a);
  mat4Identity(TMP_M);
  for (let col = 0; col < 4; col++) {
    let pivot = col;
    let best = Math.abs(TMP_M2[col * 4 + col]);
    for (let r = col + 1; r < 4; r++) {
      const v = Math.abs(TMP_M2[col * 4 + r]);
      if (v > best) {
        best = v;
        pivot = r;
      }
    }
    if (best <= EPS) return null;
    if (pivot !== col) {
      for (let c = 0; c < 16; c += 4) {
        const t1 = TMP_M2[c + col];
        TMP_M2[c + col] = TMP_M2[c + pivot];
        TMP_M2[c + pivot] = t1;
        const t2 = TMP_M[c + col];
        TMP_M[c + col] = TMP_M[c + pivot];
        TMP_M[c + pivot] = t2;
      }
    }
    const inv = 1 / TMP_M2[col * 4 + col];
    for (let c = 0; c < 16; c += 4) {
      TMP_M2[c + col] *= inv;
      TMP_M[c + col] *= inv;
    }
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const f = TMP_M2[col * 4 + r];
      if (!f) continue;
      for (let c = 0; c < 16; c += 4) {
        TMP_M2[c + r] -= f * TMP_M2[c + col];
        TMP_M[c + r] -= f * TMP_M[c + col];
      }
    }
  }
  return mat4Copy(out, TMP_M);
}

/** Матрица нормалей 3×3: `(M3^-1)^T`, column-major для `gl.uniformMatrix3fv`. */
export function mat4NormalMatrix(out: Mat3, a: ReadonlyMat4): Mat3 | null {
  vec3Set(TMP_X, a[0], a[1], a[2]);
  vec3Set(TMP_Y, a[4], a[5], a[6]);
  vec3Set(TMP_Z, a[8], a[9], a[10]);

  vec3Cross(TMP_Q, TMP_Y, TMP_Z);
  const det = vec3Dot(TMP_X, TMP_Q);
  if (Math.abs(det) <= EPS) return null;
  const inv = 1 / det;

  for (let i = 0; i < 3; i++) out[i] = TMP_Q[i] * inv;
  vec3Cross(TMP_Q, TMP_Z, TMP_X);
  for (let i = 0; i < 3; i++) out[i + 3] = TMP_Q[i] * inv;
  vec3Cross(TMP_Q, TMP_X, TMP_Y);
  for (let i = 0; i < 3; i++) out[i + 6] = TMP_Q[i] * inv;
  return out;
}

// ---------------------------------------------------------------------------
// Quat ([x, y, z, w])
// ---------------------------------------------------------------------------

function qSet(out: Quat, x: number, y: number, z: number, w: number): Quat {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  out[3] = w;
  return out;
}

export function quat(x = 0, y = 0, z = 0, w = 1): Quat {
  return qSet(new Float32Array(4), x, y, z, w);
}

export function quatIdentity(out: Quat): Quat {
  return qSet(out, 0, 0, 0, 1);
}

export function quatCopy(out: Quat, a: ReadonlyQuat): Quat {
  return qSet(out, a[0], a[1], a[2], a[3]);
}

export function quatNormalize(out: Quat, a: ReadonlyQuat): Quat {
  const len = Math.hypot(a[0], a[1], a[2], a[3]);
  if (len <= EPS) return quatIdentity(out);
  const inv = 1 / len;
  return qSet(out, a[0] * inv, a[1] * inv, a[2] * inv, a[3] * inv);
}

export function quatConjugate(out: Quat, a: ReadonlyQuat): Quat {
  return qSet(out, -a[0], -a[1], -a[2], a[3]);
}

export function quatFromAxisAngle(out: Quat, axis: ReadonlyVec3, rad: number): Quat {
  const len = vec3Len(axis);
  if (len <= EPS) return quatIdentity(out);
  const s = Math.sin(rad * 0.5) / len;
  return qSet(out, axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(rad * 0.5));
}

/**
 * Создаёт кватернион из углов Эйлера в радианах (extrinsic X-Y-Z / intrinsic Z-Y-X: `Rz * Ry * Rx`).
 */
export function quatFromEuler(out: Quat, x: number, y: number, z: number): Quat {
  const sx = Math.sin(x * 0.5),
    cx = Math.cos(x * 0.5),
    sy = Math.sin(y * 0.5),
    cy = Math.cos(y * 0.5),
    sz = Math.sin(z * 0.5),
    cz = Math.cos(z * 0.5);
  return qSet(
    out,
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  );
}

export function quatMultiply(out: Quat, a: ReadonlyQuat, b: ReadonlyQuat): Quat {
  const ax = a[0],
    ay = a[1],
    az = a[2],
    aw = a[3],
    bx = b[0],
    by = b[1],
    bz = b[2],
    bw = b[3];
  return qSet(
    out,
    ax * bw + aw * bx + ay * bz - az * by,
    ay * bw + aw * by + az * bx - ax * bz,
    az * bw + aw * bz + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz,
  );
}

/** Сферическая линейная интерполяция по кратчайшей дуге. */
export function quatSlerp(out: Quat, a: ReadonlyQuat, b: ReadonlyQuat, t: number): Quat {
  const ax = a[0],
    ay = a[1],
    az = a[2],
    aw = a[3];
  let bx = b[0],
    by = b[1],
    bz = b[2],
    bw = b[3];

  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  let s0 = 1 - t,
    s1 = t;
  if (1 - cos > 1e-4) {
    const omega = Math.acos(cos > 1 ? 1 : cos);
    const invSin = 1 / Math.sin(omega);
    s0 = Math.sin((1 - t) * omega) * invSin;
    s1 = Math.sin(t * omega) * invSin;
  }
  return quatNormalize(
    out,
    qSet(out, s0 * ax + s1 * bx, s0 * ay + s1 * by, s0 * az + s1 * bz, s0 * aw + s1 * bw),
  );
}

export function quatToMat4(out: Mat4, q: ReadonlyQuat): Mat4 {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3],
    x2 = x + x,
    y2 = y + y,
    z2 = z + z,
    xx = x * x2,
    xy = x * y2,
    xz = x * z2,
    yy = y * y2,
    yz = y * z2,
    zz = z * z2,
    wx = w * x2,
    wy = w * y2,
    wz = w * z2;

  out[0] = 1 - (yy + zz);
  out[1] = xy + wz;
  out[2] = xz - wy;
  out[3] = 0;
  out[4] = xy - wz;
  out[5] = 1 - (xx + zz);
  out[6] = yz + wx;
  out[7] = 0;
  out[8] = xz + wy;
  out[9] = yz - wx;
  out[10] = 1 - (xx + yy);
  out[11] = out[12] = out[13] = out[14] = 0;
  out[15] = 1;
  return out;
}

export function quatRotateVec3(out: Vec3, q: ReadonlyQuat, v: ReadonlyVec3): Vec3 {
  vec3Scale(TMP_X, vec3Cross(TMP_X, q, v), 2);
  vec3Cross(TMP_Y, q, TMP_X);
  return vec3Set(
    out,
    v[0] + q[3] * TMP_X[0] + TMP_Y[0],
    v[1] + q[3] * TMP_X[1] + TMP_Y[1],
    v[2] + q[3] * TMP_X[2] + TMP_Y[2],
  );
}
