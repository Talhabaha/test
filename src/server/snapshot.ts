import { BOSS, ENEMIES, ENEMY_KINDS, MINIBOSS, ITEM_IDS, PLAYER, POWER_IDS, VIEW, viewSize, WEAPONS, type ItemId } from '../shared/config.ts';
import { LANDINGS, COORD_SCALE, ENEMY_ELITE_FLAG, ENEMY_FROZEN_FLAG, ENEMY_HIT_FLAG, ENEMY_POISON_FLAG, ENEMY_WET_FLAG, GEM_KINDS, PLAYER_STATUS, SHOT_LOOKS, type Snapshot, type TeamMessage } from '../shared/protocol.ts';
import { statsOf } from './sim/items.ts';
import { chestPrice } from './sim/pickups.ts';
import { rerollsLeft, xpNeeded } from './sim/progression.ts';
import type { Enemy, Player, Zone } from './sim/types.ts';
import { activeWeapons, orbiters } from './sim/weapons.ts';
import type { World } from './sim/world.ts';

const q = (v: number) => Math.round(v * COORD_SCALE);

const ZONE_KINDS: Record<Zone['kind'], number> = { oil: 0, inferno: 1, ink: 3, net: 4, stork: 5 };

/** How far the octopus is with preparing its throw, in %. */
const preparing = (e: Enemy) => (e.kind === 'octopus' ? Math.round(Math.max(0, 1 - Math.max(0, e.spawnTimer) / MINIBOSS.ink.windup) * 100) : 0);

/** A player's weapons and items as sent in TeamMessage; a used life vest has level 0. */
export function loadout(p: Player | undefined): Pick<TeamMessage['players'][number], 'weapons' | 'items'> {
  return {
    weapons: p?.weapons.map((o) => [o.id, o.level]) ?? [],
    items: ITEM_IDS.flatMap((id): [ItemId, number][] => (p?.items[id] ? [[id, id === 'revive' && p.revived ? 0 : p.items[id]]] : [])),
  };
}

