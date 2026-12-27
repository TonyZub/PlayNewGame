/**
 * Сборка 3D-кадра `AetherRenderFrame` (инстансы, до 12 динамических источников света,
 * телеграфы атак, слеши, молнии, частицы, HUD и 3 карточки реликвий)
 * и генерация 2D-оверлея `buildAetherDebugOverlayGeometry` для веб-плеера.
 */

import {
  mat4,
  mat4FromTRS,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  quat,
  quatFromAxisAngle,
  quatMultiply,
  type Mat4,
  type ReadonlyVec3,
} from '@playnewgame/proc-kit/math3d';
import { generateRoomLayout, getBiomeConfig, getPortalColor, getPortalLabel } from './biomes';
import {
  CAM_FAR,
  CAM_FOV_Y,
  CAM_NEAR,
  CAM_OFFSET_X,
  CAM_OFFSET_Y,
  CAM_OFFSET_Z,
  CAM_UP,
} from './combat';
import {
  RELIC_AEGIS_SHIELD,
  RELIC_ORBITING_BLADES,
  RELIC_SOLAR_CLEAVE,
  buildOwnedRelicsView,
  buildRelicChoiceViews,
  relicLevel,
} from './relics';
import {
  AetherMaterialId,
  MAX_POINT_LIGHTS,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  type AetherBossHud,
  type AetherLightningArc,
  type AetherMeshId,
  type AetherMeshInstance,
  type AetherParticle,
  type AetherPointLight,
  type AetherPortalHint,
  type AetherRenderFrame,
  type AetherSlashArc,
  type AetherState,
  type AetherTelegraph,
  type AetherWorldBar,
  type EnemyState,
  type RgbTuple,
} from './types';

const TAU = Math.PI * 2;
const UNIT_QUAT: readonly [number, number, number, number] = [0, 0, 0, 1];

function enemyMeshId(e: EnemyState): AetherMeshId {
  switch (e.archetype) {
    case 'skitter':
      return 'enemySkitter';
    case 'sentinel':
      return 'enemySentinel';
    case 'arcanist':
      return 'enemyArcanist';
    case 'obelisk':
      return 'enemyObelisk';
    case 'reaper':
      return 'enemyReaper';
    case 'bossWarden':
      return 'bossWarden';
    case 'bossColossus':
      return 'bossColossus';
    case 'bossArchon':
      return 'bossArchon';
  }
}

function enemyColor(e: EnemyState): RgbTuple {
  if (e.isBoss) {
    if (e.archetype === 'bossWarden') return [0.16, 0.56, 0.72];
    if (e.archetype === 'bossColossus') return [0.34, 0.2, 0.18];
    return [0.88, 0.84, 0.96];
  }
  if (e.isElite) return [0.88, 0.64, 0.22];
  switch (e.archetype) {
    case 'skitter':
      return [0.58, 0.24, 0.28];
    case 'sentinel':
      return [0.46, 0.38, 0.32];
    case 'arcanist':
      return [0.42, 0.24, 0.64];
    case 'obelisk':
      return [0.32, 0.36, 0.44];
    case 'reaper':
      return [0.24, 0.18, 0.34];
    default:
      return [0.5, 0.3, 0.3];
  }
}

