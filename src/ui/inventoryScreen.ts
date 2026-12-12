import { consumeIngredients, findRecipe } from '../items/crafting';
import { Furnace, SMELT_TIME } from '../items/furnace';
import { clickInto, HOTBAR_SIZE, INVENTORY_SIZE, rightClickInto, type Inventory, type ItemStack } from '../items/inventory';
import { CREATIVE_ITEMS, FUEL, itemName, maxStack, SMELTING, toolInfo } from '../items/items';
import { createSlot, renderSlot } from './slots';

export type Station = 'none' | 'table' | 'furnace';

/**
 * The inventory window (E), which also serves the crafting table (3×3 grid) and the furnace.
 * Click to pick up and put down stacks, right-click to split or place one, shift-click to move
 * things across. In Creative mode a catalogue of every item sits on top.
 */
export class InventoryScreen {
  isOpen = false;
  /** Items that didn't fit back in the inventory when closing. */
  onDropOverflow: (stack: ItemStack) => void = () => {};
  onClick: () => void = () => {};
  /** The Close button was pressed. */
  onCloseRequest: () => void = () => {};
  onCraft: (stack: ItemStack) => void = () => {};

  private held: ItemStack | null = null;
  private furnace: Furnace | null = null;
  private craftSize = 2;
  private craftGrid: (ItemStack | null)[] = new Array(9).fill(null);
  private readonly root: HTMLDivElement;
  private readonly slotEls: HTMLDivElement[] = [];
  private readonly craftEls: HTMLDivElement[] = [];
  private readonly craftGridEl: HTMLDivElement;
  private readonly resultEl: HTMLDivElement;
  private readonly craftSection: HTMLDivElement;
  private readonly furnaceSection: HTMLDivElement;
  private readonly furnaceEls: HTMLDivElement[] = [];
  private readonly flameEl: HTMLDivElement;
  private readonly arrowFill: HTMLDivElement;
  private readonly craftTitle: HTMLHeadingElement;
  private readonly heldEl: HTMLDivElement;
  private readonly tooltip: HTMLDivElement;

  constructor(parent: HTMLElement, private readonly inventory: Inventory) {
    this.root = document.createElement('div');
    this.root.id = 'inventory';
    this.root.className = 'screen hidden';
    const panel = document.createElement('div');
    panel.className = 'inventory-panel';

    // Creative catalogue.
    const catTitle = heading('All items');
    const catalogue = document.createElement('div');
    catalogue.className = 'slot-grid catalogue';
    for (const id of CREATIVE_ITEMS) {
      const el = createSlot();
      renderSlot(el, { id, count: 1 });
      el.dataset.name = itemName(id);
      el.addEventListener('mousedown', (e) => this.catalogueClick(e, id));
      catalogue.appendChild(el);
    }
    catTitle.classList.add('creative-only');
    catalogue.classList.add('creative-only');

    // Crafting: grid → arrow → result.
    this.craftSection = div('station-row');
    this.craftTitle = heading('Crafting');
    this.craftGridEl = div('craft-grid');
    for (let i = 0; i < 9; i++) {
      const el = createSlot();
      el.addEventListener('mousedown', (e) => this.gridClick(e, i));
      this.craftEls[i] = el;
      this.craftGridEl.appendChild(el);
    }
    this.resultEl = createSlot('result');
    this.resultEl.addEventListener('mousedown', (e) => this.resultClick(e));
    this.craftSection.append(this.craftGridEl, div('arrow'), this.resultEl);

    // Furnace: input over flame over fuel → progress arrow → output.
    this.furnaceSection = div('station-row furnace');
    const column = div('furnace-column');
    for (let i = 0; i < 3; i++) {
      const el = createSlot(i === 2 ? 'result' : '');
      el.addEventListener('mousedown', (e) => this.furnaceClick(e, i));
      this.furnaceEls[i] = el;
    }
    this.flameEl = div('flame');
    column.append(this.furnaceEls[0], this.flameEl, this.furnaceEls[1]);
    const arrow = div('arrow');
    this.arrowFill = div('arrow-fill');
    arrow.appendChild(this.arrowFill);
    this.furnaceSection.append(column, arrow, this.furnaceEls[2]);

    const main = div('slot-grid');
    const hot = div('slot-grid hotbar-row');
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      const el = createSlot();
      el.addEventListener('mousedown', (e) => this.slotClick(e, i));
      this.slotEls[i] = el;
    }
    for (let i = HOTBAR_SIZE; i < INVENTORY_SIZE; i++) main.appendChild(this.slotEls[i]);
    for (let i = 0; i < HOTBAR_SIZE; i++) hot.appendChild(this.slotEls[i]);

