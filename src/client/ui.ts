import { BASE_WEAPON_IDS, CHARACTERS, CHARACTER_IDS, EVOLUTIONS, ITEMS, PLAYER, RARITIES, RUN, WEAPONS, WEAPON_MAX_LEVEL, type CharacterId } from '../shared/config.ts';
import { PLAYER_STRIDE, type Snapshot, type TeamMessage } from '../shared/protocol.ts';
import { pictureElement } from './art/sprites.ts';
import { portrait, weaponIcon } from './hudArt.ts';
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

const isBase = (id: string) => (BASE_WEAPON_IDS as readonly string[]).includes(id);

/** What this player carries, for the hints on the level-up cards. */
let carried: readonly string[] = [];

/** fresh marks the last lit one, for a level about to be gained. */
function pips(level: number, max: number, fresh = false): HTMLElement {
  const row = element('div', '', 'pips');
  for (let i = 0; i < max; i++) row.append(element('i', '', i >= level ? '' : fresh && i === level - 1 ? 'new' : 'on'));
  return row;
}

interface Row {
  name: string;
  character: CharacterId;
  color: number;
  connected: boolean;
  hp: number;
  maxHp: number;
  status: number;
  bleed: number;
}

/** A player as a head in a lifebuoy with a health bar beside it. */
function badge(tag: string, p: Row, own: boolean): HTMLElement {
  const share = p.status === 0 ? p.hp / p.maxHp : 0;
  const state = !p.connected ? 'bağlantı koptu' : p.status === 2 ? 'öldü' : p.status === 1 ? `yerde ${p.bleed} s` : own ? `${p.hp}/${p.maxHp}` : '';
  const root = element(tag, '', `badge${p.status === 2 || !p.connected ? ' out' : ''}`);
  const ring = element('div', '', 'ring');
  ring.append(portrait(p.character, p.color));
  const bar = element('div', '', `bar${share > 0.5 ? '' : share > 0.25 ? ' mid' : ' low'}`);
  const fill = document.createElement('div');
  fill.style.transform = `translateX(${(share - 1) * 100}%)`;
  bar.append(fill);
  if (own) bar.append(element('span', state));
  else {
    const name = element('div', '', 'name');
    name.append(element('span', p.name), element('b', state));
    name.style.color = PLAYER_COLORS[p.color]!;
    root.append(name);
  }
  root.append(ring, bar);
  return root;
}

export function renderHud(snap: Snapshot, team: TeamMessage, selfId: string): void {
  const { boss } = snap;
  // The sea at the top is the way to the next level, and during the boss fight the boss's health.
  const share = Math.max(0, Math.min(1, boss ? boss.hp / boss.maxHp : snap.xp / snap.xpNeeded));
  whenChanged('voyage', [share.toFixed(3), !boss, boss?.safe], () => {
    $('ship').style.transform = `translateX(${share * 100}%)`;
    $('voyage').className = boss ? (boss.safe ? 'boss safe' : 'boss') : '';
  });
  setText('level', boss ? 'THE CRAB' : `Level ${snap.level}`);
  setText('clock', formatClock(snap.clock));

  const rows = team.players.map((p, i): Row => {
    const [hp = 0, maxHp = 1, status = 2, bleed = 0] = snap.players.slice(i * PLAYER_STRIDE + 2);
    return { name: p.name, character: p.character, color: i % PLAYER_COLORS.length, connected: p.connected, hp, maxHp, status, bleed: Math.ceil(bleed / 10) };
  });
  const selfIndex = team.players.findIndex((p) => p.id === selfId);
  const own = rows[selfIndex];
  if (own) whenChanged('self', own, () => $('self').replaceChildren(badge('div', own, true)));
  const others = rows.filter((_, i) => i !== selfIndex);
  whenChanged('team', others, () => $('team').replaceChildren(...others.map((p) => badge('li', p, false))));

  const { weapons = [], items = [] } = team.players[selfIndex] ?? {};
  carried = weapons.map(([id]) => id);
  whenChanged('weapons', weapons, () => $('weapons').replaceChildren(
    ...weapons.map(([id, level]) => {
      const slot = element('li', '', isBase(id) ? 'crate' : 'crate evolved');
      slot.append(weaponIcon(id));
      if (isBase(id)) slot.append(pips(level, WEAPON_MAX_LEVEL));
      return slot;
    }),
    ...Array.from({ length: Math.max(0, PLAYER.weaponSlots - weapons.length) }, () => element('li', '', 'crate empty')),
  ));
  whenChanged('items', items, () => $('items').replaceChildren(
    ...items.map(([id, level]) => {
      const slot = element('li', '', level === 0 ? 'spent' : '');
      const box = element('span', '', 'box');
      box.append(pictureElement(`item/${id}`));
      slot.style.setProperty('--rarity', RARITIES[ITEMS[id].rarity].glow);
      slot.append(box, pips(level, ITEMS[id].max));
      return slot;
    }),
  ));

  const { self } = snap;
  $('purse').hidden = !self || !!boss;
  if (self) {
    const enough = self.gold >= self.price;
    setText('gold', String(self.gold));
    setText('price', String(self.price));
    whenChanged('chest', enough, () => {
      $('chest').replaceChildren(pictureElement(enough ? 'chestOpen/0' : 'chest'));
      $('purse').classList.toggle('enough', enough);
    });
  }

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
    const name = element('b', `${ITEMS[id].label} ${level}/${ITEMS[id].max}`);
    name.style.color = `color-mix(in srgb, ${RARITIES[ITEMS[id].rarity].glow} 60%, white)`; // the plain red is hard to read on wood
    notice.append(pictureElement(`item/${id}`), name, ITEMS[id].text);
    $('gains').append(notice);
    setTimeout(() => notice.remove(), 3500);
  }
}