function pushEnemyTelegraphs(
  telegraphs: AetherTelegraph[],
  e: EnemyState,
  ex: number,
  ez: number,
): void {
  if (e.aiState !== 'windup') return;
  const progress = Math.max(0, Math.min(1, 1 - e.aiTimer / Math.max(1, e.telegraphDuration)));
  const dangerRed: RgbTuple = [1.0, 0.22, 0.18];
  const magmaOrange: RgbTuple = [1.0, 0.54, 0.14];
  const astralViolet: RgbTuple = [0.78, 0.34, 1.0];
  const tideCyan: RgbTuple = [0.18, 0.88, 1.0];

  if (e.archetype === 'skitter') {
    telegraphs.push({
      kind: 'line',
      x: ex,
      z: ez,
      angle: e.telegraphAngle,
      radius: 3.1,
      width: 0.9,
      progress,
      color: dangerRed,
    });
  } else if (e.archetype === 'sentinel') {
    telegraphs.push({
      kind: 'line',
      x: ex,
      z: ez,
      angle: e.telegraphAngle,
      radius: 6.8,
      width: 1.4,
      progress,
      color: dangerRed,
    });
  } else if (e.archetype === 'arcanist') {
    telegraphs.push({
      kind: 'cone',
      x: ex,
      z: ez,
      angle: e.telegraphAngle,
      radius: 6.2,
      width: 0.42,
      progress,
      color: astralViolet,
    });
  } else if (e.archetype === 'obelisk') {
    if (e.attackKind === 0) {
      telegraphs.push({
        kind: 'ring',
        x: ex,
        z: ez,
        angle: 0,
        radius: 5.4,
        width: 1.5,
        progress,
        color: dangerRed,
      });
    } else {
      const rays = e.isElite ? 8 : 6;
      for (let i = 0; i < rays; i++) {
        telegraphs.push({
          kind: 'line',
          x: ex,
          z: ez,
          angle: e.telegraphAngle + (i * TAU) / rays,
          radius: 7.8,
          width: 0.7,
          progress,
          color: magmaOrange,
        });
      }
    }
  } else if (e.archetype === 'reaper') {
    telegraphs.push({
      kind: 'circle',
      x: ex,
      z: ez,
      angle: e.telegraphAngle,
      radius: 2.55,
      width: 0,
      progress,
      color: astralViolet,
    });
  } else if (e.archetype === 'bossWarden') {
    if (e.attackKind === 0) {
      telegraphs.push({
        kind: 'ring',
        x: ex,
        z: ez,
        angle: 0,
        radius: e.bossPhase >= 2 ? 7.8 : 6.2,
        width: 1.5,
        progress,
        color: tideCyan,
      });
    } else if (e.attackKind === 1) {
      telegraphs.push({
        kind: 'line',
        x: ex,
        z: ez,
        angle: e.telegraphAngle,
        radius: 9.8,
        width: 1.9,
        progress,
        color: dangerRed,
      });
    } else {
      telegraphs.push({
        kind: 'circle',
        x: ex,
        z: ez,
        angle: 0,
        radius: 4.3,
        width: 0,
        progress,
        color: tideCyan,
      });
    }
  } else if (e.archetype === 'bossColossus') {
    if (e.attackKind === 0) {
      telegraphs.push({
        kind: 'circle',
        x: ex,
        z: ez,
        angle: 0,
        radius: 4.9,
        width: 0,
        progress,
        color: magmaOrange,
      });
    } else if (e.attackKind === 1) {
      const offsets = e.bossPhase >= 2 ? [-0.34, 0, 0.34] : [0];
      for (const off of offsets) {
        telegraphs.push({
          kind: 'line',
          x: ex,
          z: ez,
          angle: e.telegraphAngle + off,
          radius: 13.0,
          width: 1.7,
          progress,
          color: magmaOrange,
        });
      }
    } else {
      telegraphs.push({
        kind: 'circle',
        x: e.telegraphX,
        z: e.telegraphZ,
        angle: 0,
        radius: 3.1,
        width: 0,
        progress,
        color: dangerRed,
      });
    }
  } else if (e.archetype === 'bossArchon') {
    if (e.attackKind === 0) {
      telegraphs.push({
        kind: 'circle',
        x: ex,
        z: ez,
        angle: 0,
        radius: 2.8,
        width: 0,
        progress,
        color: astralViolet,
      });
    } else if (e.attackKind === 1) {
      const beams = e.bossPhase >= 3 ? 3 : 2;
      const beamProg = Math.min(1, (e.telegraphDuration - e.aiTimer) / 18);
      for (let b = 0; b < beams; b++) {
        telegraphs.push({
          kind: 'line',
          x: ex,
          z: ez,
          angle: e.orbitBeamAngle + (b * TAU) / beams,
          radius: 13.5,
          width: 1.0,
          progress: beamProg,
          color: astralViolet,
        });
      }
    } else {
      telegraphs.push({
        kind: 'circle',
        x: e.telegraphX,
        z: e.telegraphZ,
        angle: 0,
        radius: 3.1,
        width: 0,
        progress,
        color: astralViolet,
      });
    }
  }
}

