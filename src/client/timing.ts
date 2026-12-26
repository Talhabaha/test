/** Where the time of a second went on this device, for the line in the corner of the screen. */
type Part = 'rules' | 'draw' | 'hud';

let spent: Record<Part, number> = { rules: 0, draw: 0, hud: 0 };
let ours = 0; // milliseconds of our own code since the last picture
let frames = 0;
let longest = 0;
let oursInLongest = 0;
let started = 0;
let last = 0;

export function measure<T>(part: Part, work: () => T): T {
  const before = performance.now();
  const result = work();
  const ms = performance.now() - before;
  spent[part] += ms;
  ours += ms;
  return result;
}

/**
 * Call before every picture; now is the time of the screen refresh. Once a second returns the numbers for the last one:
 * milliseconds per picture for each part, and the longest wait between two pictures with our own share of it.
 * A long wait with a small share means that the browser or the graphics chip was slow, not the game's code.
 */
export function report(now: number): string | null {
  const gap = now - last;
  last = now;
  if (gap > 400) { // hidden page
    reset(now);
    return null;
  }
  frames++;
  if (gap > longest) {
    longest = gap;
    oursInLongest = ours;
  }
  ours = 0;
  if (now - started < 1000) return null;
  const each = (part: Part) => (spent[part] / frames).toFixed(1);
  const line = `${Math.round((frames * 1000) / (now - started))} fps, kural ${each('rules')}, çizim ${each('draw')}, arayüz ${each('hud')} ms, en uzun ${Math.round(longest)} (oyun ${Math.round(oursInLongest)}) ms`;
  reset(now);
  return line;
}

function reset(now: number): void {
  spent = { rules: 0, draw: 0, hud: 0 };
  frames = longest = oursInLongest = ours = 0;
  started = now;
}
