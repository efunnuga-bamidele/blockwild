import { describe, expect, it } from 'vitest';
import { BlockId } from '../src/world/blocks';
import { Chunk } from '../src/world/chunk';
import { buildPadded, meshChunk } from '../src/world/mesher';

/** Build a chunk at 0,0 from a list of blocks, with air everywhere else (including outside the chunk). */
function mesh(blocks: [number, number, number, number][]) {
  const chunk = new Chunk(0, 0);
  for (const [x, y, z, id] of blocks) chunk.set(x, y, z, id);
  return meshChunk(buildPadded(chunk, () => 0), 0, 0);
}
const faces = (m: { indices: Uint32Array }) => m.indices.length / 6;

describe('chunk mesher', () => {
  it('draws all 6 faces of a lone block', () => {
    const m = mesh([[5, 5, 5, BlockId.Stone]]);
    expect(faces(m.opaque)).toBe(6);
    expect(m.opaque.positions.length).toBe(6 * 4 * 3);
    expect(faces(m.liquid)).toBe(0);
  });

  it('hides the faces between two touching blocks', () => {
    const m = mesh([[5, 5, 5, BlockId.Stone], [6, 5, 5, BlockId.Dirt]]);
    expect(faces(m.opaque)).toBe(10);
  });

  it('hides every buried face of a solid 3×3×3 cube', () => {
    const blocks: [number, number, number, number][] = [];
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) for (let z = 0; z < 3; z++) blocks.push([4 + x, 10 + y, 4 + z, BlockId.Stone]);
    expect(faces(mesh(blocks).opaque)).toBe(6 * 9);
  });

  it('draws faces at the chunk edge only when the neighbouring chunk has air there', () => {
    const chunk = new Chunk(0, 0);
    chunk.set(15, 5, 5, BlockId.Stone);
    const openNeighbour = meshChunk(buildPadded(chunk, () => 0), 0, 0);
    const solidNeighbour = meshChunk(buildPadded(chunk, () => BlockId.Stone), 0, 0);
    expect(faces(openNeighbour.opaque)).toBe(6);
    // Every neighbour outside the chunk is stone, so only the 5 faces inside the chunk can show.
    expect(faces(solidNeighbour.opaque)).toBe(5);
  });

  it('keeps the stone face next to water but not the water face against stone', () => {
    const m = mesh([[5, 5, 5, BlockId.Stone], [6, 5, 5, BlockId.Water]]);
    expect(faces(m.opaque)).toBe(6);
    expect(faces(m.liquid)).toBe(5);
  });

  it('does not draw faces between two water blocks, and lowers the water surface', () => {
    const m = mesh([[5, 5, 5, BlockId.Water], [6, 5, 5, BlockId.Water]]);
    expect(faces(m.liquid)).toBe(10);
    const ys = Array.from(m.liquid.positions).filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys)).toBeCloseTo(5.875);
  });

  it('draws leaf faces between leaves (see-through canopy)', () => {
    const m = mesh([[5, 5, 5, BlockId.Leaves], [6, 5, 5, BlockId.Leaves]]);
    expect(faces(m.opaque)).toBe(12);
  });

  it('darkens floor corners next to a wall (ambient occlusion)', () => {
    // A floor of stone with one block on top: floor vertices touching that block are darker.
    const blocks: [number, number, number, number][] = [];
    for (let x = 3; x < 8; x++) for (let z = 3; z < 8; z++) blocks.push([x, 5, z, BlockId.Stone]);
    blocks.push([5, 6, 5, BlockId.Stone]);
    const m = mesh(blocks);
    const tops: number[] = [];
    for (let v = 0; v < m.opaque.light.length; v++) if (m.opaque.positions[v * 3 + 1] === 6) tops.push(m.opaque.light[v]);
    expect(Math.max(...tops)).toBeCloseTo(1);
    expect(Math.min(...tops)).toBeLessThan(0.9);
  });

  it('draws a plant as two crossed quads visible from both sides, and keeps faces next to it', () => {
    const m = mesh([[5, 5, 5, BlockId.TallGrass], [6, 5, 5, BlockId.Stone]]);
    // Plant: 2 quads × 2 sides = 4 faces. Stone: all 6 faces (the plant doesn't hide any).
    expect(faces(m.opaque)).toBe(4 + 6);
  });
});
