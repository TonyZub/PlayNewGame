import { describe, expect, it } from 'vitest';
import { FIXED_DT, mulberry32, type InputSnapshot } from '@playnewgame/cartridge-core';
import {
  DEFAULT_SPIRE_SEED,
  generateRoomLayout,
  getWaveSpawns,
  isInsideFloorSegments,
} from './biomes';
import { AGGRO_RADIUS, createInitialAetherState, grantRelic, stepAether } from './combat';
import { createGame } from './index';
import { generateAetherMeshes } from './meshes';
import {
  RELIC_AEGIS_SHIELD,
  RELIC_AETHER_SURGE,
  RELIC_CATALOG,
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
} from './relics';
import { buildAetherRenderFrame } from './scene';
import { deserializeAetherState, serializeAetherState } from './serialize';
import {
  BIOME_COUNT,
  MAX_AETHER_REVIVES,
  MAX_FLOOR_SEGMENTS,
  MAX_POINT_LIGHTS,
  RELIC_CARD_RECTS,
  RELIC_COUNT,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  ROOMS_PER_BIOME,
  type AetherMeshId,
  type AetherRenderFrame,
  type AetherRenderer,
  type AetherSoundEvent,
  type BiomeId,
  type MeshData,
} from './types';

function makeInput(
  keys: string[] = [],
  pointerX = 0.5,
  pointerY = 0.5,
  pointerButtons = 0,
  isTouch = false,
): InputSnapshot {
  return {
    keysDown: new Set(keys),
    pointerX,
    pointerY,
    pointerButtons,
    wheelDelta: 0,
    isTouch,
  };
}

function signedVolume(mesh: MeshData): number {
  const { positions: p, indices: idx } = mesh;
  let vol6 = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    vol6 +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) +
      p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return vol6 / 6;
}

describe('Aether Spire — 3 biomes, 12 multi-segment dungeons & boss arenas, and 19 procedural 3D meshes', () => {
  it('deterministically generates 9 pass-through multi-segment dungeons (5..8 segments) and 3 boss arenas with valid geometry', () => {
    const bossSet = new Set<string>();
    for (let b = 0; b < BIOME_COUNT; b++) {
      const biome = b as BiomeId;
      for (let r = 0; r < ROOMS_PER_BIOME; r++) {
        const l1 = generateRoomLayout(DEFAULT_SPIRE_SEED, biome, r);
        const l2 = generateRoomLayout(DEFAULT_SPIRE_SEED, biome, r);
        expect(l1).toEqual(l2);
        if (r < 3) {
          expect(l1.segments.length).toBeGreaterThanOrEqual(5);
          expect(l1.segments.length).toBeLessThanOrEqual(MAX_FLOOR_SEGMENTS);
        } else {
          expect(l1.segments.length).toBe(1);
        }
        expect(isInsideFloorSegments(l1.heroStart[0], l1.heroStart[1], 0.5, l1.segments)).toBe(
          true,
        );
        expect(isInsideFloorSegments(l1.altarPos[0], l1.altarPos[1], 0.5, l1.segments)).toBe(true);
        for (const p of l1.portalPositions) {
          expect(isInsideFloorSegments(p[0], p[1], 0.35, l1.segments)).toBe(true);
        }
        expect(l1.obstacles.length).toBeGreaterThanOrEqual(8);
        expect(l1.obstacles.some((o) => o.mesh === 'brazier' && o.lit)).toBe(true);
        expect(l1.hazards.length).toBeGreaterThan(0);
        for (const h of l1.hazards) {
          expect(isInsideFloorSegments(h.x, h.z, 0.5, l1.segments)).toBe(true);
        }
        if (biome === 0) expect(l1.hazards.every((h) => h.kind === 'water')).toBe(true);
        if (biome === 1) expect(l1.hazards.every((h) => h.kind === 'lava')).toBe(true);
        if (biome === 2) expect(l1.hazards.every((h) => h.kind === 'void')).toBe(true);

        const wave0 = getWaveSpawns(biome, r, 0, l1);
        expect(wave0.length).toBeGreaterThan(0);
        expect(getWaveSpawns(biome, r, 1, l1)).toEqual([]);
        for (const s of wave0) {
          expect(isInsideFloorSegments(s.x, s.z, 0.5, l1.segments)).toBe(true);
        }
        if (r === 3) {
          expect(wave0.length).toBe(1);
          bossSet.add(wave0[0].archetype);
        }
      }
    }
    expect(bossSet).toEqual(new Set(['bossWarden', 'bossColossus', 'bossArchon']));
  });

  it('builds all 19 procedural 3D meshes with unit normals and strictly positive CCW outward volume', () => {
    const meshes = generateAetherMeshes();
    const ids: readonly AetherMeshId[] = [
      'heroBody',
      'heroBlade',
      'heroShield',
      'enemySkitter',
      'enemySentinel',
      'enemyArcanist',
      'enemyObelisk',
      'enemyReaper',
      'bossWarden',
      'bossColossus',
      'bossArchon',
      'pillar',
      'brazier',
      'anvil',
      'altar',
      'portalArch',
      'portalCore',
      'crystal',
      'orb',
    ];

    for (const id of ids) {
      const m = meshes[id];
      expect(m.positions.length).toBeGreaterThan(0);
      expect(m.positions.length % 3).toBe(0);
      expect(m.normals.length).toBe(m.positions.length);
      expect(m.indices.length % 3).toBe(0);

      const vCount = m.positions.length / 3;
      for (let i = 0; i < m.indices.length; i++) {
        expect(m.indices[i]).toBeLessThan(vCount);
      }
      for (let v = 0; v < vCount; v++) {
        const len = Math.hypot(m.normals[v * 3], m.normals[v * 3 + 1], m.normals[v * 3 + 2]);
        expect(len).toBeCloseTo(1, 2);
      }
      expect(signedVolume(m), `${id} must have positive CCW outward volume`).toBeGreaterThan(0.01);
    }
  });
});

