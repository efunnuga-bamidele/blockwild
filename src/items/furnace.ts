import type { ItemStack } from './inventory';
import { FUEL, maxStack, SMELTING } from './items';

export const SMELT_TIME = 10;

/**
 * A furnace: burns fuel to turn its input into something else, one item every 10 seconds.
 * Slots: 0 = input, 1 = fuel, 2 = output.
 */
export class Furnace {
  readonly slots: (ItemStack | null)[] = [null, null, null];
  /** Seconds of heat left from the current fuel, and how much that fuel gave in total. */
  burnLeft = 0;
  burnTotal = 0;
  progress = 0;

  get lit(): boolean {
    return this.burnLeft > 0;
  }

  private resultOf(): number | null {
    const input = this.slots[0];
    if (!input) return null;
    const result = SMELTING[input.id];
    if (result === undefined) return null;
    const out = this.slots[2];
    if (out && (out.id !== result || out.count >= maxStack(result))) return null;
    return result;
  }

  tick(dt: number) {
    const result = this.resultOf();
    if (this.burnLeft <= 0 && result !== null) {
      const fuel = this.slots[1];
      const heat = fuel ? FUEL[fuel.id] : undefined;
      if (fuel && heat) {
        this.burnLeft = this.burnTotal = heat;
        fuel.count--;
        if (fuel.count <= 0) this.slots[1] = null;
      }
    }
    if (this.burnLeft > 0) {
      this.burnLeft = Math.max(0, this.burnLeft - dt);
      if (result !== null) {
        this.progress += dt;
        if (this.progress >= SMELT_TIME) {
          this.progress = 0;
          const input = this.slots[0]!;
          input.count--;
          if (input.count <= 0) this.slots[0] = null;
          const out = this.slots[2];
          if (out) out.count++;
          else this.slots[2] = { id: result, count: 1 };
        }
        return;
      }
    }
    // No heat or nothing to cook: progress cools off.
    this.progress = Math.max(0, this.progress - dt * 2);
  }

  /** Everything inside, for dropping when the furnace is broken. */
  contents(): ItemStack[] {
    return this.slots.filter((s): s is ItemStack => !!s);
  }
}
