import { expect, test } from 'vitest';
import { CHARACTERS, CHESTS, CRITS_SHOWN, DT, GOLD, ITEMS, ITEM_IDS, PLAYER, POWERS, RARITIES, REVIVE, WEAPONS, type ItemId } from '../src/shared/config.ts';
import { startBoss } from '../src/server/sim/boss.ts';
import { COORD_SCALE } from '../src/shared/protocol.ts';
import { damageEnemy } from '../src/server/sim/enemies.ts';
import { giveItem, statsOf } from '../src/server/sim/items.ts';
import { addCoin, addGem } from '../src/server/sim/pickups.ts';
import type { Chest } from '../src/server/sim/types.ts';
import type { World } from '../src/server/sim/world.ts';
import { buildSnapshot, loadout } from '../src/server/snapshot.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

/** One player at the origin on an empty map. */
function solo(count = 1) {
  const w = makeWorld(count);
  w.chests = [];
  return w;
}

test('damage, cooldown and area items change what weapons do', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { damage: 2, cooldown: 5, area: 5 };
  p.weapons = [{ id: 'chain', level: 1, timer: 0 }];
  const e = addEnemy(w, 'tank', 4.5, 0, 1000); // out of reach without the area item
  run(w, DT);
  expect(1000 - e.hp).toBeCloseTo(WEAPONS.chain.damage * (1 + 2 * ITEMS.damage.step), 5);
  expect(p.weapons[0]!.timer).toBeCloseTo(WEAPONS.chain.interval * (1 + 5 * ITEMS.cooldown.step), 5);
});

test('shot speed and duration items', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { shotSpeed: 5, duration: 5 };
  p.weapons = [{ id: 'spark', level: 1, timer: 0 }, { id: 'oil', level: 1, timer: 0 }];
  addEnemy(w, 'tank', 7, 0, 1000);
  run(w, DT);
  expect(w.shots[0]!.vx).toBeCloseTo(WEAPONS.spark.speed * 1.5, 5);
  expect(w.thrown[0]!.zone.life).toBeCloseTo(WEAPONS.oil.duration * 1.5, 5);
});

test('the amount item adds shots, puddles, bolts and a sweep behind', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { amount: 1 };
  p.weapons = (['spark', 'oil', 'lightning'] as const).map((id) => ({ id, level: 1, timer: 0 }));
  addEnemy(w, 'tank', 7, 0, 1000);
  addEnemy(w, 'tank', -7, 0, 1000);
  run(w, DT);
  expect(w.shots).toHaveLength(2);
  expect(w.thrown).toHaveLength(2);
  expect(w.effects.filter((e) => e.kind === 'bolt')).toHaveLength(2);

  const v = solo();
  player(v, 0).items = { amount: 1 };
  player(v, 0).weapons = [{ id: 'chain', level: 1, timer: 0 }];
  const behind = addEnemy(v, 'tank', -2, 0, 1000);
  run(v, DT);
  expect(behind.hp).toBe(1000 - WEAPONS.chain.damage);
});

test('armor takes 1 off every hit but never below 1', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { armor: 5 };
  w.hurtPlayer(p, 12);
  expect(p.hp).toBe(133);
  w.hurtPlayer(p, 3);
  expect(p.hp).toBe(132);
});

test('the health item raises max HP without filling it', () => {
  const w = solo();
  giveItem(w, player(w, 0), 'health');
  expect(player(w, 0)).toMatchObject({ hp: 140, maxHp: 140 * (1 + ITEMS.health.step) });
});

test('speed and pickup items', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { speed: 5, pickup: 4 };
  addGem(w, 0, PLAYER.pickupRange * (0.9 + 4 * ITEMS.pickup.step), 1);
  w.setInput('p0', 1, 0);
  run(w, DT);
  expect(p.x).toBeCloseTo(PLAYER.speed * (1 + 5 * ITEMS.speed.step) * DT, 5);
  expect(w.gems[0]!.target).toBe('p0');
});

test('random items skip maxed ones', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = Object.fromEntries(ITEM_IDS.filter((id) => id !== 'armor').map((id) => [id, ITEMS[id].max]));
  for (let i = 0; i < 6; i++) giveItem(w, p);
  expect(p.items.armor).toBe(ITEMS.armor.max);
});

