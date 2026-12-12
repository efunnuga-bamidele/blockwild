import { createNoise2D, createNoise3D, type NoiseFunction2D, type NoiseFunction3D } from 'simplex-noise';
import { BlockId } from './blocks';
import { Chunk, CHUNK_HEIGHT, CHUNK_SIZE, SEA_LEVEL } from './chunk';
import { hash3, mulberry32 } from './rng';

export const Biome = {
  Ocean: 'Ocean',
  Beach: 'Beach',
  Meadow: 'Meadow',
  Forest: 'Forest',
  Desert: 'Desert',
  Tundra: 'Tundra',
  Highlands: 'Highlands',
} as const;
export type Biome = (typeof Biome)[keyof typeof Biome];

/** Height above which the land counts as highlands (bare stone, snow on top). */
const HIGHLAND_LINE = 90;
const SNOW_LINE = 102;

interface OreSpec { id: number; veins: number; size: number; minY: number; maxY: number }
const ORES: OreSpec[] = [
  { id: BlockId.CoalOre, veins: 18, size: 9, minY: 6, maxY: 110 },
  { id: BlockId.IronOre, veins: 12, size: 6, minY: 4, maxY: 64 },
  { id: BlockId.GoldOre, veins: 3, size: 5, minY: 4, maxY: 32 },
  { id: BlockId.CrystalOre, veins: 1, size: 4, minY: 4, maxY: 16 },
];

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Generates terrain from a seed. Pure: the same seed and chunk always give the same blocks, so
 * chunks can be built in any order, on any thread, and unchanged chunks never need saving.
 */
/** Chunks per side of the square region that holds at most one villager camp. */
export const CAMP_REGION = 8;

export interface Camp {
  /** The chunk it sits in. */
  cx: number;
  cz: number;
  /** The middle of the hut floor, in world coordinates. */
  x: number;
  y: number;
  z: number;
  desert: boolean;
}

export class TerrainGenerator {
  private readonly continent: NoiseFunction2D;
  private readonly hills: NoiseFunction2D;
  private readonly ridges: NoiseFunction2D;
  private readonly detail: NoiseFunction2D;
  private readonly forest: NoiseFunction2D;
  private readonly temperature: NoiseFunction2D;
  private readonly humidity: NoiseFunction2D;
  private readonly caveA: NoiseFunction3D;
  private readonly caveB: NoiseFunction3D;
  private readonly cavern: NoiseFunction3D;

  constructor(readonly seed: number) {
    const rand = mulberry32(seed);
    this.continent = createNoise2D(rand);
    this.hills = createNoise2D(rand);
    this.ridges = createNoise2D(rand);
    this.detail = createNoise2D(rand);
    this.forest = createNoise2D(rand);
    this.temperature = createNoise2D(rand);
    this.humidity = createNoise2D(rand);
    this.caveA = createNoise3D(rand);
    this.caveB = createNoise3D(rand);
    this.cavern = createNoise3D(rand);
  }

  /** Temperature and humidity, each about -1..1, changing slowly across the world. */
  climate(x: number, z: number): { temperature: number; humidity: number } {
    // Offset away from the noise origin, where values start at exactly zero and change fastest.
    const tx = x + 9137, tz = z - 4721;
    return {
      temperature: this.fbm(this.temperature, tx / 1600, tz / 1600, 2) * 1.5 + this.detail(x / 60, z / 60) * 0.04,
      humidity: this.fbm(this.humidity, tx / 1300, tz / 1300, 2) * 1.5 + this.detail(z / 60, x / 60) * 0.04,
    };
  }

  /** How strongly a column belongs to the desert (0..1); deserts are flatter. */
  private desertness(t: number, m: number): number {
    return smoothstep(0.2, 0.45, t) * smoothstep(0.1, -0.15, m);
  }

