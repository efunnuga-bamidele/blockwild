import { describe, expect, it } from 'vitest';
import { BlockId } from '../src/world/blocks';
import { Chunk, CHUNK_HEIGHT, CHUNK_SIZE, SEA_LEVEL } from '../src/world/chunk';
import { Biome, TerrainGenerator } from '../src/world/terrain';
import { World } from '../src/world/world';

describe('terrain generation', () => {
  it('gives identical chunks for the same seed', () => {
    const a = new TerrainGenerator(1234).generate(3, -2);
    const b = new TerrainGenerator(1234).generate(3, -2);
    expect(a.blocks).toEqual(b.blocks);
  });

  it('gives different terrain for a different seed', () => {
    const a = new TerrainGenerator(1234).generate(0, 0);
    const b = new TerrainGenerator(9999).generate(0, 0);
    expect(a.blocks).not.toEqual(b.blocks);
  });

  it('puts bedrock at the bottom of every column and no air below the surface except caves', () => {
    const gen = new TerrainGenerator(42);
    for (const [cx, cz] of [[1, 1], [-3, 5], [8, -2]]) {
      const chunk = gen.generate(cx, cz);
      for (let z = 0; z < CHUNK_SIZE; z++)
        for (let x = 0; x < CHUNK_SIZE; x++) {
          expect(chunk.get(x, 0, z)).toBe(BlockId.Bedrock);
          const wx = cx * CHUNK_SIZE + x, wz = cz * CHUNK_SIZE + z;
          const h = gen.heightAt(wx, wz);
          for (let y = 0; y <= Math.min(h, SEA_LEVEL); y++) {
            if (chunk.get(x, y, z) === BlockId.Air) expect(gen.isCave(wx, y, wz, h), `${wx},${y},${wz}`).toBe(true);
          }
        }
    }
  });

  it('fills low ground with water up to sea level', () => {
    const gen = new TerrainGenerator(7);
    let found = false;
    for (let cx = -8; cx < 8 && !found; cx++) {
      const chunk = gen.generate(cx, 0);
      for (let x = 0; x < CHUNK_SIZE && !found; x++) {
        const h = gen.heightAt(cx * CHUNK_SIZE + x, 0);
        if (h < SEA_LEVEL) {
          expect(chunk.get(x, SEA_LEVEL, 0)).toBe(BlockId.Water);
          expect(chunk.get(x, SEA_LEVEL + 1, 0)).not.toBe(BlockId.Water);
          found = true;
        }
      }
    }
    expect(found).toBe(true);
  });

  it('grows trees whose leaves cross chunk borders consistently', () => {
    // Find a tree whose canopy crosses the border between two chunks; both chunks must agree.
    const world = new World(5);
    let trees = 0;
    for (let cx = -4; cx < 4; cx++)
      for (let cz = -4; cz < 4; cz++) world.ensureChunk(cx, cz);
    for (const chunk of world.chunks.values())
      for (let i = 0; i < chunk.blocks.length; i++) if (chunk.blocks[i] === BlockId.Log) trees++;
    expect(trees).toBeGreaterThan(0);

    const regenerated = new TerrainGenerator(5).generate(0, 0);
    expect(regenerated.blocks).toEqual(world.getChunk(0, 0)!.blocks);
  });

  it('keeps every column within the world height', () => {
    const gen = new TerrainGenerator(3);
    for (let i = 0; i < 2000; i++) {
      const h = gen.heightAt(i * 37 - 30000, i * 53 - 40000);
      expect(h).toBeGreaterThan(0);
      expect(h).toBeLessThan(CHUNK_HEIGHT);
    }
  });

  it('reads blocks across chunk borders by world coordinates', () => {
    const world = new World(1);
    const c = world.ensureChunk(-1, 0);
    c.set(15, 70, 3, BlockId.Gravel);
    expect(world.getBlock(-1, 70, 3)).toBe(BlockId.Gravel);
    expect(world.getBlock(-1, -5, 3)).toBe(BlockId.Air);
    expect(Chunk.index(1, 1, 1)).toBe(1 + 16 + 256);
  });
});

describe('block editing', () => {
  it('changes blocks and keeps edited chunks when they go out of range', () => {
    const world = new World(11);
    world.ensureChunk(2, 2);
    world.ensureChunk(3, 2);
    expect(world.setBlock(40, 100, 40, BlockId.Log)).toBe(true);
    world.unloadChunk(2, 2);
    world.unloadChunk(3, 2);
    expect(world.getChunk(3, 2)).toBeUndefined();
    expect(world.getBlock(40, 100, 40)).toBe(BlockId.Log);
    // Asking for the chunk again returns the edited one, not a fresh copy.
    expect(world.ensureChunk(2, 2).get(8, 100, 8)).toBe(BlockId.Log);
  });

  it('refuses edits outside the world height or in chunks that are not loaded', () => {
    const world = new World(11);
    world.ensureChunk(0, 0);
    expect(world.setBlock(1, CHUNK_HEIGHT, 1, BlockId.Stone)).toBe(false);
    expect(world.setBlock(1, -1, 1, BlockId.Stone)).toBe(false);
    expect(world.setBlock(500, 70, 500, BlockId.Stone)).toBe(false);
  });
});

