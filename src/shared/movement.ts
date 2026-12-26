import { BOSS, MAP_HALF_SIZE, PLAYER } from './config.ts';
import { pushOut } from './town.ts';

export function insideBounds(x: number, y: number, arena: boolean): boolean {
  return arena ? Math.hypot(x, y) <= BOSS.arenaRadius : Math.abs(x) <= MAP_HALF_SIZE && Math.abs(y) <= MAP_HALF_SIZE;
}

export function clampToBounds(x: number, y: number, arena: boolean): { x: number; y: number } {
  if (insideBounds(x, y, arena)) return { x, y };
  if (arena) {
    const scale = (BOSS.arenaRadius - 1e-6) / Math.hypot(x, y);
    return { x: x * scale, y: y * scale };
  }
  const limit = (v: number) => Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, v));
  return { x: limit(x), y: limit(y) };
}

/** Where a player ends up after walking by (dx, dy). Server and client both use it, so they agree. */
export function walk(x: number, y: number, dx: number, dy: number, arena: boolean): { x: number; y: number } {
  const wall = arena ? null : pushOut(x + dx, y + dy, PLAYER.radius); // the boss arena has no houses
  return clampToBounds(wall?.x ?? x + dx, wall?.y ?? y + dy, arena);
}