  /** Height of the top solid block at a world column. */
  heightAt(x: number, z: number): number {
    const { temperature, humidity } = this.climate(x, z);
    const flat = 1 - 0.65 * this.desertness(temperature, humidity);
    const c = this.fbm(this.continent, x / 420, z / 420, 3); // broad lowlands vs uplands
    const h = this.fbm(this.hills, x / 90, z / 90, 3); // rolling hills
    const r = 1 - Math.abs(this.fbm(this.ridges, x / 220, z / 220, 4)); // ridged mountains
    const mountain = Math.max(0, c + 0.1) * r * r * r;
    const d = this.detail(x / 18, z / 18);
    const height = 63 + c * 14 + (h * 7 * (0.6 + Math.max(0, c)) + mountain * 52) * flat + d * 1.2;
    return Math.max(4, Math.min(CHUNK_HEIGHT - 12, Math.floor(height)));
  }

  /** The biome of a column. Pass the height if you already have it. */
  biomeAt(x: number, z: number, height = this.heightAt(x, z)): Biome {
    if (height < SEA_LEVEL - 1) return Biome.Ocean;
    const { temperature, humidity } = this.climate(x, z);
    if (height >= HIGHLAND_LINE) return Biome.Highlands;
    if (temperature < -0.35) return Biome.Tundra;
    if (this.desertness(temperature, humidity) > 0.5) return Biome.Desert;
    if (height <= SEA_LEVEL + 1) return Biome.Beach;
    if (humidity > 0.15) return Biome.Forest;
    return Biome.Meadow;
  }

  /** Is this block hollowed out by a cave? Tunnels are where two noise fields both cross zero. */
  isCave(x: number, y: number, z: number, height: number): boolean {
    if (y < 5 || y > height) return false;
    // Keep a solid lid under seas and lakes so water never pours into caves.
    if (height <= SEA_LEVEL + 2 && y > SEA_LEVEL - 6) return false;
    const a = this.caveA(x / 42, y / 26, z / 42);
    const b = this.caveB(x / 42, y / 26, z / 42);
    const tunnel = a * a + b * b < 0.012;
    // Larger open caverns, only deep down.
    const cavern = y < 40 && this.cavern(x / 70, y / 30, z / 70) > 0.72 - (40 - y) * 0.004;
    return tunnel || cavern;
  }

  /** Trunk height if a tree grows from this column, otherwise 0. */
  private treeAt(x: number, z: number, height: number, biome: Biome): number {
    if (height <= SEA_LEVEL + 1) return 0;
    let density: number;
    switch (biome) {
      case Biome.Forest: density = 0.03 + Math.max(0, this.forest(x / 160, z / 160)) * 0.04; break;
      case Biome.Meadow: density = 0.003 + Math.max(0, this.forest(x / 160, z / 160)) * 0.012; break;
      case Biome.Tundra: density = 0.012; break;
      case Biome.Highlands: density = height < SNOW_LINE - 4 ? 0.006 : 0; break;
      default: return 0;
    }
    const self = hash3(x, 0, z, this.seed);
    if (self >= density) return 0;
    // Keep trunks apart: only the lowest-hash column in its 5×5 neighbourhood grows a tree.
    for (let dz = -2; dz <= 2; dz++)
      for (let dx = -2; dx <= 2; dx++)
        if ((dx || dz) && hash3(x + dx, 0, z + dz, this.seed) < self) return 0;
    // No floating trees over cave mouths.
    if (this.isCave(x, height, z, height)) return 0;
    const spruce = biome === Biome.Tundra || biome === Biome.Highlands;
    return (spruce ? 6 : 4) + Math.floor(hash3(x, 5, z, this.seed) * 3);
  }

