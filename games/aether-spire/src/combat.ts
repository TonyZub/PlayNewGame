/**
 * Детерминированная боевая симуляция Aether Spire (fixed-timestep 1/60):
 *  - изометрическое управление (ПК: WASD + прицел лучом мыши + LMB/RMB/Space; тач: авто-прицел);
 *  - 3-ударное комбо клинком с hit-stop и screen-shake, Эфирный залп, Рывок с i-frames;
 *  - 6 типов врагов + элиты + 3 многофазных босса с чёткими телеграфами атак на полу;
 *  - реальные комбинируемые синергии всех 16 реликвий, Алтарь выбора 1 из 3 и 2 портала.
 */

import { mulberry32, type InputSnapshot, type Prng } from '@playnewgame/cartridge-core';
import {
  mat4,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
} from '@playnewgame/proc-kit/math3d';
import {
  DEFAULT_SPIRE_SEED,
  clampToFloorSegments,
  generateRoomLayout,
  getBiomeConfig,
  getNextPortalRewards,
  getWaveSpawns,
  isInsideFloorSegments,
} from './biomes';
import {
  RELIC_AEGIS_SHIELD,
  RELIC_AETHER_SURGE,
  RELIC_CHAIN_LIGHTNING,
  RELIC_CINDER_TRAIL,
  RELIC_DASH_NOVA,
  RELIC_EXECUTIONER,
  RELIC_FROST_WAKE,
  RELIC_IRON_WILL,
  RELIC_ORBITING_BLADES,
  RELIC_PHANTOM_STEP,
  RELIC_PRISM_SPLIT,
  RELIC_RICOCHET_BOLT,
  RELIC_SOLAR_CLEAVE,
  RELIC_SOUL_HARVEST,
  RELIC_TWIN_STRIKE,
  RELIC_VAMPIRIC_EDGE,
  getRelicDef,
  relicLevel,
  rollRelicChoices,
} from './relics';
import {
  BIOME_COUNT,
  MAX_AETHER_REVIVES,
  RELIC_CARD_RECTS,
  RELIC_COUNT,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  ROOMS_PER_BIOME,
  f32,
  type AetherSoundEvent,
  type AetherState,
  type BiomeId,
  type EnemyArchetype,
  type EnemyState,
  type PortalReward,
  type RelicId,
  type RgbTuple,
  type RoomLayout,
} from './types';

// Параметры изометрической 3D-камеры (разделяются с scene.ts для точного рейкаста мыши)
export const CAM_OFFSET_X = 4.2;
export const CAM_OFFSET_Y = 14.2;
export const CAM_OFFSET_Z = 13.4;
export const CAM_FOV_Y = 0.72;
export const CAM_NEAR = 0.5;
export const CAM_FAR = 75;
export const CAM_UP: readonly [number, number, number] = [0, 1, 0];

// Экранно-выровненный базис движения в плоскости XZ (W = вверх по экрану, D = вправо)
const CAM_XZ_LEN = Math.hypot(CAM_OFFSET_X, CAM_OFFSET_Z);
const ISO_FWD_X = -CAM_OFFSET_X / CAM_XZ_LEN;
const ISO_FWD_Z = -CAM_OFFSET_Z / CAM_XZ_LEN;
const ISO_RIGHT_X = CAM_OFFSET_Z / CAM_XZ_LEN;
const ISO_RIGHT_Z = -CAM_OFFSET_X / CAM_XZ_LEN;

const HERO_RADIUS = 0.55;
const HERO_MOVE_SPEED = 7.4;
const HERO_DASH_SPEED = 18.8;
const MAX_PARTICLES = 220;
export const AGGRO_RADIUS = 11.2;
const AGGRO_SQUAD_RADIUS = 6.8;

// Биты prevKeysMask для детерминированного фронта нажатий (edge-trigger)
const KEY_BIT_ATTACK = 1 << 0;
const KEY_BIT_CAST = 1 << 1;
const KEY_BIT_DASH = 1 << 2;
const KEY_BIT_1 = 1 << 3;
const KEY_BIT_2 = 1 << 4;
const KEY_BIT_3 = 1 << 5;

const TAU = Math.PI * 2;

export function wrapAngle(a: number): number {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  if (r < -Math.PI) r += TAU;
  return r;
}

