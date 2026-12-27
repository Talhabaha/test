import type { WeaponId } from '../shared/config.ts';
import type { Shape } from './art/painter.ts';
import * as shapes from './art/shapes.ts';
import { drawFrame, frame, pictureElement } from './art/sprites.ts';

/** Small pixel pictures of the HUD. Drawn once, when the page opens or a slot changes; nothing here runs per frame. */
const COLORS: Record<string, string> = {
  k: '#262036', w: '#fffaf0', g: '#c9bfae', r: '#d9483b', R: '#a5303a', b: '#a8703c', B: '#7a4a2c', l: '#cf9a5b', L: '#e8c188',
  y: '#ffd23f', o: '#f2a832', c: '#7fe7ff', s: '#3b4a63', S: '#5d7391', n: '#4b3550', N: '#5f4562', t: '#58a9bd', T: '#3f8ba0',
};

const BOAT = [
  '......k........', '.....kwk.......', '....krkwk......', '...krrkwwk.....', '..krrrkwwwk....', '.krrrrkwwwwk...', '.krrrrkwwwwwk..',
  '.kkkkkkkkkkkk..', 'kkkkkkkkkkkkkkk', 'kllllllllllllbk', '.kbbbbbbbbbbbk.', '..kBBBBBBBBBk..', '...kkkkkkkkk...',
];
const LIGHTHOUSE = [
  '....kkkk....', '...krrrrk...', '..krrrrrRk..', '..kkkkkkkk..', '..kyywyyok..', '..kywwyyok..', '.kkkkkkkkkk.', '.kSSSSSSssk.',
  '..kwwwwwgk..', '..kwwwwwgk..', '..krrrrrRk..', '..krrrrrRk..', '..kwwwwwgk..', '..kwwwwwgk..', '..krrrrrRk..', '.krrrrrrRRk.',
  '.kwwwwwwggk.', '.kkkkkkkkkk.',
];
const CRAB = [
  '.kk...............kk.', 'krrk.............krrk', 'krkrk..kk...kk..krkrk', 'krrrk.kwwk.kwwk.krrrk', '.krrk.kwkk.kkwk.krrk.', '..krk..kk...kk..krk..',
  '..krrkkkkkkkkkkkrrk..', '...kkrrrrrrrrrrrkk...', '....krrorrrrrorrk....', '....krrrkkkkkrrrk....', '...kkRRRRRRRRRRRkk...', '..kRkkkkkkkkkkkkkRk..',
  '..kk..kk.....kk..kk..',
];
const BUOY = ['..kkkk..', '..kwwk..', '.kyyyok.', '.kyyyok.', 'kwwwwwgk', 'kyyyyyok', 'kyyyyyok', '.kkkkkk.'];
const BOLT = ['...kkkk.', '..kcwck.', '..kcck..', '.kcwkkk.', '.kcwwck.', '..kkwck.', '...kck..', '..kckk..', '..kk....'];

function canvasOf(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  return canvas;
}

function plot(ctx: CanvasRenderingContext2D, rows: readonly string[], left = 0, top = 0): void {
  rows.forEach((row, y) => [...row].forEach((key, x) => {
    if (key === '.') return;
    ctx.fillStyle = COLORS[key]!;
    ctx.fillRect(left + x, top + y, 1, 1);
  }));
}

const drawing = (rows: readonly string[]) => canvasOf(rows[0]!.length, rows.length, (ctx) => plot(ctx, rows));

function plotShape(ctx: CanvasRenderingContext2D, shape: Shape, left: number, top: number): void {
  const bytes = new Uint8ClampedArray(shape.pixels.length * 4);
  bytes.set(new Uint8Array(shape.pixels.buffer, shape.pixels.byteOffset, bytes.length));
  ctx.putImageData(new ImageData(bytes, shape.width, shape.height), left, top);
}

/** A plank panel for border-image: 4 pixels of frame, cut into nine. */
const plank = (rim: string, light: string, body: string, line: string) => canvasOf(16, 16, (ctx) => {
  const box = (color: string, inset: number) => {
    ctx.fillStyle = COLORS[color]!;
    ctx.fillRect(inset, inset, 16 - 2 * inset, 16 - 2 * inset);
  };
  box('k', 0);
  box(rim, 1);
  ctx.fillStyle = COLORS[light]!;
  ctx.fillRect(1, 1, 14, 1);
  box('k', 3);
  box(body, 4);
  ctx.fillStyle = COLORS[line]!;
  ctx.fillRect(4, 11, 8, 1);
  for (const [x, y] of [[0, 0], [15, 0], [0, 15], [15, 15]] as const) ctx.clearRect(x, y, 1, 1);
});

/** Repeating water: a crest on top and short glints below. */
const sea = (crest: string, body: string, glint: string, deep: string) => canvasOf(32, 18, (ctx) => {
  ctx.fillStyle = body;
  ctx.fillRect(0, 0, 32, 18);
  ctx.fillStyle = deep;
  ctx.fillRect(0, 14, 32, 4);
  ctx.fillStyle = crest;
  for (let x = 0; x < 32; x++) ctx.fillRect(x, x % 16 < 5 ? 0 : 1, 1, x % 16 === 5 || x % 16 === 15 ? 2 : 1);
  ctx.fillStyle = glint;
  for (const [x, y, w] of [[3, 6, 5], [19, 5, 4], [11, 10, 6], [26, 9, 4], [5, 13, 4], [20, 13, 5]] as const) ctx.fillRect(x, y, w, 1);
});

