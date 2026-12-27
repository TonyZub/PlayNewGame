/**
 * Детерминированная побитовая сериализация состояния Aether Spire (BitWriter / BitReader).
 * Гарантирует побайтовый round-trip (serialize -> deserialize -> serialize) и <= 4 КБ сырого сейва.
 */

import { BitReader, BitWriter } from '@playnewgame/cartridge-core';
import { canonicalizeAetherState } from './combat';
import {
  AETHER_STATE_VERSION,
  MAX_AETHER_REVIVES,
  RELIC_COUNT,
  type AetherState,
  type BiomeId,
  type EnemyAiPhase,
  type EnemyArchetype,
  type EnemyState,
  type GroundZoneState,
  type PortalReward,
  type ProjectileState,
  type RelicId,
  type RoomPhase,
  type RunStatus,
} from './types';

const STATUS_LIST: readonly RunStatus[] = ['playing', 'gameover', 'victory'];
const PHASE_LIST: readonly RoomPhase[] = ['combat', 'relic', 'cleared'];
const ARCHETYPE_LIST: readonly EnemyArchetype[] = [
  'skitter',
  'sentinel',
  'arcanist',
  'obelisk',
  'reaper',
  'bossWarden',
  'bossColossus',
  'bossArchon',
];
const AI_PHASE_LIST: readonly EnemyAiPhase[] = ['idle', 'chase', 'windup', 'recover'];
const PORTAL_REWARD_LIST: readonly PortalReward[] = [
  'relic',
  'forge',
  'sanctuary',
  'boss',
  'nextBiome',
];
const ZONE_KIND_LIST: readonly GroundZoneState['kind'][] = ['frost', 'cinder', 'decoy', 'healOrb'];

function clampUInt(v: number, bits: number): number {
  const max = (1 << bits) - 1;
  const n = Math.round(v);
  return n < 0 ? 0 : n > max ? max : n;
}

