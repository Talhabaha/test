import { BOSS, ENEMIES, PLAYER, SPAWN } from '../../shared/config.ts';
import { enemyHpScale, spawnEnemy } from './enemies.ts';
import { payMinibossChest } from './pickups.ts';
import type { Boss } from './types.ts';
import { stepWater } from './water.ts';
import type { World } from './world.ts';

export function startBoss(w: World): void {
  w.phase = 'boss';
  w.bossTime = 0;
  w.enemies = [];
  w.shots = [];
  w.zones = [];
  w.thrown = [];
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
    state: 'walk', safe: false, stateTimer: 0, dirX: 1, dirY: 0, chargeHits: new Set(),
    chargeTimer: BOSS.charge.every, ringTimer: BOSS.ring.every, ringWave: 0, ringAngle: 0, summonTimer: BOSS.summon.every,
    leapTimer: BOSS.leap.every, leap: { fromX: 0, fromY: 0, x: 0, y: 0 },
  };
}

export function stepBoss(w: World, time: number): void {
  const b = w.boss;
  if (!b || b.enemy.hp <= 0 || w.standing().length === 0) return; // the last player may just have fallen
  const e = b.enemy;
  if (b.state === 'water') {
    stepWater(w, b, time);
    if (b.water!.time >= BOSS.water.seconds - 1e-9) crouch(w, b);
    return;
  }
  if (b.safe && !b.water && (b.state === 'walk' || b.state === 'windup')) {
    b.state = 'dive';
    b.stateTimer = BOSS.water.dive;
    b.leap = { fromX: e.x, fromY: e.y, x: 0, y: BOSS.water.y };
    e.facing = Math.atan2(b.leap.y - e.y, -e.x);
  }
  const dt = b.water && !b.safe ? time * BOSS.water.haste : time;
  b.chargeTimer -= dt;
  b.ringTimer -= dt;
  b.summonTimer -= dt;
  b.leapTimer -= dt;
  b.stateTimer -= dt;

  if (b.state === 'walk') {
    const target = w.nearestStanding(e.x, e.y);
    if (target) {
      const dx = target.x - e.x;
      const dy = target.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.facing = Math.atan2(dy, dx);
      if (b.leapTimer <= 1e-9) crouch(w, b);
      else if (b.chargeTimer <= 1e-9) {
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
  } else if (b.state === 'crouch') {
    if (b.stateTimer <= 1e-9) {
      b.state = 'leap';
      b.stateTimer = BOSS.leap.flight;
    }
  } else if (b.state === 'leap' || b.state === 'dive') {
    const done = Math.min(1, 1 - Math.max(0, b.stateTimer) / (b.state === 'leap' ? BOSS.leap.flight : BOSS.water.dive));
    e.x = b.leap.fromX + (b.leap.x - b.leap.fromX) * done;
    e.y = b.leap.fromY + (b.leap.y - b.leap.fromY) * done;
    if (b.stateTimer <= 1e-9) (b.state === 'leap' ? land : splash)(w, b);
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
  if (b.safe) return;
  Object.assign(e, w.clampToBounds(e.x, e.y));

  if (b.ringTimer <= 1e-9 && b.state !== 'leap') {
    if (b.ringWave === 0) b.ringAngle = w.rng() * Math.PI * 2;
    const offset = b.ringAngle + (b.ringWave * Math.PI) / BOSS.ring.count;
    b.ringWave = (b.ringWave + 1) % BOSS.ring.waves;
    b.ringTimer = b.ringWave === 0 ? BOSS.ring.every : BOSS.ring.waveGap;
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

/** Picks a player and gets ready to jump; the landing place is fixed from now on, so it can be left. */
function crouch(w: World, b: Boss): void {
  const standing = w.standing();
  const target = standing[Math.floor(w.rng() * standing.length)]!;
  b.leapTimer = BOSS.leap.every;
  if (b.state === 'water') w.effects.push({ kind: 'land', x: b.enemy.x, y: b.enemy.y, radius: ENEMIES.boss.radius, what: 'water' });
  b.state = 'crouch';
  b.stateTimer = BOSS.leap.crouch;
  b.leap = { fromX: b.enemy.x, fromY: b.enemy.y, x: target.x, y: target.y };
  b.enemy.facing = Math.atan2(target.y - b.enemy.y, target.x - b.enemy.x);
}

/** Into the water. */
function splash(w: World, b: Boss): void {
  b.state = 'water';
  b.water = { time: 0, next: BOSS.water.rest, volley: 0, gap: 0 };
  b.enemy.facing = Math.PI / 2;
  w.effects.push({ kind: 'land', x: b.leap.x, y: b.leap.y, radius: ENEMIES.boss.radius, what: 'water' });
}

function land(w: World, b: Boss): void {
  b.state = 'walk';
  if (b.water) b.safe = false;
  b.ringTimer = Math.max(b.ringTimer, BOSS.leap.ringPause); // no bullets right into those who just got away
  b.chargeTimer = Math.max(b.chargeTimer, BOSS.leap.ringPause);
  w.effects.push({ kind: 'land', x: b.leap.x, y: b.leap.y, radius: BOSS.leap.radius, what: 'boss' });
  for (const p of w.standing()) {
    if (Math.hypot(p.x - b.leap.x, p.y - b.leap.y) <= BOSS.leap.radius + PLAYER.radius) w.hurtPlayer(p, BOSS.leap.damage * w.bossDamageScale());
  }
}
