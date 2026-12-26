import actorsUrl from './actors.png';
import frameTable from './frames.json';
import groundUrl from './ground.png';
import townUrl from './town.png';

/** Pixels of every picture per world unit. */
export const PPU = 16;
export type Variant = 'normal' | 'hit' | 'frozen';

/** One picture in an atlas; ax, ay is the point inside it that stands on the ground. */
export interface Frame {
  atlas: 'actors' | 'town';
  x: number;
  y: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
}

export const FACINGS = 8;
const TINTS = { hit: ['#fffaf0', 0.85], frozen: ['#7fdcff', 0.55] } as const;

const frames = new Map<string, Frame>();
for (const atlas of ['actors', 'town'] as const) {
  for (const [name, v] of Object.entries(frameTable[atlas] as Record<string, number[]>)) {
    const [x, y, w, h, ax, ay] = v as [number, number, number, number, number, number];
    frames.set(name, { atlas, x, y, w, h, ax, ay });
  }
}

export function frame(name: string): Frame {
  const found = frames.get(name);
  if (!found) throw new Error(`No picture called ${name}`);
  return found;
}

const series = new Map<string, Frame[]>();
/** Pictures name/0, name/1, ... in order. */
export function turns(name: string): Frame[] {
  let list = series.get(name);
  if (!list) {
    list = [];
    for (let i = 0; frames.has(`${name}/${i}`); i++) list.push(frame(`${name}/${i}`));
    series.set(name, list);
  }
  return list;
}

/** Walking picture for a facing (0 = towards the viewer, counter-clockwise) and step. */
export function walking(name: string, facing: number, step: number): Frame {
  return turns(`${name}/${facing}`)[step]!;
}

export const facingOf = (angle: number): number =>
  ((Math.round((Math.PI / 2 - angle) / (Math.PI / 4)) % FACINGS) + FACINGS) % FACINGS;

/** Index of the picture closest to an angle, for things drawn in a full turn of n steps. */
export const turnOf = (angle: number, n: number): number => ((Math.round((angle / (Math.PI * 2)) * n) % n) + n) % n;

function load(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

function tinted(image: HTMLImageElement, [color, alpha]: readonly [string, number]): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = image.width;
  copy.height = image.height;
  const ctx = copy.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, copy.width, copy.height);
  return copy;
}

export class Sprites {
  private constructor(
    readonly ground: HTMLImageElement,
    private readonly town: HTMLImageElement,
    private readonly actors: Record<Variant, CanvasImageSource>,
  ) {}

  static async load(): Promise<Sprites> {
    const [actors, town, ground] = await Promise.all([load(actorsUrl), load(townUrl), load(groundUrl)]);
    return new Sprites(ground, town, { normal: actors, hit: tinted(actors, TINTS.hit), frozen: tinted(actors, TINTS.frozen) });
  }

  /** Draws with the ground point at x, y, in picture pixels. */
  draw(ctx: CanvasRenderingContext2D, f: Frame, x: number, y: number, variant: Variant = 'normal'): void {
    ctx.drawImage(f.atlas === 'town' ? this.town : this.actors[variant], f.x, f.y, f.w, f.h, x - f.ax, y - f.ay, f.w, f.h);
  }
}
