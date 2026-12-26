import { INPUT_RATE_MS, type InputMessage } from "../shared/constants.ts";

// Physical key codes, so WASD works on every keyboard layout.
const MOVE: Record<string, readonly [number, number]> = {
  KeyW: [0, -1],
  KeyS: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
};
const LEFT_BUTTON = 0;
const RIGHT_BUTTON = 2;

/**
 * Samples keyboard and mouse at a fixed rate and sends only changed input.
 * Returns a function that detaches everything.
 */
export function trackInput(
  canvas: HTMLCanvasElement,
  aimAt: (clientX: number, clientY: number) => number,
  send: (input: InputMessage) => void,
): () => void {
  const keys = new Set<string>();
  const mouse = { x: 0, y: 0 };
  let attack = false;
  let shield = false;
  // Latched until the next send, so a press shorter than the period is not lost.
  let attackPressed = false;
  let rollPressed = false;
  let last = "";

  const flush = () => {
    let dx = 0;
    let dy = 0;
    for (const code of keys) {
      dx += MOVE[code]![0];
      dy += MOVE[code]![1];
    }
    const input: InputMessage = {
      dx,
      dy, // the server normalizes diagonals
      aim: Math.round(aimAt(mouse.x, mouse.y) * 1000) / 1000,
      attack: attack || attackPressed,
      shield,
      roll: rollPressed,
    };
    attackPressed = rollPressed = false;
    const key = JSON.stringify(input);
    if (key === last) return;
    last = key;
    send(input);
  };

  const controller = new AbortController();
  const { signal } = controller;
  addEventListener("keydown", (e) => {
    if (e.key === "Shift") {
      if (!e.repeat) rollPressed = true;
    } else if (e.code in MOVE && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      keys.add(e.code);
    }
  }, { signal });
  addEventListener("keyup", (e) => keys.delete(e.code), { signal });
  addEventListener("mousemove", (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  }, { signal });
  canvas.addEventListener("mousedown", (e) => {
    if (e.button === LEFT_BUTTON) attack = attackPressed = true;
    if (e.button === RIGHT_BUTTON) shield = true;
  }, { signal });
  // On window, so releasing outside the canvas counts too.
  addEventListener("mouseup", (e) => {
    if (e.button === LEFT_BUTTON) attack = false;
    if (e.button === RIGHT_BUTTON) shield = false;
  }, { signal });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
  // Releases are not delivered to an unfocused window; let go of everything.
  addEventListener("blur", () => {
    keys.clear();
    attack = shield = attackPressed = rollPressed = false;
  }, { signal });

  const timer = setInterval(flush, INPUT_RATE_MS);
  return () => {
    clearInterval(timer);
    controller.abort();
  };
}
