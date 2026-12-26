import {
  BOSS, CHESTS, ENEMIES, ENEMY_KINDS, PLAYER, POWERS, POWER_IDS, viewSize, WEAPONS, type EnemyKind, type PowerId,
} from '../shared/config.ts';
import {
  CHEST_STRIDE, COIN_STRIDE, COORD_SCALE, ENEMY_FROZEN_FLAG, ENEMY_HIT_FLAG, ENEMY_STRIDE, FLAME_STRIDE, GEM_STRIDE,
  MINIBOSS_STRIDE, PACK_STRIDE, PLAYER_STRIDE, POWER_STRIDE, SHOT_LOOKS, SHOT_STRIDE, ZONE_STRIDE, type Snapshot, type TeamMessage,
} from '../shared/protocol.ts';
import { townHash } from '../shared/town.ts';
import { buildScenery, drawGround, type Rect, type Standing } from './art/scenery.ts';
import * as shapes from './art/shapes.ts';
import { facingOf, frame, PPU, Sprites, turnOf, turns, walking, type Frame, type Variant } from './art/sprites.ts';

export const PLAYER_COLORS = ['#4aa8ff', '#ffb02e', '#5fd38a', '#e57be8', '#ff7a5c', '#c9d14a'];
const POWER_COLORS: Record<PowerId, string> = { freeze: '#7fdcff', magnet: '#ff6b8b', clear: '#fff3b0', flame: '#ff8a3a' };
const INK = '#262036';
const EFFECT_SECONDS = 0.22;
const BURST_SECONDS = 0.5;
/** Canvas pixels per picture pixel. The browser enlarges the canvas to the screen, so less is only a little coarser. */
export const MAX_ZOOM = 4;
const STEPS = [0, 1, 2, 1]; // walking pictures: left foot, standing, right foot, standing
const STEP_MS = 120;
const TURNS = 16; // directions a slash is drawn in

interface Point {
  x: number;
  y: number;
}

interface LiveEffect {
  effect: Snapshot['effects'][number];
  age: number;
}

/** Smoothed movement, so that figures pushed around in a crowd do not flicker between directions. */
interface Heading {
  vx: number;
  vy: number;
  facing: number;
}

/** This device's own character, moved here without waiting for the server. angle is null while it stands. */
export interface Self extends Point {
  index: number;
  angle: number | null;
}

