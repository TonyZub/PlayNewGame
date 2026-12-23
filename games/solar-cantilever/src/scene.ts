/**
 * Сборка кадра для 3D-рендера (SolarRenderFrame) с интерполяцией `alpha ∈ [0, 1]`
 * и генерация 2D-векторного отладочного оверлея (каркас консоли, векторы сил и момента)
 * для эффекта «оживающей фотографии» в web-player.
 */

import {
  mat4,
  mat4FromTRS,
  mat4Identity,
  mat4Multiply,
  mat4Translate,
  quat,
  quatFromAxisAngle,
  quatSlerp,
  vec3,
  vec3Lerp,
  type Mat4,
  type ReadonlyVec3,
} from '@playnewgame/proc-kit/math3d';
import { buildCameraMatrices, buildRenderCamera, projectWorldToScreen } from './camera';
import {
  BALL_MASS,
  getBlockMass,
  getBlockScale,
  getLevelConfig,
  GRAVITY,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
} from './levels';
import { cantileverLocalToWorld, getCantileverQuat } from './physics';
import type {
  RenderInstance,
  SolarRenderFrame,
  SolarState,
  TrailSegment,
  Vec3Tuple,
} from './types';

const UNIT_SCALE: readonly [number, number, number] = [1, 1, 1];
const SUN_DIR: readonly [number, number, number] = [0.548, 0.777, 0.309];

/**
 * Строит матрицу модели для цилиндра/штока (вдоль локальной оси +Y от 0 до 1),
 * соединяющего точку `from` с точкой `to` в мировых координатах с заданной длиной `length`.
 */
function buildAlignedRodMatrix(
  from: ReadonlyVec3,
  to: ReadonlyVec3,
  length: number,
  radiusScale = 1,
): Mat4 {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;

  const q = quat();
  // Поворот из (0, 1, 0) в (nx, ny, nz)
  const dot = ny;
  if (dot > 0.9999) {
    q[3] = 1;
  } else if (dot < -0.9999) {
    quatFromAxisAngle(q, [1, 0, 0], Math.PI);
  } else {
    // cross((0,1,0), n) = (nz, 0, -nx)
    const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
    quatFromAxisAngle(q, [nz, 0, -nx], angle);
  }

  return mat4FromTRS(mat4(), from, q, [radiusScale, Math.max(0.05, length), radiusScale]);
}

