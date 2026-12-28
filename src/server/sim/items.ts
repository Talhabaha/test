import { CHARACTERS, ITEMS, ITEM_IDS, RARITIES, type ItemId } from '../../shared/config.ts';
import type { Player } from './types.ts';
import type { World } from './world.ts';

export interface Stats {
  damage: number;
  cooldown: number;
  area: number;
  shotSpeed: number;
  duration: number;
  /** Extra shots on top of the weapon's own. */
  amount: number;
  armor: number;
  speed: number;
  pickup: number;
  /** Share of max HP that comes back per second. */
  regen: number;
  gold: number;
  /** Damage to each enemy that touches the player. */
  thorns: number;
}

/** Character perks and items combined, as multipliers unless noted in Stats. */
export function statsOf(p: Player): Stats {
  const bonus = (id: ItemId) => (p.items[id] ?? 0) * ITEMS[id].step;
  const character = CHARACTERS[p.character];
  return {
    damage: 1 + bonus('damage') + (p.hp < p.maxHp / 2 ? bonus('rage') : 0),
    cooldown: character.cooldown * (1 + bonus('cooldown')),
    area: character.area * (1 + bonus('area')),
    shotSpeed: 1 + bonus('shotSpeed'),
    duration: 1 + bonus('duration'),
    amount: bonus('amount'),
    armor: bonus('armor'),
    speed: 1 + bonus('speed'),
    pickup: 1 + bonus('pickup'),
    regen: bonus('regen'),
    gold: 1 + bonus('treasure'),
    thorns: bonus('thorns'),
  };
}

function pickByRarity(items: ItemId[], rng: () => number): ItemId | undefined {
  const weight = (id: ItemId) => RARITIES[ITEMS[id].rarity].weight;
  let roll = rng() * items.reduce((sum, id) => sum + weight(id), 0);
  return items.find((id) => (roll -= weight(id)) < 0) ?? items.at(-1);
}

/** Raises an item by one level; if none is named, a random one that is not maxed yet, by rarity. */
export function giveItem(w: World, p: Player, id?: ItemId, from: { x: number; y: number } = p): void {
  const open = ITEM_IDS.filter((item) => (p.items[item] ?? 0) < ITEMS[item].max);
  const item = id ?? pickByRarity(open, w.rng);
  if (!item || !open.includes(item)) return;
  const level = (p.items[item] ?? 0) + 1;
  p.items[item] = level;
  if (item === 'health') p.maxHp = CHARACTERS[p.character].hp * (1 + level * ITEMS.health.step);
  w.gains.push({ player: p.id, item, level, x: from.x, y: from.y });
}
