import { mulberry32 } from '../world/rng';
import { Tile, TILE_COUNT, TILE_SIZE } from './tiles';

/**
 * Paints every block texture as 16×16 pixel art, entirely in code.
 * Output: RGBA bytes, one tile after another (the layout a WebGL texture array expects).
 * Row 0 of each tile is the bottom of the texture.
 */

type RGB = [number, number, number];
const S = TILE_SIZE;

function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A tile being painted, in image coordinates (y = 0 is the top row). */
class Canvas16 {
  readonly px = new Uint8ClampedArray(S * S * 4);
  set(x: number, y: number, c: RGB, a = 255) {
    const i = (((y + S) % S) * S + ((x + S) % S)) * 4;
    this.px[i] = c[0];
    this.px[i + 1] = c[1];
    this.px[i + 2] = c[2];
    this.px[i + 3] = a;
  }
  get(x: number, y: number): RGB {
    const i = (((y + S) % S) * S + ((x + S) % S)) * 4;
    return [this.px[i], this.px[i + 1], this.px[i + 2]];
  }
  alpha(x: number, y: number): number {
    return this.px[(((y + S) % S) * S + ((x + S) % S)) * 4 + 3];
  }
}

/** Smooth, tileable value noise over the 16×16 tile, in [0, 1). */
function tileNoise(rand: () => number, cell: number): (x: number, y: number) => number {
  const n = S / cell;
  const grid = Array.from({ length: n * n }, () => rand());
  const g = (i: number, j: number) => grid[((j + n) % n) * n + ((i + n) % n)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / cell, fy = y / cell;
    const i = Math.floor(fx), j = Math.floor(fy);
    const tx = smooth(fx - i), ty = smooth(fy - j);
    const a = g(i, j) + (g(i + 1, j) - g(i, j)) * tx;
    const b = g(i, j + 1) + (g(i + 1, j + 1) - g(i, j + 1)) * tx;
    return a + (b - a) * ty;
  };
}

/** Fill with a palette (dark → light), choosing shades from blotchy noise plus per-pixel grain. */
function paletteFill(c: Canvas16, rand: () => number, palette: string[], cell = 4, grain = 0.35) {
  const cols = palette.map(hex);
  const noise = tileNoise(rand, cell);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const v = noise(x, y) * (1 - grain) + rand() * grain;
      c.set(x, y, cols[Math.min(cols.length - 1, Math.floor(v * cols.length))]);
    }
  }
}

const DIRT = ['#5b3d28', '#6b4730', '#785236', '#855c3d', '#926846'];
const GRASS = ['#3f7526', '#4b862c', '#569533', '#62a33a', '#72b444'];
const STONE = ['#6c6f73', '#787b80', '#83878c', '#8e9297', '#9a9ea3'];

function paintDirt(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, DIRT, 4, 0.45);
  // Small pebbles.
  const pebble = hex('#a0886b'), shade = hex('#4e3423');
  for (let k = 0; k < 5; k++) {
    const x = Math.floor(rand() * S), y = Math.floor(rand() * S);
    c.set(x, y, pebble);
    c.set(x + 1, y + 1, shade);
  }
}

function paintGrassTop(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, GRASS, 4, 0.5);
  // Lighter blade tips.
  const tip = hex('#86c457');
  for (let k = 0; k < 14; k++) c.set(Math.floor(rand() * S), Math.floor(rand() * S), tip);
}

function paintGrassSide(c: Canvas16, rand: () => number) {
  paintDirt(c, rand);
  const greens = GRASS.map(hex);
  for (let x = 0; x < S; x++) {
    const depth = 3 + Math.floor(rand() * 3) + (rand() < 0.2 ? 2 : 0);
    for (let y = 0; y < depth; y++) {
      const shade = y === depth - 1 ? 0 : Math.floor(rand() * greens.length);
      c.set(x, y, greens[shade]);
    }
  }
}

function paintStone(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, STONE, 4, 0.4);
  // Cracks: short dark wandering lines with a lighter edge.
  const crack = hex('#5d6064'), edge = hex('#a7abb0');
  for (let k = 0; k < 3; k++) {
    let x = Math.floor(rand() * S), y = Math.floor(rand() * S);
    for (let s = 0; s < 5; s++) {
      c.set(x, y, crack);
      c.set(x, y - 1, edge);
      x += rand() < 0.6 ? 1 : 0;
      y += rand() < 0.5 ? 1 : -1;
    }
  }
}