/** Собирает полный детерминированный кадр `AetherRenderFrame` для WebGL2-рендера (#44). */
export function buildAetherRenderFrame(state: AetherState, alpha: number): AetherRenderFrame {
  const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const cfg = getBiomeConfig(state.biome);
  const layout = generateRoomLayout(state.seed, state.biome, state.room);
  const h = state.hero;

  const hx = h.prevX + (h.x - h.prevX) * t;
  const hz = h.prevZ + (h.z - h.prevZ) * t;
  const camX = state.prevCamX + (state.camX - state.prevCamX) * t;
  const camZ = state.prevCamZ + (state.camZ - state.prevCamZ) * t;

  // Детерминированный микро-тряск камеры (screen-shake)
  const shakeX =
    state.shakeMag > 0.005 ? Math.sin(state.tick * 1.9 + 0.5) * state.shakeMag * 0.42 : 0;
  const shakeZ =
    state.shakeMag > 0.005 ? Math.cos(state.tick * 2.3 + 1.1) * state.shakeMag * 0.36 : 0;

  const instances: AetherMeshInstance[] = [];
  const candidateLights: Array<{ light: AetherPointLight; score: number }> = [];
  const telegraphs: AetherTelegraph[] = [];
  const worldBars: AetherWorldBar[] = [];
  const portalHints: AetherPortalHint[] = [];

  const addLight = (
    x: number,
    y: number,
    z: number,
    color: RgbTuple,
    radius: number,
    intensity: number,
    priorityBoost = 0,
  ): void => {
    const dSq = (x - camX) * (x - camX) + (z - camZ) * (z - camZ);
    // Отсекаем далёкие огни в противоположном конце длинной проходной локации
    if (priorityBoost <= 0 && dSq > 28 * 28) return;
    candidateLights.push({
      light: { x, y, z, r: color[0], g: color[1], b: color[2], radius, intensity },
      score: dSq - priorityBoost,
    });
  };

  // 1. Герой: динамический свет + корпус + меч + щит Aegis + орбитальные клинки
  const heroEmissive = h.dashTicks > 0 ? 1.8 : 0.25;
  const heroHit = h.hurtFlash / 16;
  const bobY = h.dashTicks > 0 ? 0.14 : Math.abs(Math.sin(h.walkPhase)) * 0.07;
  const heroQ = quatFromAxisAngle(quat(), [0, 1, 0], -h.facing);

  instances.push({
    mesh: 'heroBody',
    model: mat4FromTRS(mat4(), [hx, bobY, hz], heroQ, [1, 1, 1]),
    material: AetherMaterialId.HeroCloak,
    color: [0.22, 0.44, 0.78],
    emissive: heroEmissive,
    hitFlash: heroHit,
    chill: 0,
    castShadow: true,
  });

  // Меч героя с замахом по комбо
  const swingSwing =
    h.attackCd > 0 ? Math.sin((h.attackCd / 20) * Math.PI) * (h.comboStep === 2 ? -1.2 : 1.2) : 0;
  const bladeQ = quatFromAxisAngle(quat(), [0, 1, 0], -(h.facing + swingSwing - 0.38));
  const solarActive = relicLevel(state.relicLevels, RELIC_SOLAR_CLEAVE) > 0;
  instances.push({
    mesh: 'heroBlade',
    model: mat4FromTRS(
      mat4(),
      [hx + Math.cos(h.facing + 0.55) * 0.42, 0.92 + bobY, hz + Math.sin(h.facing + 0.55) * 0.42],
      bladeQ,
      [1, 1, 1],
    ),
    material: AetherMaterialId.Emissive,
    color: solarActive ? [1.0, 0.58, 0.18] : [0.28, 0.94, 1.0],
    emissive: h.attackCd > 0 ? 3.0 : 1.7,
    hitFlash: 0,
    chill: 0,
    castShadow: true,
  });

  // Щит / Aegis Shield
  const aegisReady = relicLevel(state.relicLevels, RELIC_AEGIS_SHIELD) > 0 && h.aegisCd === 0;
  const shieldQ = quatFromAxisAngle(quat(), [0, 1, 0], -(h.facing - 0.45));
  instances.push({
    mesh: 'heroShield',
    model: mat4FromTRS(
      mat4(),
      [hx + Math.cos(h.facing - 0.85) * 0.48, 0.92 + bobY, hz + Math.sin(h.facing - 0.85) * 0.48],
      shieldQ,
      aegisReady ? [1.22, 1.22, 1.22] : [0.92, 0.92, 0.92],
    ),
    material: aegisReady ? AetherMaterialId.Emissive : AetherMaterialId.Metal,
    color: aegisReady ? [0.98, 0.88, 0.42] : [0.68, 0.74, 0.82],
    emissive: aegisReady ? 2.1 : 0.15,
    hitFlash: 0,
    chill: 0,
    castShadow: true,
  });

  // Свет вокруг героя (всегда 1-й в массиве lights!)
  addLight(
    hx,
    2.2,
    hz,
    solarActive ? [1.0, 0.65, 0.28] : [0.34, 0.88, 1.0],
    7.8,
    h.dashTicks > 0 ? 2.1 : 1.35,
    10000,
  );

  // Вращающиеся орбитальные клинки (реликвия Orbiting Blades)
  const orbitLv = relicLevel(state.relicLevels, RELIC_ORBITING_BLADES);
  if (orbitLv > 0) {
    const bladeCount = 1 + orbitLv;
    for (let b = 0; b < bladeCount; b++) {
      const a = h.orbitAngle + (b * TAU) / bladeCount;
      const bx = hx + Math.cos(a) * 2.15;
      const bz = hz + Math.sin(a) * 2.15;
      const q = quatFromAxisAngle(quat(), [0, 1, 0], -a + Math.PI * 0.5);
      instances.push({
        mesh: 'crystal',
        model: mat4FromTRS(mat4(), [bx, 0.95, bz], q, [0.55, 0.85, 0.55]),
        material: AetherMaterialId.Emissive,
        color: [0.64, 0.95, 1.0],
        emissive: 2.5,
        hitFlash: 0,
        chill: 0,
        castShadow: false,
      });
    }
  }

  // 2. Препятствия арены: колонны, наковальни и горящие жаровни (+ точечные источники света!)
  const flicker = 0.92 + 0.12 * Math.sin(state.elapsedTime * 7.5);
  for (let i = 0; i < layout.obstacles.length; i++) {
    const ob = layout.obstacles[i];
    const oq = quatFromAxisAngle(quat(), [0, 1, 0], ob.yaw);
    instances.push({
      mesh: ob.mesh,
      model: mat4FromTRS(mat4(), [ob.x, 0, ob.z], oq, [ob.scale, ob.scale, ob.scale]),
      material: ob.mesh === 'anvil' ? AetherMaterialId.Metal : AetherMaterialId.Stone,
      color: ob.mesh === 'anvil' ? [0.36, 0.34, 0.4] : cfg.stoneColor,
      emissive: 0,
      hitFlash: 0,
      chill: 0,
      castShadow: true,
    });
    if (ob.mesh === 'brazier' && ob.lit) {
      const flameBob = 1.38 + Math.sin(state.elapsedTime * 6 + i * 1.7) * 0.08;
      const flameSpin = quatFromAxisAngle(quat(), [0, 1, 0], state.elapsedTime * 2.1 + i);
      instances.push({
        mesh: 'crystal',
        model: mat4FromTRS(mat4(), [ob.x, flameBob * ob.scale, ob.z], flameSpin, [
          0.65 * ob.scale,
          0.8 * ob.scale,
          0.65 * ob.scale,
        ]),
        material: AetherMaterialId.Emissive,
        color: cfg.brazierColor,
        emissive: 2.35,
        hitFlash: 0,
        chill: 0,
        castShadow: false,
      });
      addLight(ob.x, 2.2, ob.z, cfg.brazierColor, 8.2, 1.35 * flicker);
    }
  }

  // 3. Алтарь реликвий (виден при активации после зачистки)
  if (state.altarActive) {
    const [ax, az] = layout.altarPos;
    instances.push({
      mesh: 'altar',
      model: mat4FromTRS(mat4(), [ax, 0, az], UNIT_QUAT, [1, 1, 1]),
      material: AetherMaterialId.Stone,
      color: [0.68, 0.72, 0.8],
      emissive: 0.25,
      hitFlash: 0,
      chill: 0,
      castShadow: true,
    });
    const prismQ = quatFromAxisAngle(quat(), [0, 1, 0], state.elapsedTime * 1.8);
    const prismY = 1.85 + Math.sin(state.elapsedTime * 3.1) * 0.16;
    instances.push({
      mesh: 'crystal',
      model: mat4FromTRS(mat4(), [ax, prismY, az], prismQ, [0.95, 1.15, 0.95]),
      material: AetherMaterialId.Emissive,
      color: [0.25, 0.96, 1.0],
      emissive: 3.1,
      hitFlash: 0,
      chill: 0,
      castShadow: false,
    });
    addLight(ax, 2.5, az, [0.25, 0.96, 1.0], 9.0, 2.0, 400);
    telegraphs.push({
      kind: 'ring',
      x: ax,
      z: az,
      angle: 0,
      radius: 2.25,
      width: 1.95,
      progress: 0.5 + 0.5 * Math.sin(state.elapsedTime * 3.5),
      color: [0.25, 0.95, 1.0],
    });
    portalHints.push({
      x: ax,
      y: 2.9,
      z: az,
      label: 'RELIC ALTAR',
      color: [0.28, 0.96, 1.0],
      active: true,
    });
  }

  // 4. Два северных портала (видны всегда как грандиозная архитектура, вспыхивают после зачистки!)
  for (let i = 0; i < 2; i++) {
    const p = state.portals[i];
    const pCol = getPortalColor(p.reward);
    instances.push({
      mesh: 'portalArch',
      model: mat4FromTRS(mat4(), [p.x, 0, p.z], UNIT_QUAT, [1, 1, 1]),
      material: AetherMaterialId.Stone,
      color: cfg.stoneColor,
      emissive: p.active ? 0.35 : 0,
      hitFlash: 0,
      chill: 0,
      castShadow: true,
    });
    if (p.active) {
      instances.push({
        mesh: 'portalCore',
        model: mat4FromTRS(mat4(), [p.x, 0, p.z], UNIT_QUAT, [1, 1, 1]),
        material: AetherMaterialId.Emissive,
        color: pCol,
        emissive: 2.8 + 0.4 * Math.sin(state.elapsedTime * 4 + i),
        hitFlash: 0,
        chill: 0,
        castShadow: false,
      });
      addLight(p.x, 2.1, p.z + 0.8, pCol, 7.8, 1.8, 300);
      telegraphs.push({
        kind: 'circle',
        x: p.x,
        z: p.z + 0.4,
        angle: 0,
        radius: 1.55,
        width: 0,
        progress: 0.45 + 0.35 * Math.sin(state.elapsedTime * 3.2 + i),
        color: pCol,
      });
      portalHints.push({
        x: p.x,
        y: 3.7,
        z: p.z,
        label: getPortalLabel(p.reward),
        color: pCol,
        active: true,
      });
    }
  }

  // 5. Враги, элиты и боссы (+ телеграфы, полоски HP и ауры света)
  let bossHud: AetherBossHud | null = null;
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (e.hp <= 0) continue;
    const ex = e.prevX + (e.x - e.prevX) * t;
    const ez = e.prevZ + (e.z - e.prevZ) * t;
    const scale = e.isBoss ? 1.0 : e.isElite ? 1.24 : 1.0;
    const floatY =
      e.archetype === 'arcanist' || e.archetype === 'obelisk' || e.archetype === 'bossArchon'
        ? 0.14 + Math.sin(state.elapsedTime * 3.4 + e.id) * 0.1
        : 0;
    const eq = quatFromAxisAngle(quat(), [0, 1, 0], -e.facing);

    instances.push({
      mesh: enemyMeshId(e),
      model: mat4FromTRS(mat4(), [ex, floatY, ez], eq, [scale, scale, scale]),
      material: e.isBoss ? AetherMaterialId.BossArmor : AetherMaterialId.EnemyChitin,
      color: enemyColor(e),
      emissive: e.isBoss ? 0.55 + (e.bossPhase - 1) * 0.45 : e.isElite ? 0.45 : 0.12,
      hitFlash: e.hitFlash / 10,
      chill: e.chillTicks > 0 ? 1 : 0,
      castShadow: true,
    });

    if (e.isBoss) {
      bossHud = {
        name: cfg.bossName,
        hp: e.hp,
        maxHp: e.maxHp,
        phase: e.bossPhase,
        maxPhase: cfg.bossPhases,
      };
      addLight(ex, 2.8, ez, cfg.accentColor, 10.5, 1.9 + (e.bossPhase - 1) * 0.4, 500);
    } else if (e.isElite) {
      addLight(ex, 2.0, ez, [1.0, 0.72, 0.2], 5.8, 1.2, 80);
    }

    if (!e.isBoss && (e.hp < e.maxHp || e.isElite)) {
      worldBars.push({
        x: ex,
        y: (e.isElite ? 2.55 : 2.15) + floatY,
        z: ez,
        ratio: e.hp / Math.max(1, e.maxHp),
        isElite: e.isElite,
      });
    }

    pushEnemyTelegraphs(telegraphs, e, ex, ez);
  }

  // 6. Снаряды (+ точечные источники света для ярких сфер!)
  for (let i = 0; i < state.projectiles.length; i++) {
    const p = state.projectiles[i];
    const pCol: RgbTuple =
      p.colorKind === 0
        ? [0.22, 0.94, 1.0]
        : p.colorKind === 1
          ? [0.92, 0.44, 1.0]
          : p.colorKind === 2
            ? [1.0, 0.24, 0.28]
            : cfg.accentColor;
    const pAngle = Math.atan2(p.vz, p.vx);
    const pq = quatMultiply(
      quat(),
      quatFromAxisAngle(quat(), [0, 1, 0], -pAngle),
      quatFromAxisAngle(quat(), [0, 0, 1], Math.PI * 0.5),
    );
    const s = p.radius * 1.45;
    instances.push({
      mesh: p.fromHero ? 'crystal' : 'orb',
      model: mat4FromTRS(mat4(), [p.x, 1.0, p.z], pq, [s, s, s]),
      material: AetherMaterialId.Emissive,
      color: pCol,
      emissive: 3.1,
      hitFlash: 0,
      chill: 0,
      castShadow: false,
    });
    if (i < 3) {
      addLight(p.x, 1.3, p.z, pCol, 5.2, 1.2);
    }
  }

  // 7. Зоны на полу (Frost Wake, Cinder Trail, Phantom Decoy, Heal Orb)
  for (const z of state.zones) {
    if (z.kind === 'healOrb') {
      const oy = 0.72 + Math.sin(state.elapsedTime * 5 + z.x) * 0.14;
      instances.push({
        mesh: 'orb',
        model: mat4FromTRS(mat4(), [z.x, oy, z.z], UNIT_QUAT, [0.55, 0.55, 0.55]),
        material: AetherMaterialId.Emissive,
        color: [0.26, 1.0, 0.58],
        emissive: 2.9,
        hitFlash: 0,
        chill: 0,
        castShadow: false,
      });
      addLight(z.x, 1.1, z.z, [0.26, 1.0, 0.58], 4.5, 1.1);
    } else if (z.kind === 'decoy') {
      instances.push({
        mesh: 'heroBody',
        model: mat4FromTRS(mat4(), [z.x, 0.1, z.z], heroQ, [0.92, 0.92, 0.92]),
        material: AetherMaterialId.Emissive,
        color: [0.76, 0.48, 1.0],
        emissive: 2.4,
        hitFlash: 0,
        chill: 0,
        castShadow: false,
      });
      telegraphs.push({
        kind: 'circle',
        x: z.x,
        z: z.z,
        angle: 0,
        radius: z.radius,
        width: 0,
        progress: 1 - z.lifeTicks / Math.max(1, z.maxLife),
        color: [0.76, 0.48, 1.0],
      });
    } else {
      const col: RgbTuple = z.kind === 'frost' ? [0.32, 0.82, 1.0] : [1.0, 0.42, 0.12];
      telegraphs.push({
        kind: 'circle',
        x: z.x,
        z: z.z,
        angle: 0,
        radius: z.radius,
        width: 0,
        progress: Math.min(1, z.lifeTicks / Math.max(1, z.maxLife)),
        color: col,
      });
    }
  }

  // 8. Боевые FX (слеши, молнии/лучи, частицы)
  const slashes: AetherSlashArc[] = state.slashes.map((s) => ({
    x: s.x,
    y: 0.95,
    z: s.z,
    angle: s.angle,
    radius: s.radius,
    arcSpan: s.arcSpan,
    progress: s.age / Math.max(1, s.maxAge),
    color: s.color,
    heavy: s.heavy,
  }));

  const lightning: AetherLightningArc[] = state.lightning.map((l) => ({
    x0: l.x0,
    y0: l.y0,
    z0: l.z0,
    x1: l.x1,
    y1: l.y1,
    z1: l.z1,
    width: l.width,
    alpha: Math.max(0, 1 - l.age / Math.max(1, l.maxAge)),
    color: l.color,
  }));

  const particles: AetherParticle[] = state.particles.map((p) => ({
    x: p.x,
    y: p.y,
    z: p.z,
    size: p.size * (1 - (p.age / Math.max(1, p.maxAge)) * 0.45),
    r: p.r,
    g: p.g,
    b: p.b,
    alpha: Math.max(0, 1 - p.age / Math.max(1, p.maxAge)),
    emissive: p.emissive,
  }));

  // Выбираем до 12 самых близких и приоритетных источников света вокруг камеры
  candidateLights.sort((a, b) => a.score - b.score);
  const lights: AetherPointLight[] = [];
  const lightCount = Math.min(MAX_POINT_LIGHTS, candidateLights.length);
  for (let i = 0; i < lightCount; i++) {
    lights.push(candidateLights[i].light);
  }

  const dashReady = h.dashCd === 0 ? 1 : Math.max(0, 1 - h.dashCd / 32);
  const relicChoice =
    state.phase === 'relic' && state.relicChoices
      ? buildRelicChoiceViews(state.relicChoices, state.relicLevels, state.hoveredRelicIndex)
      : null;

  return {
    camera: {
      eye: [camX + CAM_OFFSET_X + shakeX, CAM_OFFSET_Y, camZ + CAM_OFFSET_Z + shakeZ],
      target: [camX + shakeX * 0.6, 0.4, camZ + shakeZ * 0.6],
      up: CAM_UP,
      fovY: CAM_FOV_Y,
      near: CAM_NEAR,
      far: CAM_FAR,
      shake: state.shakeMag,
    },
    arena: {
      biome: state.biome,
      room: state.room,
      halfW: layout.halfW,
      halfD: layout.halfD,
      segments: layout.segments,
      runeCenter: layout.runeCenter,
      hazards: layout.hazards,
      roomCleared: state.phase === 'cleared',
      transitionFlash: Math.min(1, Math.max(0, state.transitionFlash)),
    },
    sunDir: cfg.sunDir,
    instances,
    lights,
    telegraphs,
    slashes,
    lightning,
    particles,
    worldBars,
    portalHints,
    hud: {
      hp: h.hp,
      maxHp: h.maxHp,
      shieldReady: aegisReady,
      aether: h.aether,
      maxAether: h.maxAether,
      dashReady,
      biome: state.biome,
      biomeName: cfg.name,
      roomNumber: state.room + 1,
      score: state.score,
      kills: state.kills,
      comboStep: h.comboStep,
      enemiesLeft: state.enemies.length,
      boss: bossHud,
      ownedRelics: buildOwnedRelicsView(state.relicLevels),
      relicChoice,
      bannerText: state.bannerTicks > 0 ? state.bannerText : '',
      bannerAlpha: Math.min(1, state.bannerTicks / 30),
      hitFlash: Math.min(1, Math.max(0, h.hurtFlash / 16)),
      healFlash: Math.min(1, Math.max(0, h.healFlash / 22)),
    },
    elapsedTime: state.elapsedTime,
  };
}

