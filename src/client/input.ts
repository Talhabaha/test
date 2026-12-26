const DIRECTIONS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

const STICK_RADIUS = 56;
const STICK_DEAD_ZONE = 10; // px
const STICK_DIRECTIONS = 32; // fewer changes to send, still smooth to steer

/** A joystick that appears wherever a finger lands on the game. */
function listenStick(surface: HTMLElement, stick: HTMLElement, onMove: (x: number, y: number) => void): void {
  const knob = stick.firstElementChild as HTMLElement;
  let finger: number | null = null;
  let originX = 0;
  let originY = 0;

  surface.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || finger !== null) return;
    e.preventDefault();
    finger = e.pointerId;
    surface.setPointerCapture(finger);
    [originX, originY] = [e.clientX, e.clientY];
    stick.style.left = `${originX}px`;
    stick.style.top = `${originY}px`;
    knob.style.transform = '';
    stick.hidden = false;
  });
  surface.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return;
    const dx = e.clientX - originX;
    const dy = e.clientY - originY;
    const distance = Math.hypot(dx, dy);
    const shown = Math.min(1, STICK_RADIUS / Math.max(1, distance));
    knob.style.transform = `translate(${dx * shown}px, ${dy * shown}px)`;
    if (distance < STICK_DEAD_ZONE) return onMove(0, 0);
    const step = (Math.PI * 2) / STICK_DIRECTIONS;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    onMove(Math.cos(angle), Math.sin(angle));
  });
  const release = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    finger = null;
    stick.hidden = true;
    onMove(0, 0);
  };
  surface.addEventListener('pointerup', release);
  surface.addEventListener('pointercancel', release);
}

export function listenInput(
  surface: HTMLElement, stick: HTMLElement, onMove: (x: number, y: number) => void, onCard: (index: number) => void,
): void {
  const held = new Set<string>();
  let last = '0,0';

  const move = (x: number, y: number) => {
    if (`${x},${y}` === last) return;
    last = `${x},${y}`;
    onMove(x, y);
  };
  listenStick(surface, stick, move);

  const update = () => {
    let x = 0;
    let y = 0;
    for (const code of held) {
      x += DIRECTIONS[code]![0];
      y += DIRECTIONS[code]![1];
    }
    move(Math.sign(x), Math.sign(y));
  };

  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code in DIRECTIONS) {
      e.preventDefault();
      held.add(e.code);
      update();
    } else if (!e.repeat && /^(Digit|Numpad)[1-3]$/.test(e.code)) onCard(Number(e.code.at(-1)) - 1);
  });
  addEventListener('keyup', (e) => {
    if (held.delete(e.code)) update();
  });
  addEventListener('blur', () => {
    held.clear();
    update();
  });
}
