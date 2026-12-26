import {
  ENEMIES, PLAYER, WEAPONS, WEAPON_DAMAGE_PER_LEVEL, type WeaponId,
} from '../../shared/config.ts';
import { damageEnemy } from './enemies.ts';
import { statsOf, type Stats } from './items.ts';
import type { Enemy, OwnedWeapon, Player, Zone } from './types.ts';
import type { World } from './world.ts';

const EPS = 1e-9;
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const gap = (from: { x: number; y: number }, e: Enemy) => distance(from, e) - ENEMIES[e.kind].radius;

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
    const stats = statsOf(p);
    for (const owned of p.weapons) {
      if (owned.id === 'inferno') {
        stepInferno(w, p, owned, stats, dt);
        continue;
      }
      owned.timer = Math.max(0, owned.timer - dt);
      // Without a target the weapon stays loaded.
      if (owned.timer > EPS || !fire(w, p, owned, stats)) continue;
      owned.timer += WEAPONS[owned.id].interval * stats.cooldown;
    }
  }
}

function damageOf(owned: OwnedWeapon, stats: Stats): number {
  return WEAPONS[owned.id].damage * (1 + WEAPON_DAMAGE_PER_LEVEL * (owned.level - 1)) * stats.damage;
}

const byDistance = (from: { x: number; y: number }, enemies: Enemy[]) => [...enemies].sort((a, b) => gap(from, a) - gap(from, b));

function fire(w: World, p: Player, owned: OwnedWeapon, stats: Stats): boolean {
  const damage = damageOf(owned, stats);
  const count = 1 + stats.amount;
  switch (owned.id as Exclude<WeaponId, 'inferno'>) {
    case 'spark': {
      const c = WEAPONS.spark;
      const targets = byDistance(p, w.grid.within(p, c.range));
      if (targets.length === 0) return false;
      const speed = c.speed * stats.shotSpeed;
      for (let i = 0; i < count; i++) {
        // With fewer enemies than shots, the extra ones follow the same targets slightly spread.
        const target = targets[i % targets.length]!;
        const angle = Math.atan2(target.y - p.y, target.x - p.x) + Math.floor(i / targets.length) * 0.06;
        w.shots.push({
          id: w.nextId++, hostile: false, x: p.x, y: p.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          radius: c.radius, life: c.life, damage, owner: p.id,
        });
      }
      return true;
    }
    case 'oil': {
      const c = WEAPONS.oil;
      const targets = byDistance(p, w.grid.within(p, c.range));
      if (targets.length === 0) return false;
      const radius = c.radius * stats.area;
      const placed: { x: number; y: number }[] = [];
      for (const target of targets) {
        if (placed.length === count) break;
        if (placed.some((o) => distance(o, target) < radius)) continue; // extra puddles cover new ground
        placed.push({ x: target.x, y: target.y });
        w.zones.push({
          id: w.nextId++, kind: 'oil', x: target.x, y: target.y, targetX: target.x, targetY: target.y,
          radius, life: c.duration * stats.duration, tick: c.tick, damage, owner: p.id, slot: 0,
        });
      }
      return true;
    }
    case 'lightning': {
      const targets = w.grid.within(p, WEAPONS.lightning.range);
      if (targets.length === 0) return false;
      const fresh = [...targets];
      for (let i = 0; i < count; i++) {
        const pool = fresh.length > 0 ? fresh : targets;
        const [target] = pool.splice(Math.floor(w.rng() * pool.length), 1);
        if (!target) break;
        damageEnemy(w, target, damage, p.x, p.y, p.id);
        w.effects.push({ kind: 'bolt', x: target.x, y: target.y });
      }
      return true;
    }
    case 'chain':
      return sweeps(w, p, WEAPONS.chain.range * stats.area, WEAPONS.chain.arc, damage, count) !== null;
    case 'stormwhip': {
      const c = WEAPONS.stormwhip;
      const hits = sweeps(w, p, c.range * stats.area, c.arc, damage, count);
      if (!hits) return false;
      const source = nearest(p, hits);
      if (!source) return true;
      const next = byDistance(source, w.grid.within(source, c.jumpRange * stats.area).filter((e) => !hits.includes(e))).slice(0, c.jumps);
      for (const e of next) {
        damageEnemy(w, e, damage * c.jumpDamage, source.x, source.y, p.id);
        w.effects.push({ kind: 'jump', x: source.x, y: source.y, toX: e.x, toY: e.y });
      }
      return true;
    }
  }
}

