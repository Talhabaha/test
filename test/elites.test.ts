import { expect, test } from 'vitest';
import { ELITES, ENEMIES, MINIBOSS, PLAYER } from '../src/shared/config.ts';
import { ENEMY_KINDS } from '../src/shared/config.ts';
import { COORD_SCALE, LANDINGS, MINIBOSS_STRIDE, THROWN_STRIDE, ZONE_STRIDE } from '../src/shared/protocol.ts';
import { damageEnemy } from '../src/server/sim/enemies.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

const INK = MINIBOSS.ink;

test.each([[1, 1], [4, 2]])('%d players get %d elite(s) at every half minute from 4:30 to 9:30, ever tougher', (players, count) => {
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
  expect([hp[0], hp.at(-1)]).toEqual([ELITES.hp.start, ELITES.hp.end]);
  expect([...hp].sort((a, b) => a - b)).toEqual(hp);
});

test('jumping ahead does not bring all the elites at once', () => {
  const w = makeWorld(1, { waves: true });
  w.skipTo(480);
  run(w, 0.1);
  expect(w.enemies.filter((e) => e.kind === 'elite')).toHaveLength(0);
});

test('an elite leaves a free chest for those who damaged it, and no health pack', () => {
  const w = makeWorld(2);
  w.chests = [];
  const e = addEnemy(w, 'elite', 40, 0, 100);
  damageEnemy(w, e, 999, 0, 0, 'p1');
  expect(w.chests).toMatchObject([{ x: 40, y: 0, eligible: new Set(['p1']) }]);
  expect(w.packs).toHaveLength(0);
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
