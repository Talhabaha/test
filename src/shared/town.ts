import { MAP_HALF_SIZE } from './config.ts';

/** Side of one house in u; every block is a grid of joined houses. */
export const HOUSE_SIZE = 2.6;

/** Houses across and deep. The names match the pictures in client/art. */
const BLOCK_TYPES = { a: [2, 2], b: [3, 2], c: [4, 2], d: [1, 1], e: [2, 1], f: [2, 3], g: [3, 2], h: [4, 2] } as const;
export type BlockType = keyof typeof BLOCK_TYPES;

/** A house block nobody can walk through until the boss floods the town; x, y is the middle of its ground rectangle. */
export interface Block {
  type: BlockType;
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

const SPACING = 30; // between block middles; at 22 bots died clearly earlier, because they got pinned against walls
const JITTER = 5;
const PER_SIDE = 6;
const CLEAR_RADIUS = 7; // around the middle of the map, where the players start
const EDGE_STREET = 4; // free ground between the outer blocks and the map edge

/** Stable pseudo-random number in 0..1, so that server and clients build the same town. */
export function townHash(i: number, salt: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function buildTown(): Block[] {
  const types = Object.keys(BLOCK_TYPES) as BlockType[];
  const blocks: Block[] = [];
  const limit = (v: number, half: number) => Math.max(half - MAP_HALF_SIZE + EDGE_STREET, Math.min(MAP_HALF_SIZE - EDGE_STREET - half, v));
  for (let i = 0; i < PER_SIDE * PER_SIDE; i++) {
    const type = types[Math.floor(townHash(i, 0) * types.length)]!;
    const halfWidth = (BLOCK_TYPES[type][0] * HOUSE_SIZE) / 2;
    const halfHeight = (BLOCK_TYPES[type][1] * HOUSE_SIZE) / 2;
    const place = (index: number, salt: number) => (index - (PER_SIDE - 1) / 2) * SPACING + (townHash(i, salt) * 2 - 1) * JITTER;
    const x = limit(place(i % PER_SIDE, 1), halfWidth);
    const y = limit(place(Math.floor(i / PER_SIDE), 2), halfHeight);
    const gap = Math.hypot(Math.max(0, Math.abs(x) - halfWidth), Math.max(0, Math.abs(y) - halfHeight));
    if (gap >= CLEAR_RADIUS) blocks.push({ type, x, y, halfWidth, halfHeight });
  }
  return blocks;
}

export const TOWN: readonly Block[] = buildTown();

/** Nearest free spot for a circle that overlaps a block, with the wall's outward direction; null if it is free already. */
export function pushOut(x: number, y: number, radius: number): { x: number; y: number; nx: number; ny: number } | null {
  for (const b of TOWN) {
    const dx = x - b.x;
    const dy = y - b.y;
    const overX = Math.abs(dx) - b.halfWidth;
    const overY = Math.abs(dy) - b.halfHeight;
    if (overX >= radius || overY >= radius) continue;
    if (overX <= 0 || overY <= 0) {
      // Beside a wall or inside: leave through the nearest wall.
      const alongX = overX > overY;
      const nx = alongX ? Math.sign(dx) || 1 : 0;
      const ny = alongX ? 0 : Math.sign(dy) || 1;
      return { x: alongX ? b.x + nx * (b.halfWidth + radius) : x, y: alongX ? y : b.y + ny * (b.halfHeight + radius), nx, ny };
    }
    const distance = Math.hypot(overX, overY);
    if (distance >= radius) continue;
    const nx = (Math.sign(dx) * overX) / distance;
    const ny = (Math.sign(dy) * overY) / distance;
    return { x: x + nx * (radius - distance), y: y + ny * (radius - distance), nx, ny };
  }
  return null;
}
