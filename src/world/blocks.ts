import { Tile } from '../assets/tiles';

export const BlockId = {
  Air: 0,
  Grass: 1,
  Dirt: 2,
  Stone: 3,
  Sand: 4,
  Water: 5,
  Log: 6,
  Leaves: 7,
  Snow: 8,
  Gravel: 9,
  Bedrock: 10,
  CoalOre: 11,
  IronOre: 12,
  GoldOre: 13,
  CrystalOre: 14,
  Cactus: 15,
  Ice: 16,
  TallGrass: 17,
  FlowerRed: 18,
  FlowerYellow: 19,
  DeadBush: 20,
  SpruceLeaves: 21,
  Torch: 22,
  Planks: 23,
  Cobblestone: 24,
  CraftingTable: 25,
  Furnace: 26,
  Glass: 27,
} as const;
export type BlockId = (typeof BlockId)[keyof typeof BlockId];

/**
 * How a block is drawn.
 * opaque: solid cube · cutout: cube with see-through holes (leaves) · liquid: see-through water ·
 * plant: two crossed see-through quads, not solid (grass, flowers).
 */
export type RenderKind = 'none' | 'opaque' | 'cutout' | 'liquid' | 'plant' | 'torch';

/** The tool that breaks a block fastest. */
export type ToolKind = 'pickaxe' | 'axe' | 'shovel';

export interface BlockDef {
  id: BlockId;
  name: string;
  render: RenderKind;
  /** Texture tile per face: top, bottom, sides. */
  top: Tile;
  bottom: Tile;
  side: Tile;
  /** Top/bottom texture may be rotated at random per block to hide tiling. */
  randomRotate: boolean;
  /** Seconds to break by hand (before tool speed). Infinity = unbreakable. */
  hardness: number;
  tool: ToolKind | null;
  /** Lowest tool tier that gets a drop (0 = hand is fine, 1 wood, 2 stone, 3 iron). */
  tier: number;
  /** Light given off, 0–15. */
  emit: number;
  /** See-through without dimming light (glass). */
  glassy: boolean;
}

const defs: BlockDef[] = [];
function def(id: BlockId, name: string, render: RenderKind, top: Tile, side = top, bottom = top, randomRotate = false) {
  defs[id] = { id, name, render, top, side, bottom, randomRotate, hardness: 1, tool: null, tier: 0, emit: 0, glassy: false };
}
/** Set how a block breaks: hardness (seconds by hand), best tool, and the tier needed to get a drop. */
function breaks(id: BlockId, hardness: number, tool: ToolKind | null = null, tier = 0) {
  Object.assign(defs[id], { hardness, tool, tier });
}

