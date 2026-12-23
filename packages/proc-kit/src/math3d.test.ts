import { describe, expect, it } from 'vitest';
import {
  mat3,
  mat4,
  mat4Copy,
  mat4FromTRS,
  mat4Identity,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4NormalMatrix,
  mat4Ortho,
  mat4Perspective,
  mat4Rotate,
  mat4RotateX,
  mat4RotateY,
  mat4RotateZ,
  mat4Scale,
  mat4Translate,
  quat,
  quatConjugate,
  quatCopy,
  quatFromAxisAngle,
  quatFromEuler,
  quatIdentity,
  quatMultiply,
  quatNormalize,
  quatRotateVec3,
  quatSlerp,
  quatToMat4,
  vec3,
  vec3Add,
  vec3Copy,
  vec3Cross,
  vec3Dist,
  vec3Dot,
  vec3Len,
  vec3LenSq,
  vec3Lerp,
  vec3Normalize,
  vec3Scale,
  vec3ScaleAndAdd,
  vec3Set,
  vec3Sub,
  vec3TransformDirection,
  vec3TransformMat4,
} from './math3d';

function expectArrayClose(
  actual: ArrayLike<number>,
  expected: ArrayLike<number>,
  eps = 1e-5,
): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(eps);
  }
}

describe('math3d — Vec3', () => {
  it('supports basic arithmetic, dot/cross, normalization, lerp, and aliasing', () => {
    const a = vec3(1, 2, 3);
    const b = vec3(4, -5, 6);
    const out = vec3();

    expectArrayClose(vec3Add(out, a, b), [5, -3, 9]);
    expectArrayClose(vec3Sub(out, a, b), [-3, 7, -3]);
    expectArrayClose(vec3Scale(out, a, 2), [2, 4, 6]);
    expectArrayClose(vec3ScaleAndAdd(out, a, b, 0.5), [3, -0.5, 6]);
    expect(vec3Dot(a, b)).toBe(12);
    expect(vec3LenSq(a)).toBe(14);
    expect(vec3Len(vec3(3, 4, 0))).toBeCloseTo(5, 6);
    expect(vec3Dist(vec3(1, 2, 3), vec3(4, 6, 3))).toBeCloseTo(5, 6);

    // Cross product & right-handed basis
    const x = vec3(1, 0, 0);
    const y = vec3(0, 1, 0);
    const z = vec3Cross(vec3(), x, y);
    expectArrayClose(z, [0, 0, 1]);
    // Aliasing-safe cross
    const alias = vec3(1, 0, 0);
    expectArrayClose(vec3Cross(alias, alias, y), [0, 0, 1]);

    // Normalize + zero vector safety
    expectArrayClose(vec3Normalize(out, vec3(0, 3, 4)), [0, 0.6, 0.8]);
    expectArrayClose(vec3Normalize(out, vec3(0, 0, 0)), [0, 0, 0]);

    // Set, copy, lerp
    vec3Set(out, 10, 20, 30);
    expectArrayClose(vec3Copy(vec3(), out), [10, 20, 30]);
    expectArrayClose(vec3Lerp(out, [0, 2, 4], [10, 12, 14], 0.25), [2.5, 4.5, 6.5]);
  });
});

