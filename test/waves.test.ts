import { expect, test } from 'vitest';
import { BOSS, DT, EVOLVED_WEAPON_IDS, SPAWN, WAVES } from '../src/shared/config.ts';
import { damageEnemy, enemyCap, spawnSwarm, waveAt, waveQuota } from '../src/server/sim/enemies.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

const immortal = (w: ReturnType<typeof makeWorld>) => w.players.forEach((p) => (p.hp = p.maxHp = 1e9));

test('the run keeps the minimum of the current wave alive around every player, off screen', () => {
  const w = makeWorld(2, { waves: true });
  immortal(w);
  let lastId = 0;
  for (let i = 0; i < 20 * 19; i++) {
    w.step();
    for (const e of w.enemies) {
      if (e.id <= lastId) continue;
      lastId = e.id;
      const d = Math.min(...[...w.players.values()].map((p) => Math.hypot(e.x - p.x, e.y - p.y)));
      expect(d).toBeGreaterThan(10);
    }
  }
  for (const id of ['p0', 'p1']) {
    expect(w.enemies.filter((e) => e.owner === id).length).toBeGreaterThanOrEqual(waveQuota(w, waveAt(0)));
  }
});

test('30 waves of 20 s follow the 30 minutes of the original', () => {
  expect(WAVES).toHaveLength(30);
  expect(waveAt(19.9)).toBe(WAVES[0]);
  expect(waveAt(220)).toBe(WAVES[11]);
  expect(waveAt(9999)).toBe(WAVES[29]);
});

test('a killed enemy is replaced while the wave is below its minimum', () => {
  const w = makeWorld(1, { waves: true });
  immortal(w);
  run(w, 15);
  const quota = waveQuota(w, waveAt(0));
  w.enemies = [];
  run(w, 5);
  expect(w.enemies.length).toBeGreaterThanOrEqual(quota);
});

test('every extra player raises the total number of enemies', () => {
  const totals = [1, 2, 3, 4, 5, 6].map((n) => waveQuota(makeWorld(n), WAVES[11]!) * n);
  expect(totals).toEqual([...totals].sort((a, b) => a - b));
  expect(new Set(totals).size).toBe(6);
});

test('enemies never exceed the per-player and total caps', () => {
  for (const n of [1, 6]) {
    const w = makeWorld(n, { waves: true });
    immortal(w);
    w.clock = 540.1;
    w.minibossIndex = 5;
    w.sharksSent = 6;
    let most = 0;
    for (let i = 0; i < 20 * 50; i++) {
      w.step();
      most = Math.max(most, w.enemies.length);
    }
    expect(most).toBeLessThanOrEqual(enemyCap(w));
    expect(most).toBeGreaterThan(enemyCap(w) * 0.9);
  }
});

test('an enemy left behind reappears off screen ahead of the player', () => {
  const w = makeWorld(1);
  const e = addEnemy(w, 'walker', -30, 0);
  w.setInput('p0', 1, 0);
  run(w, 0.05);
  expect(e.x).toBeGreaterThan(-1);
  expect(Math.hypot(e.x, e.y)).toBeGreaterThan(20);
});

test('a swarm crosses in a straight line and then disappears', () => {
  const w = makeWorld(1);
  spawnSwarm(w, player(w, 0));
  const swarm = w.enemies.filter((e) => e.kind === 'swarm');
  expect(swarm).toHaveLength(SPAWN.swarmSize);
  const heading = swarm[0]!.facing;
  w.setInput('p0', Math.cos(heading + Math.PI / 2), Math.sin(heading + Math.PI / 2));
  run(w, 1);
  expect(swarm[0]!.facing).toBe(heading);
  run(w, 20);
  expect(w.enemies).toHaveLength(0);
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

test('the boss summons 4 walkers per living player after 20 s', () => {
  const w = bossWorld();
  immortal(w);
  run(w, 20.2);
  expect(w.enemies.filter((e) => e.kind === 'walker')).toHaveLength(8);
});

test('the charge is announced ahead and hits once', () => {
  const w = bossWorld(1);
  const p = player(w, 0);
  p.hp = p.maxHp = 1000;
  w.boss!.leapTimer = 99;
  run(w, 5.5);
  const hits: number[] = [];
  let windupTicks = 0;
  for (let i = 0; i < 20 * 5; i++) {
    const before = p.hp;
    w.step();
    if (w.boss!.state === 'windup') windupTicks++;
    if (before - p.hp >= BOSS.charge.damage) hits.push(before - p.hp);
    w.shots.length = 0;
  }
  expect(windupTicks).toBe(Math.round(BOSS.charge.windup / DT));
  expect(hits).toEqual([BOSS.charge.damage]);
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
  w.boss!.water = { time: BOSS.water.seconds, next: 0, volley: 0, gap: 0 }; // already back from the water
  damageEnemy(w, w.boss!.enemy, 1e9, 0, 0, 'p0');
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
  const evolved = player(w, 0).weapons.filter((o) => (EVOLVED_WEAPON_IDS as readonly string[]).includes(o.id));
  expect(evolved.length).toBeGreaterThan(0); // usually 2, but the cards are random
});
