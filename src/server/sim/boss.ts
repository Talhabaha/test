import { BOSS, ENEMIES, PLAYER, SPAWN } from '../../shared/config.ts';
import { enemyHpScale, spawnEnemy } from './enemies.ts';
import { payMinibossChest } from './pickups.ts';
import type { World } from './world.ts';

export function startBoss(w: World): void {
  w.phase = 'boss';
  w.bossTime = 0;
  w.enemies = [];
  w.shots = [];
  w.zones = [];
  w.gems = [];
  w.coins = [];
  w.powers = [];
  for (const chest of w.chests) payMinibossChest(w, chest);
  w.chests = [];

  const players = [...w.players.values()];
  players.forEach((p, i) => {
    const angle = (i / players.length) * Math.PI * 2;
    p.x = Math.cos(angle) * BOSS.playerRing;
    p.y = Math.sin(angle) * BOSS.playerRing;
    p.facing = angle + Math.PI;
    if (p.status !== 'up') {
      p.status = 'up';
      p.hp = p.maxHp * BOSS.returnHpRatio;
    }
  });

  w.boss = {
    enemy: spawnEnemy(w, 'boss', 0, 0, BOSS.hpPerPlayer * players.length, { loot: false }),
    state: 'walk', stateTimer: 0, dirX: 1, dirY: 0, chargeHits: new Set(),
    chargeTimer: BOSS.charge.every, ringTimer: BOSS.ring.every, summonTimer: BOSS.summon.every,
  };
}

export function stepBoss(w: World, dt: number): void {
  const b = w.boss;
  if (!b || b.enemy.hp <= 0) return;
  const e = b.enemy;
  b.chargeTimer -= dt;
  b.ringTimer -= dt;
  b.summonTimer -= dt;
  b.stateTimer -= dt;

  if (b.state === 'walk') {
    const target = w.nearestStanding(e.x, e.y);
    if (target) {
      const dx = target.x - e.x;
      const dy = target.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.facing = Math.atan2(dy, dx);
      if (b.chargeTimer <= 1e-9) {
        b.state = 'windup';
        b.stateTimer = BOSS.charge.windup;
        b.chargeTimer += BOSS.charge.every;
        b.dirX = dx / d;
        b.dirY = dy / d;
      } else if (d > ENEMIES.boss.radius) {
        e.x += (dx / d) * ENEMIES.boss.speed * dt;
        e.y += (dy / d) * ENEMIES.boss.speed * dt;
      }
    }
  } else if (b.state === 'windup') {
    if (b.stateTimer <= 1e-9) {
      b.state = 'charge';
      b.stateTimer = BOSS.charge.duration;
      b.chargeHits.clear();
    }
  } else {
    e.x += b.dirX * BOSS.charge.speed * dt;
    e.y += b.dirY * BOSS.charge.speed * dt;
    for (const p of w.standing()) {
      if (b.chargeHits.has(p.id) || Math.hypot(p.x - e.x, p.y - e.y) > ENEMIES.boss.radius + PLAYER.radius) continue;
      b.chargeHits.add(p.id);
      w.hurtPlayer(p, BOSS.charge.damage * w.bossDamageScale());
    }
    if (b.stateTimer <= 1e-9) b.state = 'walk';
  }
  Object.assign(e, w.clampToBounds(e.x, e.y));

  if (b.ringTimer <= 1e-9) {
    b.ringTimer += BOSS.ring.every;
    const offset = w.rng() * Math.PI * 2;
    for (let i = 0; i < BOSS.ring.count; i++) {
      const angle = offset + (i / BOSS.ring.count) * Math.PI * 2;
      w.shots.push({
        id: w.nextId++, hostile: true, look: 'hostile', x: e.x, y: e.y,
        vx: Math.cos(angle) * BOSS.ring.speed, vy: Math.sin(angle) * BOSS.ring.speed,
        radius: BOSS.ring.radius, life: 30, damage: BOSS.ring.damage * w.bossDamageScale(), owner: 'boss',
      });
    }
  }

  if (b.summonTimer <= 1e-9) {
    b.summonTimer += BOSS.summon.every;
    const count = Math.min(BOSS.summon.perPlayer * w.living().length, SPAWN.capTotal - w.enemies.length);
    for (let i = 0; i < count; i++) {
      const angle = w.rng() * Math.PI * 2;
      const hp = ENEMIES.walker.hp * enemyHpScale(w.clock);
      spawnEnemy(w, 'walker', Math.cos(angle) * BOSS.arenaRadius, Math.sin(angle) * BOSS.arenaRadius, hp, { loot: false });
    }
  }
}