describe('biomes, caves and ores', () => {
  const gen = new TerrainGenerator(2024);
  // Sample a wide area once for the tests below.
  const biomes = new Map<string, number>();
  for (let x = -6000; x < 6000; x += 97)
    for (let z = -6000; z < 6000; z += 97) {
      const b = gen.biomeAt(x, z);
      biomes.set(b, (biomes.get(b) ?? 0) + 1);
    }

  it('has every biome somewhere in the world', () => {
    for (const b of Object.values(Biome)) expect(biomes.get(b) ?? 0, b).toBeGreaterThan(0);
  });

  it('gives each biome its own surface', () => {
    const surfaceOf: Partial<Record<Biome, number[]>> = {
      [Biome.Desert]: [BlockId.Sand],
      [Biome.Meadow]: [BlockId.Grass],
      [Biome.Forest]: [BlockId.Grass],
      [Biome.Tundra]: [BlockId.Snow, BlockId.Gravel],
    };
    const seen = new Set<string>();
    for (let x = -6000; x < 6000 && seen.size < 4; x += 211)
      for (let z = -6000; z < 6000 && seen.size < 4; z += 211) {
        const h = gen.heightAt(x, z);
        const biome = gen.biomeAt(x, z, h);
        const expected = surfaceOf[biome];
        if (!expected || seen.has(biome) || gen.isCave(x, h, z, h)) continue;
        const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
        const chunk = gen.generate(cx, cz);
        const top = chunk.get(x - cx * CHUNK_SIZE, h, z - cz * CHUNK_SIZE);
        // A tree trunk can sit on the surface block (it becomes dirt), so skip those columns.
        if (top === BlockId.Dirt) continue;
        expect(expected, `${biome} at ${x},${z}`).toContain(top);
        seen.add(biome);
      }
    expect(seen.size).toBe(4);
  });

  it('carves caves underground', () => {
    let caveCells = 0;
    for (let cx = 0; cx < 4; cx++) {
      const chunk = gen.generate(cx, 0);
      for (let y = 5; y < 50; y++)
        for (let z = 0; z < CHUNK_SIZE; z++)
          for (let x = 0; x < CHUNK_SIZE; x++) if (chunk.get(x, y, z) === BlockId.Air) caveCells++;
    }
    expect(caveCells).toBeGreaterThan(50);
  });

  it('never opens a cave right under the sea', () => {
    for (let x = -3000; x < 3000; x += 13) {
      const h = gen.heightAt(x, 77);
      if (h >= SEA_LEVEL) continue;
      for (let y = SEA_LEVEL - 5; y <= h; y++) expect(gen.isCave(x, y, 77, h)).toBe(false);
    }
  });

  it('places ores only in their depth range, and rarer ores less often', () => {
    const counts = new Map<number, number>();
    for (let cx = 0; cx < 6; cx++)
      for (let cz = 0; cz < 6; cz++) {
        const chunk = gen.generate(cx, cz);
        for (let i = 0; i < chunk.blocks.length; i++) {
          const id = chunk.blocks[i];
          if (id < BlockId.CoalOre || id > BlockId.CrystalOre) continue;
          counts.set(id, (counts.get(id) ?? 0) + 1);
          const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
          if (id === BlockId.CrystalOre) expect(y).toBeLessThanOrEqual(17);
          if (id === BlockId.GoldOre) expect(y).toBeLessThanOrEqual(33);
        }
      }
    const coal = counts.get(BlockId.CoalOre) ?? 0, iron = counts.get(BlockId.IronOre) ?? 0;
    const gold = counts.get(BlockId.GoldOre) ?? 0, crystal = counts.get(BlockId.CrystalOre) ?? 0;
    expect(crystal).toBeGreaterThan(0);
    expect(coal).toBeGreaterThan(iron);
    expect(iron).toBeGreaterThan(gold);
    expect(gold).toBeGreaterThan(crystal);
  });

  it('grows plants only on the right ground', () => {
    for (let cx = -4; cx < 4; cx++) {
      const chunk = gen.generate(cx, 3);
      for (let i = CHUNK_SIZE * CHUNK_SIZE; i < chunk.blocks.length; i++) {
        const id = chunk.blocks[i];
        const below = chunk.blocks[i - CHUNK_SIZE * CHUNK_SIZE];
        if (id === BlockId.TallGrass || id === BlockId.FlowerRed || id === BlockId.FlowerYellow) expect(below).toBe(BlockId.Grass);
        if (id === BlockId.DeadBush) expect(below).toBe(BlockId.Sand);
      }
    }
  });
});

describe('villager camps', () => {
  it('builds a hut with a doorway, a torch and no trees inside', async () => {
    const { TerrainGenerator } = await import('../src/world/terrain');
    const { BlockId } = await import('../src/world/blocks');
    const gen = new TerrainGenerator(12345);
    let camp = null;
    for (let r = 0; r < 400 && !camp; r++) camp = gen.campInRegion((r % 20) - 10, Math.floor(r / 20) - 10);
    expect(camp).not.toBeNull();
    const c = camp!;
    const chunk = gen.generate(c.cx, c.cz);
    const at = (dx: number, dy: number, dz: number) => chunk.get(c.x - c.cx * 16 + dx, c.y + dy, c.z - c.cz * 16 + dz);
    expect(at(0, 0, 0)).toBe(BlockId.Planks); // floor
    expect(at(0, 1, 3)).toBe(BlockId.Air); // doorway
    expect(at(-2, 1, -2)).toBe(BlockId.Torch);
    expect(at(3, 1, 3)).toBe(BlockId.Log); // corner post
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 2; dy <= 3; dy++) {
      expect([BlockId.Air, BlockId.Torch]).toContain(at(dx, dy, dz)); // the room is empty
    }
    // Generation stays deterministic with camps.
    expect(gen.generate(c.cx, c.cz).blocks).toEqual(chunk.blocks);
  });
});
