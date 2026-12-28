import { ITEMS, PLAYER } from '../shared/config.ts';
import type { ClientMessages, Snapshot, TeamMessage } from '../shared/protocol.ts';
import { groundPace } from '../shared/movement.ts';
import { COORD_SCALE, PLAYER_STRIDE, ZONE_STRIDE } from '../shared/protocol.ts';
import { prepareHud } from './hudArt.ts';
import { listenInput } from './input.ts';
import { SnapshotBuffer } from './interpolation.ts';
import { OwnMovement } from './ownMovement.ts';
import { join, rejoin, type GameRoom } from './online.ts'; // the solo build swaps this for solo.ts
import { FramePacer } from './pacer.ts';
import { MAX_ZOOM, Renderer } from './render.ts';
import { measure, report } from './timing.ts';
import {
  $, announceGains, buildCharacterButtons, buildGraphicsButtons, GRAPHICS, renderGraphics, type Graphics,
  renderCards, renderEnd, renderHud, renderLobby, setText, show,
} from './ui.ts';

const TOKEN_KEY = 'reconnectionToken';
const NAME_KEY = 'playerName';

// Browsers may refuse storage, for example inside a sandboxed frame. The game works without it.
function store(area: 'localStorage' | 'sessionStorage', key: string, value: string | null): void {
  try {
    if (value === null) window[area].removeItem(key);
    else window[area].setItem(key, value);
  } catch {
    // Nothing is remembered then.
  }
}

function stored(area: 'localStorage' | 'sessionStorage', key: string): string | null {
  try {
    return window[area].getItem(key);
  } catch {
    return null;
  }
}

prepareHud();
const renderer = new Renderer($<HTMLCanvasElement>('game'));
const buffer = new SnapshotBuffer();
const own = new OwnMovement();
/** Index of this player in the team while on their feet, otherwise -1. */
let ownIndex = -1;
let ownSpeed: number = PLAYER.speed;
const GRAPHICS_KEY = 'graphics';
/** Canvas pixels per picture pixel. Only how sharp the picture is: everyone plays the same game. */
const ZOOM_OF: Record<Graphics, number> = renderer.accelerated
  ? { low: 2, medium: 3, high: MAX_ZOOM } // at 1 the world visibly moves in jumps of one coarse pixel
  : { low: 1, medium: 2, high: MAX_ZOOM };
let graphics: Graphics = matchMedia('(pointer: coarse)').matches ? 'low' : 'high';
const pacer = new FramePacer(ZOOM_OF[graphics]);

let room: GameRoom | null = null;
let team: TeamMessage | null = null;

function send<K extends keyof ClientMessages>(type: K, payload: ClientMessages[K]): void {
  room?.send(type, payload);
}

function enter(joined: GameRoom): void {
  room = joined;
  store('sessionStorage', TOKEN_KEY, joined.reconnectionToken);

  joined.onMessage('team', (message: TeamMessage) => {
    team = message;
    if (message.inGame) show('game');
    else {
      buffer.clear();
      show('lobby');
      renderLobby(message, joined.sessionId);
    }
  });
  joined.onMessage('snap', (snap: Snapshot) => {
    if (!team?.inGame) return;
    buffer.push(snap);
    followServer(snap, team, joined.sessionId);
    renderer.addEffects(snap.effects);
    if (snap.self) renderer.addGains(snap.self.gains);
    const shown = team;
    measure('hud', () => {
      renderHud(snap, shown, joined.sessionId);
      announceGains(snap);
      renderCards(snap, (index) => send('choose', index), () => send('reroll', null));
      renderEnd(snap, shown);
    });
  });
  joined.onDrop(() => {
    setText('notice', 'Bağlantı koptu, yeniden bağlanılıyor...');
  });
  joined.onReconnect(() => store('sessionStorage', TOKEN_KEY, joined.reconnectionToken));
  joined.onLeave(() => {
    room = team = null;
    buffer.clear();
    store('sessionStorage', TOKEN_KEY, null);
    show('menu');
    $('error').textContent = 'Sunucuyla bağlantı kesildi.';
  });
  send('hello', null);
  sendOrientation();
}