function projectToScreen(p: ReadonlyVec3, vp: Mat4): [number, number] | null {
  const x = p[0];
  const y = p[1];
  const z = p[2];
  const w = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  if (w <= 0.1) return null;
  const ndcX = (vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w;
  const ndcY = (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w;
  return [(ndcX * 0.5 + 0.5) * RESOLUTION_WIDTH, (0.5 - ndcY * 0.5) * RESOLUTION_HEIGHT];
}

/** 2D-сегменты каркаса арены, героя, врагов и векторов для «оживающей фотографии» веб-плеера. */
export function buildAetherDebugOverlayGeometry(state: AetherState): Float32Array {
  const layout = generateRoomLayout(state.seed, state.biome, state.room);
  const eye: [number, number, number] = [
    state.camX + CAM_OFFSET_X,
    CAM_OFFSET_Y,
    state.camZ + CAM_OFFSET_Z,
  ];
  const target: [number, number, number] = [state.camX, 0.4, state.camZ];
  const view = mat4LookAt(mat4(), eye, target, CAM_UP);
  const proj = mat4Perspective(
    mat4(),
    CAM_FOV_Y,
    RESOLUTION_WIDTH / RESOLUTION_HEIGHT,
    CAM_NEAR,
    CAM_FAR,
  );
  const vp = mat4Multiply(mat4(), proj, view);

  const segs: number[] = [];
  const push3D = (a: ReadonlyVec3, b: ReadonlyVec3): void => {
    const s0 = projectToScreen(a, vp);
    const s1 = projectToScreen(b, vp);
    if (!s0 || !s1) return;
    segs.push(s0[0], s0[1], s1[0], s1[1]);
  };

  // Контуры всех сегментов пола локации
  for (let i = 0; i < layout.segments.length; i++) {
    const s = layout.segments[i];
    push3D([s.x - s.hw, 0.05, s.z - s.hd], [s.x + s.hw, 0.05, s.z - s.hd]);
    push3D([s.x + s.hw, 0.05, s.z - s.hd], [s.x + s.hw, 0.05, s.z + s.hd]);
    push3D([s.x + s.hw, 0.05, s.z + s.hd], [s.x - s.hw, 0.05, s.z + s.hd]);
    push3D([s.x - s.hw, 0.05, s.z + s.hd], [s.x - s.hw, 0.05, s.z - s.hd]);
  }

  // Герой и вектор взгляда
  const h = state.hero;
  push3D([h.x, 0.1, h.z], [h.x, 1.8, h.z]);
  push3D([h.x, 1.0, h.z], [h.x + Math.cos(h.facing) * 2.4, 1.0, h.z + Math.sin(h.facing) * 2.4]);

  // Линии от героя к активным врагам
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    push3D([e.x, 0.1, e.z], [e.x, e.isBoss ? 3.2 : 1.9, e.z]);
    push3D([h.x, 0.4, h.z], [e.x, 0.4, e.z]);
  }

  return new Float32Array(segs);
}
