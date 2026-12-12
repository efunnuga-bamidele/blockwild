import type { Creature } from '../entities/creatures';
import { COMPLAINTS, FAREWELLS, GREETINGS, INTRODUCTIONS, pick, RUMOURS, TIPS, TRADE_TITLES, TRADES, type Trade } from '../entities/wayfolk';
import type { Inventory } from '../items/inventory';
import { itemName } from '../items/items';
import { createSlot, renderSlot } from './slots';

export type Mood = 'happy' | 'neutral' | 'cross';

/**
 * Talking to one of the Wayfolk: they greet you, chat (tips and rumours), and trade.
 * Each line is typed out letter by letter while they mumble it aloud.
 */
export class Dialogue {
  isOpen = false;
  onClose: () => void = () => {};
  /** A line is spoken (for the mumbling voice). */
  onSpeak: (who: Creature, text: string, mood: Mood) => void = () => {};
  onTrade: () => void = () => {};
  private who: Creature | null = null;
  private readonly root: HTMLDivElement;
  private readonly nameEl: HTMLHeadingElement;
  private readonly titleEl: HTMLParagraphElement;
  private readonly textEl: HTMLParagraphElement;
  private readonly tradesEl: HTMLDivElement;
  private typing = 0;
  private fullText = '';
  private shown = 0;
  private chatCount = 0;

  constructor(parent: HTMLElement, private readonly inventory: Inventory) {
    this.root = document.createElement('div');
    this.root.id = 'dialogue';
    this.root.className = 'screen';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="card dialogue-card">
        <div class="dialogue-head"><h2></h2><p class="dialogue-title"></p></div>
        <p class="dialogue-text"></p>
        <div class="trades"></div>
        <div class="row">
          <button class="btn" data-dlg="chat">Chat</button>
          <button class="btn primary" data-dlg="bye">Goodbye</button>
        </div>
      </div>`;
    parent.appendChild(this.root);
    this.nameEl = this.root.querySelector('h2')!;
    this.titleEl = this.root.querySelector('.dialogue-title')!;
    this.textEl = this.root.querySelector('.dialogue-text')!;
    this.tradesEl = this.root.querySelector('.trades')!;
    this.root.addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).closest<HTMLElement>('[data-dlg]')?.dataset.dlg;
      if (action === 'chat') this.chat();
      if (action === 'bye') this.close(true);
    });
  }

  open(who: Creature) {
    this.who = who;
    this.isOpen = true;
    this.chatCount = 0;
    who.talking = true;
    this.root.hidden = false;
    this.nameEl.textContent = who.name ?? 'Wayfolk';
    this.titleEl.textContent = `${TRADE_TITLES[who.trade ?? 'forager']} of the Wayfolk`;
    this.say(pick(GREETINGS), 'happy');
    this.renderTrades();
  }

  close(sayBye = false) {
    if (!this.isOpen) return;
    if (sayBye && this.who) this.onSpeak(this.who, pick(FAREWELLS), 'happy');
    if (this.who) this.who.talking = false;
    this.isOpen = false;
    this.root.hidden = true;
    this.who = null;
    this.onClose();
  }

  /** Something a Wayfolk says when hit (shown as a toast by the game). */
  static complaint(): string {
    return pick(COMPLAINTS);
  }

  update(dt: number) {
    if (!this.isOpen || this.shown >= this.fullText.length) return;
    this.typing += dt * 45;
    const n = Math.min(this.fullText.length, Math.floor(this.typing));
    if (n !== this.shown) {
      this.shown = n;
      this.textEl.textContent = this.fullText.slice(0, n);
    }
  }

  private chat() {
    const who = this.who;
    if (!who) return;
    const line = this.chatCount === 0 ? INTRODUCTIONS[who.trade ?? 'forager'] : Math.random() < 0.55 ? pick(TIPS) : pick(RUMOURS);
    this.chatCount++;
    this.say(line, 'neutral');
  }

  private say(text: string, mood: Mood) {
    this.fullText = text;
    this.typing = 0;
    this.shown = 0;
    this.textEl.textContent = '';
    if (this.who) this.onSpeak(this.who, text, mood);
  }

  private renderTrades() {
    this.tradesEl.innerHTML = '';
    for (const trade of TRADES[this.who?.trade ?? 'forager']) {
      const row = document.createElement('div');
      row.className = 'trade';
      const give = createSlot();
      renderSlot(give, trade.give);
      give.dataset.name = itemName(trade.give.id);
      const arrow = document.createElement('div');
      arrow.className = 'arrow';
      const get = createSlot();
      renderSlot(get, trade.get);
      const label = document.createElement('span');
      label.className = 'trade-label';
      label.textContent = `${trade.give.count} ${itemName(trade.give.id)} → ${trade.get.count} ${itemName(trade.get.id)}`;
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = 'Trade';
      btn.disabled = this.inventory.count(trade.give.id) < trade.give.count;
      btn.addEventListener('click', () => this.trade(trade));
      row.append(give, arrow, get, label, btn);
      this.tradesEl.appendChild(row);
    }
  }

  private trade(t: Trade) {
    const inv = this.inventory;
    if (inv.count(t.give.id) < t.give.count || !inv.canAccept(t.get.id)) {
      this.say("You don't have enough for that, friend.", 'cross');
      return;
    }
    let left = t.give.count;
    for (let i = 0; i < inv.slots.length && left > 0; i++) {
      const s = inv.slots[i];
      if (s && s.id === t.give.id) left -= inv.take(i, left)?.count ?? 0;
    }
    inv.add(t.get.id, t.get.count);
    this.onTrade();
    this.say(pick(['A fair deal!', 'Pleasure doing business.', 'Use it well.', 'Done and done.']), 'happy');
    this.renderTrades();
  }
}
