import { expect, test } from 'vitest';
import { PACKS, WEAPONS, type CharacterId, type WeaponId } from '../src/shared/config.ts';
import { damageEnemy, spawnEnemy } from '../src/server/sim/enemies.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

/** Damage dealt in 12 s to one immobile target next to a player who faces it. */
function damageIn12s(id: WeaponId, level = 1, character: CharacterId = 'guardian'): number {
  const w = makeWorld(1, { character });
  const p = player(w, 0);
  p.weapons = [{ id, level, timer: 0 }];
  const e = addEnemy(w, 'tank', 2, 0, 1e6);
  for (let i = 0; i < 240; i++) {
    e.x = 2;
    e.y = 0;
    w.step();
  }
  return 1e6 - e.hp;
}

test.each([
  ['oil', 12.3], // the breaking bottle hurts too
  ['spark', 15],
  ['chain', 10],
  ['lightning', 15],
  ['inferno', 59.4],
  ['stormwhip', 40.5],
  ['orbit', 16],
  ['knife', 19],
  ['aura', 10],
  ['axe', 12],
  ['goldrings', 33.75], // its aura is not counted here
  ['kurcer', 57],
  ['net', 11.3],
  ['pelican', 12],
  ['stork', 71], // about 19 of it from its dives
] as const)('%s deals about %d DPS to a single target', (id, dps) => {
  const measured = damageIn12s(id) / 12;
  expect(measured).toBeGreaterThan(dps * 0.9);
  expect(measured).toBeLessThan(dps * 1.1);
});

test('each weapon level adds 40% of base damage', () => {
  expect(damageIn12s('chain', 3) / damageIn12s('chain', 1)).toBeCloseTo(1.8, 5);
});

test('the marksman fires 10% sooner', () => {
  expect(damageIn12s('spark', 1, 'marksman')).toBeGreaterThan(damageIn12s('spark'));
});

test('chain only hits enemies in front', () => {
  const w = makeWorld(1);
  player(w, 0).weapons = [{ id: 'chain', level: 1, timer: 0 }];
  const front = addEnemy(w, 'tank', 2, 0);
  const back = addEnemy(w, 'tank', -2, 0);
  run(w, 0.05);
  expect(front.hp).toBe(80 - WEAPONS.chain.damage);
  expect(back.hp).toBe(80);
});

const jumped = 80 - WEAPONS.stormwhip.damage * WEAPONS.stormwhip.jumpDamage;

test('storm whip jumps to 3 more enemies for half damage', () => {
  const w = makeWorld(1);
  player(w, 0).weapons = [{ id: 'stormwhip', level: 1, timer: 0 }];
  addEnemy(w, 'tank', 3, 0);
  const others = [6, 6.5, 7, 7.5, 8, 8.5, 9].map((x) => addEnemy(w, 'tank', x, 0, 80));
  run(w, 0.05);
  expect(others.map((e) => e.hp)).toEqual([jumped, jumped, jumped, 80, 80, 80, 80]);
});

test('more shots give the storm whip more jumps, not a second turn', () => {
  const w = makeWorld(1);
  player(w, 0).weapons = [{ id: 'stormwhip', level: 1, timer: 0 }];
  player(w, 0).items = { amount: 1 };
  const near = addEnemy(w, 'tank', 3, 0, 100);
  const others = Array.from({ length: 9 }, (_, i) => addEnemy(w, 'tank', 6 + i * 0.3, 0, 80));
  run(w, 0.05);
  expect(near.hp).toBe(100 - WEAPONS.stormwhip.damage);
  expect(others.filter((e) => e.hp === jumped)).toHaveLength(4);
});

test('storm whip swings all the way around', () => {
  const w = makeWorld(1);
  player(w, 0).weapons = [{ id: 'stormwhip', level: 1, timer: 0 }];
  const around = [[3, 0], [-3, 0], [0, 3], [0, -3]].map(([x, y]) => addEnemy(w, 'tank', x!, y!, 100));
  run(w, 0.05);
  expect(around.map((e) => e.hp)).toEqual(Array(4).fill(100 - WEAPONS.stormwhip.damage));
});