export function serializeAetherState(state: AetherState): Uint8Array {
  canonicalizeAetherState(state);
  const w = new BitWriter(1024);

  w.writeBits(AETHER_STATE_VERSION, 8);
  w.writeBits(state.seed >>> 0, 32);
  w.writeBits(Math.max(0, STATUS_LIST.indexOf(state.status)), 2);
  w.writeBits(Math.max(0, PHASE_LIST.indexOf(state.phase)), 2);
  w.writeBits(state.biome, 2);
  w.writeBits(state.room, 2);
  w.writeBits(clampUInt(state.waveIndex, 2), 2);

  w.writeBits(state.tick >>> 0, 32);
  w.writeBits(state.rngState >>> 0, 32);
  w.writeFloat32(state.elapsedTime);
  w.writeBits(clampUInt(state.safeTicks, 9), 9);
  w.writeBits(clampUInt(state.hitStopTicks, 4), 4);
  w.writeFloat32(state.shakeMag);
  w.writeFloat32(state.transitionFlash);
  w.writeBits(clampUInt(state.score, 24), 24);
  w.writeBits(clampUInt(state.kills, 12), 12);
  w.writeBits(clampUInt(state.nextEnemyId, 16), 16);

  // Герой
  const h = state.hero;
  w.writeFloat32(h.x);
  w.writeFloat32(h.z);
  w.writeFloat32(h.prevX);
  w.writeFloat32(h.prevZ);
  w.writeFloat32(h.vx);
  w.writeFloat32(h.vz);
  w.writeFloat32(h.facing);
  w.writeBits(clampUInt(h.hp, 10), 10);
  w.writeBits(clampUInt(h.maxHp, 10), 10);
  w.writeBits(clampUInt(h.aether, 4), 4);
  w.writeBits(clampUInt(h.maxAether, 4), 4);
  w.writeBits(clampUInt(h.aetherRegenTicks, 9), 9);
  w.writeBits(clampUInt(h.aetherHitCounter, 3), 3);
  w.writeBits(clampUInt(h.comboStep, 2), 2);
  w.writeBits(clampUInt(h.comboWindowTicks, 6), 6);
  w.writeBits(clampUInt(h.attackCd, 6), 6);
  w.writeBits(clampUInt(h.attackBufferTicks, 4), 4);
  w.writeBits(clampUInt(h.castCd, 6), 6);
  w.writeBits(clampUInt(h.dashTicks, 5), 5);
  w.writeBits(clampUInt(h.dashCd, 6), 6);
  w.writeFloat32(h.dashDirX);
  w.writeFloat32(h.dashDirZ);
  w.writeBits(clampUInt(h.invulnTicks, 6), 6);
  w.writeBits(clampUInt(h.aegisCd, 10), 10);
  w.writeBits(clampUInt(h.hurtFlash, 5), 5);
  w.writeBits(clampUInt(h.healFlash, 5), 5);
  w.writeFloat32(h.walkPhase);
  w.writeBits(clampUInt(h.damageBonusPct, 9), 9);
  w.writeFloat32(h.orbitAngle);
  w.writeBits(clampUInt(h.echoSlashTicks, 4), 4);
  w.writeFloat32(h.echoSlashAngle);
  w.writeBits(clampUInt(h.echoSlashDamage, 8), 8);
  w.writeBool(h.echoSlashHeavy);

  // 16 реликвий (по 2 бита: 0..3) = 4 байта!
  for (let i = 0; i < RELIC_COUNT; i++) {
    w.writeBits(clampUInt(state.relicLevels[i] ?? 0, 2), 2);
  }

  // Алтарь и выбор 1 из 3
  w.writeBool(state.altarActive);
  w.writeBool(state.altarClaimed);
  w.writeBool(state.relicChoices !== null);
  if (state.relicChoices) {
    w.writeBits(state.relicChoices[0], 4);
    w.writeBits(state.relicChoices[1], 4);
    w.writeBits(state.relicChoices[2], 4);
  }
  w.writeBits(state.hoveredRelicIndex + 1, 2);

  // 2 портала
  for (let i = 0; i < 2; i++) {
    const p = state.portals[i];
    w.writeFloat32(p.x);
    w.writeFloat32(p.z);
    w.writeBits(Math.max(0, PORTAL_REWARD_LIST.indexOf(p.reward)), 3);
    w.writeBool(p.active);
  }

  // Активные враги / босс (до 31)
  const enemyCount = Math.min(31, state.enemies.length);
  w.writeBits(enemyCount, 5);
  for (let i = 0; i < enemyCount; i++) {
    const e = state.enemies[i];
    w.writeBits(clampUInt(e.id, 16), 16);
    w.writeBits(Math.max(0, ARCHETYPE_LIST.indexOf(e.archetype)), 3);
    w.writeBool(e.isElite);
    w.writeBool(e.isBoss);
    w.writeFloat32(e.x);
    w.writeFloat32(e.z);
    w.writeFloat32(e.prevX);
    w.writeFloat32(e.prevZ);
    w.writeFloat32(e.vx);
    w.writeFloat32(e.vz);
    w.writeFloat32(e.facing);
    w.writeBits(clampUInt(e.hp, 11), 11);
    w.writeBits(clampUInt(e.maxHp, 11), 11);
    w.writeBits(clampUInt(e.bossPhase, 2), 2);
    w.writeBits(Math.max(0, AI_PHASE_LIST.indexOf(e.aiState)), 2);
    w.writeBits(clampUInt(e.aiTimer, 8), 8);
    w.writeBits(clampUInt(e.attackKind, 2), 2);
    w.writeFloat32(e.telegraphX);
    w.writeFloat32(e.telegraphZ);
    w.writeFloat32(e.telegraphAngle);
    w.writeBits(clampUInt(e.telegraphDuration, 8), 8);
    w.writeBits(clampUInt(e.hitFlash, 4), 4);
    w.writeBits(clampUInt(e.chillTicks, 9), 9);
    w.writeBits(clampUInt(e.burnTicks, 9), 9);
    w.writeBits(clampUInt(e.burnDamageAccum, 6), 6);
    w.writeFloat32(e.orbitBeamAngle);
  }

  // Снаряды (до 63)
  const projCount = Math.min(63, state.projectiles.length);
  w.writeBits(projCount, 6);
  for (let i = 0; i < projCount; i++) {
    const p = state.projectiles[i];
    w.writeBool(p.fromHero);
    w.writeFloat32(p.x);
    w.writeFloat32(p.z);
    w.writeFloat32(p.vx);
    w.writeFloat32(p.vz);
    w.writeFloat32(p.radius);
    w.writeBits(clampUInt(p.damage, 8), 8);
    w.writeBits(clampUInt(p.lifeTicks, 8), 8);
    w.writeBits(clampUInt(p.bouncesLeft, 3), 3);
    w.writeBits(clampUInt(p.colorKind, 2), 2);
    w.writeBits(clampUInt(p.lastHitEnemyId + 1, 16), 16);
  }

  // Зоны на полу (до 31)
  const zoneCount = Math.min(31, state.zones.length);
  w.writeBits(zoneCount, 5);
  for (let i = 0; i < zoneCount; i++) {
    const z = state.zones[i];
    w.writeBits(Math.max(0, ZONE_KIND_LIST.indexOf(z.kind)), 2);
    w.writeFloat32(z.x);
    w.writeFloat32(z.z);
    w.writeFloat32(z.radius);
    w.writeBits(clampUInt(z.lifeTicks, 10), 10);
    w.writeBits(clampUInt(z.maxLife, 10), 10);
    w.writeBits(clampUInt(z.damage, 8), 8);
  }

  // Камера, фронты ввода и оставшиеся возрождения (2 бита: 0..3)
  w.writeFloat32(state.camX);
  w.writeFloat32(state.camZ);
  w.writeFloat32(state.prevCamX);
  w.writeFloat32(state.prevCamZ);
  w.writeBits(state.prevButtons & 0xff, 8);
  w.writeBits(state.prevKeysMask & 0xff, 8);
  w.writeBits(clampUInt(state.revivesLeft, 2), 2);

  return w.toUint8Array();
}

