import { expect, test } from 'vitest';
import { ELITE, ENEMIES, ENEMY_KINDS, GOLD, MINIBOSS, PLAYER, SHARKS, SPAWN, type EnemyKind } from '../src/shared/config.ts';
import { COORD_SCALE, ENEMY_ELITE_FLAG, ENEMY_HIT_FLAG, GEM_KINDS, GEM_STRIDE, LANDINGS, MINIBOSS_STRIDE, THROWN_STRIDE, ZONE_STRIDE } from '../src/shared/protocol.ts';
import { damageEnemy, spawnEnemy } from '../src/server/sim/enemies.ts';
import { addGem } from '../src/server/sim/pickups.ts';
import { xpNeeded } from '../src/server/sim/progression.ts';
import type { Enemy } from '../src/server/sim/types.ts';
import type { World } from '../src/server/sim/world.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

const INK = MINIBOSS.ink;

test.each([[1, 1], [4, 2]])('%d players get %d chest shark(s) at every half minute from 4:30 to 9:30, ever tougher', (players, count) => {
  const w = makeWorld(players, { waves: true });
  for (const p of w.players.values()) p.hp = p.maxHp = 1e9;
  const hp: number[] = [];
  for (const at of [270, 330, 390, 450, 510, 570]) {
    w.enemies = [];
    w.minibossIndex = 99;
    w.clock = at - 0.1;
    run(w, 0.05);
    expect(w.enemies.filter((e) => e.kind === 'elite')).toHaveLength(0);
    run(w, 0.2);
    const elites = w.enemies.filter((e) => e.kind === 'elite');
    expect(elites).toHaveLength(count);
    hp.push(elites[0]!.maxHp);
  }
  expect([hp[0], hp.at(-1)]).toEqual([SHARKS.hp.start, SHARKS.hp.end]);
  expect([...hp].sort((a, b) => a - b)).toEqual(hp);
});

test('jumping ahead does not bring all the chest sharks at once', () => {
  const w = makeWorld(1, { waves: true });
  w.skipTo(480);
  run(w, 0.1);
  expect(w.enemies.filter((e) => e.kind === 'elite')).toHaveLength(0);
});

test.each(['shielded', 'hive', 'octopus', 'elite'] as const)('the miniboss %s leaves a free chest for those who damaged it and a red gem, but no health pack', (kind) => {
  const w = makeWorld(2);
  w.chests = [];
  w.level = 8;
  damageEnemy(w, addEnemy(w, kind, 40, 0, 100), 999, 30, 0, 'p1');
  expect(w.chests).toMatchObject([{ x: 40, y: 0, eligible: new Set(['p1']) }]);
  expect(w.gems).toMatchObject([{ x: 40, y: 0, kind: 'miniboss', xp: Math.round(xpNeeded(w) * MINIBOSS.xpShare) }]);
  expect(w.packs).toHaveLength(0);
});

const horde = (clock: number) => {
  const w = makeWorld(1, { waves: true });
  const p = player(w, 0);
  p.hp = p.maxHp = 1e9;
  const all = new Set<Enemy>();
  for (let i = 0; i < 300; i++) {
    w.enemies = [];
    w.minibossIndex = 99;
    w.sharksSent = 99;
    w.clock = clock;
    w.spawnTimer = 0;
    run(w, 0.05);
    for (const e of w.enemies) all.add(e);
  }
  return [...all];
};

test('from 4:00 on some of the horde are elites: the same enemy with more HP', () => {
  expect(horde(ELITE.from - 1).filter((e) => e.elite)).toHaveLength(0);
  const late = horde(ELITE.from + 1);
  const elites = late.filter((e) => e.elite);
  expect(elites.length / late.length).toBeGreaterThan(ELITE.chance * 0.7);
  expect(elites.length / late.length).toBeLessThan(ELITE.chance * 1.3);
  for (const e of elites) {
    expect(['walker', 'runner', 'weaver', 'tank']).toContain(e.kind);
    expect(e.maxHp).toBeCloseTo(late.find((o) => !o.elite && o.kind === e.kind)!.maxHp * ELITE.hp, 0);
  }
});

const makeElite = (w: World, kind: EnemyKind, x: number, hp = 10) => spawnEnemy(w, kind, x, 0, hp, { elite: true });

test('an elite hits harder', () => {
  const w = makeWorld(1);
  makeElite(w, 'walker', 0.2, 1e6);
  run(w, 0.05);
  expect(player(w, 0).hp).toBe(140 - ENEMIES.walker.contact * ELITE.contact);
});

test('an elite drops a green gem, more gold, and a small health pack now and then', () => {
  const w = makeWorld(1);
  for (let i = 0; i < 1000; i++) damageEnemy(w, makeElite(w, 'weaver', 60), 999, 0, 0, 'p0');
  expect(w.gems[0]).toMatchObject({ kind: 'elite', xp: ENEMIES.weaver.xp * ELITE.xp });
  expect(w.coins.reduce((sum, c) => sum + c.value, 0)).toBe(1000 * GOLD.perEnemy * ELITE.gold);
  expect(w.packs.every((p) => p.kind === 'small')).toBe(true);
  expect(w.packs.length / 1000).toBeGreaterThan(ELITE.packChance * 0.7);
  expect(w.packs.length / 1000).toBeLessThan(ELITE.packChance * 1.3);
});