const url = (canvas: HTMLCanvasElement) => `url(${canvas.toDataURL()})`;

/** Hands the pictures to style.css and keeps one HUD pixel a whole number of screen pixels. */
export function prepareHud(): void {
  const { style } = document.documentElement;
  const pictures = {
    sign: plank('b', 'l', 'B', 'k'),
    crate: plank('b', 'l', 'L', 'l'),
    empty: plank('n', 'N', 'n', 'n'),
    gold: plank('o', 'y', 't', 'T'),
    picked: plank('o', 'y', 'L', 'l'),
    'sea-near': sea('#d9f3f0', '#5fb6c4', '#8fd3da', '#4a9db0'),
    'sea-far': sea('#53809a', '#2f5876', '#3f6d8a', '#274b67'),
    'sea-red': sea('#ffb199', '#d9483b', '#ee7560', '#b8353a'),
    'sea-safe': sea('#ffffff', '#9cc7dc', '#c9e5ef', '#7fb0c9'),
  };
  for (const [name, canvas] of Object.entries(pictures)) style.setProperty(`--${name}`, url(canvas));

  const fit = () => {
    const dpr = devicePixelRatio || 1;
    // Relative to the world's pixels, of which 324 fit on the screen's short side.
    const pixel = Math.max(1, Math.round((Math.min(innerWidth, innerHeight) / 324) * 0.7 * dpr));
    style.setProperty('--u', `${pixel / dpr}px`);
    style.setProperty('--fine', `${Math.ceil(pixel / 2) / dpr}px`);
    // The weapon panel: half a HUD pixel, but on phones not so small that the pictures get lost.
    const slot = Math.max(0.6, pixel / 2 / dpr);
    const whole = Number.isInteger(slot * dpr);
    style.setProperty('--w', `${slot}px`);
    style.setProperty('--i', `${whole ? slot : slot * 0.85}px`);
    style.setProperty('--slots', whole ? 'pixelated' : 'auto'); // uneven pixels look worse than soft ones
  };
  fit();
  addEventListener('resize', fit);
  document.getElementById('boat')!.append(drawing(BOAT));
  document.getElementById('crab')!.append(drawing(CRAB));
  document.getElementById('harbor')!.append(drawing(LIGHTHOUSE));
  document.getElementById('half')!.append(drawing(BUOY));
  document.getElementById('coin')!.append(pictureElement('coin'));
}

const ICON = 32;
const WEAPON_FRAMES: Record<string, string | undefined> = {
  oil: 'bottle/12', spark: 'flare/14', chain: 'anchor/4', knife: 'dagger/14', axe: 'oar/14', inferno: 'keg/12', stormwhip: 'stormhookIcon', kurcer: 'kurcerIcon', pelican: 'pelicanIcon', stork: 'storkIcon',
};

export const weaponIcon = (id: WeaponId): HTMLCanvasElement => canvasOf(ICON, ICON, (ctx) => {
  const name = WEAPON_FRAMES[id];
  if (id === 'orbit' || id === 'goldrings') {
    const ring = id === 'orbit' ? shapes.buoy(11, 1) : shapes.lifebuoy(12, 1);
    plotShape(ctx, ring, (ICON - ring.width) / 2, (ICON - ring.height) / 2);
  } else if ((id as string) === 'net') {
    const net = shapes.net(13);
    plotShape(ctx, net, (ICON - net.width) / 2, (ICON - net.height) / 2);
  } else if (id === 'aura') {
    ctx.fillStyle = '#9ff0dc';
    for (let x = 0; x < 11; x++) {
      const half = 1 + Math.floor(x / 2.6);
      ctx.fillRect(10 - x, 11 - half, 1, half * 2);
      ctx.fillRect(21 + x, 11 - half, 1, half * 2);
    }
    plot(ctx, LIGHTHOUSE, 10, 7);
  } else if (id === 'lightning') {
    plot(ctx, BOLT, 8, 19);
    plot(ctx, BOLT, 17, 18);
    const shape = shapes.cloud(false);
    const cloud = canvasOf(shape.width, shape.height, (c) => plotShape(c, shape, 0, 0));
    ctx.drawImage(cloud, (ICON - shape.width) / 2, 0); // a little wider than the slot, which cuts it off
  }
  if (!name) return;
  const f = frame(name);
  void drawFrame(ctx, name, Math.round((ICON - f.w) / 2), Math.round((ICON - f.h) / 2));
});

/** Head and shoulders of a character in their player color. */
export function portrait(character: string, color: number): HTMLCanvasElement {
  const name = `${character}${color}/0/1`;
  const { ax } = frame(name);
  const size = 24;
  return canvasOf(size, size, (ctx) => void drawFrame(ctx, name, size / 2 - ax, 1));
}
