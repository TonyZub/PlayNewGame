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
const { sin, cos, abs, hypot } = Math;
const f32 = (n: number): Float32Array => new Float32Array(n);

const TMP_Q = /*#__PURE__*/ f32(4);
const TMP_M = /*#__PURE__*/ f32(16);
const TMP_AUG = /*#__PURE__*/ f32(32);
const TMP_X = /*#__PURE__*/ f32(3);
const TMP_Y = /*#__PURE__*/ f32(3);
const TMP_Z = /*#__PURE__*/ f32(3);
const AX: readonly ReadonlyVec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

// ---------------------------------------------------------------------------
// Vec3
// ---------------------------------------------------------------------------

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return vec3Set(f32(3), x, y, z);
}

export function vec3Set(out: Vec3, x: number, y: number, z: number): Vec3 {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

export function vec3Copy(out: Vec3, a: ReadonlyVec3): Vec3 {
  return vec3Scale(out, a, 1);
}

export function vec3Add(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  return vec3ScaleAndAdd(out, a, b, 1);
}

export function vec3Sub(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  return vec3ScaleAndAdd(out, a, b, -1);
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
  return hypot(a[0], a[1], a[2]);
}

export function vec3Dist(a: ReadonlyVec3, b: ReadonlyVec3): number {
  return vec3Len(vec3Sub(TMP_X, a, b));
}

export function vec3Normalize(out: Vec3, a: ReadonlyVec3): Vec3 {
  const len = vec3Len(a);
  return len > EPS ? vec3Scale(out, a, 1 / len) : vec3Set(out, 0, 0, 0);
}

export function vec3Lerp(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3, t: number): Vec3 {
  return vec3ScaleAndAdd(out, a, vec3Sub(TMP_X, b, a), t);
}

function xformVec3(out: Vec3, v: ReadonlyVec3, m: ReadonlyMat4, w: number): Vec3 {
  const x = v[0],
    y = v[1],
    z = v[2],
    d = w ? m[3] * x + m[7] * y + m[11] * z + m[15] || 1 : 1;
  for (let i = 0; i < 3; i++) {
    out[i] = (m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12] * w) / d;
  }
  return out;
}

export function vec3TransformMat4(out: Vec3, v: ReadonlyVec3, m: ReadonlyMat4): Vec3 {
  return xformVec3(out, v, m, 1);
}

export function vec3TransformDirection(out: Vec3, v: ReadonlyVec3, m: ReadonlyMat4): Vec3 {
  return xformVec3(out, v, m, 0);
}

// ---------------------------------------------------------------------------
// Mat3 & Mat4 (column-major для WebGL2)
// ---------------------------------------------------------------------------

export function mat3(): Mat3 {
  const out = f32(9);
  out[0] = out[4] = out[8] = 1;
  return out;
}

export function mat4(): Mat4 {
  return mat4Identity(f32(16));
}

export function mat4Identity(out: Mat4): Mat4 {
  out.fill(0);
  for (let i = 0; i < 16; i += 5) out[i] = 1;
  return out;
}

export function mat4Copy(out: Mat4, a: ReadonlyMat4): Mat4 {
  out.set(a);
  return out;
}

export function mat4Multiply(out: Mat4, a: ReadonlyMat4, b: ReadonlyMat4): Mat4 {
  TMP_AUG.set(a, 0);
  for (let c = 0; c < 16; c += 4) {
    const b0 = b[c],
      b1 = b[c + 1],
      b2 = b[c + 2],
      b3 = b[c + 3];
    for (let r = 0; r < 4; r++) {
      out[c + r] =
        b0 * TMP_AUG[r] + b1 * TMP_AUG[4 + r] + b2 * TMP_AUG[8 + r] + b3 * TMP_AUG[12 + r];
    }
  }
  return out;
}

