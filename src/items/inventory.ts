import { maxStack } from './items';

/** A stack of one kind of item (block ids below 256, other items above; see items.ts). */
export interface ItemStack {
  id: number;
  count: number;
  /** Uses taken off a tool's durability. */
  wear?: number;
}

export const MAX_STACK = 64;
export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 36; // slots 0–8 are the hotbar, 9–35 the main inventory

/**
 * The player's items. Pure data + rules, no drawing, so it is easy to test.
 * Slots hold a stack or null.
 */
export class Inventory {
  readonly slots: (ItemStack | null)[] = new Array(INVENTORY_SIZE).fill(null);
  selected = 0;
  /** Called after any change, so the UI can redraw. */
  onChange: () => void = () => {};

  get selectedStack(): ItemStack | null {
    return this.slots[this.selected];
  }

  /**
   * Add items, filling matching stacks first, then empty slots (hotbar before main inventory).
   * Returns how many did not fit.
   */
  add(id: number, count: number): number {
    let left = count;
    for (let i = 0; i < INVENTORY_SIZE && left > 0; i++) {
      const s = this.slots[i];
      if (s && s.id === id && s.count < maxStack(id)) {
        const n = Math.min(left, maxStack(id) - s.count);
        s.count += n;
        left -= n;
      }
    }
    for (let i = 0; i < INVENTORY_SIZE && left > 0; i++) {
      if (this.slots[i]) continue;
      const n = Math.min(left, maxStack(id));
      this.slots[i] = { id, count: n };
      left -= n;
    }
    if (left !== count) this.onChange();
    return left;
  }

  /** Could at least one of this item fit? */
  canAccept(id: number): boolean {
    return this.slots.some((s) => !s || (s.id === id && s.count < maxStack(id)));
  }

  /** Take up to `count` items out of a slot. Returns what was taken. */
  take(slot: number, count: number): ItemStack | null {
    const s = this.slots[slot];
    if (!s || count <= 0) return null;
    const n = Math.min(count, s.count);
    s.count -= n;
    if (s.count === 0) this.slots[slot] = null;
    this.onChange();
    return { ...s, count: n };
  }

  count(id: number): number {
    return this.slots.reduce((sum, s) => sum + (s && s.id === id ? s.count : 0), 0);
  }

  /**
   * Left click on a slot while holding `held` (the stack on the cursor, or null).
   * Picks up, puts down, merges or swaps. Returns the new held stack.
   */
  clickSlot(slot: number, held: ItemStack | null): ItemStack | null {
    held = clickInto(this.slots, slot, held);
    this.onChange();
    return held;
  }

  /**
   * Right click: with nothing held, pick up half the stack (rounded up);
   * while holding, put down one item if the slot is empty or matches.
   */
  rightClickSlot(slot: number, held: ItemStack | null): ItemStack | null {
    held = rightClickInto(this.slots, slot, held);
    this.onChange();
    return held;
  }

  /** Shift-click: move a stack between the hotbar and the main inventory. */
  quickMove(slot: number): void {
    const s = this.slots[slot];
    if (!s) return;
    const [from, to] = slot < HOTBAR_SIZE ? [HOTBAR_SIZE, INVENTORY_SIZE] : [0, HOTBAR_SIZE];
    this.slots[slot] = null;
    let left = s.count;
    for (let pass = 0; pass < 2 && left > 0; pass++) {
      for (let i = from; i < to && left > 0; i++) {
        const t = this.slots[i];
        if (pass === 0 && t && t.id === s.id && t.count < maxStack(s.id)) {
          const n = Math.min(left, maxStack(s.id) - t.count);
          t.count += n;
          left -= n;
        } else if (pass === 1 && !t) {
          this.slots[i] = { ...s, count: left };
          left = 0;
        }
      }
    }
    if (left > 0) this.slots[slot] = { ...s, count: left };
    this.onChange();
  }

  /** Wear down the selected tool by one use; it breaks when worn out. Returns true if it broke. */
  wearSelected(durability: number): boolean {
    const s = this.slots[this.selected];
    if (!s) return false;
    s.wear = (s.wear ?? 0) + 1;
    const broke = s.wear >= durability;
    if (broke) this.slots[this.selected] = null;
    this.onChange();
    return broke;
  }

  /** Put a stack straight into a slot (Creative mode's middle-click pick). */
  setSlot(slot: number, stack: ItemStack | null) {
    this.slots[slot] = stack;
    this.onChange();
  }

  /** Index of the first slot holding this item, or -1. */
  find(id: number): number {
    return this.slots.findIndex((s) => s?.id === id);
  }
}

/**
 * Left click on any slot array while holding `held`: picks up, puts down, merges or swaps.
 * Returns the new held stack.
 */
export function clickInto(slots: (ItemStack | null)[], i: number, held: ItemStack | null): ItemStack | null {
  const s = slots[i];
  if (held && s && s.id === held.id && s.count < maxStack(s.id)) {
    const n = Math.min(held.count, maxStack(s.id) - s.count);
    s.count += n;
    return held.count - n > 0 ? { ...held, count: held.count - n } : null;
  }
  slots[i] = held;
  return s;
}

/**
 * Right click on any slot array: with nothing held, pick up half the stack (rounded up);
 * while holding, put down one item if the slot is empty or matches.
 */
export function rightClickInto(slots: (ItemStack | null)[], i: number, held: ItemStack | null): ItemStack | null {
  const s = slots[i];
  if (!held) {
    if (!s) return null;
    const n = Math.ceil(s.count / 2);
    s.count -= n;
    if (s.count === 0) slots[i] = null;
    return { ...s, count: n };
  }
  if (!s) slots[i] = { ...held, count: 1 };
  else if (s.id === held.id && s.count < maxStack(s.id)) s.count++;
  else return held;
  return held.count > 1 ? { ...held, count: held.count - 1 } : null;
}
