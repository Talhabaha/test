import {
  BOSS, CHESTS, ENEMIES, ENEMY_KINDS, MAP_HALF_SIZE, PACKS, PLAYER, POWERS, POWER_IDS, POWER_RADIUS, viewSize, WEAPONS, type PowerId,
} from '../shared/config.ts';
import {
  CHEST_STRIDE, COIN_STRIDE, COORD_SCALE, ENEMY_FROZEN_FLAG, ENEMY_HIT_FLAG, ENEMY_STRIDE, FLAME_STRIDE, GEM_STRIDE,
  MINIBOSS_STRIDE, PACK_STRIDE, PLAYER_STRIDE, POWER_STRIDE, SHOT_LOOKS, SHOT_STRIDE, ZONE_STRIDE, type Snapshot, type TeamMessage,
} from '../shared/protocol.ts';

export const PLAYER_COLORS = ['#4aa8ff', '#ffb02e', '#5fd38a', '#e57be8', '#ff7a5c', '#c9d14a'];
const ENEMY_COLORS: Record<(typeof ENEMY_KINDS)[number], string> = {
  walker: '#8c9a86', runner: '#c98d5a', weaver: '#9a86c9', tank: '#6f7f91', swarm: '#7f6a86', shielded: '#b5576b', hive: '#b08a3c', boss: '#c23b3b',
};
const POWER_COLORS: Record<PowerId, string> = { freeze: '#7fdcff', magnet: '#ff6b8b', clear: '#fff3b0', flame: '#ff8a3a' };
const ZONE_COLORS = [['#7a5cff40', '#7a5cff'], ['#ff6a2a55', '#ff9a4a'], ['#f4f0c01c', '#f4f0c055']] as const; // oil, inferno, aura
const EFFECT_SECONDS = 0.18;
const BURST_SECONDS = 0.5;

interface LiveEffect {
  effect: Snapshot['effects'][number];
  age: number;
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

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly canvas: HTMLCanvasElement;
  private effects: LiveEffect[] = [];
  private view = viewSize(false);
  private camera = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  addEffects(effects: Snapshot['effects']): void {
    for (const effect of effects) this.effects.push({ effect, age: 0 });
  }

