import { Client, type Room } from '@colyseus/sdk';
import { ROOM_NAME, type ClientMessages, type Snapshot, type TeamMessage } from '../shared/protocol.ts';
import { listenInput } from './input.ts';
import { SnapshotBuffer } from './interpolation.ts';
import { Renderer } from './render.ts';
import { $, announceGains, buildCharacterButtons, renderCards, renderEnd, renderHud, renderLobby, show } from './ui.ts';

const TOKEN_KEY = 'reconnectionToken';
const NAME_KEY = 'playerName';

const endpoint = import.meta.env.DEV ? `http://${location.hostname}:2567` : location.origin;
const client = new Client(endpoint);
const renderer = new Renderer($<HTMLCanvasElement>('game'));
const buffer = new SnapshotBuffer();

let room: Room | null = null;
let team: TeamMessage | null = null;

function send<K extends keyof ClientMessages>(type: K, payload: ClientMessages[K]): void {
  room?.send(type, payload);
}

function enter(joined: Room): void {
  room = joined;
  sessionStorage.setItem(TOKEN_KEY, joined.reconnectionToken);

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
    renderer.addEffects(snap.effects);
    renderHud(snap, team, joined.sessionId);
    announceGains(snap);
    renderCards(snap, (index) => send('choose', index));
    renderEnd(snap, team);
  });
  joined.onDrop(() => {
    $('notice').textContent = 'Bağlantı koptu, yeniden bağlanılıyor...';
  });
  joined.onReconnect(() => sessionStorage.setItem(TOKEN_KEY, joined.reconnectionToken));
  joined.onLeave(() => {
    room = team = null;
    buffer.clear();
    sessionStorage.removeItem(TOKEN_KEY);
    show('menu');
    $('error').textContent = 'Sunucuyla bağlantı kesildi.';
  });
  send('hello', null);
}

$<HTMLInputElement>('name').value = localStorage.getItem(NAME_KEY) ?? '';
$('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('join').querySelector('button')!;
  const name = $<HTMLInputElement>('name').value;
  localStorage.setItem(NAME_KEY, name);
  $('error').textContent = '';
  button.disabled = true;
  try {
    enter(await client.joinOrCreate(ROOM_NAME, { name }));
    button.blur();
  } catch (error) {
    console.error(error);
    $('error').textContent = 'Sunucuya bağlanılamadı. Sunucunun çalıştığını kontrol et.';
  } finally {
    button.disabled = false;
  }
});

buildCharacterButtons((character) => send('profile', { character }));
$('start').onclick = () => send('start', null);
$('again').onclick = () => send('lobby', null);
listenInput((x, y) => send('input', [x, y]), (index) => send('choose', index));

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const view = buffer.sample(dt);
  if (view && team) renderer.draw(view.from, view.to, view.t, team, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// After a page refresh, take the old seat back if it is still held.
const token = sessionStorage.getItem(TOKEN_KEY);
if (token) {
  sessionStorage.removeItem(TOKEN_KEY);
  client.reconnect(token).then(enter, () => {});
}