  generate(cx: number, cz: number): Chunk {
    const chunk = new Chunk(cx, cz);
    const ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE;

    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const wx = ox + x, wz = oz + z;
        const height = this.heightAt(wx, wz);
        const biome = this.biomeAt(wx, wz, height);
        this.fillColumn(chunk, x, z, wx, wz, height, biome);
      }
    }

    this.placeOres(chunk, cx, cz);
    this.placeTrees(chunk, ox, oz);
    this.placeSmallPlants(chunk, ox, oz);
    const camp = this.campInChunk(cx, cz);
    if (camp) this.buildCamp(chunk, camp);
    return chunk;
  }

  /**
   * Villager camps: at most one per 8×8-chunk region, in the middle of one chunk (so a hut never
   * crosses a chunk edge), on fairly flat dry ground in a mild biome.
   */
  campInChunk(cx: number, cz: number): Camp | null {
    const rx = Math.floor(cx / CAMP_REGION), rz = Math.floor(cz / CAMP_REGION);
    const camp = this.campInRegion(rx, rz);
    return camp && camp.cx === cx && camp.cz === cz ? camp : null;
  }

  campInRegion(rx: number, rz: number): Camp | null {
    if (hash3(rx, 61, rz, this.seed) > 0.75) return null;
    const cx = rx * CAMP_REGION + 1 + Math.floor(hash3(rx, 62, rz, this.seed) * (CAMP_REGION - 2));
    const cz = rz * CAMP_REGION + 1 + Math.floor(hash3(rx, 63, rz, this.seed) * (CAMP_REGION - 2));
    const x = cx * CHUNK_SIZE + 8, z = cz * CHUNK_SIZE + 8;
    const y = this.heightAt(x, z);
    const biome = this.biomeAt(x, z, y);
    if (y <= SEA_LEVEL + 1 || y > HIGHLAND_LINE - 4) return null;
    if (biome !== Biome.Meadow && biome !== Biome.Forest && biome !== Biome.Desert) return null;
    for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5], [0, 0]]) {
      const h = this.heightAt(x + dx, z + dz);
      if (Math.abs(h - y) > 3 || h <= SEA_LEVEL) return null;
    }
    return { cx, cz, x, y, z, desert: biome === Biome.Desert };
  }

  /** Is a world column inside a camp's cleared area (so no tree grows there)? */
  private nearCamp(wx: number, wz: number, margin: number): boolean {
    const cx = Math.floor(wx / CHUNK_SIZE), cz = Math.floor(wz / CHUNK_SIZE);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const camp = this.campInChunk(cx + dx, cz + dz);
        if (camp && Math.abs(wx - camp.x) <= 5 + margin && Math.abs(wz - camp.z) <= 5 + margin) return true;
      }
    return false;
  }

  /** A small hut: log corners, plank walls, glass windows, a doorway, and a torch-lit room. */
  private buildCamp(chunk: Chunk, camp: Camp) {
    const ox = camp.cx * CHUNK_SIZE, oz = camp.cz * CHUNK_SIZE;
    const lx0 = camp.x - ox, lz0 = camp.z - oz, h = camp.y;
    const ground = camp.desert ? BlockId.Sand : BlockId.Grass;
    const wall = camp.desert ? BlockId.Cobblestone : BlockId.Planks;
    for (let dz = -5; dz <= 5; dz++)
      for (let dx = -5; dx <= 5; dx++) {
        const x = lx0 + dx, z = lz0 + dz;
        // Level the yard: solid ground up to the floor, open air above.
        for (let y = h - 4; y < h; y++) if (chunk.get(x, y, z) === BlockId.Air || chunk.get(x, y, z) === BlockId.Water) chunk.set(x, y, z, BlockId.Dirt);
        chunk.set(x, h, z, ground);
        for (let y = h + 1; y <= h + 8; y++) chunk.set(x, y, z, BlockId.Air);
      }
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) {
        const x = lx0 + dx, z = lz0 + dz;
        const edgeX = Math.abs(dx) === 3, edgeZ = Math.abs(dz) === 3;
        chunk.set(x, h, z, BlockId.Planks);
        if (edgeX || edgeZ) {
          for (let y = h + 1; y <= h + 3; y++) chunk.set(x, y, z, edgeX && edgeZ ? BlockId.Log : wall);
        }
        chunk.set(x, h + 4, z, edgeX || edgeZ ? BlockId.Log : BlockId.Planks);
        if (Math.abs(dx) <= 2 && Math.abs(dz) <= 2) chunk.set(x, h + 5, z, BlockId.Planks);
      }
    // Doorway on the south side, windows east and west.
    chunk.set(lx0, h + 1, lz0 + 3, BlockId.Air);
    chunk.set(lx0, h + 2, lz0 + 3, BlockId.Air);
    chunk.set(lx0 + 3, h + 2, lz0, BlockId.Glass);
    chunk.set(lx0 - 3, h + 2, lz0, BlockId.Glass);
    chunk.set(lx0 - 2, h + 1, lz0 - 2, BlockId.Torch);
    chunk.set(lx0 + 2, h + 1, lz0 - 2, BlockId.CraftingTable);
    chunk.set(lx0 + 2, h + 1, lz0 + 1, BlockId.Furnace);
    // A torch on a post by the door, so camps are easy to spot at night.
    chunk.set(lx0 + 2, h + 1, lz0 + 5, BlockId.Log);
    chunk.set(lx0 + 2, h + 2, lz0 + 5, BlockId.Torch);
  }

  private fillColumn(chunk: Chunk, x: number, z: number, wx: number, wz: number, height: number, biome: Biome) {
    const seed = this.seed;
    const dirtDepth = 3 + Math.floor(hash3(wx, 3, wz, seed) * 2);
    const snowLine = SNOW_LINE + Math.floor(hash3(wx, 1, wz, seed) * 4);

    let top: number, filler: number;
    switch (biome) {
      case Biome.Ocean:
        top = hash3(wx, 4, wz, seed) < 0.3 ? BlockId.Gravel : BlockId.Sand;
        filler = BlockId.Sand;
        break;
      case Biome.Beach: case Biome.Desert:
        top = BlockId.Sand; filler = BlockId.Sand; break;
      case Biome.Tundra:
        top = height < SEA_LEVEL ? BlockId.Gravel : BlockId.Snow; filler = BlockId.Dirt; break;
      case Biome.Highlands:
        top = height >= snowLine ? BlockId.Snow : BlockId.Stone; filler = BlockId.Stone; break;
      default:
        top = BlockId.Grass; filler = BlockId.Dirt;
    }
    if (biome === Biome.Desert && height < SEA_LEVEL) top = BlockId.Sand;

    for (let y = 0; y <= Math.max(height, SEA_LEVEL); y++) {
      let id: number;
      if (y === 0 || (y === 1 && hash3(wx, y, wz, seed) < 0.5)) id = BlockId.Bedrock;
      else if (y > height) id = biome === Biome.Tundra && y === SEA_LEVEL ? BlockId.Ice : BlockId.Water;
      else if (this.isCave(wx, y, wz, height)) id = BlockId.Air;
      else if (y === height) id = top;
      else if (y > height - dirtDepth) id = filler;
      else id = BlockId.Stone;
      chunk.set(x, y, z, id);
    }
  }

  /** Ore veins: short random walks through stone. Kept inside their own chunk. */
  private placeOres(chunk: Chunk, cx: number, cz: number) {
    const rand = mulberry32(Math.floor(hash3(cx, 99, cz, this.seed) * 0xffffffff));
    for (const ore of ORES) {
      for (let v = 0; v < ore.veins; v++) {
        let x = Math.floor(rand() * CHUNK_SIZE);
        let y = ore.minY + Math.floor(rand() * (ore.maxY - ore.minY));
        let z = Math.floor(rand() * CHUNK_SIZE);
        const size = Math.ceil(ore.size * (0.5 + rand() * 0.7));
        for (let i = 0; i < size; i++) {
          if (x >= 0 && z >= 0 && x < CHUNK_SIZE && z < CHUNK_SIZE && chunk.get(x, y, z) === BlockId.Stone) chunk.set(x, y, z, ore.id);
          const r = rand();
          if (r < 0.33) x += rand() < 0.5 ? 1 : -1;
          else if (r < 0.66) z += rand() < 0.5 ? 1 : -1;
          else y += rand() < 0.5 ? 1 : -1;
        }
      }
    }
  }

  /** Trees can hang over chunk edges, so look at columns a little outside this chunk too. */
  private placeTrees(chunk: Chunk, ox: number, oz: number) {
    const R = 2;
    for (let wz = oz - R; wz < oz + CHUNK_SIZE + R; wz++) {
      for (let wx = ox - R; wx < ox + CHUNK_SIZE + R; wx++) {
        const ground = this.heightAt(wx, wz);
        const biome = this.biomeAt(wx, wz, ground);
        const trunk = this.treeAt(wx, wz, ground, biome);
        if (!trunk || this.nearCamp(wx, wz, 2)) continue;
        const top = ground + trunk;
        const put = (x: number, y: number, z: number, id: number, replaceSolid: boolean) => {
          const lx = x - ox, lz = z - oz;
          if (lx < 0 || lz < 0 || lx >= CHUNK_SIZE || lz >= CHUNK_SIZE) return;
          if (!replaceSolid && chunk.get(lx, y, lz) !== BlockId.Air) return;
          chunk.set(lx, y, lz, id);
        };
        if (biome === Biome.Tundra || biome === Biome.Highlands) {
          // Spruce: a narrow cone of dark leaves.
          for (let y = ground + 3; y <= top + 1; y++) {
            const fromTop = top + 1 - y;
            const r = fromTop === 0 ? 0 : fromTop % 2 === 1 ? 1 : Math.min(2, 1 + Math.floor(fromTop / 3));
            for (let dz = -r; dz <= r; dz++)
              for (let dx = -r; dx <= r; dx++) {
                if (r > 1 && Math.abs(dx) === r && Math.abs(dz) === r) continue;
                put(wx + dx, y, wz + dz, BlockId.SpruceLeaves, false);
              }
          }
        } else {
          // Broadleaf: two wide layers, then two narrow layers; corners trimmed at random.
          for (let y = top - 2; y <= top + 1; y++) {
            const r = y <= top - 1 ? 2 : 1;
            for (let dz = -r; dz <= r; dz++) {
              for (let dx = -r; dx <= r; dx++) {
                const corner = Math.abs(dx) === r && Math.abs(dz) === r;
                if (corner && (y === top + 1 || hash3(wx + dx, y, wz + dz, this.seed) < 0.5)) continue;
                put(wx + dx, y, wz + dz, BlockId.Leaves, false);
              }
            }
          }
        }
        for (let y = ground + 1; y <= top; y++) put(wx, y, wz, BlockId.Log, true);
        put(wx, ground, wz, BlockId.Dirt, true);
      }
    }
  }

  /** Grass tufts, flowers, cacti and dead bushes: one column each, never crossing chunk edges. */
  private placeSmallPlants(chunk: Chunk, ox: number, oz: number) {
    const seed = this.seed;
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const wx = ox + x, wz = oz + z;
        const ground = this.heightAt(wx, wz);
        if (ground + 1 >= CHUNK_HEIGHT || chunk.get(x, ground + 1, z) !== BlockId.Air) continue;
        const surface = chunk.get(x, ground, z);
        const biome = this.biomeAt(wx, wz, ground);
        const r = hash3(wx, 7, wz, seed);

        if (surface === BlockId.Grass) {
          const grassChance = biome === Biome.Forest ? 0.12 : 0.22;
          const flowerChance = biome === Biome.Meadow ? 0.03 : 0.008;
          if (r < flowerChance) {
            // Flowers grow in patches of one colour.
            const patch = this.detail(wx / 9 + 100, wz / 9) > 0;
            chunk.set(x, ground + 1, z, patch ? BlockId.FlowerRed : BlockId.FlowerYellow);
          } else if (r < flowerChance + grassChance) chunk.set(x, ground + 1, z, BlockId.TallGrass);
        } else if (surface === BlockId.Sand && biome === Biome.Desert) {
          if (r < 0.005 && x > 0 && z > 0 && x < CHUNK_SIZE - 1 && z < CHUNK_SIZE - 1) {
            const tall = 1 + Math.floor(hash3(wx, 8, wz, seed) * 3);
            for (let y = 1; y <= tall; y++) chunk.set(x, ground + y, z, BlockId.Cactus);
          } else if (r < 0.015) chunk.set(x, ground + 1, z, BlockId.DeadBush);
        }
      }
    }
  }

  private fbm(noise: NoiseFunction2D, x: number, z: number, octaves: number): number {
    let sum = 0, amp = 1, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += noise(x * freq, z * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }
}