test('a full field still gets the colored gems, and blue XP goes into a blue one', () => {
  const w = makeWorld(1);
  addGem(w, 50, 0, 5, 'elite');
  for (let i = 0; i < SPAWN.maxGems + 50; i++) addGem(w, 60, 0, 1);
  expect(w.gems).toHaveLength(SPAWN.maxGems);
  expect(w.gems[0]).toMatchObject({ kind: 'elite', xp: 5 });
  addGem(w, 50, 0, 40, 'miniboss');
  expect(w.gems.at(-1)).toMatchObject({ kind: 'miniboss', xp: 40 });
  expect(w.gems.reduce((sum, g) => sum + g.xp, 0)).toBe(5 + SPAWN.maxGems + 50 + 40);
});

test('snapshots mark elites, also when they die, and gem kinds', () => {
  const w = makeWorld(1);
  const e = makeElite(w, 'tank', 5);
  addGem(w, 4, 0, 5, 'miniboss');
  const snap = buildSnapshot(w, 'p0', 1);
  expect(snap.enemies[1]! & ENEMY_ELITE_FLAG).toBe(ENEMY_ELITE_FLAG);
  expect(snap.enemies[1]! % ENEMY_HIT_FLAG).toBe(ENEMY_KINDS.indexOf('tank'));
  expect(snap.gems).toHaveLength(GEM_STRIDE);
  expect(GEM_KINDS[snap.gems[3]!]).toBe('miniboss');
  damageEnemy(w, e, 999, 0, 0, 'p0');
  const kill = buildSnapshot(w, 'p0', 2).effects.find(([kind]) => kind === 'kill')!;
  expect(kill[3]).toBe(ENEMY_KINDS.indexOf('tank') + ENEMY_ELITE_FLAG);
});

function withOctopus(x: number) {
  const w = makeWorld(1);
  const p = player(w, 0);
  p.hp = p.maxHp = 1000;
  return { w, p, e: addEnemy(w, 'octopus', x, 0, 1e6) };
}

test('the octopus comes closer from afar and backs away from a near player', () => {
  const far = withOctopus(20);
  run(far.w, 3);
  expect(far.e.x).toBeLessThan(18);
  run(far.w, 12);
  expect(far.e.x).toBeGreaterThan(MINIBOSS.keepDistance.near);
  const near = withOctopus(3);
  run(near.w, 2);
  expect(near.e.x).toBeGreaterThan(5);
});

test('it shows its throw, and the ink hurts who stands where it lands', () => {
  const { w, p, e } = withOctopus(8);
  for (let i = 0; i < 100 && w.thrown.length === 0; i++) {
    w.step();
    if (e.spawnTimer < INK.windup / 2 && w.thrown.length === 0) {
      const act = buildSnapshot(w, 'p0', 0).minibosses[MINIBOSS_STRIDE - 1]!;
      expect(act).toBeGreaterThan(40);
    }
  }
  expect(w.thrown).toHaveLength(INK.balls);
  const snap = buildSnapshot(w, 'p0', 0);
  expect(snap.minibosses[MINIBOSS_STRIDE - 2]).toBe(ENEMY_KINDS.indexOf('octopus'));
  expect(snap.thrown.slice(0, THROWN_STRIDE)[1]).toBe(LANDINGS.indexOf('ink'));
  expect(snap.thrown.slice(4, 6)).toEqual([0, 0]); // aimed at the player
  expect(p.hp).toBe(1000);
  run(w, INK.flight + 0.05);
  expect(p.hp).toBeLessThanOrEqual(1000 - INK.damage);
  expect(buildSnapshot(w, 'p0', 0).zones.filter((_, i) => i % ZONE_STRIDE === 1)).toContain(3);
});

test('who walks away from the mark is not hurt', () => {
  const { w, p } = withOctopus(8);
  for (let i = 0; i < 100 && w.thrown.length === 0; i++) w.step();
  w.thrown.length = 1;
  w.setInput('p0', 0, 1);
  run(w, INK.flight + 0.05);
  expect(p.hp).toBe(1000);
});

test('ink slows players down, dries up and does nothing to enemies', () => {
  const w = makeWorld(1);
  const p = player(w, 0);
  const e = addEnemy(w, 'tank', 0, 1, 80);
  w.zones.push({ id: 1, kind: 'ink', x: 0, y: 0, radius: INK.radius, life: 1, tick: 0, every: 1, damage: 0, owner: '' });
  w.setInput('p0', 1, 0);
  run(w, 0.2);
  expect(p.x).toBeCloseTo(PLAYER.speed * INK.slow * 0.2, 5);
  Object.assign(p, { x: 0 });
  run(w, 0.9);
  expect(w.zones).toHaveLength(0);
  expect(e.hp).toBe(80);
  const { x } = p;
  run(w, 0.2);
  expect(p.x - x).toBeCloseTo(PLAYER.speed * 0.2, 5);
});

test('minibosses and elites are sent from anywhere', () => {
  const w = makeWorld(1);
  addEnemy(w, 'elite', 60, 0, 500);
  expect(buildSnapshot(w, 'p0', 0).minibosses.slice(1, 5)).toEqual([60 * COORD_SCALE, 0, 500, 500]);
  expect(ENEMIES.elite.speed).toBeLessThan(PLAYER.speed);
});
