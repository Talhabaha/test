import type { Frame, Sprites, Variant } from './sprites.ts';

export const INK = '#262036';
/** Fill made of the repeating paving picture instead of one color. */
export const PAVING = 'paving';

/** A picture made by shapes.ts, one packed color per pixel. */
export interface Shape {
  width: number;
  height: number;
  pixels: Uint32Array;
}

/** Everything the game draws with. All positions and sizes are in picture pixels of the world. */
export interface Painter {
  /** Starts a picture whose top left corner shows the point left, top. */
  begin(zoom: number, left: number, top: number): void;
  end(): void;
  /** Draws with the ground point of the frame at x, y. */
  sprite(f: Frame, x: number, y: number, variant?: Variant, alpha?: number): void;
  /** A picture from shapes.ts, with its middle at x, y. */
  picture(shape: Shape, x: number, y: number): void;
  rect(x: number, y: number, w: number, h: number, fill: string): void;
  /** Four corners in order; two may be the same for a triangle. */
  quad(corners: Corners, fill: string): void;
  disc(x: number, y: number, r: number, fill: string): void;
  /** Circle line; share below 1 leaves it open, starting at the top. */
  ring(x: number, y: number, r: number, width: number, color: string, share?: number): void;
  /** White outlined text, centered on x. */
  text(value: string, x: number, y: number, size: number, alpha?: number): void;
}

export type Corners = readonly [number, number, number, number, number, number, number, number];

const words = new Map<string, number>();
/** #rrggbb or #rrggbbaa as the four bytes of one pixel, in the order that pictures and vertex data keep them. */
export function packed(color: string): number {
  let word = words.get(color);
  if (word === undefined) {
    const byte = (at: number) => (at < color.length ? parseInt(color.slice(at, at + 2), 16) : 255);
    word = (byte(1) | (byte(3) << 8) | (byte(5) << 16) | (byte(7) << 24)) >>> 0;
    words.set(color, word);
  }
  return word;
}

export const fontOf = (pixels: number) => `600 ${pixels}px system-ui, sans-serif`;

export function writeText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, pixels: number): void {
  ctx.font = fontOf(pixels);
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = pixels * 0.25;
  ctx.strokeStyle = INK;
  ctx.fillStyle = '#ffffff';
  ctx.strokeText(value, x, y);
  ctx.fillText(value, x, y);
}

/** For browsers without WebGL 2. Much slower on phones. */
export class CanvasPainter implements Painter {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprites: Sprites;
  private readonly pattern: CanvasPattern;
  private readonly made = new WeakMap<Shape, HTMLCanvasElement>();
  private zoom = 1;

  constructor(ctx: CanvasRenderingContext2D, sprites: Sprites) {
    this.ctx = ctx;
    this.sprites = sprites;
    this.pattern = ctx.createPattern(sprites.ground, 'repeat')!;
  }

  begin(zoom: number, left: number, top: number): void {
    this.zoom = zoom;
    this.ctx.setTransform(zoom, 0, 0, zoom, -left * zoom, -top * zoom);
    this.ctx.imageSmoothingEnabled = false;
  }

  end(): void {}

  sprite(f: Frame, x: number, y: number, variant: Variant = 'normal', alpha = 1): void {
    this.ctx.globalAlpha = alpha;
    this.ctx.drawImage(this.sprites.source(f, variant), f.x, f.y, f.w, f.h, x - f.ax, y - f.ay, f.w, f.h);
    this.ctx.globalAlpha = 1;
  }

  picture(shape: Shape, x: number, y: number): void {
    let canvas = this.made.get(shape);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = shape.width;
      canvas.height = shape.height;
      const image = new ImageData(new Uint8ClampedArray(shape.pixels.buffer as ArrayBuffer), shape.width, shape.height);
      canvas.getContext('2d')!.putImageData(image, 0, 0);
      this.made.set(shape, canvas);
    }
    this.ctx.drawImage(canvas, x - shape.width / 2, y - shape.height / 2);
  }

  private fill(fill: string): void {
    this.ctx.fillStyle = fill === PAVING ? this.pattern : fill;
  }

  rect(x: number, y: number, w: number, h: number, fill: string): void {
    this.fill(fill);
    this.ctx.fillRect(x, y, w, h);
  }

  quad(c: Corners, fill: string): void {
    this.fill(fill);
    this.ctx.beginPath();
    for (let i = 0; i < 8; i += 2) this.ctx.lineTo(c[i]!, c[i + 1]!);
    this.ctx.fill();
  }

  disc(x: number, y: number, r: number, fill: string): void {
    this.fill(fill);
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, 0, Math.PI * 2);
    this.ctx.fill();
  }

  ring(x: number, y: number, r: number, width: number, color: string, share = 1): void {
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + share * Math.PI * 2);
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = width;
    this.ctx.stroke();
  }

  text(value: string, x: number, y: number, size: number, alpha = 1): void {
    const { ctx, zoom } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(1 / zoom, 1 / zoom); // tiny font sizes in picture pixels render badly
    writeText(ctx, value, 0, 0, Math.round(size * zoom));
    ctx.restore();
  }
}