export function mat4Perspective(
  out: Mat4,
  fovy: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 {
  const f = 1 / Math.tan(fovy * 0.5),
    nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

export function mat4Ortho(
  out: Mat4,
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number,
): Mat4 {
  const lr = 1 / (left - right),
    bt = 1 / (bottom - top),
    nf = 1 / (near - far);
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

export function mat4LookAt(
  out: Mat4,
  eye: ReadonlyVec3,
  target: ReadonlyVec3,
  up: ReadonlyVec3,
): Mat4 {
  mat4Identity(out);
  vec3Sub(TMP_Z, eye, target);
  if (vec3Len(TMP_Z) <= EPS) return out;
  vec3Normalize(TMP_Z, TMP_Z);
  vec3Normalize(TMP_X, vec3Cross(TMP_X, up, TMP_Z));
  vec3Cross(TMP_Y, TMP_Z, TMP_X);
  [TMP_X, TMP_Y, TMP_Z].forEach((v, r) => {
    for (let c = 0; c < 3; c++) out[c * 4 + r] = v[c];
    out[12 + r] = -vec3Dot(v, eye);
  });
  return out;
}

export function mat4Translate(out: Mat4, a: ReadonlyMat4, v: ReadonlyVec3): Mat4 {
  mat4Identity(TMP_M).set(v, 12);
  return mat4Multiply(out, a, TMP_M);
}

export function mat4Scale(out: Mat4, a: ReadonlyMat4, v: ReadonlyVec3): Mat4 {
  mat4Identity(TMP_M);
  for (let i = 0; i < 3; i++) TMP_M[i * 5] = v[i];
  return mat4Multiply(out, a, TMP_M);
}

export function mat4RotateX(out: Mat4, a: ReadonlyMat4, rad: number): Mat4 {
  return mat4Rotate(out, a, rad, AX[0]);
}

export function mat4RotateY(out: Mat4, a: ReadonlyMat4, rad: number): Mat4 {
  return mat4Rotate(out, a, rad, AX[1]);
}

export function mat4RotateZ(out: Mat4, a: ReadonlyMat4, rad: number): Mat4 {
  return mat4Rotate(out, a, rad, AX[2]);
}

export function mat4Rotate(out: Mat4, a: ReadonlyMat4, rad: number, axis: ReadonlyVec3): Mat4 {
  return mat4Multiply(out, a, quatToMat4(TMP_M, quatFromAxisAngle(TMP_Q, axis, rad)));
}

export function mat4FromTRS(
  out: Mat4,
  pos: ReadonlyVec3,
  rot: ReadonlyQuat,
  scale: ReadonlyVec3,
): Mat4 {
  mat4Scale(out, quatToMat4(out, rot), scale);
  out.set(pos, 12);
  return out;
}

export function mat4Invert(out: Mat4, a: ReadonlyMat4): Mat4 | null {
  TMP_AUG.fill(0);
  TMP_AUG.set(a, 0);
  for (let i = 0; i < 4; i++) TMP_AUG[16 + i * 5] = 1;
  for (let col = 0; col < 4; col++) {
    let piv = col,
      best = abs(TMP_AUG[col * 5]);
    for (let r = col + 1; r < 4; r++) {
      const v = abs(TMP_AUG[col * 4 + r]);
      if (v > best) {
        best = v;
        piv = r;
      }
    }
    if (best <= EPS) return null;
    for (let c = 0; c < 32; c += 4) {
      const t = TMP_AUG[c + col];
      TMP_AUG[c + col] = TMP_AUG[c + piv];
      TMP_AUG[c + piv] = t;
    }
    const inv = 1 / TMP_AUG[col * 5];
    for (let c = 0; c < 32; c += 4) TMP_AUG[c + col] *= inv;
    for (let r = 0; r < 4; r++) {
      const f = r === col ? 0 : TMP_AUG[col * 4 + r];
      if (f) for (let c = 0; c < 32; c += 4) TMP_AUG[c + r] -= f * TMP_AUG[c + col];
    }
  }
  out.set(TMP_AUG.subarray(16));
  return out;
}

export function mat4NormalMatrix(out: Mat3, a: ReadonlyMat4): Mat3 | null {
  mat4Identity(TMP_M);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) TMP_M[c * 4 + r] = a[c * 4 + r];
  if (!mat4Invert(TMP_M, TMP_M)) return null;
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[c * 3 + r] = TMP_M[r * 4 + c];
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
  return qSet(f32(4), x, y, z, w);
}

export function quatIdentity(out: Quat): Quat {
  return qSet(out, 0, 0, 0, 1);
}

export function quatCopy(out: Quat, a: ReadonlyQuat): Quat {
  out.set(a);
  return out;
}

export function quatNormalize(out: Quat, a: ReadonlyQuat): Quat {
  const len = hypot(a[0], a[1], a[2], a[3]);
  if (len <= EPS) return quatIdentity(out);
  for (let i = 0; i < 4; i++) out[i] = a[i] / len;
  return out;
}

export function quatConjugate(out: Quat, a: ReadonlyQuat): Quat {
  vec3Scale(out, a, -1);
  out[3] = a[3];
  return out;
}

export function quatFromAxisAngle(out: Quat, axis: ReadonlyVec3, rad: number): Quat {
  const len = vec3Len(axis);
  if (len <= EPS) return quatIdentity(out);
  vec3Scale(out, axis, sin(rad * 0.5) / len);
  out[3] = cos(rad * 0.5);
  return out;
}

export function quatFromEuler(out: Quat, x: number, y: number, z: number): Quat {
  quatFromAxisAngle(out, AX[2], z);
  quatMultiply(out, out, quatFromAxisAngle(TMP_Q, AX[1], y));
  return quatMultiply(out, out, quatFromAxisAngle(TMP_Q, AX[0], x));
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

export function quatSlerp(out: Quat, a: ReadonlyQuat, b: ReadonlyQuat, t: number): Quat {
  let d = 0;
  for (let i = 0; i < 4; i++) d += a[i] * b[i];
  const sign = d < 0 ? -1 : 1;
  d *= sign;
  let s0 = 1 - t,
    s1 = t;
  if (1 - d > 1e-4) {
    const om = Math.acos(d > 1 ? 1 : d),
      is = 1 / sin(om);
    s0 = sin((1 - t) * om) * is;
    s1 = sin(t * om) * is;
  }
  s1 *= sign;
  for (let i = 0; i < 4; i++) out[i] = s0 * a[i] + s1 * b[i];
  return quatNormalize(out, out);
}

export function quatToMat4(out: Mat4, q: ReadonlyQuat): Mat4 {
  mat4Identity(out);
  for (let i = 0; i < 3; i++) out.set(quatRotateVec3(TMP_Z, q, AX[i]), i * 4);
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