function angleDiff(a: number, b: number): number {
  return Math.abs(wrapAngle(a - b));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Проецирует нормализованную точку курсора (0..1) на плоскость `y = 0.7` в мировых координатах. */
function raycastPointerToGround(
  camX: number,
  camZ: number,
  pointerX: number,
  pointerY: number,
  aspect = RESOLUTION_WIDTH / RESOLUTION_HEIGHT,
): [number, number] | null {
  const eye: [number, number, number] = [camX + CAM_OFFSET_X, CAM_OFFSET_Y, camZ + CAM_OFFSET_Z];
  const target: [number, number, number] = [camX, 0.4, camZ];
  const view = mat4LookAt(mat4(), eye, target, CAM_UP);
  const proj = mat4Perspective(mat4(), CAM_FOV_Y, aspect, CAM_NEAR, CAM_FAR);
  const vp = mat4Multiply(mat4(), proj, view);
  const inv = mat4Invert(mat4(), vp);
  if (!inv) return null;

  const ndcX = pointerX * 2 - 1;
  const ndcY = 1 - pointerY * 2;
  const unproject = (ndcZ: number): [number, number, number] => {
    const x = inv[0] * ndcX + inv[4] * ndcY + inv[8] * ndcZ + inv[12];
    const y = inv[1] * ndcX + inv[5] * ndcY + inv[9] * ndcZ + inv[13];
    const z = inv[2] * ndcX + inv[6] * ndcY + inv[10] * ndcZ + inv[14];
    const w = inv[3] * ndcX + inv[7] * ndcY + inv[11] * ndcZ + inv[15] || 1;
    return [x / w, y / w, z / w];
  };

  const nearPt = unproject(-1);
  const farPt = unproject(1);
  const dy = farPt[1] - nearPt[1];
  if (Math.abs(dy) < 1e-5) return null;
  const t = (0.7 - nearPt[1]) / dy;
  if (t < 0) return null;
  return [nearPt[0] + (farPt[0] - nearPt[0]) * t, nearPt[2] + (farPt[2] - nearPt[2]) * t];
}

function getEnemyBaseStats(
  archetype: EnemyArchetype,
  biome: BiomeId,
  isElite: boolean,
): { hp: number; radius: number; isBoss: boolean } {
  // Сбалансированный рост живучести по биомам (1.0 -> 1.35 -> 1.85), всё строго <= 2047 (11 бит в serialize.ts)
  const biomeScale = biome === 0 ? 1.0 : biome === 1 ? 1.35 : 1.85;
  let hp = 44;
  let radius = 0.62;
  let isBoss = false;
  switch (archetype) {
    case 'skitter':
      hp = Math.round(38 * biomeScale);
      radius = 0.54;
      break;
    case 'sentinel':
      hp = Math.round(86 * biomeScale);
      radius = 0.72;
      break;
    case 'arcanist':
      hp = Math.round(58 * biomeScale);
      radius = 0.6;
      break;
    case 'obelisk':
      hp = Math.round(82 * biomeScale);
      radius = 0.74;
      break;
    case 'reaper':
      hp = Math.round(68 * biomeScale);
      radius = 0.6;
      break;
    case 'bossWarden':
      hp = 510;
      radius = 1.25;
      isBoss = true;
      break;
    case 'bossColossus':
      hp = 780;
      radius = 1.38;
      isBoss = true;
      break;
    case 'bossArchon':
      hp = 1120;
      radius = 1.25;
      isBoss = true;
      break;
  }
  if (isElite && !isBoss) {
    hp = Math.round(hp * 1.7);
    radius *= 1.15;
  }
  return { hp, radius, isBoss };
}

export function getEnemyRadius(e: EnemyState): number {
  return getEnemyBaseStats(e.archetype, 0, e.isElite).radius;
}

function makeRng(state: AetherState): Prng {
  return mulberry32(state.rngState);
}

function commitRng(state: AetherState, rng: Prng): void {
  state.rngState = rng.state >>> 0;
}

function pushParticle(
  state: AetherState,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  size: number,
  color: RgbTuple,
  emissive: number,
  maxAge: number,
): void {
  if (state.particles.length >= MAX_PARTICLES) {
    state.particles.shift();
  }
  state.particles.push({
    x: f32(x),
    y: f32(y),
    z: f32(z),
    vx: f32(vx),
    vy: f32(vy),
    vz: f32(vz),
    size: f32(size),
    r: color[0],
    g: color[1],
    b: color[2],
    emissive,
    age: 0,
    maxAge,
  });
}

function burstParticles(
  state: AetherState,
  rng: Prng,
  x: number,
  y: number,
  z: number,
  count: number,
  speed: number,
  size: number,
  color: RgbTuple,
  emissive = 2.2,
  maxAge = 24,
): void {
  for (let i = 0; i < count; i++) {
    const a = rng.next() * TAU;
    const s = speed * (0.4 + rng.next() * 0.8);
    pushParticle(
      state,
      x,
      y,
      z,
      Math.cos(a) * s,
      1.8 + rng.next() * 3.4,
      Math.sin(a) * s,
      size * (0.75 + rng.next() * 0.5),
      color,
      emissive,
      maxAge + rng.int(-4, 6),
    );
  }
}

function resolveArenaCollision(
  x: number,
  z: number,
  radius: number,
  layout: RoomLayout,
): [number, number] {
  const margin = radius + 0.35;
  let [rx, rz] = clampToFloorSegments(x, z, margin, layout.segments);
  for (let i = 0; i < layout.obstacles.length; i++) {
    const ob = layout.obstacles[i];
    const dx = rx - ob.x;
    const dz = rz - ob.z;
    const minDist = radius + ob.radius;
    const dSq = dx * dx + dz * dz;
    if (dSq < minDist * minDist) {
      const d = Math.sqrt(dSq);
      if (d > 1e-4) {
        const push = (minDist - d) / d;
        rx += dx * push;
        rz += dz * push;
      } else {
        rz += minDist;
      }
    }
  }
  [rx, rz] = clampToFloorSegments(rx, rz, margin, layout.segments);
  return [f32(rx), f32(rz)];
}

function createEnemy(
  state: AetherState,
  archetype: EnemyArchetype,
  isElite: boolean,
  x: number,
  z: number,
  rng: Prng,
): EnemyState {
  const stats = getEnemyBaseStats(archetype, state.biome, isElite);
  const id = state.nextEnemyId++;
  return {
    id,
    archetype,
    isElite,
    isBoss: stats.isBoss,
    x: f32(x),
    z: f32(z),
    prevX: f32(x),
    prevZ: f32(z),
    vx: 0,
    vz: 0,
    facing: f32(Math.PI * 0.5), // смотрит на юг (+Z) к герою
    hp: stats.hp,
    maxHp: stats.hp,
    bossPhase: 1,
    // В проходных локациях (room < 3) враги ждут в тактических группах (`idle`) до приближения героя
    aiState: stats.isBoss || state.room === 3 ? 'chase' : 'idle',
    aiTimer: stats.isBoss ? 34 : 16 + rng.int(0, 22),
    attackKind: 0,
    telegraphX: f32(x),
    telegraphZ: f32(z),
    telegraphAngle: f32(Math.PI * 0.5),
    telegraphDuration: 30,
    hitFlash: 0,
    chillTicks: 0,
    burnTicks: 0,
    burnDamageAccum: 0,
    orbitBeamAngle: 0,
  };
}

function spawnWave(state: AetherState, layout: RoomLayout, rng: Prng): void {
  const specs = getWaveSpawns(state.biome, state.room, state.waveIndex, layout);
  for (const sp of specs) {
    const [sx, sz] = resolveArenaCollision(sp.x, sp.z, 0.7, layout);
    const e = createEnemy(state, sp.archetype, sp.isElite, sx, sz, rng);
    state.enemies.push(e);
    burstParticles(
      state,
      rng,
      sx,
      1.0,
      sz,
      e.isBoss ? 18 : 8,
      e.isBoss ? 4.5 : 2.8,
      e.isBoss ? 0.24 : 0.16,
      e.isBoss ? [1.0, 0.28, 0.35] : [0.68, 0.42, 1.0],
      2.6,
      26,
    );
  }
}

function setupRoom(
  state: AetherState,
  biome: BiomeId,
  room: number,
  grantAltarOnClear: boolean,
  rng: Prng,
): void {
  state.biome = biome;
  state.room = room;
  state.waveIndex = 0;
  state.phase = 'combat';
  state.altarActive = false;
  // Алтарь гарантирован в комнате 1-1, в босс-комнатах 1-4 / 2-4 и при заходе в портал 'relic'
  state.altarClaimed = !(grantAltarOnClear || room === 0 || (room === 3 && biome < 2));
  state.relicChoices = null;
  state.hoveredRelicIndex = -1;
  state.enemies = [];
  state.projectiles = [];
  state.zones = [];
  state.slashes = [];
  state.lightning = [];

  const layout = generateRoomLayout(state.seed, biome, room);
  state.hero.x = f32(layout.heroStart[0]);
  state.hero.z = f32(layout.heroStart[1]);
  state.hero.prevX = state.hero.x;
  state.hero.prevZ = state.hero.z;
  state.hero.vx = 0;
  state.hero.vz = 0;
  state.hero.facing = f32(-Math.PI * 0.5); // смотрит на север (-Z) по маршруту локации
  state.hero.dashTicks = 0;
  state.hero.echoSlashTicks = 0;
  state.hero.hurtFlash = 0;
  state.shakeMag = 0;
  state.hitStopTicks = 0;

  // Безопасный старт: в 1-1 враги далеко на мосту (не агрятся до шага вперёд), плюс короткий grace
  state.safeTicks = biome === 0 && room === 0 ? 180 : 36;

  const rewards = getNextPortalRewards(biome, room);
  state.portals = [
    {
      x: f32(layout.portalPositions[0][0]),
      z: f32(layout.portalPositions[0][1]),
      reward: rewards[0],
      active: false,
    },
    {
      x: f32(layout.portalPositions[1][0]),
      z: f32(layout.portalPositions[1][1]),
      reward: rewards[1],
      active: false,
    },
  ];

  if (room === 3) {
    state.camX = f32(state.hero.x * 0.52);
    state.camZ = f32(state.hero.z * 0.48 - 0.7);
  } else {
    state.camX = f32(state.hero.x);
    state.camZ = f32(state.hero.z - 1.4);
  }
  state.prevCamX = state.camX;
  state.prevCamZ = state.camZ;

  spawnWave(state, layout, rng);

  const cfg = getBiomeConfig(biome);
  if (biome === 0 && room === 0) {
    // На витринном стартовом кадре 1-1 оставляем центр чистым (название уже в правом верхнем HUD)
    state.bannerText = '';
    state.bannerTicks = 0;
  } else {
    state.bannerText =
      room === 3 ? `BOSS: ${cfg.bossName}` : `${cfg.name} ${biome + 1}-${room + 1}`;
    state.bannerTicks = 150;
  }
}

/** Создаёт чистое детерминированное начальное состояние забега Aether Spire (Комната 1-1). */
export function createInitialAetherState(seed = DEFAULT_SPIRE_SEED): AetherState {
  const s = seed >>> 0;
  const rng = mulberry32((s ^ 0x517cc1b7) >>> 0);

  const state: AetherState = {
    seed: s,
    status: 'playing',
    phase: 'combat',
    biome: 0,
    room: 0,
    waveIndex: 0,
    tick: 0,
    rngState: rng.state >>> 0,
    elapsedTime: 0,
    safeTicks: 220,
    hitStopTicks: 0,
    shakeMag: 0,
    transitionFlash: 0,
    score: 0,
    kills: 0,
    revivesLeft: MAX_AETHER_REVIVES,
    nextEnemyId: 1,
    hero: {
      x: 0,
      z: f32(5.2),
      prevX: 0,
      prevZ: f32(5.2),
      vx: 0,
      vz: 0,
      facing: f32(-Math.PI * 0.5),
      hp: 100,
      maxHp: 100,
      aether: 3,
      maxAether: 3,
      aetherRegenTicks: 0,
      aetherHitCounter: 0,
      comboStep: 0,
      comboWindowTicks: 0,
      attackCd: 0,
      attackBufferTicks: 0,
      castCd: 0,
      dashTicks: 0,
      dashCd: 0,
      dashDirX: 0,
      dashDirZ: -1,
      invulnTicks: 0,
      aegisCd: 0,
      hurtFlash: 0,
      healFlash: 0,
      walkPhase: 0,
      damageBonusPct: 0,
      orbitAngle: 0,
      echoSlashTicks: 0,
      echoSlashAngle: 0,
      echoSlashDamage: 0,
      echoSlashHeavy: false,
    },
    relicLevels: new Uint8Array(RELIC_COUNT),
    altarActive: false,
    altarClaimed: false,
    relicChoices: null,
    hoveredRelicIndex: -1,
    portals: [
      { x: f32(-4.2), z: f32(-8.25), reward: 'relic', active: false },
      { x: f32(4.2), z: f32(-8.25), reward: 'forge', active: false },
    ],
    enemies: [],
    projectiles: [],
    zones: [],
    camX: 0,
    camZ: f32(1.5),
    prevCamX: 0,
    prevCamZ: f32(1.5),
    bannerText: 'SUNKEN CLOISTER 1-1',
    bannerTicks: 150,
    prevButtons: 0,
    prevKeysMask: 0,
    slashes: [],
    lightning: [],
    particles: [],
  };

  setupRoom(state, 0, 0, true, rng);
  commitRng(state, rng);
  return state;
}

/**
 * Тратит 1 Aether Revive и перезапускает ТЕКУЩУЮ комнату с полным HP/Эфиром
 * и всеми собранными реликвиями и бонусами забега.
 */
export function reviveInCurrentRoom(state: AetherState): boolean {
  if (state.revivesLeft <= 0) return false;
  const rng = makeRng(state);
  const wasAltarClaimed = state.altarClaimed;

  state.revivesLeft = Math.max(0, state.revivesLeft - 1);
  state.status = 'playing';

  const h = state.hero;
  h.hp = h.maxHp;
  h.aether = h.maxAether;
  h.aetherRegenTicks = 0;
  h.aetherHitCounter = 0;
  h.comboStep = 0;
  h.comboWindowTicks = 0;
  h.attackCd = 0;
  h.attackBufferTicks = 0;
  h.castCd = 0;
  h.dashTicks = 0;
  h.dashCd = 0;
  h.invulnTicks = 0;
  h.aegisCd = 0;
  h.hurtFlash = 0;
  h.healFlash = 18;
  h.echoSlashTicks = 0;

  setupRoom(state, state.biome, state.room, !wasAltarClaimed, rng);
  state.altarClaimed = wasAltarClaimed;
  state.safeTicks = state.biome === 0 && state.room === 0 ? 180 : 60;
  state.transitionFlash = f32(0.65);
  state.bannerText = `AETHER REVIVE — ${state.revivesLeft} LEFT`;
  state.bannerTicks = 150;

  commitRng(state, rng);
  canonicalizeAetherState(state);
  return true;
}

/** Приводит все непрерывные float-поля к float32 без -0 для 100% детерминизма сериализации. */
export function canonicalizeAetherState(state: AetherState): void {
  state.elapsedTime = f32(state.elapsedTime);
  state.shakeMag = f32(state.shakeMag);
  state.transitionFlash = f32(state.transitionFlash);
  state.camX = f32(state.camX);
  state.camZ = f32(state.camZ);
  state.prevCamX = f32(state.prevCamX);
  state.prevCamZ = f32(state.prevCamZ);

  const h = state.hero;
  h.x = f32(h.x);
  h.z = f32(h.z);
  h.prevX = f32(h.prevX);
  h.prevZ = f32(h.prevZ);
  h.vx = f32(h.vx);
  h.vz = f32(h.vz);
  h.facing = f32(h.facing);
  h.dashDirX = f32(h.dashDirX);
  h.dashDirZ = f32(h.dashDirZ);
  h.walkPhase = f32(h.walkPhase);
  h.orbitAngle = f32(h.orbitAngle);
  h.echoSlashAngle = f32(h.echoSlashAngle);

  for (const e of state.enemies) {
    e.x = f32(e.x);
    e.z = f32(e.z);
    e.prevX = f32(e.prevX);
    e.prevZ = f32(e.prevZ);
    e.vx = f32(e.vx);
    e.vz = f32(e.vz);
    e.facing = f32(e.facing);
    e.telegraphX = f32(e.telegraphX);
    e.telegraphZ = f32(e.telegraphZ);
    e.telegraphAngle = f32(e.telegraphAngle);
    e.orbitBeamAngle = f32(e.orbitBeamAngle);
  }
  for (const p of state.projectiles) {
    p.x = f32(p.x);
    p.z = f32(p.z);
    p.vx = f32(p.vx);
    p.vz = f32(p.vz);
    p.radius = f32(p.radius);
  }
  for (const z of state.zones) {
    z.x = f32(z.x);
    z.z = f32(z.z);
    z.radius = f32(z.radius);
  }
}

/** Применяет выбранную реликвию (индекс 0..2) или конкретный ID реликвии (удобно для тестов). */
export function grantRelic(
  state: AetherState,
  id: RelicId,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const cur = state.relicLevels[id] ?? 0;
  state.relicLevels[id] = Math.min(3, cur + 1);
  const h = state.hero;

  if (id === RELIC_IRON_WILL) {
    h.maxHp += 25;
    h.hp = Math.min(h.maxHp, h.hp + 25);
    h.healFlash = 18;
  } else if (id === RELIC_AETHER_SURGE) {
    h.maxAether = Math.min(7, h.maxAether + 2);
    h.aether = h.maxAether;
  } else if (id === RELIC_AEGIS_SHIELD) {
    h.aegisCd = 0;
  }

  const def = getRelicDef(id);
  state.bannerText = `RELIC: ${def.name.toUpperCase()}`;
  state.bannerTicks = 140;
  events.push({ type: 'relicPick', intensity: 0.9 });
  burstParticles(state, rng, h.x, 1.3, h.z, 20, 5.2, 0.22, def.color, 3.0, 32);
}

function findNearestEnemy(
  state: AetherState,
  x: number,
  z: number,
  maxDist: number,
  excludeId = -1,
): EnemyState | null {
  let best: EnemyState | null = null;
  let bestDSq = maxDist * maxDist;
  for (const e of state.enemies) {
    if (e.hp <= 0 || e.id === excludeId) continue;
    const dSq = (e.x - x) ** 2 + (e.z - z) ** 2;
    if (dSq < bestDSq) {
      bestDSq = dSq;
      best = e;
    }
  }
  return best;
}

/** Пробуждает тактическую группу ближайших врагов в радиусе AGGRO_SQUAD_RADIUS (без агра всей карты). */
function alertEnemySquad(state: AetherState, cx: number, cz: number, rng: Prng): void {
  const rSq = AGGRO_SQUAD_RADIUS * AGGRO_SQUAD_RADIUS;
  for (let i = 0; i < state.enemies.length; i++) {
    const other = state.enemies[i];
    if (other.hp <= 0 || other.aiState !== 'idle') continue;
    if ((other.x - cx) ** 2 + (other.z - cz) ** 2 <= rSq) {
      other.aiState = 'chase';
      other.aiTimer = 14 + rng.int(0, 14);
    }
  }
}

function damageEnemy(
  state: AetherState,
  e: EnemyState,
  rawDamage: number,
  knockX: number,
  knockZ: number,
  source: 'melee' | 'cast' | 'relic',
  canChain: boolean,
  events: AetherSoundEvent[],
  rng: Prng,
  layout: RoomLayout,
): boolean {
  if (e.hp <= 0) return false;
  if (e.aiState === 'idle') {
    e.aiState = 'chase';
    e.aiTimer = 12;
    alertEnemySquad(state, e.x, e.z, rng);
  }
  const h = state.hero;
  let dmg = rawDamage * (1 + h.damageBonusPct * 0.01);

  // Синергия Executioner: +42% крит по врагам < 40% HP или под замедлением/горением
  const execLv = relicLevel(state.relicLevels, RELIC_EXECUTIONER);
  let isCrit = false;
  if (execLv > 0 && (e.hp <= e.maxHp * 0.4 || e.chillTicks > 0 || e.burnTicks > 0)) {
    dmg *= 1 + 0.42 + (execLv - 1) * 0.18;
    isCrit = true;
  }

  const finalDmg = Math.max(1, Math.round(dmg));
  e.hp = Math.max(0, e.hp - finalDmg);
  e.hitFlash = 10;

  // Отбрасывание (у боссов слабее)
  const kbScale = e.isBoss ? 0.14 : e.isElite ? 0.45 : 0.85;
  const [nx, nz] = resolveArenaCollision(
    e.x + knockX * kbScale,
    e.z + knockZ * kbScale,
    getEnemyRadius(e),
    layout,
  );
  e.x = nx;
  e.z = nz;

  events.push({ type: isCrit ? 'crit' : 'hit', intensity: isCrit ? 0.95 : 0.65 });
  burstParticles(
    state,
    rng,
    e.x,
    1.1,
    e.z,
    isCrit ? 10 : 6,
    isCrit ? 5.2 : 3.6,
    isCrit ? 0.2 : 0.15,
    isCrit ? [1.0, 0.78, 0.2] : [0.95, 0.96, 1.0],
    2.6,
    18,
  );

  // Синергия Chain Lightning (от melee и cast)
  const chainLv = relicLevel(state.relicLevels, RELIC_CHAIN_LIGHTNING);
  if (canChain && chainLv > 0) {
    let cur = e;
    const hitIds = new Set<number>([e.id]);
    const jumps = 1 + chainLv;
    for (let j = 0; j < jumps; j++) {
      let next: EnemyState | null = null;
      let bestSq = 5.8 * 5.8;
      for (const cand of state.enemies) {
        if (cand.hp <= 0 || hitIds.has(cand.id)) continue;
        const dSq = (cand.x - cur.x) ** 2 + (cand.z - cur.z) ** 2;
        if (dSq < bestSq) {
          bestSq = dSq;
          next = cand;
        }
      }
      if (!next) break;
      hitIds.add(next.id);
      state.lightning.push({
        x0: cur.x,
        y0: 1.15,
        z0: cur.z,
        x1: next.x,
        y1: 1.15,
        z1: next.z,
        width: 0.16,
        age: 0,
        maxAge: 10,
        color: [0.42, 0.9, 1.0],
      });
      events.push({ type: 'lightning', intensity: 0.55 });
      damageEnemy(state, next, 10 + (chainLv - 1) * 4, 0, 0, 'relic', false, events, rng, layout);
      cur = next;
    }
  }

  // Переходы фаз босса
  if (e.isBoss && e.hp > 0) {
    const ratio = e.hp / e.maxHp;
    const maxPhase = getBiomeConfig(state.biome).bossPhases;
    const targetPhase =
      maxPhase === 3 ? (ratio <= 0.34 ? 3 : ratio <= 0.67 ? 2 : 1) : ratio <= 0.55 ? 2 : 1;
    if (targetPhase > e.bossPhase) {
      e.bossPhase = targetPhase;
      e.aiState = 'recover';
      e.aiTimer = 28;
      state.shakeMag = Math.max(state.shakeMag, 0.55);
      state.bannerText = `${getBiomeConfig(state.biome).bossName} — PHASE ${targetPhase}`;
      state.bannerTicks = 130;
      events.push({ type: 'bossRoar', intensity: 1.0 });
      burstParticles(state, rng, e.x, 1.6, e.z, 26, 6.5, 0.26, [1.0, 0.38, 0.22], 3.2, 34);
    }
  }

  // Смерть врага
  if (e.hp === 0) {
    state.kills++;
    state.score += e.isBoss ? 1200 : e.isElite ? 260 : 100;
    events.push({ type: 'kill', intensity: e.isBoss ? 1.0 : 0.7 });
    burstParticles(
      state,
      rng,
      e.x,
      1.0,
      e.z,
      e.isBoss ? 36 : 14,
      e.isBoss ? 7.2 : 4.5,
      e.isBoss ? 0.28 : 0.2,
      e.isElite ? [1.0, 0.82, 0.25] : [0.95, 0.32, 0.38],
      2.8,
      28,
    );

    // Элиты роняют сферу лечения (+14 HP)
    if (e.isElite && !e.isBoss) {
      state.zones.push({
        kind: 'healOrb',
        x: e.x,
        z: e.z,
        radius: 0.9,
        lifeTicks: 600,
        maxLife: 600,
        damage: 14,
      });
    }

    // Синергия Vampiric Edge: убийство лечит героя (+3 HP за уровень)
    const vampLv = relicLevel(state.relicLevels, RELIC_VAMPIRIC_EDGE);
    if (vampLv > 0) {
      h.hp = Math.min(h.maxHp, h.hp + 3 * vampLv);
      h.healFlash = 10;
    }

    // Синергия Soul Harvest: убитый враг взрывается и даёт +1 Эфир
    const soulLv = relicLevel(state.relicLevels, RELIC_SOUL_HARVEST);
    if (soulLv > 0) {
      h.aether = Math.min(h.maxAether, h.aether + 1);
      events.push({ type: 'nova', intensity: 0.65 });
      burstParticles(state, rng, e.x, 0.9, e.z, 14, 5.2, 0.22, [0.28, 1.0, 0.68], 3.0, 22);
      const novaR = 3.2;
      for (const other of state.enemies) {
        if (other.hp <= 0 || other.id === e.id) continue;
        const dx = other.x - e.x;
        const dz = other.z - e.z;
        const d = Math.hypot(dx, dz);
        if (d <= novaR + getEnemyRadius(other)) {
          damageEnemy(
            state,
            other,
            14 + (soulLv - 1) * 5,
            d > 0.01 ? dx / d : 0,
            d > 0.01 ? dz / d : 0,
            'relic',
            false,
            events,
            rng,
            layout,
          );
        }
      }
    }

    if (source === 'melee' && e.isBoss) {
      state.hitStopTicks = Math.max(state.hitStopTicks, 6);
      state.shakeMag = Math.max(state.shakeMag, 0.7);
    }
    return true;
  }

  return false;
}

function damageHero(
  state: AetherState,
  rawDamage: number,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const h = state.hero;
  if (state.status !== 'playing' || state.safeTicks > 0 || h.invulnTicks > 0) return;

  // Синергия Aegis Shield: поглощает 1 удар каждые 18 секунд
  const aegisLv = relicLevel(state.relicLevels, RELIC_AEGIS_SHIELD);
  if (aegisLv > 0 && h.aegisCd === 0) {
    h.aegisCd = Math.max(600, 1080 - (aegisLv - 1) * 210);
    h.invulnTicks = 20;
    state.shakeMag = Math.max(state.shakeMag, 0.26);
    events.push({ type: 'shieldBreak', intensity: 0.85 });
    burstParticles(state, rng, h.x, 1.1, h.z, 18, 5.4, 0.22, [0.95, 0.88, 0.42], 3.0, 24);
    return;
  }

  // Синергия Iron Will: -14% входящего урона (до -35%)
  const ironLv = relicLevel(state.relicLevels, RELIC_IRON_WILL);
  const mult = Math.max(0.65, 1 - ironLv * 0.14);
  const dmg = Math.max(1, Math.round(rawDamage * mult));

  h.hp = Math.max(0, h.hp - dmg);
  h.hurtFlash = 16;
  h.invulnTicks = 18;
  state.shakeMag = Math.max(state.shakeMag, 0.38);
  events.push({ type: 'hurt', intensity: 0.9 });
  burstParticles(state, rng, h.x, 1.0, h.z, 12, 4.4, 0.18, [1.0, 0.2, 0.26], 2.5, 20);

  if (h.hp === 0) {
    state.status = 'gameover';
  }
}

function performMeleeSlash(
  state: AetherState,
  angle: number,
  baseDamage: number,
  baseRange: number,
  baseArc: number,
  heavy: boolean,
  isEcho: boolean,
  events: AetherSoundEvent[],
  rng: Prng,
  layout: RoomLayout,
): void {
  const h = state.hero;
  const solarLv = relicLevel(state.relicLevels, RELIC_SOLAR_CLEAVE);
  const frostLv = relicLevel(state.relicLevels, RELIC_FROST_WAKE);
  const vampLv = relicLevel(state.relicLevels, RELIC_VAMPIRIC_EDGE);

  const range = baseRange * (1 + solarLv * 0.26);
  const arcSpan = Math.min(TAU * 0.85, baseArc * (1 + solarLv * 0.18));
  const halfArc = arcSpan * 0.5;

  const slashColor: RgbTuple = isEcho
    ? [1.0, 0.82, 0.34]
    : solarLv > 0
      ? [1.0, 0.56, 0.18]
      : heavy
        ? [0.28, 0.96, 1.0]
        : [0.62, 0.9, 1.0];

  state.slashes.push({
    x: h.x,
    z: h.z,
    angle: f32(angle),
    radius: f32(range),
    arcSpan: f32(arcSpan),
    age: 0,
    maxAge: heavy ? 14 : 10,
    color: slashColor,
    heavy: heavy || solarLv > 0,
  });
  events.push({ type: heavy ? 'slashHeavy' : 'slash', intensity: heavy ? 0.9 : 0.65 });

  let hitAny = false;
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    const dx = e.x - h.x;
    const dz = e.z - h.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + getEnemyRadius(e)) continue;
    const angToEnemy = Math.atan2(dz, dx);
    if (dist > 0.75 && angleDiff(angToEnemy, angle) > halfArc + 0.18) continue;

    hitAny = true;
    const kx = dist > 0.01 ? (dx / dist) * (heavy ? 0.85 : 0.45) : Math.cos(angle) * 0.5;
    const kz = dist > 0.01 ? (dz / dist) * (heavy ? 0.85 : 0.45) : Math.sin(angle) * 0.5;
    damageEnemy(state, e, baseDamage, kx, kz, 'melee', !isEcho, events, rng, layout);

    if (solarLv > 0 && e.hp > 0) {
      e.burnTicks = Math.max(e.burnTicks, 180);
    }
    if (heavy && frostLv > 0 && e.hp > 0) {
      e.chillTicks = Math.max(e.chillTicks, 160);
    }
  }

  if (hitAny && !isEcho) {
    // Hit-stop и screen-shake на попаданиях (особенно на 3-м ударе комбо!)
    state.hitStopTicks = Math.max(state.hitStopTicks, heavy ? 4 : 1);
    state.shakeMag = Math.max(state.shakeMag, heavy ? 0.42 : 0.14);

    // Восстановление зарядов Эфира в ближнем бою
    h.aetherHitCounter += heavy ? 2 : 1;
    if (h.aetherHitCounter >= 2) {
      h.aetherHitCounter -= 2;
      h.aether = Math.min(h.maxAether, h.aether + 1);
    }

    // Синергия Vampiric Edge на финишере
    if (heavy && vampLv > 0) {
      h.hp = Math.min(h.maxHp, h.hp + 3 * vampLv);
      h.healFlash = 10;
    }
  }

  // Синергия Twin Strike: отложенный призрачный удар
  const twinLv = relicLevel(state.relicLevels, RELIC_TWIN_STRIKE);
  if (!isEcho && twinLv > 0) {
    h.echoSlashTicks = 7;
    h.echoSlashAngle = f32(angle);
    h.echoSlashDamage = Math.round(baseDamage * (0.42 + (twinLv - 1) * 0.12));
    h.echoSlashHeavy = heavy;
  }
}

