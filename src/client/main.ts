import { ColyseusSDK, type Room } from "@colyseus/sdk";
import { MODES, NAME_MAX_LENGTH, SERVER_PORT } from "../shared/constants.ts";
import type { ArenaState } from "../server/state.ts";
import { trackInput } from "./input.ts";
import { Interpolator, type Pose } from "./interpolation.ts";
import { render, toArena } from "./render.ts";

const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const ctx = canvas.getContext("2d")!;
const form = document.querySelector<HTMLFormElement>("#join")!;
const nameInput = document.querySelector<HTMLInputElement>("#name")!;
const button = form.querySelector("button")!;
const error = document.querySelector<HTMLElement>("#error")!;
nameInput.maxLength = NAME_MAX_LENGTH;

const modeList = document.querySelector<HTMLElement>("#modes")!;
Object.entries(MODES).forEach(([mode, { label }], index) => {
  const option = document.createElement("label");
  const radio = document.createElement("input");
  Object.assign(radio, { type: "radio", name: "mode", value: mode, checked: index === 0 });
  option.append(radio, label);
  modeList.append(option);
});

// Vite serves the page in development; the game server serves it in production.
const endpoint = import.meta.env.DEV ? `http://${location.hostname}:${SERVER_PORT}` : location.origin;
const sdk = new ColyseusSDK(endpoint);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  error.textContent = "";
  try {
    const mode = String(new FormData(form).get("mode"));
    play(await sdk.joinOrCreate<ArenaState>(mode, { name: nameInput.value }));
    form.hidden = true;
    nameInput.blur();
  } catch (cause) {
    console.error("Join failed", cause);
    error.textContent = "Sunucuya bağlanılamadı. Sunucunun çalıştığını kontrol edip yeniden dene.";
  } finally {
    button.disabled = false;
  }
});

function play(room: Room<any, ArenaState>): void {
  // A dropped player loses their place at once, so rejoining goes through the form.
  room.reconnection.enabled = false;
  const interpolator = new Interpolator();
  let frame = 0;

  room.onStateChange((state) => {
    const poses = new Map<string, Pose>();
    state.players.forEach((p, id) => poses.set(id, { x: p.x, y: p.y, aim: p.aim }));
    interpolator.push(performance.now(), poses);
  });

  const aimAt = (clientX: number, clientY: number) => {
    const own = interpolator.sample(room.sessionId, performance.now());
    if (!own) return 0;
    const target = toArena(canvas, clientX, clientY);
    return Math.atan2(target.y - own.y, target.x - own.x);
  };
  const stopInput = trackInput(canvas, aimAt, (input) => room.send("input", input));
  const draw = () => {
    if (room.state?.players) {
      const now = performance.now();
      render(canvas, ctx, room.state, room.sessionId, (id) => interpolator.sample(id, now));
    }
    frame = requestAnimationFrame(draw);
  };
  draw();

  room.onError((code, message) => console.error("Room error", code, message));
  room.onLeave(() => {
    stopInput();
    cancelAnimationFrame(frame);
    form.hidden = false;
    error.textContent = "Bağlantı kesildi. Yeniden katılabilirsin.";
  });
}
