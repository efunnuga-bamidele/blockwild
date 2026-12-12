import { BLOCKS, BlockId, blockDef, type ToolKind } from '../world/blocks';

/**
 * Everything that can sit in an inventory slot. Ids below 256 are blocks (see world/blocks.ts);
 * ids from 256 up are items that can't be placed: materials, food and tools.
 */
export const ItemId = {
  Stick: 256,
  Coal: 257,
  IronIngot: 258,
  GoldIngot: 259,
  Crystal: 260,
  Apple: 261,
  RawMeat: 262,
  CookedMeat: 263,
} as const;

export type ToolType = ToolKind | 'sword';
export const TOOL_TYPES: ToolType[] = ['pickaxe', 'axe', 'shovel', 'sword'];
export const TIERS = [
  { name: 'Wooden', material: BlockId.Planks as number, speed: 2, durability: 60, colours: ['#6b4a26', '#a87b48', '#d2a56e'] },
  { name: 'Stone', material: BlockId.Cobblestone as number, speed: 4, durability: 132, colours: ['#4e5155', '#868a8f', '#b4b8bd'] },
  { name: 'Iron', material: ItemId.IronIngot as number, speed: 6, durability: 250, colours: ['#7d8288', '#d4d8dc', '#ffffff'] },
  { name: 'Crystal', material: ItemId.Crystal as number, speed: 8, durability: 1500, colours: ['#1f8fa3', '#4fd8e8', '#d8fdff'] },
];
const TOOL_BASE = 280;

/** The id of a tool: tier 1–4 (wood, stone, iron, crystal). */
export function toolId(type: ToolType, tier: number): number {
  return TOOL_BASE + (tier - 1) * TOOL_TYPES.length + TOOL_TYPES.indexOf(type);
}

export interface ToolInfo {
  type: ToolType;
  tier: number;
  speed: number;
  durability: number;
  /** Damage dealt to creatures, in half-hearts. */
  damage: number;
}

export function toolInfo(id: number): ToolInfo | null {
  const k = id - TOOL_BASE;
  if (k < 0 || k >= TIERS.length * TOOL_TYPES.length) return null;
  const tier = Math.floor(k / TOOL_TYPES.length) + 1;
  const type = TOOL_TYPES[k % TOOL_TYPES.length];
  const t = TIERS[tier - 1];
  const damage = (type === 'sword' ? 4 : type === 'axe' ? 3 : 2) + tier;
  return { type, tier, speed: t.speed, durability: t.durability, damage };
}

export interface FoodInfo {
  /** Hunger points restored (20 = full). */
  hunger: number;
  saturation: number;
}
const FOOD: Record<number, FoodInfo> = {
  [ItemId.Apple]: { hunger: 4, saturation: 2.4 },
  [ItemId.RawMeat]: { hunger: 3, saturation: 1.8 },
  [ItemId.CookedMeat]: { hunger: 8, saturation: 12.8 },
};
export function foodInfo(id: number): FoodInfo | null {
  return FOOD[id] ?? null;
}

const ITEM_NAMES: Record<number, string> = {
  [ItemId.Stick]: 'Stick',
  [ItemId.Coal]: 'Coal',
  [ItemId.IronIngot]: 'Iron Ingot',
  [ItemId.GoldIngot]: 'Gold Ingot',
  [ItemId.Crystal]: 'Crystal',
  [ItemId.Apple]: 'Apple',
  [ItemId.RawMeat]: 'Raw Meat',
  [ItemId.CookedMeat]: 'Cooked Meat',
};

export function isBlock(id: number): boolean {
  return id > 0 && id < 256;
}

export function itemName(id: number): string {
  if (isBlock(id)) return blockDef(id).name;
  const tool = toolInfo(id);
  if (tool) return `${TIERS[tool.tier - 1].name} ${tool.type[0].toUpperCase()}${tool.type.slice(1)}`;
  return ITEM_NAMES[id] ?? 'Unknown';
}

/** How many fit in one slot. */
export function maxStack(id: number): number {
  if (toolInfo(id)) return 1;
  return 64;
}

