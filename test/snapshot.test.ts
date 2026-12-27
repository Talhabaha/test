import { expect, test } from 'vitest';
import { CHESTS, POWER_IDS } from '../src/shared/config.ts';
import { COORD_SCALE, ENEMY_FROZEN_FLAG, ENEMY_WET_FLAG, ENEMY_STRIDE } from '../src/shared/protocol.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { giveItem } from '../src/server/sim/items.ts';
import { addCoin } from '../src/server/sim/pickups.ts';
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

test('gold, price and the nearest chest are private and only point to a chest that can be paid for', () => {
  const w = makeWorld(2);
  w.chests = [{ x: 60, y: 0, eligible: null }, { x: 40, y: 0, eligible: null }];
  player(w, 0).gold = CHESTS.firstPrice;
  const rich = buildSnapshot(w, 'p0', 0).self!;
  expect(rich).toMatchObject({ gold: CHESTS.firstPrice, price: CHESTS.firstPrice, chest: [40 * COORD_SCALE, 0] });
  expect(buildSnapshot(w, 'p1', 0).self!.chest).toBeUndefined();
});

test('map chests are sent only when near, miniboss chests from anywhere', () => {
  const w = makeWorld(1);
  w.chests = [{ x: 5, y: 0, eligible: null }, { x: 60, y: 0, eligible: null }, { x: -70, y: 0, eligible: new Set(['p0']) }];
  expect(buildSnapshot(w, 'p0', 0).chests).toEqual([5 * COORD_SCALE, 0, 0, -70 * COORD_SCALE, 0, 1]);
});

test('item gains go to the player who received them', () => {
  const w = makeWorld(2);
  giveItem(w, player(w, 0), 'armor');
  expect(buildSnapshot(w, 'p0', 0).self!.gains).toEqual([['armor', 1, 0, 0]]);
  expect(buildSnapshot(w, 'p1', 0).self!.gains).toEqual([]);
});

test('frozen enemies, powers, and coins are visible', () => {
  const w = makeWorld(1);
  addEnemy(w, 'walker', 10, 0).frozen = 5;
  addCoin(w, 8, 0, 1);
  w.powers.push({ x: 9, y: 0, kind: 'magnet' });
  const snap = buildSnapshot(w, 'p0', 0);
  expect(snap.enemies[1]! & ENEMY_FROZEN_FLAG).toBeTruthy();
  expect(snap.coins.slice(1)).toEqual([8 * COORD_SCALE, 0]);
  expect(snap.powers).toEqual([9 * COORD_SCALE, 0, POWER_IDS.indexOf('magnet')]);
});

test('an upright screen is sent a tall area instead of a wide one', () => {
  const w = makeWorld(1);
  const above = addEnemy(w, 'walker', 0, 18);
  const beside = addEnemy(w, 'walker', 18, 0);
  expect(buildSnapshot(w, 'p0', 0).enemies[0]).toBe(beside.id);
  expect(buildSnapshot(w, 'p0', 0, true).enemies[0]).toBe(above.id);
});

test('wet enemies are marked', () => {
  const w = makeWorld(1);
  addEnemy(w, 'walker', 10, 0).wet = 0.5;
  expect(buildSnapshot(w, 'p0', 0).enemies[1]! & ENEMY_WET_FLAG).toBeTruthy();
});