function performAetherCast(
  state: AetherState,
  angle: number,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const h = state.hero;
  if (h.aether <= 0 || h.castCd > 0) return;

  h.aether--;
  h.castCd = 18;
  const surgeLv = relicLevel(state.relicLevels, RELIC_AETHER_SURGE);
  const splitLv = relicLevel(state.relicLevels, RELIC_PRISM_SPLIT);
  const ricoLv = relicLevel(state.relicLevels, RELIC_RICOCHET_BOLT);

  const splitPenalty = splitLv > 0 ? 0.78 : 1.0;
  const damage = Math.round(25 * (1 + surgeLv * 0.25) * splitPenalty);
  const boltCount = splitLv === 0 ? 1 : splitLv === 1 ? 3 : 5;
  const spread = 0.22;
  const speed = 19.5;
  const bounces = ricoLv > 0 ? 1 + ricoLv : 0;

  for (let i = 0; i < boltCount; i++) {
    const offset = (i - (boltCount - 1) * 0.5) * spread;
    const a = angle + offset;
    state.projectiles.push({
      fromHero: true,
      x: f32(h.x + Math.cos(a) * 0.85),
      z: f32(h.z + Math.sin(a) * 0.85),
      vx: f32(Math.cos(a) * speed),
      vz: f32(Math.sin(a) * speed),
      radius: 0.44,
      damage,
      lifeTicks: 75,
      bouncesLeft: bounces,
      colorKind: splitLv > 0 ? 1 : 0,
      lastHitEnemyId: -1,
    });
  }

  state.shakeMag = Math.max(state.shakeMag, 0.15);
  events.push({ type: 'cast', intensity: 0.8 });
  burstParticles(
    state,
    rng,
    h.x + Math.cos(angle) * 0.9,
    1.1,
    h.z + Math.sin(angle) * 0.9,
    8,
    4.2,
    0.16,
    splitLv > 0 ? [0.92, 0.46, 1.0] : [0.24, 0.92, 1.0],
    2.8,
    14,
  );
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): number {
  const vx = x1 - x0;
  const vz = z1 - z0;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return (px - x0) ** 2 + (pz - z0) ** 2;
  const t = clamp(((px - x0) * vx + (pz - z0) * vz) / lenSq, 0, 1);
  const cx = x0 + vx * t;
  const cz = z0 + vz * t;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

function updateEnemies(
  state: AetherState,
  dt: number,
  layout: RoomLayout,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const h = state.hero;
  const aggroAllowed = state.safeTicks === 0;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    e.prevX = e.x;
    e.prevZ = e.z;
    if (e.chillTicks > 0) e.chillTicks--;

    // Горение от Solar Cleave / Cinder Trail
    if (e.burnTicks > 0 && e.hp > 0) {
      e.burnTicks--;
      e.burnDamageAccum++;
      if (e.burnDamageAccum >= 20) {
        e.burnDamageAccum = 0;
        damageEnemy(state, e, 3, 0, 0, 'relic', false, events, rng, layout);
        pushParticle(state, e.x, 1.2, e.z, 0, 2.2, 0, 0.16, [1.0, 0.48, 0.12], 2.6, 14);
      }
    }

    if (e.hp <= 0) continue;

    const slowMult = e.chillTicks > 0 ? 0.58 : 1.0;
    const eliteTempo = e.isElite ? 0.76 : 1.0;
    const biomeTempo = state.biome === 0 ? 1.0 : state.biome === 1 ? 0.88 : 0.78;
    const dx = h.x - e.x;
    const dz = h.z - e.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const angToHero = Math.atan2(dz, dx);

    // Безопасный старт: враги спокойно стоят на посту, пока тикает safeTicks
    if (!aggroAllowed) {
      e.facing = f32(angToHero);
      continue;
    }

    // Тактический агр группами: враги в `idle` активируются при приближении героя (<= AGGRO_RADIUS)
    if (e.aiState === 'idle') {
      if (dist <= AGGRO_RADIUS) {
        e.aiState = 'chase';
        e.aiTimer = 14 + rng.int(0, 12);
        e.facing = f32(angToHero);
        alertEnemySquad(state, e.x, e.z, rng);
      }
      continue;
    }

    if (e.aiState === 'recover') {
      e.aiTimer--;
      e.vx *= 0.85;
      e.vz *= 0.85;
      if (Math.abs(e.vx) > 0.05 || Math.abs(e.vz) > 0.05) {
        const [nx, nz] = resolveArenaCollision(
          e.x + e.vx * dt,
          e.z + e.vz * dt,
          getEnemyRadius(e),
          layout,
        );
        e.x = nx;
        e.z = nz;
      }
      if (e.aiTimer <= 0) {
        e.aiState = 'chase';
        e.aiTimer = e.isBoss
          ? Math.max(12, 20 - state.biome * 3)
          : Math.max(10, Math.round((20 - state.biome * 3) * eliteTempo));
      }
      continue;
    }

    // Фаза телеграфа атаки ('windup')
    if (e.aiState === 'windup') {
      // Вращающиеся орбитальные лучи Архонта активны прямо во время каста!
      if (e.archetype === 'bossArchon' && e.attackKind === 1) {
        const beamCount = e.bossPhase >= 3 ? 3 : 2;
        const rotSpd = e.bossPhase >= 3 ? 1.38 : 1.05;
        e.orbitBeamAngle = f32(wrapAngle(e.orbitBeamAngle + rotSpd * dt * slowMult));
        // После первых 18 тиков телеграфа лучи наносят урон!
        const activeBeam = e.telegraphDuration - e.aiTimer >= 18;
        if (activeBeam) {
          for (let b = 0; b < beamCount; b++) {
            const ba = e.orbitBeamAngle + (b * TAU) / beamCount;
            const bx1 = e.x + Math.cos(ba) * 14;
            const bz1 = e.z + Math.sin(ba) * 14;
            state.lightning.push({
              x0: e.x,
              y0: 1.4,
              z0: e.z,
              x1: bx1,
              y1: 1.0,
              z1: bz1,
              width: 0.26,
              age: 0,
              maxAge: 2,
              color: [0.84, 0.36, 1.0],
            });
            if (pointToSegmentDistSq(h.x, h.z, e.x, e.z, bx1, bz1) < 0.88 * 0.88) {
              damageHero(state, 19, events, rng);
            }
          }
        }
      }

      e.aiTimer--;
      if (e.aiTimer > 0) continue;

      // Исполнение телеграфированной атаки!
      executeEnemyAttack(state, e, layout, events, rng);
      continue;
    }

    // Фаза преследования / позиционирования ('chase')
    e.facing = f32(angToHero);
    e.aiTimer--;

    let moveSpd = 0;
    let preferredDist = 1.6;
    if (e.archetype === 'skitter') {
      moveSpd = 5.5 + state.biome * 0.45;
      preferredDist = 1.8;
    } else if (e.archetype === 'sentinel') {
      moveSpd = 3.4 + state.biome * 0.3;
      preferredDist = 4.6;
    } else if (e.archetype === 'arcanist') {
      moveSpd = 3.3 + state.biome * 0.25;
      preferredDist = 6.0;
    } else if (e.archetype === 'reaper') {
      moveSpd = 4.6 + state.biome * 0.35;
      preferredDist = 5.2;
    } else if (e.archetype === 'bossWarden') {
      moveSpd = 3.8 + (e.bossPhase - 1) * 0.85;
      preferredDist = 4.2;
    } else if (e.archetype === 'bossColossus') {
      moveSpd = 3.1 + (e.bossPhase - 1) * 0.75;
      preferredDist = 3.9;
    } else if (e.archetype === 'bossArchon') {
      moveSpd = 3.8 + (e.bossPhase - 1) * 0.45;
      preferredDist = 5.6;
    }

    if (moveSpd > 0) {
      let dirMul = 0;
      if (dist > preferredDist + 0.5) dirMul = 1;
      else if (e.archetype === 'arcanist' && dist < preferredDist - 1.2) dirMul = -0.8;
      if (dirMul !== 0) {
        const step = moveSpd * slowMult * dt * dirMul;
        const [nx, nz] = resolveArenaCollision(
          e.x + (dx / dist) * step,
          e.z + (dz / dist) * step,
          getEnemyRadius(e),
          layout,
        );
        e.x = nx;
        e.z = nz;
      }
    }

    // Старт телеграфа атаки
    if (e.aiTimer <= 0) {
      startEnemyWindup(state, e, dist, angToHero, eliteTempo * biomeTempo, layout, rng);
    }
  }

  // Мягкое раздвигание живых врагов, чтобы не слипались в точку
  for (let i = 0; i < state.enemies.length; i++) {
    const a = state.enemies[i];
    if (a.hp <= 0) continue;
    const ra = getEnemyRadius(a);
    for (let j = i + 1; j < state.enemies.length; j++) {
      const b = state.enemies[j];
      if (b.hp <= 0) continue;
      const minD = ra + getEnemyRadius(b);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 1e-5 && dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) * 0.25;
        const nx = (dx / d) * push;
        const nz = (dz / d) * push;
        if (!a.isBoss && a.archetype !== 'obelisk') {
          const [ax, az] = resolveArenaCollision(a.x - nx, a.z - nz, ra, layout);
          a.x = ax;
          a.z = az;
        }
        if (!b.isBoss && b.archetype !== 'obelisk') {
          const [bx, bz] = resolveArenaCollision(b.x + nx, b.z + nz, getEnemyRadius(b), layout);
          b.x = bx;
          b.z = bz;
        }
      }
    }
  }

  // Удаляем мёртвых врагов
  state.enemies = state.enemies.filter((e) => e.hp > 0);
}