/** Every item id that exists, for checks and the Creative catalogue. */
export function allItemIds(): number[] {
  const ids = BLOCKS.filter((b) => b && b.id !== BlockId.Air).map((b) => b.id as number);
  ids.push(...Object.values(ItemId));
  for (let tier = 1; tier <= TIERS.length; tier++) for (const t of TOOL_TYPES) ids.push(toolId(t, tier));
  return ids;
}

/**
 * What breaking a block gives you in Survival.
 * @param toolTier tier of the pickaxe/axe/shovel held, if it is the right kind for this block (0 = none)
 * @param rand a random number 0..1 (for chance drops such as apples)
 */
export function dropsFor(blockId: number, toolTier: number, rand: number): { id: number; count: number }[] {
  const def = blockDef(blockId);
  if (toolTier < def.tier) return []; // too weak a tool: the block breaks but gives nothing
  switch (blockId) {
    case BlockId.Grass:
    case BlockId.Snow:
      return [{ id: BlockId.Dirt, count: 1 }];
    case BlockId.Stone:
      return [{ id: BlockId.Cobblestone, count: 1 }];
    case BlockId.CoalOre:
      return [{ id: ItemId.Coal, count: 1 }];
    case BlockId.CrystalOre:
      return [{ id: ItemId.Crystal, count: 1 }];
    case BlockId.Leaves:
      return rand < 0.08 ? [{ id: ItemId.Apple, count: 1 }] : rand < 0.2 ? [{ id: ItemId.Stick, count: 1 }] : [];
    case BlockId.SpruceLeaves:
      return rand < 0.15 ? [{ id: ItemId.Stick, count: 1 }] : [];
    case BlockId.TallGrass:
    case BlockId.Ice:
    case BlockId.Water:
    case BlockId.Bedrock:
    case BlockId.Glass:
      return [];
    case BlockId.DeadBush:
      return [{ id: ItemId.Stick, count: 1 + Math.floor(rand * 2) }];
    default:
      return [{ id: blockId, count: 1 }];
  }
}

/** Furnace recipes: what each input turns into. */
export const SMELTING: Record<number, number> = {
  [BlockId.IronOre]: ItemId.IronIngot,
  [BlockId.GoldOre]: ItemId.GoldIngot,
  [BlockId.Sand]: BlockId.Glass,
  [BlockId.Cobblestone]: BlockId.Stone,
  [BlockId.Log]: ItemId.Coal,
  [ItemId.RawMeat]: ItemId.CookedMeat,
};

/** Seconds of furnace heat each fuel gives (one item takes 10 s to smelt). */
export const FUEL: Record<number, number> = {
  [ItemId.Coal]: 80,
  [BlockId.Log]: 15,
  [BlockId.Planks]: 15,
  [BlockId.CraftingTable]: 15,
  [ItemId.Stick]: 5,
  [BlockId.DeadBush]: 5,
};

/** The Creative catalogue: every block, then materials, food and tools. */
export const CREATIVE_ITEMS: number[] = [
  BlockId.Grass, BlockId.Dirt, BlockId.Stone, BlockId.Cobblestone, BlockId.Gravel, BlockId.Sand, BlockId.Snow, BlockId.Ice,
  BlockId.Log, BlockId.Planks, BlockId.Leaves, BlockId.SpruceLeaves, BlockId.Cactus, BlockId.Glass,
  BlockId.CraftingTable, BlockId.Furnace, BlockId.Torch,
  BlockId.CoalOre, BlockId.IronOre, BlockId.GoldOre, BlockId.CrystalOre, BlockId.Bedrock,
  BlockId.TallGrass, BlockId.FlowerRed, BlockId.FlowerYellow, BlockId.DeadBush, BlockId.Water,
  ItemId.Stick, ItemId.Coal, ItemId.IronIngot, ItemId.GoldIngot, ItemId.Crystal,
  ItemId.Apple, ItemId.RawMeat, ItemId.CookedMeat,
  ...[1, 2, 3, 4].flatMap((tier) => TOOL_TYPES.map((t) => toolId(t, tier))),
];

// Fail loudly if something is added without deciding whether Creative offers it.
const offered = new Set(CREATIVE_ITEMS);
for (const id of allItemIds()) if (!offered.has(id)) throw new Error(`${itemName(id)} missing from CREATIVE_ITEMS`);
