import { BlockId } from '../world/blocks';
import type { ItemStack } from './inventory';
import { ItemId, TIERS, toolId, type ToolType } from './items';

/**
 * Shaped crafting recipes. A pattern is drawn with letters (spaces are empty cells); it may sit
 * anywhere in the grid, and may be mirrored left-to-right. Small recipes fit the 2×2 grid in the
 * inventory; 3-wide or 3-tall ones need a crafting table.
 */
export interface Recipe {
  pattern: string[];
  key: Record<string, number>;
  result: ItemStack;
}

const TOOL_PATTERNS: Record<ToolType, string[]> = {
  pickaxe: ['MMM', ' S ', ' S '],
  axe: ['MM', 'MS', ' S'],
  shovel: ['M', 'S', 'S'],
  sword: ['M', 'M', 'S'],
};

export const RECIPES: Recipe[] = [
  { pattern: ['L'], key: { L: BlockId.Log }, result: { id: BlockId.Planks, count: 4 } },
  { pattern: ['P', 'P'], key: { P: BlockId.Planks }, result: { id: ItemId.Stick, count: 4 } },
  { pattern: ['PP', 'PP'], key: { P: BlockId.Planks }, result: { id: BlockId.CraftingTable, count: 1 } },
  { pattern: ['C', 'S'], key: { C: ItemId.Coal, S: ItemId.Stick }, result: { id: BlockId.Torch, count: 4 } },
  { pattern: ['CCC', 'C C', 'CCC'], key: { C: BlockId.Cobblestone }, result: { id: BlockId.Furnace, count: 1 } },
  ...TIERS.flatMap((tier, i) =>
    (Object.keys(TOOL_PATTERNS) as ToolType[]).map((type) => ({
      pattern: TOOL_PATTERNS[type],
      key: { M: tier.material, S: ItemId.Stick },
      result: { id: toolId(type, i + 1), count: 1 },
    })),
  ),
];

/** The ids in a grid trimmed to the smallest box around its filled cells (0 = empty). */
function trim(grid: (ItemStack | null)[], size: number): number[][] {
  let minX = size, minY = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (grid[y * size + x]) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
  const rows: number[][] = [];
  for (let y = minY; y <= maxY; y++) {
    const row: number[] = [];
    for (let x = minX; x <= maxX; x++) row.push(grid[y * size + x]?.id ?? 0);
    rows.push(row);
  }
  return rows;
}

function patternIds(r: Recipe, mirror: boolean): number[][] {
  const width = Math.max(...r.pattern.map((p) => p.length));
  return r.pattern.map((line) => {
    const cells = [...line.padEnd(width, ' ')].map((ch) => (ch === ' ' ? 0 : r.key[ch]));
    return mirror ? cells.reverse() : cells;
  });
}

function same(a: number[][], b: number[][]): boolean {
  return a.length === b.length && a.every((row, y) => row.length === b[y].length && row.every((v, x) => v === b[y][x]));
}

/** The recipe a crafting grid (size×size, row by row) makes, or null. */
export function findRecipe(grid: (ItemStack | null)[], size: number): Recipe | null {
  const shape = trim(grid, size);
  if (shape.length === 0) return null;
  for (const r of RECIPES) {
    if (same(shape, patternIds(r, false)) || same(shape, patternIds(r, true))) return r;
  }
  return null;
}

/** Use up one item from every filled cell (after taking a crafted result). */
export function consumeIngredients(grid: (ItemStack | null)[]) {
  for (let i = 0; i < grid.length; i++) {
    const s = grid[i];
    if (!s) continue;
    s.count--;
    if (s.count <= 0) grid[i] = null;
  }
}