  draw(from: Snapshot, to: Snapshot, t: number, team: TeamMessage, dt: number): void {
    const { ctx, canvas } = this;
    const dpr = Math.min(2, devicePixelRatio || 1); // sharper than that only costs phones frame rate
    this.view = viewSize(innerHeight > innerWidth);
    const width = Math.round(innerWidth * dpr);
    const height = Math.round(innerHeight * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    // Never show more than the server sends, whatever the window shape.
    const scale = Math.max(width / (this.view.halfWidth * 2), height / (this.view.halfHeight * 2));

    const playerAt = (i: number) => {
      const o = i * PLAYER_STRIDE;
      return { x: blend(from.players[o], to.players[o]!, t), y: blend(from.players[o + 1], to.players[o + 1]!, t) };
    };
    const camera = (this.camera = to.view >= 0 ? playerAt(to.view) : { x: 0, y: 0 });

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#10151b';
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(scale, 0, 0, scale, width / 2 - camera.x * scale, height / 2 - camera.y * scale);

    this.drawGround(camera, to.boss !== undefined);
    this.drawZones(from, to, t);
    this.drawFlames(to, playerAt);
    this.drawPickups(from, to, t, scale);
    this.drawEnemies(from, to, t);
    this.drawMinibosses(from, to, t);
    if (to.boss) this.drawBoss(from, to, t);
    team.players.forEach((p, i) => {
      if (to.players[i * PLAYER_STRIDE] !== undefined) this.drawPlayer(playerAt(i), to, i, p.name, scale);
    });
    this.drawShots(from, to, t);
    this.drawEffects(dt);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawArrows(to, camera, scale, width, height, dpr, playerAt);
  }

  private circle(x: number, y: number, r: number): void {
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, 0, Math.PI * 2);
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

  private drawGround(camera: { x: number; y: number }, arena: boolean): void {
    const { ctx } = this;
    ctx.fillStyle = '#1b2420';
    if (arena) {
      this.circle(0, 0, BOSS.arenaRadius + PLAYER.radius);
      ctx.fill();
      ctx.save();
      ctx.clip();
    } else ctx.fillRect(-MAP_HALF_SIZE, -MAP_HALF_SIZE, MAP_HALF_SIZE * 2, MAP_HALF_SIZE * 2);

    ctx.strokeStyle = '#26322c';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    const step = 4;
    const limit = (v: number) => Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, v));
    const left = limit(camera.x - this.view.halfWidth - step);
    const right = limit(camera.x + this.view.halfWidth + step);
    const top = limit(camera.y - this.view.halfHeight - step);
    const bottom = limit(camera.y + this.view.halfHeight + step);
    for (let x = Math.ceil(left / step) * step; x <= right; x += step) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = Math.ceil(top / step) * step; y <= bottom; y += step) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
    if (arena) ctx.restore();

    ctx.strokeStyle = arena ? '#c23b3b' : '#4b5b52';
    ctx.lineWidth = 0.15;
    if (arena) {
      this.circle(0, 0, BOSS.arenaRadius + PLAYER.radius);
      ctx.stroke();
    } else ctx.strokeRect(-MAP_HALF_SIZE, -MAP_HALF_SIZE, MAP_HALF_SIZE * 2, MAP_HALF_SIZE * 2);
  }

  private drawZones(from: Snapshot, to: Snapshot, t: number): void {
    const { ctx } = this;
    const before = indexById(from.zones, ZONE_STRIDE);
    for (let i = 0; i < to.zones.length; i += ZONE_STRIDE) {
      const o = before.get(to.zones[i]!) ?? -1;
      const [fill, line] = ZONE_COLORS[to.zones[i + 1]!]!;
      this.circle(blend(from.zones[o + 2], to.zones[i + 2]!, t), blend(from.zones[o + 3], to.zones[i + 3]!, t), to.zones[i + 4]! / COORD_SCALE);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = line;
      ctx.lineWidth = 0.08;
      ctx.stroke();
    }
  }

  private drawPickups(from: Snapshot, to: Snapshot, t: number, scale: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#58b7ff';
    const before = indexById(from.gems, GEM_STRIDE);
    for (let i = 0; i < to.gems.length; i += GEM_STRIDE) {
      const o = before.get(to.gems[i]!) ?? -1;
      const x = blend(from.gems[o + 1], to.gems[i + 1]!, o < 0 ? 1 : t);
      const y = blend(from.gems[o + 2], to.gems[i + 2]!, o < 0 ? 1 : t);
      this.polygon(x, y, 0.2, 4, 0);
      ctx.fill();
    }
    const coinsBefore = indexById(from.coins, COIN_STRIDE);
    for (let i = 0; i < to.coins.length; i += COIN_STRIDE) {
      const o = coinsBefore.get(to.coins[i]!) ?? -1;
      const x = blend(from.coins[o + 1], to.coins[i + 1]!, o < 0 ? 1 : t);
      const y = blend(from.coins[o + 2], to.coins[i + 2]!, o < 0 ? 1 : t);
      this.circle(x, y, 0.32);
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
      ctx.strokeStyle = '#8a5a00';
      ctx.lineWidth = 0.08;
      ctx.stroke();
    }
    for (let i = 0; i < to.chests.length; i += CHEST_STRIDE) {
      const x = to.chests[i]! / COORD_SCALE;
      const y = to.chests[i + 1]! / COORD_SCALE;
      const free = to.chests[i + 2] === 1;
      ctx.fillStyle = free ? '#b0483a' : '#8a5a2b';
      ctx.fillRect(x - 0.7, y - 0.45, 1.4, 0.9);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 0.1;
      ctx.strokeRect(x - 0.7, y - 0.45, 1.4, 0.9);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(x - 0.7, y - 0.1, 1.4, 0.1);
      ctx.fillRect(x - 0.12, y - 0.18, 0.24, 0.32);
      const near = Math.hypot(x - this.camera.x, y - this.camera.y) < CHESTS.openRange * 6;
      if (free) this.text('Ücretsiz', x, y - 0.7, 0.5, scale);
      else if (near && to.self) this.text(`${to.self.gold} / ${to.self.price} altın`, x, y - 0.7, 0.5, scale);
    }
    for (let i = 0; i < to.powers.length; i += POWER_STRIDE) {
      const x = to.powers[i]! / COORD_SCALE;
      const y = to.powers[i + 1]! / COORD_SCALE;
      const id = POWER_IDS[to.powers[i + 2]!]!;
      this.polygon(x, y, POWER_RADIUS * 1.3, 6, Math.PI / 6);
      ctx.fillStyle = POWER_COLORS[id];
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.1;
      ctx.stroke();
      this.text(POWERS[id].label, x, y - 0.85, 0.5, scale);
    }
    for (let i = 0; i < to.packs.length; i += PACK_STRIDE) {
      const x = to.packs[i]! / COORD_SCALE;
      const y = to.packs[i + 1]! / COORD_SCALE;
      const r = PACKS[to.packs[i + 2] === 1 ? 'large' : 'small'].radius * 1.3;
      ctx.fillStyle = '#f4f6f8';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = '#e0384a';
      ctx.fillRect(x - r * 0.7, y - r * 0.25, r * 1.4, r * 0.5);
      ctx.fillRect(x - r * 0.25, y - r * 0.7, r * 0.5, r * 1.4);
    }
  }

  private drawFlames(to: Snapshot, playerAt: (i: number) => { x: number; y: number }): void {
    const { ctx } = this;
    for (let i = 0; i < to.flames.length; i += FLAME_STRIDE) {
      const { x, y } = playerAt(to.flames[i]!);
      const angle = to.flames[i + 1]! / 100;
      const half = POWERS.flame.arc / 2;
      for (const [reach, color] of [[1, '#ff6a2a77'], [0.65, '#ffc04a88']] as const) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, POWERS.flame.range * reach * (0.94 + Math.random() * 0.06), angle - half, angle + half);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
  }

  private drawEnemies(from: Snapshot, to: Snapshot, t: number): void {
    const { ctx } = this;
    const before = indexById(from.enemies, ENEMY_STRIDE);
    for (let i = 0; i < to.enemies.length; i += ENEMY_STRIDE) {
      const flags = to.enemies[i + 1]!;
      const kind = ENEMY_KINDS[flags & (ENEMY_HIT_FLAG - 1)]!;
      if (kind === 'shielded' || kind === 'hive') continue;
      const o = before.get(to.enemies[i]!) ?? -1;
      const x = blend(from.enemies[o + 2], to.enemies[i + 2]!, o < 0 ? 1 : t);
      const y = blend(from.enemies[o + 3], to.enemies[i + 3]!, o < 0 ? 1 : t);
      const r = ENEMIES[kind].radius;
      if (kind === 'runner' || kind === 'swarm') this.polygon(x, y, r * 1.2, 3, -Math.PI / 2);
      else if (kind === 'weaver') this.polygon(x, y, r * 1.2, 4, 0);
      else if (kind === 'tank') this.polygon(x, y, r * 1.2, 4, Math.PI / 4);
      else this.circle(x, y, r);
      ctx.fillStyle = flags & ENEMY_HIT_FLAG ? '#ffffff' : flags & ENEMY_FROZEN_FLAG ? POWER_COLORS.freeze : ENEMY_COLORS[kind];
      ctx.fill();
      ctx.strokeStyle = '#0b0f13';
      ctx.lineWidth = 0.06;
      ctx.stroke();
    }
  }

  private drawMinibosses(from: Snapshot, to: Snapshot, t: number): void {
    const { ctx } = this;
    const before = indexById(from.minibosses, MINIBOSS_STRIDE);
    const kinds = new Map<number, number>();
    for (let i = 0; i < to.enemies.length; i += ENEMY_STRIDE) kinds.set(to.enemies[i]!, to.enemies[i + 1]!);
    for (let i = 0; i < to.minibosses.length; i += MINIBOSS_STRIDE) {
      const flags = kinds.get(to.minibosses[i]!);
      if (flags === undefined) continue; // off screen
      const kind = ENEMY_KINDS[flags & (ENEMY_HIT_FLAG - 1)]!;
      const o = before.get(to.minibosses[i]!) ?? -1;
      const x = blend(from.minibosses[o + 1], to.minibosses[i + 1]!, o < 0 ? 1 : t);
      const y = blend(from.minibosses[o + 2], to.minibosses[i + 2]!, o < 0 ? 1 : t);
      const r = ENEMIES[kind].radius;
      if (kind === 'hive') this.polygon(x, y, r, 6, 0);
      else this.circle(x, y, r);
      ctx.fillStyle = flags & ENEMY_HIT_FLAG ? '#ffffff' : ENEMY_COLORS[kind];
      ctx.fill();
      if (kind === 'shielded') {
        const facing = to.minibosses[i + 5]! / 100;
        ctx.beginPath();
        ctx.arc(x, y, r + 0.2, facing - Math.PI / 2, facing + Math.PI / 2);
        ctx.strokeStyle = '#dfe8f2';
        ctx.lineWidth = 0.3;
        ctx.stroke();
      }
      this.bar(x, y - r - 0.7, 2.6, to.minibosses[i + 3]! / to.minibosses[i + 4]!, '#d9483b');
    }
  }

  private bar(x: number, y: number, width: number, ratio: number, color: string): void {
    const { ctx } = this;
    ctx.fillStyle = '#000a';
    ctx.fillRect(x - width / 2, y, width, 0.22);
    ctx.fillStyle = color;
    ctx.fillRect(x - width / 2, y, width * Math.max(0, Math.min(1, ratio)), 0.22);
  }

  private drawBoss(from: Snapshot, to: Snapshot, t: number): void {
    const { ctx } = this;
    const b = to.boss!;
    const x = blend(from.boss?.x, b.x, t);
    const y = blend(from.boss?.y, b.y, t);
    const angle = b.angle / 100;
    if (b.state === 'windup') {
      const length = BOSS.charge.speed * BOSS.charge.duration;
      const half = ENEMIES.boss.radius;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = '#ff4a3a44';
      ctx.fillRect(0, -half, length + half, half * 2);
      ctx.restore();
    }
    this.circle(x, y, ENEMIES.boss.radius);
    ctx.fillStyle = b.state === 'windup' ? '#ff7a5c' : ENEMY_COLORS.boss;
    ctx.fill();
    ctx.strokeStyle = '#2a0d0d';
    ctx.lineWidth = 0.15;
    ctx.stroke();
    this.circle(x + Math.cos(angle) * 1.2, y + Math.sin(angle) * 1.2, 0.35);
    ctx.fillStyle = '#ffe9a8';
    ctx.fill();
  }

  private drawPlayer(at: { x: number; y: number }, to: Snapshot, i: number, name: string, scale: number): void {
    const { ctx } = this;
    const [, , hp, maxHp, status, bleed, revive] = to.players.slice(i * PLAYER_STRIDE) as [number, number, number, number, number, number, number];
    const color = PLAYER_COLORS[i % PLAYER_COLORS.length]!;
    ctx.globalAlpha = status === 0 ? 1 : status === 1 ? 0.7 : 0.25;
    this.circle(at.x, at.y, PLAYER.radius);
    ctx.fillStyle = status === 0 ? color : '#555c63';
    ctx.fill();
    ctx.strokeStyle = status === 0 ? '#ffffff' : color;
    ctx.lineWidth = 0.08;
    ctx.stroke();
    if (status === 0) this.bar(at.x, at.y + 0.7, 1.4, hp / maxHp, '#4fb866');
    if (status === 1) {
      ctx.globalAlpha = 1;
      this.circle(at.x, at.y, PLAYER.reviveRange);
      ctx.strokeStyle = '#ffffff66';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(at.x, at.y, PLAYER.reviveRange, -Math.PI / 2, -Math.PI / 2 + (revive / 100) * Math.PI * 2);
      ctx.strokeStyle = '#5fe08a';
      ctx.lineWidth = 0.2;
      ctx.stroke();
      this.text(`${Math.ceil(bleed / 10)} s`, at.x, at.y + 0.2, 0.55, scale);
    }
    this.text(name, at.x, at.y - 0.75, 0.5, scale);
    ctx.globalAlpha = 1;
  }

  /** Text is drawn in pixels, because sub-pixel font sizes in world units render badly. */
  private text(value: string, x: number, y: number, size: number, scale: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 / scale, 1 / scale);
    ctx.font = `600 ${Math.round(size * scale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2, size * scale * 0.18);
    ctx.lineJoin = 'round';
    ctx.strokeText(value, 0, 0);
    ctx.fillText(value, 0, 0);
    ctx.restore();
  }

  private drawShots(from: Snapshot, to: Snapshot, t: number): void {
    const { ctx } = this;
    const before = indexById(from.shots, SHOT_STRIDE);
    for (let i = 0; i < to.shots.length; i += SHOT_STRIDE) {
      const o = before.get(to.shots[i]!) ?? -1;
      const look = SHOT_LOOKS[to.shots[i + 1]!]!;
      const r = to.shots[i + 4]! / COORD_SCALE;
      const x = blend(from.shots[o + 2], to.shots[i + 2]!, o < 0 ? 1 : t);
      const y = blend(from.shots[o + 3], to.shots[i + 3]!, o < 0 ? 1 : t);
      if (look === 'spark' || look === 'hostile') {
        this.circle(x, y, r);
        ctx.fillStyle = look === 'hostile' ? '#ff5a4a' : '#ffe27a';
        ctx.fill();
        continue;
      }
      if (look === 'ring') {
        this.circle(x, y, r * 0.75);
        ctx.strokeStyle = '#ffd98a';
        ctx.lineWidth = r * 0.4;
        ctx.stroke();
        continue;
      }
      ctx.save();
      ctx.translate(x, y);
      if (look === 'knife') {
        const dx = to.shots[i + 2]! - (from.shots[o + 2] ?? to.shots[i + 2]!);
        const dy = to.shots[i + 3]! - (from.shots[o + 3] ?? to.shots[i + 3]!);
        ctx.rotate(o < 0 ? 0 : Math.atan2(dy, dx));
      } else ctx.rotate(performance.now() / 90);
      ctx.fillStyle = look === 'axe' ? '#d8b07a' : '#dfe9f2';
      ctx.beginPath();
      if (look === 'axe') {
        ctx.rect(-r, -r * 0.12, r * 2, r * 0.24); // handle
        ctx.fill();
        ctx.fillStyle = '#c3ced8';
        ctx.beginPath();
        ctx.arc(r * 0.6, 0, r * 0.6, -Math.PI / 2, Math.PI / 2);
      } else {
        const long = look === 'knife' ? Math.max(0.45, r * 1.6) : r;
        ctx.moveTo(long, 0);
        ctx.lineTo(0, long * 0.28);
        ctx.lineTo(-long, 0);
        ctx.lineTo(0, -long * 0.28);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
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
      ctx.globalAlpha = 1 - age / secondsOf(live);
      if (kind === 'arc') {
        const angle = raw[2]! / 100;
        const half = WEAPONS.chain.arc / 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, b, angle - half, angle + half);
        ctx.closePath();
        ctx.fillStyle = '#d7e3ee66';
        ctx.fill();
      } else if (kind === 'burst') {
        this.circle(x, y, a * (age / BURST_SECONDS));
        ctx.strokeStyle = POWER_COLORS[POWER_IDS[raw[3]!]!];
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else {
        const [x1, y1, x2, y2] = kind === 'jump' ? [x, y, a, b] : [x + 1, y - 8, x, y];
        const mx = (x1 + x2) / 2 + (y2 - y1) * 0.12;
        const my = (y1 + y2) / 2 - (x2 - x1) * 0.12;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(mx, my);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = '#a9e4ff';
        ctx.lineWidth = 0.18;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Edge arrows to teammates, minibosses, chests worth walking to and the boss when they are off screen. */
  private drawArrows(
    to: Snapshot, camera: { x: number; y: number }, scale: number, width: number, height: number, dpr: number,
    playerAt: (i: number) => { x: number; y: number },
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
      ctx.font = `600 ${13 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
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
