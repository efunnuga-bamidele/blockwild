import { BLOCKS } from './blocks';

/**
 * Light levels 0–15, worked out for a padded region around a chunk (see mesher.ts).
 * Sky light falls straight down from the open sky at full strength, then spreads sideways and
 * into caves, losing one level per block. Block light spreads out from glowing blocks (torches).
 * Leaves and water let light through but dim it.
 */

/** How much light a block takes away as light passes through it (15 = blocks it completely). */
export const FILTER = new Uint8Array(256).fill(15);
/** Light a block gives off. */
export const EMIT = new Uint8Array(256);
for (const b of BLOCKS) {
  if (!b) continue;
  FILTER[b.id] = b.render === 'none' || b.render === 'plant' || b.render === 'torch' || b.glassy ? 0
    : b.render === 'cutout' ? 1 : b.render === 'liquid' ? 2 : 15;
  EMIT[b.id] = b.emit;
}

export interface LightVolume {
  sky: Uint8Array;
  block: Uint8Array;
}

/**
 * @param blocks a padded block volume, laid out x + z*w + y*w*w
 * @param w its width and depth
 * @param h its height
 */
export function computeLight(blocks: Uint8Array, w: number, h: number): LightVolume {
  const layer = w * w;
  const n = blocks.length;
  const sky = new Uint8Array(n);
  const block = new Uint8Array(n);

  // Sunlight straight down each column.
  let top = 0;
  for (let i = 0; i < layer; i++) {
    let level = 15;
    for (let y = h - 1; y >= 0; y--) {
      const idx = i + y * layer;
      const id = blocks[idx];
      if (id !== 0 && y > top) top = y;
      const f = FILTER[id];
      level = f >= 15 ? 0 : Math.max(0, level - f);
      sky[idx] = level;
    }
  }

  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  const push = (i: number) => { queue[tail] = i; tail = (tail + 1) % n; };

  // Seed the spread only where a lit cell sits next to a darker one (cave mouths, overhangs).
  const maxY = Math.min(h - 1, top + 1);
  for (let y = 0; y <= maxY; y++) {
    for (let z = 0; z < w; z++) {
      for (let x = 0; x < w; x++) {
        const i = x + z * w + y * layer;
        const v = sky[i];
        if (v < 2) continue;
        if ((x > 0 && sky[i - 1] < v - 1 && FILTER[blocks[i - 1]] < 15) ||
            (x < w - 1 && sky[i + 1] < v - 1 && FILTER[blocks[i + 1]] < 15) ||
            (z > 0 && sky[i - w] < v - 1 && FILTER[blocks[i - w]] < 15) ||
            (z < w - 1 && sky[i + w] < v - 1 && FILTER[blocks[i + w]] < 15) ||
            (y > 0 && sky[i - layer] < v - 1 && FILTER[blocks[i - layer]] < 15)) push(i);
      }
    }
  }
  spread(sky, blocks, queue, head, tail, w, h);

  head = tail = 0;
  for (let i = 0; i < n; i++) {
    const e = EMIT[blocks[i]];
    if (e > 0) { block[i] = e; push(i); }
  }
  spread(block, blocks, queue, head, tail, w, h);
  return { sky, block };
}

function spread(light: Uint8Array, blocks: Uint8Array, queue: Int32Array, head: number, tail: number, w: number, h: number) {
  const layer = w * w, n = light.length;
  while (head !== tail) {
    const i = queue[head];
    head = (head + 1) % n;
    const v = light[i];
    if (v < 2) continue;
    const x = i % w, z = ((i / w) | 0) % w, y = (i / layer) | 0;
    for (let k = 0; k < 6; k++) {
      let j: number;
      if (k === 0) { if (x === 0) continue; j = i - 1; }
      else if (k === 1) { if (x === w - 1) continue; j = i + 1; }
      else if (k === 2) { if (z === 0) continue; j = i - w; }
      else if (k === 3) { if (z === w - 1) continue; j = i + w; }
      else if (k === 4) { if (y === 0) continue; j = i - layer; }
      else { if (y === h - 1) continue; j = i + layer; }
      const f = FILTER[blocks[j]];
      if (f >= 15) continue;
      const nv = v - 1 - f;
      if (nv > light[j]) {
        light[j] = nv;
        queue[tail] = j;
        tail = (tail + 1) % n;
      }
    }
  }
}
