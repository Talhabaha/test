import type { MinibossKind, NormalKind, TestWorld } from '../server/sim/testWorld.ts';
import { BASE_WEAPON_IDS, EVOLUTIONS, ITEMS, ITEM_IDS, POWERS, POWER_IDS, WEAPONS, WEAPON_MAX_LEVEL } from '../shared/config.ts';
import { pictureElement } from './art/sprites.ts';
import { weaponIcon } from './hudArt.ts';
import './testRoom.css';

const MINIBOSSES: [MinibossKind, string][] = [['shielded', 'Kalkanlı'], ['hive', 'Kovan'], ['octopus', 'Ahtapot'], ['elite', 'Köpekbalığı']];
const NORMAL: [NormalKind, string][] = [['walker', 'Fishy'], ['runner', 'Crabby'], ['weaver', 'Wog'], ['tank', 'Purple'], ['swarm', 'Vakvak']];
const PER_CLICK = 10;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The cheat panel of the solo build. The run stands still while it is open. */
export class TestRoom {
  private readonly world: () => TestWorld | null;
  private readonly changed: () => void;
  private readonly panel = document.createElement('section');
  private readonly opener = document.createElement('button');
  private readonly record = document.createElement('div');
  private readonly refreshers: ((w: TestWorld) => void)[] = [];
  private elites = false;

  /** changed is called after every cheat. */
  constructor(on: { start: () => void; leave: () => void; changed: () => void; world: () => TestWorld | null }) {
    this.world = on.world;
    this.changed = on.changed;

    const enter = document.createElement('button');
    enter.type = 'button';
    enter.id = 'test-start';
    enter.textContent = 'Test odası (hile serbest)';
    enter.onclick = () => {
      on.start();
      this.toggle(true);
    };
    document.getElementById('start')!.after(enter);

    this.opener.type = 'button';
    this.opener.id = 'test-open';
    this.opener.textContent = 'Hileler';
    this.opener.onclick = () => this.toggle(true);
    this.record.id = 'test-record';
    document.getElementById('hud')!.append(this.opener, this.record);

    this.panel.id = 'test-panel';
    this.panel.setAttribute('aria-label', 'Hileler');
    this.panel.hidden = true;
    this.build(on.leave);
    document.body.append(this.panel);

    addEventListener('keydown', (e) => {
      if (e.repeat || e.target instanceof HTMLInputElement || !this.world()) return;
      if (e.code === 'KeyT') this.toggle(!this.open);
      else if (e.code === 'Escape') this.toggle(false);
    });
    this.refresh();
  }

  get open(): boolean {
    return !this.panel.hidden;
  }

  /** Shows what the world is like now; cheap enough to call on every step. */
  refresh(): void {
    const w = this.world();
    this.opener.hidden = this.record.hidden = !w;
    if (!w) {
      this.panel.hidden = true;
      return;
    }
    const text = [w.immortal && 'Ölümsüz', w.deaths > 0 && `Ölüm: ${w.deaths}`, w.lastBoss !== null && `Son boss: ${clock(w.lastBoss)}`].filter(Boolean).join(' · ');
    if (this.record.textContent !== text) this.record.textContent = text;
    if (this.open) for (const refresher of this.refreshers) refresher(w);
  }

  private toggle(open: boolean): void {
    this.panel.hidden = !open;
    (document.activeElement as HTMLElement | null)?.blur(); // keys go on steering
    this.refresh();
  }

  private run(cheat: (w: TestWorld) => void, close = false): void {
    const w = this.world();
    if (!w) return;
    cheat(w);
    this.changed();
    if (close) this.toggle(false);
    else this.refresh();
  }

