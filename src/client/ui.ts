import { BASE_WEAPON_IDS, CHARACTERS, CHARACTER_IDS, EVOLUTIONS, ITEMS, WEAPONS, type CharacterId } from '../shared/config.ts';
import { PLAYER_STRIDE, type Snapshot, type TeamMessage } from '../shared/protocol.ts';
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

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function renderHud(snap: Snapshot, team: TeamMessage, selfId: string): void {
  $('xp-fill').style.width = snap.boss ? '100%' : `${Math.min(100, (snap.xp / snap.xpNeeded) * 100)}%`;
  $('xp-text').textContent = snap.boss ? `Level ${snap.level}` : `Level ${snap.level} (${snap.xp} / ${snap.xpNeeded} XP)`;
  $('clock').textContent = formatClock(snap.clock);
  $('boss').hidden = !snap.boss;
  if (snap.boss) $('boss-fill').style.width = `${(snap.boss.hp / snap.boss.maxHp) * 100}%`;

  $('team').replaceChildren(
    ...team.players.map((p, i) => {
      const [hp = 0, maxHp = 1, status = 2, bleed = 0] = snap.players.slice(i * PLAYER_STRIDE + 2);
      const state = !p.connected ? 'bağlantı koptu' : status === 2 ? 'öldü' : status === 1 ? `yerde, ${Math.ceil(bleed / 10)} s` : `${hp} / ${maxHp}`;
      const li = element('li', `${p.name}: ${state}`, status === 2 ? 'out' : '');
      li.style.color = PLAYER_COLORS[i % PLAYER_COLORS.length]!;
      const bar = element('div', '', 'bar');
      const fill = document.createElement('div');
      fill.style.width = `${status === 0 ? (hp / maxHp) * 100 : 0}%`;
      bar.append(fill);
      li.append(bar);
      return li;
    }),
  );

  const selfIndex = team.players.findIndex((p) => p.id === selfId);
  $('weapons').replaceChildren(
    ...(team.players[selfIndex]?.weapons ?? []).map(([id, level]) =>
      element('li', (BASE_WEAPON_IDS as readonly string[]).includes(id) ? `${WEAPONS[id].label} ${level}` : `★ ${WEAPONS[id].label}`),
    ),
  );

  $('items').replaceChildren(
    ...(team.players[selfIndex]?.items ?? []).map(([id, level]) => element('li', `${ITEMS[id].label} ${level}/${ITEMS[id].max}`)),
  );
  $('gold').textContent = snap.self && !snap.boss ? `${snap.self.gold} altın, sıradaki sandık ${snap.self.price}` : '';

  const status = snap.players[selfIndex * PLAYER_STRIDE + 4];
  const over = snap.phase === 'won' || snap.phase === 'lost';
  $('notice').textContent = over || !status
    ? ''
    : status === 1
      ? 'Yere düştün. Bir arkadaşın yanında 3 saniye durursa kalkarsın.'
      : snap.boss
        ? 'Öldün. Takımını izliyorsun.'
        : 'Öldün. Silah seçmeye devam et, boss başlayınca yarım canla döneceksin.';
}

/** Short notices for items just received. Called once per snapshot, since each gain is sent once. */
export function announceGains(snap: Snapshot): void {
  for (const [id, level] of snap.self?.gains ?? []) {
    const notice = element('li', `${ITEMS[id].label} ${level}/${ITEMS[id].max}: ${ITEMS[id].text}`);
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