function startEnemyWindup(
  state: AetherState,
  e: EnemyState,
  dist: number,
  angToHero: number,
  tempo: number,
  layout: RoomLayout,
  rng: Prng,
): void {
  const h = state.hero;

  if (e.archetype === 'skitter') {
    if (dist > 4.2) {
      e.aiTimer = 10;
      return;
    }
    e.aiState = 'windup';
    e.attackKind = 0;
    e.telegraphDuration = Math.max(13, Math.round(18 * tempo));
    e.aiTimer = e.telegraphDuration;
    e.telegraphX = e.x;
    e.telegraphZ = e.z;
    e.telegraphAngle = f32(angToHero);
    return;
  }

  if (e.archetype === 'sentinel') {
    if (dist > 9.2) {
      e.aiTimer = 12;
      return;
    }
    e.aiState = 'windup';
    e.attackKind = 0;
    e.telegraphDuration = Math.max(20, Math.round(28 * tempo));
    e.aiTimer = e.telegraphDuration;
    e.telegraphX = e.x;
    e.telegraphZ = e.z;
    e.telegraphAngle = f32(angToHero);
    return;
  }

  if (e.archetype === 'arcanist') {
    e.aiState = 'windup';
    e.attackKind = 0;
    e.telegraphDuration = Math.max(18, Math.round(25 * tempo));
    e.aiTimer = e.telegraphDuration;
    e.telegraphX = e.x;
    e.telegraphZ = e.z;
    e.telegraphAngle = f32(angToHero);
    return;
  }

  if (e.archetype === 'obelisk') {
    e.aiState = 'windup';
    e.attackKind = (e.attackKind + 1) % 2;
    e.telegraphDuration = Math.max(22, Math.round((e.attackKind === 0 ? 32 : 34) * tempo));
    e.aiTimer = e.telegraphDuration;
    e.telegraphX = e.x;
    e.telegraphZ = e.z;
    e.telegraphAngle = f32(e.attackKind === 1 ? (state.tick % 2 === 0 ? 0 : Math.PI * 0.25) : 0);
    return;
  }

  if (e.archetype === 'reaper') {
    // Телепортируемся за спину героя с чётким фиолетовым кругом-телеграфом!
    const behindX = h.x - Math.cos(h.facing) * 2.2;
    const behindZ = h.z - Math.sin(h.facing) * 2.2;
    const [tx, tz] = resolveArenaCollision(behindX, behindZ, getEnemyRadius(e), layout);
    burstParticles(state, rng, e.x, 1.1, e.z, 8, 3.2, 0.18, [0.74, 0.32, 1.0], 2.5, 16);
    e.x = tx;
    e.z = tz;
    e.prevX = tx;
    e.prevZ = tz;
    e.facing = f32(Math.atan2(h.z - tz, h.x - tx));
    e.aiState = 'windup';
    e.attackKind = 0;
    e.telegraphDuration = Math.max(18, Math.round(24 * tempo));
    e.aiTimer = e.telegraphDuration;
    e.telegraphX = tx;
    e.telegraphZ = tz;
    e.telegraphAngle = e.facing;
    return;
  }

  // Босс 1: Warden of Tides (2 фазы: кольцевые волны, рывки трезубцем, призыв стражей)
  if (e.archetype === 'bossWarden') {
    const patterns = e.bossPhase >= 2 ? 3 : 2;
    e.attackKind = (e.attackKind + 1) % patterns;
    e.aiState = 'windup';
    e.telegraphX = e.x;
    e.telegraphZ = e.z;
    e.telegraphAngle = f32(angToHero);
    const phaseMul = e.bossPhase >= 2 ? 0.85 : 1.0;
    e.telegraphDuration = Math.round(
      (e.attackKind === 0 ? 32 : e.attackKind === 1 ? 29 : 34) * phaseMul,
    );
    e.aiTimer = e.telegraphDuration;
    return;
  }

  // Босс 2: Cinder Colossus (2 фазы: AoE удар, огненные лучи, метеоры с осколками)
  if (e.archetype === 'bossColossus') {
    const patterns = e.bossPhase >= 2 ? 3 : 2;
    e.attackKind = (e.attackKind + 1) % patterns;
    e.aiState = 'windup';
    e.telegraphAngle = f32(angToHero);
    const phaseMul = e.bossPhase >= 2 ? 0.85 : 1.0;
    if (e.attackKind === 2) {
      e.telegraphX = h.x;
      e.telegraphZ = h.z;
      e.telegraphDuration = Math.round(29 * phaseMul);
    } else {
      e.telegraphX = e.x;
      e.telegraphZ = e.z;
      e.telegraphDuration = Math.round((e.attackKind === 0 ? 32 : 30) * phaseMul);
    }
    e.aiTimer = e.telegraphDuration;
    return;
  }

  // Босс 3: Archon of the Spire (3 фазы: телепорт+веер, орбитальные лучи, пустотные взрывы)
  if (e.archetype === 'bossArchon') {
    const patterns = e.bossPhase >= 2 ? 3 : 2;
    e.attackKind = (e.attackKind + 1) % patterns;
    e.aiState = 'windup';
    if (e.attackKind === 0) {
      const a = rng.next() * TAU;
      const [tx, tz] = resolveArenaCollision(
        Math.cos(a) * 6.5,
        Math.sin(a) * 4.8,
        getEnemyRadius(e),
        layout,
      );
      burstParticles(state, rng, e.x, 1.5, e.z, 12, 4.0, 0.2, [0.76, 0.42, 1.0], 2.8, 18);
      e.x = tx;
      e.z = tz;
      e.prevX = tx;
      e.prevZ = tz;
      e.telegraphX = tx;
      e.telegraphZ = tz;
      e.telegraphAngle = f32(Math.atan2(h.z - tz, h.x - tx));
      e.telegraphDuration = e.bossPhase >= 3 ? 22 : 26;
    } else if (e.attackKind === 1) {
      // Вращающиеся орбитальные лучи (18 тиков телеграф + 86 тиков вращения!)
      e.orbitBeamAngle = f32(angToHero + 0.5);
      e.telegraphX = e.x;
      e.telegraphZ = e.z;
      e.telegraphAngle = e.orbitBeamAngle;
      e.telegraphDuration = 104;
    } else {
      e.telegraphX = h.x;
      e.telegraphZ = h.z;
      e.telegraphAngle = f32(angToHero);
      e.telegraphDuration = e.bossPhase >= 3 ? 24 : 28;
    }
    e.aiTimer = e.telegraphDuration;
  }
}