  private build(leave: () => void): void {
    const head = document.createElement('header');
    const title = document.createElement('h2');
    title.textContent = 'Hileler';
    const paused = document.createElement('small');
    paused.textContent = 'oyun durdu';
    title.append(' ', paused);
    const resume = this.button('Devam et', () => {}, { close: true });
    resume.className = 'main';
    head.append(title, resume);
    this.panel.append(head);

    this.section('Oyuncu', [
      this.toggleButton('Ölümsüz', (w) => w.immortal, (w) => (w.immortal = !w.immortal)),
      this.button('Canı doldur', (w) => w.heal()),
      this.button('+1 level', (w) => w.addLevels(1), { close: true, off: (w) => w.boss !== null }),
      this.button('+5 level', (w) => w.addLevels(5), { close: true, off: (w) => w.boss !== null }),
    ], (w) => (w.boss ? `Level ${w.level}, boss varken level alınmaz` : `Level ${w.level}, kartlar normal turdaki gibi gelir`));

    const phase = this.button('', (w) => w.skipBossPhase(), { close: true, off: (w) => !w.nextBossPhase });
    this.refreshers.push((w) => (phase.textContent = w.nextBossPhase === 'back' ? 'Sudan geri getir' : 'Suya gönder'));
    this.section('Boss', [
      this.button('THE CRAB', (w) => w.callBoss(), { close: true, icon: pictureElement('boss/0/1') }),
      phase,
    ], (w) => (w.boss ? 'Tekrar çağırırsan dövüş baştan başlar' : ''));

    this.section('Minibosslar', MINIBOSSES.map(([kind, label]) => {
      const button = this.button(label, (w) => w.spawnMiniboss(kind), { icon: pictureElement(`${kind}/0/1`) });
      return this.noted(button, (w) => `${w.minibossHp(kind)} can${this.alive(w.count(kind))}`);
    }));

    this.section(`Düşmanlar, ${PER_CLICK}'ar tane`, [
      ...NORMAL.map(([kind, label]) => {
        const button = this.button(label, (w) => w.spawnNormal(kind, PER_CLICK, this.elites && kind !== 'swarm'), { icon: pictureElement(`${kind}/0/1`) });
        return this.noted(button, (w) => this.alive(w.count(kind)).replace(', ', ''));
      }),
      this.toggleButton('Elit gelsin', () => this.elites, () => (this.elites = !this.elites)),
      this.button('Sahneyi temizle', (w) => w.clearField()),
    ], () => (this.elites ? 'Vakvak\'ın eliti yok, normal gelir' : ''));

    this.section('Zaman', [
      this.toggleButton('Düşman dalgaları', (w) => w.wavesOn, (w) => w.setWaves(!w.wavesOn)),
      ...Array.from({ length: 10 }, (_, minute) => {
        const button = this.button(`${minute}:00`, (w) => w.setMinute(minute), { off: (w) => w.boss !== null });
        this.refreshers.push((w) => button.setAttribute('aria-pressed', String(!w.boss && Math.floor(w.clock / 60 + 1e-6) === minute)));
        return button;
      }),
    ], (w) => `Dakika, düşman ve miniboss canını belirler. ${w.wavesOn ? 'Boss kendiliğinden gelmez.' : 'Dalgalar kapalıyken saat durur.'}`);

    this.section('Silahlar', BASE_WEAPON_IDS.map((id) =>
      this.stepper(WEAPONS[id].label, weaponIcon(id), WEAPON_MAX_LEVEL, (w) => w.weaponLevel(id), (w, level) => w.setWeapon(id, level))));
    this.section('Evrimleşmiş silahlar', EVOLUTIONS.map(({ from, to }) => {
      const button = this.toggleButton(WEAPONS[to].label, (w) => w.weaponLevel(to) > 0, (w) => w.setEvolved(to, w.weaponLevel(to) === 0), weaponIcon(to));
      return this.noted(button, () => from.map((id) => WEAPONS[id].label).join(' + '));
    }), () => 'Evrim, eşi olan iki silahın yerine geçer. Eşlerden birini eklersen evrim gider.');
    this.section('Itemler', ITEM_IDS.map((id) =>
      this.stepper(ITEMS[id].label, pictureElement(`item/${id}`), ITEMS[id].max, (w) => w.player.items[id] ?? 0, (w, level) => w.setItem(id, level), ITEMS[id].text)));
    this.section('Hepsi birden', [
      this.button('Her şeyi ver', (w) => w.setAll(true)),
      this.button('Her şeyi al', (w) => w.setAll(false)),
    ]);

    this.section('Güçler ve sandık', [
      ...POWER_IDS.map((id) => this.button(POWERS[id].label, (w) => w.callPower(id), { close: true })),
      this.button('Bedava sandık', (w) => w.dropChest(), { close: true }),
    ]);

    const exit = document.createElement('button');
    exit.type = 'button';
    exit.textContent = 'Lobiye dön';
    exit.onclick = leave;
    this.panel.append(exit);
  }

  private readonly alive = (count: number) => (count > 0 ? `, sahnede ${count}` : '');

  private section(name: string, content: HTMLElement[], hint?: (w: TestWorld) => string): void {
    const title = document.createElement('h3');
    title.textContent = name;
    const list = document.createElement('div');
    list.className = 'controls';
    list.append(...content);
    this.panel.append(title, list);
    if (!hint) return;
    const line = document.createElement('p');
    this.refreshers.push((w) => {
      line.textContent = hint(w);
      line.hidden = !line.textContent;
    });
    this.panel.append(line);
  }

  private button(label: string, cheat: (w: TestWorld) => void, opts: { close?: boolean; icon?: HTMLElement; off?: (w: TestWorld) => boolean } = {}): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    if (opts.icon) button.append(opts.icon);
    button.append(label);
    button.onclick = () => this.run(cheat, opts.close);
    const { off } = opts;
    if (off) this.refreshers.push((w) => (button.disabled = off(w)));
    return button;
  }

  private toggleButton(label: string, isOn: (w: TestWorld) => boolean, flip: (w: TestWorld) => void, icon?: HTMLElement): HTMLButtonElement {
    const button = this.button(label, flip, { icon });
    this.refreshers.push((w) => button.setAttribute('aria-pressed', String(isOn(w))));
    return button;
  }

  /** Adds a small second line to a button. */
  private noted(button: HTMLButtonElement, note: (w: TestWorld) => string): HTMLButtonElement {
    const line = document.createElement('small');
    button.append(line);
    this.refreshers.push((w) => (line.textContent = note(w)));
    return button;
  }

  private stepper(
    label: string, icon: HTMLElement, max: number, level: (w: TestWorld) => number, set: (w: TestWorld, level: number) => void, note = '',
  ): HTMLElement {
    const row = document.createElement('div');
    row.className = 'stepper';
    const name = document.createElement('span');
    name.textContent = label;
    if (note) {
      const line = document.createElement('small');
      line.textContent = note;
      name.append(line);
    }
    const value = document.createElement('output');
    const less = this.button('−', (w) => set(w, level(w) - 1), { off: (w) => level(w) === 0 });
    const more = this.button('+', (w) => set(w, level(w) + 1), { off: (w) => level(w) === max });
    less.setAttribute('aria-label', `${label} azalt`);
    more.setAttribute('aria-label', `${label} artır`);
    this.refreshers.push((w) => {
      value.textContent = `${level(w)}/${max}`;
      row.classList.toggle('have', level(w) > 0);
    });
    row.append(icon, name, less, value, more);
    return row;
  }
}
