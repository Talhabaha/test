import actorsUrl from './actors.png';
import frameTable from './frames.json';
import groundUrl from './ground.png';
import townUrl from './town.png';

/** Pixels of every picture per world unit. */
export const PPU = 16;
export type Variant = 'normal' | 'hit' | 'frozen' | 'wet' | 'poison';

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
/** Color laid over a figure; its last two digits say how strongly. */
const TINTS = { hit: '#fffdf8f0', frozen: '#7fdcff8c', wet: '#2f7fd058', poison: '#6fe02a80' } as const;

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

let actorsImage: Promise<HTMLImageElement> | null = null;
const loadActors = () => (actorsImage ??= load(actorsUrl));

/** A picture of the game for the page around it. Stays empty until the pictures are loaded. */
export function pictureElement(name: string): HTMLCanvasElement {
  const f = frame(name);
  const canvas = document.createElement('canvas');
  canvas.className = 'picture';
  canvas.width = f.w;
  canvas.height = f.h;
  loadActors().then((image) => canvas.getContext('2d')!.drawImage(image, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h), () => {});
  return canvas;
}

/** Copies a picture of the actors onto another canvas once they are loaded. */
export function drawFrame(ctx: CanvasRenderingContext2D, name: string, x: number, y: number): Promise<void> {
  const f = frame(name);
  return loadActors().then((image) => ctx.drawImage(image, f.x, f.y, f.w, f.h, x, y, f.w, f.h), () => {});
}

function load(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

function tinted(image: HTMLImageElement, color: string): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = image.width;
  copy.height = image.height;
  const ctx = copy.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, copy.width, copy.height);
  return copy;
}

export class Sprites {
  readonly tints = TINTS;
  private readonly made = new Map<Variant, HTMLCanvasElement>();

  private constructor(readonly ground: HTMLImageElement, readonly town: HTMLImageElement, readonly actors: HTMLImageElement) {}

  static async load(): Promise<Sprites> {
    const [actors, town, ground] = await Promise.all([loadActors(), load(townUrl), load(groundUrl)]);
    return new Sprites(ground, town, actors);
  }

  /** The atlas to copy a frame from, for painters that cannot tint. */
  source(f: Frame, variant: Variant): CanvasImageSource {
    if (f.atlas === 'town') return this.town;
    if (variant === 'normal') return this.actors;
    let copy = this.made.get(variant);
    if (!copy) this.made.set(variant, (copy = tinted(this.actors, TINTS[variant])));
    return copy;
  }
}