test('chests give rarer colors less often, as their weights say', () => {
  const w = solo();
  const p = player(w, 0);
  const total = ITEM_IDS.reduce((sum, id) => sum + RARITIES[ITEMS[id].rarity].weight, 0);
  const seen: Partial<Record<ItemId, number>> = {};
  const n = 20000;
  for (let i = 0; i < n; i++) {
    p.items = {};
    giveItem(w, p);
    const [id] = Object.keys(p.items) as ItemId[];
    seen[id!] = (seen[id!] ?? 0) + 1;
  }
  for (const id of ITEM_IDS) expect(Math.abs((seen[id] ?? 0) / n - RARITIES[ITEMS[id].rarity].weight / total), id).toBeLessThan(0.012);
  const weights = Object.values(RARITIES).map((r) => r.weight);
  expect(weights).toEqual([...weights].sort((a, b) => b - a));
});

test('gold flies to its collector and belongs to them alone', () => {
  const w = solo(2);
  addCoin(w, -3, 0, GOLD.pileValue);
  run(w, 1);
  expect([player(w, 0).gold, player(w, 1).gold]).toEqual([GOLD.pileValue, 0]);
});

test('every enemy leaves gold, and gold lying close together becomes one coin', () => {
  const w = solo();
  for (const x of [20, 20.3, 30]) damageEnemy(w, addEnemy(w, 'walker', x, 0), 999, 0, 0, 'p0');
  expect(w.coins.map((c) => c.value)).toEqual([2 * GOLD.perEnemy, GOLD.perEnemy]);
  player(w, 0).x = 20;
  run(w, 1);
  expect(player(w, 0).gold).toBe(2 * GOLD.perEnemy);
});

test('from time to time an enemy leaves a free chest for whoever opens it', () => {
  const w = solo(2);
  const kill = () => damageEnemy(w, addEnemy(w, 'walker', 20, 0), 999, 0, 0, 'p0');
  kill();
  expect(w.chests).toHaveLength(0);
  w.clock = CHESTS.dropEvery;
  kill();
  kill();
  kill();
  expect(w.chests).toHaveLength(2); // one per player
  player(w, 1).x = 20;
  run(w, DT);
  expect(w.chests).toHaveLength(0);
  expect([0, 1].map((i) => Object.values(player(w, i).items).reduce((a, b) => a + b, 0))).toEqual([0, 2]);
});

test('about 3 piles per minute appear for each living player', () => {
  const w = makeWorld(2, { waves: true });
  w.chests = [];
  for (const p of w.players.values()) p.hp = p.maxHp = 1e9;
  let piles = 0;
  let last = 0;
  for (let i = 0; i < 1200; i++) {
    w.step();
    for (const c of w.coins) if (c.id > last) [last, piles] = [c.id, piles + 1];
  }
  expect(piles).toBe(2 * GOLD.pilesPerMinute);
});

test('a map chest opens for gold, its price is personal and rises', () => {
  const w = solo(2);
  const chest = () => w.chests.push({ x: 0, y: 0, eligible: null });
  chest();
  player(w, 0).gold = CHESTS.firstPrice - 1;
  run(w, DT);
  expect(w.chests).toHaveLength(1);
  player(w, 0).gold = 2 * CHESTS.firstPrice + CHESTS.priceStep + 1;
  run(w, DT);
  expect(w.chests).toHaveLength(0);
  expect(player(w, 0).gold).toBe(CHESTS.firstPrice + CHESTS.priceStep + 1);
  expect(Object.values(player(w, 0).items)).toEqual([1]);
  chest();
  run(w, DT);
  expect(player(w, 0).gold).toBe(1);
});

test('the map starts with its share of chests per player', () => {
  expect(makeWorld(3).chests).toHaveLength(3 * CHESTS.perPlayer);
});

test('a miniboss chest is free and rewards everyone who damaged it, whoever opens it', () => {
  const w = solo(3);
  const e = addEnemy(w, 'hive', 40, 0, 100);
  damageEnemy(w, e, 10, 0, 0, 'p0');
  damageEnemy(w, e, 999, 0, 0, 'p1');
  expect(w.chests).toHaveLength(1);
  player(w, 2).x = 40;
  run(w, DT);
  expect(w.chests).toHaveLength(0);
  expect([0, 1, 2].map((i) => Object.keys(player(w, i).items).length)).toEqual([1, 1, 0]);
  expect(player(w, 0).chestsOpened).toBe(0);
});

