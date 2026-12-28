import { describe, expect, it } from 'vitest';
import { BOSS, ENEMIES, MAP_HALF_SIZE, PLAYER } from '../src/shared/config.ts';
import { pushOut, TOWN } from '../src/shared/town.ts';
import { startBoss } from '../src/server/sim/boss.ts';
import { spawnSwarm } from '../src/server/sim/enemies.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

const block = TOWN.find((b) => b.halfWidth > 5)!;

describe('house blocks', () => {
  it('leave the starting square and streets free', () => {
    expect(TOWN.length).toBeGreaterThan(15);
    for (const b of TOWN) {
      expect(Math.hypot(Math.max(0, Math.abs(b.x) - b.halfWidth), Math.max(0, Math.abs(b.y) - b.halfHeight))).toBeGreaterThan(5);
      expect(Math.abs(b.x) + b.halfWidth).toBeLessThan(MAP_HALF_SIZE - 3);
      expect(Math.abs(b.y) + b.halfHeight).toBeLessThan(MAP_HALF_SIZE - 3);
      for (const o of TOWN) {
        if (o === b) continue;
        const gap = Math.max(Math.abs(o.x - b.x) - o.halfWidth - b.halfWidth, Math.abs(o.y - b.y) - o.halfHeight - b.halfHeight);
        expect(gap).toBeGreaterThan(2 * ENEMIES.hive.radius);
      }
    }
  });

  it('stop players, who slide along the wall', () => {
    const w = makeWorld(1);
    const p = player(w, 0);
    Object.assign(p, { x: block.x, y: block.y + block.halfHeight + 2 });
    w.setInput('p0', 1, -1);
    run(w, 1);
    expect(p.y).toBeCloseTo(block.y + block.halfHeight + PLAYER.radius);
    expect(p.x).toBeGreaterThan(block.x + 3);
  });

  it.each(['walker', 'tank', 'weaver', 'shielded', 'hive'] as const)('are walked around by a %s right behind the middle', (kind) => {
    const w = makeWorld(1);
    const p = player(w, 0);
    Object.assign(p, { x: block.x, y: block.y + block.halfHeight + 1, hp: 1e6, maxHp: 1e6 });
    const e = addEnemy(w, kind, block.x, block.y - block.halfHeight - 3, 1e6);
    let closest = Infinity;
    for (let i = 0; i < 20 * 20; i++) {
      w.step();
      closest = Math.min(closest, Math.hypot(e.x - p.x, e.y - p.y));
      expect(pushOut(e.x, e.y, ENEMIES[kind].radius - 1e-6)).toBeNull();
    }
    expect(closest).toBeLessThan(ENEMIES[kind].radius + PLAYER.radius + 0.1);
  });

  it('are gone while the boss is there', () => {
    const w = makeWorld(1);
    startBoss(w);
    expect(TOWN.some((b) => Math.hypot(b.x, b.y) < BOSS.arenaRadius)).toBe(true);
    for (const b of TOWN) expect(w.wallAt(b.x, b.y, 1)).toBeNull();
  });

  it('are flown over by swarms', () => {
    const w = makeWorld(1);
    Object.assign(player(w, 0), { x: block.x, y: block.y + block.halfHeight + 1 });
    spawnSwarm(w, player(w, 0));
    const before = w.enemies.map((e) => ({ e, x: e.x, y: e.y }));
    run(w, 1);
    for (const { e, x, y } of before) expect(Math.hypot(e.x - x, e.y - y)).toBeGreaterThan(ENEMIES.swarm.speed * 0.7);
  });

  it('keep chests and gold reachable', () => {
    const w = makeWorld(6, { waves: true });
    for (const p of w.players.values()) p.hp = 1e6;
    run(w, 65);
    expect(w.coins.length).toBeGreaterThan(0);
    for (const o of [...w.chests, ...w.coins]) expect(pushOut(o.x, o.y, 0.9)).toBeNull();
  });
});
