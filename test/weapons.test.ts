import { expect, test } from 'vitest';
import { DT, WEAPONS, type ItemId, type WeaponId } from '../src/shared/config.ts';
import { SHOT_LOOKS, SHOT_STRIDE, ZONE_STRIDE } from '../src/shared/protocol.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

function armed(id: WeaponId, items: Partial<Record<ItemId, number>> = {}) {
  const w = makeWorld(1);
  w.chests = [];
  const p = player(w, 0);
  p.weapons = [{ id, level: 1, timer: 0 }];
  p.items = items;
  return { w, p };
}

/** Damage per second to a target held at (x, y) for 18 s. */
function dps(id: WeaponId, items: Partial<Record<ItemId, number>> = {}, x = 2, y = 0, kind: 'tank' | 'boss' | 'walker' = 'tank'): number {
  const { w } = armed(id, items);
  const e = addEnemy(w, kind, x, y, 1e6);
  for (let i = 0; i < 18 / DT; i++) {
    Object.assign(e, { x, y });
    player(w, 0).hp = 140;
    w.step();
  }
  return (1e6 - e.hp) / 18;
}

test('the aura hits everything around the player, but nothing outside it', () => {
  const { w } = armed('aura');
  const inside = [addEnemy(w, 'tank', 2, 0), addEnemy(w, 'tank', -2, 0)];
  const outside = addEnemy(w, 'tank', 0, WEAPONS.aura.radius + 1);
  run(w, DT);
  expect(inside.map((e) => e.hp)).toEqual([76, 76]);
  expect(outside.hp).toBe(80);
});

test('knives fly at the nearest enemy, wherever the player faces, and stop at the first one', () => {
  const { w, p } = armed('knife');
  p.facing = 0;
  const near = addEnemy(w, 'tank', -3, 0);
  const behind = addEnemy(w, 'tank', -5, 0);
  const faced = addEnemy(w, 'tank', 5, 0);
  run(w, 0.4);
  expect([near.hp, behind.hp, faced.hp]).toEqual([72, 80, 80]);
});

test('an axe rises, falls back and passes through every enemy it meets once', () => {
  const { w } = armed('axe');
  player(w, 0).weapons[0]!.timer = 0;
  const a = addEnemy(w, 'tank', 2, 0, 1000);
  run(w, DT);
  expect(w.shots[0]!.vy).toBeLessThan(0);
  const b = addEnemy(w, 'tank', 2, 1, 1000);
  for (let i = 0; i < 1.8 / DT; i++) {
    Object.assign(a, { x: 2, y: 0 });
    Object.assign(b, { x: 2, y: 1.5 });
    w.step();
  }
  expect([a.hp, b.hp]).toEqual([976, 976]);
});

test('the ring reaches enemies touching the player', () => {
  expect(dps('orbit', {}, 0.95, 0, 'walker')).toBeGreaterThan(9);
  expect(dps('bladestorm', {}, 0.95, 0, 'walker')).toBeGreaterThan(55);
});

test('large targets do not take extra ring or axe hits', () => {
  expect(dps('orbit', {}, 3, 0, 'boss')).toBeLessThan(16); // every 4 s phase may start with one hit per ring
  expect(dps('axehalo', {}, 3, 0, 'boss')).toBeLessThan(60);
});

test('items change the new weapons', () => {
  expect(dps('orbit', { duration: 5 })).toBeGreaterThan(dps('orbit') * 1.2);
  expect(dps('orbit', { shotSpeed: 5 })).toBeGreaterThan(dps('orbit') * 1.2);
  expect(dps('orbit', { amount: 2 })).toBeGreaterThan(dps('orbit') * 1.3);
  expect(dps('knife', { amount: 1 })).toBeGreaterThan(dps('knife') * 1.6);
  expect(dps('axe', { amount: 1 })).toBeGreaterThan(dps('axe') * 1.7);
  expect(dps('aura', { amount: 2 })).toBeCloseTo(dps('aura'), 5);
  expect(dps('aura', { cooldown: 5 })).toBeGreaterThan(dps('aura') * 1.4);
  expect(dps('axehalo', { cooldown: 5 })).toBeGreaterThan(dps('axehalo') * 1.4);
});

test('blade storm throws blades outward through enemies', () => {
  const { w } = armed('bladestorm');
  const line = [6, 8].map((x) => addEnemy(w, 'tank', x, 0, 1000));
  run(w, 0.8);
  for (const e of line) expect([952, 949]).toContain(e.hp); // the first is already losing HP to the poison
});

test('rings and the aura are part of the picture sent to clients', () => {
  const ring = armed('orbit').w;
  addEnemy(ring, 'tank', 20, 0);
  run(ring, DT);
  const { shots } = buildSnapshot(ring, 'p0', 0);
  expect(shots).toHaveLength(WEAPONS.orbit.count * SHOT_STRIDE);
  expect(shots[1]).toBe(SHOT_LOOKS.indexOf('ring'));
  expect(new Set(shots.filter((_, i) => i % SHOT_STRIDE === 0)).size).toBe(WEAPONS.orbit.count);
  const { zones } = buildSnapshot(armed('aura').w, 'p0', 0);
  expect(zones).toHaveLength(ZONE_STRIDE);
  expect(zones[1]).toBe(2);
});