/**
 * Swings at everything in the arc the player faces; extra swings alternate behind and in front.
 * Null when no enemy is near enough to swing at.
 */
function sweeps(w: World, p: Player, range: number, arc: number, damage: number, count: number): Enemy[] | null {
  const near = w.grid.within(p, range);
  if (near.length === 0) return null;
  const all: Enemy[] = [];
  for (let i = 0; i < count; i++) {
    const facing = p.facing + (i % 2) * Math.PI;
    const hits = near.filter((e) => {
      const angle = Math.atan2(e.y - p.y, e.x - p.x) - facing;
      const off = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
      return off <= arc / 2 || distance(p, e) < PLAYER.radius;
    });
    for (const e of hits) damageEnemy(w, e, damage, p.x, p.y, p.id);
    all.push(...hits);
    w.effects.push({ kind: 'arc', x: p.x, y: p.y, angle: facing, radius: range });
  }
  return all;
}

/** Burning areas that glide to the densest groups of enemies nearby; extra ones need a group of their own. */
function stepInferno(w: World, p: Player, owned: OwnedWeapon, stats: Stats, dt: number): void {
  const c = WEAPONS.inferno;
  const radius = c.radius * stats.area;
  const zones = w.zones.filter((z) => z.kind === 'inferno' && z.owner === p.id);
  owned.timer -= dt;
  if (zones.length === 0 || owned.timer <= EPS) {
    owned.timer = 0.5; // retarget twice a second
    let candidates = w.grid.within(p, c.range);
    for (let slot = 0; slot < 1 + stats.amount; slot++) {
      const target = densest(w, candidates, c.radius);
      if (!target) break;
      candidates = candidates.filter((e) => distance(e, target) > radius * 1.5);
      let zone = zones.find((z) => z.slot === slot);
      if (!zone) {
        zone = {
          id: w.nextId++, kind: 'inferno', x: target.x, y: target.y, targetX: 0, targetY: 0, radius,
          life: 0, tick: c.interval * stats.cooldown, damage: 0, owner: p.id, slot,
        };
        w.zones.push(zone);
        zones.push(zone);
      }
      Object.assign(zone, { targetX: target.x, targetY: target.y, life: 0.6, radius, damage: damageOf(owned, stats) });
    }
  }
  for (const zone of zones) {
    const dx = zone.targetX - zone.x;
    const dy = zone.targetY - zone.y;
    const d = Math.hypot(dx, dy);
    if (d <= EPS) continue;
    const step = Math.min(d, c.moveSpeed * dt);
    zone.x += (dx / d) * step;
    zone.y += (dy / d) * step;
  }
}

function densest(w: World, candidates: Enemy[], radius: number): Enemy | undefined {
  let best: Enemy | undefined;
  let bestScore = -1;
  for (const c of candidates) {
    let score = 0;
    for (const e of w.grid.within(c, radius)) score += ENEMIES[e.kind].heavy ? WEAPONS.inferno.heavyWeight : 1;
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
    for (const e of w.grid.within(z, z.radius)) damageEnemy(w, e, z.damage, z.x, z.y, z.owner);
  }
  w.zones = w.zones.filter((z) => z.life > EPS);
}

function tickInterval(w: World, z: Zone): number {
  if (z.kind === 'oil') return WEAPONS.oil.tick;
  const owner = w.players.get(z.owner);
  return WEAPONS.inferno.interval * (owner ? statsOf(owner).cooldown : 1);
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
    const hit = nearest(s, w.grid.within(s, s.radius));
    if (!hit) continue;
    // Damage comes from where the shot was, so a shield is judged by the side it hits.
    damageEnemy(w, hit, s.damage, s.x - s.vx * dt, s.y - s.vy * dt, s.owner);
    s.life = 0;
  }
  w.shots = w.shots.filter((s) => s.life > EPS);
}
