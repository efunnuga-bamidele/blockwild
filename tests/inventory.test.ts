import { describe, expect, it } from 'vitest';
import { Inventory, INVENTORY_SIZE, MAX_STACK } from '../src/items/inventory';
import { CREATIVE_ITEMS, dropsFor } from '../src/items/items';
import { BlockId } from '../src/world/blocks';

describe('inventory', () => {
  it('adds to the hotbar first and stacks matching items up to 64', () => {
    const inv = new Inventory();
    expect(inv.add(BlockId.Dirt, 70)).toBe(0);
    expect(inv.slots[0]).toEqual({ id: BlockId.Dirt, count: 64 });
    expect(inv.slots[1]).toEqual({ id: BlockId.Dirt, count: 6 });
    inv.add(BlockId.Dirt, 3);
    expect(inv.slots[1]!.count).toBe(9);
    inv.add(BlockId.Stone, 1);
    expect(inv.slots[2]).toEqual({ id: BlockId.Stone, count: 1 });
  });

  it('reports what does not fit when full', () => {
    const inv = new Inventory();
    expect(inv.add(BlockId.Stone, INVENTORY_SIZE * MAX_STACK + 5)).toBe(5);
    expect(inv.canAccept(BlockId.Stone)).toBe(false);
    expect(inv.canAccept(BlockId.Dirt)).toBe(false);
    inv.take(3, 1);
    expect(inv.canAccept(BlockId.Stone)).toBe(true);
  });

  it('takes items and empties the slot at zero', () => {
    const inv = new Inventory();
    inv.add(BlockId.Log, 2);
    expect(inv.take(0, 1)).toEqual({ id: BlockId.Log, count: 1 });
    expect(inv.take(0, 5)).toEqual({ id: BlockId.Log, count: 1 });
    expect(inv.slots[0]).toBeNull();
    expect(inv.take(0, 1)).toBeNull();
  });

  it('picks up, puts down, merges and swaps with left click', () => {
    const inv = new Inventory();
    inv.add(BlockId.Dirt, 10);
    inv.setSlot(5, { id: BlockId.Stone, count: 4 });
    let held = inv.clickSlot(0, null); // pick up dirt
    expect(held).toEqual({ id: BlockId.Dirt, count: 10 });
    held = inv.clickSlot(5, held); // swap with stone
    expect(inv.slots[5]).toEqual({ id: BlockId.Dirt, count: 10 });
    expect(held).toEqual({ id: BlockId.Stone, count: 4 });
    held = inv.clickSlot(0, held); // put stone down in the empty slot
    expect(held).toBeNull();
    inv.setSlot(1, { id: BlockId.Dirt, count: 60 });
    held = inv.clickSlot(1, { id: BlockId.Dirt, count: 10 }); // merge up to 64
    expect(inv.slots[1]!.count).toBe(64);
    expect(held).toEqual({ id: BlockId.Dirt, count: 6 });
  });

  it('splits with right click and places one at a time', () => {
    const inv = new Inventory();
    inv.add(BlockId.Sand, 9);
    let held = inv.rightClickSlot(0, null);
    expect(held).toEqual({ id: BlockId.Sand, count: 5 });
    expect(inv.slots[0]!.count).toBe(4);
    held = inv.rightClickSlot(3, held);
    held = inv.rightClickSlot(3, held);
    expect(inv.slots[3]).toEqual({ id: BlockId.Sand, count: 2 });
    expect(held).toEqual({ id: BlockId.Sand, count: 3 });
    // A different item in the way: nothing happens.
    inv.setSlot(4, { id: BlockId.Log, count: 1 });
    expect(inv.rightClickSlot(4, held)).toEqual(held);
  });

  it('shift-click moves stacks between hotbar and main inventory', () => {
    const inv = new Inventory();
    inv.setSlot(2, { id: BlockId.Gravel, count: 12 });
    inv.quickMove(2);
    expect(inv.slots[2]).toBeNull();
    expect(inv.slots[9]).toEqual({ id: BlockId.Gravel, count: 12 });
    inv.setSlot(0, { id: BlockId.Gravel, count: 60 });
    inv.quickMove(9);
    expect(inv.slots[0]!.count).toBe(64);
    expect(inv.slots[1]).toEqual({ id: BlockId.Gravel, count: 8 });
  });

  it('notifies the UI of changes', () => {
    const inv = new Inventory();
    let changes = 0;
    inv.onChange = () => changes++;
    inv.add(BlockId.Dirt, 1);
    inv.take(0, 1);
    expect(changes).toBe(2);
  });
});

describe('block drops', () => {
  it('gives the right item for each block', () => {
    const one = (id: number, tier = 0, rand = 0.5) => dropsFor(id, tier, rand).map((d) => d.id);
    expect(one(BlockId.Grass)).toEqual([BlockId.Dirt]);
    expect(one(BlockId.Stone, 1)).toEqual([BlockId.Cobblestone]);
    expect(one(BlockId.Leaves, 0, 0.9)).toEqual([]);
    expect(one(BlockId.Bedrock, 4)).toEqual([]);
    expect(one(BlockId.FlowerRed)).toEqual([BlockId.FlowerRed]);
  });

  it('offers each block once in the Creative catalogue', () => {
    expect(new Set(CREATIVE_ITEMS).size).toBe(CREATIVE_ITEMS.length);
  });
});
