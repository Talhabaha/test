import { expect, test } from 'vitest';
import { COORD_SCALE, ENEMY_STRIDE } from '../src/shared/protocol.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { addXp } from '../src/server/sim/progression.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

test('a client only receives enemies near its own player', () => {
  const w = makeWorld(2);
  player(w, 1).x = 60;
  const near = addEnemy(w, 'walker', 10, 0);
  const far = addEnemy(w, 'walker', 62, 0);
  const ids = (viewer: string) => {
    const { enemies } = buildSnapshot(w, viewer, 0);
    return enemies.filter((_, i) => i % ENEMY_STRIDE === 0);
  };
  expect(ids('p0')).toEqual([near.id]);
  expect(ids('p1')).toEqual([far.id]);
});

test('every teammate and miniboss is sent however far away', () => {
  const w = makeWorld(2);
  player(w, 1).x = 60;
  addEnemy(w, 'hive', -70, 0, 500);
  const snap = buildSnapshot(w, 'p0', 0);
  expect(snap.players).toContain(60 * COORD_SCALE);
  expect(snap.minibosses).toContain(-70 * COORD_SCALE);
});

test('a client only sees its own level-up cards', () => {
  const w = makeWorld(2);
  addXp(w, 16);
  run(w, 0.05);
  const own = buildSnapshot(w, 'p1', 0).choice!.cards.map(([id]) => id);
  expect(own).toEqual(w.choices.get('p1')!.cards);
});

test('a dead player watches a standing teammate', () => {
  const w = makeWorld(3);
  player(w, 2).x = 60;
  player(w, 0).status = 'dead';
  player(w, 1).status = 'down';
  const e = addEnemy(w, 'walker', 62, 0);
  const snap = buildSnapshot(w, 'p0', 0);
  expect(snap.view).toBe(2);
  expect(snap.enemies[0]).toBe(e.id);
});
