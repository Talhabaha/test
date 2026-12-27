/** Hard-edged pixel pictures whose size depends on the game: pools, rings, slashes. Drawn once per size, then reused. */
import { GEM_KINDS } from '../../shared/protocol.ts';
import { INK, packed, type Painter, type Shape } from './painter.ts';

export type Paint = string | null;

const MAX_KEPT = 900;
const kept = new Map<string, Shape>();

/** Asks for the color of every pixel; the middle of the picture is 0, 0. */
function stamp(key: string, halfWidth: number, halfHeight: number, paint: (x: number, y: number) => Paint, outline = false): Shape {
  const old = kept.get(key);
  if (old) return old;
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
  const hw = Math.ceil(halfWidth) + 1;
  const hh = Math.ceil(halfHeight) + 1;
  const width = hw * 2;
  const height = hh * 2;
  // Bare pixels, not a canvas: new shapes appear in the middle of a fight, and making a canvas can cost a phone a frame.
  const pixels = new Uint32Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const color = paint(x - hw + 0.5, y - hh + 0.5);
      if (color) pixels[i] = packed(color);
    }
  }
  if (outline) {
    const own = pixels.slice();
    const ink = packed(INK);
    // The outermost pixels stay empty, so neighbors never wrap around to the next row.
    for (let i = 0; i < own.length; i++) {
      if (!own[i] && (own[i - 1] || own[i + 1] || own[i - width] || own[i + width])) pixels[i] = ink;
    }
  }
  const shape: Shape = { width, height, pixels };
  kept.set(key, shape);
  return shape;
}

type Job = () => unknown;
/** Boss bullets have a white middle, a loud rim and an ink outline, a mix nothing else on the ground has. */
export const pearl = (r: number) =>
  stamp(`pearl${Math.round(r * 2)}`, r, r, (x, y) => {
    const d = Math.hypot(x, y) / r;
    return d > 1 ? null : d < 0.52 ? '#ffffff' : d < 0.72 ? '#ffb3d6' : '#f0247c';
  }, true);

export const NEEDLES = 32;
/** Long bullet that flies along its own axis; turn is one of NEEDLES directions. */
export const needle = (r: number, turn: number) => {
  const angle = (turn / NEEDLES) * Math.PI * 2;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return stamp(`needle${Math.round(r * 2)}/${turn}`, r * 2.4, r * 2.4, (x, y) => {
    const along = (x * cos + y * sin) / (r * 2.3);
    const d = Math.hypot(along, (y * cos - x * sin) / (r * (along > 0 ? 1 : 0.8)));
    return d > 1 ? null : d < 0.55 ? '#ffffff' : d < 0.72 ? '#ffd3a0' : '#f2541b';
  }, true);
};

/** Ring running outward on water, seen at a slant. */
export const ripple = (r: number) =>
  stamp(`ripple${Math.round(r)}`, r, r * 0.5, (x, y) => {
    const d = Math.hypot(x, y * 2);
    return d > r || d < r - 5 ? null : d > r - 3 ? '#ffffff' : '#d6f0ee';
  });

export const WAKES = 6;
/** Water in front of something standing in it: hides everything below a curved, foaming edge. */
export const wake = (r: number, step: number, water: string) =>
  stamp(`wake${Math.round(r)}/${step}`, r, 16, (x, y) => {
    const u = x / r;
    const round = Math.sqrt(Math.max(0, 1 - u * u));
    const edge = -9 + round * 11 + Math.sin(x * 0.35 + (step / WAKES) * Math.PI * 2) * 1.2;
    const below = y - edge;
    if (below < 0 || Math.abs(u) > 0.98) return null;
    if (below < 2.5) return '#ffffff';
    if (below < 5 && noise(Math.floor(x / 3), step, 3) > 0.4) return '#d6f0ee';
    return below > 8 && below < 10 && noise(Math.floor(x / 7), step >> 1, 5) > 0.55 ? '#a9d6d6' : water;
  });