test('at 10:00 unopened miniboss chests pay out and the ground is cleared', () => {
  const w = solo();
  w.chests.push({ x: 50, y: 0, eligible: new Set(['p0']) }, { x: 60, y: 0, eligible: null });
  addCoin(w, 50, 0, 1);
  w.powers.push({ x: 50, y: 0, kind: 'freeze' });
  w.clock = 599.98;
  run(w, 0.05);
  expect(Object.keys(player(w, 0).items)).toHaveLength(1);
  expect([w.chests, w.coins, w.powers]).toEqual([[], [], []]);
});

test('freeze stops nearby enemies for 10 s: no movement, no contact damage, still hurtable', () => {
  const w = solo();
  const near = addEnemy(w, 'walker', 0.5, 0, 1000);
  const far = addEnemy(w, 'walker', 26, 0, 1000);
  const mini = addEnemy(w, 'hive', 10, 0, 1000);
  w.powers.push({ x: 0, y: 0, kind: 'freeze' });
  player(w, 0).hurtTimer = 0.1;
  run(w, DT);
  const x = near.x;
  run(w, 2);
  expect(near.x).toBe(x);
  expect(player(w, 0).hp).toBe(140);
  expect(far.x).toBeLessThan(25);
  expect(mini.x).toBeLessThan(9);
  expect(damageEnemy(w, near, 1, 0, 0, 'p0')).toBe(true);
  w.enemies = [near];
  run(w, POWERS.freeze.seconds);
  expect(player(w, 0).hp).toBeLessThan(140);
});

test('magnet brings in all XP on the map', () => {
  const w = solo();
  addGem(w, 10, 0, 3);
  addGem(w, 75, 0, 2);
  w.powers.push({ x: 0, y: 0, kind: 'magnet' });
  run(w, 1.5);
  expect(w.xp).toBe(5);
});

test('clear kills normal enemies within 25 u; they leave XP but no powers', () => {
  const w = solo();
  for (let i = 0; i < 3000; i++) addEnemy(w, 'walker', 24, 0);
  addEnemy(w, 'walker', 26.5, 0);
  addEnemy(w, 'shielded', 10, 0, 500);
  w.powers.push({ x: 0, y: 0, kind: 'clear' });
  run(w, DT);
  expect(w.enemies.map((e) => e.kind).sort()).toEqual(['shielded', 'walker']);
  expect(w.gems.length).toBeGreaterThan(0);
  expect(w.powers).toHaveLength(0);
});

test('stats combine the character and the items', () => {
  const w = makeWorld(1, { character: 'marksman' });
  player(w, 0).items = { cooldown: 5 };
  expect(statsOf(player(w, 0)).cooldown).toBeCloseTo(0.9 * (1 + 5 * ITEMS.cooldown.step), 5);
});

test('Korsan starts with the knife and earns as much gold as the others', () => {
  const earn = (character: 'pirate' | 'guardian') => {
    const w = makeWorld(1, { character, armed: true });
    const p = player(w, 0);
    for (let i = 0; i < 100; i++) {
      addCoin(w, p.x, p.y, 1);
      run(w, DT);
    }
    return { gold: p.gold, weapon: p.weapons[0]!.id };
  };
  expect(earn('pirate')).toEqual({ gold: 100, weapon: 'knife' });
  expect(earn('guardian').gold).toBe(100);
});

test('Korsan sometimes finds two items in a chest of any kind, others never do', () => {
  const found = (character: 'pirate' | 'guardian', open: (w: World) => void) => {
    const w = makeWorld(1, { character });
    const p = player(w, 0);
    let doubles = 0;
    for (let i = 0; i < 1000; i++) {
      p.items = {};
      p.gold = 1e6;
      w.chests = [];
      open(w);
      run(w, DT);
      const items = Object.values(p.items).reduce((a, b) => a + b, 0);
      expect([1, 2]).toContain(items);
      expect(buildSnapshot(w, 'p0', 0).self!.gains).toHaveLength(items);
      if (items === 2) doubles++;
    }
    return doubles / 1000;
  };
  const kinds = [null, 'opener', new Set(['p0'])] as const;
  for (const eligible of kinds) {
    const open = (w: World) => w.chests.push({ x: 0, y: 0, eligible: eligible as Chest['eligible'] });
    expect(Math.abs(found('pirate', open) - CHARACTERS.pirate.secondItem)).toBeLessThan(0.03);
    expect(found('guardian', open)).toBe(0);
  }
  expect(CHARACTERS.pirate.secondItem).toBe(0.05);
});