/** Собирает полный детерминированный кадр `SolarRenderFrame` для 3D-рендера. */
export function buildRenderFrame(state: SolarState, alpha: number): SolarRenderFrame {
  const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const level = getLevelConfig(state.levelIndex);
  const camera = buildRenderCamera(state.camera, t);

  const roll = state.prevRoll + (state.roll - state.prevRoll) * t;
  const pitch = state.prevPitch + (state.pitch - state.prevPitch) * t;
  const cantQuat = getCantileverQuat(quat(), roll, pitch);
  const cantModel = mat4FromTRS(mat4(), [0, level.pivotY, 0], cantQuat, UNIT_SCALE);

  const instances: RenderInstance[] = [];

  // 1. Неподвижная центральная бетонная опора и ось шарнира
  instances.push({
    mesh: 'pier',
    model: mat4Identity(mat4()),
    material: 'concrete',
  });
  instances.push({
    mesh: 'hinge',
    model: mat4Translate(mat4(), mat4Identity(mat4()), [0, level.pivotY, 0]),
    material: 'metal',
  });

  // 2. Качающаяся консоль (бетон + металлические бортики)
  instances.push({
    mesh: 'cantileverConcrete',
    model: cantModel,
    material: 'concrete',
  });
  instances.push({
    mesh: 'cantileverMetal',
    model: cantModel,
    material: 'metal',
  });

  // 3. 4 боковые чаши противовесов (подсвечиваются при наведении)
  for (let i = 0; i < level.pans.length; i++) {
    const pan = level.pans[i];
    const localM = mat4Translate(mat4(), mat4Identity(mat4()), pan.localPos);
    const model = mat4Multiply(mat4(), cantModel, localM);
    const isHovered = state.interaction.hoveredPanIdx === i;
    instances.push({
      mesh: 'panBowl',
      model,
      material: isHovered ? 'panActive' : 'concrete',
      highlight: isHovered ? 0.9 : 0,
    });
  }

  // 4. Гидравлические стопоры (телескопические цилиндр + выдвижной шток)
  const cantAnchorWorld: Vec3Tuple = [0, 0, 0];
  for (let i = 0; i < 2; i++) {
    const stCfg = level.stoppers[i];
    const stState = state.stoppers[i];
    const ext = stState.prevExtension + (stState.extension - stState.prevExtension) * t;
    cantileverLocalToWorld(cantAnchorWorld, stCfg.cantileverAnchor, roll, pitch, level.pivotY);

    const dx = cantAnchorWorld[0] - stCfg.pierAnchor[0];
    const dy = cantAnchorWorld[1] - stCfg.pierAnchor[1];
    const dz = cantAnchorWorld[2] - stCfg.pierAnchor[2];
    const totalDist = Math.hypot(dx, dy, dz) || 1;
    const cylLen = Math.min(1.25, totalDist * 0.58);
    // При активном стопоре шток доходит точно до проушины консоли; при отключённом — втянут
    const pistonReach = cylLen + (totalDist - cylLen) * (0.25 + 0.75 * ext);

    const isHovered = state.interaction.hoveredStopperIdx === i;
    const highlight = stState.engaged ? 0.85 : isHovered ? 0.45 : 0;

    instances.push({
      mesh: 'stopperCylinder',
      model: buildAlignedRodMatrix(stCfg.pierAnchor, cantAnchorWorld, cylLen),
      material: 'hydraulic',
      highlight,
    });
    instances.push({
      mesh: 'stopperPiston',
      model: buildAlignedRodMatrix(stCfg.pierAnchor, cantAnchorWorld, pistonReach),
      material: stState.engaged ? 'hydraulic' : 'metal',
      highlight,
    });
  }

  // 5. Приёмник-призма на дорожке (пьедестал + парящий вращающийся кристалл)
  const prismBaseLocal = mat4Translate(mat4(), mat4Identity(mat4()), [
    level.prism.localPos[0],
    level.prism.localPos[1] - 0.42,
    level.prism.localPos[2],
  ]);
  instances.push({
    mesh: 'prismBase',
    model: mat4Multiply(mat4(), cantModel, prismBaseLocal),
    material: 'metal',
    highlight: state.winGlow,
  });

  const spinAngle = state.elapsedTime * 1.35 + state.winGlow * 2.5;
  const bobY = Math.sin(state.elapsedTime * 2.6) * 0.08 + 0.48 + state.winGlow * 0.16;
  const crystalSpin = quatFromAxisAngle(quat(), [0, 1, 0], spinAngle);
  const crystalLocal = mat4FromTRS(
    mat4(),
    [level.prism.localPos[0], level.prism.localPos[1] + bobY, level.prism.localPos[2]],
    crystalSpin,
    UNIT_SCALE,
  );
  instances.push({
    mesh: 'prismCrystal',
    model: mat4Multiply(mat4(), cantModel, crystalLocal),
    material: 'prism',
    highlight: 0.35 + state.winGlow * 0.65,
  });

  // 6. Латунный шар
  const ballPos = vec3Lerp(vec3(), state.ball.prevPos, state.ball.pos, t);
  const ballQuat = quatSlerp(quat(), state.ball.prevQuat, state.ball.quat, t);
  instances.push({
    mesh: 'ball',
    model: mat4FromTRS(mat4(), ballPos, ballQuat, UNIT_SCALE),
    material: 'brass',
    highlight: state.ball.inPrism ? 0.65 : 0,
  });

  // 7. Терракотовые противовесы + шлейф падения + полупрозрачный ghost при перетаскивании
  const trails: TrailSegment[] = [];
  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i];
    const bPos = vec3Lerp(vec3(), b.prevPos, b.pos, t);
    const bQuat = quatSlerp(quat(), b.prevQuat, b.quat, t);
    const s = getBlockScale(b.massClass);
    const isHovered = state.interaction.hoveredBlockIdx === i;
    const isDragging = state.interaction.dragBlockIdx === i;

    instances.push({
      mesh: 'block',
      model: mat4FromTRS(mat4(), bPos, bQuat, [s, s, s]),
      material: 'terracotta',
      highlight: isDragging ? 0.7 : isHovered ? 0.35 : 0,
      opacity: b.mode === 'sunk' ? 0.55 : 1,
    });

    // Шлейф падения (витринный эффект в стартовом кадре и при каждом сбросе)
    if (b.mode === 'falling' && b.trail.length > 0) {
      const n = b.trail.length;
      for (let j = 0; j < n; j++) {
        const sample = b.trail[j];
        const frac = (j + 1) / (n + 1);
        trails.push({
          pos: [sample.x, sample.y, sample.z],
          vel: [b.vel[0], sample.vy, b.vel[2]],
          scale: s * (0.45 + 0.45 * frac),
          intensity: frac * 0.65,
        });
      }
    }

    // Полупрозрачный целевой ghost на чаше при перетаскивании блока
    if (isDragging && state.interaction.hoveredPanIdx >= 0) {
      const targetPan = level.pans[state.interaction.hoveredPanIdx];
      const ghostWorld: Vec3Tuple = [0, 0, 0];
      cantileverLocalToWorld(
        ghostWorld,
        [targetPan.localPos[0], targetPan.localPos[1] + 0.42 * s, targetPan.localPos[2]],
        roll,
        pitch,
        level.pivotY,
      );
      instances.push({
        mesh: 'block',
        model: mat4FromTRS(mat4(), ghostWorld, cantQuat, [s * 0.94, s * 0.94, s * 0.94]),
        material: 'panActive',
        highlight: 0.9,
        opacity: 0.38,
        castShadow: false,
      });
    }
  }

  return {
    camera,
    instances,
    trails,
    splashes: state.splashes.map((sp) => ({
      x: sp.x,
      z: sp.z,
      radius: sp.radius,
      alpha: sp.alpha,
    })),
    wavePhase: state.wavePhase,
    cantileverRoll: roll,
    cantileverPitch: pitch,
    winGlow: state.winGlow,
    sunDir: SUN_DIR,
  };
}