test.each(['chain', 'stormwhip'] as const)('%s wets enemies: they walk at half speed for 0.5 s', (id) => {
  const steps = (armed: boolean) => {
    const w = makeWorld(1);
    player(w, 0).weapons = armed ? [{ id, level: 1, timer: 0 }] : [];
    const e = addEnemy(w, 'hive', 3, 0, 1e6); // too heavy to be thrown far
    run(w, 0.05);
    player(w, 0).weapons = [];
    e.push = undefined;
    const xs = [e.x];
    for (let i = 0; i < 20; i++) xs.push((run(w, 0.05), e.x));
    return xs.slice(1).map((x, i) => xs[i]! - x);
  };
  const [dry, wet] = [steps(false), steps(true)];
  expect(wet[2]! / dry[2]!).toBeCloseTo(0.5, 5);
  expect(wet[15]! / dry[15]!).toBeCloseTo(1, 5);
});

test('a killed enemy drops a gem worth its XP', () => {
  const w = makeWorld(1);
  const e = addEnemy(w, 'tank', 20, 0);
  damageEnemy(w, e, 999, 0, 0, 'p0');
  run(w, 0.05);
  expect(w.enemies).toHaveLength(0);
  expect(w.gems).toMatchObject([{ xp: 5 }]);
});

test('the shielded miniboss ignores damage from its front half and takes it from behind', () => {
  const w = makeWorld(1);
  const e = addEnemy(w, 'shielded', 5, 0, 1000);
  e.facing = Math.PI; // looks toward -x
  damageEnemy(w, e, 100, 0, 0, 'p0');
  expect(e.hp).toBe(1000);
  damageEnemy(w, e, 100, 10, 0, 'p0');
  expect(e.hp).toBe(900);
});

test('a pack heals only its collector', () => {
  const w = makeWorld(2);
  player(w, 0).hp = player(w, 1).hp = 10;
  w.packs.push({ x: 30, y: 0, kind: 'large' });
  player(w, 1).x = 30;
  run(w, 0.05);
  expect([player(w, 0).hp, player(w, 1).hp]).toEqual([10, 80]);
  expect(w.packs).toHaveLength(0);
});

test('packs need a touch, are not taken at full HP, and never overheal', () => {
  const w = makeWorld(1);
  w.packs.push({ x: 1.5, y: 0, kind: 'small' }, { x: 0, y: 0, kind: 'large' });
  run(w, 0.05);
  expect(w.packs).toHaveLength(2);
  player(w, 0).hp = 130;
  run(w, 0.05);
  expect(player(w, 0).hp).toBe(140);
  expect(w.packs).toMatchObject([{ kind: 'small' }]);
});

test('normal enemies rarely drop a small pack; spawned ones drop nothing', () => {
  const w = makeWorld(1);
  for (let i = 0; i < 5000; i++) damageEnemy(w, addEnemy(w, 'walker', 30, 0), 999, 0, 0, 'p0');
  const expected = 5000 * PACKS.dropChance;
  expect(w.packs.length).toBeGreaterThan(expected * 0.4);
  expect(w.packs.length).toBeLessThan(expected * 1.8);
  w.packs.length = w.gems.length = 0;
  for (let i = 0; i < 5000; i++) damageEnemy(w, spawnEnemy(w, 'walker', 30, 0, 1, { loot: false }), 999, 0, 0, 'p0');
  expect(w.packs).toHaveLength(0);
  expect(w.gems).toHaveLength(0);
});

test('the hive spawns 3 walkers every 2 s without loot', () => {
  const w = makeWorld(1);
  addEnemy(w, 'hive', 30, 0, 100);
  run(w, 2.05);
  const walkers = w.enemies.filter((e) => e.kind === 'walker');
  expect(walkers).toHaveLength(3);
  expect(walkers.every((e) => !e.loot)).toBe(true);
});