test('the soup heals a little all the time, more with each level, and only its owner', () => {
  const healed = (level: number) => {
    const w = makeWorld(2);
    const p = player(w, 0);
    p.items = { regen: level };
    p.hp = player(w, 1).hp = 1;
    p.maxHp = 1e4; // far from full
    run(w, DT);
    expect(p.hp).toBeCloseTo(1 + p.maxHp * ITEMS.regen.step * level * DT, 8); // every tick, never in jumps
    run(w, 60 - DT);
    expect(player(w, 1).hp).toBe(1);
    return (p.hp - 1) / p.maxHp;
  };
  expect(healed(1)).toBeCloseTo(ITEMS.regen.step * 60, 5);
  expect(healed(2) / healed(1)).toBeCloseTo(Math.min(2, 1 / (ITEMS.regen.step * 60)), 1); // unless full
});

test('the soup neither overheals nor lifts the fallen', () => {
  const w = makeWorld(2);
  const p = player(w, 0);
  p.items = { regen: 5 };
  p.hp = p.maxHp - 0.01;
  run(w, 10);
  expect(p.hp).toBe(p.maxHp);
  p.status = 'down';
  p.hp = 0;
  p.bleedOut = 100;
  run(w, 10);
  expect(p.hp).toBe(0);
});

test('the treasure map adds a share to every coin its owner collects', () => {
  const w = solo(2);
  player(w, 0).items = { treasure: 2 };
  for (let i = 0; i < 5; i++) {
    addCoin(w, 0, 0, 1);
    run(w, 1);
  }
  expect(player(w, 0).gold).toBeCloseTo(5 * (1 + 2 * ITEMS.treasure.step), 8);
  expect(buildSnapshot(w, 'p0', 0).self!.gold).toBe(Math.floor(player(w, 0).gold)); // the client sees whole coins
});

test('spines hurt everything that touches the player, as often as contact hurts', () => {
  const hpLeft = (level: number) => {
    const w = solo();
    player(w, 0).items = { thorns: level };
    const touching = [addEnemy(w, 'tank', 0.5, 0, 1000), addEnemy(w, 'tank', -0.5, 0, 1000)];
    const away = addEnemy(w, 'tank', 6, 0, 1000);
    run(w, DT);
    expect(away.hp).toBe(1000);
    const once = touching.map((e) => 1000 - e.hp);
    run(w, PLAYER.contactInterval - 2 * DT);
    expect(touching.map((e) => 1000 - e.hp)).toEqual(once);
    run(w, 2 * DT);
    expect(touching.map((e) => 1000 - e.hp)).toEqual(once.map((d) => d * 2));
    return once;
  };
  expect(hpLeft(0)).toEqual([0, 0]);
  expect(hpLeft(3)).toEqual([3 * ITEMS.thorns.step, 3 * ITEMS.thorns.step]);
});

test('spines throw back what touches the player, but not the boss-sized', () => {
  const gap = (kind: 'walker' | 'shielded', items: Partial<Record<ItemId, number>>) => {
    const w = solo();
    player(w, 0).items = items;
    const e = addEnemy(w, kind, 0.6, 0, 1000);
    e.facing = 0; // a shield would stop the spines
    let far = 0;
    for (let i = 0; i < 6; i++) {
      w.step();
      far = Math.max(far, e.x);
    }
    return far;
  };
  expect(gap('walker', { thorns: 1 })).toBeGreaterThan(gap('walker', {}) + 0.3);
  expect(gap('shielded', { thorns: 1 })).toBeLessThan(gap('shielded', {}) + 0.2);
});

test('the lantern keeps the molotov burning longer', () => {
  const life = (level: number) => {
    const w = solo();
    const p = player(w, 0);
    p.items = { duration: level };
    p.weapons = [{ id: 'inferno', level: 1, timer: 0 }];
    addEnemy(w, 'tank', 6, 0, 1e6);
    run(w, WEAPONS.inferno.flight + 2 * DT);
    return w.zones[0]!.life;
  };
  const longer = WEAPONS.inferno.duration * 3 * ITEMS.duration.step;
  expect(life(3) - life(0)).toBeCloseTo(longer, 5);
});

