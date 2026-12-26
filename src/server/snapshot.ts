import { ENEMY_KINDS, PLAYER, VIEW } from '../shared/config.ts';
import { COORD_SCALE, ENEMY_HIT_FLAG, PLAYER_STATUS, type Snapshot } from '../shared/protocol.ts';
import { xpNeeded } from './sim/progression.ts';
import type { World } from './sim/world.ts';

const q = (v: number) => Math.round(v * COORD_SCALE);

/** What one client is allowed to know: its surroundings, plus teammates, minibosses and the boss anywhere. */
export function buildSnapshot(w: World, viewerId: string, tick: number): Snapshot {
  const viewer = w.players.get(viewerId);
  const watched = viewer && viewer.status !== 'dead' ? viewer : (w.standing()[0] ?? viewer);
  const cx = watched?.x ?? 0;
  const cy = watched?.y ?? 0;
  const visible = (o: { x: number; y: number }, extra = 0) =>
    Math.abs(o.x - cx) <= VIEW.halfWidth + VIEW.cullMargin + extra &&
    Math.abs(o.y - cy) <= VIEW.halfHeight + VIEW.cullMargin + extra;

  const snap: Snapshot = {
    phase: w.phase, tick, clock: Math.floor(w.clock * 10) / 10, level: w.level, xp: w.xp, xpNeeded: xpNeeded(w),
    view: watched ? [...w.players.values()].indexOf(watched) : -1,
    players: [], enemies: [], minibosses: [], shots: [], zones: [], gems: [], packs: [], effects: [],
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
    if (visible(e)) snap.enemies.push(e.id, ENEMY_KINDS.indexOf(e.kind) + (e.hit ? ENEMY_HIT_FLAG : 0), q(e.x), q(e.y));
  }
  for (const s of w.shots) if (visible(s)) snap.shots.push(s.id, s.hostile ? 1 : 0, q(s.x), q(s.y));
  for (const z of w.zones) if (visible(z, z.radius)) snap.zones.push(z.id, z.kind === 'oil' ? 0 : 1, q(z.x), q(z.y), q(z.radius));
  for (const g of w.gems) if (visible(g)) snap.gems.push(g.id, q(g.x), q(g.y));
  for (const p of w.packs) if (visible(p)) snap.packs.push(q(p.x), q(p.y), p.kind === 'small' ? 0 : 1);
  for (const fx of w.effects) {
    if (!visible(fx, 5)) continue;
    if (fx.kind === 'arc') snap.effects.push(['arc', q(fx.x), q(fx.y), Math.round(fx.angle * 100), q(fx.radius)]);
    else if (fx.kind === 'bolt') snap.effects.push(['bolt', q(fx.x), q(fx.y)]);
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