describe('Aether Spire — tactile combat, 3-hit combo, Aether Cast, and Dash i-frames', () => {
  it('starts safely on the calm Room 1-1 entry platform with idle tactical groups and survives 300 idle ticks unhurt', () => {
    const state = createInitialAetherState();
    expect(state.status).toBe('playing');
    expect(state.biome).toBe(0);
    expect(state.room).toBe(0);
    expect(state.enemies.length).toBe(7);
    expect(state.enemies.every((e) => e.aiState === 'idle')).toBe(true);

    const idle = makeInput();
    for (let i = 0; i < 300; i++) {
      stepAether(state, FIXED_DT, idle);
    }
    expect(state.status).toBe('playing');
    expect(state.hero.hp).toBe(state.hero.maxHp);
    expect(state.enemies.every((e) => e.aiState === 'idle')).toBe(true);
  });

  it('walks smoothly across all 5 connected FloorSegments in Room 1-1 and clamps strictly inside narrow bridge walls', () => {
    const state = createInitialAetherState();
    state.safeTicks = 0;
    state.enemies = []; // проверяем чистую навигацию и коллизию сегментов без помех
    const layout = generateRoomLayout(state.seed, state.biome, state.room);

    // Идём на север (с коррекцией изометрического сноса KeyD/KeyA) от площадки (z=24) через мост -> зал -> галерею -> апсиду (z<=-21.0)
    state.altarClaimed = true;
    for (let i = 0; i < 480; i++) {
      const keys = ['KeyW'];
      if (state.hero.x < -0.25) keys.push('KeyD');
      else if (state.hero.x > 0.25) keys.push('KeyA');
      stepAether(state, FIXED_DT, makeInput(keys));
      expect(isInsideFloorSegments(state.hero.x, state.hero.z, 0.4, layout.segments)).toBe(true);
    }
    expect(state.hero.z).toBeLessThanOrEqual(-21.0);

    // На узком мосту (hw=3.1) при попытке уйти вбок (KeyD) герой строго удерживается на каменном полу
    state.hero.x = 0;
    state.hero.z = 14.0;
    for (let i = 0; i < 60; i++) {
      stepAether(state, FIXED_DT, makeInput(['KeyD']));
      expect(isInsideFloorSegments(state.hero.x, state.hero.z, 0.4, layout.segments)).toBe(true);
    }
    expect(state.hero.x).toBeGreaterThan(1.8);
    expect(state.hero.x).toBeLessThanOrEqual(2.25);
  });

  it('aggros enemies in local tactical groups by proximity/squad alert without pulling the far end of the dungeon', () => {
    const state = createInitialAetherState();
    state.safeTicks = 0;

    // На стартовой площадке (z=24) все 3 тактические группы далеко (> AGGRO_RADIUS) и остаются в idle
    for (let i = 0; i < 20; i++) {
      stepAether(state, FIXED_DT, makeInput());
    }
    expect(state.enemies.every((e) => e.aiState === 'idle')).toBe(true);
    const nearestDist = Math.hypot(
      state.enemies[0].x - state.hero.x,
      state.enemies[0].z - state.hero.z,
    );
    expect(nearestDist).toBeGreaterThan(AGGRO_RADIUS);

    // Подходим к входу на мост (z=16): пробуждается только ближняя группа разведчиков, дальняя группа у алтаря спит
    state.hero.x = 0;
    state.hero.z = 16.0;
    for (let i = 0; i < 3; i++) {
      stepAether(state, FIXED_DT, makeInput());
    }
    expect(state.enemies[0].aiState).not.toBe('idle');
    expect(state.enemies[1].aiState).not.toBe('idle');
    expect(state.enemies[5].aiState).toBe('idle');
    expect(state.enemies[6].aiState).toBe('idle');
  });

  it('executes 3-hit melee combo with hit-stop/screen-shake, Aether Cast, and Dash i-frames through projectiles & lava', () => {
    const state = createInitialAetherState();
    state.safeTicks = 0;
    // Берём стража-Sentinel в главном зале (99 HP), чтобы выдержал 3-ударное комбо + Эфирный залп
    const target = state.enemies.find((e) => e.archetype === 'sentinel') ?? state.enemies[0];
    // Ставим героя рядом с врагом лицом к нему
    state.hero.x = target.x;
    state.hero.z = target.z + 1.8;
    state.hero.facing = -Math.PI * 0.5;
    state.hero.aether = 1;
    const hpStart = target.hp;

    // 3 последовательных удара комбо (1 -> 2 -> 3 финишер)
    let sawFinisherHitStop = false;
    let sawHeavySound = false;
    for (let hit = 1; hit <= 3; hit++) {
      const ev = stepAether(state, FIXED_DT, makeInput(['KeyJ']));
      if (ev.some((e) => e.type === 'slashHeavy')) sawHeavySound = true;
      expect(state.hero.comboStep).toBe(hit);
      if (hit === 3 && state.hitStopTicks >= 3) sawFinisherHitStop = true;
      // Отпускаем кнопку и ждём окончания кулдауна (в пределах окна комбо)
      for (let t = 0; t < 20; t++) {
        stepAether(state, FIXED_DT, makeInput());
        if (state.hero.attackCd === 0 && state.hitStopTicks === 0) break;
      }
    }

    expect(sawFinisherHitStop).toBe(true);
    expect(sawHeavySound).toBe(true);
    expect(target.hp).toBeLessThan(hpStart - 50);
    // Ближний бой восстановил Эфир!
    expect(state.hero.aether).toBeGreaterThanOrEqual(2);

    // Эфирный залп (KeyK) — летит или мгновенно поражает ближайшего вплотную врага
    const aetherBeforeCast = state.hero.aether;
    const totalEnemyHpBeforeCast = state.enemies.reduce((s, e) => s + Math.max(0, e.hp), 0);
    const castEv = stepAether(state, FIXED_DT, makeInput(['KeyK']));
    expect(castEv.some((e) => e.type === 'cast')).toBe(true);
    expect(state.hero.aether).toBe(aetherBeforeCast - 1);
    const totalEnemyHpAfterCast = state.enemies.reduce((s, e) => s + Math.max(0, e.hp), 0);
    expect(
      state.projectiles.some((p) => p.fromHero) || totalEnemyHpAfterCast < totalEnemyHpBeforeCast,
    ).toBe(true);

    // Рывок с i-frames (Space) проходит сквозь вражеский снаряд без урона
    const hpBeforeDash = state.hero.hp;
    state.projectiles.push({
      fromHero: false,
      x: state.hero.x,
      z: state.hero.z - 0.3,
      vx: 0,
      vz: 8,
      radius: 0.45,
      damage: 25,
      lifeTicks: 30,
      bouncesLeft: 0,
      colorKind: 2,
      lastHitEnemyId: -1,
    });
    const dashEv = stepAether(state, FIXED_DT, makeInput(['Space', 'KeyW']));
    expect(dashEv.some((e) => e.type === 'dash')).toBe(true);
    expect(state.hero.invulnTicks).toBeGreaterThan(10);
    for (let i = 0; i < 6; i++) {
      stepAether(state, FIXED_DT, makeInput());
    }
    expect(state.hero.hp).toBe(hpBeforeDash);
  });
});

