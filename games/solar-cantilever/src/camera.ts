/**
 * Орбитальная 3D-камера, проекция экран <-> мир и лучевой пикинг (raycasting)
 * для управления камерой, чашами противовесов, блоками и гидравлическими стопорами.
 */

import {
  mat4,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  vec3,
  vec3Normalize,
  vec3Sub,
  vec3TransformMat4,
  type Mat4,
  type ReadonlyVec3,
} from '@playnewgame/proc-kit/math3d';
import { PIVOT_Y, RESOLUTION_HEIGHT, RESOLUTION_WIDTH } from './levels';
import type { CameraState, RenderCamera, Vec3Tuple } from './types';

export const CAMERA_TARGET: readonly [number, number, number] = [0, PIVOT_Y + 0.3, 0.35];
export const CAMERA_UP: readonly [number, number, number] = [0, 1, 0];
export const CAMERA_FOV_Y = 0.68;
export const CAMERA_NEAR = 0.5;
export const CAMERA_FAR = 120;
export const CAMERA_MIN_ELEVATION = 0.14;
export const CAMERA_MAX_ELEVATION = 1.18;
export const CAMERA_MIN_DISTANCE = 10.5;
export const CAMERA_MAX_DISTANCE = 25.0;

export interface CameraMatrices {
  eye: Vec3Tuple;
  view: Mat4;
  proj: Mat4;
  viewProj: Mat4;
  invViewProj: Mat4;
}

export interface WorldRay {
  origin: Vec3Tuple;
  dir: Vec3Tuple;
}

/** Вычисляет мировые координаты глаза камеры по сферическим углам орбиты. */
export function computeCameraEye(
  azimuth: number,
  elevation: number,
  distance: number,
  target: readonly [number, number, number] = CAMERA_TARGET,
): Vec3Tuple {
  const cosEl = Math.cos(elevation);
  const sinEl = Math.sin(elevation);
  return [
    target[0] + distance * cosEl * Math.sin(azimuth),
    target[1] + distance * sinEl,
    target[2] + distance * cosEl * Math.cos(azimuth),
  ];
}

/** Собирает описание камеры для рендера с интерполяцией `alpha ∈ [0, 1]`. */
export function buildRenderCamera(camera: CameraState, alpha: number): RenderCamera {
  const az = camera.prevAzimuth + (camera.azimuth - camera.prevAzimuth) * alpha;
  const el = camera.prevElevation + (camera.elevation - camera.prevElevation) * alpha;
  const dist = camera.prevDistance + (camera.distance - camera.prevDistance) * alpha;
  return {
    eye: computeCameraEye(az, el, dist),
    target: CAMERA_TARGET,
    up: CAMERA_UP,
    fovY: CAMERA_FOV_Y,
    near: CAMERA_NEAR,
    far: CAMERA_FAR,
  };
}

/** Строит матрицы view, proj, viewProj и invViewProj. */
export function buildCameraMatrices(
  azimuth: number,
  elevation: number,
  distance: number,
  aspect = RESOLUTION_WIDTH / RESOLUTION_HEIGHT,
): CameraMatrices {
  const eye = computeCameraEye(azimuth, elevation, distance);
  const view = mat4LookAt(mat4(), eye, CAMERA_TARGET, CAMERA_UP);
  const proj = mat4Perspective(mat4(), CAMERA_FOV_Y, aspect, CAMERA_NEAR, CAMERA_FAR);
  const viewProj = mat4Multiply(mat4(), proj, view);
  const invViewProj = mat4();
  mat4Invert(invViewProj, viewProj);
  return { eye, view, proj, viewProj, invViewProj };
}

/** Строит мировой луч из нормализованных экранных координат указателя `[0..1, 0..1]`. */
export function screenToRay(pointerX: number, pointerY: number, cam: CameraMatrices): WorldRay {
  const ndcX = pointerX * 2 - 1;
  const ndcY = 1 - pointerY * 2;

  const nearPt = vec3TransformMat4(vec3(), [ndcX, ndcY, -1], cam.invViewProj);
  const farPt = vec3TransformMat4(vec3(), [ndcX, ndcY, 1], cam.invViewProj);
  const dir = vec3Normalize(vec3(), vec3Sub(vec3(), farPt, nearPt));

  return {
    origin: [nearPt[0], nearPt[1], nearPt[2]],
    dir: [dir[0], dir[1], dir[2]],
  };
}

/** Пересечение луча со сферой; возвращает дистанцию `t >= 0` или `-1`. */
export function raySphereIntersect(ray: WorldRay, center: ReadonlyVec3, radius: number): number {
  const ox = ray.origin[0] - center[0];
  const oy = ray.origin[1] - center[1];
  const oz = ray.origin[2] - center[2];
  const dx = ray.dir[0];
  const dy = ray.dir[1];
  const dz = ray.dir[2];

  const b = ox * dx + oy * dy + oz * dz;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const sqrtD = Math.sqrt(disc);
  const t0 = -b - sqrtD;
  if (t0 >= 0) return t0;
  const t1 = -b + sqrtD;
  return t1 >= 0 ? t1 : -1;
}

/** Пересечение луча с горизонтальной плоскостью `y = planeY`. */
export function rayPlaneYIntersect(ray: WorldRay, planeY: number): Vec3Tuple | null {
  const dy = ray.dir[1];
  if (Math.abs(dy) < 1e-5) return null;
  const t = (planeY - ray.origin[1]) / dy;
  if (t < 0 || t > 100) return null;
  return [ray.origin[0] + ray.dir[0] * t, planeY, ray.origin[2] + ray.dir[2] * t];
}

/** Проецирует мировую 3D-точку в пиксельные экранные координаты `[0..width, 0..height]`. */
export function projectWorldToScreen(
  worldPos: ReadonlyVec3,
  viewProj: Mat4,
  width = RESOLUTION_WIDTH,
  height = RESOLUTION_HEIGHT,
): [number, number] | null {
  const x = worldPos[0];
  const y = worldPos[1];
  const z = worldPos[2];
  const w = viewProj[3] * x + viewProj[7] * y + viewProj[11] * z + viewProj[15];
  if (w <= 0.05) return null;
  const ndcX = (viewProj[0] * x + viewProj[4] * y + viewProj[8] * z + viewProj[12]) / w;
  const ndcY = (viewProj[1] * x + viewProj[5] * y + viewProj[9] * z + viewProj[13]) / w;
  const ndcZ = (viewProj[2] * x + viewProj[6] * y + viewProj[10] * z + viewProj[14]) / w;
  if (ndcZ < -1.2 || ndcZ > 1.2) return null;
  return [(ndcX * 0.5 + 0.5) * width, (0.5 - ndcY * 0.5) * height];
}
