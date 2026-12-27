import { BOSS, MAP_HALF_SIZE, PLAYER } from '../../shared/config.ts';
import { HOUSE_SIZE, TOWN, townHash } from '../../shared/town.ts';
import { PAVING, type Painter } from './painter.ts';
import { compass } from './shapes.ts';
import { frame, PPU, type Frame } from './sprites.ts';

/** Something that stands on the ground; line is the y that decides what covers what. */
export interface Standing {
  frame: Frame;
  x: number;
  y: number;
  line: number;
  /** Turns see-through while it hides the player. */
  hides: boolean;
}

const EDGE = MAP_HALF_SIZE;
const QUAY = 1.3; // visible height of the wall above the water
export const WATER = '#7fb8bf';
const FOAM = ['#a9d6d6', '#94c8cb'];
const COPING = '#f1e8d6';
const WALL = '#b3a591';
const WALL_DARK = '#94866f';

/** Houses inside the map, the rows behind its north and west edge, and small things around them. */
export function buildScenery(): Standing[] {
  const list: Standing[] = [];
  const add = (name: string, x: number, y: number, line = y, hides = false) => list.push({ frame: frame(name), x, y, line, hides });

  TOWN.forEach((b, i) => {
    const front = b.y + b.halfHeight;
    add(`block-${b.type}`, b.x, b.y, front, true);
    const side = townHash(i, 10) < 0.5 ? -1 : 1;
    add('lamp', b.x + side * (b.halfWidth + 0.5), front + 0.5);
    add(townHash(i, 11) < 0.5 ? 'tree' : 'bush', b.x - side * (b.halfWidth + 1), front - 0.4);
    if (b.halfWidth > 3) add(townHash(i, 12) < 0.5 ? 'planter' : 'barrel', b.x + side * (b.halfWidth - HOUSE_SIZE), front + 0.3);
  });

  const width = HOUSE_SIZE * 6;
  const depth = HOUSE_SIZE;
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 13; i++) {
      const front = -EDGE - row * 6;
      add(`row-${(i + row) % 3}`, EDGE - width * (i + 0.5), front - depth, front);
    }
  }
  for (let column = 0; column < 2; column++) {
    for (let i = 0; i * 9 < EDGE * 2 + 27; i++) {
      const front = -EDGE + 6 + i * 9 + column * 4;
      add(`row-${(i + column) % 3}`, -EDGE - width * (column + 0.5), front - depth, front);
    }
  }
  for (let i = 0; i < 12; i++) {
    const along = -EDGE + 8 + i * 13 + townHash(i, 20) * 5;
    add('boat', along, EDGE + 5 + townHash(i, 21) * 7);
    add('boat', EDGE + 4 + townHash(i, 22) * 8, along);
    add('lamp', along + 4, EDGE - 0.4);
  }
  for (const [x, y] of [[-6.5, -6], [6.5, -6], [-6.5, 6], [6.5, 6]] as const) {
    add('lamp', x, y);
    add('planter', x + Math.sign(x) * 1.2, y);
  }
  add('lighthouse', EDGE + 7, 20);
  return list.sort((a, b) => a.line - b.line);
}

/** The visible part of the world, in picture pixels. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function drawGround(painter: Painter, see: Rect, arena: boolean, now: number): void {
  const edge = EDGE * PPU;
  const inside = see.right <= edge && see.bottom <= edge;
  if (arena || !inside) drawWater(painter, see, now);
  if (arena) {
    const r = (BOSS.arenaRadius + PLAYER.radius) * PPU;
    painter.disc(0, QUAY * PPU + 2, r + 8, WALL_DARK);
    painter.disc(0, QUAY * PPU, r + 8, WALL);
    painter.disc(0, 0, r + 8, COPING);
    painter.disc(0, 0, r + 1, WALL_DARK);
    painter.disc(0, 0, r, PAVING);
    return;
  }
  // The ground goes on under the houses behind the north and west edge.
  const { left, top } = see;
  const right = Math.min(edge, see.right);
  const bottom = Math.min(edge, see.bottom);
  if (see.bottom > edge) {
    painter.rect(left, edge, right - left + 6, QUAY * PPU, WALL);
    painter.rect(left, edge + QUAY * PPU, right - left + 6, 2, WALL_DARK);
    for (let i = Math.floor(left / 24); i * 24 < right; i++) painter.rect(i * 24 + (i % 3) * 5, edge + 9 + (Math.abs(i) % 2) * 5, 9, 2, WALL_DARK);
  }
  if (right > left && bottom > top) painter.rect(left, top, right - left, bottom - top, PAVING);
  drawMosaic(painter, see);
  if (see.bottom > edge) painter.rect(left, edge - 2, right - left + 6, 7, COPING);
  if (see.right > edge) painter.rect(edge - 1, top, 7, Math.min(see.bottom, edge + 5) - top, COPING);
}

/** Compass laid into the paving where the players start. */
function drawMosaic(painter: Painter, see: Rect): void {
  const half = 5 * PPU + 1;
  if (see.left < half && see.right > -half && see.top < half && see.bottom > -half) painter.picture(compass(5 * PPU), 0, 0);
}

function drawWater(painter: Painter, see: Rect, now: number): void {
  painter.rect(see.left, see.top, see.right - see.left, see.bottom - see.top, WATER);
  const cell = 40;
  for (let y = Math.floor(see.top / cell); y * cell < see.bottom; y++) {
    for (let x = Math.floor(see.left / cell) - 1; x * cell < see.right; x++) {
      const id = Math.imul(x, 7919) ^ Math.imul(y, 104729);
      const phase = Math.sin(now / 900 + townHash(id, 3) * 6.28);
      const length = Math.round(8 + townHash(id, 4) * 14 + phase * 4);
      painter.rect(x * cell + Math.floor(townHash(id, 5) * 24 + phase * 2), y * cell + Math.floor(townHash(id, 6) * 36), length, 1, FOAM[id & 1]!);
    }
  }
}