export const SHINES = 12;
/** Bubble around a boss that cannot be hurt. Its shine runs around the rim. */
export const shield = (r: number, step: number) =>
  stamp(`shield${Math.round(r)}/${step}`, r, r, (x, y) => {
    const d = Math.hypot(x, y) / r;
    if (d > 1) return null;
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(y, x) - (step / SHINES) * Math.PI * 2), Math.cos(Math.atan2(y, x) - (step / SHINES) * Math.PI * 2)));
    if (d > 1 - 2.2 / r) return off < 0.7 ? '#ffffff' : '#bff4ffee';
    if (d > 1 - 5 / r) return off < 0.45 ? '#ffffffcc' : '#8fe3ff77';
    if (Math.hypot(x + r * 0.42, (y + r * 0.52) * 1.5) < r * 0.15) return '#ffffffcc';
    return d > 0.8 ? '#8fe3ff3c' : '#8fe3ff1c';
  });

const waiting: Job[] = [];

/** Has shapes made before they are needed; first ones first. */
export function prepare(jobs: Job[]): void {
  waiting.push(...jobs);
}

/** Makes waiting shapes until the time is used up, at least one. Says whether more are waiting. */
export function work(ms: number): boolean {
  const until = performance.now() + ms;
  do waiting.shift()?.();
  while (waiting.length > 0 && performance.now() < until);
  return waiting.length > 0;
}

const each = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));

/** Shapes that every run needs. */
export const common = (): Job[] => [
  () => compass(5 * 16), () => cloud(false), () => cloud(true), ...GEM_KINDS.map((kind) => () => gem(kind)), ...[5, 6, 8].map((r) => () => star(r)),
];

export const RIPPLES = 10;
/** Half width of a splash's ring at each of its steps. */
export const rippleSize = (wide: number, step: number) => Math.round(wide * (0.45 + 0.1 * step));

/** Shapes of the boss's time in the water; the sizes are half widths. */
export const forWater = (wide: number, tall: number, water: string): Job[] => [
  ...each(WAKES, (i) => () => wake(wide, i, water)), ...each(SHINES, (i) => () => shield(tall, i)),
  ...each(RIPPLES, (i) => () => ripple(rippleSize(wide, i))),
];

/** Shapes of one weapon at one size, r in pixels. */
export const forWeapon = (kind: 'swing' | 'light' | 'oil' | 'fire' | 'buoy' | 'foam' | 'lifebuoy' | 'net', r: number, turns = 0, half = 0, charged = false): Job[] => {
  if (kind === 'swing') return each(turns * 3, (i) => () => spray(r, i % turns, turns, half, Math.floor(i / turns), charged));
  if (kind === 'light') return each(BEAMS, (i) => () => lamplight(r, i));
  if (kind === 'oil') return each(3 * SPREAD, (i) => () => puddle(r, (i % SPREAD) + 1, Math.floor(i / SPREAD)));
  if (kind === 'fire') return [...each(SPREAD - 1, (i) => () => scorch(r, i + 1, 0)), ...each(GLOWS, (i) => () => scorch(r, SPREAD, i)), ...each(FLAMES * FLAME_HEIGHTS.length, (i) => () => flame(i % FLAMES, Math.floor(i / FLAMES)))];
  if (kind === 'net') return each(Math.floor(netSize(r) / 2) - 2, (i) => () => net(6 + i * 2));
  if (kind === 'foam') return each(FOAMS, (i) => () => foamRing(r, i));
  if (kind === 'lifebuoy') return each(LIFEBUOY_STEPS, (i) => () => lifebuoy(r, i));
  return each(BUOY_STEPS, (i) => () => buoy(r, i));
};

/** Shapes of an octopus's ink on the ground, r in pixels. */
export const forInk = (r: number): Job[] => [...each(SPREAD - 1, (i) => () => ink(r, i + 1, 0)), ...each(SWIRLS, (i) => () => ink(r, SPREAD, i))];

export const shadow = (r: number) =>
  stamp(`shadow${Math.round(r)}`, r, r * 0.5, (x, y) => (Math.hypot(x, y * 2) <= r ? '#4a3f5855' : null));

