import {
  BOSS, CHARACTERS, CHESTS, ENEMIES, ENEMY_KINDS, ITEMS, MINIBOSS, PLAYER, POWERS, POWER_IDS, viewSize, WEAPONS, type EnemyKind, type ItemId, type PowerId,
} from '../shared/config.ts';
import {
  BIRD_STRIDE, CHEST_STRIDE, COIN_STRIDE, COORD_SCALE, ENEMY_ELITE_FLAG, ENEMY_FROZEN_FLAG, ENEMY_HIT_FLAG, ENEMY_POISON_FLAG, ENEMY_STRIDE, ENEMY_WET_FLAG, GEM_KINDS, GEM_STRIDE,
  LANDINGS, MINIBOSS_STRIDE, PACK_STRIDE, PLAYER_STRIDE, POWER_STRIDE, SHOT_LOOKS, SHOT_STRIDE, THROWN_STRIDE, ZONE_STRIDE, type Snapshot, type TeamMessage,
} from '../shared/protocol.ts';
import { townHash } from '../shared/town.ts';
import { GlPainter } from './art/glPainter.ts';
import { CanvasPainter, INK, type Corners, type Painter, type Shape } from './art/painter.ts';
import { WATER, buildScenery, drawGround, type Rect, type Standing } from './art/scenery.ts';
import * as shapes from './art/shapes.ts';
import { facingOf, frame, PPU, Sprites, turnOf, turns, walking, type Frame, type Variant } from './art/sprites.ts';

export const PLAYER_COLORS = ['#4aa8ff', '#ffb02e', '#5fd38a', '#e57be8', '#ff7a5c', '#c9d14a'];
const POWER_COLORS: Record<PowerId, string> = { freeze: '#7fdcff', magnet: '#ff6b8b', clear: '#fff3b0' };
type EffectKind = Snapshot['effects'][number][0];
const EFFECT_SECONDS: Record<EffectKind, number> = { arc: 0.24, bolt: 0.26, jump: 0.22, burst: 0.5, kill: 0.26, land: 0.5, chest: 2.6, crit: 0.25 };
const STORM_SECONDS = 0.45; // the storm whip's full turn, longer than the hook's swing
const secondsOf = (e: Snapshot['effects'][number]) => (e[0] === 'arc' && e[5] === 1 ? STORM_SECONDS : EFFECT_SECONDS[e[0]]);
const HOSTILE: ReadonlySet<string> = new Set(['hostile', 'pearl', 'needle']);
/** The boss in the water, in picture pixels: how deep it stands, half widths of the wave before it and of its bubble. */
const WADE = { depth: 7, wake: 60, bubble: 66, riseMs: 900 };
const FLASH_MS = 100;
const FLASH_PAUSE_MS = 160; // under constant fire a figure blinks instead of staying white
const GAIN_SECONDS = 2.6;
/** Canvas pixels per picture pixel. The browser enlarges the canvas to the screen, so less is only a little coarser. */
export const MAX_ZOOM = 4;
const BOSS_KEY = -999;
const PLAYER_KEYS = -1000; // players' headings go down from here, away from the enemies' ids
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
  /** Whose swing it is, once found; it moves along with that player. */
  owner?: number;
}

/** Smoothed movement, so that figures pushed around in a crowd do not flicker between directions. */
interface Heading {
  vx: number;
  vy: number;
  facing: number;
  /** When it last turned white from a hit. */
  flashed: number;
}

/** This device's own character, moved here without waiting for the server. angle is null while it stands. */
export interface Self extends Point {
  index: number;
  angle: number | null;
}

/** An item on its way out of a chest. */
interface Gain extends Point {
  item: ItemId;
  level: number;
  age: number;
}