/**
 * Генерирует 2D-сегменты каркаса консоли и векторов сил/момента в пикселях экрана `[x0, y0, x1, y1, ...]`
 * для отладочного оверлея эффекта «оживающей фотографии» (`CartridgeGame.getDebugOverlayGeometry`).
 */
export function buildDebugOverlayGeometry(state: SolarState): Float32Array {
  const level = getLevelConfig(state.levelIndex);
  const cam = buildCameraMatrices(
    state.camera.azimuth,
    state.camera.elevation,
    state.camera.distance,
  );
  const segments: number[] = [];

  const pushSegment3D = (a: ReadonlyVec3, b: ReadonlyVec3): void => {
    const p0 = projectWorldToScreen(a, cam.viewProj, RESOLUTION_WIDTH, RESOLUTION_HEIGHT);
    const p1 = projectWorldToScreen(b, cam.viewProj, RESOLUTION_WIDTH, RESOLUTION_HEIGHT);
    if (!p0 || !p1) return;
    segments.push(p0[0], p0[1], p1[0], p1[1]);
  };

  const toWorld = (local: ReadonlyVec3): Vec3Tuple =>
    cantileverLocalToWorld([0, 0, 0], local, state.roll, state.pitch, level.pivotY);

  // 1. Каркас плит верхней дорожки (подчёркивает разрыв моста и угол наклона)
  for (const seg of level.deckSegments) {
    const c00 = toWorld([seg.minX, seg.topY, seg.minZ]);
    const c10 = toWorld([seg.maxX, seg.topY, seg.minZ]);
    const c11 = toWorld([seg.maxX, seg.topY, seg.maxZ]);
    const c01 = toWorld([seg.minX, seg.topY, seg.maxZ]);
    pushSegment3D(c00, c10);
    pushSegment3D(c10, c11);
    pushSegment3D(c11, c01);
    pushSegment3D(c01, c00);

    const b00 = toWorld([seg.minX, seg.topY - seg.thickness, seg.minZ]);
    const b10 = toWorld([seg.maxX, seg.topY - seg.thickness, seg.minZ]);
    const b11 = toWorld([seg.maxX, seg.topY - seg.thickness, seg.maxZ]);
    const b01 = toWorld([seg.minX, seg.topY - seg.thickness, seg.maxZ]);
    pushSegment3D(c00, b00);
    pushSegment3D(c10, b10);
    pushSegment3D(c11, b11);
    pushSegment3D(c01, b01);
    pushSegment3D(b00, b10);
    pushSegment3D(b11, b01);
  }

  // 2. Ось шарнира и выносы к 4 чашам
  pushSegment3D([0, 0.2, 0], [0, level.pivotY, 0]);
  const pivot: Vec3Tuple = [0, level.pivotY, 0];
  for (const pan of level.pans) {
    const pW = toWorld(pan.localPos);
    const anchorW = toWorld([pan.armAnchorX, pan.localPos[1], pan.armAnchorZ]);
    pushSegment3D(anchorW, pW);
  }

  // 3. Вектор результирующего момента силы (дуга/стрелка от шарнира)
  const torqueScale = Math.max(-2.6, Math.min(2.6, state.torqueRoll * 0.015));
  const torqueTip = toWorld([-2.0, 1.35 + torqueScale * 0.5, 0]);
  pushSegment3D(pivot, torqueTip);

  // 4. Вектор скорости и вектор веса латунного шара
  const bp = state.ball.pos;
  pushSegment3D(bp, [
    bp[0] + state.ball.vel[0] * 0.45,
    bp[1] + state.ball.vel[1] * 0.45,
    bp[2] + state.ball.vel[2] * 0.45,
  ]);
  pushSegment3D(bp, [bp[0], bp[1] - BALL_MASS * GRAVITY * 0.06, bp[2]]);

  // 5. Векторы веса и скорости противовесов
  for (const b of state.blocks) {
    if (b.mode === 'seated' || b.mode === 'falling') {
      const m = getBlockMass(b.massClass);
      const forceLen = m * GRAVITY * 0.045;
      pushSegment3D(b.pos, [b.pos[0], b.pos[1] - forceLen, b.pos[2]]);
    }
    if (b.mode === 'falling') {
      pushSegment3D(b.pos, [
        b.pos[0] + b.vel[0] * 0.35,
        b.pos[1] + b.vel[1] * 0.35,
        b.pos[2] + b.vel[2] * 0.35,
      ]);
    }
  }

  // 6. Соединительные линии гидравлических стопоров
  for (const st of level.stoppers) {
    const endW = toWorld(st.cantileverAnchor);
    pushSegment3D(st.pierAnchor, endW);
  }

  // 7. Целевой крест призмы
  const pr = toWorld(level.prism.localPos);
  const r = level.prism.radius;
  pushSegment3D([pr[0] - r, pr[1], pr[2]], [pr[0] + r, pr[1], pr[2]]);
  pushSegment3D([pr[0], pr[1] - r, pr[2]], [pr[0], pr[1] + r, pr[2]]);

  return new Float32Array(segments);
}
