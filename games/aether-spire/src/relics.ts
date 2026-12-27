/**
 * 16 реликвий Aether Spire с реальными комбинируемыми синергиями
 * и детерминированный выбор 1 из 3 на Алтаре Реликвий.
 */

import type { Prng } from '@playnewgame/cartridge-core';
import {
  RELIC_COUNT,
  type AetherOwnedRelicView,
  type AetherRelicCardView,
  type RelicId,
  type RgbTuple,
} from './types';

export const RELIC_CHAIN_LIGHTNING: RelicId = 0;
export const RELIC_DASH_NOVA: RelicId = 1;
export const RELIC_ORBITING_BLADES: RelicId = 2;
export const RELIC_RICOCHET_BOLT: RelicId = 3;
export const RELIC_VAMPIRIC_EDGE: RelicId = 4;
export const RELIC_FROST_WAKE: RelicId = 5;
export const RELIC_TWIN_STRIKE: RelicId = 6;
export const RELIC_EXECUTIONER: RelicId = 7;
export const RELIC_AEGIS_SHIELD: RelicId = 8;
export const RELIC_SOLAR_CLEAVE: RelicId = 9;
export const RELIC_AETHER_SURGE: RelicId = 10;
export const RELIC_PHANTOM_STEP: RelicId = 11;
export const RELIC_CINDER_TRAIL: RelicId = 12;
export const RELIC_PRISM_SPLIT: RelicId = 13;
export const RELIC_IRON_WILL: RelicId = 14;
export const RELIC_SOUL_HARVEST: RelicId = 15;

export interface RelicDefinition {
  readonly id: RelicId;
  readonly name: string;
  readonly tag: string;
  readonly desc: string;
  readonly color: RgbTuple;
}

export const RELIC_CATALOG: readonly RelicDefinition[] = [
  {
    id: 0,
    name: 'Chain Lightning',
    tag: 'STORM',
    desc: 'Hits arc lightning to nearby foes',
    color: [0.42, 0.88, 1.0],
  },
  {
    id: 1,
    name: 'Dash Nova',
    tag: 'DASH',
    desc: 'Dash ends in an Aether shockwave',
    color: [0.35, 0.95, 0.92],
  },
  {
    id: 2,
    name: 'Orbiting Blades',
    tag: 'ORBIT',
    desc: 'Spectral blades orbit and slice foes',
    color: [0.76, 0.92, 1.0],
  },
  {
    id: 3,
    name: 'Ricochet Bolt',
    tag: 'CAST',
    desc: 'Aether Bolts bounce to extra foes',
    color: [0.55, 0.65, 1.0],
  },
  {
    id: 4,
    name: 'Vampiric Edge',
    tag: 'BLADE',
    desc: 'Kills and finishers restore HP',
    color: [0.96, 0.24, 0.36],
  },
  {
    id: 5,
    name: 'Frost Wake',
    tag: 'FROST',
    desc: 'Dash and finishers chill and slow foes',
    color: [0.34, 0.78, 1.0],
  },
  {
    id: 6,
    name: 'Twin Strike',
    tag: 'BLADE',
    desc: 'Slashes unleash a delayed echo cut',
    color: [0.98, 0.78, 0.32],
  },
  {
    id: 7,
    name: 'Executioner',
    tag: 'CRIT',
    desc: '+60% crit vs low-HP or afflicted foes',
    color: [1.0, 0.38, 0.22],
  },
  {
    id: 8,
    name: 'Aegis Shield',
    tag: 'WARD',
    desc: 'Arcane barrier absorbs 1 hit / 12s',
    color: [0.95, 0.86, 0.45],
  },
  {
    id: 9,
    name: 'Solar Cleave',
    tag: 'FIRE',
    desc: 'Wider blade arc that ignites enemies',
    color: [1.0, 0.56, 0.16],
  },
  {
    id: 10,
    name: 'Aether Surge',
    tag: 'CAST',
    desc: '+2 Max Aether and +35% Cast damage',
    color: [0.68, 0.42, 1.0],
  },
  {
    id: 11,
    name: 'Phantom Step',
    tag: 'DASH',
    desc: 'Faster Dash + exploding phantom decoy',
    color: [0.78, 0.48, 1.0],
  },
  {
    id: 12,
    name: 'Cinder Trail',
    tag: 'FIRE',
    desc: 'Dash drops burning ember patches',
    color: [1.0, 0.42, 0.14],
  },
  {
    id: 13,
    name: 'Prism Split',
    tag: 'CAST',
    desc: 'Aether Cast splits into 3 prism bolts',
    color: [0.92, 0.46, 1.0],
  },
  {
    id: 14,
    name: 'Iron Will',
    tag: 'WARD',
    desc: '+35 Max HP and -20% damage taken',
    color: [0.65, 0.85, 0.62],
  },
  {
    id: 15,
    name: 'Soul Harvest',
    tag: 'SOUL',
    desc: 'Slain foes erupt and grant +1 Aether',
    color: [0.28, 1.0, 0.68],
  },
] as const;

export function getRelicDef(id: RelicId): RelicDefinition {
  return RELIC_CATALOG[id];
}

export function relicLevel(levels: Uint8Array, id: RelicId): number {
  return levels[id] ?? 0;
}

/**
 * Выбирает 3 различных реликвии на алтаре (приоритет не собранным; если собрано >= 14,
 * допускает усиление существующих до 3-го уровня). Полностью детерминированно по rng.
 */
export function rollRelicChoices(levels: Uint8Array, rng: Prng): [RelicId, RelicId, RelicId] {
  const unowned: RelicId[] = [];
  const upgradable: RelicId[] = [];
  for (let i = 0; i < RELIC_COUNT; i++) {
    const id = i as RelicId;
    const lv = levels[i] ?? 0;
    if (lv === 0) unowned.push(id);
    else if (lv < 3) upgradable.push(id);
  }
  const pool = unowned.length >= 3 ? unowned : [...unowned, ...upgradable];
  while (pool.length < 3) {
    for (let i = 0; i < RELIC_COUNT && pool.length < 3; i++) {
      const id = i as RelicId;
      if (!pool.includes(id)) pool.push(id);
    }
  }
  // Fisher-Yates (частичный на 3 элемента)
  for (let i = 0; i < 3; i++) {
    const j = i + rng.int(0, pool.length - 1 - i);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return [pool[0], pool[1], pool[2]];
}

export function buildRelicChoiceViews(
  choices: readonly [RelicId, RelicId, RelicId],
  levels: Uint8Array,
  hoveredIndex: number,
): [AetherRelicCardView, AetherRelicCardView, AetherRelicCardView] {
  const keys = ['1', '2', '3'] as const;
  return [0, 1, 2].map((idx) => {
    const id = choices[idx];
    const def = RELIC_CATALOG[id];
    return {
      id,
      keyLabel: keys[idx],
      name: def.name,
      tag: def.tag,
      desc: def.desc,
      color: def.color,
      nextLevel: Math.min(3, (levels[id] ?? 0) + 1),
      hovered: hoveredIndex === idx,
    };
  }) as [AetherRelicCardView, AetherRelicCardView, AetherRelicCardView];
}

export function buildOwnedRelicsView(levels: Uint8Array): AetherOwnedRelicView[] {
  const out: AetherOwnedRelicView[] = [];
  for (let i = 0; i < RELIC_COUNT; i++) {
    const lv = levels[i] ?? 0;
    if (lv <= 0) continue;
    const def = RELIC_CATALOG[i];
    out.push({
      id: def.id,
      name: def.name,
      color: def.color,
      level: lv,
    });
  }
  return out;
}