/** Even radii only, so that a net that opens or is pulled together does not ask for a new picture every time. */
export const netSize = (r: number) => Math.max(6, Math.round(r / 2) * 2);
/** A fishing net seen from above: light ropes over a dark shade, with red floats on its edge. */
export const net = (r: number) =>
  stamp(`net${Math.round(r)}`, r + 3, r + 3, (x, y) => {
    const angle = Math.atan2(y, x);
    const d = Math.hypot(x, y);
    const edge = r * (0.95 + 0.05 * Math.cos(angle * 10));
    if (Math.abs(d - edge) < 2.6 && (Math.abs(Math.sin(angle * 5)) * r) / 5 < 2.4) return d > edge ? '#b0343a' : '#f0604c';
    if (d > edge + 1) return null;
    if (d > edge - 1.4) return '#8a6a44';
    const mesh = (v: number) => ((Math.floor(v) % 9) + 9) % 9;
    const a = mesh(x + y);
    const b = mesh(x - y);
    if (a < 2 && b < 2) return '#fff6dc'; // knots
    if (a === 0 || b === 0) return '#f0e2c0f0';
    return a === 1 || b === 1 ? '#6b513480' : null;
  });

export const footRing = (r: number, color: string) =>
  stamp(`foot${Math.round(r)}${color}`, r, r * 0.6, (x, y) => {
    const d = Math.hypot(x, y / 0.6);
    return d > r || d < r - 3.2 ? null : d < r - 1.6 ? '#fffaf0' : color;
  });

