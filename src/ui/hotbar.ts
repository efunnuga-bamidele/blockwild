import { HOTBAR_SIZE, type Inventory } from '../items/inventory';
import { itemName } from '../items/items';
import { createSlot, renderSlot } from './slots';

/** The 9 slots at the bottom of the screen, with the selected item's name shown briefly on change. */
export class Hotbar {
  private readonly slots: HTMLDivElement[] = [];
  private readonly label: HTMLDivElement;
  private labelTimer = 0;
  private lastSelected = -1;
  private lastId: number | null = null;

  constructor(root: HTMLElement, private readonly inventory: Inventory) {
    const bar = document.createElement('div');
    bar.className = 'hotbar';
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const slot = createSlot();
      const key = document.createElement('span');
      key.className = 'slot-key';
      key.textContent = String(i + 1);
      slot.appendChild(key);
      bar.appendChild(slot);
      this.slots.push(slot);
    }
    this.label = document.createElement('div');
    this.label.className = 'item-label';
    root.append(this.label, bar);
    this.render();
  }

  /** Redraw the slots; show the item name if the selection or selected item changed. */
  render() {
    const inv = this.inventory;
    this.slots.forEach((el, i) => {
      renderSlot(el, inv.slots[i]);
      el.classList.toggle('active', i === inv.selected);
    });
    const id = inv.selectedStack?.id ?? null;
    if (inv.selected !== this.lastSelected || id !== this.lastId) {
      this.lastSelected = inv.selected;
      this.lastId = id;
      if (id !== null) {
        this.label.textContent = itemName(id);
        this.label.classList.add('show');
        this.labelTimer = 1.8;
      } else this.label.classList.remove('show');
    }
  }

  update(dt: number) {
    if (this.labelTimer > 0 && (this.labelTimer -= dt) <= 0) this.label.classList.remove('show');
  }
}
