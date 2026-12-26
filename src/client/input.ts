const DIRECTIONS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export function listenInput(onMove: (x: number, y: number) => void, onCard: (index: number) => void): void {
  const held = new Set<string>();
  let last = '0,0';

  const update = () => {
    let x = 0;
    let y = 0;
    for (const code of held) {
      x += DIRECTIONS[code]![0];
      y += DIRECTIONS[code]![1];
    }
    x = Math.sign(x);
    y = Math.sign(y);
    if (`${x},${y}` === last) return;
    last = `${x},${y}`;
    onMove(x, y);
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