/** Repeatable value from 0 to 1 for a grid cell. */
const noise = (x: number, y: number, seed: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Outline of spilled oil, as a share of r: lobes, never a perfect circle. */
const spill = (angle: number, seed: number) =>
  0.84 + 0.07 * Math.sin(angle * 3 + seed) + 0.06 * Math.sin(angle * 5 - seed * 2) + 0.03 * Math.sin(angle * 9 + seed * 3);

export const SPREAD = 4;
/** Spilled lamp oil: thick and amber, darker at the shore, with long shines. It spreads over the steps 1 to SPREAD. */
export const puddle = (r: number, step: number, look: number) =>
  stamp(`puddle${Math.round(r / 2)}/${step}/${look}`, r, r, (x, y) => {
    const size = r * (0.4 + (0.6 * step) / SPREAD);
    const d = Math.hypot(x, y) / size;
    const edge = spill(Math.atan2(y, x), look * 2);
    if (d > edge) return d < 1 && noise(Math.floor(x / 3), Math.floor(y / 3), look) > 0.93 ? '#8a5420' : null; // splashes
    if (d > edge - 1.6 / size) return '#4a2a18';
    const rim = (edge - d) * size;
    if (rim < 4) return '#7d4a1c';
    const band = Math.sin((x * 0.8 + y * 1.7) * 0.13 + Math.sin(x * 0.11 + look) * 1.6);
    if (Math.hypot(x + size * 0.34, (y + size * 0.42) * 1.8) < size * 0.16) return '#ffe9b0';
    if (rim > 7 && band > 0.95) return '#f3c565';
    if (rim > 6 && band > 0.8) return '#d3963a';
    return rim < 8 ? '#99601f' : '#b27526';
  });

export const SWIRLS = 6;
/** An octopus's ink: brighter than oil and with the loud rim of everything that is aimed at players. swirl goes around once over SWIRLS pictures. */
export const ink = (r: number, step: number, swirl: number) =>
  stamp(`ink${Math.round(r / 2)}/${step}/${swirl}`, r, r, (x, y) => {
    const size = r * (0.4 + (0.6 * step) / SPREAD);
    const d = Math.hypot(x, y) / size;
    const angle = Math.atan2(y, x);
    const edge = 0.86 + 0.09 * Math.sin(angle * 7 + 1) * Math.sin(angle * 3) + 0.05 * Math.sin(angle * 11);
    if (d > edge) return d < 1 && noise(Math.floor(x / 3), Math.floor(y / 3), 4) > 0.93 ? '#4a1f80' : null;
    const rim = (edge - d) * size;
    if (rim < 1.5) return INK;
    if (rim < 3.5) return '#e04fc0';
    if (rim < 5) return '#8a2fb0';
    const turn = (swirl / SWIRLS) * Math.PI * 2;
    for (const [bx, by, at] of [[-0.35, -0.2, 0], [0.3, 0.25, 2], [0.1, -0.5, 4], [-0.2, 0.45, 3]] as const) {
      const grown = ((swirl + at) % SWIRLS) / SWIRLS;
      const off = Math.hypot(x - bx * size, y - by * size) / (1.5 + grown * 3.5);
      if (off < 1) return off > 0.6 ? '#b98af0' : '#5a2a94';
    }
    const band = Math.sin(d * 9 - angle * 2 + turn);
    return band > 0.86 ? '#7a45c0' : band > 0.55 ? '#4a2388' : '#2c1258f4';
  });

export const GLOWS = 4;
/** Ground under a fire: charred, with embers that breathe over GLOWS pictures. It spreads like oil. */
export const scorch = (r: number, step: number, glow: number) =>
  stamp(`scorch${Math.round(r / 2)}/${step}/${glow}`, r, r, (x, y) => {
    const size = r * (0.4 + (0.6 * step) / SPREAD);
    const d = Math.hypot(x, y) / size;
    const edge = spill(Math.atan2(y, x), 1);
    if (d > edge) return null;
    const rim = (edge - d) * size;
    const [u, v] = [Math.floor(x / 2), Math.floor(y / 2)];
    if (rim < 5 && noise(u, v, 8) > 0.3 + rim * 0.14) return null; // burnt away unevenly, no hard border
    const breath = Math.sin((glow / GLOWS) * Math.PI * 2 + noise(Math.floor(u / 3), Math.floor(v / 3), 5) * 6.3);
    if (rim < 6) return breath > 0.2 ? '#a83a2a' : '#7a2f2c';
    const crack = Math.abs(Math.sin(u * 0.21 + Math.sin(v * 0.19) * 1.6) + Math.sin(v * 0.31 + Math.sin(u * 0.15) * 1.7));
    if (crack < 0.07 + breath * 0.05) return '#f5822a';
    if (crack < 0.17 + breath * 0.05) return '#a83a2a';
    return noise(u, v, 3) > 0.8 ? '#54343a' : '#40282f';
  });

export const FLAMES = 8;
/** Heights of the flames that stand on burning ground, in pixels. */
export const FLAME_HEIGHTS = [14, 21, 29] as const;
/** A flame of three tongues that lick up in turns; no outline, so that it looks like light and not like a thing. The middle of its foot is the middle of the picture's lower edge. */
export const flame = (step: number, size: number) => {
  const tall = FLAME_HEIGHTS[size]!;
  const wide = tall * 0.42;
  const turn = (step / FLAMES) * Math.PI * 2;
  return stamp(`flame${size}/${step}`, wide + 3, tall / 2, (x, y) => {
    const up = (tall / 2 - y) / tall;
    let hot = 0;
    for (let k = -1; k <= 1; k++) {
      const reach = (k === 0 ? 0.95 : 0.62) * (0.84 + 0.16 * Math.sin(turn + k * 2.1));
      const part = up / reach;
      if (part > 1 || part < 0) continue;
      const middle = k * wide * 0.52 + Math.sin(part * 3.4 - turn + k) * part * 2.6;
      const half = wide * (k === 0 ? 0.62 : 0.42) * (1 - part) ** 0.75 * (0.75 + 0.6 * Math.sin(Math.min(1, part * 2.2) * Math.PI * 0.5) - 0.25);
      const off = Math.abs(x - middle) / Math.max(half, 0.01);
      if (off < 1) hot = Math.max(hot, (1 - off * off) * (1 - part * 0.75) + 0.08);
    }
    return hot === 0 ? null : hot > 0.72 ? '#fff0a0' : hot > 0.5 ? '#ffc13d' : hot > 0.26 ? '#f5822a' : '#d8432a';
  });
};

export const BEAMS = 24;
/** Light of a turning lighthouse lamp on the ground: two beams, which look the same after half a turn. */
export const lamplight = (r: number, step: number) =>
  stamp(`lamp${Math.round(r)}/${step}`, r, r, (x, y) => {
    const far = Math.hypot(x, y);
    if (far > r) return null;
    if (far > r - 2) return '#12a596e8';
    const angle = Math.atan2(y, x) - (step / BEAMS) * Math.PI;
    const off = Math.abs(Math.asin(Math.sin(angle)));
    const checker = (Math.floor(x) + Math.floor(y)) & 1;
    if (off < 0.2) return '#d4fff2b8';
    if (off < 0.34) return checker ? '#d4fff2b8' : '#66e4cc80';
    return far > r * 0.86 && checker ? '#66e4cc80' : '#5fdcc84a';
  });

/** Steps of one full turn of the foam ring. */
export const FOAMS = 48;
/** The evolved light: sea green water that foams up along a twisted rope, on which the life buoys hang. */
export const foamRing = (r: number, step: number) => {
  const turn = (step / FOAMS) * Math.PI * 2;
  return stamp(`foam${Math.round(r)}/${step}`, r + 4, r + 4, (x, y) => {
    const far = Math.hypot(x, y);
    const d = far / r;
    const angle = Math.atan2(y, x);
    const checker = (Math.floor(x) + Math.floor(y)) & 1;
    if (Math.abs(far - r) < 1.6) return Math.floor(((angle - turn) / (Math.PI * 2)) * 44 + (far - r) * 0.35 + 88) & 1 ? '#c98f4e' : '#efcf95';
    if (Math.abs(far - r) < 2.6) return '#5a3a2ad0';
    if (d > 1) return null;
    const inner = 0.8 + 0.045 * Math.sin(angle * 6 + turn * 2) + 0.035 * Math.sin(angle * 13 - turn * 3);
    if (d > inner + 0.05) return '#fffffff0';
    if (d > inner) return checker ? '#fffffff0' : '#bff0e4d0';
    if (Math.sin(angle * 9 + turn) * Math.sin(d * 21 - turn * 2) > 0.93) return '#ffffffd0'; // bubbles
    return d > inner - 0.1 && checker ? '#a8ead8a0' : '#5fdcc85c';
  });
};

export const LIFEBUOY_STEPS = 12;
/** Life buoy with four red bands and a rope around it. Its steps are a quarter of a turn, after which it looks the same. */
export const lifebuoy = (r: number, step: number) =>
  stamp(`lifebuoy${Math.round(r)}/${step}`, r, r, (x, y) => {
    const d = Math.hypot(x, y) / r;
    if (d > 1 || d < 0.46) return null;
    const light = (x + y) / r;
    const quarter = (((Math.atan2(y, x) / (Math.PI * 2)) * 4 - step / LIFEBUOY_STEPS) % 1 + 1) % 1;
    const red = quarter < 0.42;
    if (d > 0.88 && !red) return '#d9a55c';
    if (d > 0.6 && d < 0.82 && light < -0.8) return '#ffffff';
    const shaded = light > 0.6;
    return red ? (shaded ? '#b0343a' : '#e8503f') : shaded ? '#d5dbe2' : '#fffdf6';
  }, true);

export const orb = (r: number, body: string, shade: string) =>
  stamp(`orb${Math.round(r * 2)}${body}`, r, r, (x, y) => {
    const d = Math.hypot(x, y);
    return d > r ? null : Math.hypot(x + r * 0.3, y + r * 0.35) < r * 0.36 ? '#fff8e4' : x + y > r * 0.55 ? shade : body;
  }, true);

/** Burst with eight points over a hit with double damage; the slanted ones are longer, so that it is no plus sign. */
export const star = (r: number) =>
  stamp(`star${r}`, r, r, (x, y) => {
    const angle = Math.atan2(y, x);
    const reach = r * (0.36 + 0.64 * Math.abs(Math.sin(angle * 2)) ** 3 + 0.3 * Math.abs(Math.cos(angle * 2)) ** 8);
    const far = Math.hypot(x, y);
    return far > reach ? null : far < reach * 0.5 ? '#fff6cc' : '#ff7a2e';
  }, true);

export const BUOY_STEPS = 12;
const SWIM = [['#ff7fae', '#d14f86'], ['#fff3c9', '#d9c39a'], ['#35c3c9', '#1f8a9c']] as const;
/** Blown-up swimming ring seen from above: coloured bands that turn over the steps, with a wet shine that stays put. */
export const buoy = (r: number, step: number) =>
  stamp(`buoy${Math.round(r)}/${step}`, r, r, (x, y) => {
    const d = Math.hypot(x, y) / r;
    if (d > 1 || d < 0.5) return null;
    const light = (x + y) / r;
    if (d > 0.62 && d < 0.84 && light < -0.78) return '#ffffff';
    const part = ((Math.atan2(y, x) / (Math.PI * 2) - step / BUOY_STEPS) % 1 + 1) % 1;
    return SWIM[Math.floor(part * 6) % 3]![light > 0.6 ? 1 : 0];
  }, true);

const SPRAY = ['#ffffff', '#cdeeee', '#7fc4cf'] as const;
/** Sea spray thrown up by a swing; breaks into drops over its steps 0, 1, 2. charged leaves jagged arcs of electricity instead. */
export const spray = (r: number, turn: number, turns: number, half: number, step: number, charged: boolean) => {
  const middle = (turn / turns) * Math.PI * 2;
  const mx = Math.cos(middle);
  const my = Math.sin(middle);
  const reach = Math.cos(half);
  const thick = [0.3, 0.26, 0.2][step]!;
  const holes = [0.12, 0.42, 0.74][step]!;
  const [crest, body, deep] = SPRAY;
  return stamp(`spray${Math.round(r / 2)}/${turn}/${step}/${charged}`, r, r, (x, y) => {
    const far = Math.sqrt(x * x + y * y);
    const d = far / r;
    if (d > 1 || d < 1 - thick) return null; // most of the picture is empty
    const along = (x * mx + y * my) / far;
    if (along <= reach) return null;
    const u = Math.acos(Math.min(1, along)) / half;
    if (charged) { // one thin bolt along the way of the hook
      const bend = Math.atan2(y, x) * 8;
      const saw = Math.abs((((bend / Math.PI) % 2) + 2) % 2 - 1) - 0.5 + (noise(Math.floor(bend / Math.PI), 0, 0) - 0.5) * 0.8;
      const off = Math.abs(far - r * 0.86 - saw * r * 0.07);
      return off < 0.8 ? ['#ffffff', '#bff4ff', '#8fdcff'][step]! : off < 1.8 && step < 2 ? '#4fb8ff' : null;
    }
    const inside = (1 - d) / ((1 - u * u) * thick);
    if (inside > 1 || noise(Math.floor(x / 2), Math.floor(y / 2), step) < holes * (0.35 + inside)) return null;
    return inside < 0.3 ? crest : inside < 0.65 ? body : deep;
  });
};

const PUFFS = [[-11, 1, 6], [-4, -3, 8], [5, -2, 7], [12, 2, 5], [0, 3, 7]] as const;
/** Storm cloud that a lightning bolt comes from. */
export const cloud = (charged: boolean) =>
  stamp(`cloud${charged}`, 18, 11, (x, y) => {
    let best = -1;
    let top = 0;
    for (const [cx, cy, r] of PUFFS) {
      const inside = 1 - Math.hypot(x - cx, (y - cy) * 1.15) / r;
      if (inside > best) [best, top] = [inside, (y - cy) / r];
    }
    if (best < 0) return null;
    return charged ? (top < -0.2 ? '#fffaf0' : '#d5dcf0') : top < -0.35 ? '#a9b4cc' : top < 0.25 ? '#7b86a4' : '#565f80';
  }, true);

/** Dust or smoke, thinning out over the steps 0 to 3. */
export const puff = (r: number, step: number, color: string) =>
  stamp(`puff${Math.round(r)}/${step}${color}`, r, r, (x, y) => {
    const d = Math.hypot(x, y) / r;
    return d > 0.7 + step * 0.1 || (step > 2 && d < 0.3) || noise(Math.floor(x / 2), Math.floor(y / 2), step) < step * 0.2 ? null : color;
  });

export const compass = (r: number) =>
  stamp('compass', r, r, (x, y) => {
    const d = Math.hypot(x, y) / r;
    if (d > 1) return null;
    if (d > 0.95 || (d > 0.72 && d < 0.76)) return '#c4a98a';
    const angle = Math.atan2(y, x);
    if (d >= 0.76) return Math.floor((angle / Math.PI) * 16 + 32) % 2 ? '#d9b49a' : '#eadfca';
    const point = (turn: number, length: number, wide: number) => {
      const along = Math.abs(((angle + turn) / (Math.PI / 2)) - Math.round((angle + turn) / (Math.PI / 2))) * (Math.PI / 2);
      return Math.sin(along) * d < wide * (1 - (Math.cos(along) * d) / length) && Math.cos(along) * d < length;
    };
    const bright = Math.floor((angle + Math.PI * 2) / (Math.PI / 4)) % 2 === 0;
    if (point(0, 0.7, 0.13)) return bright ? '#d68a72' : '#b96f60';
    if (point(Math.PI / 4, 0.5, 0.1)) return bright ? '#9fbcc4' : '#83a4b0';
    return '#e6dbc6';
  });

const GEM = ['...w...', '..wcc..', '.wcccb.', 'wcccbbd', 'ccccbbd', '.ccbbd.', '..cbd..', '...d...'];
const BIG_GEM = ['....w....', '...wcc...', '..wwccb..', '.wwcccbb.', 'wwccccbbb', 'ccccccbbd', '.ccccbbd.', '..cccbd..', '...cbd...', '....d....'];
const HUGE_GEM = ['.....w.....', '....wcc....', '...wwccb...', '..wwcccbb..', '.wwwcccbbb.', 'wwwccccbbbb', 'ccccccbbbbd', '.ccccccbbd.', '..ccccbbd..', '...cccbd...', '....cbd....', '.....d.....'];
/** What an enemy left behind: more XP is a bigger gem in another color. */
const GEMS: Record<(typeof GEM_KINDS)[number], { rows: string[]; ink: Record<string, string> }> = {
  normal: { rows: GEM, ink: { w: '#e8ffff', c: '#5fe0f0', b: '#2aa7d8', d: '#1c6fb0' } },
  elite: { rows: BIG_GEM, ink: { w: '#dcffd8', c: '#3fd267', b: '#169a4c', d: '#0c6a3c' } },
  miniboss: { rows: HUGE_GEM, ink: { w: '#ffd9cf', c: '#f5483f', b: '#c01f35', d: '#7d1230' } },
};

export const gem = (kind: (typeof GEM_KINDS)[number]) => {
  const { rows, ink } = GEMS[kind];
  const half = rows.length / 2;
  const wide = rows[0]!.length / 2;
  return stamp(`gem${kind}`, Math.ceil(half), Math.ceil(half), (x, y) => ink[rows[Math.floor(y + half)]?.[Math.floor(x + wide)] ?? ''] ?? null, true);
};

const POWER_ART: Record<string, string[]> = {
  freeze: ['...w...', '.w.w.w.', '..www..', 'wwwwwww', '..www..', '.w.w.w.', '...w...'],
  magnet: ['.......', 'rr...rr', 'rr...rr', 'rr...rr', 'rrr.rrr', '.rrrrr.', '..rrr..'].map((row, i) => (i < 2 ? row.replaceAll('r', 'w') : row)),
  clear: ['...y...', '...y...', '..yyy..', 'yyywyyy', '..yyy..', '...y...', '...y...'],
};
const POWER_INK: Record<string, string> = { w: '#ffffff', r: '#e2574c', o: '#f08a3c', y: '#ffd05a' };

/** Dropped power: its sign inside a colored bubble. */
export const bubble = (id: string, color: string) =>
  stamp(`power${id}`, 10, 10, (x, y) => {
    const cell = POWER_ART[id]?.[Math.floor(y + 3.5)]?.[Math.floor(x + 3.5)];
    if (cell && cell !== '.') return POWER_INK[cell]!;
    const d = Math.hypot(x, y);
    return d > 9.5 ? null : d > 7.5 ? color : '#2f3d5c';
  }, true);

/** Lightning between two points, in steps of whole pixels. */
export function zigzag(painter: Painter, x1: number, y1: number, x2: number, y2: number, seed: number, width: number, colors: readonly [string, string] = ['#f2b632', '#fff4c4'], outlined = true): void {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const bends = Math.max(2, Math.round(length / 18));
  const points: [number, number][] = [];
  for (let i = 0; i <= bends; i++) {
    const t = i / bends;
    const side = i === 0 || i === bends ? 0 : (Math.sin(seed * 12.9 + i * 78.2) * 0.5) * Math.min(16, length * 0.3);
    points.push([x1 + (x2 - x1) * t - ((y2 - y1) / (length || 1)) * side, y1 + (y2 - y1) * t + ((x2 - x1) / (length || 1)) * side]);
  }
  for (const [color, extra] of [[INK, 4], [colors[0], 2], [colors[1], 0]] as const) {
    if (!outlined && color === INK) continue;
    const size = width + extra;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)));
      for (let s = 0; s <= steps; s++) {
        painter.rect(Math.round(ax + ((bx - ax) * s) / (steps || 1) - size / 2), Math.round(ay + ((by - ay) * s) / (steps || 1) - size / 2), size, size, color);
      }
    }
  }
}