function executeEnemyAttack(
  state: AetherState,
  e: EnemyState,
  layout: RoomLayout,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const h = state.hero;
  const dirX = Math.cos(e.telegraphAngle);
  const dirZ = Math.sin(e.telegraphAngle);
  const biomeDmgScale = state.biome === 0 ? 1.0 : state.biome === 1 ? 1.16 : 1.32;
  const scaledDmg = (base: number): number => Math.round(base * biomeDmgScale);

  if (e.archetype === 'skitter') {
    const [nx, nz] = resolveArenaCollision(
      e.x + dirX * 3.1,
      e.z + dirZ * 3.1,
      getEnemyRadius(e),
      layout,
    );
    if (pointToSegmentDistSq(h.x, h.z, e.x, e.z, nx, nz) < 1.0 * 1.0) {
      damageHero(state, scaledDmg(e.isElite ? 18 : 13), events, rng);
    }
    e.x = nx;
    e.z = nz;
    e.aiState = 'recover';
    e.aiTimer = 17;
    return;
  }

  if (e.archetype === 'sentinel') {
    const endX = e.x + dirX * 7.4;
    const endZ = e.z + dirZ * 7.4;
    const [nx, nz] = resolveArenaCollision(endX, endZ, getEnemyRadius(e), layout);
    if (pointToSegmentDistSq(h.x, h.z, e.x, e.z, nx, nz) < 1.22 * 1.22) {
      damageHero(state, scaledDmg(e.isElite ? 24 : 18), events, rng);
    }
    e.x = nx;
    e.z = nz;
    state.shakeMag = Math.max(state.shakeMag, 0.24);
    burstParticles(state, rng, nx, 0.8, nz, 10, 3.8, 0.18, [1.0, 0.56, 0.2], 2.2, 18);
    e.aiState = 'recover';
    e.aiTimer = 24;
    return;
  }

  if (e.archetype === 'arcanist') {
    const count = e.isElite ? 6 : state.biome >= 2 ? 5 : 4;
    const projSpd = 12.4 + state.biome * 1.1;
    for (let i = 0; i < count; i++) {
      const a = e.telegraphAngle + (i - (count - 1) * 0.5) * 0.23;
      state.projectiles.push({
        fromHero: false,
        x: f32(e.x + Math.cos(a) * 0.7),
        z: f32(e.z + Math.sin(a) * 0.7),
        vx: f32(Math.cos(a) * projSpd),
        vz: f32(Math.sin(a) * projSpd),
        radius: 0.37,
        damage: scaledDmg(e.isElite ? 16 : 12),
        lifeTicks: 115,
        bouncesLeft: 0,
        colorKind: 2,
        lastHitEnemyId: -1,
      });
    }
    events.push({ type: 'cast', intensity: 0.5, pitch: 0.75 });
    e.aiState = 'recover';
    e.aiTimer = 26;
    return;
  }

  if (e.archetype === 'obelisk') {
    if (e.attackKind === 0) {
      const d = Math.hypot(h.x - e.x, h.z - e.z);
      if (d >= 1.5 && d <= 5.4) {
        damageHero(state, scaledDmg(e.isElite ? 20 : 16), events, rng);
      }
      burstParticles(state, rng, e.x, 0.5, e.z, 16, 6.0, 0.2, [0.95, 0.32, 0.26], 2.6, 20);
      events.push({ type: 'nova', intensity: 0.65 });
    } else {
      const count = e.isElite ? 8 : 6;
      const projSpd = 13.2 + state.biome * 1.0;
      for (let i = 0; i < count; i++) {
        const a = e.telegraphAngle + (i * TAU) / count;
        state.projectiles.push({
          fromHero: false,
          x: f32(e.x + Math.cos(a) * 0.8),
          z: f32(e.z + Math.sin(a) * 0.8),
          vx: f32(Math.cos(a) * projSpd),
          vz: f32(Math.sin(a) * projSpd),
          radius: 0.37,
          damage: scaledDmg(e.isElite ? 16 : 13),
          lifeTicks: 115,
          bouncesLeft: 0,
          colorKind: 2,
          lastHitEnemyId: -1,
        });
      }
    }
    e.aiState = 'recover';
    e.aiTimer = 30;
    return;
  }

  if (e.archetype === 'reaper') {
    const d = Math.hypot(h.x - e.x, h.z - e.z);
    if (d <= 2.65) {
      damageHero(state, scaledDmg(e.isElite ? 22 : 17), events, rng);
    }
    state.slashes.push({
      x: e.x,
      z: e.z,
      angle: e.telegraphAngle,
      radius: 2.6,
      arcSpan: 2.5,
      age: 0,
      maxAge: 10,
      color: [0.88, 0.22, 0.96],
      heavy: false,
    });
    events.push({ type: 'slash', intensity: 0.7, pitch: 0.7 });
    e.aiState = 'recover';
    e.aiTimer = 22;
    return;
  }

  // Босс 1: Warden of Tides
  if (e.archetype === 'bossWarden') {
    if (e.attackKind === 0) {
      // Кольцевая волна + веер брызг
      const outer = e.bossPhase >= 2 ? 8.0 : 6.4;
      const d = Math.hypot(h.x - e.x, h.z - e.z);
      if (d >= 1.5 && d <= outer) {
        damageHero(state, 20, events, rng);
      }
      const bolts = e.bossPhase >= 2 ? 12 : 8;
      for (let i = 0; i < bolts; i++) {
        const a = e.telegraphAngle + (i * TAU) / bolts;
        state.projectiles.push({
          fromHero: false,
          x: f32(e.x + Math.cos(a) * 1.1),
          z: f32(e.z + Math.sin(a) * 1.1),
          vx: f32(Math.cos(a) * 11.6),
          vz: f32(Math.sin(a) * 11.6),
          radius: 0.4,
          damage: 14,
          lifeTicks: 120,
          bouncesLeft: 0,
          colorKind: 3,
          lastHitEnemyId: -1,
        });
      }
      state.shakeMag = Math.max(state.shakeMag, 0.42);
      events.push({ type: 'nova', intensity: 0.9 });
      burstParticles(state, rng, e.x, 0.7, e.z, 24, 7.2, 0.24, [0.18, 0.88, 1.0], 2.8, 24);
    } else if (e.attackKind === 1) {
      // Длинный рывок трезубцем
      const [nx, nz] = resolveArenaCollision(
        e.x + dirX * 10.2,
        e.z + dirZ * 10.2,
        getEnemyRadius(e),
        layout,
      );
      if (pointToSegmentDistSq(h.x, h.z, e.x, e.z, nx, nz) < 1.55 * 1.55) {
        damageHero(state, 23, events, rng);
      }
      e.x = nx;
      e.z = nz;
      state.shakeMag = Math.max(state.shakeMag, 0.38);
      events.push({ type: 'slashHeavy', intensity: 0.85 });
    } else {
      // Фаза 2: приливной удар + призыв 2 стражей + радиальные брызги
      if (Math.hypot(h.x - e.x, h.z - e.z) <= 4.5) {
        damageHero(state, 20, events, rng);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6 + 0.25;
        state.projectiles.push({
          fromHero: false,
          x: f32(e.x + Math.cos(a) * 1.1),
          z: f32(e.z + Math.sin(a) * 1.1),
          vx: f32(Math.cos(a) * 10.8),
          vz: f32(Math.sin(a) * 10.8),
          radius: 0.38,
          damage: 13,
          lifeTicks: 115,
          bouncesLeft: 0,
          colorKind: 3,
          lastHitEnemyId: -1,
        });
      }
      if (state.enemies.length < 5) {
        for (const sign of [-1, 1]) {
          const [sx, sz] = resolveArenaCollision(e.x + sign * 3.0, e.z + 1.5, 0.6, layout);
          state.enemies.push(createEnemy(state, 'skitter', false, sx, sz, rng));
        }
      }
      events.push({ type: 'bossRoar', intensity: 0.85 });
    }
    e.aiState = 'recover';
    e.aiTimer = e.bossPhase >= 2 ? 18 : 26;
    return;
  }

  // Босс 2: Cinder Colossus
  if (e.archetype === 'bossColossus') {
    if (e.attackKind === 0) {
      if (Math.hypot(h.x - e.x, h.z - e.z) <= 5.0) {
        damageHero(state, 24, events, rng);
      }
      const count = e.bossPhase >= 2 ? 14 : 10;
      for (let i = 0; i < count; i++) {
        const a = (i * TAU) / count + 0.25;
        state.projectiles.push({
          fromHero: false,
          x: f32(e.x + Math.cos(a) * 1.3),
          z: f32(e.z + Math.sin(a) * 1.3),
          vx: f32(Math.cos(a) * 12.6),
          vz: f32(Math.sin(a) * 12.6),
          radius: 0.42,
          damage: 16,
          lifeTicks: 120,
          bouncesLeft: 0,
          colorKind: 3,
          lastHitEnemyId: -1,
        });
      }
      state.shakeMag = Math.max(state.shakeMag, 0.54);
      events.push({ type: 'nova', intensity: 1.0 });
      burstParticles(state, rng, e.x, 0.9, e.z, 28, 7.6, 0.28, [1.0, 0.45, 0.12], 3.2, 28);
    } else if (e.attackKind === 1) {
      // Огненный луч (в Фазе 2 — веер из 3 лучей!)
      const offsets = e.bossPhase >= 2 ? [-0.34, 0, 0.34] : [0];
      for (const off of offsets) {
        const ba = e.telegraphAngle + off;
        const bx1 = e.x + Math.cos(ba) * 13.0;
        const bz1 = e.z + Math.sin(ba) * 13.0;
        state.lightning.push({
          x0: e.x,
          y0: 1.5,
          z0: e.z,
          x1: bx1,
          y1: 0.9,
          z1: bz1,
          width: 0.44,
          age: 0,
          maxAge: 14,
          color: [1.0, 0.48, 0.14],
        });
        if (pointToSegmentDistSq(h.x, h.z, e.x, e.z, bx1, bz1) < 1.28 * 1.28) {
          damageHero(state, 26, events, rng);
        }
      }
      state.shakeMag = Math.max(state.shakeMag, 0.42);
      events.push({ type: 'lightning', intensity: 0.95 });
    } else {
      // Падающие метеоры по области телеграфа + 6 огненных осколков во все стороны
      if (Math.hypot(h.x - e.telegraphX, h.z - e.telegraphZ) <= 3.2) {
        damageHero(state, 22, events, rng);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        state.projectiles.push({
          fromHero: false,
          x: f32(e.telegraphX + Math.cos(a) * 0.5),
          z: f32(e.telegraphZ + Math.sin(a) * 0.5),
          vx: f32(Math.cos(a) * 10.6),
          vz: f32(Math.sin(a) * 10.6),
          radius: 0.36,
          damage: 15,
          lifeTicks: 100,
          bouncesLeft: 0,
          colorKind: 3,
          lastHitEnemyId: -1,
        });
      }
      burstParticles(
        state,
        rng,
        e.telegraphX,
        0.5,
        e.telegraphZ,
        22,
        6.2,
        0.26,
        [1.0, 0.38, 0.1],
        3.2,
        24,
      );
      state.shakeMag = Math.max(state.shakeMag, 0.44);
      events.push({ type: 'nova', intensity: 0.85 });
    }
    e.aiState = 'recover';
    e.aiTimer = e.bossPhase >= 2 ? 19 : 28;
    return;
  }

  // Босс 3: Archon of the Spire (3 фазы)
  if (e.archetype === 'bossArchon') {
    if (e.attackKind === 0) {
      const bolts = e.bossPhase >= 3 ? 16 : e.bossPhase === 2 ? 12 : 10;
      for (let i = 0; i < bolts; i++) {
        const a = e.telegraphAngle + (i * TAU) / bolts;
        state.projectiles.push({
          fromHero: false,
          x: f32(e.x + Math.cos(a) * 1.1),
          z: f32(e.z + Math.sin(a) * 1.1),
          vx: f32(Math.cos(a) * 13.6),
          vz: f32(Math.sin(a) * 13.6),
          radius: 0.4,
          damage: 17,
          lifeTicks: 130,
          bouncesLeft: 0,
          colorKind: 3,
          lastHitEnemyId: -1,
        });
      }
      events.push({ type: 'cast', intensity: 0.95 });
    } else if (e.attackKind === 2) {
      if (Math.hypot(h.x - e.telegraphX, h.z - e.telegraphZ) <= 3.2) {
        damageHero(state, 23, events, rng);
      }
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8 + 0.2;
        state.projectiles.push({
          fromHero: false,
          x: f32(e.telegraphX + Math.cos(a) * 0.5),
          z: f32(e.telegraphZ + Math.sin(a) * 0.5),
          vx: f32(Math.cos(a) * 11.4),
          vz: f32(Math.sin(a) * 11.4),
          radius: 0.36,
          damage: 15,
          lifeTicks: 110,
          bouncesLeft: 0,
          colorKind: 3,
          lastHitEnemyId: -1,
        });
      }
      burstParticles(
        state,
        rng,
        e.telegraphX,
        0.6,
        e.telegraphZ,
        24,
        6.5,
        0.24,
        [0.82, 0.4, 1.0],
        3.2,
        24,
      );
      state.shakeMag = Math.max(state.shakeMag, 0.42);
      events.push({ type: 'nova', intensity: 0.95 });
    }
    e.aiState = 'recover';
    e.aiTimer = e.bossPhase >= 3 ? 14 : e.bossPhase === 2 ? 19 : 24;
  }
}