    const hint = document.createElement('p');
    hint.className = 'inventory-hint';
    const touch = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
    hint.textContent = touch
      ? 'Tap: pick up / put down · Hold: split / place one'
      : 'Click: pick up / put down · Right-click: split / place one · Shift-click: move · E or Esc: close';
    const close = document.createElement('button');
    close.className = 'btn inventory-close';
    close.textContent = 'Close';
    close.addEventListener('click', () => this.onCloseRequest());
    panel.appendChild(close);

    panel.append(catTitle, catalogue, this.craftTitle, this.craftSection, this.furnaceSection, heading('Inventory'), main, hot, hint);
    this.root.appendChild(panel);

    this.heldEl = createSlot('held');
    this.tooltip = div('tooltip');
    this.root.append(this.heldEl, this.tooltip);
    parent.appendChild(this.root);

    this.root.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // On a touch screen a long press is the right click: split a stack or place one item.
      if (touch) (e.target as HTMLElement).closest('.slot')?.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true }));
    });
    this.root.addEventListener('mousemove', (e) => this.onMove(e));
  }

  /** Open the window. `station` is what was right-clicked to open it (nothing, a table or a furnace). */
  open(creative: boolean, station: Station = 'none', furnace: Furnace | null = null) {
    this.isOpen = true;
    this.furnace = furnace;
    this.craftSize = station === 'table' ? 3 : 2;
    const crafting = station !== 'furnace' && !(creative && station === 'none');
    this.craftSection.hidden = !crafting;
    this.craftTitle.hidden = station === 'furnace' ? false : !crafting;
    this.craftTitle.textContent = station === 'furnace' ? 'Furnace' : 'Crafting';
    this.furnaceSection.hidden = station !== 'furnace';
    this.craftGridEl.style.gridTemplateColumns = `repeat(${this.craftSize}, 52px)`;
    this.craftEls.forEach((el, i) => (el.hidden = i >= this.craftSize * this.craftSize));
    this.root.classList.toggle('creative', creative);
    this.root.classList.remove('hidden');
    this.render();
  }

  close() {
    this.isOpen = false;
    this.root.classList.add('hidden');
    this.tooltip.style.display = 'none';
    // Anything on the cursor or in the crafting grid goes back to the inventory.
    const giveBack = (s: ItemStack | null) => {
      if (!s) return;
      const left = this.inventory.add(s.id, s.count);
      if (left > 0) this.onDropOverflow({ ...s, count: left });
    };
    giveBack(this.held);
    this.held = null;
    this.craftGrid.forEach(giveBack);
    this.craftGrid = new Array(9).fill(null);
    this.furnace = null;
  }

  /** Redraw everything (cheap; called on every change and while a furnace is burning). */
  render() {
    if (!this.isOpen) return;
    this.slotEls.forEach((el, i) => this.show(el, this.inventory.slots[i]));
    const n = this.craftSize * this.craftSize;
    for (let i = 0; i < n; i++) this.show(this.craftEls[i], this.craftGrid[i]);
    this.show(this.resultEl, this.recipeResult());
    if (this.furnace) {
      this.furnace.slots.forEach((s, i) => this.show(this.furnaceEls[i], s));
      const f = this.furnace;
      this.flameEl.style.setProperty('--burn', f.burnTotal ? String(f.burnLeft / f.burnTotal) : '0');
      this.flameEl.classList.toggle('lit', f.lit);
      this.arrowFill.style.width = `${(f.progress / SMELT_TIME) * 100}%`;
    }
    renderSlot(this.heldEl, this.held);
    this.heldEl.style.display = this.held ? 'block' : 'none';
  }

  private show(el: HTMLDivElement, stack: ItemStack | null) {
    renderSlot(el, stack);
    el.dataset.name = stack ? itemName(stack.id) : '';
    const tool = stack ? toolInfo(stack.id) : null;
    el.style.setProperty('--wear', tool && stack!.wear ? String(1 - stack!.wear / tool.durability) : '');
    el.classList.toggle('worn', !!(tool && stack!.wear));
  }

  private grid(): (ItemStack | null)[] {
    return this.craftGrid.slice(0, this.craftSize * this.craftSize);
  }

  private recipeResult(): ItemStack | null {
    if (this.craftSection.hidden) return null;
    return findRecipe(this.grid(), this.craftSize)?.result ?? null;
  }

  private slotClick(e: MouseEvent, i: number) {
    e.preventDefault();
    const inv = this.inventory;
    if (e.button === 0 && e.shiftKey) {
      if (this.furnace) this.moveToFurnace(i);
      else inv.quickMove(i);
    } else if (e.button === 0) this.held = inv.clickSlot(i, this.held);
    else if (e.button === 2) this.held = inv.rightClickSlot(i, this.held);
    this.changed();
  }

  private gridClick(e: MouseEvent, i: number) {
    e.preventDefault();
    const grid = this.craftGrid;
    if (e.button === 0 && e.shiftKey) {
      const s = grid[i];
      if (s) {
        grid[i] = null;
        const left = this.inventory.add(s.id, s.count);
        if (left) grid[i] = { ...s, count: left };
      }
    } else if (e.button === 0) this.held = clickInto(grid, i, this.held);
    else if (e.button === 2) this.held = rightClickInto(grid, i, this.held);
    this.changed();
  }

  /** Take the crafted item. Shift-click crafts as many as the ingredients allow, into the inventory. */
  private resultClick(e: MouseEvent) {
    e.preventDefault();
    if (e.button !== 0) return;
    let made = 0;
    do {
      const result = this.recipeResult();
      if (!result) break;
      if (e.shiftKey) {
        if (!this.inventory.canAccept(result.id)) break;
        const left = this.inventory.add(result.id, result.count);
        if (left) this.onDropOverflow({ id: result.id, count: left });
      } else {
        if (this.held && (this.held.id !== result.id || this.held.count + result.count > maxStack(result.id))) break;
        this.held = this.held ? { ...this.held, count: this.held.count + result.count } : { ...result };
      }
      const grid = this.grid();
      consumeIngredients(grid);
      grid.forEach((s, i) => (this.craftGrid[i] = s));
      this.onCraft(result);
      made++;
    } while (e.shiftKey && made < 64);
    this.changed();
  }

  private furnaceClick(e: MouseEvent, i: number) {
    e.preventDefault();
    const f = this.furnace;
    if (!f) return;
    if (i === 2) {
      // Output: take only.
      const out = f.slots[2];
      if (!out) return;
      if (e.shiftKey) {
        const left = this.inventory.add(out.id, out.count);
        f.slots[2] = left ? { ...out, count: left } : null;
      } else if (!this.held) {
        this.held = out;
        f.slots[2] = null;
      } else if (this.held.id === out.id && this.held.count + out.count <= maxStack(out.id)) {
        this.held = { ...this.held, count: this.held.count + out.count };
        f.slots[2] = null;
      }
    } else if (e.button === 0 && e.shiftKey) {
      const s = f.slots[i];
      if (s) {
        const left = this.inventory.add(s.id, s.count);
        f.slots[i] = left ? { ...s, count: left } : null;
      }
    } else if (e.button === 0) this.held = clickInto(f.slots, i, this.held);
    else if (e.button === 2) this.held = rightClickInto(f.slots, i, this.held);
    this.changed();
  }

  /** Shift-click from the inventory while a furnace is open: things to cook go on top, fuel below. */
  private moveToFurnace(i: number) {
    const f = this.furnace!;
    const s = this.inventory.slots[i];
    if (!s) return;
    const target = SMELTING[s.id] !== undefined ? 0 : FUEL[s.id] ? 1 : -1;
    if (target < 0) return this.inventory.quickMove(i);
    const there = f.slots[target];
    if (there && there.id !== s.id) return;
    const room = maxStack(s.id) - (there?.count ?? 0);
    const n = Math.min(room, s.count);
    if (n <= 0) return;
    f.slots[target] = { ...s, count: (there?.count ?? 0) + n };
    this.inventory.take(i, n);
  }

  private catalogueClick(e: MouseEvent, id: number) {
    e.preventDefault();
    const full = maxStack(id);
    if (this.held && this.held.id !== id) this.held = null; // drop it on the catalogue to throw it away
    else if (e.button === 0 && e.shiftKey) this.inventory.add(id, full);
    else if (e.button === 0) this.held = { id, count: full };
    else if (e.button === 2) this.held = { id, count: Math.min(full, (this.held?.count ?? 0) + 1) };
    this.changed();
  }

  private changed() {
    this.onClick();
    this.inventory.onChange();
    this.render();
  }

  private onMove(e: MouseEvent) {
    this.heldEl.style.left = `${e.clientX - 24}px`;
    this.heldEl.style.top = `${e.clientY - 24}px`;
    const over = (e.target as HTMLElement).closest<HTMLElement>('.slot');
    const name = over && !over.classList.contains('held') ? over.dataset.name : '';
    if (name && !this.held) {
      this.tooltip.textContent = name;
      this.tooltip.style.display = 'block';
      this.tooltip.style.left = `${e.clientX + 14}px`;
      this.tooltip.style.top = `${e.clientY - 30}px`;
    } else this.tooltip.style.display = 'none';
  }
}

function heading(text: string): HTMLHeadingElement {
  const h = document.createElement('h2');
  h.textContent = text;
  return h;
}

function div(className: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = className;
  return d;
}
