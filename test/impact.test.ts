import { expect, test } from 'vitest';
import { BOSS, DT, ENEMIES, HIT_FLASH_SECONDS, KNOCKBACK, PLAYER, WEAPONS, type EnemyKind, type WeaponId } from '../src/shared/config.ts';
import { startBoss } from '../src/server/sim/boss.ts';
import { damageEnemy } from '../src/server/sim/enemies.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { COORD_SCALE, ENEMY_HIT_FLAG, THROWN_STRIDE, ZONE_STRIDE } from '../src/shared/protocol.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

/** How far one hit from the origin moves an enemy at x = 5, its own walking left out. */
function pushed(kind: EnemyKind, push: number): number {
  const w = makeWorld(1);
  const [e, free] = [addEnemy(w, kind, 5, 0, 1000), addEnemy(w, kind, 5, 20, 1000)];
  player(w, 0).y = 10; // equally far from both
  damageEnemy(w, e, 1, 0, 0, 'p0', push);
  run(w, 0.3);
  return e.x - free.x;
}

test('a hit throws an enemy back, heavier ones less, minibosses barely', () => {
  const walker = pushed('walker', 0.8);
  expect(walker).toBeGreaterThan(0.7);
  expect(walker).toBeLessThan(1.4); // it also does not walk meanwhile
  expect(pushed('tank', 0.8)).toBeLessThan(walker * 0.6);
  expect(pushed('hive', 0.8)).toBeLessThan(0.3);
  expect(pushed('walker', 0)).toBeCloseTo(0, 5);
});

test('constant hits never hold a walker off for good', () => {
  const w = makeWorld(1);
  const e = addEnemy(w, 'walker', 8, 0, 1e6);
  for (let i = 0; i < 20 / DT && e.x > 1.2; i++) {
    damageEnemy(w, e, 1, 0, 0, 'p0', KNOCKBACK.max);
    w.step();
  }
  expect(e.x).toBeLessThan(1.3);
});

test('the boss is not pushed, and hits show for a tenth of a second', () => {
  const w = makeWorld(1);
  startBoss(w);
  const { enemy } = w.boss!;
  damageEnemy(w, enemy, 1, 5, 0, 'p0', 1);
  expect(enemy.push).toBeUndefined();
  expect(buildSnapshot(w, 'p0', 0).boss!.hit).toBe(true);
  const v = makeWorld(1);
  damageEnemy(v, addEnemy(v, 'tank', 5, 0), 1, 0, 0, 'p0');
  const flag = () => buildSnapshot(v, 'p0', 0).enemies[1]! & ENEMY_HIT_FLAG;
  expect(flag()).toBeTruthy();
  run(v, HIT_FLASH_SECONDS - DT);
  expect(flag()).toBeTruthy();
  run(v, DT);
  expect(flag()).toBe(0);
});

test('a killed enemy leaves a trace that says which way it was thrown', () => {
  const w = makeWorld(1);
  damageEnemy(w, addEnemy(w, 'walker', 0, 5), 99, 0, 0, 'p0');
  expect(w.effects).toMatchObject([{ kind: 'kill', enemy: 'walker', x: 0, y: 5 }]);
  expect(buildSnapshot(w, 'p0', 0).effects).toEqual([['kill', 0, 5 * COORD_SCALE, 0, Math.round((Math.PI / 2) * 100)]]);
});

function thrower(id: WeaponId) {
  const w = makeWorld(1);
  player(w, 0).weapons = [{ id, level: 1, timer: 0 }];
  return w;
}

test('the oil bottle flies first and does nothing until it breaks', () => {
  const w = thrower('oil');
  const e = addEnemy(w, 'tank', 6, 0, 1000);
  run(w, WEAPONS.oil.flight - DT);
  expect(w.zones).toHaveLength(0);
  expect(e.hp).toBe(1000);
  const { thrown } = buildSnapshot(w, 'p0', 0);
  expect(thrown).toHaveLength(THROWN_STRIDE);
  expect(thrown.slice(1, 4)).toEqual([0, 0, 0]);
  expect(thrown[6]).toBeGreaterThan(80);
  run(w, 2 * DT);
  expect(w.thrown).toHaveLength(0);
  expect(w.zones).toHaveLength(1);
  expect(Math.hypot(w.zones[0]!.x - e.x, w.zones[0]!.y - e.y)).toBeLessThan(0.5); // thrown where it walks to
  run(w, 0.6);
  expect(e.hp).toBeLessThan(1000);
});