function updateProjectiles(
  state: AetherState,
  dt: number,
  layout: RoomLayout,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const h = state.hero;
  const kept: typeof state.projectiles = [];

  for (let i = 0; i < state.projectiles.length; i++) {
    const p = state.projectiles[i];
    const prevX = p.x;
    const prevZ = p.z;
    p.x = f32(p.x + p.vx * dt);
    p.z = f32(p.z + p.vz * dt);
    p.lifeTicks--;
    if (p.lifeTicks <= 0) continue;

    // Столкновение с границами сегментов пола (с поддержкой Ricochet Bolt!)
    if (!isInsideFloorSegments(p.x, p.z, 0.35, layout.segments)) {
      if (p.bouncesLeft > 0) {
        const xOk = isInsideFloorSegments(p.x, prevZ, 0.35, layout.segments);
        const zOk = isInsideFloorSegments(prevX, p.z, 0.35, layout.segments);
        if (!xOk) p.vx = f32(-p.vx);
        if (!zOk) p.vz = f32(-p.vz);
        if (xOk && zOk) {
          p.vx = f32(-p.vx);
          p.vz = f32(-p.vz);
        }
        const [cx, cz] = clampToFloorSegments(p.x, p.z, 0.4, layout.segments);
        p.x = f32(cx);
        p.z = f32(cz);
        p.bouncesLeft--;
      } else {
        burstParticles(state, rng, p.x, 0.9, p.z, 4, 2.5, 0.14, [0.4, 0.85, 1.0], 2.2, 12);
        continue;
      }
    }

    // Столкновение с колоннами/наковальнями
    let obstacleHit = false;
    for (let o = 0; o < layout.obstacles.length; o++) {
      const ob = layout.obstacles[o];
      if (ob.mesh === 'brazier') continue; // снаряды пролетают над низкими жаровнями
      const r = ob.radius + p.radius * 0.5;
      if ((p.x - ob.x) ** 2 + (p.z - ob.z) ** 2 < r * r) {
        obstacleHit = true;
        break;
      }
    }
    if (obstacleHit) {
      burstParticles(state, rng, p.x, 0.9, p.z, 4, 2.5, 0.14, [0.9, 0.72, 0.4], 2.0, 12);
      continue;
    }

    if (p.fromHero) {
      let consumed = false;
      for (const e of state.enemies) {
        if (e.hp <= 0 || e.id === p.lastHitEnemyId) continue;
        const r = getEnemyRadius(e) + p.radius;
        if ((p.x - e.x) ** 2 + (p.z - e.z) ** 2 <= r * r) {
          const spd = Math.hypot(p.vx, p.vz) || 1;
          damageEnemy(
            state,
            e,
            p.damage,
            (p.vx / spd) * 0.45,
            (p.vz / spd) * 0.45,
            'cast',
            true,
            events,
            rng,
            layout,
          );
          if (p.bouncesLeft > 0) {
            p.bouncesLeft--;
            p.lastHitEnemyId = e.id;
            const next = findNearestEnemy(state, p.x, p.z, 10, e.id);
            if (next) {
              const ang = Math.atan2(next.z - p.z, next.x - p.x);
              p.vx = f32(Math.cos(ang) * spd);
              p.vz = f32(Math.sin(ang) * spd);
            } else {
              p.vx = f32(-p.vx);
              p.vz = f32(-p.vz);
            }
          } else {
            consumed = true;
          }
          break;
        }
      }
      if (!consumed) kept.push(p);
    } else {
      // Вражеский снаряд -> проверка попадания по герою (i-frames рывка проходят насквозь!)
      const r = HERO_RADIUS + p.radius;
      if ((p.x - h.x) ** 2 + (p.z - h.z) ** 2 <= r * r) {
        if (h.invulnTicks === 0 && state.safeTicks === 0) {
          damageHero(state, p.damage, events, rng);
          continue;
        }
      }
      kept.push(p);
    }
  }

  state.projectiles = kept;
}

function updateZones(
  state: AetherState,
  layout: RoomLayout,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const h = state.hero;
  const kept: typeof state.zones = [];

  for (const z of state.zones) {
    z.lifeTicks--;
    if (z.kind === 'healOrb') {
      if ((h.x - z.x) ** 2 + (h.z - z.z) ** 2 <= (z.radius + HERO_RADIUS) ** 2) {
        h.hp = Math.min(h.maxHp, h.hp + z.damage);
        h.healFlash = 14;
        events.push({ type: 'heal', intensity: 0.8 });
        burstParticles(state, rng, h.x, 1.0, h.z, 12, 3.8, 0.18, [0.28, 1.0, 0.6], 2.8, 18);
        continue;
      }
      if (z.lifeTicks > 0) kept.push(z);
      continue;
    }

    if (z.kind === 'frost') {
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        if ((e.x - z.x) ** 2 + (e.z - z.z) ** 2 <= (z.radius + getEnemyRadius(e)) ** 2) {
          e.chillTicks = Math.max(e.chillTicks, 90);
          if (z.lifeTicks % 24 === 0) {
            damageEnemy(state, e, z.damage, 0, 0, 'relic', false, events, rng, layout);
          }
        }
      }
      if (z.lifeTicks > 0) kept.push(z);
      continue;
    }

    if (z.kind === 'cinder') {
      if (z.lifeTicks % 18 === 0) {
        for (const e of state.enemies) {
          if (e.hp <= 0) continue;
          if ((e.x - z.x) ** 2 + (e.z - z.z) ** 2 <= (z.radius + getEnemyRadius(e)) ** 2) {
            e.burnTicks = Math.max(e.burnTicks, 100);
            damageEnemy(state, e, z.damage, 0, 0, 'relic', false, events, rng, layout);
          }
        }
      }
      if (z.lifeTicks > 0) kept.push(z);
      continue;
    }

    if (z.kind === 'decoy') {
      if (z.lifeTicks <= 0) {
        events.push({ type: 'nova', intensity: 0.75 });
        burstParticles(state, rng, z.x, 1.0, z.z, 16, 5.4, 0.22, [0.78, 0.48, 1.0], 3.0, 22);
        for (const e of state.enemies) {
          if (e.hp <= 0) continue;
          if ((e.x - z.x) ** 2 + (e.z - z.z) ** 2 <= (z.radius + getEnemyRadius(e)) ** 2) {
            damageEnemy(state, e, z.damage, 0, 0, 'relic', false, events, rng, layout);
          }
        }
        continue;
      }
      kept.push(z);
    }
  }

  state.zones = kept;
}