describe('Aether Spire — all 16 relics & synergies, 3 multi-phase bosses, altar & portals', () => {
  it('defines all 16 distinct relics and activates real combat synergies', () => {
    expect(RELIC_CATALOG.length).toBe(RELIC_COUNT);
    const names = new Set(RELIC_CATALOG.map((r) => r.name));
    expect(names.size).toBe(16);

    const state = createInitialAetherState();
    state.safeTicks = 0;
    const rng = mulberry32(state.rngState);
    const events: AetherSoundEvent[] = [];

    // 1. Iron Will (+25 maxHP) + Aether Surge (+2 maxAether) + Aegis Shield
    grantRelic(state, RELIC_IRON_WILL, events, rng);
    grantRelic(state, RELIC_AETHER_SURGE, events, rng);
    grantRelic(state, RELIC_AEGIS_SHIELD, events, rng);
    expect(state.hero.maxHp).toBe(125);
    expect(state.hero.maxAether).toBe(5);
    expect(state.hero.aegisCd).toBe(0);

    // 2. Prism Split + Ricochet Bolt + Chain Lightning
    grantRelic(state, RELIC_PRISM_SPLIT, events, rng);
    grantRelic(state, RELIC_RICOCHET_BOLT, events, rng);
    grantRelic(state, RELIC_CHAIN_LIGHTNING, events, rng);

    const e0 = state.enemies[0];
    const e1 = state.enemies[1];
    const e2 = state.enemies[2];
    e0.x = 0;
    e0.z = -1.5;
    e1.x = 2.4;
    e1.z = -1.5;
    e2.x = 6.0;
    e2.z = -6.0;
    e0.hp = 200;
    e1.hp = 200;
    e2.hp = 500; // держим комнату в фазе боя на время всех проверок синергий
    state.hero.x = 0;
    state.hero.z = 1.5;
    state.hero.facing = -Math.PI * 0.5;

    stepAether(state, FIXED_DT, makeInput(['KeyK']));
    const heroBolts = state.projectiles.filter((p) => p.fromHero);
    expect(heroBolts.length).toBe(3); // Prism Split -> 3 снаряда!
    expect(heroBolts[0].bouncesLeft).toBeGreaterThanOrEqual(2); // Ricochet Bolt!

    let sawLightning = false;
    for (let i = 0; i < 25; i++) {
      const ev = stepAether(state, FIXED_DT, makeInput());
      if (ev.some((e) => e.type === 'lightning') || state.lightning.length > 0) {
        sawLightning = true;
      }
    }
    expect(sawLightning).toBe(true);
    expect(e0.hp).toBeLessThan(200);
    expect(e1.hp).toBeLessThan(200);

    // 3. Dash Nova + Frost Wake + Cinder Trail + Phantom Step
    grantRelic(state, RELIC_DASH_NOVA, events, rng);
    grantRelic(state, RELIC_FROST_WAKE, events, rng);
    grantRelic(state, RELIC_CINDER_TRAIL, events, rng);
    grantRelic(state, RELIC_PHANTOM_STEP, events, rng);

    e0.x = 0;
    e0.z = -2.2;
    state.hero.x = 0;
    state.hero.z = 1.2;
    state.hero.dashCd = 0;
    stepAether(state, FIXED_DT, makeInput(['Space', 'KeyW']));
    expect(state.zones.some((z) => z.kind === 'decoy')).toBe(true);
    let sawNova = false;
    for (let i = 0; i < 16; i++) {
      const ev = stepAether(state, FIXED_DT, makeInput());
      if (ev.some((e) => e.type === 'nova')) sawNova = true;
    }
    expect(sawNova).toBe(true);
    expect(state.zones.some((z) => z.kind === 'frost')).toBe(true);
    expect(state.zones.some((z) => z.kind === 'cinder')).toBe(true);

    // 4. Solar Cleave + Twin Strike + Executioner + Vampiric Edge + Orbiting Blades + Soul Harvest
    grantRelic(state, RELIC_SOLAR_CLEAVE, events, rng);
    grantRelic(state, RELIC_TWIN_STRIKE, events, rng);
    grantRelic(state, RELIC_EXECUTIONER, events, rng);
    grantRelic(state, RELIC_VAMPIRIC_EDGE, events, rng);
    grantRelic(state, RELIC_ORBITING_BLADES, events, rng);
    grantRelic(state, RELIC_SOUL_HARVEST, events, rng);

    state.hero.hp = 80;
    state.hero.aether = 1;
    state.hero.attackCd = 0;
    state.hitStopTicks = 0;
    const victim = state.enemies[0];
    expect(victim).toBeDefined();
    victim.x = state.hero.x;
    victim.z = state.hero.z - 1.6;
    victim.hp = 15; // добьём ударом -> Vampiric Edge + Soul Harvest + Twin Strike echo
    stepAether(state, FIXED_DT, makeInput(['KeyJ']));
    expect(state.hero.echoSlashTicks).toBeGreaterThan(0);
    expect(state.hero.hp).toBeGreaterThan(80); // Vampiric Edge heal on kill
    expect(state.hero.aether).toBeGreaterThanOrEqual(2); // Soul Harvest +1 Aether
  });

  it('runs Relic Altar 1-of-3 choice (click & keys), 2-portal progression, and all 3 multi-phase bosses to Victory', () => {
    const state = createInitialAetherState();
    state.safeTicks = 0;

    // Зачищаем комнату 1-1 -> пробуждается Алтарь Реликвий
    for (const e of state.enemies) e.hp = 0;
    stepAether(state, FIXED_DT, makeInput());
    expect(state.altarActive).toBe(true);
    expect(state.phase).toBe('cleared');

    // Подходим к алтарю текущей локации -> открывается выбор 1 из 3 реликвий
    const layout11 = generateRoomLayout(state.seed, state.biome, state.room);
    state.hero.x = layout11.altarPos[0];
    state.hero.z = layout11.altarPos[1];
    stepAether(state, FIXED_DT, makeInput());
    expect(state.phase).toBe('relic');
    expect(state.relicChoices).not.toBeNull();
    const choices = state.relicChoices;
    if (!choices) return;
    expect(new Set(choices).size).toBe(3);

    // Выбираем карточку №2 кликом по RELIC_CARD_RECTS[1]
    const card1 = RELIC_CARD_RECTS[1];
    stepAether(
      state,
      FIXED_DT,
      makeInput([], card1.x + card1.w * 0.5, card1.y + card1.h * 0.5, 1, false),
    );
    expect(state.phase).toBe('cleared');
    expect(state.relicLevels[choices[1]]).toBe(1);
    expect(state.portals[0].active).toBe(true);
    expect(state.portals[1].active).toBe(true);

    // Входим в портал 1 ('forge') с неполным HP -> переход в комнату 1-2 + бонус урона (+18%) + межкомнатный отхил (+15%)
    state.hero.hp = 60;
    state.hero.x = state.portals[1].x;
    state.hero.z = state.portals[1].z;
    stepAether(state, FIXED_DT, makeInput());
    expect(state.biome).toBe(0);
    expect(state.room).toBe(1);
    expect(state.hero.damageBonusPct).toBe(18);
    expect(state.hero.hp).toBeGreaterThan(60);

    // Проверяем фазы и сбалансированные HP всех 3 боссов (Warden 510 -> Colossus 780 -> Archon 1120 -> Victory!)
    const seenBossHp: number[] = [];
    for (let stepIdx = 0; stepIdx < 12; stepIdx++) {
      if (state.room === 3 && state.enemies[0]?.isBoss) {
        seenBossHp.push(state.enemies[0].maxHp);
      }
      if (state.biome === 2 && state.room === 3) break;
      // Убиваем врагов текущей комнаты и идём к алтарю/порталу
      for (const e of state.enemies) e.hp = 0;
      stepAether(state, FIXED_DT, makeInput());
      if (state.altarActive) {
        const curLayout = generateRoomLayout(state.seed, state.biome, state.room);
        state.hero.x = curLayout.altarPos[0];
        state.hero.z = curLayout.altarPos[1];
        stepAether(state, FIXED_DT, makeInput());
        stepAether(state, FIXED_DT, makeInput(['Digit1']));
      }
      if (state.status === 'victory') break;
      state.hero.x = state.portals[0].x;
      state.hero.z = state.portals[0].z;
      stepAether(state, FIXED_DT, makeInput());
    }

    expect(seenBossHp).toEqual([510, 780, 1120]);
    expect(state.biome).toBe(2);
    expect(state.room).toBe(3);
    const archon = state.enemies[0];
    expect(archon.archetype).toBe('bossArchon');
    expect(archon.bossPhase).toBe(1);
    expect(archon.maxHp).toBeLessThanOrEqual(2047); // безопасно в 11 битах сериализации

    // Пробиваем до Фазы 2 и Фазы 3 ударами в ближнем бою
    state.safeTicks = 0;
    state.hero.x = archon.x;
    state.hero.z = archon.z + 1.8;
    state.hero.facing = -Math.PI * 0.5;
    archon.hp = Math.round(archon.maxHp * 0.65);
    stepAether(state, FIXED_DT, makeInput(['KeyJ']));
    expect(archon.bossPhase).toBe(2);

    // Отпускаем KeyJ на 1 тик, затем пробиваем до Фазы 3
    stepAether(state, FIXED_DT, makeInput());
    state.hero.attackCd = 0;
    state.hitStopTicks = 0;
    state.hero.x = archon.x;
    state.hero.z = archon.z + 1.8;
    archon.hp = Math.round(archon.maxHp * 0.3);
    stepAether(state, FIXED_DT, makeInput(['KeyJ']));
    expect(archon.bossPhase).toBe(3);

    // Победа над Archon of the Spire -> status === 'victory' (после hit-stop)
    archon.hp = 0;
    for (let i = 0; i < 8; i++) stepAether(state, FIXED_DT, makeInput());
    expect(state.status).toBe('victory');
  });

  it('auto-aims toward nearest enemy on touch devices and handles Game Over + onRestart', () => {
    const game = createGame();
    game.loadDefaultState();
    expect(game.meta.touchControls).toBe('custom');
    expect(game.getStatusOverlay?.()).toBeNull();

    const state = deserializeAetherState(game.serializeState());
    state.safeTicks = 0;
    state.hero.facing = Math.PI * 0.5; // смотрит на юг (от врага)
    state.enemies[0].x = state.hero.x;
    state.enemies[0].z = state.hero.z - 2.0; // враг на севере
    const hpBefore = state.enemies[0].hp;

    // На тач-устройстве нажатие ATK (KeyJ) авто-наводится на ближайшего врага!
    stepAether(state, FIXED_DT, makeInput(['KeyJ'], 0.5, 0.5, 0, true));
    expect(state.enemies[0].hp).toBeLessThan(hpBefore);

    // Game Over -> getStatusOverlay() + Aether Revives + onRestart()
    state.hero.hp = 0;
    state.status = 'gameover';
    game.deserializeState(serializeAetherState(state));
    const over = game.getStatusOverlay?.();
    expect(over?.title).toBe('Fallen in the Spire');
    expect(over?.actionLabel).toBe('Retry Room (Enter) — 3 left');
    game.onRestart?.();
    expect(game.getStatusOverlay?.()).toBeNull();
    expect(deserializeAetherState(game.serializeState()).revivesLeft).toBe(MAX_AETHER_REVIVES);
  });

  it('grants 3 Aether Revives per run to retry the current room with full HP and all relics, then resets to 1-1 at 0 revives (#55)', () => {
    const game = createGame();
    game.loadDefaultState();
    expect(game.meta.tutorial).toContain('3 Aether Revives');

    // Собираем реликвии, зачищаем 1-1 и переходим в комнату 1-2 через портал Forge
    const st = deserializeAetherState(game.serializeState());
    expect(st.revivesLeft).toBe(MAX_AETHER_REVIVES);
    const rng = mulberry32(st.rngState);
    const ev: AetherSoundEvent[] = [];
    grantRelic(st, RELIC_IRON_WILL, ev, rng);
    grantRelic(st, RELIC_CHAIN_LIGHTNING, ev, rng);
    st.altarClaimed = true;
    for (const e of st.enemies) e.hp = 0;
    stepAether(st, FIXED_DT, makeInput());
    st.hero.x = st.portals[1].x;
    st.hero.z = st.portals[1].z;
    stepAether(st, FIXED_DT, makeInput());
    expect(st.biome).toBe(0);
    expect(st.room).toBe(1);
    expect(st.hero.damageBonusPct).toBe(18);
    expect(st.hero.maxHp).toBe(125);

    // 3 последовательные смерти в комнате 1-2: onStatusAction() тратит 1 revive и перезапускает 1-2 с полным HP и реликвиями!
    for (let expectedLeft = 3; expectedLeft >= 1; expectedLeft--) {
      st.hero.hp = 0;
      st.status = 'gameover';
      game.deserializeState(serializeAetherState(st));

      const overlay = game.getStatusOverlay?.();
      expect(overlay?.title).toBe('Fallen in the Spire');
      expect(overlay?.actionLabel).toBe(`Retry Room (Enter) — ${expectedLeft} left`);
      expect(overlay?.subtitle).toContain(`Revives: ${expectedLeft}/${MAX_AETHER_REVIVES}`);

      game.onStatusAction?.();
      expect(game.getStatusOverlay?.()).toBeNull();

      const afterRetry = deserializeAetherState(game.serializeState());
      expect(afterRetry.status).toBe('playing');
      expect(afterRetry.biome).toBe(0);
      expect(afterRetry.room).toBe(1); // остались в текущей комнате 1-2!
      expect(afterRetry.revivesLeft).toBe(expectedLeft - 1);
      expect(afterRetry.hero.hp).toBe(125); // полное HP с учётом Iron Will!
      expect(afterRetry.hero.maxHp).toBe(125);
      expect(afterRetry.hero.aether).toBe(afterRetry.hero.maxAether);
      expect(afterRetry.hero.damageBonusPct).toBe(18);
      expect(afterRetry.relicLevels[RELIC_IRON_WILL]).toBe(1);
      expect(afterRetry.relicLevels[RELIC_CHAIN_LIGHTNING]).toBe(1);
      expect(afterRetry.enemies.length).toBeGreaterThan(0);

      // Синхронизируем st для следующей итерации
      Object.assign(st, afterRetry);
    }

    // 4-я смерть при revivesLeft === 0 -> кнопка 'New Run (Enter)' и полный сброс в 1-1 с 3 revives
    st.hero.hp = 0;
    st.status = 'gameover';
    game.deserializeState(serializeAetherState(st));

    const finalOverlay = game.getStatusOverlay?.();
    expect(finalOverlay?.actionLabel).toBe('New Run (Enter)');
    expect(finalOverlay?.subtitle).toContain('No Revives Left');

    game.onStatusAction?.();
    const fresh = deserializeAetherState(game.serializeState());
    expect(fresh.status).toBe('playing');
    expect(fresh.biome).toBe(0);
    expect(fresh.room).toBe(0);
    expect(fresh.revivesLeft).toBe(MAX_AETHER_REVIVES);
    expect(fresh.hero.maxHp).toBe(100);
    expect(fresh.hero.hp).toBe(100);
    expect(fresh.relicLevels[RELIC_IRON_WILL]).toBe(0);
    expect(fresh.relicLevels[RELIC_CHAIN_LIGHTNING]).toBe(0);
  });
});

