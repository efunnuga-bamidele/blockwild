import { describe, expect, it } from 'vitest';
import { consumeIngredients, findRecipe } from '../src/items/crafting';
import { Inventory, type ItemStack } from '../src/items/inventory';
import { dropsFor, ItemId, maxStack, toolId, toolInfo } from '../src/items/items';
import { BlockId } from '../src/world/blocks';

const g = (...ids: number[]): (ItemStack | null)[] => ids.map((id) => (id ? { id, count: 1 } : null));
const P = BlockId.Planks, S = ItemId.Stick, C = BlockId.Cobblestone;

describe('crafting', () => {
  it('turns a log into planks anywhere in the 2×2 grid', () => {
    expect(findRecipe(g(0, 0, 0, BlockId.Log), 2)?.result).toEqual({ id: BlockId.Planks, count: 4 });
    expect(findRecipe(g(BlockId.Log, 0, 0, 0), 2)?.result.id).toBe(BlockId.Planks);
  });

  it('makes sticks from two planks stacked, but not side by side', () => {
    expect(findRecipe(g(P, 0, P, 0), 2)?.result.id).toBe(ItemId.Stick);
    expect(findRecipe(g(P, P, 0, 0), 2)).toBeNull();
  });

  it('makes a stone pickaxe on a 3×3 table, and its mirror image of an axe', () => {
    expect(findRecipe(g(C, C, C, 0, S, 0, 0, S, 0), 3)?.result.id).toBe(toolId('pickaxe', 2));
    expect(findRecipe(g(P, P, 0, P, S, 0, 0, S, 0), 3)?.result.id).toBe(toolId('axe', 1));
    expect(findRecipe(g(0, P, P, 0, S, P, 0, S, 0), 3)?.result.id).toBe(toolId('axe', 1));
  });

  it('needs the ring of cobblestone for a furnace (no stone in the middle)', () => {
    expect(findRecipe(g(C, C, C, C, 0, C, C, C, C), 3)?.result.id).toBe(BlockId.Furnace);
    expect(findRecipe(g(C, C, C, C, C, C, C, C, C), 3)).toBeNull();
  });

  it('uses up one of each ingredient', () => {
    const grid: (ItemStack | null)[] = [{ id: P, count: 3 }, null, { id: P, count: 1 }, null];
    consumeIngredients(grid);
    expect(grid).toEqual([{ id: P, count: 2 }, null, null, null]);
  });
});

describe('tools', () => {
  it('get faster and tougher with each tier', () => {
    const tiers = [1, 2, 3, 4].map((t) => toolInfo(toolId('pickaxe', t))!);
    for (let i = 1; i < tiers.length; i++) {
      expect(tiers[i].speed).toBeGreaterThan(tiers[i - 1].speed);
      expect(tiers[i].durability).toBeGreaterThan(tiers[i - 1].durability);
    }
    expect(toolInfo(BlockId.Stone)).toBeNull();
  });

  it('do not stack, and wear out', () => {
    expect(maxStack(toolId('sword', 1))).toBe(1);
    const inv = new Inventory();
    inv.add(toolId('sword', 1), 2);
    expect(inv.slots[0]?.count).toBe(1);
    expect(inv.slots[1]?.count).toBe(1);
    expect(inv.wearSelected(2)).toBe(false);
    expect(inv.wearSelected(2)).toBe(true);
    expect(inv.slots[0]).toBeNull();
  });

  it('decide whether ores drop anything', () => {
    expect(dropsFor(BlockId.IronOre, 1, 0)).toEqual([]);
    expect(dropsFor(BlockId.IronOre, 2, 0)).toEqual([{ id: BlockId.IronOre, count: 1 }]);
    expect(dropsFor(BlockId.CrystalOre, 3, 0)).toEqual([{ id: ItemId.Crystal, count: 1 }]);
    expect(dropsFor(BlockId.Stone, 0, 0)).toEqual([]);
  });
});

describe('furnace', () => {
  it('smelts ore with fuel, one item per 10 seconds', async () => {
    const { Furnace } = await import('../src/items/furnace');
    const f = new Furnace();
    f.slots[0] = { id: BlockId.IronOre, count: 2 };
    f.slots[1] = { id: ItemId.Coal, count: 1 };
    for (let t = 0; t < 10.05; t += 0.05) f.tick(0.05);
    expect(f.slots[2]).toEqual({ id: ItemId.IronIngot, count: 1 });
    expect(f.slots[1]).toBeNull(); // the coal went into the fire
    expect(f.lit).toBe(true);
    for (let t = 0; t < 10.05; t += 0.05) f.tick(0.05);
    expect(f.slots[2]?.count).toBe(2);
    expect(f.slots[0]).toBeNull();
  });

  it('does nothing without fuel, and does not burn fuel with nothing to cook', async () => {
    const { Furnace } = await import('../src/items/furnace');
    const f = new Furnace();
    f.slots[0] = { id: BlockId.Sand, count: 1 };
    for (let t = 0; t < 20; t += 0.1) f.tick(0.1);
    expect(f.slots[2]).toBeNull();
    f.slots[0] = null;
    f.slots[1] = { id: ItemId.Coal, count: 1 };
    f.tick(1);
    expect(f.slots[1]?.count).toBe(1);
  });
});
