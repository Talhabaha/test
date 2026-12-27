import {
  BASE_WEAPON_IDS, EVOLUTIONS, EVOLVE_LEVEL, PLAYER, RUN, WEAPON_MAX_LEVEL, type BaseWeaponId,
} from '../../shared/config.ts';
import type { Choice, Player } from './types.ts';
import type { World } from './world.ts';

export function xpNeeded(w: World): number {
  let living = 0;
  for (const p of w.players.values()) if (p.status !== 'dead') living++;
  return Math.round(RUN.xpFactor * w.level ** RUN.xpExponent) * Math.max(1, living);
}

export function addXp(w: World, amount: number): void {
  w.xp += amount;
}

const levelOf = (p: Player, id: BaseWeaponId): number => p.weapons.find((o) => o.id === id)?.level ?? 0;
const evolutionOf = (id: BaseWeaponId) => EVOLUTIONS.find((e) => e.from.includes(id));

/** Adds the weapon or raises its level, then merges a finished pair. */
export function gainWeapon(p: Player, id: BaseWeaponId): void {
  const owned = p.weapons.find((o) => o.id === id);
  if (owned) owned.level = Math.min(WEAPON_MAX_LEVEL, owned.level + 1);
  else p.weapons.push({ id, level: 1, timer: 0 });

  const evolution = evolutionOf(id);
  if (!evolution || evolution.from.some((part) => levelOf(p, part) < EVOLVE_LEVEL)) return;
  const keeps = evolution.to === 'goldrings' ? p.weapons.find((o) => o.id === 'aura') : undefined;
  p.weapons = p.weapons.filter((o) => !(evolution.from as readonly string[]).includes(o.id));
  p.weapons.push({ id: evolution.to, level: 1, timer: 0, keeps });
}

function offerable(p: Player): BaseWeaponId[] {
  const slotsFull = p.weapons.length >= PLAYER.weaponSlots;
  return BASE_WEAPON_IDS.filter((id) => {
    const evolution = evolutionOf(id);
    if (evolution && p.weapons.some((o) => o.id === evolution.to)) return false;
    const level = levelOf(p, id);
    return level === 0 ? !slotsFull : level < WEAPON_MAX_LEVEL;
  });
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** Up to 3 distinct cards; one of them is an owned weapon or the partner of one, if any is left. Those in seen come only if nothing else is. */
export function drawCards(p: Player, rng: () => number, seen: BaseWeaponId[] = []): BaseWeaponId[] {
  const offer = offerable(p);
  const pool = [...shuffle(offer.filter((id) => !seen.includes(id)), rng), ...shuffle(offer.filter((id) => seen.includes(id)), rng)];
  const related = pool.find((id) => levelOf(p, id) > 0 || evolutionOf(id)?.from.some((part) => levelOf(p, part) > 0));
  const ordered = related ? [related, ...pool.filter((id) => id !== related)] : pool;
  return shuffle(ordered.slice(0, RUN.cardsPerLevelUp), rng);
}

/** How often this player may still ask for other cards; 0 when there are none. */
export function rerollsLeft(p: Player, choice: Choice): number {
  return offerable(p).some((id) => !choice.cards.includes(id)) ? p.rerolls : 0;
}

/** Index of the card that leaves the fewest level-ups to an evolution. */
export function autoPick(p: Player, cards: BaseWeaponId[]): number {
  const cost = (id: BaseWeaponId): number => {
    const evolution = evolutionOf(id);
    if (!evolution || levelOf(p, id) >= EVOLVE_LEVEL) return Infinity;
    return evolution.from.reduce((sum, part) => sum + Math.max(0, EVOLVE_LEVEL - levelOf(p, part)), 0);
  };
  let best = 0;
  cards.forEach((id, i) => {
    if (cost(id) < cost(cards[best]!)) best = i;
  });
  return best;
}

/** Starts the next level-up if the team has the XP. */
export function tryLevelUp(w: World): void {
  while (w.phase === 'run') {
    const needed = xpNeeded(w);
    if (w.xp < needed) return;
    w.xp -= needed;
    w.level++;
    w.choices.clear();
    for (const p of w.players.values()) {
      const cards = drawCards(p, w.rng);
      if (cards.length > 0) w.choices.set(p.id, { cards, picked: null });
    }
    if (w.choices.size === 0) continue;
    w.phase = 'levelup';
    w.choiceTimer = RUN.levelUpSeconds;
  }
}

export function stepLevelUp(w: World, dt: number): void {
  w.choiceTimer -= dt;
  const timeUp = w.choiceTimer <= 1e-9;
  let waiting = false;
  for (const [id, choice] of w.choices) {
    if (choice.picked !== null) continue;
    if (timeUp || !w.players.get(id)?.connected) w.choose(id, autoPick(w.players.get(id)!, choice.cards));
    else waiting = true;
  }
  if (waiting) return;
  w.choices.clear();
  w.phase = 'run';
  tryLevelUp(w);
}