test('the fire pit burns where its barrel landed and follows nobody', () => {
  const w = thrower('inferno');
  const e = addEnemy(w, 'tank', 6, 0, 1e6);
  run(w, WEAPONS.inferno.flight + 2 * DT);
  const [zone] = w.zones;
  const at = { x: zone!.x, y: zone!.y };
  e.x = -8;
  run(w, 1.5);
  expect(w.zones[0]).toMatchObject(at);
  const { zones } = buildSnapshot(w, 'p0', 0);
  expect(zones).toHaveLength(ZONE_STRIDE);
  expect(zones[5]).toBeLessThan(WEAPONS.inferno.duration * 10);
  run(w, 2.5);
  expect(w.zones.map((z) => z.x < 0)).toEqual([true]); // the next barrel went to where the enemy is now
});

test('who opens a chest learns where the item came from, and everyone sees it open', () => {
  const w = makeWorld(2);
  w.chests = [{ x: 0, y: 1, eligible: 'opener' }];
  run(w, DT);
  const snap = buildSnapshot(w, 'p0', 0);
  expect(snap.self!.gains[0]!.slice(1)).toEqual([1, 0, COORD_SCALE]);
  expect(buildSnapshot(w, 'p1', 0).effects).toEqual([['chest', 0, COORD_SCALE, 1]]);
});

/** A boss that is about to leap, with its other attacks switched off. */
function leaping() {
  const w = makeWorld(1);
  startBoss(w);
  const p = player(w, 0);
  p.hp = p.maxHp = 1000;
  Object.assign(w.boss!, { leapTimer: 0, chargeTimer: 99, ringTimer: 99, summonTimer: 99 });
  w.step();
  return { w, p, b: w.boss! };
}
const LEAP_SECONDS = BOSS.leap.crouch + BOSS.leap.flight;

test('the boss leaps onto where the player stood, with a warning first', () => {
  const { w, p, b } = leaping();
  expect(b.state).toBe('crouch');
  const { leap } = buildSnapshot(w, 'p0', 0).boss!;
  expect(leap).toMatchObject({ x: Math.round(p.x * COORD_SCALE), y: Math.round(p.y * COORD_SCALE), air: 0 });
  run(w, LEAP_SECONDS - 0.1);
  expect(p.hp).toBe(1000);
  expect(b.state).toBe('leap');
  run(w, 0.2);
  expect(1000 - p.hp).toBe(BOSS.leap.damage);
  expect(Math.hypot(b.enemy.x - p.x, b.enemy.y - p.y)).toBeLessThan(0.5);
  expect(b.state).toBe('walk');
});

test('a player who reacts within half a second gets away from the leap', () => {
  const { w, p } = leaping();
  run(w, 0.5);
  w.setInput('p0', 0, 1); // sideways along the arena wall, the hard case
  run(w, LEAP_SECONDS - 0.5 + 0.1);
  expect(p.hp).toBe(1000);
});

test('the boss fires two rings one after the other, and there is room between the bullets', () => {
  const w = makeWorld(1);
  startBoss(w);
  player(w, 0).hp = player(w, 0).maxHp = 1e6;
  Object.assign(w.boss!, { leapTimer: 99, chargeTimer: 99, ringTimer: 0 });
  w.step();
  expect(w.shots).toHaveLength(BOSS.ring.count);
  run(w, BOSS.ring.waveGap + DT);
  expect(w.shots.length).toBeGreaterThan(BOSS.ring.count);
  // At half the arena's radius a player fits between two bullets of one ring.
  const between = (2 * Math.PI * (BOSS.arenaRadius / 2)) / BOSS.ring.count;
  expect(between - 2 * (BOSS.ring.radius + PLAYER.radius)).toBeGreaterThan(1);
  expect(ENEMIES.boss.speed).toBeLessThan(PLAYER.speed);
});

test('under constant fire an enemy blinks instead of staying white', () => {
  const w = makeWorld(1);
  const e = addEnemy(w, 'tank', 15, 0, 1e6);
  let white = 0;
  for (let i = 0; i < 100; i++) {
    damageEnemy(w, e, 1, 0, 0, 'p0');
    if (e.hit > 1e-9) white++;
    w.step();
  }
  expect(white).toBeGreaterThan(20);
  expect(white).toBeLessThan(45);
});
