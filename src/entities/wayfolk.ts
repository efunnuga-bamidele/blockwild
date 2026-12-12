import type { ItemStack } from '../items/inventory';
import { ItemId, toolId } from '../items/items';
import { BlockId } from '../world/blocks';

/**
 * What the Wayfolk say and trade. They wander between small camps, mutter in their own
 * sing-song tongue, and swap goods for materials. All lines are original to this game.
 */
export interface Trade {
  give: ItemStack;
  get: ItemStack;
}

export const TRADE_TITLES: Record<string, string> = {
  forager: 'Forager',
  smith: 'Smith',
  glazier: 'Glazier',
};

export const INTRODUCTIONS: Record<string, string> = {
  forager: 'I gather what the land gives. Fruit, wood, the odd shiny stone.',
  smith: 'Iron and fire, that is my trade. Bring me metal and I will make it worth your while.',
  glazier: 'Glass is only sand that has been patient somewhere hot.',
};

export const TRADES: Record<string, Trade[]> = {
  forager: [
    { give: { id: BlockId.Planks, count: 6 }, get: { id: ItemId.Apple, count: 2 } },
    { give: { id: ItemId.RawMeat, count: 3 }, get: { id: ItemId.CookedMeat, count: 3 } },
    { give: { id: ItemId.IronIngot, count: 1 }, get: { id: BlockId.Torch, count: 8 } },
  ],
  smith: [
    { give: { id: ItemId.IronIngot, count: 4 }, get: { id: toolId('pickaxe', 3), count: 1 } },
    { give: { id: ItemId.IronIngot, count: 3 }, get: { id: toolId('sword', 3), count: 1 } },
    { give: { id: ItemId.GoldIngot, count: 2 }, get: { id: ItemId.Crystal, count: 1 } },
  ],
  glazier: [
    { give: { id: BlockId.Sand, count: 8 }, get: { id: BlockId.Glass, count: 6 } },
    { give: { id: BlockId.Cobblestone, count: 16 }, get: { id: ItemId.IronIngot, count: 2 } },
    { give: { id: ItemId.Coal, count: 4 }, get: { id: BlockId.Torch, count: 12 } },
  ],
};

export const GREETINGS = [
  'Well met, traveller. The road has been quiet today.',
  'Ah, a new face! Not many come out this far.',
  'Mind the door. It sticks when the weather turns.',
  'Warm yourself by the furnace if you like. Just leave the bread alone.',
  'Oh! You startled me. Good day to you.',
];

export const TIPS = [
  'Glooms hate the sun. If night catches you out, dig in and wait for morning.',
  'Put a torch every few steps in a cave. The dark is where Glooms gather.',
  'Wood first, then stone, then iron. Rushing your tools only breaks them.',
  'Iron ore wants a stone pick at least. Gold and crystal want iron.',
  'Sand in a furnace makes glass. Pretty windows, poor walls.',
  'Hungry? Cook your meat. Raw keeps you going; cooked keeps you strong.',
  'Logs burn in a furnace, but coal burns many times longer.',
  'A fall from high up hurts more than you would think. Take the long way down.',
  'Keep your belly full and your wounds will close on their own.',
];

export const RUMOURS = [
  'My cousin swears there is crystal deep under the hills, glowing blue in the dark.',
  'They say the snowfields go on forever if you walk long enough.',
  'A Mossback once ate my whole garden. Every last leaf.',
  'Some nights I hear tapping under the floor. Probably nothing.',
  'The desert camps build with stone. Wood cracks in that heat.',
  'Hares are faster than they look. I have never caught one, and I have tried.',
];

export const COMPLAINTS = ['Hey! Watch it!', 'Ow! What was that for?', 'Is that how you greet everyone?', 'Keep your hands to yourself!'];

export const FAREWELLS = ['Safe roads.', 'Come back before dark.', 'Mind the Glooms out there.'];

export function pick<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}
