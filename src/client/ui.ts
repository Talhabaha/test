import { BASE_WEAPON_IDS, CHARACTERS, CHARACTER_IDS, EVOLUTIONS, ITEMS, WEAPONS, type CharacterId } from '../shared/config.ts';
import { PLAYER_STRIDE, type Snapshot, type TeamMessage } from '../shared/protocol.ts';
import { pictureElement } from './art/sprites.ts';
import { PLAYER_COLORS } from './render.ts';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function element(tag: string, text: string, className = ''): HTMLElement {
  const e = document.createElement(tag);
  e.textContent = text; // names come from other players, so never as HTML
  e.className = className;
  return e;
}

export function show(screen: 'menu' | 'lobby' | 'game'): void {
  $('menu').hidden = screen !== 'menu';
  $('lobby').hidden = screen !== 'lobby';
  $('hud').hidden = screen !== 'game';
  if (screen !== 'game') $('cards').hidden = $('end').hidden = true;
}

export function buildCharacterButtons(onPick: (id: CharacterId) => void): void {
  for (const id of CHARACTER_IDS) {
    const c = CHARACTERS[id];
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = id;
    button.append(element('strong', c.label), element('span', c.perk), element('span', `Silah: ${WEAPONS[c.weapon].label}`));
    button.onclick = () => onPick(id);
    $('characters').append(button);
  }
}

export const GRAPHICS = ['low', 'medium', 'high'] as const;
export type Graphics = (typeof GRAPHICS)[number];
const GRAPHICS_LABELS: Record<Graphics, string> = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };

/** Three buttons in the lobby, and one during the run that steps through the choices. */
export function buildGraphicsButtons(onPick: (choice: Graphics) => void, current: () => Graphics): void {
  for (const choice of GRAPHICS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = choice;
    button.textContent = GRAPHICS_LABELS[choice];
    button.onclick = () => onPick(choice);
    $('graphics').append(button);
  }
  $('graphics-quick').onclick = () => {
    onPick(GRAPHICS[(GRAPHICS.indexOf(current()) + 1) % GRAPHICS.length]!);
    $('graphics-quick').blur(); // keys go on steering
  };
}

export function renderGraphics(choice: Graphics): void {
  for (const button of $('graphics').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.id === choice));
  }
  $('graphics-quick').textContent = `Grafik: ${GRAPHICS_LABELS[choice]}`;
}

export function renderLobby(team: TeamMessage, selfId: string): void {
  const self = team.players.find((p) => p.id === selfId);
  for (const button of $('characters').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.id === self?.character));
  }
  $('lobby-team').replaceChildren(
    ...team.players.map((p, i) => {
      const notes = [p.id === team.hostId && 'başlatan', p.id === selfId && 'sen', !p.connected && 'bağlantı koptu'].filter(Boolean);
      const li = element('li', `${p.name}: ${CHARACTERS[p.character].label}${notes.length ? ` (${notes.join(', ')})` : ''}`);
      li.style.color = PLAYER_COLORS[i % PLAYER_COLORS.length]!;
      return li;
    }),
  );
  const start = $<HTMLButtonElement>('start');
  start.disabled = selfId !== team.hostId;
  start.textContent = start.disabled ? 'Lobiyi kuranın başlatması bekleniyor' : 'Başlat';
}

const shownHud = new Map<string, string>();
/** Rebuilds a part of the HUD only when its data changed: doing it 20 times a second is heavy for phones. */
function whenChanged(part: string, data: unknown, build: () => void): void {
  const key = JSON.stringify(data);
  if (shownHud.get(part) === key) return;
  shownHud.set(part, key);
  build();
}

