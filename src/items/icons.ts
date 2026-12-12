import { paintAtlas } from '../assets/textures';
import { TILE_SIZE } from '../assets/tiles';
import { blockDef } from '../world/blocks';
import { isBlock, ItemId, TIERS, toolInfo } from './items';

/**
 * Inventory icons. Blocks are drawn as small 3D cubes (top, left and right faces, shaded like the
 * world's lighting); plants are drawn flat. Icons are drawn once and cached as image URLs.
 */
const ICON_SIZE = 64;
const TILE_BYTES = TILE_SIZE * TILE_SIZE * 4;

let atlas: Uint8Array | null = null;
const tiles = new Map<string, HTMLCanvasElement>();
const icons = new Map<number, string>();

/** One texture tile as a 16×16 canvas. `solid` fills see-through pixels (leaf holes) with a dark shade. */
function tileCanvas(tile: number, solid: boolean): HTMLCanvasElement {
  const key = `${tile}:${solid}`;
  const cached = tiles.get(key);
  if (cached) return cached;
  atlas ??= paintAtlas();
  const c = document.createElement('canvas');
  c.width = c.height = TILE_SIZE;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
  // Atlas rows run bottom-up; canvas rows run top-down.
  for (let y = 0; y < TILE_SIZE; y++) {
    const src = tile * TILE_BYTES + (TILE_SIZE - 1 - y) * TILE_SIZE * 4;
    img.data.set(atlas.subarray(src, src + TILE_SIZE * 4), y * TILE_SIZE * 4);
  }
  if (solid) {
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] < 128) {
        img.data[i] *= 0.6; img.data[i + 1] *= 0.6; img.data[i + 2] *= 0.6;
      }
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tiles.set(key, c);
  return c;
}

/** Draw a tile onto a parallelogram: origin plus two edge vectors (in icon pixels). */
function face(ctx: CanvasRenderingContext2D, tile: HTMLCanvasElement, ox: number, oy: number, ux: number, uy: number, vx: number, vy: number, shade: number) {
  const k = 1 / TILE_SIZE;
  ctx.setTransform(ux * k, uy * k, vx * k, vy * k, ox, oy);
  ctx.drawImage(tile, 0, 0);
  if (shade > 0) {
    ctx.fillStyle = `rgba(0, 0, 0, ${shade})`;
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
  }
}

export function itemIcon(id: number): string {
  const cached = icons.get(id);
  if (cached) return cached;
  if (!isBlock(id)) {
    const url = spriteIcon(id);
    icons.set(id, url);
    return url;
  }
  const def = blockDef(id);
  const c = document.createElement('canvas');
  c.width = c.height = ICON_SIZE;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  if (def.render === 'plant') {
    ctx.drawImage(tileCanvas(def.side, false), 8, 8, 48, 48);
  } else {
    const solid = def.render !== 'liquid';
    const top = tileCanvas(def.top, solid), side = tileCanvas(def.side, solid);
    if (!solid) ctx.globalAlpha = 0.85;
    // Isometric cube: top diamond, then the left and right faces below it.
    face(ctx, top, 4, 17, 28, -14, 28, 14, 0);
    face(ctx, side, 4, 17, 28, 14, 0, 31, 0.22);
    face(ctx, side, 32, 31, 28, -14, 0, 31, 0.4);
  }
  const url = c.toDataURL();
  icons.set(id, url);
  return url;
}

// ---------- Flat 16×16 pixel sprites for items that aren't blocks ----------

type Px = Map<string, string>;
const put = (px: Px, x: number, y: number, c: string) => { if (x >= 0 && y >= 0 && x < 16 && y < 16) px.set(`${x},${y}`, c); };

/** A rod from bottom-left towards top-right: the handle of every tool. */
function handle(px: Px, from: number, to: number) {
  for (let i = from; i <= to; i++) put(px, 2 + i, 13 - i, i % 3 === 0 ? '#5a3b20' : '#8a5e34');
}

/** Round blob with light from the top-left. */
function blob(px: Px, cx: number, cy: number, r: number, colours: string[], squash = 1) {
  for (let y = -6; y <= 6; y++)
    for (let x = -6; x <= 6; x++) {
      const d = Math.hypot(x, y / squash);
      if (d > r) continue;
      const light = (-x - y) / (r * 2) + 0.5 - d / (r * 3);
      put(px, cx + x, cy + y, colours[Math.max(0, Math.min(colours.length - 1, Math.round(light * (colours.length - 1) + 0.3)))]);
    }
}

