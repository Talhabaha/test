/** Hard-edged pixel pictures whose size depends on the game: pools, rings, slashes. Drawn once per size, then reused. */
export type Paint = string | null;

const INK = '#262036';
const MAX_KEPT = 300;
const kept = new Map<string, HTMLCanvasElement>();

const parsed = new Map<string, number[]>();
/** Bytes of #rrggbb or #rrggbbaa. */
function bytesOf(color: string): number[] {
  let bytes = parsed.get(color);
  if (!bytes) {
    bytes = [1, 3, 5, 7].map((k) => (k < color.length ? parseInt(color.slice(k, k + 2), 16) : 255));
    parsed.set(color, bytes);
  }
  return bytes;
}

/** Asks for the color of every pixel; the middle of the picture is 0, 0. */
function stamp(key: string, halfWidth: number, halfHeight: number, paint: (x: number, y: number) => Paint, outline = false): HTMLCanvasElement {
  const old = kept.get(key);
  if (old) return old;
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
  const hw = Math.ceil(halfWidth) + 1;
  const hh = Math.ceil(halfHeight) + 1;
  const canvas = document.createElement('canvas');
  canvas.width = hw * 2;
  canvas.height = hh * 2;
  const { width, height } = canvas;
  const colors = new Array<Paint>(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) colors[y * width + x] = paint(x - hw + 0.5, y - hh + 0.5);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  colors.forEach((own, i) => {
    // The outermost pixels stay empty, so neighbors never wrap around to the next row.
    const color = own ?? (outline && (colors[i - 1] ?? colors[i + 1] ?? colors[i - width] ?? colors[i + width]) ? INK : null);
    if (color) image.data.set(bytesOf(color), i * 4);
  });
  ctx.putImageData(image, 0, 0);
  kept.set(key, canvas);
  return canvas;
}

export function place(ctx: CanvasRenderingContext2D, picture: HTMLCanvasElement, x: number, y: number): void {
  ctx.drawImage(picture, x - picture.width / 2, y - picture.height / 2);
}

export const shadow = (r: number) =>
  stamp(`shadow${Math.round(r)}`, r, r * 0.5, (x, y) => (Math.hypot(x, y * 2) <= r ? '#4a3f5855' : null));

export const footRing = (r: number, color: string) =>
  stamp(`foot${Math.round(r)}${color}`, r, r * 0.6, (x, y) => {
    const d = Math.hypot(x, y / 0.6);
    return d > r || d < r - 3.2 ? null : d < r - 1.6 ? '#fffaf0' : color;
  });

export const pool = (r: number) =>
  stamp(`pool${Math.round(r / 2)}`, r, r, (x, y) => {
    const d = Math.hypot(x, y) / (r * (0.95 + 0.05 * Math.sin(Math.atan2(y, x) * 5 + r)));
    if (d > 1) return null;
    const gleam = Math.abs(x + r * 0.35) < r * 0.22 && Math.abs(y + r * 0.45) < 1.5;
    return d > 1 - 1.5 / r ? INK : gleam ? '#b3a6ee' : d > 0.84 ? '#4a3f8cdd' : '#352c66dd';
  });

export const embers = (r: number) =>
  stamp(`embers${Math.round(r / 2)}`, r, r, (x, y) => {
    const d = Math.hypot(x, y) / r;
    return d > 1 ? null : d > 0.93 ? '#d9483a' : d > 0.72 ? '#f08a3ccc' : '#ffc258bb';
  });

/** Gold ring with gaps that move with the step, over a faint glow. */
export const aura = (r: number, step: number) =>
  stamp(`aura${Math.round(r)}/${step}`, r, r, (x, y) => {
    const d = Math.hypot(x, y);
    if (d > r) return null;
    const dash = (Math.atan2(y, x) / (Math.PI * 2)) * 16 + step / 4;
    return d > r - 2 ? (dash - Math.floor(dash) < 0.7 ? '#e39a1c' : null) : d > r - 3 ? '#fff4c4aa' : '#ffd05a30';
  });

export const orb = (r: number, body: string, shade: string) =>
  stamp(`orb${Math.round(r * 2)}${body}`, r, r, (x, y) => {
    const d = Math.hypot(x, y);
    return d > r ? null : Math.hypot(x + r * 0.3, y + r * 0.35) < r * 0.36 ? '#fff8e4' : x + y > r * 0.55 ? shade : body;
  }, true);