describe('math3d — Mat4', () => {
  it('preserves identity, multiplication associativity, and aliasing safety', () => {
    const id = mat4();
    const t = mat4Translate(mat4(), id, [2, -3, 5]);
    const r = mat4RotateY(mat4(), id, Math.PI / 3);
    const s = mat4Scale(mat4(), id, [2, 3, 4]);

    // (t * r) * s === t * (r * s)
    const lhs = mat4Multiply(mat4(), mat4Multiply(mat4(), t, r), s);
    const rhs = mat4Multiply(mat4(), t, mat4Multiply(mat4(), r, s));
    expectArrayClose(lhs, rhs);

    // Aliasing: out === a and out === b
    const aliasA = mat4Copy(mat4(), t);
    mat4Multiply(aliasA, aliasA, r);
    const aliasB = mat4Copy(mat4(), r);
    mat4Multiply(aliasB, t, aliasB);
    expectArrayClose(aliasA, aliasB);

    // Identity reset
    expectArrayClose(mat4Identity(aliasA), id);
  });

  it('inverts general affine & projective matrices and returns null for singular matrices', () => {
    const q = quatFromEuler(quat(), 0.4, -0.7, 1.1);
    const m = mat4FromTRS(mat4(), [3, -2, 7], q, [1.5, 2.5, 0.75]);
    const inv = mat4Invert(mat4(), m);
    expect(inv).not.toBeNull();
    if (!inv) return;

    const prod = mat4Multiply(mat4(), m, inv);
    expectArrayClose(prod, mat4(), 1e-5);

    // Aliasing-safe invert
    const inPlace = mat4Copy(mat4(), m);
    expect(mat4Invert(inPlace, inPlace)).not.toBeNull();
    expectArrayClose(inPlace, inv, 1e-5);

    // Point transform round-trip
    const p = vec3(4, -1, 2.5);
    const tp = vec3TransformMat4(vec3(), p, m);
    const back = vec3TransformMat4(vec3(), tp, inv);
    expectArrayClose(back, p, 1e-4);

    // Singular matrix
    const singular = new Float32Array(16);
    expect(mat4Invert(mat4(), singular)).toBeNull();
  });

  it('computes accurate normalMatrix for non-uniform scale + rotation', () => {
    const q = quatFromAxisAngle(quat(), [1, 2, -1], 0.9);
    const m = mat4FromTRS(mat4(), [5, 1, -3], q, [2, 0.5, 3]);
    const nm = mat4NormalMatrix(mat3(), m);
    expect(nm).not.toBeNull();
    if (!nm) return;

    // A tangent `t` and normal `n` with dot(t, n) = 0 must remain orthogonal after
    // transforming `t` by M3 and `n` by normalMatrix.
    const tangent = vec3(1, 0, 0);
    const normal = vec3(0, 1, 0);
    const tWorld = vec3TransformDirection(vec3(), tangent, m);
    const nWorld = vec3(
      nm[0] * normal[0] + nm[3] * normal[1] + nm[6] * normal[2],
      nm[1] * normal[0] + nm[4] * normal[1] + nm[7] * normal[2],
      nm[2] * normal[0] + nm[5] * normal[1] + nm[8] * normal[2],
    );
    expect(Math.abs(vec3Dot(tWorld, nWorld))).toBeLessThan(1e-5);

    // Singular normalMatrix
    expect(mat4NormalMatrix(mat3(), mat4Scale(mat4(), mat4(), [1, 0, 1]))).toBeNull();
  });

  it('maps near/far planes to WebGL2 NDC [-1, 1] in perspective and ortho', () => {
    const near = 0.5;
    const far = 50;
    const persp = mat4Perspective(mat4(), Math.PI / 2, 16 / 9, near, far);

    const pNear = vec3TransformMat4(vec3(), [0, 0, -near], persp);
    const pFar = vec3TransformMat4(vec3(), [0, 0, -far], persp);
    expect(pNear[2]).toBeCloseTo(-1, 5);
    expect(pFar[2]).toBeCloseTo(1, 5);

    // Perspective invert round-trip
    const invPersp = mat4Invert(mat4(), persp);
    expect(invPersp).not.toBeNull();
    if (invPersp) {
      const sample = vec3(1.2, -0.8, -5);
      const ndc = vec3TransformMat4(vec3(), sample, persp);
      const unproj = vec3TransformMat4(vec3(), ndc, invPersp);
      expectArrayClose(unproj, sample, 1e-4);
    }

    const ortho = mat4Ortho(mat4(), -10, 10, -5, 5, 1, 41);
    expectArrayClose(vec3TransformMat4(vec3(), [-10, -5, -1], ortho), [-1, -1, -1], 1e-5);
    expectArrayClose(vec3TransformMat4(vec3(), [10, 5, -41], ortho), [1, 1, 1], 1e-5);
  });

  it('builds orthonormal right-handed lookAt view matrix', () => {
    const eye = vec3(6, 4, 8);
    const target = vec3(1, 0, -2);
    const view = mat4LookAt(mat4(), eye, target, [0, 1, 0]);

    // Eye maps to origin in view space
    expectArrayClose(vec3TransformMat4(vec3(), eye, view), [0, 0, 0], 1e-5);

    // Target lies directly along -Z at distance |eye - target|
    const dist = vec3Dist(eye, target);
    expectArrayClose(vec3TransformMat4(vec3(), target, view), [0, 0, -dist], 1e-5);

    // Upper 3x3 is orthonormal (R^T * R = I)
    const r0 = vec3(view[0], view[1], view[2]);
    const r1 = vec3(view[4], view[5], view[6]);
    const r2 = vec3(view[8], view[9], view[10]);
    expect(vec3Len(r0)).toBeCloseTo(1, 5);
    expect(vec3Len(r1)).toBeCloseTo(1, 5);
    expect(vec3Len(r2)).toBeCloseTo(1, 5);
    expect(Math.abs(vec3Dot(r0, r1))).toBeLessThan(1e-5);
    expect(Math.abs(vec3Dot(r1, r2))).toBeLessThan(1e-5);
    expect(Math.abs(vec3Dot(r2, r0))).toBeLessThan(1e-5);
  });

  it('matches axis rotations with generic mat4Rotate', () => {
    const rad = 0.73;
    expectArrayClose(mat4RotateX(mat4(), mat4(), rad), mat4Rotate(mat4(), mat4(), rad, [1, 0, 0]));
    expectArrayClose(mat4RotateY(mat4(), mat4(), rad), mat4Rotate(mat4(), mat4(), rad, [0, 1, 0]));
    expectArrayClose(mat4RotateZ(mat4(), mat4(), rad), mat4Rotate(mat4(), mat4(), rad, [0, 0, 1]));
  });
});