test('the treasure map shows the way to the nearest chest before it is affordable', () => {
  const w = solo();
  const p = player(w, 0);
  w.chests = [{ x: 30, y: 0, eligible: null }, { x: 0, y: 20, eligible: null }];
  p.gold = 0;
  expect(buildSnapshot(w, 'p0', 0).self!.chest).toBeUndefined();
  p.items = { treasure: 1 };
  expect(buildSnapshot(w, 'p0', 0).self!.chest).toEqual([0, 20 * COORD_SCALE]);
  startBoss(w);
  expect(buildSnapshot(w, 'p0', 0).self!.chest).toBeUndefined();
});

test('an enemy killed by the spines leaves its loot and is gone', () => {
  const w = solo();
  player(w, 0).items = { thorns: 5 };
  addEnemy(w, 'walker', 0.5, 0, 1);
  run(w, DT);
  expect([w.enemies.length, w.kills]).toEqual([0, 1]);
});

test('the compass doubles a share of the hits, but not poison', () => {
  const w = solo();
  player(w, 0).items = { crit: 5 };
  const hits = Array.from({ length: 4000 }, () => {
    const e = addEnemy(w, 'tank', 5, 0, 100);
    damageEnemy(w, e, 10, 0, 0, 'p0');
    return 100 - e.hp;
  });
  expect(new Set(hits)).toEqual(new Set([10, 20]));
  expect(Math.abs(hits.filter((d) => d === 20).length / 4000 - 5 * ITEMS.crit.step)).toBeLessThan(0.03);
  for (let i = 0; i < 200; i++) {
    const e = addEnemy(w, 'tank', 5, 0, 100);
    damageEnemy(w, e, 10, 0, 0, 'p0', 0, true);
    expect(e.hp).toBe(90);
  }
});

test('rum strengthens only below half health', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { rage: 4, damage: 1 };
  p.hp = p.maxHp * 0.5;
  expect(statsOf(p).damage).toBeCloseTo(1 + ITEMS.damage.step, 8);
  p.hp -= 0.1;
  expect(statsOf(p).damage).toBeCloseTo(1 + ITEMS.damage.step + 4 * ITEMS.rage.step, 8);
});

test('the life vest raises its owner once, at half health, safe for a moment', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { revive: 1 };
  const near = addEnemy(w, 'walker', 1, 0, 1000);
  w.hurtPlayer(p, 1000);
  expect(p).toMatchObject({ status: 'up', hp: p.maxHp * REVIVE.hp, revivesUsed: 0 });
  w.hurtPlayer(p, 1000);
  expect(p.hp).toBe(p.maxHp * REVIVE.hp);
  expect(loadout(p).items).toEqual([['revive', 0]]); // shown as used up
  run(w, 0.5);
  expect(near.x).toBeGreaterThan(2); // thrown back
  giveItem(w, p, 'revive');
  expect(p.items.revive).toBe(1); // never a second one
  w.enemies = [];
  run(w, REVIVE.safeSeconds);
  w.hurtPlayer(p, 1000);
  expect(p.status).not.toBe('up');
});

test('the life vest works in the boss fight too, where nobody can be helped up', () => {
  const w = solo();
  const p = player(w, 0);
  p.items = { revive: 1 };
  startBoss(w);
  w.hurtPlayer(p, 1000);
  expect(p.status).toBe('up');
});

test('hits doubled by the compass are shown, a few per player and tick', () => {
  const w = solo();
  player(w, 0).items = { crit: 5 };
  const hit = (push: number) => {
    for (let i = 0; i < 100; i++) damageEnemy(w, addEnemy(w, 'tank', 3, 1, 100), 10, 0, 0, 'p0', push);
  };
  hit(0); // areas and spines
  expect(w.effects).toEqual([]);
  hit(0.5);
  expect(w.effects).toHaveLength(CRITS_SHOWN);
  expect(buildSnapshot(w, 'p0', 0).effects[0]).toEqual(['crit', 3 * COORD_SCALE, COORD_SCALE]);
});

test('blue items come most often, then green, purple, pink and red, both as colors and one by one', () => {
  const order = ['blue', 'green', 'purple', 'pink', 'red'] as const;
  const single = order.map((color) => RARITIES[color].weight);
  const total = order.map((color, i) => single[i]! * Object.values(ITEMS).filter((item) => item.rarity === color).length);
  for (const row of [single, total]) expect(row.every((weight, i) => i === 0 || weight < row[i - 1]!)).toBe(true);
});