export const hoop = (r: number) =>
  stamp(`hoop${Math.round(r)}`, r, r, (x, y) => {
    const d = Math.hypot(x, y);
    return d > r || d < r - 4 ? null : x + y < -r * 0.5 ? '#fff0b0' : x + y > r * 0.6 ? '#c07f1e' : '#f2b632';
  }, true);

/** Crescent of a swing; thins out over its steps 0, 1, 2. */
export const slash = (r: number, turn: number, turns: number, half: number, step: number) =>
  stamp(`slash${Math.round(r / 2)}/${turn}/${step}`, r, r, (x, y) => {
    const d = Math.sqrt(x * x + y * y) / r;
    if (d > 1 || d < 0.64) return null; // most of the picture is empty
    const angle = Math.atan2(y, x) - (turn / turns) * Math.PI * 2;
    const u = Math.atan2(Math.sin(angle), Math.cos(angle)) / half;
    if (Math.abs(u) >= 1) return null;
    const depth = (1 - u * u) * [0.36, 0.26, 0.12][step]!;
    const inside = (1 - d) / depth;
    return inside > 1 ? null : inside < 0.3 ? '#fffaf0' : inside < 0.62 ? '#a9d2f2' : '#4a8fd0';
  }, true);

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

const FLAME = [
  '......r.......', '......rr......', '.....rrr...r..', '..r..rorr.rr..', '..rr.roorrrr..', '..rrrroorror..', '.rroroooooorr.',
  '.rooooyyoooor.', 'rroooyyyyooorr', 'rooyyyyyyyyoor', 'rooyywwwwyyoor', '.rooywwwwyoor.', '..rrooyyoorr..',
];
const FLAME_COLORS: Record<string, string> = { r: '#d9483a', o: '#f08a3c', y: '#ffd05a', w: '#fff4c4' };

/** Four pictures of one flame: mirrored and cut lower at the top, so it flickers. The base is at the picture's middle. */
export const flame = (step: number) =>
  stamp(`flame${step}`, 7, 13, (x, y) => {
    const row = Math.floor(y + 13);
    const column = Math.floor(step % 2 ? 7 - x : x + 7);
    const cell = row < (step > 1 ? 2 : 0) ? undefined : FLAME[row]?.[column];
    return (cell && FLAME_COLORS[cell]) ?? null;
  });

const GEM = ['...w...', '..wcc..', '.wcccb.', 'wcccbbd', 'ccccbbd', '.ccbbd.', '..cbd..', '...d...'];
const GEM_COLORS: Record<string, string> = { w: '#e8ffff', c: '#5fe0f0', b: '#2aa7d8', d: '#1c6fb0' };

export const gem = () =>
  stamp('gem', 4, 4, (x, y) => GEM_COLORS[GEM[Math.floor(y + 4)]?.[Math.floor(x + 3.5)] ?? ''] ?? null, true);

const POWER_ART: Record<string, string[]> = {
  freeze: ['...w...', '.w.w.w.', '..www..', 'wwwwwww', '..www..', '.w.w.w.', '...w...'],
  magnet: ['.......', 'rr...rr', 'rr...rr', 'rr...rr', 'rrr.rrr', '.rrrrr.', '..rrr..'].map((row, i) => (i < 2 ? row.replaceAll('r', 'w') : row)),
  clear: ['...y...', '...y...', '..yyy..', 'yyywyyy', '..yyy..', '...y...', '...y...'],
  flame: ['...r...', '..rr...', '..rrr..', '.rroorr', 'rrooorr', 'rroyorr', '.royyr.'],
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
export function zigzag(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, seed: number, width: number): void {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const bends = Math.max(2, Math.round(length / 18));
  const points: [number, number][] = [];
  for (let i = 0; i <= bends; i++) {
    const t = i / bends;
    const side = i === 0 || i === bends ? 0 : (Math.sin(seed * 12.9 + i * 78.2) * 0.5) * Math.min(16, length * 0.3);
    points.push([x1 + (x2 - x1) * t - ((y2 - y1) / (length || 1)) * side, y1 + (y2 - y1) * t + ((x2 - x1) / (length || 1)) * side]);
  }
  for (const [color, extra] of [[INK, 4], ['#f2b632', 2], ['#fff4c4', 0]] as const) {
    ctx.fillStyle = color;
    const size = width + extra;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)));
      for (let s = 0; s <= steps; s++) {
        ctx.fillRect(Math.round(ax + ((bx - ax) * s) / (steps || 1) - size / 2), Math.round(ay + ((by - ay) * s) / (steps || 1) - size / 2), size, size);
      }
    }
  }
}