function paintSand(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#d2bf86', '#dbc98f', '#e2d199', '#e9d9a4', '#efe2b3'], 4, 0.55);
  const grain = hex('#c3ad72');
  for (let k = 0; k < 10; k++) c.set(Math.floor(rand() * S), Math.floor(rand() * S), grain);
}

function paintWater(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#2a5fb0', '#2f68ba', '#3672c4', '#3e7dcd', '#4a8ad6'], 8, 0.2);
  // Gentle horizontal ripple highlights.
  const hi = hex('#6aa7e6');
  for (let k = 0; k < 6; k++) {
    const y = Math.floor(rand() * S), x = Math.floor(rand() * S), len = 2 + Math.floor(rand() * 4);
    for (let i = 0; i < len; i++) c.set(x + i, y, hi);
  }
  for (let i = 3; i < c.px.length; i += 4) c.px[i] = 190;
}

function paintLogSide(c: Canvas16, rand: () => number) {
  const bark = ['#4a3220', '#563b26', '#62452c', '#6e4f33'].map(hex);
  for (let x = 0; x < S; x++) {
    const stripe = Math.floor(rand() * bark.length);
    for (let y = 0; y < S; y++) {
      const v = Math.max(0, Math.min(bark.length - 1, stripe + (rand() < 0.25 ? (rand() < 0.5 ? -1 : 1) : 0)));
      c.set(x, y, bark[v]);
    }
  }
  // Dark vertical grooves and a few knots.
  const groove = hex('#3a2617');
  for (let k = 0; k < 4; k++) {
    const x = Math.floor(rand() * S), y = Math.floor(rand() * S), len = 3 + Math.floor(rand() * 6);
    for (let i = 0; i < len; i++) c.set(x, y + i, groove);
  }
}

function paintLogTop(c: Canvas16, rand: () => number) {
  const rings = ['#b08a55', '#9c7745', '#b99460', '#a7814e'].map(hex);
  const bark = hex('#563b26');
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x - 7.5, dy = y - 7.5;
      const r = Math.max(Math.abs(dx), Math.abs(dy)) + (rand() - 0.5) * 0.6;
      c.set(x, y, r > 6.6 ? bark : rings[Math.floor(r / 1.5) % rings.length]);
    }
  }
}

function paintLeaves(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#2d5e1c', '#356b21', '#3e7a27', '#48892e', '#559a36'], 2, 0.5);
  // Holes so light shows through (alpha-tested in the shader).
  for (let k = 0; k < 34; k++) c.set(Math.floor(rand() * S), Math.floor(rand() * S), hex('#2d5e1c'), 0);
}

function paintSnow(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#dfe7ef', '#e8eef5', '#f0f5fa', '#f7fafd'], 4, 0.4);
  const sparkle = hex('#ffffff'), blue = hex('#cfdbe8');
  for (let k = 0; k < 8; k++) c.set(Math.floor(rand() * S), Math.floor(rand() * S), rand() < 0.5 ? sparkle : blue);
}

function paintSnowSide(c: Canvas16, rand: () => number) {
  paintDirt(c, rand);
  const whites = ['#dfe7ef', '#e8eef5', '#f0f5fa'].map(hex);
  for (let x = 0; x < S; x++) {
    const depth = 3 + Math.floor(rand() * 3);
    for (let y = 0; y < depth; y++) c.set(x, y, whites[Math.floor(rand() * whites.length)]);
  }
}

function paintGravel(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#5f5b58', '#6f6a66', '#807a75', '#8f8984', '#a09a94'], 2, 0.6);
  const brown = hex('#7a6553');
  for (let k = 0; k < 8; k++) c.set(Math.floor(rand() * S), Math.floor(rand() * S), brown);
}

function paintBedrock(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#1f2022', '#2e3033', '#45484c', '#5e6166', '#7b7f84'], 2, 0.7);
}

/** Stone with clusters of coloured ore pieces, each with a light highlight and dark edge. */
function oreTile(colours: string[]) {
  return (c: Canvas16, rand: () => number) => {
    paintStone(c, rand);
    const [dark, mid, light] = colours.map(hex);
    for (let k = 0; k < 5; k++) {
      const cx = 2 + Math.floor(rand() * 12), cy = 2 + Math.floor(rand() * 12);
      const cells: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1]].filter(() => rand() < 0.8) as [number, number][];
      if (cells.length === 0) cells.push([0, 0]);
      for (const [dx, dy] of cells) c.set(cx + dx, cy + dy, mid);
      c.set(cx + cells[0][0], cy + cells[0][1], light);
      c.set(cx + 2, cy + 2, dark);
    }
  };
}

