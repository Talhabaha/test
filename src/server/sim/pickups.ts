import {
  CHARACTERS, CHESTS, GEM, GOLD, MAP_HALF_SIZE, PACKS, PLAYER, POWER_RADIUS, SPAWN,
} from '../../shared/config.ts';
import type { GemKind } from '../../shared/protocol.ts';
import { giveItem, statsOf } from './items.ts';
import { usePower } from './powers.ts';
import { addXp } from './progression.ts';
import type { Attracted, Chest, Player } from './types.ts';
import type { World } from './world.ts';

/** Colored gems always land; on a full field, normal XP goes into another normal gem, so no color is lost. */
export function addGem(w: World, x: number, y: number, xp: number, kind: GemKind = 'normal'): void {
  const other = kind === 'normal' && w.gems.length >= SPAWN.maxGems ? w.gems.filter((g) => g.kind === 'normal') : [];
  if (other.length > 0) other[Math.floor(w.rng() * other.length)]!.xp += xp;
  else w.gems.push({ id: w.nextId++, kind, x, y, xp, target: null, speed: 0 });
}

/** Gold on the ground; what lands next to other gold is added to it, so there is less to send and draw. */
export function addCoin(w: World, x: number, y: number, value: number): void {
  const near = w.coins.find((c) => !c.target && Math.hypot(c.x - x, c.y - y) <= GOLD.mergeDistance);
  if (near) near.value += value;
  else if (w.coins.length < GOLD.maxCoins) w.coins.push({ id: w.nextId++, x, y, value, target: null, speed: 0 });
  else w.coins[Math.floor(w.rng() * w.coins.length)]!.value += value;
}

/** Every dropEvery seconds one free chest per player falls from the next enemies that die. */
export function dropChest(w: World, x: number, y: number): void {
  if (w.chestsDropped >= Math.floor((w.clock + 1e-6) / CHESTS.dropEvery) * w.players.size) return;
  w.chestsDropped++;
  w.chests.push({ x, y, eligible: 'opener' });
}

export const chestPrice = (p: Player): number => CHESTS.firstPrice + CHESTS.priceStep * p.chestsOpened;

export function placeChests(w: World): void {
  for (let i = 0; i < w.players.size * CHESTS.perPlayer; i++) {
    let x = 0;
    let y = 0;
    for (let attempt = 0; attempt < 30; attempt++) {
      x = (w.rng() * 2 - 1) * (MAP_HALF_SIZE - 3);
      y = (w.rng() * 2 - 1) * (MAP_HALF_SIZE - 3);
      if (!w.wallAt(x, y, CHESTS.openRange) && Math.hypot(x, y) >= CHESTS.minFromCentre && w.chests.every((c) => Math.hypot(c.x - x, c.y - y) >= CHESTS.minSpacing)) break;
    }
    w.chests.push({ x, y, eligible: null });
  }
}

/** Gold piles appear on a fixed schedule, one per living player each time. */
export function stepGoldSpawns(w: World, dt: number): void {
  w.goldTimer -= dt;
  if (w.goldTimer > 1e-9) return;
  w.goldTimer += 60 / GOLD.pilesPerMinute;
  for (const p of w.living()) {
    let at = { x: p.x, y: p.y };
    for (let attempt = 0; attempt < 16; attempt++) {
      const angle = w.rng() * Math.PI * 2;
      const r = GOLD.minDistance + w.rng() * (GOLD.maxDistance - GOLD.minDistance);
      at = { x: p.x + Math.cos(angle) * r, y: p.y + Math.sin(angle) * r };
      if (w.insideBounds(at.x, at.y) && !w.wallAt(at.x, at.y, 1)) break;
    }
    at = w.clampToBounds(at.x, at.y);
    addCoin(w, at.x, at.y, GOLD.pileValue);
  }
}

/** Moves things in pickup range toward their collector; returns those still on the ground. */
function attract<T extends Attracted>(w: World, items: T[], dt: number, collect: (item: T, by: Player) => void): T[] {
  const collectors = w.standing().map((p) => ({ p, range: PLAYER.pickupRange * statsOf(p).pickup }));
  return items.filter((item) => {
    if (item.target && w.players.get(item.target)?.status !== 'up') item.target = null;
    if (!item.target) {
      let nearest = Infinity;
      for (const { p, range } of collectors) {
        const d = Math.hypot(p.x - item.x, p.y - item.y);
        if (d > range || d >= nearest) continue;
        nearest = d;
        item.target = p.id;
        item.speed = GEM.startSpeed;
      }
      if (!item.target) return true;
    }
    const p = w.players.get(item.target)!;
    const dx = p.x - item.x;
    const dy = p.y - item.y;
    const d = Math.hypot(dx, dy);
    const step = item.speed * dt;
    if (d - step <= GEM.touch) {
      collect(item, p);
      return false;
    }
    item.x += (dx / d) * step;
    item.y += (dy / d) * step;
    item.speed += GEM.acceleration * dt;
    return true;
  });
}

/** What one player finds in a chest: a random item, for some characters now and then two. */
function openFor(w: World, p: Player, chest: Chest): void {
  giveItem(w, p, undefined, chest);
  const { secondItem } = CHARACTERS[p.character];
  if (secondItem > 0 && w.rng() < secondItem) giveItem(w, p, undefined, chest);
}

/** Everyone who earned a miniboss chest gets an item, even while down or dead. */
export function payMinibossChest(w: World, chest: Chest): void {
  if (!(chest.eligible instanceof Set)) return;
  for (const id of chest.eligible) {
    const p = w.players.get(id);
    if (p) openFor(w, p, chest);
  }
}

export function stepPickups(w: World, dt: number): void {
  w.gems = attract(w, w.gems, dt, (gem) => addXp(w, gem.xp));
  w.coins = attract(w, w.coins, dt, (coin, p) => void (p.gold += coin.value * statsOf(p).gold));

  const standing = w.standing();
  const touching = (o: { x: number; y: number }, range: number) =>
    standing.filter((p) => Math.hypot(p.x - o.x, p.y - o.y) <= range);

  w.packs = w.packs.filter((pack) => {
    const { heal, radius } = PACKS[pack.kind];
    const taker = touching(pack, PLAYER.radius + radius).find((p) => p.hp < p.maxHp);
    if (!taker) return true;
    taker.hp = Math.min(taker.maxHp, taker.hp + taker.maxHp * heal);
    return false;
  });

  w.chests = w.chests.filter((chest) => {
    const near = touching(chest, CHESTS.openRange);
    if (chest.eligible) {
      if (near.length === 0) return true;
      w.effects.push({ kind: 'chest', x: chest.x, y: chest.y, free: true });
      if (chest.eligible === 'opener') openFor(w, near[0]!, chest);
      else payMinibossChest(w, chest);
      return false;
    }
    const buyer = near.find((p) => p.gold >= chestPrice(p));
    if (!buyer) return true;
    buyer.gold -= chestPrice(buyer);
    buyer.chestsOpened++;
    w.effects.push({ kind: 'chest', x: chest.x, y: chest.y, free: false });
    openFor(w, buyer, chest);
    return false;
  });

  // Taken out first, because using a power changes other lists.
  const used: [Player, (typeof w.powers)[number]][] = [];
  w.powers = w.powers.filter((power) => {
    const [taker] = touching(power, PLAYER.radius + POWER_RADIUS);
    if (taker) used.push([taker, power]);
    return !taker;
  });
  for (const [p, power] of used) usePower(w, p, power.kind);
}
