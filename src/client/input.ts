const DIRECTIONS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

const STICK_RADIUS = 56;
const STICK_DEAD_ZONE = 6; // px
const STICK_DIRECTIONS = 64; // fewer changes to send, still smooth to steer

interface Point {
  x: number;
  y: number;
}

/** Direction for a finger, and the joystick's centre: it is dragged along, so turning back works at once. */
export function stickVector(origin: Point, finger: Point): Point & { origin: Point } {
  const dx = finger.x - origin.x;
  const dy = finger.y - origin.y;
  const distance = Math.hypot(dx, dy);
  if (distance < STICK_DEAD_ZONE) return { x: 0, y: 0, origin };
  const step = (Math.PI * 2) / STICK_DIRECTIONS;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const drag = Math.max(0, 1 - STICK_RADIUS / distance);
  return { x: Math.cos(angle), y: Math.sin(angle), origin: { x: origin.x + dx * drag, y: origin.y + dy * drag } };
}

/** A joystick that appears wherever a finger lands on the game. */
function listenStick(surface: HTMLElement, stick: HTMLElement, onMove: (x: number, y: number) => void): void {
  const knob = stick.firstElementChild as HTMLElement;
  let finger: number | null = null;
  let origin: Point = { x: 0, y: 0 };
  const place = () => {
    stick.style.left = `${origin.x}px`;
    stick.style.top = `${origin.y}px`;
  };

  surface.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || finger !== null) return;
    e.preventDefault();
    finger = e.pointerId;
    surface.setPointerCapture(finger);
    origin = { x: e.clientX, y: e.clientY };
    place();
    knob.style.transform = '';
    stick.hidden = false;
  });
  surface.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return;
    const direction = stickVector(origin, { x: e.clientX, y: e.clientY });
    origin = direction.origin;
    place();
    knob.style.transform = `translate(${e.clientX - origin.x}px, ${e.clientY - origin.y}px)`;
    onMove(direction.x, direction.y);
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
  surface: HTMLElement, stick: HTMLElement, onMove: (x: number, y: number) => void, onCard: (index: number) => void, onReroll: () => void,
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
    else if (!e.repeat && e.code === 'KeyR') onReroll();
  });
  addEventListener('keyup', (e) => {
    if (held.delete(e.code)) update();
  });
  addEventListener('blur', () => {
    held.clear();
    update();
  });
}