function drawTool(px: Px, type: string, colours: string[]) {
  const [dark, mid, light] = colours;
  if (type === 'sword') {
    for (let i = 0; i < 9; i++) { put(px, 5 + i, 10 - i, mid); put(px, 6 + i, 10 - i, i % 2 ? light : mid); put(px, 5 + i, 9 - i, light); }
    put(px, 14, 1, light);
    for (const [x, y] of [[2, 9], [3, 10], [4, 11], [5, 12], [6, 13]]) put(px, x, y, dark); // guard
    put(px, 2, 13, '#5a3b20'); put(px, 3, 12, '#8a5e34'); put(px, 4, 12, '#8a5e34'); put(px, 1, 14, '#5a3b20');
    return;
  }
  handle(px, 0, 9);
  if (type === 'pickaxe') {
    const arc = [[3, 3], [4, 2], [5, 2], [6, 1], [7, 1], [8, 1], [9, 1], [10, 2], [11, 2], [12, 3], [13, 4], [13, 5], [14, 6], [14, 7], [14, 8], [13, 9], [13, 10], [12, 11]];
    arc.forEach(([x, y], i) => { put(px, x, y, i < 9 ? light : mid); put(px, x - (i > 8 ? 1 : 0), y + (i <= 8 ? 1 : 0), i % 4 === 0 ? dark : mid); });
  } else if (type === 'axe') {
    for (let y = 1; y <= 7; y++) for (let x = 8; x <= 13; x++) {
      if (x - 8 + (y - 1) < 2 || (13 - x) + (7 - y) < 1) continue;
      put(px, x, y, x < 10 ? light : y > 5 ? dark : mid);
    }
  } else if (type === 'shovel') {
    for (let y = 1; y <= 6; y++) for (let x = 9; x <= 14; x++) {
      const d = Math.hypot(x - 11.5, y - 3.5);
      if (d > 2.9) continue;
      put(px, x, y, d < 1.2 ? light : x + y < 14 ? light : y > 4 ? dark : mid);
    }
    put(px, 9, 6, dark); put(px, 10, 6, mid);
  }
}

function drawItem(px: Px, id: number) {
  const tool = toolInfo(id);
  if (tool) return drawTool(px, tool.type, TIERS[tool.tier - 1].colours);
  switch (id) {
    case ItemId.Stick:
      handle(px, 0, 11);
      for (let i = 0; i <= 11; i++) put(px, 3 + i, 13 - i, '#a87b48');
      break;
    case ItemId.Coal:
      blob(px, 8, 8, 5.5, ['#0e0e10', '#1c1c1f', '#2e2e33', '#4a4a52', '#6c6c78']);
      put(px, 6, 6, '#9a9aa8'); put(px, 10, 9, '#4a4a52');
      break;
    case ItemId.IronIngot:
    case ItemId.GoldIngot: {
      const c = id === ItemId.IronIngot ? ['#6f747a', '#b9bec4', '#e8ecef', '#ffffff'] : ['#8a6512', '#d9a72a', '#ffd95a', '#fff4c0'];
      for (let y = 5; y <= 11; y++) for (let x = 2; x <= 13; x++) {
        const top = y < 8;
        if (top && (x < 2 + (8 - y) || x > 13 - (8 - y))) continue;
        put(px, x, y, top ? c[2] : y === 11 ? c[0] : c[1]);
      }
      put(px, 5, 5, c[3]); put(px, 6, 5, c[3]);
      break;
    }
    case ItemId.Crystal:
      for (let y = 2; y <= 14; y++) {
        const half = y <= 6 ? (y - 2) * 1.3 + 1 : (14 - y) * 0.75;
        for (let x = Math.round(8 - half); x <= Math.round(7 + half); x++) put(px, x, y, y <= 6 ? (x < 8 ? '#d8fdff' : '#4fd8e8') : x < 8 ? '#4fd8e8' : '#1f8fa3');
      }
      put(px, 6, 4, '#ffffff');
      break;
    case ItemId.Apple:
      blob(px, 8, 9, 5.2, ['#6a0d14', '#a3151f', '#d42a2a', '#ef5a4a', '#ff9a85'], 0.9);
      put(px, 8, 3, '#5a3b20'); put(px, 8, 4, '#5a3b20');
      put(px, 9, 3, '#4b862c'); put(px, 10, 2, '#62a33a'); put(px, 10, 3, '#4b862c'); put(px, 11, 2, '#62a33a');
      break;
    case ItemId.RawMeat:
    case ItemId.CookedMeat: {
      const meat = id === ItemId.RawMeat ? ['#8a2a35', '#c24a55', '#e2727a', '#f5a0a5'] : ['#4a2512', '#7a4220', '#a5602f', '#c98448'];
      blob(px, 7, 8, 5, meat, 0.75);
      for (let i = 0; i < 4; i++) put(px, 11 + i, 11 + i, '#efe6d2');
      put(px, 14, 15, '#ffffff'); put(px, 15, 14, '#ffffff'); put(px, 13, 13, '#d8ccb4');
      break;
    }
  }
}

function spriteIcon(id: number): string {
  const px: Px = new Map();
  drawItem(px, id);
  const c = document.createElement('canvas');
  c.width = c.height = ICON_SIZE;
  const ctx = c.getContext('2d')!;
  const cell = ICON_SIZE / 16;
  // A dark outline one pixel around the sprite, then the sprite.
  ctx.fillStyle = 'rgba(10, 10, 14, 0.7)';
  for (const key of px.keys()) {
    const [x, y] = key.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!px.has(`${x + dx},${y + dy}`)) ctx.fillRect((x + dx) * cell, (y + dy) * cell, cell, cell);
    }
  }
  for (const [key, colour] of px) {
    const [x, y] = key.split(',').map(Number);
    ctx.fillStyle = colour;
    ctx.fillRect(x * cell, y * cell, cell, cell);
  }
  return c.toDataURL();
}
