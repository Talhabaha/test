import {
  CHARACTERS, ENEMIES, PLAYER, WEAPONS, WEAPON_DAMAGE_PER_LEVEL, type WeaponId,
} from '../../shared/config.ts';
import { damageEnemy } from './enemies.ts';
import type { Enemy, OwnedWeapon, Player, Zone } from './types.ts';
import type { World } from './world.ts';

const EPS = 1e-9;
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const gap = (from: { x: number; y: number }, e: Enemy) => distance(from, e) - ENEMIES[e.kind].radius;

function enemiesWithin(w: World, from: { x: number; y: number }, range: number): Enemy[] {
  return w.enemies.filter((e) => e.hp > 0 && gap(from, e) <= range);
}

function nearest(from: { x: number; y: number }, enemies: Enemy[]): Enemy | undefined {
  let best: Enemy | undefined;
  let bestGap = Infinity;
  for (const e of enemies) {
    const g = gap(from, e);
    if (g < bestGap) [best, bestGap] = [e, g];
  }
  return best;
}

export function stepWeapons(w: World, dt: number): void {
  for (const p of w.standing()) {
    for (const owned of p.weapons) {
      if (owned.id === 'inferno') {
        stepInferno(w, p, owned, dt);
        continue;
      }
      owned.timer = Math.max(0, owned.timer - dt);
      // Without a target the weapon stays loaded.
      if (owned.timer > EPS || !fire(w, p, owned)) continue;
      owned.timer += WEAPONS[owned.id].interval * CHARACTERS[p.character].cooldown;
    }
  }
}

function damageOf(owned: OwnedWeapon): number {
  return WEAPONS[owned.id].damage * (1 + WEAPON_DAMAGE_PER_LEVEL * (owned.level - 1));
}

function fire(w: World, p: Player, owned: OwnedWeapon): boolean {
  const damage = damageOf(owned);
  const area = CHARACTERS[p.character].area;
  switch (owned.id as Exclude<WeaponId, 'inferno'>) {
    case 'spark': {
      const c = WEAPONS.spark;
      const target = nearest(p, enemiesWithin(w, p, c.range));
      if (!target) return false;
      const angle = Math.atan2(target.y - p.y, target.x - p.x);
      w.shots.push({
        id: w.nextId++, hostile: false, x: p.x, y: p.y, vx: Math.cos(angle) * c.speed, vy: Math.sin(angle) * c.speed,
        radius: c.radius, life: c.life, damage, owner: p.id,
      });
      return true;
    }
    case 'oil': {
      const c = WEAPONS.oil;
      const target = nearest(p, enemiesWithin(w, p, c.range));
      if (!target) return false;
      w.zones.push({
        id: w.nextId++, kind: 'oil', x: target.x, y: target.y, targetX: target.x, targetY: target.y,
        radius: c.radius * area, life: c.duration, tick: c.tick, damage, owner: p.id,
      });
      return true;
    }
    case 'lightning': {
      const targets = enemiesWithin(w, p, WEAPONS.lightning.range);
      const target = targets[Math.floor(w.rng() * targets.length)];
      if (!target) return false;
      damageEnemy(w, target, damage, p.x, p.y);
      w.effects.push({ kind: 'bolt', x: target.x, y: target.y });
      return true;
    }
    case 'chain':
      return sweep(w, p, WEAPONS.chain.range * area, WEAPONS.chain.arc, damage) !== null;
    case 'stormwhip': {
      const c = WEAPONS.stormwhip;
      const hits = sweep(w, p, c.range * area, c.arc, damage);
      if (!hits) return false;
      const source = nearest(p, hits);
      if (!source) return true;
      const next = enemiesWithin(w, source, c.jumpRange * area)
        .filter((e) => !hits.includes(e))
        .sort((a, b) => distance(source, a) - distance(source, b))
        .slice(0, c.jumps);
      for (const e of next) {
        damageEnemy(w, e, damage * c.jumpDamage, source.x, source.y);
        w.effects.push({ kind: 'jump', x: source.x, y: source.y, toX: e.x, toY: e.y });
      }
      return true;
    }
  }
}