function paintCactusSide(c: Canvas16, rand: () => number) {
  const greens = ['#2f6b24', '#377a2a', '#408830', '#4a9637'].map(hex);
  for (let x = 0; x < S; x++) {
    // Vertical ribs: brighter in the middle of each rib.
    const rib = [1, 2, 3, 2, 1, 0, 1, 2][x % 8];
    for (let y = 0; y < S; y++) c.set(x, y, greens[Math.max(0, Math.min(3, rib + (rand() < 0.2 ? -1 : 0)))]);
  }
  const spine = hex('#e8e2c0');
  for (let k = 0; k < 10; k++) c.set(Math.floor(rand() * 8) * 2 + 1, Math.floor(rand() * S), spine);
  for (let x = 0; x < S; x++) { c.set(x, 0, greens[0]); }
}

function paintCactusTop(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#3c812d', '#468f33', '#4f9c3a'], 4, 0.4);
  const rim = hex('#2f6b24');
  for (let i = 0; i < S; i++) { c.set(i, 0, rim); c.set(i, S - 1, rim); c.set(0, i, rim); c.set(S - 1, i, rim); }
  const spine = hex('#e8e2c0');
  for (let k = 0; k < 4; k++) c.set(4 + Math.floor(rand() * 8), 4 + Math.floor(rand() * 8), spine);
}

function paintIce(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#8fb8e6', '#9cc3ec', '#a9cdf1', '#b8d8f5'], 8, 0.2);
  // Diagonal glints and a few cracks.
  const glint = hex('#e6f2ff'), crack = hex('#7aa3d4');
  for (let k = 0; k < 3; k++) {
    const x = Math.floor(rand() * S), y = Math.floor(rand() * S), len = 3 + Math.floor(rand() * 4);
    for (let i = 0; i < len; i++) c.set(x + i, y - i, glint);
  }
  for (let k = 0; k < 2; k++) {
    let x = Math.floor(rand() * S), y = Math.floor(rand() * S);
    for (let i = 0; i < 5; i++) { c.set(x, y, crack); x += 1; y += rand() < 0.5 ? 1 : 0; }
  }
}

/** Clear tile for plants: everything see-through until painted. */
function clear(c: Canvas16) {
  for (let i = 3; i < c.px.length; i += 4) c.px[i] = 0;
}

/** Draw a blade/stem from the bottom row upwards, leaning a little. */
function blade(c: Canvas16, rand: () => number, x: number, height: number, colours: RGB[]) {
  let fx = x;
  const lean = (rand() - 0.5) * 0.5;
  for (let i = 0; i < height; i++) {
    const y = S - 1 - i;
    c.set(Math.round(fx), y, colours[Math.min(colours.length - 1, Math.floor((i / height) * colours.length))]);
    fx += lean;
  }
}

function paintTallGrass(c: Canvas16, rand: () => number) {
  clear(c);
  const greens = ['#3f7526', '#4b862c', '#569533', '#62a33a', '#78b84a'].map(hex);
  for (let x = 1; x < S - 1; x += 1) if (rand() < 0.6) blade(c, rand, x, 5 + Math.floor(rand() * 9), greens);
}

function flower(petal: string[], centre: string) {
  return (c: Canvas16, rand: () => number) => {
    clear(c);
    const stem = ['#3f7526', '#4b862c', '#569533'].map(hex);
    blade(c, rand, 7, 9, stem);
    // A leaf on each side of the stem.
    c.set(6, 12, stem[2]); c.set(5, 11, stem[1]);
    c.set(9, 13, stem[2]); c.set(10, 12, stem[1]);
    const [dark, mid, light] = petal.map(hex);
    const cy = 5, cx = 7;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1]]) c.set(cx + dx, cy + dy, Math.abs(dx) + Math.abs(dy) === 2 ? dark : mid);
    c.set(cx - 2, cy, dark); c.set(cx + 2, cy, dark); c.set(cx, cy - 2, light); c.set(cx, cy + 2, dark);
    c.set(cx, cy, hex(centre));
  };
}

function paintDeadBush(c: Canvas16, rand: () => number) {
  clear(c);
  const twigs = ['#6b4a2b', '#7d5a36', '#8f6b42'].map(hex);
  for (let k = 0; k < 6; k++) {
    let x = 7 + (rand() - 0.5) * 2, y = S - 1;
    const dx = (rand() - 0.5) * 1.4;
    const len = 5 + Math.floor(rand() * 7);
    for (let i = 0; i < len; i++) { c.set(Math.round(x), y, twigs[Math.floor(rand() * 3)]); x += dx; y -= 1; }
  }
}

