import { expect, test } from 'vitest';
import { ENEMIES, POISON, WEAPONS } from '../src/shared/config.ts';
import { ENEMY_HIT_FLAG, ENEMY_POISON_FLAG } from '../src/shared/protocol.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

/** One dagger hits a standing enemy; the rest is poison. */
function stabbed(kind: 'tank' | 'shielded', hp: number, level = 1) {
  const w = makeWorld(1);
  const p = player(w, 0);
  p.weapons = [{ id: 'knife', level, timer: 0 }];
  const e = addEnemy(w, kind, 2.5, 0, hp);
  if (kind === 'shielded') e.facing = 0; // its back to the player
  e.frozen = 99;
  for (let i = 0; i < 20 && e.hp === hp; i++) run(w, 0.05);
  p.weapons = [];
  w.shots = [];
  return { w, e };
}
const TICKS = POISON.seconds / POISON.tick;

test('a dagger poisons: damage goes on for a while, without flash or push', () => {
  const { w, e } = stabbed('tank', 1000);
  expect(e.hp).toBe(1000 - WEAPONS.knife.damage);
  expect(buildSnapshot(w, 'p0', 0).enemies[1]! & ENEMY_POISON_FLAG).toBeTruthy();
  e.push = undefined;
  run(w, 0.5);
  const x = e.x;
  let flashes = 0;
  for (let i = 0; i < 80; i++) {
    run(w, 0.05);
    if (buildSnapshot(w, 'p0', 0).enemies[1]! & ENEMY_HIT_FLAG) flashes++;
  }
  expect(1000 - e.hp).toBeCloseTo(WEAPONS.knife.damage + TICKS * POISON.damage, 5);
  expect(flashes).toBe(0);
  expect(e.x).toBe(x);
  expect(buildSnapshot(w, 'p0', 0).enemies[1]! & ENEMY_POISON_FLAG).toBe(0);
});

test('a new hit renews the poison instead of adding to it', () => {
  const w = makeWorld(1);
  player(w, 0).weapons = [{ id: 'knife', level: 1, timer: 0 }];
  const e = addEnemy(w, 'tank', 2.5, 0, 1e6);
  e.frozen = 99;
  run(w, 12);
  const hits = 12 / WEAPONS.knife.interval;
  const most = hits * WEAPONS.knife.damage + (12 / POISON.tick) * POISON.damage;
  expect(1e6 - e.hp).toBeLessThanOrEqual(most);
  expect(1e6 - e.hp).toBeGreaterThan(most * 0.85);
});

test('poison grows with the weapon level, kills, and works through a shield once it is in', () => {
  const { w, e } = stabbed('shielded', 1000, 3);
  e.facing = Math.PI;
  run(w, POISON.seconds + 0.1);
  expect(1000 - e.hp).toBeCloseTo((WEAPONS.knife.damage + TICKS * POISON.damage) * 1.8, 5);
  const weak = stabbed('tank', WEAPONS.knife.damage + POISON.damage);
  run(weak.w, POISON.seconds);
  expect(weak.w.enemies).toHaveLength(0);
  expect(weak.w.xp).toBe(ENEMIES.tank.xp); // already picked up
});
