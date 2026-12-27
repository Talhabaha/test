import { expect, test } from 'vitest';
import { addXp, autoPick, drawCards, gainWeapon, xpNeeded } from '../src/server/sim/progression.ts';
import { BASE_WEAPON_IDS, EVOLUTIONS, EVOLVE_LEVEL, PLAYER, RUN, WEAPONS, WEAPON_DAMAGE_PER_LEVEL } from '../src/shared/config.ts';
import { addGem } from '../src/server/sim/pickups.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { addEnemy, makeWorld, player, run, seeded } from './helpers.ts';

test('XP needed grows with the level and with living players', () => {
  const w = makeWorld(3);
  expect(xpNeeded(w)).toBe(3 * RUN.xpFactor);
  player(w, 0).status = 'dead';
  expect(xpNeeded(w)).toBe(2 * RUN.xpFactor);
  w.level = 5;
  expect(xpNeeded(w)).toBe(2 * Math.round(RUN.xpFactor * 5 ** RUN.xpExponent));
});

test('a gem inside pickup range flies to the player and feeds the shared pool', () => {
  const w = makeWorld(2);
  addGem(w, -3, 0, 5);
  run(w, 0.1);
  expect(w.xp).toBe(0);
  expect(w.gems[0]!.x).toBeGreaterThan(-3);
  run(w, 0.8);
  expect(w.xp).toBe(5);
  expect(w.gems).toHaveLength(0);
});

test('a gem outside pickup range stays where it is', () => {
  const w = makeWorld(1);
  addGem(w, 0, PLAYER.pickupRange + 0.1, 5);
  run(w, 1);
  expect(w.gems[0]).toMatchObject({ x: 0, y: PLAYER.pickupRange + 0.1 });
});

test('an attracted gem catches a player who keeps running away', () => {
  const w = makeWorld(1);
  addGem(w, -3, 0, 5);
  w.setInput('p0', 1, 0);
  run(w, 2);
  expect(w.xp).toBe(5);
});

test('a gem lets go when its player falls', () => {
  const w = makeWorld(2);
  player(w, 1).x = 60;
  addGem(w, -3, 0, 5);
  run(w, 0.1);
  w.hurtPlayer(player(w, 0), 999);
  run(w, 0.05);
  const { x } = w.gems[0]!;
  run(w, 1);
  expect(w.gems[0]!.x).toBe(x);
});

test('level-up pauses the clock, resolves when time is up and does not heal', () => {
  const w = makeWorld(2);
  player(w, 0).hp = 10;
  addXp(w, 16);
  run(w, 0.05);
  expect(w.phase).toBe('levelup');
  const clock = w.clock;
  run(w, RUN.levelUpSeconds - 0.1);
  expect(w.phase).toBe('levelup');
  expect(w.clock).toBe(clock);
  run(w, 0.2);
  expect(w.phase).toBe('run');
  expect(w.level).toBe(2);
  expect(player(w, 0).weapons).toHaveLength(1);
  expect(player(w, 0).hp).toBe(10);
});

test('the pause ends early once everybody has picked, and a pick is final', () => {
  const w = makeWorld(2);
  addXp(w, 16);
  run(w, 0.05);
  const card = w.choices.get('p0')!.cards[1]!;
  w.choose('p0', 1);
  w.choose('p0', 0);
  w.choose('p1', 7); // invalid, ignored
  run(w, 0.05);
  expect(w.phase).toBe('levelup');
  w.choose('p1', 0);
  run(w, 0.05);
  expect(w.phase).toBe('run');
  expect(player(w, 0).weapons.map((o) => o.id)).toEqual([card]);
});

test('dead players still choose weapons', () => {
  const w = makeWorld(2);
  player(w, 0).status = 'dead';
  addXp(w, 8);
  run(w, 0.05);
  expect(w.choices.has('p0')).toBe(true);
});

test('two level-ups earned at once are resolved one after the other', () => {
  const w = makeWorld(1);
  addXp(w, xpNeeded(w));
  w.level = 2;
  addXp(w, xpNeeded(w));
  w.level = 1;
  run(w, 0.05);
  w.choose('p0', 0);
  run(w, 0.05);
  expect(w.level).toBe(3);
  expect(w.phase).toBe('levelup');
});

test('paired weapons at the merge level turn into the evolved weapon and free a slot', () => {
  const w = makeWorld(1);
  const p = player(w, 0);
  for (let i = 0; i < EVOLVE_LEVEL; i++) gainWeapon(p, 'oil');
  for (let i = 0; i < EVOLVE_LEVEL - 1; i++) gainWeapon(p, 'spark');
  expect(p.weapons).toHaveLength(2);
  gainWeapon(p, 'spark');
  expect(p.weapons.map((o) => o.id)).toEqual(['inferno']);
});