/** A figure waiting to be drawn, in picture pixels: a picture from an atlas, or a shape with its middle at x, y. */
interface Figure {
  frame: Frame | null;
  shape: Shape | null;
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

const indexes = new WeakMap<number[], Map<number, number>>();
/** Where each id stands in a list. Kept, because several pictures are drawn from the same two snapshots. */
function indexById(list: number[], stride: number): Map<number, number> {
  let map = indexes.get(list);
  if (!map) {
    map = new Map();
    for (let i = 0; i < list.length; i += stride) map.set(list[i]!, i);
    indexes.set(list, map);
  }
  return map;
}

/** Draws the world as pixel art: the pictures come from art/, one world unit is PPU picture pixels. */
export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  /** Whether the graphics chip draws. Then sharpness costs phones little. */
  readonly accelerated: boolean;
  /** Missing until the pictures are loaded. */
  private painter!: Painter;
  private ready = false;
  private readonly scenery: Standing[] = buildScenery();
  private readonly fades = new Map<Standing, number>();
  private effects: LiveEffect[] = [];
  private gains: Gain[] = [];
  private team: TeamMessage | null = null;
  private readonly prepared = new Set<string>();
  /** Ink on the ground right now: middle and radius. */
  private readonly inks: [x: number, y: number, r: number][] = [];
  /** Nets on the ground or opening in the air: place and radius in world units. */
  private readonly nets: [x: number, y: number, radius: number][] = [];
  private readonly embers: [x: number, y: number, color: string][] = [];
  /** Oil on the ground that is still spreading, by when it was first seen. */
  private spills = new Map<number, number>();
  /** Whether each aura has evolved, and when. */
  private readonly glows = new Map<number, { evolved: boolean; since: number }>();
  private headings = new Map<number, Heading>();
  private seen = new Map<number, Heading>();
  private figures: Figure[] = [];
  /** Whoever the camera follows; must stay visible in a crowd. */
  private watched: Figure | null = null;
  private view = viewSize(false);
  private camera: Point = { x: 0, y: 0 };
  /** How far the view is moved up from whoever it follows, in world units. */
  private lean = 0;
  /** When the boss came up in the water; null while it is anywhere else. */
  private surfaced: number | null = null;
  private wateredBoss = false;
  /** Where bullets just came out of the water around the arena, by bullet id. */
  private readonly plops = new Map<number, { x: number; y: number; at: number }>();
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
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.accelerated = gl !== null;
    const make = (sprites: Sprites) => {
      this.painter = gl ? new GlPainter(gl, sprites) : new CanvasPainter(canvas.getContext('2d', { alpha: false })!, sprites);
      this.ready = true;
      shapes.prepare(shapes.common());
      const early = setInterval(() => (shapes.work(4) ? undefined : clearInterval(early)), 16);
    };
    Sprites.load().then(
      (sprites) => {
        make(sprites);
        // Phones take the graphics memory away from pages in the background.
        canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          this.ready = false;
        });
        canvas.addEventListener('webglcontextrestored', () => make(sprites));
      },
    ).catch((error: unknown) => console.error('The game cannot be drawn', error));
  }

  addEffects(effects: Snapshot['effects']): void {
    for (const effect of effects) this.effects.push({ effect, age: 0 });
  }

  /** Items this player got from chests; they rise out of them one after another. */
  addGains(gains: NonNullable<Snapshot['self']>['gains']): void {
    gains.forEach(([item, level, x, y], i) => this.gains.push({ item, level, x: x / COORD_SCALE, y: y / COORD_SCALE, age: -0.18 - i * 0.7 }));
  }

  draw(from: Snapshot, to: Snapshot, t: number, team: TeamMessage, dt: number, self: Self | null = null): void {
    const { canvas, painter } = this;
    this.view = viewSize(innerHeight > innerWidth);
    const dpr = Math.min(this.accelerated ? 3 : 2, devicePixelRatio || 1);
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
    if (!this.ready) return;
    this.prepareShapes(team);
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
    const watched = to.view >= 0 ? playerAt(to.view) : { x: 0, y: 0 };
    // While the boss shoots from the water, more of what comes from there is shown.
    const lean = to.boss?.state === 'water' ? BOSS.water.look * this.view.halfHeight : 0;
    this.lean += (lean - this.lean) * (1 - Math.exp(-dt * 3));
    const camera = (this.camera = { x: watched.x, y: watched.y - this.lean });
    const left = Math.round(camera.x * scale - width / 2) / zoom;
    const top = Math.round(camera.y * scale - height / 2) / zoom;
    this.see = { left, top, right: left + width / zoom, bottom: top + height / zoom };

    painter.begin(zoom, left, top);
    drawGround(painter, this.see, to.boss !== undefined, this.now);

    this.figures = [];
    this.watched = null;
    this.drawZones(from, to, t);
    this.addPickups(from, to, t);
    this.addEnemies(from, to, t);
    if (to.minibosses.length > 0 && !this.prepared.has('ink') && to.minibosses.some((v, i) => i % MINIBOSS_STRIDE === 6 && ENEMY_KINDS[v] === 'octopus')) {
      this.prepared.add('ink');
      shapes.prepare(shapes.forInk(MINIBOSS.ink.radius * PPU));
    }
    if (to.boss && !this.prepared.has('water')) {
      this.prepared.add('water');
      shapes.prepare(shapes.forWater(WADE.wake, WADE.bubble, WATER));
    }
    if (to.boss) this.addBoss(from, to, t);
    else this.wateredBoss = false;
    team.players.forEach((p, i) => {
      if (to.players[i * PLAYER_STRIDE] !== undefined) this.addPlayer(playerAt(i), to, i, p.character);
    });
    this.addThrown(from, to, t);
    this.addLifebuoys(from, to, t);
    this.addFallen(dt);
    if (!to.boss) this.addScenery(camera);
    this.drawFigures();
    this.drawNets();
    this.drawPlops();
    this.drawShots(from, to, t, false);
    this.drawEffects(to, playerAt);
    this.drawBirds(from, to, t);
    this.drawShots(from, to, t, true); // over everything that could hide them
    this.drawLabels(from, to, t, team, playerAt);
    this.drawGains(dt);
    this.drawArrows(to, camera, width / innerWidth / zoom, playerAt);
    painter.end();
    const old = this.headings;
    this.headings = this.seen;
    this.seen = old;
    old.clear();
  }

  /** Big weapon shapes take a few milliseconds each, so they are made one per picture as soon as a weapon or its size changes. */
  private prepareShapes(team: TeamMessage): void {
    if (team !== this.team) {
      this.team = team;
      for (const p of team.players) {
        const area = CHARACTERS[p.character].area * (1 + (p.items.find(([id]) => id === 'area')?.[1] ?? 0) * ITEMS.area.step);
        for (const [id] of p.weapons) {
          const weapon = WEAPONS[id];
          const size = id === 'chain' || id === 'stormwhip' ? WEAPONS[id].range : 'radius' in weapon ? weapon.radius : 0;
          const pixels = (units: number) => (Math.round(units * area * COORD_SCALE) / COORD_SCALE) * PPU;
          const r = pixels(size);
          const key = `${id}${r}`;
          if (this.prepared.has(key)) continue;
          this.prepared.add(key);
          if (id === 'chain' || id === 'stormwhip') shapes.prepare(shapes.forWeapon('swing', r, TURNS, WEAPONS.chain.arc / 2, id === 'stormwhip'));
          else if (id === 'aura') shapes.prepare(shapes.forWeapon('light', r));
          else if (id === 'goldrings') { // the aura goes on under them as a ring of foam
            shapes.prepare(shapes.forWeapon('foam', pixels(WEAPONS.aura.radius)));
            shapes.prepare(shapes.forWeapon('lifebuoy', r));
          }
          else if (id === 'oil') shapes.prepare(shapes.forWeapon('oil', r));
          else if (id === 'inferno') shapes.prepare(shapes.forWeapon('fire', r));
          else if (id === 'orbit') shapes.prepare(shapes.forWeapon('buoy', r));
          else if (id === 'net' || id === 'stork') shapes.prepare(shapes.forWeapon('net', r));
        }
      }
    }
    shapes.work(0);
  }

  /** World units to picture pixels, on the grid of device pixels. */
  private px(v: number): number {
    return Math.round(v * PPU * this.zoom) / this.zoom;
  }

  private add(f: Frame, x: number, y: number, variant: Variant = 'normal', line = y, alpha = 1): void {
    this.figures.push({ frame: f, shape: null, x: this.px(x), y: this.px(y), line, variant, alpha });
  }

  /** A shape that stands between the figures instead of lying under them. */
  private stand(shape: Shape, x: number, y: number): void {
    this.figures.push({ frame: null, shape, x: this.px(x), y: this.px(y), line: y, variant: 'normal', alpha: 1 });
  }

  private put(picture: Shape, x: number, y: number): void {
    this.painter.picture(picture, this.px(x), this.px(y));
  }

  /** A picture among the figures whose place in the order is not its own middle. */
  private standAt(shape: Shape, x: number, y: number, line: number): void {
    this.figures.push({ frame: null, shape, x: this.px(x), y: this.px(y), line, variant: 'normal', alpha: 1 });
  }

  private drawFigures(): void {
    const { painter, see } = this;
    this.figures.sort((a, b) => a.line - b.line);
    for (const f of this.figures) {
      if (!f.frame) {
        const { width, height } = f.shape!;
        if (f.x - width > see.right || f.y - height > see.bottom || f.x + width < see.left || f.y + height < see.top) continue;
        painter.picture(f.shape!, f.x, f.y);
        continue;
      }
      const left = f.x - f.frame.ax;
      const top = f.y - f.frame.ay;
      if (left > see.right || top > see.bottom || left + f.frame.w < see.left || top + f.frame.h < see.top) continue;
      painter.sprite(f.frame, f.x, f.y, f.variant, f.alpha);
    }
    // Changes nothing where the figure is uncovered.
    if (this.watched) painter.sprite(this.watched.frame!, this.watched.x, this.watched.y, 'normal', 0.45);
  }

  /** Which way something looks, from where it has been going lately. */
  private heading(key: number, dx: number, dy: number): Heading {
    const h = this.headings.get(key) ?? { vx: 0, vy: 0, facing: 0, flashed: -Infinity };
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

  /** Whether something that is being hit is white right now. */
  private flashing(h: Heading, hit: boolean): boolean {
    if (hit && this.now - h.flashed > FLASH_MS + FLASH_PAUSE_MS) h.flashed = this.now;
    return this.now - h.flashed < FLASH_MS;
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
      this.figures.push({ frame: s.frame, shape: null, x, y, line: s.line, variant: 'normal', alpha });
    }
  }

  /** Offset for things tied to a player. Their ids are negative and tell whose they are, see snapshot.ts. */
  private carried(id: number, idsPerPlayer: number): Point {
    const mine = id < 0 && this.self !== null && Math.floor((-id - 1) / idsPerPlayer) === this.self.index;
    return mine ? this.ahead : { x: 0, y: 0 };
  }

  private drawZones(from: Snapshot, to: Snapshot, t: number): void {
    const before = indexById(from.zones, ZONE_STRIDE);
    const spills = new Map<number, number>();
    this.embers.length = 0;
    this.inks.length = 0;
    this.nets.length = 0;
    this.addBirdShadows(from, to, t);
    for (let i = 0; i < to.zones.length; i += ZONE_STRIDE) {
      const o = before.get(to.zones[i]!) ?? -1;
      const carried = this.carried(to.zones[i]!, 1);
      const x = blend(from.zones[o + 2], to.zones[i + 2]!, t) + carried.x;
      const y = blend(from.zones[o + 3], to.zones[i + 3]!, t) + carried.y;
      const radius = to.zones[i + 4]! / COORD_SCALE;
      const kind = to.zones[i + 1]!;
      if (kind === 2) {
        const evolved = this.team?.players[-to.zones[i]! - 1]?.weapons.some(([id]) => id === 'goldrings') ?? false;
        this.put(evolved ? shapes.foamRing(radius * PPU, Math.floor(this.now / 50) % shapes.FOAMS) : shapes.lamplight(radius * PPU, Math.floor(this.now / 70) % shapes.BEAMS), x, y);
        let glow = this.glows.get(to.zones[i]!);
        if (glow?.evolved !== evolved) this.glows.set(to.zones[i]!, (glow = { evolved, since: glow && evolved ? this.now : -Infinity }));
        const pulse = (this.now - glow!.since) / 600;
        if (pulse < 1) { // it has just evolved
          this.painter.ring(this.px(x), this.px(y), radius * PPU * (0.2 + 1.1 * (1 - (1 - pulse) ** 2)), 5 * (1 - pulse) + 1, '#ffffff');
        }
        continue;
      }
      const id = to.zones[i]!;
      const left = to.zones[i + 5]! / 10;
      const since = this.spills.get(id) ?? this.now;
      spills.set(id, since);
      // Runs out quickly after the splash and draws back in at the end.
      const step = Math.max(1, Math.min(shapes.SPREAD, 1 + Math.floor((this.now - since) / 45), Math.ceil((left / 0.4) * shapes.SPREAD)));
      if (kind === 4 || kind === 5) {
        const age = this.now - since;
        // Falls open, and goes thin at the end.
        if (left > 0.15 || Math.floor(this.now / 40) & 1) this.nets.push([x, y, radius * Math.min(1, 0.4 + age / 180)]);
      } else if (kind === 3) {
        this.put(shapes.ink(radius * PPU, step, step < shapes.SPREAD ? 0 : Math.floor(this.now / 170 + id) % shapes.SWIRLS), x, y);
        this.inks.push([x, y, radius]);
      } else if (kind === 0) this.put(shapes.puddle(radius * PPU, step, id % 3), x, y);
      else {
        this.put(shapes.scorch(radius * PPU, step, step < shapes.SPREAD ? 0 : Math.floor(this.now / 160 + id) % shapes.GLOWS), x, y);
        this.addFlames(x, y, radius, id, step / shapes.SPREAD);
      }
    }
    this.spills = spills;
  }

  /** Flames that stand on burning ground, so that whoever walks through is in the middle of them. */
  private addFlames(x: number, y: number, radius: number, id: number, grown: number): void {
    const count = Math.min(22, Math.round(radius * radius * 1.7));
    for (let k = 0; k < count; k++) {
      // Spread evenly like the seeds of a sunflower, the tall ones in the middle.
      const out = Math.sqrt((k + 0.5) / count) * 0.86;
      if (out > grown) break;
      const angle = k * 2.4 + id;
      const size = Math.min(grown < 1 ? 0 : 2, out < 0.45 ? 2 - (k & 1) : out < 0.7 ? 1 : 0);
      const picture = shapes.flame(Math.floor(this.now / 75 + k * 3) % shapes.FLAMES, size);
      const foot = y + Math.sin(angle) * out * radius * 0.95;
      this.standAt(picture, x + Math.cos(angle) * out * radius, foot - shapes.FLAME_HEIGHTS[size]! / 2 / PPU, foot);
    }
  }

  private addPickups(from: Snapshot, to: Snapshot, t: number): void {
    const before = indexById(from.gems, GEM_STRIDE);
    for (let i = 0; i < to.gems.length; i += GEM_STRIDE) {
      const o = before.get(to.gems[i]!) ?? -1;
      this.put(shapes.gem(GEM_KINDS[to.gems[i + 3]!]!), blend(from.gems[o + 1], to.gems[i + 1]!, o < 0 ? 1 : t), blend(from.gems[o + 2], to.gems[i + 2]!, o < 0 ? 1 : t));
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

  /** Bottles on their way, turning over in an arc. */
  private addThrown(from: Snapshot, to: Snapshot, t: number): void {
    const before = indexById(from.thrown, THROWN_STRIDE);
    for (let i = 0; i < to.thrown.length; i += THROWN_STRIDE) {
      const [id, kind, x1, y1, x2, y2, done] = to.thrown.slice(i, i + THROWN_STRIDE) as [number, number, number, number, number, number, number];
      const o = before.get(id);
      const part = lerp(o === undefined ? 0 : from.thrown[o + 6]!, done, t) / 100;
      const x = lerp(x1, x2, part) / COORD_SCALE;
      const y = lerp(y1, y2, part) / COORD_SCALE;
      if (LANDINGS[kind] === 'ink') {
        this.addInkBall(x1 / COORD_SCALE, y1 / COORD_SCALE, x2 / COORD_SCALE, y2 / COORD_SCALE, part);
        continue;
      }
      if (LANDINGS[kind] === 'net') { // a bundle that opens on its way down
        const up = Math.sin(part * Math.PI) * 1.8 + (1 - part) * 0.9;
        this.put(shapes.shadow(6 + part * 14), x, y);
        if (part < 0.65) this.add(turns('netball')[Math.floor(this.now / 70) % 4]!, x, y - up, 'normal', y + 1);
        else this.nets.push([x, y - up, 0.5 + (part - 0.65) * 1.4]);
        continue;
      }
      const height = Math.sin(part * Math.PI) * 2.4 + (1 - part) * 0.8;
      const list = turns(kind === 0 ? 'bottle' : 'molotov');
      this.put(shapes.shadow(kind === 0 ? 5 : 6), x, y);
      const spin = (x2 < x1 ? -1 : 1) * part * Math.PI * (kind === 0 ? 5 : 3) - Math.PI / 2;
      this.add(list[turnOf(spin, list.length)]!, x, y - height, 'normal', y + 1);
      if (kind === 1) for (let k = 1; k < 5; k++) {
        const past = Math.max(0, part - k * 0.05);
        const up = Math.sin(past * Math.PI) * 2.4 + (1 - past) * 0.8;
        this.embers.push([this.px(lerp(x1, x2, past) / COORD_SCALE), this.px(lerp(y1, y2, past) / COORD_SCALE - up) - k, k < 3 ? '#ffd05a' : '#f08a3c']);
      }
    }
  }

  /** Nets lie over the crowd they hold, but the watched player stays clear of the ropes. */
  private drawNets(): void {
    let covered = false;
    for (const [x, y, radius] of this.nets) {
      this.put(shapes.net(shapes.netSize(radius * PPU)), x, y);
      const f = this.watched;
      covered ||= !!f && Math.hypot(f.x - this.px(x), f.y - this.px(y)) < radius * PPU + 16;
    }
    if (covered) this.painter.sprite(this.watched!.frame!, this.watched!.x, this.watched!.y, this.watched!.variant, 1);
  }

  /** Calls back with every bird: place on the ground, height, facing, whether it carries a net. */
  private eachBird(from: Snapshot, to: Snapshot, t: number, draw: (stork: boolean, x: number, y: number, up: number, facing: number, carries: boolean, id: number) => void): void {
    const before = indexById(from.birds, BIRD_STRIDE);
    for (let i = 0; i < to.birds.length; i += BIRD_STRIDE) {
      const o = before.get(to.birds[i]!) ?? -1;
      const at = (k: number) => blend(from.birds[o + k], to.birds[i + k]!, o < 0 ? 1 : t);
      draw(to.birds[i + 1] === 1, at(2), at(3), at(4), facingOf(to.birds[i + 5]! / 100), to.birds[i + 6] === 1, to.birds[i]!);
    }
  }

  private addBirdShadows(from: Snapshot, to: Snapshot, t: number): void {
    this.eachBird(from, to, t, (stork, x, y) => this.put(shapes.shadow(stork ? 18 : 12), x, y));
  }

  /** The players' birds fly over everything. */
  private drawBirds(from: Snapshot, to: Snapshot, t: number): void {
    this.eachBird(from, to, t, (stork, x, y, up, facing, carries, id) => {
      const step = [0, 1, 2, 1][Math.floor(this.now / (stork ? 130 : 95) + Math.abs(id)) % 4]!;
      if (carries) this.put(shapes.net(14), x, y - up + 1.1);
      // The body of the figure is one unit above its feet.
      this.painter.sprite(walking(stork ? 'stork' : 'pelican', facing, step), this.px(x), this.px(y - up + 1));
    });
  }

  /** An octopus's ink ball: thrown high, trailing drops, with the place it will hit marked from the start. */
  private addInkBall(x1: number, y1: number, x2: number, y2: number, part: number): void {
    this.drawLanding({ x: x2 * COORD_SCALE, y: y2 * COORD_SCALE, radius: MINIBOSS.ink.radius * COORD_SCALE }, part);
    const up = (p: number) => Math.sin(p * Math.PI) * 4.5 + (1 - p) * 3.6;
    this.put(shapes.shadow(8), lerp(x1, x2, part), lerp(y1, y2, part));
    for (let k = 1; k < 7; k++) {
      const past = Math.max(0, part - k * 0.03);
      this.standAt(shapes.orb(k < 3 ? 5 : k < 5 ? 3 : 2, '#5a2a94', '#3b1a63'), lerp(x1, x2, past) + (townHash(k, 73) - 0.5) * 0.4, lerp(y1, y2, past) - up(past), Infinity);
    }
    this.standAt(shapes.orb(10, '#4a1f80', '#2c1258'), lerp(x1, x2, part), lerp(y1, y2, part) - up(part), Infinity);
  }

  /** Ages all effects, and adds those that stand between the figures: enemies just killed and opened chests. */
  private addFallen(dt: number): void {
    this.effects = this.effects.filter((e) => (e.age += dt) < secondsOf(e.effect));
    for (const { effect, age } of this.effects) {
      const x = effect[1]! / COORD_SCALE;
      const y = effect[2]! / COORD_SCALE;
      if (effect[0] === 'kill') {
        const kind = ENEMY_KINDS[effect[3]! & (ENEMY_HIT_FLAG - 1)]!;
        const elite = (effect[3]! & ENEMY_ELITE_FLAG) !== 0;
        if (kind === 'boss') continue;
        const angle = effect[4]! / 100;
        const progress = age / EFFECT_SECONDS.kill;
        const out = (1 - (1 - progress) ** 2) * 0.9;
        const fx = x + Math.cos(angle) * out;
        const fy = y + Math.sin(angle) * out;
        const { radius } = ENEMIES[kind];
        if (progress < 0.6) this.add(walking(elite ? `elite${kind}` : kind, facingOf(angle + Math.PI), 1), fx, fy + radius * 0.4 - Math.sin(progress * 5) * 0.25, elite ? 'normal' : 'hit', fy, 1 - progress);
        if (progress > 0.35) this.stand(shapes.puff(radius * PPU * 1.1, Math.min(3, Math.floor((progress - 0.35) * 6)), '#fffaf0'), fx, fy);
      } else if (effect[0] === 'chest') {
        const free = effect[3] === 1;
        const name = free ? 'chestFree' : 'chest';
        const alpha = Math.min(1, (EFFECT_SECONDS.chest - age) / 0.4);
        this.put(shapes.shadow(12), x, y);
        this.add(frame(age < 0.07 ? name : `${name}Open/${age < 0.16 ? 0 : 1}`), x, y + 0.2, 'normal', y, alpha);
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
      const hit = (flags & ENEMY_HIT_FLAG) !== 0;
      // While a hit throws it back, it goes on looking where it was going.
      const heading = o < 0 || hit ? this.heading(id, 0, 0) : this.heading(id, to.enemies[i + 2]! - from.enemies[o + 2]!, to.enemies[i + 3]! - from.enemies[o + 3]!);
      const { facing } = heading;
      const radius = ENEMIES[kind].radius;
      this.put(shapes.shadow(radius * PPU * 1.15), x, y);
      let look = facing;
      const mini = minibosses.get(id);
      if (kind === 'shielded' && mini !== undefined) {
        const angle = to.minibosses[mini + 5]! / 100;
        look = facingOf(angle);
        this.drawShieldSide(x, y, radius + 0.35, angle);
      }
      const wet = (flags & ENEMY_WET_FLAG) !== 0;
      const poisoned = (flags & ENEMY_POISON_FLAG) !== 0;
      // An elite keeps its own color, or it would pass for a normal enemy; the bubbles and drops still show its state.
      const elite = (flags & ENEMY_ELITE_FLAG) !== 0;
      const variant = this.flashing(heading, hit) ? 'hit' : frozen ? 'frozen' : elite ? 'normal' : poisoned ? 'poison' : wet ? 'wet' : 'normal';
      if (wet) this.addDrops(x, y, radius, id);
      if (poisoned) this.addFumes(x, y, radius, id);
      const aiming = kind === 'octopus' && mini !== undefined && to.minibosses[mini + 7]! > 0;
      if (kind === 'octopus' && mini !== undefined) look = facingOf(to.minibosses[mini + 5]! / 100); // it backs away without turning around
      this.add(walking(elite ? `elite${kind}` : kind, look, aiming ? 3 : frozen ? 1 : this.step(id)), x, y + radius * 0.4, variant);
    }
  }

  /** Water running off something the hook has hit. */
  private addDrops(x: number, y: number, radius: number, seed: number): void {
    for (let k = 0; k < 5; k++) {
      const life = (this.now / 380 + townHash(k + seed, 51)) % 1;
      const side = (townHash(k + seed, 52) - 0.5) * radius * 2.4;
      this.embers.push([this.px(x + side * (0.8 + life * 0.4)), this.px(y + radius * 0.4 - (1 - life * life) * radius * 2.4), k & 1 ? '#e6fbff' : '#4fb4ea']);
    }
  }

  /** Bubbles rising from something poisoned; water runs down instead. */
  private addFumes(x: number, y: number, radius: number, seed: number): void {
    for (let k = 0; k < 4; k++) {
      const life = (this.now / 800 + townHash(k + seed, 53)) % 1;
      const side = (townHash(k + seed, 54) - 0.5) * radius * 1.8 + Math.sin(life * 7 + k) * 0.12;
      const [bx, by] = [this.px(x + side), this.px(y - radius * 1.2 - life * 1.3)];
      this.embers.push([bx, by, k & 1 ? '#b6ff5c' : '#3f9e1c']);
      if (life < 0.5) this.embers.push([bx + 1, by + 2, '#3f9e1c']);
    }
  }

  /** Marks on the ground which half of the shield carrier blocks hits. */
  private drawShieldSide(x: number, y: number, r: number, angle: number): void {
    for (const [color, size] of [[INK, 4], ['#fffaf0', 2]] as const) {
      for (let k = -12; k <= 12; k++) {
        const a = angle + (k / 12) * (Math.PI / 2);
        this.painter.rect(Math.round(this.px(x) + Math.cos(a) * r * PPU - size / 2), Math.round(this.px(y) + Math.sin(a) * r * PPU - size / 2), size, size, color);
      }
    }
  }

  private addBoss(from: Snapshot, to: Snapshot, t: number): void {
    const b = to.boss!;
    const x = blend(from.boss?.x, b.x, t);
    const y = blend(from.boss?.y, b.y, t);
    const angle = b.angle / 100;
    if (this.addWading(b, x, y, angle)) return;
    if (b.state === 'windup') {
      const length = BOSS.charge.speed * BOSS.charge.duration * PPU;
      const half = ENEMIES.boss.radius * PPU;
      const [cx, cy, cos, sin] = [this.px(x), this.px(y), Math.cos(angle), Math.sin(angle)];
      const strip = (x1: number, y1: number, x2: number, y2: number, color: string) =>
        this.painter.quad([[x1, y1], [x2, y1], [x2, y2], [x1, y2]].flatMap(([u = 0, v = 0]) => [cx + u * cos - v * sin, cy + u * sin + v * cos]) as unknown as Corners, color);
      const end = length + half;
      strip(0, -half, end, half, '#e2574c88');
      for (const v of [-half, half]) strip(-1, v - 1, end + 1, v + 1, '#fffaf0');
      for (const u of [0, end]) strip(u - 1, -half + 1, u + 1, half - 1, '#fffaf0');
    }
    const jumps = b.state === 'leap' || b.state === 'dive';
    const air = jumps && b.leap ? lerp(from.boss?.state === b.state ? (from.boss.leap?.air ?? 0) : 0, b.leap.air, t) / 100 : 0;
    const height = Math.sin(air * Math.PI) * 6;
    if (b.leap && b.state !== 'dive') this.drawLanding(b.leap, lerp(from.boss?.leap?.warning ?? 0, b.leap.warning, t) / 100);
    this.put(shapes.shadow(ENEMIES.boss.radius * PPU * (1.3 - height * 0.08)), x, y);
    const pace = b.state === 'charge' ? 70 : this.wateredBoss ? 140 : 220;
    const waits = b.state === 'windup' || b.state === 'crouch';
    const frameIndex = waits || jumps ? 0 : Math.floor(this.now / pace) & 1;
    const shake = waits ? Math.sin(this.now / 18) * 0.06 : 0;
    const heading = this.heading(BOSS_KEY, 0, 0);
    const white = this.flashing(heading, b.hit) || (b.state === 'windup' && Math.floor(this.now / 90) % 3 === 0);
    const low = b.state === 'crouch' ? 0.35 : 0;
    this.add(walking('boss', facingOf(angle), frameIndex), x + shake, y + 0.8 + low - height, white ? 'hit' : 'normal', height > 0 ? Infinity : y);
    if (b.safe) this.addBubble(x, y - height, height > 0 ? Infinity : y);
  }

  /** The boss standing in the water behind the arena. Says whether that is where it is. */
  private addWading(b: NonNullable<Snapshot['boss']>, x: number, y: number, angle: number): boolean {
    const wades = b.state === 'water' || (b.state === 'crouch' && y < -BOSS.arenaRadius);
    if (!wades) {
      this.surfaced = null;
      return false;
    }
    this.wateredBoss = true;
    this.surfaced ??= this.now;
    if (b.leap) this.drawLanding(b.leap, b.leap.warning / 100);
    const up = Math.min(1, (this.now - this.surfaced) / WADE.riseMs);
    const f = walking('boss', facingOf(angle), Math.floor(this.now / 260) & 1);
    const hidden = (1 - (1 - (1 - up)) ** 3) * (f.ay - WADE.depth);
    const depth = Math.round(WADE.depth + hidden + (b.state === 'crouch' ? 14 : Math.sin(this.now / 420) * 1.5));
    // Only the rows above the water are shown; the wave in front covers the straight cut.
    this.add({ ...f, h: Math.max(1, Math.min(f.h, f.ay - depth + 4)) }, x, y + depth / PPU, this.flashing(this.heading(BOSS_KEY, 0, 0), b.hit) ? 'hit' : 'normal', y);
    this.standAt(shapes.wake(WADE.wake, Math.floor(this.now / 130) % shapes.WAKES, WATER), x, y, y + 0.01);
    if (b.safe && up === 1) this.addBubble(x, y - 0.5, y + 0.02);
    return true;
  }

  /** Sign that hits do nothing now. */
  private addBubble(x: number, y: number, line: number): void {
    this.standAt(shapes.shield(WADE.bubble, Math.floor(this.now / 90) % shapes.SHINES), x, y - 2.7, line);
  }

  /** Where the boss will come down: the circle fills up until it does. */
  private drawLanding(leap: { x: number; y: number; radius: number }, gone: number): void {
    const { painter } = this;
    const x = this.px(leap.x / COORD_SCALE);
    const y = this.px(leap.y / COORD_SCALE);
    const r = (leap.radius / COORD_SCALE) * PPU;
    painter.disc(x, y, r, '#e2574c50');
    painter.disc(x, y, r * gone, '#e2574c80');
    painter.ring(x, y, r, 5, INK);
    painter.ring(x, y, r, 3, Math.floor(this.now / 90) & 1 ? '#fffaf0' : '#ff6a5c');
    for (let k = 0; k < 4; k++) { // marks closing in on the middle
      const angle = (k * Math.PI) / 2 + Math.PI / 4;
      const out = r * (1.25 - gone * 0.6);
      for (const [size, color] of [[8, INK], [5, '#fffaf0']] as const) {
        painter.rect(Math.round(x + Math.cos(angle) * out - size / 2), Math.round(y + Math.sin(angle) * out - size / 2), size, size, color);
      }
    }
  }

  private addPlayer(at: Point, to: Snapshot, i: number, character: string): void {
    const o = i * PLAYER_STRIDE;
    const status = to.players[o + 4]!;
    const color = i % PLAYER_COLORS.length;
    const last = this.headings.get(PLAYER_KEYS - i * 2) ?? { vx: at.x, vy: at.y, facing: 0, flashed: 0 };
    const own = this.self?.index === i ? this.self : null;
    const moved = own ? own.angle !== null : Math.hypot(at.x - last.vx, at.y - last.vy) / Math.max(0.001, this.dt) > 0.5;
    const heading = this.heading(PLAYER_KEYS - i * 2 - 1, (at.x - last.vx) * 200, (at.y - last.vy) * 200);
    if (own && own.angle !== null) heading.facing = facingOf(own.angle); // turns with the input, not after it
    const { facing } = heading;
    this.seen.set(PLAYER_KEYS - i * 2, { vx: at.x, vy: at.y, facing: 0, flashed: 0 });
    this.put(shapes.shadow(9), at.x, at.y + 0.2);
    if (status === 0 && this.inks.some(([x, y, r]) => Math.hypot(at.x - x, at.y - y) < r)) {
      for (let k = 0; k < 6; k++) { // ink dripping off
        const life = (this.now / 420 + townHash(k + i, 55)) % 1;
        this.embers.push([this.px(at.x + (townHash(k + i, 56) - 0.5) * 1.1), this.px(at.y - (1 - life * life) * 1.3), k & 1 ? '#8a4fd0' : '#3b1a63']);
      }
    }
    if (status === 0) {
      this.put(shapes.footRing(14, PLAYER_COLORS[color]!), at.x, at.y + 0.2);
      this.add(walking(character + color, facing, moved ? this.step(i) : 1), at.x, at.y + 0.25);
      if (i === to.view) this.watched = this.figures.at(-1)!;
    } else this.add(frame(`${character}${color}/down`), at.x, at.y + 0.25, 'normal', at.y, status === 1 ? 1 : 0.35);
  }

  private drawPlops(): void {
    for (const [id, { x, y, at }] of this.plops) {
      const progress = (this.now - at) / 400;
      if (progress >= 1) {
        this.plops.delete(id);
        continue;
      }
      this.put(shapes.ripple(6 + Math.floor(progress * 4) * 3), x, y);
      for (let k = 0; k < 4; k++) this.painter.rect(this.px(x + (k - 1.5) * (0.2 + progress * 0.35)) - 1, this.px(y - (1.2 + (k & 1)) * 4 * progress * (1 - progress)) - 1, 2, 2, '#ffffff');
    }
  }

  /** The evolved rings are life buoys, big enough to hide a face, so they pass behind the figures at the back of their circle. */
  private addLifebuoys(from: Snapshot, to: Snapshot, t: number): void {
    const lifebuoy = SHOT_LOOKS.indexOf('goldring');
    if (!to.shots.some((v, i) => i % SHOT_STRIDE === 1 && v === lifebuoy)) return;
    const before = indexById(from.shots, SHOT_STRIDE);
    for (let i = 0; i < to.shots.length; i += SHOT_STRIDE) {
      if (to.shots[i + 1] !== lifebuoy) continue;
      const o = before.get(to.shots[i]!) ?? -1;
      const carried = this.carried(to.shots[i]!, 32);
      const x = blend(from.shots[o + 2], to.shots[i + 2]!, o < 0 ? 1 : t) + carried.x;
      const y = blend(from.shots[o + 3], to.shots[i + 3]!, o < 0 ? 1 : t) + carried.y;
      this.stand(shapes.lifebuoy((to.shots[i + 4]! / COORD_SCALE) * PPU, Math.floor(this.now / 60) % shapes.LIFEBUOY_STEPS), x, y);
    }
  }

  /** Either what players shot or what is shot at them. */
  private drawShots(from: Snapshot, to: Snapshot, t: number, hostile: boolean): void {
    if (!hostile) for (const [x, y, color] of this.embers) this.painter.rect(x, y, 2, 2, color);
    const before = indexById(from.shots, SHOT_STRIDE);
    for (let i = 0; i < to.shots.length; i += SHOT_STRIDE) {
      const o = before.get(to.shots[i]!) ?? -1;
      const look = SHOT_LOOKS[to.shots[i + 1]!]!;
      if (HOSTILE.has(look) !== hostile || look === 'goldring') continue;
      if (hostile && o < 0 && to.boss?.state === 'water' && !this.plops.has(to.shots[i]!)) {
        const [sx, sy] = [to.shots[i + 2]! / COORD_SCALE, to.shots[i + 3]! / COORD_SCALE];
        const nearBoss = Math.hypot(sx - to.boss.x / COORD_SCALE, sy - to.boss.y / COORD_SCALE) < 4;
        if (!nearBoss && Math.hypot(sx, sy) > BOSS.arenaRadius + 0.8) this.plops.set(to.shots[i]!, { x: sx, y: sy, at: this.now });
      }
      const r = (to.shots[i + 4]! / COORD_SCALE) * PPU;
      const carried = this.carried(to.shots[i]!, 32);
      const x = blend(from.shots[o + 2], to.shots[i + 2]!, o < 0 ? 1 : t) + carried.x;
      const y = blend(from.shots[o + 3], to.shots[i + 3]!, o < 0 ? 1 : t) + carried.y;
      if (look === 'hostile') {
        this.put(shapes.shadow(r), x, y + 0.35);
        this.put(shapes.orb(r, '#e8402f', '#a92a3a'), x, y);
      } else if (look === 'pearl') this.put(shapes.pearl(r), x, y);
      else if (look === 'needle') {
        if (o < 0) continue; // its direction shows only with the second message
        const angle = Math.atan2(to.shots[i + 3]! - from.shots[o + 3]!, to.shots[i + 2]! - from.shots[o + 2]!);
        this.put(shapes.needle(r, turnOf(angle, shapes.NEEDLES)), x, y);
      } else if (look === 'ring') this.put(shapes.buoy(r, Math.floor(this.now / 45) % shapes.BUOY_STEPS), x, y);
      else if (look === 'spark' || look === 'knife') {
        if (o < 0) continue; // its direction shows only with the second message, 50 ms later
        const angle = Math.atan2(to.shots[i + 3]! - from.shots[o + 3]!, to.shots[i + 2]! - from.shots[o + 2]!);
        this.drawTrail(x, y, angle, look === 'spark');
        const list = turns(look === 'spark' ? 'flare' : 'dagger');
        this.painter.sprite(list[turnOf(angle, list.length)]!, this.px(x), this.px(y));
      } else if (look === 'kurcer') {
        this.put(shapes.shadow(12), x, y + 0.9);
        if (o >= 0) this.drawVenom(x, y, Math.atan2(to.shots[i + 3]! - from.shots[o + 3]!, to.shots[i + 2]! - from.shots[o + 2]!));
        const list = turns('kurcer');
        this.painter.sprite(list[turnOf(this.now / 67 + to.shots[i]!, list.length)]!, this.px(x), this.px(y));
      } else {
        const list = turns('oar');
        this.painter.sprite(list[turnOf(this.now / 80 + to.shots[i]!, list.length)]!, this.px(x), this.px(y));
      }
    }
  }

  /** Smoke and sparks behind a flare, or a streak behind a dagger. */
  private drawTrail(x: number, y: number, angle: number, burning: boolean): void {
    const [px, py, cos, sin] = [this.px(x), this.px(y), Math.cos(angle), Math.sin(angle)];
    for (let k = 1; k <= 5; k++) {
      const back = 5 + k * (burning ? 4 : 5);
      const sway = burning ? Math.sin(this.now / 40 + k * 2) * k * 0.4 : 0;
      const size = burning ? (k < 3 ? 3 : 2) : 1;
      const color = burning ? ['#fff0a0', '#ffc258', '#f08a3c', '#9a8f9acc', '#9a8f9a80'][k - 1]! : k < 3 ? '#fffaf0cc' : '#fffaf070';
      this.painter.rect(Math.round(px - cos * back - sin * sway - size / 2), Math.round(py - sin * back + cos * sway - size / 2), size, size, color);
    }
  }

  /** Drops of poison that fall behind the thrown oar. */
  private drawVenom(x: number, y: number, angle: number): void {
    for (let k = 1; k <= 7; k++) {
      const back = k * 0.4;
      const beat = Math.floor(this.now / 90) + k;
      const size = k < 4 ? 3 : 2;
      const px = this.px(x - Math.cos(angle) * back + (townHash(beat, 61) - 0.5) * 0.9);
      const py = this.px(y - Math.sin(angle) * back + (townHash(beat, 62) - 0.5) * 0.9);
      this.painter.rect(px, py, size, size, k & 1 ? '#6fd43a' : '#c8ff8a');
    }
  }

  private drawEffects(to: Snapshot, playerAt: (i: number) => Point): void {
    for (const live of this.effects) {
      const { effect, age } = live;
      const [kind, ...raw] = effect;
      if (kind === 'kill' || kind === 'chest') continue; // drawn among the figures
      const [x = 0, y = 0, a = 0, b = 0] = raw.map((v) => v / COORD_SCALE);
      const progress = age / secondsOf(effect);
      const third = Math.min(2, Math.floor(progress * 3));
      if (kind === 'crit') {
        this.put(shapes.star(progress < 0.25 ? 6 : progress < 0.7 ? 8 : 5), x, y - 0.9);
        continue;
      }
      if (kind === 'arc') {
        const angle = raw[2]! / 100;
        const half = WEAPONS.chain.arc / 2;
        const charged = raw[4] === 1;
        const { x: px, y: py } = playerAt((live.owner ??= this.closest(to, raw[0]!, raw[1]!)));
        if (charged) {
          this.drawStorm(px, py, angle, b, half, progress);
          continue;
        }
        this.put(shapes.spray(b * PPU, turnOf(angle, TURNS), TURNS, half, third, false), px, py);
        const swing = angle - half + progress * 2 * half;
        this.drawChain(px, py, swing, b * 0.78, false);
      } else if (kind === 'burst') {
        for (const [color, width] of [[INK, 14], [POWER_COLORS[POWER_IDS[raw[3]!]!], 10], ['#fffaf0', 4]] as const) {
          this.painter.ring(this.px(x), this.px(y), a * PPU * progress, width, color);
        }
      } else if (kind === 'land') this.drawSplash(x, y, a, raw[3]!, progress);
      else {
        const seed = Math.floor(x * 7 + y * 13) + Math.floor(progress * 3);
        if (kind === 'jump') shapes.zigzag(this.painter, x * PPU, y * PPU, a * PPU, b * PPU, seed, 1, ['#4fb8ff', '#ffffff'], false);
        else {
          this.put(shapes.cloud(progress < 0.3), x, y - 5.6);
          shapes.zigzag(this.painter, (x + 0.2) * PPU, (y - 5.1) * PPU, x * PPU, y * PPU, seed, progress < 0.6 ? 3 : 1);
        }
        const [hx, hy] = kind === 'jump' ? [a, b] : [x, y];
        if (kind === 'bolt') this.put(shapes.orb(6, '#ffe58a', '#f2b632'), hx, hy);
        this.spread(hx, hy, kind === 'jump' ? 4 : 6, 0.3 + progress * (kind === 'jump' ? 0.7 : 1.1), seed, 2, kind === 'jump' ? ['#ffffff', '#4fb8ff'] : ['#fffaf0', '#ffe58a']);
      }
    }
  }

  /** Index of the player nearest to a point in message units. */
  private closest(to: Snapshot, x: number, y: number): number {
    let best = 0;
    let least = Infinity;
    for (let i = 0; i * PLAYER_STRIDE < to.players.length; i++) {
      const d = Math.hypot(to.players[i * PLAYER_STRIDE]! - x, to.players[i * PLAYER_STRIDE + 1]! - y);
      if (d < least) [best, least] = [i, d];
    }
    return best;
  }

  /** Small squares flying apart from a point. */
  private spread(x: number, y: number, count: number, reach: number, seed: number, size: number, colors: readonly string[]): void {
    for (let k = 0; k < count; k++) {
      const angle = (k / count) * Math.PI * 2 + townHash(seed + k, 51);
      const out = reach * (0.6 + 0.4 * townHash(seed + k, 52));
      this.painter.rect(this.px(x + Math.cos(angle) * out), this.px(y + Math.sin(angle) * out * 0.8), size, size, colors[k % colors.length]!);
    }
  }

  /** A bottle breaks, a molotov bursts into flames, or the boss comes down. */
  private drawSplash(x: number, y: number, radius: number, what: number, progress: number): void {
    const seed = Math.floor(x * 31 + y * 17);
    const out = 1 - (1 - progress) ** 2;
    const step = Math.min(3, Math.floor(progress * 4));
    const hop = Math.sin(progress * Math.PI) * 0.7;
    if (what === 0) {
      if (progress < 0.7) this.spread(x, y - hop, 12, radius * 0.8 * out + 0.2, seed, progress < 0.4 ? 3 : 2, ['#7d4a1c', '#b27526', '#f3c565']);
      return;
    }
    if (LANDINGS[what] === 'net') {
      if (progress < 0.6) this.spread(x, y, 12, radius * (0.8 + 0.4 * out), seed, 2, ['#fffaf0', '#c9b99f']);
      return;
    }
    if (LANDINGS[what] === 'peck') {
      if (progress < 0.5) this.spread(x, y - 0.3, 8, 0.3 + out * 1.1, seed, progress < 0.25 ? 3 : 2, ['#ffffff', '#ffe58a']);
      return;
    }
    if (LANDINGS[what] === 'ink') {
      if (progress < 0.18) this.put(shapes.puff(16, step, '#4a1f80'), x, y - 0.3);
      for (let k = 0; k < 22; k++) {
        const angle = townHash(k + seed, 61) * Math.PI * 2;
        const far = radius * (0.4 + townHash(k + seed, 62) * 0.9) * out;
        const high = (2 + townHash(k + seed, 63) * 5) * 4 * progress * (1 - progress) * 0.6;
        const size = 2 + (k % 3) * 2;
        if (progress < 0.85) this.painter.rect(this.px(x + Math.cos(angle) * far) - size / 2, this.px(y + Math.sin(angle) * far - high) - size / 2, size, size, ['#2c1258', '#5a2a94', '#e04fc0'][k % 3]!);
      }
      return;
    }
    if (what === 3) {
      const ring = Math.floor(progress * shapes.RIPPLES);
      for (const step of [ring, ring - 4]) if (step >= 0) this.put(shapes.ripple(shapes.rippleSize(WADE.wake, step)), x, y);
      for (let k = 0; k < 34; k++) { // drops thrown up, falling back in
        const side = (townHash(k + seed, 61) - 0.5) * 2;
        const high = (3 + townHash(k + seed, 62) * 6) * 4 * progress * (1 - progress) * (1.2 - Math.abs(side) * 0.7);
        const size = 2 + (k % 3) * 2;
        this.painter.rect(this.px(x + side * radius * (0.3 + progress * 0.9)) - size / 2, this.px(y - high) - size / 2, size, size, k % 3 === 1 ? '#8fd0dc' : k % 3 ? '#d6f0ee' : '#ffffff');
      }
      if (progress < 0.75) for (let k = 0; k < 7; k++) this.put(shapes.puff(15, step, '#eaf8f7'), x + (k / 3 - 1) * radius * (0.45 + out * 0.4), y - Math.sin(progress * Math.PI) * (2.4 - Math.abs(k - 3) * 0.55));
      return;
    }
    const pictures = what === 1 ? 6 : 12;
    for (let k = 0; k < (what === 1 && step > 1 ? 0 : pictures); k++) {
      const angle = (k / pictures) * Math.PI * 2 + 0.3;
      const color = what === 1 ? (step < 1 ? '#ffc13d' : step < 2 ? '#f5822a' : '#d84a2a') : k % 2 ? '#e8dcc4' : '#c9b99f';
      const far = radius * (what === 1 ? 0.55 : 0.95) * out;
      this.put(shapes.puff(what === 1 ? 12 : 13, step, color), x + Math.cos(angle) * far, y + Math.sin(angle) * far * 0.85 - (what === 1 ? progress : 0));
    }
    this.spread(x, y - hop, 14, radius * 1.1 * out, seed, 3, what === 1 ? ['#b9502f', '#ffc13d', '#f5822a'] : ['#8f7f68', '#c9b99f']);
    if (what === 2 && progress < 0.5) {
      this.painter.ring(this.px(x), this.px(y), radius * PPU * (0.7 + out * 0.6), 6, INK);
      this.painter.ring(this.px(x), this.px(y), radius * PPU * (0.7 + out * 0.6), 3, '#fffaf0');
    }
  }

  /** What came out of a chest: the item rises over it in a turning light, with its name and effect. */
  private drawGains(dt: number): void {
    const { painter } = this;
    this.gains = this.gains.filter((g) => (g.age += dt) < GAIN_SECONDS);
    // Taken from the end, so that of several items from one chest only the newest is written out.
    const top = this.gains.findLast((g) => g.age >= 0);
    for (const g of this.gains) {
      if (g.age < 0) continue;
      const rise = Math.min(1, g.age / 0.45);
      const up = 0.4 + (1 - (1 - rise) ** 3) * 1.9 + (rise === 1 ? Math.sin(g.age * 4) * 0.06 : 0);
      const picture = frame(`item/${g.item}`);
      const alpha = Math.min(1, (GAIN_SECONDS - g.age) / 0.3, g === top ? 1 : 0.35);
      const x = this.px(g.x);
      const y = this.px(g.y - up);
      if (g === top) {
        const long = 26 * rise * alpha;
        for (let k = 0; k < 8; k++) {
          const angle = (k / 8) * Math.PI * 2 + g.age * 0.9;
          const [c1, s1, c2, s2] = [Math.cos(angle - 0.17), Math.sin(angle - 0.17), Math.cos(angle + 0.17), Math.sin(angle + 0.17)];
          painter.quad([x, y, x + c1 * long, y + s1 * long, x + c2 * long, y + s2 * long, x, y], '#ffe58a80');
        }
        painter.disc(x, y, 13 * rise, '#fff6cc90');
        const { label, text, max } = ITEMS[g.item];
        if (rise > 0.6) {
          this.text(`${label} ${g.level}/${max}`, g.x, g.y - up - 2, 0.66, alpha);
          this.text(text, g.x, g.y - up - 1.25, 0.55, alpha);
        }
      }
      painter.sprite(picture, x - Math.round(picture.w / 2) + picture.ax, y - Math.round(picture.h / 2) + picture.ay, g.age < 0.1 ? 'hit' : 'normal', alpha);
    }
  }

  /** The storm whip's hook goes once around its player; the spray behind it breaks up as it falls back. */
  private drawStorm(x: number, y: number, start: number, radius: number, half: number, progress: number): void {
    const gone = (progress / 0.8) * Math.PI * 2; // the last fifth only shows the spray
    for (let k = 2; k >= 0; k--) {
      const behind = half * (1 + k * 1.5);
      if (gone > behind && gone - behind < Math.PI * 2 - half) this.put(shapes.spray(radius * PPU, turnOf(start + gone - behind, TURNS), TURNS, half, k, true), x, y);
    }
    if (progress < 0.8) this.drawChain(x, y, start + gone, radius * 0.78, true);
  }

  /** The guardian's anchor on its chain. */
  private drawChain(x: number, y: number, angle: number, length: number, charged: boolean): void {
    const links = Math.floor(length / 0.26);
    for (let k = 2; k < links; k++) {
      const lx = Math.round(this.px(x) + Math.cos(angle) * k * 0.26 * PPU);
      const ly = Math.round(this.px(y) + Math.sin(angle) * k * 0.26 * PPU);
      this.painter.rect(lx - 2, ly - 2, 4, 4, INK);
      this.painter.rect(lx - 1, ly - 1, 2, 2, charged && (k + Math.floor(this.now / 40)) % 5 === 0 ? '#7fe8ff' : k % 2 ? '#8fa3bd' : '#5f7490');
    }
    const list = turns(charged ? 'stormhook' : 'anchor');
    const [hx, hy] = [x + Math.cos(angle) * length, y + Math.sin(angle) * length];
    this.painter.sprite(list[turnOf(angle, list.length)]!, this.px(hx), this.px(hy));
  }

  /** Names, bars and prices, above everything that could cover them. */
  private drawLabels(from: Snapshot, to: Snapshot, t: number, team: TeamMessage, playerAt: (i: number) => Point): void {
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
    const enemies = indexById(to.enemies, ENEMY_STRIDE);
    const before = indexById(from.minibosses, MINIBOSS_STRIDE);
    for (let i = 0; i < to.minibosses.length; i += MINIBOSS_STRIDE) {
      const enemy = enemies.get(to.minibosses[i]!);
      if (enemy === undefined) continue; // off screen
      const flags = to.enemies[enemy + 1]!;
      const o = before.get(to.minibosses[i]!) ?? -1;
      const x = blend(from.minibosses[o + 1], to.minibosses[i + 1]!, o < 0 ? 1 : t);
      const y = blend(from.minibosses[o + 2], to.minibosses[i + 2]!, o < 0 ? 1 : t);
      const kind = ENEMY_KINDS[flags & (ENEMY_HIT_FLAG - 1)]!;
      this.bar(x, y - walking(kind, 0, kind === 'octopus' && to.minibosses[i + 7]! > 0 ? 3 : 1).ay / PPU - 0.1, kind === 'elite' ? 1.8 : 2.6, to.minibosses[i + 3]! / to.minibosses[i + 4]!, '#e2574c');
    }
    team.players.forEach((p, i) => {
      const [, , hp, maxHp, status, bleed, revive] = to.players.slice(i * PLAYER_STRIDE) as [number, number, number, number, number, number, number];
      if (hp === undefined) return;
      const at = playerAt(i);
      if (status === 0) this.bar(at.x, at.y + 0.75, 1.5, hp / maxHp, '#58b368');
      if (status === 1) {
        for (const [color, width, share] of [['#fffaf0aa', 2, 1], ['#58b368', 4, revive / 100]] as const) {
          this.painter.ring(this.px(at.x), this.px(at.y), PLAYER.reviveRange * PPU, width, color, share);
        }
        this.text(`${Math.ceil(bleed / 10)} s`, at.x, at.y + 1.3, 0.6);
      }
      if (i !== to.view || status !== 0) this.text(p.name, at.x, at.y - (status === 0 ? 2.2 : 0.9), 0.55, status === 2 ? 0.4 : 1);
    });
  }

  private bar(x: number, y: number, width: number, ratio: number, color: string): void {
    const left = this.px(x - width / 2);
    const top = this.px(y);
    const w = Math.round(width * PPU);
    this.painter.rect(left - 1, top - 1, w + 2, 5, INK);
    this.painter.rect(left, top, Math.round(w * Math.max(0, Math.min(1, ratio))), 3, color);
  }

  private text(value: string, x: number, y: number, size: number, alpha = 1): void {
    this.painter.text(value, this.px(x), this.px(y), size * PPU, alpha);
  }

  /** Edge arrows to teammates, minibosses, chests worth walking to and the boss when they are off screen. css is a page pixel. */
  private drawArrows(to: Snapshot, camera: Point, css: number, playerAt: (i: number) => Point): void {
    const { painter, see } = this;
    const halfW = (see.right - see.left) / 2 - 44 * css;
    const halfH = (see.bottom - see.top) / 2 - 44 * css;
    const triangle = (x: number, y: number, r: number, turn: number, color: string) => {
      const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap((k) => [x + Math.cos(turn + (k / 3) * Math.PI * 2) * r, y + Math.sin(turn + (k / 3) * Math.PI * 2) * r]) as [number, number, number, number, number, number];
      painter.quad([ax, ay, bx, by, cx, cy, cx, cy], color);
    };
    const arrow = (x: number, y: number, color: string, label: string) => {
      const dx = (x - camera.x) * PPU;
      const dy = (y - camera.y) * PPU;
      const over = Math.max(Math.abs(dx) / halfW, Math.abs(dy) / halfH);
      if (over <= 1) return;
      const px = (see.left + see.right) / 2 + dx / over;
      const py = (see.top + see.bottom) / 2 + dy / over;
      const turn = Math.atan2(dy, dx);
      triangle(px, py, 14 * css, turn, INK);
      triangle(px, py, 10 * css, turn, color);
      painter.text(label, px, py + 28 * css, 13 * css);
    };
    for (let i = 0; i * PLAYER_STRIDE < to.players.length; i++) {
      const status = to.players[i * PLAYER_STRIDE + 4];
      if (i === to.view || status === 2) continue;
      const at = playerAt(i);
      const meters = Math.round(Math.hypot(at.x - camera.x, at.y - camera.y - this.lean));
      const bleed = Math.ceil(to.players[i * PLAYER_STRIDE + 5]! / 10);
      arrow(at.x, at.y, status === 1 ? '#ff4a4a' : PLAYER_COLORS[i % PLAYER_COLORS.length]!, status === 1 ? `YERDE ${bleed} s` : `${meters} u`);
    }
    for (let i = 0; i < to.minibosses.length; i += MINIBOSS_STRIDE) {
      arrow(to.minibosses[i + 1]! / COORD_SCALE, to.minibosses[i + 2]! / COORD_SCALE, '#d9483b', ENEMY_KINDS[to.minibosses[i + 6]!] === 'elite' ? 'Köpekbalığı' : 'Miniboss');
    }
    for (let i = 0; i < to.chests.length; i += CHEST_STRIDE) {
      if (to.chests[i + 2] === 1) arrow(to.chests[i]! / COORD_SCALE, to.chests[i + 1]! / COORD_SCALE, '#b0483a', 'Ücretsiz sandık');
    }
    if (to.self?.chest) arrow(to.self.chest[0] / COORD_SCALE, to.self.chest[1] / COORD_SCALE, '#ffd23f', 'Sandık');
    if (to.boss) arrow(to.boss.x / COORD_SCALE, to.boss.y / COORD_SCALE, '#d9483b', 'Boss');
  }
}
