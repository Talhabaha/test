import * as C from "../shared/constants.ts";
import type { ArenaState, Player } from "../server/state.ts";
import type { Pose } from "./interpolation.ts";

const COLORS = [ // by slot
  "#ff6b6b", "#4dabf7", "#69db7c", "#da77f2", "#ffa94d", "#38d9a9",
];
const INK = "#2a1d0f";
const FONT = "system-ui, sans-serif";
const HUD_HEIGHT = 56; // px, strip above the arena

const PAD = 16;

/** Arena-to-CSS-pixel mapping: uniform scale, centered in the canvas. */
function viewport(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const scale = Math.min(width / (C.ARENA_WIDTH + 2 * PAD), height / (C.ARENA_HEIGHT + HUD_HEIGHT + 2 * PAD));
  return {
    scale,
    left: (width - C.ARENA_WIDTH * scale) / 2,
    top: (height - (C.ARENA_HEIGHT + HUD_HEIGHT) * scale) / 2 + HUD_HEIGHT * scale,
  };
}

export function toArena(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
  const { scale, left, top } = viewport(canvas);
  const box = canvas.getBoundingClientRect();
  return { x: (clientX - box.left - left) / scale, y: (clientY - box.top - top) / scale };
}

export function render(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  state: ArenaState,
  ownId: string,
  positionOf: (id: string) => Pose | undefined,
): void {
  const dpr = devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * dpr);
  const height = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const { scale, left, top } = viewport(canvas);
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, left * dpr, top * dpr);

  ctx.fillStyle = "#d9b77e"; // sand
  ctx.fillRect(0, 0, C.ARENA_WIDTH, C.ARENA_HEIGHT);
  ctx.strokeStyle = "#8c7f6d"; // stone wall
  ctx.lineWidth = 8;
  ctx.strokeRect(0, 0, C.ARENA_WIDTH, C.ARENA_HEIGHT);

  if (state.safeRadius < C.SAFE_RADIUS_START - 1) {
    // Everything outside the safe circle is deadly.
    ctx.beginPath();
    ctx.rect(0, 0, C.ARENA_WIDTH, C.ARENA_HEIGHT);
    ctx.arc(C.ARENA_WIDTH / 2, C.ARENA_HEIGHT / 2, state.safeRadius, 0, 2 * Math.PI, true);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "rgba(150, 30, 20, 0.6)";
    ctx.fillRect(0, 0, C.ARENA_WIDTH, C.ARENA_HEIGHT);
    ctx.restore();
  }

  for (const [id, player] of state.players.entries()) {
    if (player.action !== "dead") drawPlayer(ctx, player, COLORS[player.slot]!, positionOf(id) ?? player, id === ownId);
  }

  drawHud(ctx, state, ownId);
}

function drawPlayer(ctx: CanvasRenderingContext2D, player: Player, color: string, { x, y, aim }: Pose, own: boolean): void {
  const r = C.PLAYER_RADIUS;

  if (player.action === "attack") {
    // Same range and arc as the server-side hit test.
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, C.ATTACK_REACH, aim - C.ATTACK_HALF_ARC, aim + C.ATTACK_HALF_ARC);
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    ctx.fill();
  }

  ctx.globalAlpha = player.action === "roll" ? 0.45 : 1;
  ctx.fillStyle = color;
  disc(ctx, x, y, r);
  ctx.strokeStyle = own ? "#ffffff" : INK;
  ctx.lineWidth = own ? 4 : 2;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = INK; // aim marker
  disc(ctx, x + Math.cos(aim) * (r + 7), y + Math.sin(aim) * (r + 7), 4);

  if (player.action === "shield") {
    ctx.beginPath();
    ctx.arc(x, y, r + 12, aim - C.SHIELD_HALF_ARC, aim + C.SHIELD_HALF_ARC);
    ctx.strokeStyle = "#7a2e1d";
    ctx.lineWidth = 8;
    ctx.stroke();
  }

  // Health and name go below the player near the top edge.
  const side = y < 90 ? 1 : -1;
  const pip = 9;
  for (let i = 0; i < C.MAX_HP; i++) {
    ctx.fillStyle = i < player.hp ? "#2b8a3e" : "#a88f66";
    ctx.fillRect(x + (i - C.MAX_HP / 2) * (pip + 2) + 1, y + side * (r + 24) - 3, pip, 6);
  }
  text(ctx, player.name, x, y + side * (r + 42), 16, INK);
}

function drawHud(ctx: CanvasRenderingContext2D, state: ArenaState, ownId: string): void {
  const y = -HUD_HEIGHT / 2;
  const centerX = C.ARENA_WIDTH / 2;

  if (state.phase === "waiting") {
    text(ctx, `${C.MODES[state.mode].label}: rakip bekleniyor`, centerX, y, 22, "#e8ecf4");
    return;
  }
  if (state.phase !== "ended") {
    const draining = state.phase === "suddenDeath" && state.safeRadius <= C.SAFE_RADIUS_END;
    const left = draining ? 0 : state.secondsLeft;
    const seconds = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    text(ctx, seconds, 0, y, 30, left <= 10 ? "#ff9b9b" : "#e8ecf4", "left", 700);
    const alive = [...state.players.values()].filter((p) => p.action !== "dead").length;
    text(ctx, `Ayakta: ${alive}`, C.ARENA_WIDTH, y, 24, "#e8ecf4", "right");
    if (state.players.get(ownId)?.action === "dead") {
      text(ctx, "Arena dışındasın, sonraki turda dövüşeceksin", centerX, y, 22, "#ff9b9b");
    } else if (state.phase === "suddenDeath") {
      text(ctx, draining ? "SUDDEN DEATH: herkes saniyede 1 can kaybediyor" : "SUDDEN DEATH: çemberin içinde kal", centerX, y, 24, "#ff9b9b", "center", 700);
    } else if (state.safeRadius < C.SAFE_RADIUS_START - 1) {
      text(ctx, "Alan daralıyor, çemberin içinde kal", centerX, y, 22, "#ff9b9b");
    }
    return;
  }

  ctx.fillStyle = "rgba(18, 22, 31, 0.8)";
  ctx.fillRect(0, 0, C.ARENA_WIDTH, C.ARENA_HEIGHT);
  const title = state.winner ? `${state.winner} kazandı` : "Berabere";
  text(ctx, title, centerX, C.ARENA_HEIGHT / 2 - 40, 56, "#ffd23f", "center", 700);
  text(ctx, `Yeni tur ${state.secondsLeft} saniye sonra`, centerX, C.ARENA_HEIGHT / 2 + 40, 24, "#e8ecf4");
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
  ctx.fill();
}

function text(
  ctx: CanvasRenderingContext2D, value: string, x: number, y: number,
  size: number, color: string, align: CanvasTextAlign = "center", weight = 400,
): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}