function paintSpruceLeaves(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, ['#1e3d22', '#244828', '#2b532f', '#335e36', '#3c6a3f'], 2, 0.5);
  for (let k = 0; k < 28; k++) c.set(Math.floor(rand() * S), Math.floor(rand() * S), hex('#1e3d22'), 0);
}

function paintTorch(c: Canvas16) {
  clear(c);
  // Stick in the middle two columns (x 7–8), flame on top (rows 0–3 from the top of a 10-high stick).
  const wood = ['#5a3b20', '#7a5230', '#94683e'].map(hex);
  for (let y = 6; y < S; y++) { c.set(7, y, wood[1]); c.set(8, y, wood[y % 3 === 0 ? 0 : 2]); }
  const flame = ['#fff6c8', '#ffd24a', '#ff9a2a', '#e0571c'].map(hex);
  c.set(7, 6, flame[0]); c.set(8, 6, flame[1]);
  c.set(7, 7, flame[1]); c.set(8, 7, flame[2]);
  // The tile's top rows hold a brighter flame for the stick's top face.
  for (let y = 14; y < S; y++) for (let x = 7; x <= 8; x++) c.set(x, y, wood[1]);
}

const PLANK = ['#8a6238', '#9a6f40', '#a87b48', '#b58652', '#c0915b'];
function paintPlanks(c: Canvas16, rand: () => number) {
  const cols = PLANK.map(hex);
  const seam = hex('#5e4024'), light = hex('#c99c66');
  for (let y = 0; y < S; y++) {
    const board = Math.floor(y / 4);
    for (let x = 0; x < S; x++) {
      const grain = Math.floor((Math.sin(x * 0.7 + board * 3) * 0.5 + 0.5) * 3 + rand() * 2);
      c.set(x, y, cols[Math.min(4, grain)]);
    }
    if (y % 4 === 3) for (let x = 0; x < S; x++) c.set(x, y, seam);
    if (y % 4 === 0) for (let x = 0; x < S; x++) if (rand() < 0.5) c.set(x, y, light);
  }
  // Board ends, staggered.
  for (let b = 0; b < 4; b++) { const x = (b % 2 ? 4 : 11); for (let y = b * 4; y < b * 4 + 3; y++) c.set(x, y, seam); }
}

function paintCobblestone(c: Canvas16, rand: () => number) {
  const cols = ['#5a5d61', '#6f7276', '#808388', '#92969b', '#a3a7ac'].map(hex);
  const mortar = hex('#45484c');
  // Rounded stones on a dark mortar background.
  for (let i = 0; i < S * S; i++) c.set(i % S, Math.floor(i / S), mortar);
  const stones = [[3, 3, 3], [10, 2, 3], [6, 8, 3], [13, 9, 3], [2, 12, 3], [10, 13, 2.5], [0, 7, 2]];
  for (const [sx, sy, r] of stones) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const d = Math.hypot(x * 0.9, y);
      if (d > r + rand() * 0.6) continue;
      const shade = Math.max(0, Math.min(4, Math.round(3 - y * 0.45 - d * 0.25 + rand() * 1.2)));
      c.set(sx + x, sy + y, cols[shade]);
    }
  }
}

function paintCraftingTop(c: Canvas16, rand: () => number) {
  paintPlanks(c, rand);
  const frame = hex('#5e4024'), grid = hex('#7a5530');
  for (let i = 0; i < S; i++) { c.set(i, 0, frame); c.set(i, S - 1, frame); c.set(0, i, frame); c.set(S - 1, i, frame); }
  for (let i = 2; i < S - 2; i++) { c.set(i, 5, grid); c.set(i, 10, grid); c.set(5, i, grid); c.set(10, i, grid); }
}

function paintCraftingSide(c: Canvas16, rand: () => number) {
  paintPlanks(c, rand);
  const top = hex('#6b4a2a');
  for (let x = 0; x < S; x++) { c.set(x, 0, top); c.set(x, 1, top); }
  // A saw and a hammer hanging on the side.
  const metal = hex('#c3c7cc'), dark = hex('#6c7075'), handle = hex('#4a2f19');
  for (let y = 4; y < 12; y++) { c.set(3, y, metal); c.set(4, y, y % 2 ? dark : metal); }
  c.set(3, 12, handle); c.set(4, 12, handle); c.set(3, 13, handle); c.set(4, 13, handle);
  for (let y = 6; y < 14; y++) c.set(11, y, handle);
  for (let x = 9; x <= 13; x++) { c.set(x, 4, dark); c.set(x, 5, metal); }
}