/** A figure waiting to be drawn, in picture pixels. */
interface Figure {
  frame: Frame;
  x: number;
  y: number;
  line: number;
  variant: Variant;
  alpha: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Teleports (relocation, boss start) must not be drawn as a slide. */
const blend = (a: number | undefined, b: number, t: number) =>
  a === undefined || Math.abs(b - a) > 3 * COORD_SCALE ? b / COORD_SCALE : lerp(a, b, t) / COORD_SCALE;

function indexById(list: number[], stride: number): Map<number, number> {
  const map = new Map<number, number>();
  for (let i = 0; i < list.length; i += stride) map.set(list[i]!, i);
  return map;
}

/** Draws the world as pixel art: the pictures come from art/, one world unit is PPU picture pixels. */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly canvas: HTMLCanvasElement;
  private sprites: Sprites | null = null;
  private pattern: CanvasPattern | null = null;
  private readonly scenery: Standing[] = buildScenery();
  private readonly fades = new Map<Standing, number>();
  private effects: LiveEffect[] = [];
  private headings = new Map<string, Heading>();
  private seen = new Map<string, Heading>();
  private figures: Figure[] = [];
  /** Whoever the camera follows; must stay visible in a crowd. */
  private watched: Figure | null = null;
  private view = viewSize(false);
  private camera: Point = { x: 0, y: 0 };
  /** Upper limit for the zoom; drawing cost grows with its square. */
  maxZoom = MAX_ZOOM;
  zoom = MAX_ZOOM;
  private see: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
  private self: Self | null = null;
  /** How far the own character is ahead of its received position; what circles it has to move along. */
  private ahead: Point = { x: 0, y: 0 };
  private now = 0;
  private dt = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    Sprites.load().then(
      (sprites) => {
        this.sprites = sprites;
        this.pattern = this.ctx.createPattern(sprites.ground, 'repeat');
      },
      (error: unknown) => console.error('Pictures could not be loaded', error),
    );
  }

  addEffects(effects: Snapshot['effects']): void {
    for (const effect of effects) this.effects.push({ effect, age: 0 });
  }

  draw(from: Snapshot, to: Snapshot, t: number, team: TeamMessage, dt: number, self: Self | null = null): void {
    const { ctx, canvas } = this;
    this.view = viewSize(innerHeight > innerWidth);
    const dpr = Math.min(2, devicePixelRatio || 1); // sharper than that only costs phones frame rate
    // Never show more than the server sends, whatever the window shape.
    const unit = Math.max(innerWidth / (this.view.halfWidth * 2), innerHeight / (this.view.halfHeight * 2));
    // Whole zoom steps keep every picture pixel the same size; the browser then fits the canvas to the window.
    const zoom = (this.zoom = Math.max(1, Math.min(this.maxZoom, Math.ceil((unit * dpr) / PPU - 0.05))));
    const scale = zoom * PPU;
    const width = Math.round((innerWidth / unit) * scale);
    const height = Math.round((innerHeight / unit) * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      // Enlarged pixels stay crisp; a canvas close to the screen's own size is fitted smoothly.
      canvas.style.imageRendering = width < innerWidth * (devicePixelRatio || 1) * 0.75 ? 'pixelated' : 'auto';
    }
    if (!this.sprites || !this.pattern) return;
    this.now = performance.now();
    this.dt = dt;

    const received = (i: number): Point => {
      const o = i * PLAYER_STRIDE;
      return { x: blend(from.players[o], to.players[o]!, t), y: blend(from.players[o + 1], to.players[o + 1]!, t) };
    };
    const playerAt = (i: number): Point => (i === self?.index ? self : received(i));
    this.self = self;
    if (self) {
      const at = received(self.index);
      this.ahead = { x: self.x - at.x, y: self.y - at.y };
    }
    const camera = (this.camera = to.view >= 0 ? playerAt(to.view) : { x: 0, y: 0 });
    const left = Math.round(camera.x * scale - width / 2) / zoom;
    const top = Math.round(camera.y * scale - height / 2) / zoom;
    this.see = { left, top, right: left + width / zoom, bottom: top + height / zoom };

    ctx.setTransform(zoom, 0, 0, zoom, -left * zoom, -top * zoom);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    drawGround(ctx, this.pattern, this.see, to.boss !== undefined, this.now);

    this.figures = [];
    this.watched = null;
    this.drawZones(from, to, t);
    this.addPickups(from, to, t);
    this.addEnemies(from, to, t);
    if (to.boss) this.addBoss(from, to, t);
    team.players.forEach((p, i) => {
      if (to.players[i * PLAYER_STRIDE] !== undefined) this.addPlayer(playerAt(i), to, i, p.character);
    });
    this.addFlames(to, playerAt);
    if (!to.boss) this.addScenery(camera);
    this.drawFigures();
    this.drawShots(from, to, t);
    this.drawEffects(dt);
    this.drawLabels(from, to, t, team, playerAt);
    this.headings = this.seen;
    this.seen = new Map();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawArrows(to, camera, scale, width, height, width / innerWidth, playerAt);
  }

  /** World units to picture pixels, on the grid of device pixels. */
  private px(v: number): number {
    return Math.round(v * PPU * this.zoom) / this.zoom;
  }

  private add(f: Frame, x: number, y: number, variant: Variant = 'normal', line = y, alpha = 1): void {
    this.figures.push({ frame: f, x: this.px(x), y: this.px(y), line, variant, alpha });
  }

  private put(picture: HTMLCanvasElement, x: number, y: number): void {
    shapes.place(this.ctx, picture, this.px(x), this.px(y));
  }

  private drawFigures(): void {
    const { ctx, see } = this;
    this.figures.sort((a, b) => a.line - b.line);
    for (const f of this.figures) {
      const left = f.x - f.frame.ax;
      const top = f.y - f.frame.ay;
      if (left > see.right || top > see.bottom || left + f.frame.w < see.left || top + f.frame.h < see.top) continue;
      ctx.globalAlpha = f.alpha;
      this.sprites!.draw(ctx, f.frame, f.x, f.y, f.variant);
    }
    if (this.watched) {
      ctx.globalAlpha = 0.45; // changes nothing where the figure is uncovered
      this.sprites!.draw(ctx, this.watched.frame, this.watched.x, this.watched.y);
    }
    ctx.globalAlpha = 1;
  }

  /** Which way something looks, from where it has been going lately. */
  private heading(key: string, dx: number, dy: number): Heading {
    const h = this.headings.get(key) ?? { vx: 0, vy: 0, facing: 0 };
    const keep = Math.exp(-this.dt * 9);
    h.vx = h.vx * keep + dx * (1 - keep);
    h.vy = h.vy * keep + dy * (1 - keep);
    if (Math.hypot(h.vx, h.vy) > 0.5) {
      const angle = Math.atan2(h.vy, h.vx);
      const current = Math.PI / 2 - h.facing * (Math.PI / 4);
      const off = Math.abs(Math.atan2(Math.sin(angle - current), Math.cos(angle - current)));
      if (off > Math.PI / 8 + 0.12) h.facing = facingOf(angle);
    }
    this.seen.set(key, h);
    return h;
  }

  private step(seed: number): number {
    return STEPS[Math.floor(this.now / STEP_MS + seed * 1.7) & 3]!;
  }

  private addScenery(player: Point): void {
    const px = player.x * PPU;
    const py = (player.y - 0.9) * PPU;
    for (const s of this.scenery) {
      const x = this.px(s.x);
      const y = this.px(s.y);
      const left = x - s.frame.ax;
      const top = y - s.frame.ay;
      if (left > this.see.right || top > this.see.bottom || left + s.frame.w < this.see.left || top + s.frame.h < this.see.top) continue;
      let alpha = 1;
      if (s.hides) {
        const covered = player.y < s.line && px > left && px < left + s.frame.w && py > top && py < top + s.frame.h;
        alpha = this.fades.get(s) ?? 1;
        alpha += Math.max(-this.dt * 5, Math.min(this.dt * 5, (covered ? 0.4 : 1) - alpha));
        this.fades.set(s, alpha);
      }
      this.figures.push({ frame: s.frame, x, y, line: s.line, variant: 'normal', alpha });
    }
  }

  /** Offset for things tied to a player. Their ids are negative and tell whose they are, see snapshot.ts. */
  private carried(id: number, idsPerPlayer: number): Point {
    const mine = id < 0 && this.self !== null && Math.floor((-id - 1) / idsPerPlayer) === this.self.index;
    return mine ? this.ahead : { x: 0, y: 0 };
  }

  private drawZones(from: Snapshot, to: Snapshot, t: number): void {
    const before = indexById(from.zones, ZONE_STRIDE);
    for (let i = 0; i < to.zones.length; i += ZONE_STRIDE) {
      const o = before.get(to.zones[i]!) ?? -1;
      const carried = this.carried(to.zones[i]!, 1);
      const x = blend(from.zones[o + 2], to.zones[i + 2]!, t) + carried.x;
      const y = blend(from.zones[o + 3], to.zones[i + 3]!, t) + carried.y;
      const radius = to.zones[i + 4]! / COORD_SCALE;
      const kind = to.zones[i + 1]!;
      if (kind === 0) this.put(shapes.pool(radius * PPU), x, y);
      else if (kind === 2) this.put(shapes.aura(radius * PPU, Math.floor(this.now / 90) % 4), x, y);
      else {
        this.put(shapes.embers(radius * PPU), x, y);
        const count = Math.round(radius * radius * 2);
        for (let k = 0; k < count; k++) {
          const angle = k * 2.4;
          const distance = radius * 0.88 * Math.sqrt((k + 0.5) / count);
          this.addFlame(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, k);
        }
      }
    }
  }

  private addFlame(x: number, y: number, seed: number): void {
    this.put(shapes.flame(Math.floor(this.now / 110 + seed * 1.3) & 3), x, y);
  }

  private addPickups(from: Snapshot, to: Snapshot, t: number): void {
    const before = indexById(from.gems, GEM_STRIDE);
    for (let i = 0; i < to.gems.length; i += GEM_STRIDE) {
      const o = before.get(to.gems[i]!) ?? -1;
      this.put(shapes.gem(), blend(from.gems[o + 1], to.gems[i + 1]!, o < 0 ? 1 : t), blend(from.gems[o + 2], to.gems[i + 2]!, o < 0 ? 1 : t));
    }
    const coin = frame('coin');
    const coinsBefore = indexById(from.coins, COIN_STRIDE);
    for (let i = 0; i < to.coins.length; i += COIN_STRIDE) {
      const o = coinsBefore.get(to.coins[i]!) ?? -1;
      this.add(coin, blend(from.coins[o + 1], to.coins[i + 1]!, o < 0 ? 1 : t), blend(from.coins[o + 2], to.coins[i + 2]!, o < 0 ? 1 : t));
    }
    for (let i = 0; i < to.chests.length; i += CHEST_STRIDE) {
      const x = to.chests[i]! / COORD_SCALE;
      const y = to.chests[i + 1]! / COORD_SCALE;
      this.put(shapes.shadow(12), x, y);
      this.add(frame(to.chests[i + 2] === 1 ? 'chestFree' : 'chest'), x, y + 0.2);
    }
    const hover = Math.sin(this.now / 260) * 0.08;
    for (let i = 0; i < to.packs.length; i += PACK_STRIDE) {
      const x = to.packs[i]! / COORD_SCALE;
      const y = to.packs[i + 1]! / COORD_SCALE;
      const large = to.packs[i + 2] === 1;
      this.put(shapes.shadow(large ? 11 : 7), x, y + 0.2);
      this.put(shapes.footRing(large ? 15 : 10, '#58b368'), x, y + 0.2);
      this.add(frame(large ? 'packLarge' : 'packSmall'), x, y + 0.2 + hover);
    }
    for (let i = 0; i < to.powers.length; i += POWER_STRIDE) {
      const x = to.powers[i]! / COORD_SCALE;
      const y = to.powers[i + 1]! / COORD_SCALE;
      const id = POWER_IDS[to.powers[i + 2]!]!;
      this.put(shapes.shadow(9), x, y + 0.5);
      this.put(shapes.bubble(id, POWER_COLORS[id]), x, y - 0.2 + hover);
    }
  }

  private addFlames(to: Snapshot, playerAt: (i: number) => Point): void {
    for (let i = 0; i < to.flames.length; i += FLAME_STRIDE) {
      const { x, y } = playerAt(to.flames[i]!);
      const angle = to.flames[i + 1]! / 100;
      for (let k = 0; k < 26; k++) {
        const out = ((townHash(k, 30) + this.now / 500) % 1) * 0.92 + 0.08; // every flame flies outward again and again
        const side = angle + (townHash(k, 31) - 0.5) * POWERS.flame.arc;
        this.addFlame(x + Math.cos(side) * POWERS.flame.range * out, y + Math.sin(side) * POWERS.flame.range * out, k);
      }
    }
  }

  private addEnemies(from: Snapshot, to: Snapshot, t: number): void {
    const before = indexById(from.enemies, ENEMY_STRIDE);
    const minibosses = indexById(to.minibosses, MINIBOSS_STRIDE);
    for (let i = 0; i < to.enemies.length; i += ENEMY_STRIDE) {
      const id = to.enemies[i]!;
      const flags = to.enemies[i + 1]!;
      const kind: EnemyKind = ENEMY_KINDS[flags & (ENEMY_HIT_FLAG - 1)]!;
      const o = before.get(id) ?? -1;
      const x = blend(from.enemies[o + 2], to.enemies[i + 2]!, o < 0 ? 1 : t);
      const y = blend(from.enemies[o + 3], to.enemies[i + 3]!, o < 0 ? 1 : t);
      const frozen = (flags & ENEMY_FROZEN_FLAG) !== 0;
      const { facing } = o < 0 ? this.heading(`e${id}`, 0, 0) : this.heading(`e${id}`, to.enemies[i + 2]! - from.enemies[o + 2]!, to.enemies[i + 3]! - from.enemies[o + 3]!);
      const radius = ENEMIES[kind].radius;
      this.put(shapes.shadow(radius * PPU * 1.15), x, y);
      let look = facing;
      const mini = minibosses.get(id);
      if (kind === 'shielded' && mini !== undefined) {
        const angle = to.minibosses[mini + 5]! / 100;
        look = facingOf(angle);
        this.drawShieldSide(x, y, radius + 0.35, angle);
      }
      const variant = flags & ENEMY_HIT_FLAG ? 'hit' : frozen ? 'frozen' : 'normal';
      this.add(walking(kind, look, frozen ? 1 : this.step(id)), x, y + radius * 0.4, variant);
    }
  }

  /** Marks on the ground which half of the shield carrier blocks hits. */
  private drawShieldSide(x: number, y: number, r: number, angle: number): void {
    const { ctx } = this;
    for (const [color, size] of [[INK, 4], ['#fffaf0', 2]] as const) {
      ctx.fillStyle = color;
      for (let k = -12; k <= 12; k++) {
        const a = angle + (k / 12) * (Math.PI / 2);
        ctx.fillRect(Math.round(this.px(x) + Math.cos(a) * r * PPU - size / 2), Math.round(this.px(y) + Math.sin(a) * r * PPU - size / 2), size, size);
      }
    }
  }

  private addBoss(from: Snapshot, to: Snapshot, t: number): void {
    const { ctx } = this;
    const b = to.boss!;
    const x = blend(from.boss?.x, b.x, t);
    const y = blend(from.boss?.y, b.y, t);
    const angle = b.angle / 100;
    if (b.state === 'windup') {
      const length = BOSS.charge.speed * BOSS.charge.duration * PPU;
      const half = ENEMIES.boss.radius * PPU;
      ctx.save();
      ctx.translate(this.px(x), this.px(y));
      ctx.rotate(angle);
      ctx.fillStyle = '#e2574c88';
      ctx.fillRect(0, -half, length + half, half * 2);
      ctx.strokeStyle = '#fffaf0';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, -half, length + half, half * 2);
      ctx.restore();
    }
    this.put(shapes.shadow(ENEMIES.boss.radius * PPU * 1.3), x, y);
    const pace = b.state === 'charge' ? 70 : 220;
    const frameIndex = b.state === 'windup' ? 0 : Math.floor(this.now / pace) & 1;
    const shake = b.state === 'windup' ? Math.sin(this.now / 18) * 0.06 : 0;
    this.add(walking('boss', facingOf(angle), frameIndex), x + shake, y + 0.8, b.state === 'windup' && Math.floor(this.now / 90) % 3 === 0 ? 'hit' : 'normal');
  }

  private addPlayer(at: Point, to: Snapshot, i: number, character: string): void {
    const o = i * PLAYER_STRIDE;
    const status = to.players[o + 4]!;
    const color = i % PLAYER_COLORS.length;
    const last = this.headings.get(`at${i}`) ?? { vx: at.x, vy: at.y, facing: 0 };
    const own = this.self?.index === i ? this.self : null;
    const moved = own ? own.angle !== null : Math.hypot(at.x - last.vx, at.y - last.vy) / Math.max(0.001, this.dt) > 0.5;
    const heading = this.heading(`p${i}`, (at.x - last.vx) * 200, (at.y - last.vy) * 200);
    if (own && own.angle !== null) heading.facing = facingOf(own.angle); // turns with the input, not after it
    const { facing } = heading;
    this.seen.set(`at${i}`, { vx: at.x, vy: at.y, facing: 0 });
    this.put(shapes.shadow(9), at.x, at.y + 0.2);
    if (status === 0) {
      this.put(shapes.footRing(14, PLAYER_COLORS[color]!), at.x, at.y + 0.2);
      this.add(walking(character + color, facing, moved ? this.step(i) : 1), at.x, at.y + 0.25);
      if (i === to.view) this.watched = this.figures.at(-1)!;
    } else this.add(frame(`${character}${color}/down`), at.x, at.y + 0.25, 'normal', at.y, status === 1 ? 1 : 0.35);
  }

  private drawShots(from: Snapshot, to: Snapshot, t: number): void {
    const { ctx } = this;
    const before = indexById(from.shots, SHOT_STRIDE);
    for (let i = 0; i < to.shots.length; i += SHOT_STRIDE) {
      const o = before.get(to.shots[i]!) ?? -1;
      const look = SHOT_LOOKS[to.shots[i + 1]!]!;
      const r = (to.shots[i + 4]! / COORD_SCALE) * PPU;
      const carried = this.carried(to.shots[i]!, 32);
      const x = blend(from.shots[o + 2], to.shots[i + 2]!, o < 0 ? 1 : t) + carried.x;
      const y = blend(from.shots[o + 3], to.shots[i + 3]!, o < 0 ? 1 : t) + carried.y;
      if (look === 'hostile') {
        this.put(shapes.shadow(r), x, y + 0.35);
        this.put(shapes.orb(r, '#e8402f', '#a92a3a'), x, y);
      } else if (look === 'spark') this.put(shapes.orb(Math.max(3, r), '#ff9a3c', '#d9483a'), x, y);
      else if (look === 'ring') this.put(shapes.hoop(r), x, y);
      else {
        let angle = this.now / 90;
        if (look === 'knife' && o >= 0) angle = Math.atan2(to.shots[i + 3]! - from.shots[o + 3]!, to.shots[i + 2]! - from.shots[o + 2]!);
        const list = turns(look);
        const picture = list[turnOf(angle, list.length)]!;
        this.sprites!.draw(ctx, picture, this.px(x), this.px(y));
      }
    }
  }

  private drawEffects(dt: number): void {
    const { ctx } = this;
    const secondsOf = (e: LiveEffect) => (e.effect[0] === 'burst' ? BURST_SECONDS : EFFECT_SECONDS);
    this.effects = this.effects.filter((e) => (e.age += dt) < secondsOf(e));
    for (const live of this.effects) {
      const { effect, age } = live;
      const [kind, ...raw] = effect;
      const [x = 0, y = 0, a = 0, b = 0] = raw.map((v) => v / COORD_SCALE);
      const progress = age / secondsOf(live);
      if (kind === 'arc') {
        const angle = raw[2]! / 100;
        const half = WEAPONS.chain.arc / 2;
        this.put(shapes.slash(b * PPU, turnOf(angle, TURNS), TURNS, half, Math.min(2, Math.floor(progress * 3))), x, y);
        const swing = angle - half + progress * 2 * half;
        this.drawChain(x, y, swing, b * 0.72);
      } else if (kind === 'burst') {
        ctx.beginPath();
        ctx.arc(this.px(x), this.px(y), a * PPU * progress, 0, Math.PI * 2);
        for (const [color, width] of [[INK, 14], [POWER_COLORS[POWER_IDS[raw[3]!]!], 10], ['#fffaf0', 4]] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.stroke();
        }
      } else {
        const [x1, y1, x2, y2] = kind === 'jump' ? [x, y, a, b] : [x + 1, y - 9, x, y];
        const seed = Math.floor(x * 7 + y * 13) + Math.floor(progress * 3);
        shapes.zigzag(ctx, x1 * PPU, y1 * PPU, x2 * PPU, y2 * PPU, seed, kind === 'jump' ? 1 : progress < 0.6 ? 3 : 1);
        this.put(shapes.orb(kind === 'jump' ? 4 : 7, '#ffe58a', '#f2b632'), x2, y2);
      }
    }
  }

  /** The guardian's anchor on its chain. */
  private drawChain(x: number, y: number, angle: number, length: number): void {
    const { ctx } = this;
    const links = Math.floor(length / 0.26);
    for (let k = 2; k < links; k++) {
      const lx = Math.round(this.px(x) + Math.cos(angle) * k * 0.26 * PPU);
      const ly = Math.round(this.px(y) + Math.sin(angle) * k * 0.26 * PPU);
      ctx.fillStyle = INK;
      ctx.fillRect(lx - 2, ly - 2, 4, 4);
      ctx.fillStyle = k % 2 ? '#8fa3bd' : '#5f7490';
      ctx.fillRect(lx - 1, ly - 1, 2, 2);
    }
    const list = turns('anchor');
    this.sprites!.draw(ctx, list[turnOf(angle, list.length)]!, this.px(x + Math.cos(angle) * length), this.px(y + Math.sin(angle) * length));
  }

  /** Names, bars and prices, above everything that could cover them. */
  private drawLabels(from: Snapshot, to: Snapshot, t: number, team: TeamMessage, playerAt: (i: number) => Point): void {
    const { ctx } = this;
    for (let i = 0; i < to.chests.length; i += CHEST_STRIDE) {
      const x = to.chests[i]! / COORD_SCALE;
      const y = to.chests[i + 1]! / COORD_SCALE;
      if (to.chests[i + 2] === 1) this.text('Ücretsiz', x, y - 1.1, 0.55);
      else if (to.self && Math.hypot(x - this.camera.x, y - this.camera.y) < CHESTS.openRange * 6) {
        this.text(`${to.self.gold} / ${to.self.price} altın`, x, y - 1.1, 0.55);
      }
    }
    for (let i = 0; i < to.powers.length; i += POWER_STRIDE) {
      this.text(POWERS[POWER_IDS[to.powers[i + 2]!]!].label, to.powers[i]! / COORD_SCALE, to.powers[i + 1]! / COORD_SCALE - 1.1, 0.55);
    }
    const kinds = new Map<number, number>();
    for (let i = 0; i < to.enemies.length; i += ENEMY_STRIDE) kinds.set(to.enemies[i]!, to.enemies[i + 1]!);
    const before = indexById(from.minibosses, MINIBOSS_STRIDE);
    for (let i = 0; i < to.minibosses.length; i += MINIBOSS_STRIDE) {
      const flags = kinds.get(to.minibosses[i]!);
      if (flags === undefined) continue; // off screen
      const o = before.get(to.minibosses[i]!) ?? -1;
      const x = blend(from.minibosses[o + 1], to.minibosses[i + 1]!, o < 0 ? 1 : t);
      const y = blend(from.minibosses[o + 2], to.minibosses[i + 2]!, o < 0 ? 1 : t);
      const kind = ENEMY_KINDS[flags & (ENEMY_HIT_FLAG - 1)]!;
      this.bar(x, y - walking(kind, 0, 1).ay / PPU - 0.1, 2.6, to.minibosses[i + 3]! / to.minibosses[i + 4]!, '#e2574c');
    }
    team.players.forEach((p, i) => {
      const [, , hp, maxHp, status, bleed, revive] = to.players.slice(i * PLAYER_STRIDE) as [number, number, number, number, number, number, number];
      if (hp === undefined) return;
      const at = playerAt(i);
      if (status === 0) this.bar(at.x, at.y + 0.75, 1.5, hp / maxHp, '#58b368');
      if (status === 1) {
        for (const [color, width, share] of [['#fffaf0aa', 2, 1], ['#58b368', 4, revive / 100]] as const) {
          ctx.beginPath();
          ctx.arc(this.px(at.x), this.px(at.y), PLAYER.reviveRange * PPU, -Math.PI / 2, -Math.PI / 2 + share * Math.PI * 2);
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.stroke();
        }
        this.text(`${Math.ceil(bleed / 10)} s`, at.x, at.y + 1.3, 0.6);
      }
      ctx.globalAlpha = status === 2 ? 0.4 : 1;
      if (i !== to.view || status !== 0) this.text(p.name, at.x, at.y - (status === 0 ? 2.2 : 0.9), 0.55);
      ctx.globalAlpha = 1;
    });
  }

  private bar(x: number, y: number, width: number, ratio: number, color: string): void {
    const { ctx } = this;
    const left = this.px(x - width / 2);
    const top = this.px(y);
    const w = Math.round(width * PPU);
    ctx.fillStyle = INK;
    ctx.fillRect(left - 1, top - 1, w + 2, 5);
    ctx.fillStyle = color;
    ctx.fillRect(left, top, Math.round(w * Math.max(0, Math.min(1, ratio))), 3);
  }

  /** Text is drawn in device pixels, because tiny font sizes in picture pixels render badly. */
  private text(value: string, x: number, y: number, size: number): void {
    const { ctx, zoom } = this;
    ctx.save();
    ctx.translate(this.px(x), this.px(y));
    ctx.scale(1 / zoom, 1 / zoom);
    ctx.font = `600 ${Math.round(size * PPU * zoom)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = size * PPU * zoom * 0.25;
    ctx.lineJoin = 'round';
    ctx.strokeText(value, 0, 0);
    ctx.fillText(value, 0, 0);
    ctx.restore();
  }

  private polygon(x: number, y: number, r: number, sides: number, turn: number): void {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = turn + (i / sides) * Math.PI * 2;
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
  }

  /** Edge arrows to teammates, minibosses, chests worth walking to and the boss when they are off screen. */
  private drawArrows(
    to: Snapshot, camera: Point, scale: number, width: number, height: number, dpr: number,
    playerAt: (i: number) => Point,
  ): void {
    const { ctx } = this;
    const margin = 44 * dpr;
    const arrow = (x: number, y: number, color: string, label: string) => {
      const dx = (x - camera.x) * scale;
      const dy = (y - camera.y) * scale;
      const halfW = width / 2 - margin;
      const halfH = height / 2 - margin;
      const over = Math.max(Math.abs(dx) / halfW, Math.abs(dy) / halfH);
      if (over <= 1) return;
      const px = width / 2 + dx / over;
      const py = height / 2 + dy / over;
      this.polygon(px, py, 12 * dpr, 3, Math.atan2(dy, dx));
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();
      ctx.font = `600 ${13 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.lineWidth = 3 * dpr;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, px, py + 28 * dpr);
      ctx.fillText(label, px, py + 28 * dpr);
    };
    for (let i = 0; i * PLAYER_STRIDE < to.players.length; i++) {
      const status = to.players[i * PLAYER_STRIDE + 4];
      if (i === to.view || status === 2) continue;
      const at = playerAt(i);
      const meters = Math.round(Math.hypot(at.x - camera.x, at.y - camera.y));
      const bleed = Math.ceil(to.players[i * PLAYER_STRIDE + 5]! / 10);
      arrow(at.x, at.y, status === 1 ? '#ff4a4a' : PLAYER_COLORS[i % PLAYER_COLORS.length]!, status === 1 ? `YERDE ${bleed} s` : `${meters} u`);
    }
    for (let i = 0; i < to.minibosses.length; i += MINIBOSS_STRIDE) {
      arrow(to.minibosses[i + 1]! / COORD_SCALE, to.minibosses[i + 2]! / COORD_SCALE, '#d9483b', 'Miniboss');
    }
    for (let i = 0; i < to.chests.length; i += CHEST_STRIDE) {
      if (to.chests[i + 2] === 1) arrow(to.chests[i]! / COORD_SCALE, to.chests[i + 1]! / COORD_SCALE, '#b0483a', 'Ücretsiz sandık');
    }
    if (to.self?.chest) arrow(to.self.chest[0] / COORD_SCALE, to.self.chest[1] / COORD_SCALE, '#ffd23f', 'Sandık');
    if (to.boss) arrow(to.boss.x / COORD_SCALE, to.boss.y / COORD_SCALE, '#d9483b', 'Boss');
  }
}