/** Hits everything in the arc the player faces. Null when no enemy is near enough to swing at. */
function sweep(w: World, p: Player, range: number, arc: number, damage: number): Enemy[] | null {
  const near = enemiesWithin(w, p, range);
  if (near.length === 0) return null;
  const hits = near.filter((e) => {
    const angle = Math.atan2(e.y - p.y, e.x - p.x) - p.facing;
    const off = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
    return off <= arc / 2 || distance(p, e) < PLAYER.radius;
  });
  for (const e of hits) damageEnemy(w, e, damage, p.x, p.y);
  w.effects.push({ kind: 'arc', x: p.x, y: p.y, angle: p.facing, radius: range });
  return hits;
}

/** One burning area per owner that glides to the densest group of enemies nearby. */
function stepInferno(w: World, p: Player, owned: OwnedWeapon, dt: number): void {
  const c = WEAPONS.inferno;
  let zone = w.zones.find((z) => z.kind === 'inferno' && z.owner === p.id);
  owned.timer -= dt;
  if (!zone || owned.timer <= EPS) {
    owned.timer = 0.5; // retarget twice a second
    const target = densest(w, enemiesWithin(w, p, c.range), c.radius);
    if (!target) return;
    if (!zone) {
      zone = {
        id: w.nextId++, kind: 'inferno', x: target.x, y: target.y, targetX: target.x, targetY: target.y,
        radius: c.radius * CHARACTERS[p.character].area, life: 0, tick: c.interval * CHARACTERS[p.character].cooldown,
        damage: damageOf(owned), owner: p.id,
      };
      w.zones.push(zone);
    }
    zone.targetX = target.x;
    zone.targetY = target.y;
    zone.life = 0.6;
  }
  const dx = zone.targetX - zone.x;
  const dy = zone.targetY - zone.y;
  const d = Math.hypot(dx, dy);
  const step = Math.min(d, c.moveSpeed * dt);
  if (d > EPS) {
    zone.x += (dx / d) * step;
    zone.y += (dy / d) * step;
  }
}

function densest(w: World, candidates: Enemy[], radius: number): Enemy | undefined {
  let best: Enemy | undefined;
  let bestScore = -1;
  for (const c of candidates) {
    let score = 0;
    for (const e of w.enemies) {
      if (distance(c, e) <= radius) score += ENEMIES[e.kind].heavy ? WEAPONS.inferno.heavyWeight : 1;
    }
    if (score > bestScore) [best, bestScore] = [c, score];
  }
  return best;
}

export function stepZones(w: World, dt: number): void {
  for (const z of w.zones) {
    z.life -= dt;
    z.tick -= dt;
    if (z.tick > EPS) continue;
    z.tick += tickInterval(w, z);
    for (const e of enemiesWithin(w, z, z.radius)) damageEnemy(w, e, z.damage, z.x, z.y);
  }
  w.zones = w.zones.filter((z) => z.life > EPS);
}

function tickInterval(w: World, z: Zone): number {
  if (z.kind === 'oil') return WEAPONS.oil.tick;
  const owner = w.players.get(z.owner);
  return WEAPONS.inferno.interval * (owner ? CHARACTERS[owner.character].cooldown : 1);
}

export function stepShots(w: World, dt: number): void {
  for (const s of w.shots) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.life -= dt;
    if (s.hostile) {
      const victim = w.standing().find((p) => distance(p, s) < PLAYER.radius + s.radius);
      if (victim) {
        w.hurtPlayer(victim, s.damage);
        s.life = 0;
      } else if (!w.insideBounds(s.x, s.y)) s.life = 0;
      continue;
    }
    const hit = nearest(s, enemiesWithin(w, s, s.radius));
    if (!hit) continue;
    // Damage comes from where the shot was, so a shield is judged by the side it hits.
    damageEnemy(w, hit, s.damage, s.x - s.vx * dt, s.y - s.vy * dt);
    s.life = 0;
  }
  w.shots = w.shots.filter((s) => s.life > EPS);
}