function paintFurnaceFront(c: Canvas16, rand: () => number) {
  paintCobblestone(c, rand);
  const dark = hex('#1d1e20'), rim = hex('#3b3d40'), ember = hex('#7a3a18');
  for (let y = 7; y < 13; y++) for (let x = 4; x < 12; x++) c.set(x, y, dark);
  for (let x = 3; x < 13; x++) { c.set(x, 6, rim); c.set(x, 13, rim); }
  for (let y = 6; y < 14; y++) { c.set(3, y, rim); c.set(12, y, rim); }
  for (let x = 5; x < 11; x++) if (rand() < 0.5) c.set(x, 12, ember);
  for (let x = 4; x < 12; x++) c.set(x, 3, rim);
}

function paintFurnaceTop(c: Canvas16, rand: () => number) {
  paletteFill(c, rand, STONE, 4, 0.3);
  const edge = hex('#5d6064');
  for (let i = 0; i < S; i++) { c.set(i, 0, edge); c.set(i, S - 1, edge); c.set(0, i, edge); c.set(S - 1, i, edge); }
}

function paintGlass(c: Canvas16) {
  clear(c);
  const frame = hex('#d8eef2'), shine = hex('#ffffff');
  for (let i = 0; i < S; i++) { c.set(i, 0, frame); c.set(i, S - 1, frame); c.set(0, i, frame); c.set(S - 1, i, frame); }
  for (let i = 0; i < 4; i++) { c.set(3 + i, 4 - i, shine); c.set(9 + i, 11 - i, shine, 200); }
  const corner = hex('#a9c4ca');
  for (const [x, y] of [[0, 0], [S - 1, 0], [0, S - 1], [S - 1, S - 1]]) c.set(x, y, corner);
}

const PAINTERS: Record<number, (c: Canvas16, rand: () => number) => void> = {
  [Tile.GrassTop]: paintGrassTop,
  [Tile.GrassSide]: paintGrassSide,
  [Tile.Dirt]: paintDirt,
  [Tile.Stone]: paintStone,
  [Tile.Sand]: paintSand,
  [Tile.Water]: paintWater,
  [Tile.LogSide]: paintLogSide,
  [Tile.LogTop]: paintLogTop,
  [Tile.Leaves]: paintLeaves,
  [Tile.Snow]: paintSnow,
  [Tile.SnowSide]: paintSnowSide,
  [Tile.Gravel]: paintGravel,
  [Tile.Bedrock]: paintBedrock,
  [Tile.CoalOre]: oreTile(['#1a1a1a', '#2b2b2b', '#4a4a4a']),
  [Tile.IronOre]: oreTile(['#8a5a3c', '#c8916a', '#e6c2a2']),
  [Tile.GoldOre]: oreTile(['#a8801c', '#f2c93a', '#fff1a0']),
  [Tile.CrystalOre]: oreTile(['#1f8fa3', '#4fd8e8', '#c8fbff']),
  [Tile.CactusSide]: paintCactusSide,
  [Tile.CactusTop]: paintCactusTop,
  [Tile.Ice]: paintIce,
  [Tile.TallGrass]: paintTallGrass,
  [Tile.FlowerRed]: flower(['#8f1f24', '#d23a3a', '#ff7b6b'], '#f5d142'),
  [Tile.FlowerYellow]: flower(['#b88a12', '#f2c93a', '#fff0a0'], '#c26a1a'),
  [Tile.DeadBush]: paintDeadBush,
  [Tile.SpruceLeaves]: paintSpruceLeaves,
  [Tile.Torch]: paintTorch,
  [Tile.Planks]: paintPlanks,
  [Tile.Cobblestone]: paintCobblestone,
  [Tile.CraftingTop]: paintCraftingTop,
  [Tile.CraftingSide]: paintCraftingSide,
  [Tile.FurnaceFront]: paintFurnaceFront,
  [Tile.FurnaceTop]: paintFurnaceTop,
  [Tile.Glass]: paintGlass,
};

/** Paint every tile. Deterministic: the same textures every run. */
export function paintAtlas(): Uint8Array {
  const out = new Uint8Array(TILE_COUNT * S * S * 4);
  for (let t = 0; t < TILE_COUNT; t++) {
    const painter = PAINTERS[t];
    if (!painter) throw new Error(`No painter for tile ${t}`);
    const c = new Canvas16();
    painter(c, mulberry32(1000 + t * 7919));
    // Copy, flipping so row 0 is the bottom of the texture.
    for (let y = 0; y < S; y++) {
      const src = y * S * 4;
      const dst = t * S * S * 4 + (S - 1 - y) * S * 4;
      out.set(c.px.subarray(src, src + S * 4), dst);
    }
  }
  return out;
}

