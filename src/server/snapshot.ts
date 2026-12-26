import { ENEMY_KINDS, ITEM_IDS, PLAYER, POWER_IDS, VIEW, viewSize, WEAPONS, type ItemId } from '../shared/config.ts';
import { COORD_SCALE, ENEMY_FROZEN_FLAG, ENEMY_HIT_FLAG, PLAYER_STATUS, SHOT_LOOKS, type Snapshot, type TeamMessage } from '../shared/protocol.ts';
import { statsOf } from './sim/items.ts';
import { chestPrice } from './sim/pickups.ts';
import { xpNeeded } from './sim/progression.ts';
import type { Player } from './sim/types.ts';
import { orbiters } from './sim/weapons.ts';
import type { World } from './sim/world.ts';

const q = (v: number) => Math.round(v * COORD_SCALE);

/** A player's weapons and items as sent in TeamMessage. */
export function loadout(p: Player | undefined): Pick<TeamMessage['players'][number], 'weapons' | 'items'> {
  return {
    weapons: p?.weapons.map((o) => [o.id, o.level]) ?? [],
    items: ITEM_IDS.flatMap((id): [ItemId, number][] => (p?.items[id] ? [[id, p.items[id]]] : [])),
  };
}

/** What one client is allowed to know: its surroundings, plus teammates, minibosses and the boss anywhere. */
export function buildSnapshot(w: World, viewerId: string, tick: number, portrait = false): Snapshot {
  const view = viewSize(portrait);
  const viewer = w.players.get(viewerId);
  const watched = viewer && viewer.status !== 'dead' ? viewer : (w.standing()[0] ?? viewer);
  const cx = watched?.x ?? 0;
  const cy = watched?.y ?? 0;
  const visible = (o: { x: number; y: number }, extra = 0) =>
    Math.abs(o.x - cx) <= view.halfWidth + VIEW.cullMargin + extra &&
    Math.abs(o.y - cy) <= view.halfHeight + VIEW.cullMargin + extra;

  const snap: Snapshot = {
    phase: w.phase, tick, clock: Math.floor(w.clock * 10) / 10, level: w.level, xp: w.xp, xpNeeded: xpNeeded(w),
    view: watched ? [...w.players.values()].indexOf(watched) : -1,
    players: [], enemies: [], minibosses: [], shots: [], zones: [], gems: [], packs: [], effects: [],
    coins: [], chests: [], powers: [], flames: [],
  };

  for (const p of w.players.values()) {
    snap.players.push(
      q(p.x), q(p.y), Math.ceil(p.hp), Math.round(p.maxHp), PLAYER_STATUS.indexOf(p.status),
      Math.ceil(p.bleedOut * 10), Math.round((p.reviveProgress / PLAYER.reviveSeconds) * 100),
    );
  }
  for (const e of w.enemies) {
    if (e.kind === 'boss') continue;
    if (e.kind === 'shielded' || e.kind === 'hive') {
      snap.minibosses.push(e.id, q(e.x), q(e.y), Math.ceil(e.hp), e.maxHp, Math.round(e.facing * 100));
    }
    if (visible(e)) snap.enemies.push(e.id, ENEMY_KINDS.indexOf(e.kind) + (e.hit ? ENEMY_HIT_FLAG : 0) + (e.frozen > 0 ? ENEMY_FROZEN_FLAG : 0), q(e.x), q(e.y));
  }
  for (const s of w.shots) if (visible(s)) snap.shots.push(s.id, SHOT_LOOKS.indexOf(s.look), q(s.x), q(s.y), q(s.radius));
  for (const z of w.zones) if (visible(z, z.radius)) snap.zones.push(z.id, z.kind === 'oil' ? 0 : 1, q(z.x), q(z.y), q(z.radius));
  [...w.players.values()].forEach((p, i) => {
    if (p.status !== 'up' || !visible(p, 5)) return;
    // Not separate objects in the simulation, so they get negative ids that stay the same between ticks.
    for (const owned of p.weapons) {
      orbiters(p, owned).forEach((o, k) => {
        const id = -(1 + i * 32 + (owned.id === 'orbit' ? 0 : 16) + k);
        snap.shots.push(id, SHOT_LOOKS.indexOf(owned.id === 'orbit' ? 'ring' : 'blade'), q(o.x), q(o.y), q(o.radius));
      });
      if (owned.id === 'aura') snap.zones.push(-(1 + i), 2, q(p.x), q(p.y), q(WEAPONS.aura.radius * statsOf(p).area));
    }
  });
  for (const g of w.gems) if (visible(g)) snap.gems.push(g.id, q(g.x), q(g.y));
  for (const p of w.packs) if (visible(p)) snap.packs.push(q(p.x), q(p.y), p.kind === 'small' ? 0 : 1);
  for (const c of w.coins) if (visible(c)) snap.coins.push(c.id, q(c.x), q(c.y));
  for (const c of w.chests) if (c.eligible instanceof Set || visible(c)) snap.chests.push(q(c.x), q(c.y), c.eligible ? 1 : 0);
  for (const p of w.powers) if (visible(p)) snap.powers.push(q(p.x), q(p.y), POWER_IDS.indexOf(p.kind));
  [...w.players.values()].forEach((p, i) => {
    if (p.flame > 0 && p.status === 'up') snap.flames.push(i, Math.round(p.facing * 100));
  });
  if (viewer) {
    const price = chestPrice(viewer);
    snap.self = {
      gold: viewer.gold, price,
      gains: w.gains.filter((g) => g.player === viewerId).map((g) => [g.item, g.level]),
    };
    if (viewer.gold >= price && viewer.status === 'up') {
      const distance = (c: { x: number; y: number }) => Math.hypot(c.x - viewer.x, c.y - viewer.y);
      const chests = w.chests.filter((c) => !c.eligible);
      if (chests.length > 0) {
        const chest = chests.reduce((best, c) => (distance(c) < distance(best) ? c : best));
        snap.self.chest = [q(chest.x), q(chest.y)];
      }
    }
  }
  for (const fx of w.effects) {
    if (!visible(fx, fx.kind === 'burst' ? fx.radius : 5)) continue;
    if (fx.kind === 'arc') snap.effects.push(['arc', q(fx.x), q(fx.y), Math.round(fx.angle * 100), q(fx.radius)]);
    else if (fx.kind === 'bolt') snap.effects.push(['bolt', q(fx.x), q(fx.y)]);
    else if (fx.kind === 'burst') snap.effects.push(['burst', q(fx.x), q(fx.y), q(fx.radius), POWER_IDS.indexOf(fx.power)]);
    else snap.effects.push(['jump', q(fx.x), q(fx.y), q(fx.toX), q(fx.toY)]);
  }

  if (w.boss) {
    const { enemy, state, dirX, dirY } = w.boss;
    snap.boss = {
      x: q(enemy.x), y: q(enemy.y), hp: Math.max(0, Math.ceil(enemy.hp)), maxHp: enemy.maxHp, state,
      angle: Math.round((state === 'walk' ? enemy.facing : Math.atan2(dirY, dirX)) * 100),
    };
  }
  if (w.phase === 'levelup') {
    snap.choiceLeft = Math.max(0, Math.ceil(w.choiceTimer * 10) / 10);
    const choice = w.choices.get(viewerId);
    if (choice && viewer) {
      const levelOf = (id: string) => viewer.weapons.find((o) => o.id === id)?.level ?? 0;
      snap.choice = { picked: choice.picked, cards: choice.cards.map((id) => [id, levelOf(id) + 1]) };
    }
  }
  return snap;
}