function updateVisualFx(state: AetherState, dt: number): void {
  state.slashes = state.slashes.filter((s) => {
    s.age++;
    return s.age <= s.maxAge;
  });
  state.lightning = state.lightning.filter((l) => {
    l.age++;
    return l.age <= l.maxAge;
  });
  const keptParticles: typeof state.particles = [];
  for (const p of state.particles) {
    p.age++;
    if (p.age > p.maxAge) continue;
    p.x = f32(p.x + p.vx * dt);
    p.y = f32(Math.max(0.05, p.y + p.vy * dt));
    p.z = f32(p.z + p.vz * dt);
    p.vy = f32(p.vy - 9.8 * dt);
    keptParticles.push(p);
  }
  state.particles = keptParticles;
}

function applyPortalTransition(
  state: AetherState,
  reward: PortalReward,
  events: AetherSoundEvent[],
  rng: Prng,
): void {
  const h = state.hero;
  events.push({ type: 'portalEnter', intensity: 0.9 });
  state.transitionFlash = 1.0;

  if (reward === 'forge') {
    h.damageBonusPct += 18;
    h.aether = h.maxAether;
  }

  // Восстановление HP между комнатами: щедрый Sanctuary (+45%), переход в новый биом (+35%), обычный переход (+15%)
  const healRatio = reward === 'sanctuary' ? 0.45 : reward === 'nextBiome' ? 0.35 : 0.15;
  const prevHp = h.hp;
  h.hp = Math.min(h.maxHp, h.hp + Math.round(h.maxHp * healRatio));
  if (reward === 'sanctuary' || reward === 'nextBiome') {
    h.aegisCd = 0;
    if (reward === 'nextBiome') h.aether = h.maxAether;
  }
  if (h.hp > prevHp) {
    h.healFlash = reward === 'sanctuary' ? 22 : 14;
    events.push({ type: 'heal', intensity: reward === 'sanctuary' ? 0.85 : 0.55 });
  }

  let nextBiome = state.biome;
  let nextRoom = state.room + 1;
  if (nextRoom >= ROOMS_PER_BIOME) {
    nextRoom = 0;
    nextBiome = Math.min(BIOME_COUNT - 1, state.biome + 1) as BiomeId;
  }

  setupRoom(state, nextBiome, nextRoom, reward === 'relic', rng);
}

/** Гарантированное затухание всех экранных и боевых вспышек на каждом тике (включая relic/hitStop/gameover). */
function decayVisualTimers(state: AetherState, dt: number): void {
  state.shakeMag = f32(Math.max(0, state.shakeMag - dt * 1.8));
  state.transitionFlash = f32(Math.max(0, state.transitionFlash - dt * 2.5));
  if (state.hero.hurtFlash > 0) state.hero.hurtFlash--;
  if (state.hero.healFlash > 0) state.hero.healFlash--;
  for (let i = 0; i < state.enemies.length; i++) {
    if (state.enemies[i].hitFlash > 0) state.enemies[i].hitFlash--;
  }
}

/**
 * Выполняет один фиксированный шаг симуляции Aether Spire (`dt = 1 / 60`).
 * Возвращает список звуковых событий для `src/audio.ts`.
 */