describe('Aether Spire — deterministic serialization <= 4 KB and render contract', () => {
  it('round-trips serialize -> deserialize -> serialize byte-for-byte within <= 4 KB and stays identical over 300 ticks', () => {
    const scripted = (t: number): InputSnapshot => {
      const keys: string[] = [];
      if (t < 80) keys.push('KeyW');
      else if (t < 160) keys.push('KeyA');
      else if (t < 240) keys.push('KeyD');
      else keys.push('KeyS');
      if (t % 22 === 5) keys.push('KeyJ');
      if (t % 45 === 10) keys.push('KeyK');
      if (t % 55 === 15) keys.push('Space');
      return makeInput(keys, 0.52, 0.42, 0, true);
    };

    const gA = createGame();
    gA.loadDefaultState();
    // Проверяем сериализацию нетривиального revivesLeft (например, 1 после двух возрождений)
    const seeded = deserializeAetherState(gA.serializeState());
    seeded.revivesLeft = 1;
    gA.deserializeState(serializeAetherState(seeded));
    for (let i = 0; i < 65; i++) {
      gA.step(FIXED_DT, scripted(i));
    }

    const snap = gA.serializeState();
    expect(snap.length).toBeGreaterThan(180);
    expect(snap.length).toBeLessThanOrEqual(4096);

    const gB = createGame();
    gB.deserializeState(snap);
    expect(gB.serializeState()).toEqual(snap);
    expect(deserializeAetherState(gB.serializeState()).revivesLeft).toBe(1);

    for (let i = 0; i < 300; i++) {
      const inp = scripted(65 + i);
      gA.step(FIXED_DT, inp);
      gB.step(FIXED_DT, { ...inp, keysDown: new Set(inp.keysDown) });
    }

    const finalA = gA.serializeState();
    const finalB = gB.serializeState();
    expect(finalA.length).toBeLessThanOrEqual(4096);
    expect(finalB).toEqual(finalA);
  });

  it('rejects unsupported state versions cleanly', () => {
    const bad = serializeAetherState(createInitialAetherState());
    bad[0] = 99;
    expect(() => deserializeAetherState(bad)).toThrow(/Unsupported Aether Spire state version/);
  });

  it('passes all 19 meshes to AetherRenderer, emits FloorSegments/runeCenter (<= 12 lights), forwards resize(w, h), and emits finite debug overlay', () => {
    let initMeshes: Record<AetherMeshId, MeshData> | null = null;
    let lastFrame: AetherRenderFrame | null = null;
    const resizeCalls: Array<[number, number]> = [];

    const mockRenderer: AetherRenderer = {
      init(_canvas, meshes) {
        initMeshes = meshes;
      },
      render(frame) {
        lastFrame = frame;
      },
      resize(width, height) {
        resizeCalls.push([width, height]);
      },
    };

    const game = createGame({ renderer: mockRenderer });
    expect(game.meta.id).toBe('aether-spire');
    expect(game.meta.resolution).toEqual([RESOLUTION_WIDTH, RESOLUTION_HEIGHT]);
    expect((game.meta.tutorial ?? '').split('\n').length).toBe(4);

    const fakeCanvas = { width: RESOLUTION_WIDTH, height: RESOLUTION_HEIGHT } as HTMLCanvasElement;
    game.init(fakeCanvas, null);
    game.resize?.(1920, 1080);
    game.resize?.(2560, 1440);
    expect(resizeCalls).toEqual([
      [1920, 1080],
      [2560, 1440],
    ]);

    game.loadDefaultState();
    game.render(0);

    expect(initMeshes).not.toBeNull();
    expect(Object.keys(initMeshes ?? {}).length).toBe(19);
    expect(lastFrame).not.toBeNull();
    if (!lastFrame) return;

    const frame = lastFrame as AetherRenderFrame;
    expect(frame.arena.biome).toBe(0);
    expect(frame.arena.segments.length).toBe(5);
    expect(frame.arena.segments.length).toBeLessThanOrEqual(MAX_FLOOR_SEGMENTS);
    expect(frame.arena.runeCenter).toEqual([0, 0]);
    expect(frame.instances.length).toBeGreaterThan(15);
    expect(frame.lights.length).toBeGreaterThan(0);
    expect(frame.lights.length).toBeLessThanOrEqual(MAX_POINT_LIGHTS);
    expect(frame.hud.biomeName).toBe('SUNKEN CLOISTER');
    expect(frame.hud.roomNumber).toBe(1);

    // Проверяем также buildAetherRenderFrame в режиме выбора реликвий
    const st = createInitialAetherState();
    st.phase = 'relic';
    st.relicChoices = [0, 1, 2];
    const relicFrame = buildAetherRenderFrame(st, 0);
    expect(relicFrame.hud.relicChoice?.length).toBe(3);

    const overlay = game.getDebugOverlayGeometry?.() ?? new Float32Array();
    expect(overlay.length).toBeGreaterThanOrEqual(20);
    expect(overlay.length % 4).toBe(0);
    for (let i = 0; i < overlay.length; i++) {
      expect(Number.isFinite(overlay[i])).toBe(true);
    }
  });

  it('decays all screen/combat flashes, shake, and particles cleanly to 0 across relic choice, portal transitions, low HP, and gameover (#49)', () => {
    const state = createInitialAetherState();
    state.safeTicks = 0;

    // 1. Вспышки урона/лечения не залипают в режиме выбора реликвии (phase === 'relic')
    state.phase = 'relic';
    state.relicChoices = [0, 1, 2];
    state.hero.hurtFlash = 16;
    state.hero.healFlash = 22;
    state.transitionFlash = 1.0;
    state.shakeMag = 0.5;
    state.enemies[0].hitFlash = 10;

    const initialFrame = buildAetherRenderFrame(state, 0);
    expect(initialFrame.hud.hitFlash).toBeLessThanOrEqual(1);
    expect(initialFrame.hud.healFlash).toBeLessThanOrEqual(1);
    expect(initialFrame.arena.transitionFlash).toBeLessThanOrEqual(1);

    for (let i = 0; i < 30; i++) {
      stepAether(state, FIXED_DT, makeInput());
    }
    const relicAfter = buildAetherRenderFrame(state, 0);
    expect(relicAfter.hud.hitFlash).toBe(0);
    expect(relicAfter.hud.healFlash).toBe(0);
    expect(relicAfter.arena.transitionFlash).toBe(0);
    expect(relicAfter.camera.shake).toBe(0);
    expect(state.enemies[0].hitFlash).toBe(0);

    // 2. При смертельном уроне в Obsidian Forge (gameover) вспышка, тряска и частицы полностью затухают
    const forgeState = createInitialAetherState();
    forgeState.biome = 1;
    forgeState.room = 0;
    forgeState.safeTicks = 0;
    forgeState.hero.hp = 5;
    const forgeLayout = generateRoomLayout(forgeState.seed, 1, 0);
    const lavaHazard = forgeLayout.hazards.find((h) => h.kind === 'lava');
    expect(lavaHazard).toBeDefined();
    if (!lavaHazard) return;
    forgeState.hero.x = lavaHazard.x;
    forgeState.hero.z = lavaHazard.z;
    forgeState.tick = 21; // на следующем тике (22) лава нанесёт 12 урона -> gameover
    stepAether(forgeState, FIXED_DT, makeInput());
    expect(forgeState.status).toBe('gameover');
    expect(forgeState.hero.hurtFlash).toBeGreaterThan(0);
    expect(forgeState.shakeMag).toBeGreaterThan(0);

    for (let i = 0; i < 45; i++) {
      stepAether(forgeState, FIXED_DT, makeInput());
    }
    const overFrame = buildAetherRenderFrame(forgeState, 0);
    expect(overFrame.hud.hitFlash).toBe(0);
    expect(overFrame.hud.healFlash).toBe(0);
    expect(overFrame.arena.transitionFlash).toBe(0);
    expect(overFrame.camera.shake).toBe(0);
    expect(overFrame.particles.length).toBe(0);
    expect(overFrame.slashes.length).toBe(0);
    expect(overFrame.lightning.length).toBe(0);
    expect(overFrame.lights.length).toBeLessThanOrEqual(MAX_POINT_LIGHTS);
    for (const l of overFrame.lights) {
      expect(Number.isFinite(l.intensity)).toBe(true);
      expect(l.intensity).toBeGreaterThan(0);
      expect(l.intensity).toBeLessThanOrEqual(3.5);
    }
  });
});