def(BlockId.Air, 'Air', 'none', Tile.Dirt);
def(BlockId.Grass, 'Grass', 'opaque', Tile.GrassTop, Tile.GrassSide, Tile.Dirt, true);
def(BlockId.Dirt, 'Dirt', 'opaque', Tile.Dirt, Tile.Dirt, Tile.Dirt, true);
def(BlockId.Stone, 'Stone', 'opaque', Tile.Stone, Tile.Stone, Tile.Stone, true);
def(BlockId.Sand, 'Sand', 'opaque', Tile.Sand, Tile.Sand, Tile.Sand, true);
def(BlockId.Water, 'Water', 'liquid', Tile.Water);
def(BlockId.Log, 'Log', 'opaque', Tile.LogTop, Tile.LogSide, Tile.LogTop);
def(BlockId.Leaves, 'Leaves', 'cutout', Tile.Leaves, Tile.Leaves, Tile.Leaves, true);
def(BlockId.Snow, 'Snow', 'opaque', Tile.Snow, Tile.SnowSide, Tile.Dirt, true);
def(BlockId.Gravel, 'Gravel', 'opaque', Tile.Gravel, Tile.Gravel, Tile.Gravel, true);
def(BlockId.Bedrock, 'Bedrock', 'opaque', Tile.Bedrock, Tile.Bedrock, Tile.Bedrock, true);
def(BlockId.CoalOre, 'Coal Ore', 'opaque', Tile.CoalOre, Tile.CoalOre, Tile.CoalOre, true);
def(BlockId.IronOre, 'Iron Ore', 'opaque', Tile.IronOre, Tile.IronOre, Tile.IronOre, true);
def(BlockId.GoldOre, 'Gold Ore', 'opaque', Tile.GoldOre, Tile.GoldOre, Tile.GoldOre, true);
def(BlockId.CrystalOre, 'Crystal Ore', 'opaque', Tile.CrystalOre, Tile.CrystalOre, Tile.CrystalOre, true);
def(BlockId.Cactus, 'Cactus', 'opaque', Tile.CactusTop, Tile.CactusSide, Tile.CactusTop);
def(BlockId.Ice, 'Ice', 'opaque', Tile.Ice, Tile.Ice, Tile.Ice, true);
def(BlockId.TallGrass, 'Tall Grass', 'plant', Tile.TallGrass);
def(BlockId.FlowerRed, 'Red Flower', 'plant', Tile.FlowerRed);
def(BlockId.FlowerYellow, 'Yellow Flower', 'plant', Tile.FlowerYellow);
def(BlockId.DeadBush, 'Dead Bush', 'plant', Tile.DeadBush);
def(BlockId.SpruceLeaves, 'Spruce Leaves', 'cutout', Tile.SpruceLeaves, Tile.SpruceLeaves, Tile.SpruceLeaves, true);

def(BlockId.Torch, 'Torch', 'torch', Tile.Torch);
def(BlockId.Planks, 'Planks', 'opaque', Tile.Planks);
def(BlockId.Cobblestone, 'Cobblestone', 'opaque', Tile.Cobblestone);
def(BlockId.CraftingTable, 'Crafting Table', 'opaque', Tile.CraftingTop, Tile.CraftingSide, Tile.Planks);
def(BlockId.Furnace, 'Furnace', 'opaque', Tile.FurnaceTop, Tile.FurnaceFront, Tile.FurnaceTop);
def(BlockId.Glass, 'Glass', 'cutout', Tile.Glass);
defs[BlockId.Torch].emit = 14;
defs[BlockId.Glass].glassy = true;

breaks(BlockId.Air, 0);
breaks(BlockId.Water, Infinity);
breaks(BlockId.Bedrock, Infinity);
for (const id of [BlockId.Grass, BlockId.Dirt, BlockId.Sand, BlockId.Snow]) breaks(id, 0.75, 'shovel');
breaks(BlockId.Gravel, 0.9, 'shovel');
breaks(BlockId.Stone, 2.2, 'pickaxe', 1);
breaks(BlockId.Cobblestone, 2.6, 'pickaxe', 1);
breaks(BlockId.Furnace, 3.5, 'pickaxe', 1);
breaks(BlockId.CoalOre, 3.2, 'pickaxe', 1);
breaks(BlockId.IronOre, 3.6, 'pickaxe', 2);
breaks(BlockId.GoldOre, 3.6, 'pickaxe', 3);
breaks(BlockId.CrystalOre, 4, 'pickaxe', 3);
breaks(BlockId.Ice, 0.8, 'pickaxe');
for (const id of [BlockId.Log, BlockId.Planks]) breaks(id, 2.4, 'axe');
breaks(BlockId.CraftingTable, 2.6, 'axe');
for (const id of [BlockId.Leaves, BlockId.SpruceLeaves]) breaks(id, 0.3);
breaks(BlockId.Cactus, 0.5);
breaks(BlockId.Glass, 0.4);
for (const id of [BlockId.TallGrass, BlockId.FlowerRed, BlockId.FlowerYellow, BlockId.DeadBush, BlockId.Torch]) breaks(id, 0);

export const BLOCKS: readonly BlockDef[] = defs;

export function blockDef(id: number): BlockDef {
  return defs[id] ?? defs[BlockId.Air];
}
