import { expect, test } from 'vitest';
import { BOSS, SPAWN } from '../src/shared/config.ts';
import { damageEnemy } from '../src/server/sim/enemies.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

const immortal = (w: ReturnType<typeof makeWorld>) => w.players.forEach((p) => (p.hp = p.maxHp = 1e9));

test('the first minute spawns 30 enemies per living player, off screen', () => {
  const w = makeWorld(2, { waves: true });
  immortal(w);
  let seen = 0;
  let lastId = -1;
  for (let i = 0; i < 1200; i++) {
    w.step();
    for (const e of w.enemies) {
      if (e.id <= lastId) continue;
      lastId = e.id;
      seen++;
      const d = Math.min(...[...w.players.values()].map((p) => Math.hypot(e.x - p.x, e.y - p.y)));
      expect(d).toBeGreaterThan(10);
    }
  }
  expect(seen).toBeGreaterThanOrEqual(58);
  expect(seen).toBeLessThanOrEqual(60);
});

test('waves stop at 50 enemies per player', () => {
  const w = makeWorld(1, { waves: true });
  immortal(w);
  w.clock = 420.1;
  w.minibossIndex = 4;
  run(w, 60);
  expect(w.enemies.length).toBe(SPAWN.capPerPlayer);
});

test.each([[3, 1], [4, 2]])('%d players get %d miniboss(es) at 3:00', (players, expected) => {
  const w = makeWorld(players, { waves: true });
  immortal(w);
  w.clock = 179.9;
  run(w, 0.3);
  expect(w.enemies.filter((e) => e.kind === 'shielded')).toHaveLength(expected);
});

test('at 10:00 enemies are wiped, everyone returns to the arena, and the fallen come back at half HP', () => {
  const w = makeWorld(3);
  addEnemy(w, 'tank', 50, 50);
  player(w, 0).status = 'dead';
  player(w, 1).status = 'down';
  player(w, 2).x = 70;
  player(w, 2).hp = 33;
  w.clock = 599.98;
  run(w, 0.1);
  expect(w.phase).toBe('boss');
  expect(w.enemies.map((e) => e.kind)).toEqual(['boss']);
  expect(w.enemies[0]!.hp).toBe(3 * BOSS.hpPerPlayer);
  expect([0, 1, 2].map((i) => player(w, i).hp)).toEqual([70, 70, 33]);
  for (const p of w.players.values()) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(BOSS.arenaRadius);
});

function bossWorld(count = 2) {
  const w = makeWorld(count);
  w.clock = 599.98;
  run(w, 0.05);
  return w;
}

test('players cannot leave the arena', () => {
  const w = bossWorld();
  immortal(w);
  w.setInput('p0', 1, 0);
  run(w, 8);
  expect(Math.hypot(player(w, 0).x, player(w, 0).y)).toBeLessThanOrEqual(BOSS.arenaRadius);
});

test('a fall during the boss is death, with no revive', () => {
  const w = bossWorld();
  w.hurtPlayer(player(w, 0), 999);
  expect(player(w, 0).status).toBe('dead');
});

test('the boss fires a ring of 16 shots after 6 s and summons 4 walkers per living player after 20 s', () => {
  const w = bossWorld();
  immortal(w);
  let maxShots = 0;
  for (let i = 0; i < 20 * 20.2; i++) {
    w.step();
    if (i < 6.2 * 20) maxShots = Math.max(maxShots, w.shots.length);
  }
  expect(maxShots).toBe(16);
  expect(w.enemies.filter((e) => e.kind === 'walker')).toHaveLength(8);
});

test('the charge is announced 1 s ahead and hits once for 30', () => {
  const w = bossWorld(1);
  const p = player(w, 0);
  p.hp = p.maxHp = 1000;
  run(w, 5.5);
  const hits: number[] = [];
  let windupTicks = 0;
  for (let i = 0; i < 20 * 5; i++) {
    const before = p.hp;
    w.step();
    if (w.boss!.state === 'windup') windupTicks++;
    if (before - p.hp >= 30) hits.push(before - p.hp);
    w.shots.length = 0;
  }
  expect(windupTicks).toBe(20);
  expect(hits).toEqual([30]);
});

test('boss damage grows 10% of base every 10 s after 3:00', () => {
  const w = bossWorld();
  const at = (t: number) => ((w.bossTime = t), w.bossDamageScale());
  expect(at(180)).toBeCloseTo(1);
  expect(at(240)).toBeCloseTo(1.6);
  expect(at(300)).toBeCloseTo(2.2);
});

test('killing the boss wins for those still standing', () => {
  const w = bossWorld();
  w.hurtPlayer(player(w, 0), 999);
  damageEnemy(w, w.boss!.enemy, 1e9, 0, 0);
  run(w, 0.05);
  expect(w.phase).toBe('won');
  expect(w.winners()).toEqual(['p1']);
});

test('everyone dying during the boss loses', () => {
  const w = bossWorld(1);
  w.hurtPlayer(player(w, 0), 999);
  run(w, 0.05);
  expect(w.phase).toBe('lost');
});

test('skipTo hands out the level-ups expected by that time', () => {
  const w = makeWorld(2, { armed: true });
  w.skipTo(585);
  expect(w.level).toBe(14);
  expect(w.clock).toBe(585);
  expect(player(w, 0).weapons.map((o) => o.id).sort()).toEqual(['inferno', 'stormwhip']);
});