export function stepAether(
  state: AetherState,
  dt: number,
  input: InputSnapshot,
  aspect = RESOLUTION_WIDTH / RESOLUTION_HEIGHT,
): AetherSoundEvent[] {
  const events: AetherSoundEvent[] = [];
  const k = input.keysDown;
  const curButtons = input.pointerButtons | 0;
  const curKeysMask =
    (k.has('KeyJ') || k.has('Enter') ? KEY_BIT_ATTACK : 0) |
    (k.has('KeyK') || k.has('KeyE') ? KEY_BIT_CAST : 0) |
    (k.has('Space') || k.has('ShiftLeft') ? KEY_BIT_DASH : 0) |
    (k.has('Digit1') ? KEY_BIT_1 : 0) |
    (k.has('Digit2') ? KEY_BIT_2 : 0) |
    (k.has('Digit3') ? KEY_BIT_3 : 0);

  const lmbPressed = (curButtons & 1) !== 0 && (state.prevButtons & 1) === 0;
  const rmbPressed = (curButtons & 2) !== 0 && (state.prevButtons & 2) === 0;
  const atkPressed =
    (curKeysMask & KEY_BIT_ATTACK) !== 0 && (state.prevKeysMask & KEY_BIT_ATTACK) === 0;
  const castPressed =
    (curKeysMask & KEY_BIT_CAST) !== 0 && (state.prevKeysMask & KEY_BIT_CAST) === 0;
  const dashPressed =
    (curKeysMask & KEY_BIT_DASH) !== 0 && (state.prevKeysMask & KEY_BIT_DASH) === 0;
  const pick1 = (curKeysMask & KEY_BIT_1) !== 0 && (state.prevKeysMask & KEY_BIT_1) === 0;
  const pick2 = (curKeysMask & KEY_BIT_2) !== 0 && (state.prevKeysMask & KEY_BIT_2) === 0;
  const pick3 = (curKeysMask & KEY_BIT_3) !== 0 && (state.prevKeysMask & KEY_BIT_3) === 0;

  state.prevButtons = curButtons;
  state.prevKeysMask = curKeysMask;

  // Все экранные вспышки (hit/heal/transition/shake) затухают безусловно даже при gameover/victory
  if (state.status !== 'playing') {
    decayVisualTimers(state, dt);
    updateVisualFx(state, dt);
    canonicalizeAetherState(state);
    return events;
  }

  const rng = makeRng(state);
  state.tick = (state.tick + 1) >>> 0;
  state.elapsedTime = f32(state.elapsedTime + dt);
  decayVisualTimers(state, dt);
  if (state.bannerTicks > 0) state.bannerTicks--;

  // Режим выбора 1 из 3 реликвий на Алтаре (бой на паузе до выбора!)
  if (state.phase === 'relic' && state.relicChoices) {
    let hovered = -1;
    for (let i = 0; i < 3; i++) {
      const r = RELIC_CARD_RECTS[i];
      if (
        input.pointerX >= r.x &&
        input.pointerX <= r.x + r.w &&
        input.pointerY >= r.y &&
        input.pointerY <= r.y + r.h
      ) {
        hovered = i;
        break;
      }
    }
    state.hoveredRelicIndex = hovered;

    let chosenIdx = -1;
    if (pick1) chosenIdx = 0;
    else if (pick2) chosenIdx = 1;
    else if (pick3) chosenIdx = 2;
    else if (lmbPressed && hovered >= 0) chosenIdx = hovered;

    if (chosenIdx >= 0) {
      const chosenId = state.relicChoices[chosenIdx];
      grantRelic(state, chosenId, events, rng);
      state.relicChoices = null;
      state.hoveredRelicIndex = -1;
      state.altarActive = false;
      state.altarClaimed = true;
      state.phase = 'cleared';
      state.portals[0].active = true;
      state.portals[1].active = true;
      events.push({ type: 'portalOpen', intensity: 0.85 });
    }
    updateVisualFx(state, dt);
    commitRng(state, rng);
    canonicalizeAetherState(state);
    return events;
  }

  // Короткий hit-stop для тактильного веса комбо-ударов
  if (state.hitStopTicks > 0) {
    state.hitStopTicks--;
    updateVisualFx(state, dt);
    commitRng(state, rng);
    canonicalizeAetherState(state);
    return events;
  }

  const h = state.hero;
  h.prevX = h.x;
  h.prevZ = h.z;
  state.prevCamX = state.camX;
  state.prevCamZ = state.camZ;

  if (state.safeTicks > 0) state.safeTicks--;
  if (h.attackCd > 0) h.attackCd--;
  if (h.castCd > 0) h.castCd--;
  if (h.dashCd > 0) h.dashCd--;
  if (h.invulnTicks > 0) h.invulnTicks--;
  if (h.aegisCd > 0) h.aegisCd--;
  if (h.comboWindowTicks > 0) {
    h.comboWindowTicks--;
    if (h.comboWindowTicks === 0) h.comboStep = 0;
  }

  // Пассивная регенерация 1 заряда Эфира, если пусто
  if (h.aether === 0) {
    const surgeLv = relicLevel(state.relicLevels, RELIC_AETHER_SURGE);
    const needed = Math.max(145, 240 - surgeLv * 35);
    h.aetherRegenTicks++;
    if (h.aetherRegenTicks >= needed) {
      h.aetherRegenTicks = 0;
      h.aether = 1;
    }
  } else {
    h.aetherRegenTicks = 0;
  }

  const layout = generateRoomLayout(state.seed, state.biome, state.room);

  // Ввод движения в экранных осях изометрии
  const moveRight =
    Number(k.has('KeyD') || k.has('ArrowRight')) - Number(k.has('KeyA') || k.has('ArrowLeft'));
  const moveUp =
    Number(k.has('KeyW') || k.has('ArrowUp')) - Number(k.has('KeyS') || k.has('ArrowDown'));
  let moveX = moveRight * ISO_RIGHT_X + moveUp * ISO_FWD_X;
  let moveZ = moveRight * ISO_RIGHT_Z + moveUp * ISO_FWD_Z;
  const moveLen = Math.hypot(moveX, moveZ);
  if (moveLen > 1e-4) {
    moveX /= moveLen;
    moveZ /= moveLen;
  }

  // Направление прицеливания (луч мыши на ПК; мягкий авто-прицел на таче и с клавиатуры)
  const isTouch = Boolean(input.isTouch);
  let aimAngle = h.facing;
  if (!isTouch && (lmbPressed || rmbPressed || (curButtons & 3) !== 0)) {
    const hit = raycastPointerToGround(
      state.camX,
      state.camZ,
      input.pointerX,
      input.pointerY,
      aspect,
    );
    if (hit) {
      aimAngle = Math.atan2(hit[1] - h.z, hit[0] - h.x);
    }
  } else if (isTouch || atkPressed || castPressed) {
    const nearest = findNearestEnemy(state, h.x, h.z, isTouch ? 13.5 : 9.5);
    if (nearest) {
      aimAngle = Math.atan2(nearest.z - h.z, nearest.x - h.x);
    } else if (moveLen > 1e-4) {
      aimAngle = Math.atan2(moveZ, moveX);
    }
  } else if (moveLen > 1e-4 && h.dashTicks === 0) {
    aimAngle = Math.atan2(moveZ, moveX);
  }

  // Рывок с i-frames (Space / ShiftLeft)
  if (dashPressed && h.dashCd === 0 && h.dashTicks === 0) {
    const phantomLv = relicLevel(state.relicLevels, RELIC_PHANTOM_STEP);
    const dDirX = moveLen > 1e-4 ? moveX : Math.cos(aimAngle);
    const dDirZ = moveLen > 1e-4 ? moveZ : Math.sin(aimAngle);
    h.dashDirX = f32(dDirX);
    h.dashDirZ = f32(dDirZ);
    h.facing = f32(Math.atan2(dDirZ, dDirX));
    h.dashTicks = 11;
    h.invulnTicks = Math.max(h.invulnTicks, 13 + phantomLv * 4);
    h.dashCd = Math.max(16, Math.round(32 * (1 - 0.28 * phantomLv)));
    events.push({ type: 'dash', intensity: 0.85 });
    burstParticles(state, rng, h.x, 0.8, h.z, 10, 4.0, 0.18, [0.35, 0.94, 1.0], 2.8, 16);

    // Синергия Phantom Step: оставляет взрывающийся клон-приманку
    if (phantomLv > 0) {
      state.zones.push({
        kind: 'decoy',
        x: h.x,
        z: h.z,
        radius: 3.1,
        lifeTicks: 34,
        maxLife: 34,
        damage: 26 * phantomLv,
      });
    }
  }

  // Интеграция позиции героя (рывок или обычная ходьба)
  if (h.dashTicks > 0) {
    h.vx = f32(h.dashDirX * HERO_DASH_SPEED);
    h.vz = f32(h.dashDirZ * HERO_DASH_SPEED);
    const [nx, nz] = resolveArenaCollision(h.x + h.vx * dt, h.z + h.vz * dt, HERO_RADIUS, layout);
    h.x = nx;
    h.z = nz;
    h.dashTicks--;

    // Шлейфы реликвий во время рывка (Frost Wake + Cinder Trail)
    if (h.dashTicks % 3 === 0) {
      pushParticle(state, h.x, 0.7, h.z, 0, 0.4, 0, 0.22, [0.32, 0.92, 1.0], 2.5, 14);
      const frostLv = relicLevel(state.relicLevels, RELIC_FROST_WAKE);
      if (frostLv > 0) {
        state.zones.push({
          kind: 'frost',
          x: h.x,
          z: h.z,
          radius: 1.9,
          lifeTicks: 150,
          maxLife: 150,
          damage: 6 * frostLv,
        });
      }
      const cinderLv = relicLevel(state.relicLevels, RELIC_CINDER_TRAIL);
      if (cinderLv > 0) {
        state.zones.push({
          kind: 'cinder',
          x: h.x,
          z: h.z,
          radius: 1.75,
          lifeTicks: 165,
          maxLife: 165,
          damage: 7 * cinderLv,
        });
      }
    }

    // Синергия Dash Nova при завершении рывка
    if (h.dashTicks === 0) {
      const novaLv = relicLevel(state.relicLevels, RELIC_DASH_NOVA);
      if (novaLv > 0) {
        const novaR = 3.4 + (novaLv - 1) * 0.5;
        const frostLv = relicLevel(state.relicLevels, RELIC_FROST_WAKE);
        events.push({ type: 'nova', intensity: 0.9 });
        state.shakeMag = Math.max(state.shakeMag, 0.28);
        burstParticles(state, rng, h.x, 0.7, h.z, 20, 6.2, 0.22, [0.35, 0.95, 0.95], 3.0, 20);
        for (const e of state.enemies) {
          if (e.hp <= 0) continue;
          const dx = e.x - h.x;
          const dz = e.z - h.z;
          const d = Math.hypot(dx, dz);
          if (d <= novaR + getEnemyRadius(e)) {
            damageEnemy(
              state,
              e,
              20 + (novaLv - 1) * 7,
              d > 0.01 ? dx / d : 0,
              d > 0.01 ? dz / d : 0,
              'relic',
              true,
              events,
              rng,
              layout,
            );
            if (frostLv > 0 && e.hp > 0) e.chillTicks = Math.max(e.chillTicks, 150);
          }
        }
      }
    }
  } else {
    h.vx = f32(moveX * HERO_MOVE_SPEED);
    h.vz = f32(moveZ * HERO_MOVE_SPEED);
    if (moveLen > 1e-4) {
      const [nx, nz] = resolveArenaCollision(h.x + h.vx * dt, h.z + h.vz * dt, HERO_RADIUS, layout);
      h.x = nx;
      h.z = nz;
      h.walkPhase = f32((h.walkPhase + dt * 11) % TAU);
    }
    if (moveLen > 1e-4 || lmbPressed || rmbPressed || atkPressed || castPressed) {
      h.facing = f32(aimAngle);
    }
  }

  // Буферизация и запуск 3-ударного комбо клинком (LMB на ПК / KeyJ / Enter)
  const triggerAttack = atkPressed || (!isTouch && lmbPressed);
  if (triggerAttack) {
    h.attackBufferTicks = 8;
    h.facing = f32(aimAngle);
  }
  if (h.attackBufferTicks > 0) {
    h.attackBufferTicks--;
    if (h.attackCd === 0 && h.dashTicks === 0) {
      h.attackBufferTicks = 0;
      const nextStep = h.comboStep >= 3 ? 1 : h.comboStep + 1;
      h.comboStep = nextStep;
      h.comboWindowTicks = 36;
      const heavy = nextStep === 3;
      h.attackCd = heavy ? 22 : nextStep === 2 ? 16 : 15;
      const baseDmg = heavy ? 34 : nextStep === 2 ? 22 : 18;
      const baseRange = heavy ? 3.55 : nextStep === 2 ? 3.0 : 2.8;
      const baseArc = heavy ? 2.85 : nextStep === 2 ? 2.15 : 1.9;
      // Короткий выпад вперёд при ударе
      const [lx, lz] = resolveArenaCollision(
        h.x + Math.cos(h.facing) * (heavy ? 0.55 : 0.3),
        h.z + Math.sin(h.facing) * (heavy ? 0.55 : 0.3),
        HERO_RADIUS,
        layout,
      );
      h.x = lx;
      h.z = lz;
      performMeleeSlash(
        state,
        h.facing,
        baseDmg,
        baseRange,
        baseArc,
        heavy,
        false,
        events,
        rng,
        layout,
      );
    }
  }

  // Отложенный эхо-удар от реликвии Twin Strike
  if (h.echoSlashTicks > 0) {
    h.echoSlashTicks--;
    if (h.echoSlashTicks === 0) {
      performMeleeSlash(
        state,
        h.echoSlashAngle,
        h.echoSlashDamage,
        h.echoSlashHeavy ? 3.4 : 2.8,
        h.echoSlashHeavy ? 2.6 : 2.0,
        h.echoSlashHeavy,
        true,
        events,
        rng,
        layout,
      );
    }
  }

  // Эфирный залп (RMB на ПК / KeyK / KeyE)
  const triggerCast = castPressed || (!isTouch && rmbPressed);
  if (triggerCast && h.dashTicks === 0) {
    h.facing = f32(aimAngle);
    performAetherCast(state, h.facing, events, rng);
  }

  // Орбитальные клинки (реликвия Orbiting Blades)
  const orbitLv = relicLevel(state.relicLevels, RELIC_ORBITING_BLADES);
  if (orbitLv > 0) {
    h.orbitAngle = f32((h.orbitAngle + dt * (3.6 + orbitLv * 0.4)) % TAU);
    const bladeCount = 1 + orbitLv;
    const orbitR = 2.15;
    if (state.tick % 12 === 0) {
      for (let b = 0; b < bladeCount; b++) {
        const a = h.orbitAngle + (b * TAU) / bladeCount;
        const bx = h.x + Math.cos(a) * orbitR;
        const bz = h.z + Math.sin(a) * orbitR;
        for (const e of state.enemies) {
          if (e.hp <= 0) continue;
          const r = getEnemyRadius(e) + 0.58;
          if ((e.x - bx) ** 2 + (e.z - bz) ** 2 <= r * r) {
            damageEnemy(
              state,
              e,
              10 + (orbitLv - 1) * 4,
              0,
              0,
              'relic',
              false,
              events,
              rng,
              layout,
            );
          }
        }
      }
    }
  }

  // Каналы лавы в Obsidian Forge (наносят ощутимый урон, если герой не в i-frames рывка!)
  if (state.tick % 22 === 0 && h.invulnTicks === 0 && state.safeTicks === 0) {
    for (const hz of layout.hazards) {
      if (hz.kind !== 'lava') continue;
      if (Math.abs(h.x - hz.x) <= hz.hw && Math.abs(h.z - hz.z) <= hz.hd) {
        damageHero(state, 10, events, rng);
        break;
      }
    }
  }

  // Обновление врагов, снарядов и зон
  updateEnemies(state, dt, layout, events, rng);
  updateProjectiles(state, dt, layout, events, rng);
  updateZones(state, layout, events, rng);

  // Проверка зачистки волны / комнаты
  if (state.phase === 'combat' && state.enemies.length === 0 && state.status === 'playing') {
    const nextWave = getWaveSpawns(state.biome, state.room, state.waveIndex + 1, layout);
    if (nextWave.length > 0) {
      state.waveIndex++;
      spawnWave(state, layout, rng);
      state.bannerText = 'WAVE II';
      state.bannerTicks = 100;
    } else if (state.biome === BIOME_COUNT - 1 && state.room === ROOMS_PER_BIOME - 1) {
      // Финальный босс 3-4 Archon of the Spire повержен -> ПОБЕДА!
      state.status = 'victory';
      state.phase = 'cleared';
      state.score += 2500;
      state.bannerText = 'SPIRE CONQUERED!';
      state.bannerTicks = 240;
      events.push({ type: 'relicPick', intensity: 1.0 });
    } else {
      // Восстанавливаем Aegis Shield при зачистке комнаты
      if (relicLevel(state.relicLevels, RELIC_AEGIS_SHIELD) > 0) {
        h.aegisCd = 0;
      }
      if (!state.altarClaimed) {
        state.altarActive = true;
        state.phase = 'cleared';
        state.bannerText = 'ALTAR AWAKENED — APPROACH TO CLAIM RELIC';
        state.bannerTicks = 180;
        events.push({ type: 'portalOpen', intensity: 0.75 });
      } else {
        state.phase = 'cleared';
        state.portals[0].active = true;
        state.portals[1].active = true;
        state.bannerText = 'ROOM CLEARED — CHOOSE A PORTAL';
        state.bannerTicks = 180;
        events.push({ type: 'portalOpen', intensity: 0.85 });
      }
    }
  }

  // Взаимодействие с Алтарём Реликвий и Порталами после зачистки
  if (state.phase === 'cleared' && state.status === 'playing') {
    if (state.altarActive && !state.altarClaimed) {
      const [ax, az] = layout.altarPos;
      if ((h.x - ax) ** 2 + (h.z - az) ** 2 <= 2.35 * 2.35) {
        state.relicChoices = rollRelicChoices(state.relicLevels, rng);
        state.phase = 'relic';
        state.hoveredRelicIndex = -1;
        state.bannerText = 'CHOOSE A RELIC (1 / 2 / 3 OR CLICK)';
        state.bannerTicks = 240;
      }
    } else {
      for (const portal of state.portals) {
        if (!portal.active) continue;
        if ((h.x - portal.x) ** 2 + (h.z - portal.z) ** 2 <= 1.7 * 1.7) {
          applyPortalTransition(state, portal.reward, events, rng);
          break;
        }
      }
    }
  }

  // Плавное слежение изометрической камеры за героем (в проходных комнатах ведёт по всему маршруту!)
  const targetCamX =
    state.room === 3 ? clamp(h.x * 0.52, -layout.halfW * 0.38, layout.halfW * 0.38) : h.x;
  const targetCamZ =
    state.room === 3
      ? clamp(h.z * 0.48 - 0.7, -layout.halfD * 0.36, layout.halfD * 0.36)
      : h.z - 1.4;
  const camAlpha = 1 - Math.exp(-7.5 * dt);
  state.camX = f32(state.camX + (targetCamX - state.camX) * camAlpha);
  state.camZ = f32(state.camZ + (targetCamZ - state.camZ) * camAlpha);

  updateVisualFx(state, dt);
  commitRng(state, rng);
  canonicalizeAetherState(state);
  return events;
}