export function setText(id: string, text: string): void {
  whenChanged(id, text, () => ($(id).textContent = text));
}

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function renderHud(snap: Snapshot, team: TeamMessage, selfId: string): void {
  whenChanged('xp', [snap.xp, snap.xpNeeded, !snap.boss], () => {
    $('xp-fill').style.transform = `scaleX(${snap.boss ? 1 : Math.min(1, snap.xp / snap.xpNeeded)})`;
  });
  setText('xp-text', snap.boss ? `Level ${snap.level}` : `Level ${snap.level} (${snap.xp} / ${snap.xpNeeded} XP)`);
  setText('clock', formatClock(snap.clock));
  $('boss').hidden = !snap.boss;
  if (snap.boss) {
    $('boss-fill').style.width = `${(snap.boss.hp / snap.boss.maxHp) * 100}%`;
    $('boss').classList.toggle('safe', snap.boss.safe);
  }

  const rows = team.players.map((p, i) => {
    const [hp = 0, maxHp = 1, status = 2, bleed = 0] = snap.players.slice(i * PLAYER_STRIDE + 2);
    return { name: p.name, connected: p.connected, hp, maxHp, status, bleed: Math.ceil(bleed / 10) };
  });
  whenChanged('team', rows, () => $('team').replaceChildren(
    ...rows.map((p, i) => {
      const { hp, maxHp, status, bleed } = p;
      const state = !p.connected ? 'bağlantı koptu' : status === 2 ? 'öldü' : status === 1 ? `yerde, ${bleed} s` : `${hp} / ${maxHp}`;
      const li = element('li', `${p.name}: ${state}`, status === 2 ? 'out' : '');
      li.style.color = PLAYER_COLORS[i % PLAYER_COLORS.length]!;
      const bar = element('div', '', 'bar');
      const fill = document.createElement('div');
      fill.style.width = `${status === 0 ? (hp / maxHp) * 100 : 0}%`;
      bar.append(fill);
      li.append(bar);
      return li;
    }),
  ));

  const selfIndex = team.players.findIndex((p) => p.id === selfId);
  const { weapons = [], items = [] } = team.players[selfIndex] ?? {};
  whenChanged('weapons', weapons, () => $('weapons').replaceChildren(
    ...weapons.map(([id, level]) =>
      element('li', (BASE_WEAPON_IDS as readonly string[]).includes(id) ? `${WEAPONS[id].label} ${level}` : `★ ${WEAPONS[id].label}`),
    ),
  ));

  whenChanged('items', items, () => $('items').replaceChildren(
    ...items.map(([id, level]) => {
      const row = element('li', `${level}/${ITEMS[id].max}`);
      row.title = ITEMS[id].label;
      row.append(pictureElement(`item/${id}`));
      return row;
    }),
  ));
  setText('gold', snap.self && !snap.boss ? `${snap.self.gold} altın, sıradaki sandık ${snap.self.price}` : '');

  const status = snap.players[selfIndex * PLAYER_STRIDE + 4];
  const over = snap.phase === 'won' || snap.phase === 'lost';
  setText('notice', over || !status
    ? ''
    : status === 1
      ? 'Yere düştün. Bir arkadaşın yanında 3 saniye durursa kalkarsın.'
      : snap.boss
        ? 'Öldün. Takımını izliyorsun.'
        : 'Öldün. Silah seçmeye devam et, boss başlayınca yarım canla döneceksin.');
}

/** Short notices for items just received. Called once per snapshot, since each gain is sent once. */
export function announceGains(snap: Snapshot): void {
  for (const [id, level] of snap.self?.gains ?? []) {
    const notice = element('li', '');
    notice.append(pictureElement(`item/${id}`), `${ITEMS[id].label} ${level}/${ITEMS[id].max}: ${ITEMS[id].text}`);
    $('gains').append(notice);
    setTimeout(() => notice.remove(), 3500);
  }
}

let shownCards = '';
let shownAt = 0;
const TAP_GUARD_MS = 350; // a thumb landing to steer must not pick the card that just appeared there

export function renderCards(snap: Snapshot, onPick: (index: number) => void): void {
  const { choice } = snap;
  $('cards').hidden = !choice;
  if (!choice) {
    shownCards = '';
    return;
  }
  $('cards-level').textContent = String(snap.level);
  $('cards-left').textContent = choice.picked === null ? `${(snap.choiceLeft ?? 0).toFixed(1)} s` : 'seçildi, takım bekleniyor';
  const key = JSON.stringify([snap.level, choice]);
  if (key === shownCards) return; // rebuilding every tick would swallow clicks
  if (!shownCards) shownAt = performance.now();
  shownCards = key;
  $('card-list').replaceChildren(
    ...choice.cards.map(([id, level], i) => {
      const evolution = EVOLUTIONS.find((e) => e.from.includes(id))!;
      const partner = evolution.from.find((part) => part !== id)!;
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = choice.picked !== null;
      button.setAttribute('aria-pressed', String(choice.picked === i));
      button.append(
        element('strong', `${i + 1}. ${WEAPONS[id].label} ${level === 1 ? '(yeni)' : `seviye ${level}`}`),
        element('span', WEAPONS[id].text),
        element('span', `Eşi: ${WEAPONS[partner].label}`),
      );
      button.onclick = () => {
        if (performance.now() - shownAt > TAP_GUARD_MS) onPick(i);
      };
      return button;
    }),
  );
}

export function renderEnd(snap: Snapshot, team: TeamMessage): void {
  const over = snap.phase === 'won' || snap.phase === 'lost';
  $('end').hidden = !over;
  if (!over) return;
  const winners = team.players.filter((_, i) => snap.players[i * PLAYER_STRIDE + 4] === 0).map((p) => p.name);
  $('end-title').textContent = snap.phase === 'won' ? 'Boss öldü' : 'Tur kaybedildi';
  $('end-text').textContent = snap.phase === 'won'
    ? `Kazananlar: ${winners.join(', ')}. Süre ${formatClock(snap.clock)}.`
    : `Ayakta kimse kalmadı. Süre ${formatClock(snap.clock)}, level ${snap.level}.`;
}