test('the flare keeps shooting the nearest enemy at its level after it merges into the molotov', () => {
  const w = makeWorld(1);
  const p = player(w, 0);
  p.weapons = [];
  for (let i = 0; i < EVOLVE_LEVEL + 1; i++) gainWeapon(p, 'spark');
  for (let i = 0; i < EVOLVE_LEVEL; i++) gainWeapon(p, 'oil');
  expect(p.weapons.map((o) => o.id)).toEqual(['inferno']);
  addEnemy(w, 'tank', 0, 9);
  addEnemy(w, 'tank', 6, 0);
  run(w, 0.05);
  const flares = w.shots.filter((s) => s.look === 'spark');
  expect(flares).toHaveLength(1);
  expect(flares[0]!.vx).toBeCloseTo(WEAPONS.spark.speed, 5);
  expect(flares[0]!.damage).toBeCloseTo(WEAPONS.spark.damage * (1 + WEAPON_DAMAGE_PER_LEVEL * EVOLVE_LEVEL), 5);
  run(w, WEAPONS.spark.interval);
  expect(w.shots.some((s) => s.look === 'spark' && s.id !== flares[0]!.id)).toBe(true);
});

test('every weapon has exactly one evolution', () => {
  expect(EVOLUTIONS.flatMap((e) => e.from).sort()).toEqual([...BASE_WEAPON_IDS].sort());
});

test('cards are distinct, never offer evolved or maxed weapons, and include an owned weapon or partner', () => {
  const w = makeWorld(1);
  const p = player(w, 0);
  for (let i = 0; i < 5; i++) gainWeapon(p, 'chain');
  for (let seed = 0; seed < 50; seed++) {
    const cards = drawCards(p, seeded(seed));
    expect(new Set(cards).size).toBe(3);
    expect(cards).not.toContain('chain');
    expect(cards).toContain('lightning');
  }
  for (let i = 0; i < EVOLVE_LEVEL; i++) gainWeapon(p, 'lightning');
  for (let seed = 0; seed < 50; seed++) {
    const cards = drawCards(p, seeded(seed));
    expect(cards).not.toContain('chain');
    expect(cards).not.toContain('lightning');
  }
});

test('auto pick takes the card closest to an evolution', () => {
  const w = makeWorld(1);
  const p = player(w, 0);
  for (let i = 0; i < EVOLVE_LEVEL; i++) gainWeapon(p, 'chain');
  gainWeapon(p, 'oil');
  expect(autoPick(p, ['spark', 'chain', 'lightning'])).toBe(2);
});

test('with every evolution owned, a level-up does not pause the game', () => {
  const w = makeWorld(1);
  for (const id of BASE_WEAPON_IDS) for (let i = 0; i < EVOLVE_LEVEL; i++) gainWeapon(player(w, 0), id);
  player(w, 0).weapons.forEach((o) => (o.timer = 99));
  addXp(w, 8);
  run(w, 0.05);
  expect(w.phase).toBe('run');
  expect(w.level).toBe(2);
});

test('the aura keeps burning at its level after it merges with the rings', () => {
  const w = makeWorld(1);
  const p = player(w, 0);
  for (let i = 0; i < 4; i++) gainWeapon(p, 'aura');
  for (let i = 0; i < EVOLVE_LEVEL; i++) gainWeapon(p, 'orbit');
  expect(p.weapons.map((o) => o.id)).toEqual(['goldrings']);
  p.weapons[0]!.timer = 100;
  const e = addEnemy(w, 'tank', 0.4, 0, 1000); // inside the rings' circle, only the aura reaches it
  run(w, 0.05);
  expect(e.hp).toBeCloseTo(1000 - WEAPONS.aura.damage * 2.2, 5);
  expect(buildSnapshot(w, 'p0', 0).zones[1]).toBe(2);
});

test('a player can swap the level-up cards for others twice in a run', () => {
  const w = makeWorld(2);
  const p = player(w, 0);
  p.weapons = [{ id: 'chain', level: 1, timer: 0 }];
  addXp(w, 1000);
  run(w, 0.05);
  const cards = () => w.choices.get('p0')!.cards;
  const mates = w.choices.get('p1')!.cards;
  const first = cards();
  expect(buildSnapshot(w, 'p0', 0).choice!.rerolls).toBe(RUN.rerolls);
  w.choiceTimer = 0.5;
  w.reroll('p0');
  const second = cards();
  expect(w.choiceTimer).toBe(RUN.rerollSeconds);
  expect(second).toHaveLength(3);
  expect(second.filter((id) => first.includes(id)).length).toBe(0); // 8 on offer, so 3 new ones exist
  expect(second.some((id) => id === 'chain' || id === 'lightning') || first.includes('chain') && first.includes('lightning')).toBe(true);
  expect(w.choices.get('p1')!.cards).toBe(mates);
  w.reroll('p0');
  const third = cards();
  w.reroll('p0');
  expect(cards()).toBe(third);
  expect(buildSnapshot(w, 'p0', 0).choice!.rerolls).toBe(0);
  expect(p.rerolls).toBe(0);
  expect(player(w, 1).rerolls).toBe(RUN.rerolls);
});

test('no reroll is spent after picking or when there are no other cards', () => {
  const w = makeWorld(1);
  const p = player(w, 0);
  addXp(w, 1000);
  run(w, 0.05);
  w.choices.get('p0')!.picked = 0;
  w.reroll('p0');
  expect(p.rerolls).toBe(RUN.rerolls);
  w.choices.set('p0', { cards: ['knife', 'axe'], picked: null });
  p.weapons = (['inferno', 'stormwhip', 'goldrings', 'knife', 'axe'] as const).map((id) => ({ id, level: 1, timer: 0 }));
  w.reroll('p0');
  expect(p.rerolls).toBe(RUN.rerolls);
  expect(buildSnapshot(w, 'p0', 0).choice!.rerolls).toBe(0);
});
