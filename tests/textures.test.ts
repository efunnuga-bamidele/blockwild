import { describe, expect, it } from 'vitest';
import { paintAtlas } from '../src/assets/textures';
import { Tile, TILE_COUNT, TILE_SIZE } from '../src/assets/tiles';
import { BLOCKS } from '../src/world/blocks';

const TILE_BYTES = TILE_SIZE * TILE_SIZE * 4;

describe('procedural textures', () => {
  const atlas = paintAtlas();

  it('has one 16×16 RGBA tile per texture', () => {
    expect(atlas.length).toBe(TILE_COUNT * TILE_BYTES);
  });

  it('paints the same textures every run', () => {
    expect(paintAtlas()).toEqual(atlas);
  });

  it('gives every tile visible detail (more than a few distinct colours)', () => {
    for (let t = 0; t < TILE_COUNT; t++) {
      const colours = new Set<number>();
      for (let i = t * TILE_BYTES; i < (t + 1) * TILE_BYTES; i += 4) colours.add((atlas[i] << 16) | (atlas[i + 1] << 8) | atlas[i + 2]);
      expect(colours.size, `tile ${t}`).toBeGreaterThan(3);
    }
  });

  it('leaves leaf holes see-through and keeps solid blocks fully opaque', () => {
    const alphaOf = (tile: number) => {
      const a: number[] = [];
      for (let i = tile * TILE_BYTES + 3; i < (tile + 1) * TILE_BYTES; i += 4) a.push(atlas[i]);
      return a;
    };
    expect(alphaOf(Tile.Leaves).some((a) => a === 0)).toBe(true);
    expect(alphaOf(Tile.Stone).every((a) => a === 255)).toBe(true);
    expect(alphaOf(Tile.Water).every((a) => a > 0 && a < 255)).toBe(true);
  });

  it('only references tiles that exist', () => {
    for (const b of BLOCKS) for (const t of [b.top, b.side, b.bottom]) expect(t).toBeLessThan(TILE_COUNT);
  });
});