/** What one client is allowed to know: its surroundings, plus teammates, minibosses and the boss anywhere. */
export function buildSnapshot(w: World, viewerId: string, tick: number, portrait = false): Snapshot {
  const view = viewSize(portrait);
  const viewer = w.players.get(viewerId);
  const watched = viewer && viewer.status !== 'dead' ? viewer : (w.standing()[0] ?? viewer);
  const cx = watched?.x ?? 0;
  const cy = watched?.y ?? 0;
  const above = w.boss?.safe ? 1 + BOSS.water.look : 1; // the camera looks up at the boss in the water
  const visible = (o: { x: number; y: number }, extra = 0) =>
    Math.abs(o.x - cx) <= view.halfWidth + VIEW.cullMargin + extra &&
    o.y - cy <= view.halfHeight + VIEW.cullMargin + extra && cy - o.y <= view.halfHeight * above + VIEW.cullMargin + extra;

  const snap: Snapshot = {
    phase: w.phase, tick, clock: Math.floor(w.clock * 10) / 10, level: w.level, xp: w.xp, xpNeeded: xpNeeded(w),
    view: watched ? [...w.players.values()].indexOf(watched) : -1,
    players: [], enemies: [], minibosses: [], shots: [], zones: [], thrown: [], birds: [], gems: [], packs: [], effects: [],
    coins: [], chests: [], powers: [],
  };

  for (const p of w.players.values()) {
    snap.players.push(
      q(p.x), q(p.y), Math.ceil(p.hp), Math.round(p.maxHp), PLAYER_STATUS.indexOf(p.status),
      Math.ceil(p.bleedOut * 10), Math.round((p.reviveProgress / PLAYER.reviveSeconds) * 100),
    );
  }
  for (const e of w.enemies) {
    if (e.kind === 'boss') continue;
    if (ENEMIES[e.kind].heavy) {
      snap.minibosses.push(e.id, q(e.x), q(e.y), Math.ceil(e.hp), e.maxHp, Math.round(e.facing * 100), ENEMY_KINDS.indexOf(e.kind), preparing(e));
    }
    if (visible(e)) snap.enemies.push(e.id, ENEMY_KINDS.indexOf(e.kind) + (e.hit > 1e-9 ? ENEMY_HIT_FLAG : 0) + (e.frozen > 0 ? ENEMY_FROZEN_FLAG : 0) + (e.wet > 1e-9 ? ENEMY_WET_FLAG : 0) + (e.poison ? ENEMY_POISON_FLAG : 0) + (e.elite ? ENEMY_ELITE_FLAG : 0), q(e.x), q(e.y));
  }
  for (const s of w.shots) if (visible(s)) snap.shots.push(s.id, SHOT_LOOKS.indexOf(s.look), q(s.x), q(s.y), q(s.radius));
  for (const z of w.zones) if (visible(z, z.radius)) snap.zones.push(z.id, ZONE_KINDS[z.kind], q(z.x), q(z.y), q(z.radius), Math.ceil(z.life * 10));
  for (const { zone: z, fromX, fromY, time, flight } of w.thrown) {
    if (visible(z, 8)) snap.thrown.push(z.id, LANDINGS.indexOf(z.kind), q(fromX), q(fromY), q(z.x), q(z.y), Math.round((time / flight) * 100));
  }
  [...w.players.values()].forEach((p, i) => {
    if (p.status !== 'up' || !visible(p, 5)) return;
    // Not separate objects in the simulation, so they get negative ids that stay the same between ticks.
    for (const owned of activeWeapons(p)) {
      orbiters(p, owned).forEach((o, k) => {
        const id = -(1 + i * 32 + (owned.id === 'orbit' ? 0 : 16) + k);
        snap.shots.push(id, SHOT_LOOKS.indexOf(owned.id === 'orbit' ? 'ring' : 'goldring'), q(o.x), q(o.y), q(o.radius));
      });
      owned.birds?.forEach((b, k) => {
        const stork = owned.id === 'stork';
        snap.birds.push(1 + i * 16 + (stork ? 8 : 0) + k, stork ? 1 : 0, q(b.x), q(b.y), Math.round(b.height * COORD_SCALE), Math.round(b.angle * 100), b.carrying ? 1 : 0);
      });
      if (owned.id === 'aura') snap.zones.push(-(1 + i), 2, q(p.x), q(p.y), q(WEAPONS.aura.radius * statsOf(p).area), 0);
    }
  });
  for (const g of w.gems) if (visible(g)) snap.gems.push(g.id, q(g.x), q(g.y), GEM_KINDS.indexOf(g.kind));
  for (const p of w.packs) if (visible(p)) snap.packs.push(q(p.x), q(p.y), p.kind === 'small' ? 0 : 1);
  for (const c of w.coins) if (visible(c)) snap.coins.push(c.id, q(c.x), q(c.y));
  for (const c of w.chests) if (c.eligible instanceof Set || visible(c)) snap.chests.push(q(c.x), q(c.y), c.eligible ? 1 : 0);
  for (const p of w.powers) if (visible(p)) snap.powers.push(q(p.x), q(p.y), POWER_IDS.indexOf(p.kind));
  if (viewer) {
    const price = chestPrice(viewer);
    snap.self = {
      gold: Math.floor(viewer.gold), price,
      gains: w.gains.filter((g) => g.player === viewerId).map((g) => [g.item, g.level, q(g.x), q(g.y)]),
    };
    const mapped = !!viewer.items.treasure && !w.boss;
    if ((viewer.gold >= price || mapped) && viewer.status === 'up') {
      const distance = (c: { x: number; y: number }) => Math.hypot(c.x - viewer.x, c.y - viewer.y);
      const chests = w.chests.filter((c) => !c.eligible);
      if (chests.length > 0) {
        const chest = chests.reduce((best, c) => (distance(c) < distance(best) ? c : best));
        snap.self.chest = [q(chest.x), q(chest.y)];
      }
    }
  }
  for (const fx of w.effects) {
    if (!visible(fx, 'radius' in fx ? fx.radius : 5)) continue;
    if (fx.kind === 'arc') snap.effects.push(['arc', q(fx.x), q(fx.y), Math.round(fx.angle * 100), q(fx.radius), fx.storm ? 1 : 0]);
    else if (fx.kind === 'bolt' || fx.kind === 'crit') snap.effects.push([fx.kind, q(fx.x), q(fx.y)]);
    else if (fx.kind === 'burst') snap.effects.push(['burst', q(fx.x), q(fx.y), q(fx.radius), POWER_IDS.indexOf(fx.power)]);
    else if (fx.kind === 'kill') snap.effects.push(['kill', q(fx.x), q(fx.y), ENEMY_KINDS.indexOf(fx.enemy) + (fx.elite ? ENEMY_ELITE_FLAG : 0), Math.round(fx.angle * 100)]);
    else if (fx.kind === 'land') snap.effects.push(['land', q(fx.x), q(fx.y), q(fx.radius), LANDINGS.indexOf(fx.what)]);
    else if (fx.kind === 'chest') snap.effects.push(['chest', q(fx.x), q(fx.y), fx.free ? 1 : 0]);
    else snap.effects.push(['jump', q(fx.x), q(fx.y), q(fx.toX), q(fx.toY)]);
  }

  if (w.boss) {
    const { enemy, state, stateTimer, dirX, dirY, leap } = w.boss;
    const charging = state === 'windup' || state === 'charge';
    snap.boss = {
      x: q(enemy.x), y: q(enemy.y), hp: Math.max(0, Math.ceil(enemy.hp)), maxHp: enemy.maxHp, state,
      angle: Math.round((charging ? Math.atan2(dirY, dirX) : enemy.facing) * 100),
      hit: enemy.hit > 1e-9 && !w.boss.safe, safe: w.boss.safe,
    };
    if (state === 'dive') {
      const air = Math.round((1 - Math.max(0, stateTimer) / BOSS.water.dive) * 100);
      snap.boss.leap = { x: q(leap.x), y: q(leap.y), radius: 0, warning: air, air };
    } else if (state === 'crouch' || state === 'leap') {
      const { crouch, flight, radius } = BOSS.leap;
      const air = state === 'leap' ? flight - stateTimer : 0;
      const gone = state === 'leap' ? crouch + air : crouch - stateTimer;
      snap.boss.leap = {
        x: q(leap.x), y: q(leap.y), radius: q(radius),
        warning: Math.round((gone / (crouch + flight)) * 100), air: Math.round((air / flight) * 100),
      };
    }
  }
  if (w.phase === 'levelup') {
    snap.choiceLeft = Math.max(0, Math.ceil(w.choiceTimer * 10) / 10);
    const choice = w.choices.get(viewerId);
    if (choice && viewer) {
      const levelOf = (id: string) => viewer.weapons.find((o) => o.id === id)?.level ?? 0;
      snap.choice = { picked: choice.picked, rerolls: rerollsLeft(viewer, choice), cards: choice.cards.map((id) => [id, levelOf(id) + 1]) };
    }
  }
  return snap;
}