function followServer(snap: Snapshot, { players }: TeamMessage, id: string): void {
  const index = players.findIndex((p) => p.id === id);
  const [x, y, , , status] = snap.players.slice(index * PLAYER_STRIDE);
  if (index < 0 || index !== snap.view || x === undefined || y === undefined || status !== 0) {
    ownIndex = -1;
    own.reset();
    return;
  }
  ownIndex = index;
  const level = players[index]!.items.find(([item]) => item === 'speed')?.[1] ?? 0;
  ownSpeed = PLAYER.speed * (1 + level * ITEMS.speed.step);
  own.reconcile(x / COORD_SCALE, y / COORD_SCALE);
}

/** Puddles that slow players down. */
function inkIn({ zones }: Snapshot): { x: number; y: number; radius: number }[] {
  const ink = [];
  for (let i = 0; i < zones.length; i += ZONE_STRIDE) {
    if (zones[i + 1] === 3) ink.push({ x: zones[i + 2]! / COORD_SCALE, y: zones[i + 3]! / COORD_SCALE, radius: zones[i + 4]! / COORD_SCALE });
  }
  return ink;
}

function sendOrientation(): void {
  send('portrait', innerHeight > innerWidth);
}
addEventListener('resize', sendOrientation);

$<HTMLInputElement>('name').value = stored('localStorage', NAME_KEY) ?? '';
const joinButton = $('join').querySelector('button')!;
// Not a form: sandboxed frames may block submitting one.
$('name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinButton.click();
});
joinButton.onclick = async () => {
  const name = $<HTMLInputElement>('name').value;
  store('localStorage', NAME_KEY, name);
  $('error').textContent = '';
  joinButton.disabled = true;
  try {
    enter(await join(name));
    joinButton.blur();
  } catch (error) {
    console.error(error);
    $('error').textContent = 'Sunucuya bağlanılamadı. Sunucunun çalıştığını kontrol et.';
  } finally {
    joinButton.disabled = false;
  }
};

function chooseGraphics(choice: Graphics): void {
  graphics = choice;
  pacer.choose(ZOOM_OF[choice], choice === 'low');
  store('localStorage', GRAPHICS_KEY, choice);
  renderGraphics(choice);
}
buildGraphicsButtons(chooseGraphics, () => graphics);
const remembered = GRAPHICS.find((g) => g === stored('localStorage', GRAPHICS_KEY));
if (remembered) chooseGraphics(remembered);
else renderGraphics(graphics);

buildCharacterButtons((character) => send('profile', { character }));
$('start').onclick = () => send('start', null);
$('again').onclick = () => send('lobby', null);
listenInput($('game'), $('stick'), (x, y) => {
  own.steer(x, y);
  send('input', [x, y]);
}, (index) => send('choose', index), () => send('reroll', null));

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  if (!pacer.due(now, renderer.zoom)) return;
  if (renderer.maxZoom !== pacer.detail) {
    renderer.maxZoom = pacer.detail;
    // The detail may also have dropped by itself, so the setting shows what is really used.
    graphics = GRAPHICS.find((g) => ZOOM_OF[g] >= pacer.detail) ?? 'high';
    renderGraphics(graphics);
  }
  const line = report(now);
  if (line) setText('fps', line);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const view = buffer.sample(dt);
  if (!view || !team) return;
  const { phase, boss } = buffer.latest!;
  const walking = phase === 'run' || phase === 'boss';
  if (walking) own.step(dt, ownSpeed * groundPace(own.x, own.y, inkIn(buffer.latest!)), boss !== undefined);
  const self = ownIndex < 0 ? null : { index: ownIndex, x: own.x, y: own.y, angle: walking ? own.angle : null };
  const players = team;
  measure('draw', () => renderer.draw(view.from, view.to, view.t, players, dt, self));
}
requestAnimationFrame(frame);

// After a page refresh, take the old seat back if it is still held.
const token = stored('sessionStorage', TOKEN_KEY);
if (token) {
  store('sessionStorage', TOKEN_KEY, null);
  rejoin(token).then(enter, () => {});
}