describe('math3d — Quat', () => {
  it('matches Euler (Rz*Ry*Rx), axis-angle, matrix conversion, and vector rotation', () => {
    const rx = 0.35;
    const ry = -0.6;
    const rz = 0.9;

    const qEuler = quatFromEuler(quat(), rx, ry, rz);
    const mFromQuat = quatToMat4(mat4(), qEuler);
    const mFromAngles = mat4RotateX(
      mat4(),
      mat4RotateY(mat4(), mat4RotateZ(mat4(), mat4(), rz), ry),
      rx,
    );
    expectArrayClose(mFromQuat, mFromAngles, 1e-5);

    // Rotate vector via quat vs mat4
    const v = vec3(1.5, -2.2, 0.7);
    const vQuat = quatRotateVec3(vec3(), qEuler, v);
    const vMat = vec3TransformDirection(vec3(), v, mFromQuat);
    expectArrayClose(vQuat, vMat, 1e-5);

    // Aliasing-safe quatRotateVec3
    const vAlias = vec3Copy(vec3(), v);
    quatRotateVec3(vAlias, qEuler, vAlias);
    expectArrayClose(vAlias, vQuat, 1e-5);

    // Conjugate inverse identity: q * conj(q) = identity
    const qInv = quatConjugate(quat(), qEuler);
    const prod = quatMultiply(quat(), qEuler, qInv);
    expectArrayClose(prod, quatIdentity(quat()), 1e-5);

    // Axis-angle rotation consistency
    const axis = vec3(1, -2, 3);
    const qAxis = quatFromAxisAngle(quat(), axis, 1.2);
    expectArrayClose(quatToMat4(mat4(), qAxis), mat4Rotate(mat4(), mat4(), 1.2, axis), 1e-5);
  });

  it('interpolates along shortest arc in quatSlerp and handles antipodal/identical quats', () => {
    const q0 = quatFromAxisAngle(quat(), [0, 1, 0], 0);
    const q1 = quatFromAxisAngle(quat(), [0, 1, 0], Math.PI / 2);

    const mid = quatSlerp(quat(), q0, q1, 0.5);
    const expectedMid = quatFromAxisAngle(quat(), [0, 1, 0], Math.PI / 4);
    expectArrayClose(mid, expectedMid, 1e-5);

    // Negated q1 represents the same rotation; slerp must still take the shortest arc
    const q1Neg = quat(-q1[0], -q1[1], -q1[2], -q1[3]);
    const midNeg = quatSlerp(quat(), q0, q1Neg, 0.5);
    expectArrayClose(quatToMat4(mat4(), midNeg), quatToMat4(mat4(), expectedMid), 1e-5);

    // Nearly identical quats (linear fallback branch)
    const almost = quatFromAxisAngle(quat(), [0, 1, 0], 1e-5);
    const tiny = quatSlerp(quat(), q0, almost, 0.5);
    expect(Math.hypot(tiny[0], tiny[1], tiny[2], tiny[3])).toBeCloseTo(1, 5);

    // Copy & zero normalization fallback
    const copied = quatCopy(quat(), q1);
    expectArrayClose(copied, q1);
    expectArrayClose(quatNormalize(quat(), quat(0, 0, 0, 0)), [0, 0, 0, 1]);
  });
});