export function deserializeAetherState(bytes: Uint8Array): AetherState {
  const r = new BitReader(bytes);
  const version = r.readBits(8);
  if (version !== 1 && version !== AETHER_STATE_VERSION) {
    throw new Error(`Unsupported Aether Spire state version: ${version}`);
  }

  const seed = r.readBits(32) >>> 0;
  const status = STATUS_LIST[r.readBits(2)] ?? 'playing';
  const phase = PHASE_LIST[r.readBits(2)] ?? 'combat';
  const biome = Math.min(2, r.readBits(2)) as BiomeId;
  const room = Math.min(3, r.readBits(2));
  const waveIndex = r.readBits(2);

  const tick = r.readBits(32) >>> 0;
  const rngState = r.readBits(32) >>> 0;
  const elapsedTime = r.readFloat32();
  const safeTicks = r.readBits(9);
  const hitStopTicks = r.readBits(4);
  const shakeMag = r.readFloat32();
  const transitionFlash = r.readFloat32();
  const score = r.readBits(24);
  const kills = r.readBits(12);
  const nextEnemyId = r.readBits(16);

  const hero = {
    x: r.readFloat32(),
    z: r.readFloat32(),
    prevX: r.readFloat32(),
    prevZ: r.readFloat32(),
    vx: r.readFloat32(),
    vz: r.readFloat32(),
    facing: r.readFloat32(),
    hp: r.readBits(10),
    maxHp: r.readBits(10),
    aether: r.readBits(4),
    maxAether: r.readBits(4),
    aetherRegenTicks: r.readBits(9),
    aetherHitCounter: r.readBits(3),
    comboStep: r.readBits(2),
    comboWindowTicks: r.readBits(6),
    attackCd: r.readBits(6),
    attackBufferTicks: r.readBits(4),
    castCd: r.readBits(6),
    dashTicks: r.readBits(5),
    dashCd: r.readBits(6),
    dashDirX: r.readFloat32(),
    dashDirZ: r.readFloat32(),
    invulnTicks: r.readBits(6),
    aegisCd: r.readBits(10),
    hurtFlash: r.readBits(5),
    healFlash: r.readBits(5),
    walkPhase: r.readFloat32(),
    damageBonusPct: r.readBits(9),
    orbitAngle: r.readFloat32(),
    echoSlashTicks: r.readBits(4),
    echoSlashAngle: r.readFloat32(),
    echoSlashDamage: r.readBits(8),
    echoSlashHeavy: r.readBool(),
  };

  const relicLevels = new Uint8Array(RELIC_COUNT);
  for (let i = 0; i < RELIC_COUNT; i++) {
    relicLevels[i] = r.readBits(2);
  }

  const altarActive = r.readBool();
  const altarClaimed = r.readBool();
  const hasChoices = r.readBool();
  const relicChoices: [RelicId, RelicId, RelicId] | null = hasChoices
    ? [r.readBits(4) as RelicId, r.readBits(4) as RelicId, r.readBits(4) as RelicId]
    : null;
  const hoveredRelicIndex = r.readBits(2) - 1;

  const readPortal = () => ({
    x: r.readFloat32(),
    z: r.readFloat32(),
    reward: PORTAL_REWARD_LIST[r.readBits(3)] ?? 'relic',
    active: r.readBool(),
  });
  const portals: [ReturnType<typeof readPortal>, ReturnType<typeof readPortal>] = [
    readPortal(),
    readPortal(),
  ];

  const enemyCount = r.readBits(5);
  const enemies: EnemyState[] = [];
  for (let i = 0; i < enemyCount; i++) {
    enemies.push({
      id: r.readBits(16),
      archetype: ARCHETYPE_LIST[r.readBits(3)] ?? 'skitter',
      isElite: r.readBool(),
      isBoss: r.readBool(),
      x: r.readFloat32(),
      z: r.readFloat32(),
      prevX: r.readFloat32(),
      prevZ: r.readFloat32(),
      vx: r.readFloat32(),
      vz: r.readFloat32(),
      facing: r.readFloat32(),
      hp: r.readBits(11),
      maxHp: r.readBits(11),
      bossPhase: Math.max(1, r.readBits(2)),
      aiState: AI_PHASE_LIST[r.readBits(2)] ?? 'chase',
      aiTimer: r.readBits(8),
      attackKind: r.readBits(2),
      telegraphX: r.readFloat32(),
      telegraphZ: r.readFloat32(),
      telegraphAngle: r.readFloat32(),
      telegraphDuration: Math.max(1, r.readBits(8)),
      hitFlash: r.readBits(4),
      chillTicks: r.readBits(9),
      burnTicks: r.readBits(9),
      burnDamageAccum: r.readBits(6),
      orbitBeamAngle: r.readFloat32(),
    });
  }

  const projCount = r.readBits(6);
  const projectiles: ProjectileState[] = [];
  for (let i = 0; i < projCount; i++) {
    projectiles.push({
      fromHero: r.readBool(),
      x: r.readFloat32(),
      z: r.readFloat32(),
      vx: r.readFloat32(),
      vz: r.readFloat32(),
      radius: r.readFloat32(),
      damage: r.readBits(8),
      lifeTicks: r.readBits(8),
      bouncesLeft: r.readBits(3),
      colorKind: r.readBits(2),
      lastHitEnemyId: r.readBits(16) - 1,
    });
  }

  const zoneCount = r.readBits(5);
  const zones: GroundZoneState[] = [];
  for (let i = 0; i < zoneCount; i++) {
    zones.push({
      kind: ZONE_KIND_LIST[r.readBits(2)] ?? 'frost',
      x: r.readFloat32(),
      z: r.readFloat32(),
      radius: r.readFloat32(),
      lifeTicks: r.readBits(10),
      maxLife: r.readBits(10),
      damage: r.readBits(8),
    });
  }

  const camX = r.readFloat32();
  const camZ = r.readFloat32();
  const prevCamX = r.readFloat32();
  const prevCamZ = r.readFloat32();
  const prevButtons = r.readBits(8);
  const prevKeysMask = r.readBits(8);
  const revivesLeft = version >= 2 ? r.readBits(2) : MAX_AETHER_REVIVES;

  const state: AetherState = {
    seed,
    status,
    phase,
    biome,
    room,
    waveIndex,
    tick,
    rngState,
    elapsedTime,
    safeTicks,
    hitStopTicks,
    shakeMag,
    transitionFlash,
    score,
    kills,
    revivesLeft,
    nextEnemyId,
    hero,
    relicLevels,
    altarActive,
    altarClaimed,
    relicChoices,
    hoveredRelicIndex,
    portals,
    enemies,
    projectiles,
    zones,
    camX,
    camZ,
    prevCamX,
    prevCamZ,
    bannerText: '',
    bannerTicks: 0,
    prevButtons,
    prevKeysMask,
    slashes: [],
    lightning: [],
    particles: [],
  };

  canonicalizeAetherState(state);
  return state;
}