let shownCards = '';
let shownAt = 0;
const TAP_GUARD_MS = 350; // a thumb landing to steer must not pick the card that just appeared there

export function renderCards(snap: Snapshot, onPick: (index: number) => void, onReroll: () => void): void {
  const { choice } = snap;
  $('cards').hidden = !choice;
  if (!choice) {
    shownCards = '';
    return;
  }
  $('cards-level').textContent = String(snap.level);
  const left = snap.choiceLeft ?? 0;
  setText('cards-left', choice.picked === null ? `${Math.ceil(left)} s` : 'takım bekleniyor');
  ($('fuse').firstElementChild as HTMLElement).style.transform = `translateX(${(Math.min(1, left / RUN.levelUpSeconds) - 1) * 100}%)`;
  const key = JSON.stringify([snap.level, choice]);
  if (key === shownCards) return; // rebuilding every tick would swallow clicks
  if (!shownCards) shownAt = performance.now();
  shownCards = key;
  const reroll = $<HTMLButtonElement>('reroll');
  reroll.textContent = `Kartları yenile (${choice.rerolls})`;
  reroll.disabled = choice.picked !== null || choice.rerolls === 0;
  reroll.onclick = () => {
    if (performance.now() - shownAt > TAP_GUARD_MS) onReroll();
    reroll.blur();
  };
  $('card-list').replaceChildren(
    ...choice.cards.map(([id, level], i) => {
      const evolution = EVOLUTIONS.find((e) => e.from.includes(id))!;
      const partner = evolution.from.find((part) => part !== id)!;
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = choice.picked !== null;
      button.setAttribute('aria-pressed', String(choice.picked === i));
      const icon = element('div', '', 'icon');
      icon.append(weaponIcon(id));
      const rank = element('div', level === 1 ? 'Yeni' : '', 'rank');
      rank.append(pips(level, WEAPON_MAX_LEVEL, true));
      const owned = carried.includes(partner);
      const pair = element('div', '', owned ? 'pair have' : 'pair');
      const result = weaponIcon(evolution.to);
      result.classList.add('result');
      result.title = WEAPONS[evolution.to].label;
      pair.append(weaponIcon(partner), `Eşi: ${WEAPONS[partner].label}${owned ? ', sende var' : ''}`, result);
      button.append(icon, element('strong', WEAPONS[id].label), rank, element('p', WEAPONS[id].text), pair, element('span', String(i + 1), 'key'));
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
