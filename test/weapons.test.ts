import { expect, test } from 'vitest';
import { ITEMS, DT, WEAPONS, type ItemId, type WeaponId } from '../src/shared/config.ts';
import { orbiters } from '../src/server/sim/weapons.ts';
import { COORD_SCALE, SHOT_LOOKS, SHOT_STRIDE, ZONE_STRIDE } from '../src/shared/protocol.ts';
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
  expect(inside.map((e) => e.hp)).toEqual(Array(2).fill(80 - WEAPONS.aura.damage));
  expect(outside.hp).toBe(80);
});

test('knives fly at the nearest enemy, wherever the player faces, and stop at the first one', () => {
  const { w, p } = armed('knife');
  p.facing = 0;
  const near = addEnemy(w, 'tank', -3, 0);
  const behind = addEnemy(w, 'tank', -5, 0);
  const faced = addEnemy(w, 'tank', 5, 0);
  run(w, 0.4);
  expect([near.hp, behind.hp, faced.hp]).toEqual([80 - WEAPONS.knife.damage, 80, 80]);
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
  expect(dps('goldrings', {}, 0.95, 0, 'walker')).toBeGreaterThan(34);
});

test('large targets do not take extra ring or axe hits', () => {
  expect(dps('orbit', {}, 3, 0, 'boss')).toBeLessThan(24); // every 4 s phase may start with one hit per ring
  expect(dps('kurcer', {}, 3, 0, 'boss')).toBeLessThan(70);
});

test('items change the new weapons', () => {
  expect(dps('orbit', { amount: 2 })).toBeGreaterThan(dps('orbit') * 1.3);
  expect(dps('knife', { amount: 1 })).toBeGreaterThan(dps('knife') * 1.6);
  expect(dps('axe', { amount: 1 })).toBeGreaterThan(dps('axe') * 1.7);
  expect(dps('aura', { amount: 2 })).toBeCloseTo(dps('aura'), 5);
  expect(dps('aura', { cooldown: 5 })).toBeGreaterThan(dps('aura') * 1.2);
  expect(dps('kurcer', { cooldown: 5 })).toBeGreaterThan(dps('kurcer') * 1.2);
});

const KURCER = WEAPONS.kurcer;

test('the dagger oar flies out through every enemy, comes back to where its owner is now, and poisons', () => {
  const { w, p } = armed('kurcer');
  const line = [3, 7].map((x) => addEnemy(w, 'tank', x, 0, 1e4));
  const away = addEnemy(w, 'tank', 0, 6, 1e4);
  const hold = () => {
    line.forEach((e, i) => Object.assign(e, { x: [3, 7][i], y: 0 }));
    Object.assign(away, { x: 0, y: 6 });
  };
  const steps = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      hold();
      w.step();
    }
  };
  steps(KURCER.out);
  expect(w.shots).toHaveLength(1);
  expect(w.shots[0]!.x).toBeGreaterThan(KURCER.reach * 0.9);
  expect(line.every((e) => e.poison)).toBe(true);
  const once = line.map((e) => e.hp);
  p.y = -4;
  steps(KURCER.back - DT);
  expect(Math.hypot(w.shots[0]!.x - p.x, w.shots[0]!.y - p.y)).toBeLessThan(2);
  steps(2 * DT);
  expect(w.shots).toHaveLength(0);
  expect(line[1]!.hp).toBeLessThan(once[1]! - KURCER.damage * 0.9); // hit again on the way back
  expect(away.hp).toBe(1e4);
});

test('more dagger oars go to different sides', () => {
  const { w } = armed('kurcer', { amount: 2 });
  addEnemy(w, 'tank', 5, 0, 1e4);
  run(w, KURCER.out);
  expect(w.shots).toHaveLength(3);
  const angles = w.shots.map((s) => Math.atan2(s.y, s.x)).sort((a, b) => a - b);
  expect(angles[1]! - angles[0]!).toBeGreaterThan(1.5);
  expect(angles[2]! - angles[1]!).toBeGreaterThan(1.5);
});

test('the golden rings never pause', () => {
  const { w } = armed('goldrings');
  for (let i = 0; i < 7; i++) {
    run(w, 1);
    const { shots } = buildSnapshot(w, 'p0', 0);
    expect(shots).toHaveLength(WEAPONS.goldrings.count * SHOT_STRIDE);
    expect(shots[1]).toBe(SHOT_LOOKS.indexOf('goldring'));
  }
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

test.each(['orbit', 'goldrings'] as const)('speed, cooldown, area and duration items do not change %s', (id) => {
  const base = dps(id);
  expect(dps(id, { shotSpeed: 5, cooldown: 5, area: 5, duration: 5 })).toBeCloseTo(base, 5);
  expect(dps(id, { damage: 5 })).toBeCloseTo(base * (1 + 5 * ITEMS.damage.step), 5);

  const { w, p } = armed(id, { amount: 2, shotSpeed: 5, cooldown: 5, area: 5, duration: 5 });
  run(w, DT);
  const rings = orbiters(p, p.weapons[0]!);
  expect(rings).toHaveLength(5); // the merge gives no extra ring
  expect(rings[0]!.radius).toBe(WEAPONS[id].radius);
});

test('the aura inside the merged rings still grows with items', () => {
  const { w, p } = armed('goldrings', { area: 5 });
  p.weapons[0]!.keeps = { id: 'aura', level: 3, timer: 0 };
  const e = addEnemy(w, 'tank', 0, WEAPONS.aura.radius + 0.9, 1e4);
  const { zones } = buildSnapshot(w, 'p0', 0);
  expect(zones[4]! / COORD_SCALE).toBeCloseTo(WEAPONS.aura.radius * (1 + 5 * ITEMS.area.step), 1);
  run(w, DT);
  expect(e.hp).toBeLessThan(1e4);
});
