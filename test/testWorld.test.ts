import { describe, expect, it } from 'vitest';
import { TestWorld } from '../src/server/sim/testWorld.ts';
import { BOSS, CHARACTERS, DT, EVOLUTIONS, ITEMS, ITEM_IDS } from '../src/shared/config.ts';
import { run, seeded } from './helpers.ts';

const make = () => new TestWorld({ players: [{ id: 'p0', name: 'P0', character: 'guardian' }], rng: seeded() });

describe('test room', () => {
  it('starts empty with a standing clock', () => {
    const w = make();
    run(w, 3);
    expect(w.clock).toBeCloseTo(0);
    expect(w.enemies).toHaveLength(0);
  });

  it('runs waves when asked, and never starts the boss by itself', () => {
    const w = make();
    w.immortal = true;
    w.setMinute(9);
    w.setWaves(true);
    run(w, 1);
    expect(w.enemies.length).toBeGreaterThan(10);
    w.clock = 599;
    w.player.weapons = [];
    run(w, 5);
    expect(w.phase).toBe('run');
    expect(w.boss).toBeNull();
  });

  it('brings only what is still due after moving the clock', () => {
    const w = make();
    w.immortal = true;
    w.player.weapons = [];
    w.setMinute(8);
    w.setWaves(true);
    run(w, 1);
    expect(w.count('shielded') + w.count('hive') + w.count('octopus') + w.count('elite')).toBe(0);
  });

  it('gives several levels with cards, one after the other', () => {
    const w = make();
    w.addLevels(3);
    for (let i = 0; i < 3; i++) {
      w.step();
      expect(w.phase).toBe('levelup');
      expect(w.level).toBe(2 + i);
      w.choose('p0', 0);
      w.step();
      expect(w.phase).toBe('run');
    }
    run(w, 1);
    expect(w.level).toBe(4);
  });

  it('sets weapons, and evolves and takes away pairs', () => {
    const w = make();
    const ids = () => w.player.weapons.map((o) => o.id);
    w.setWeapon('knife', 9);
    expect(w.weaponLevel('knife')).toBe(5);
    w.setWeapon('knife', 0);
    expect(ids()).toEqual(['chain']);
    for (const { from, to } of EVOLUTIONS) {
      w.setEvolved(to, true);
      expect(ids()).toContain(to);
      for (const id of from) expect(ids()).not.toContain(id);
      w.setWeapon(from[0], 1);
      expect(ids()).toContain(from[0]);
      expect(ids()).not.toContain(to);
      w.setWeapon(from[0], 0);
    }
    expect(ids()).toEqual([]);
  });

  it('gives and takes everything', () => {
    const w = make();
    w.setAll(true);
    expect(w.player.weapons.map((o) => o.id).sort()).toEqual(EVOLUTIONS.map((e) => e.to).sort());
    for (const id of ITEM_IDS) expect(w.player.items[id]).toBe(ITEMS[id].max);
    expect(w.player.hp).toBeCloseTo(CHARACTERS.guardian.hp * (1 + ITEMS.health.step * ITEMS.health.max));
    w.setAll(false);
    expect(w.player.weapons).toEqual([]);
    expect(w.player.items).toEqual({});
    expect(w.player.hp).toBe(CHARACTERS.guardian.hp);
  });

  it('hands out a fresh life vest, also after a death', () => {
    const w = make();
    w.setItem('revive', 1);
    const die = () => w.hurtPlayer(w.player, 1e4);
    die();
    expect([w.player.revived, w.player.status]).toEqual([true, 'up']);
    run(w, 3); // past the moment in which nothing hurts
    w.setItem('revive', 1);
    expect(w.player.revived).toBe(false);
    die();
    run(w, 3);
    die();
    run(w, DT);
    expect([w.deaths, w.player.revived]).toEqual([1, false]);
  });

  it('calls every miniboss with the health of that time', () => {
    const w = make();
    expect(w.minibossHp('shielded')).toBe(1400);
    w.setMinute(8);
    expect(w.minibossHp('shielded')).toBe(3400);
    for (const kind of ['shielded', 'hive', 'octopus', 'elite'] as const) {
      w.spawnMiniboss(kind);
      expect(w.count(kind)).toBe(1);
    }
    w.clearField();
    expect(w.enemies).toEqual([]);
  });

  it('skips through the boss fight and goes on after it', () => {
    const w = make();
    w.immortal = true;
    w.player.weapons = [];
    w.setMinute(4);
    w.callBoss();
    expect(w.nextBossPhase).toBe('water');
    w.skipBossPhase();
    run(w, 4);
    expect(w.boss!.state).toBe('water');
    w.skipBossPhase();
    run(w, 3);
    expect(w.boss!.safe).toBe(false);
    expect(w.boss!.enemy.hp).toBe(BOSS.hpPerPlayer / 2);
    expect(w.nextBossPhase).toBeNull();
    w.boss!.enemy.hp = 0;
    w.step();
    expect(w.phase).toBe('run');
    expect(w.boss).toBeNull();
    expect(w.clock).toBeCloseTo(240);
    expect(w.lastBoss).toBeGreaterThan(6);
  });

  it('counts a death and lets the player go on, unless immortal', () => {
    const w = make();
    w.callBoss();
    w.hurtPlayer(w.player, 9999);
    w.step();
    expect(w.deaths).toBe(1);
    expect(w.phase).toBe('boss');
    expect(w.player.hp).toBe(w.player.maxHp);
    w.immortal = true;
    w.hurtPlayer(w.player, 9999);
    expect(w.player.hp).toBe(w.player.maxHp);
  });
});
