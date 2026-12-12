import { Chunk, CHUNK_HEIGHT, CHUNK_SIZE, chunkKey } from './chunk';
import { TerrainGenerator } from './terrain';

/** All loaded chunks, addressed by world block coordinates. */
export class World {
  readonly chunks = new Map<string, Chunk>();
  /** Chunks the player has changed. They stay in memory when out of range. */
  readonly edited = new Set<string>();
  /** Changed since the last save. */
  private readonly dirty = new Set<string>();
  /** Chunks loaded from a save, used instead of generating them. */
  private saved = new Map<string, Uint8Array>();
  readonly generator: TerrainGenerator;

  constructor(readonly seed: number) {
    this.generator = new TerrainGenerator(seed);
  }

  getChunk(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(chunkKey(cx, cz));
  }

  /** Generate a chunk if it isn't loaded yet. */
  ensureChunk(cx: number, cz: number): Chunk {
    const key = chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = this.generator.generate(cx, cz);
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  /** Drop a chunk's data, unless the player changed it. */
  /** Add a chunk generated elsewhere (a background worker). An edited chunk already in memory wins. */
  addChunk(chunk: Chunk): void {
    const key = chunkKey(chunk.cx, chunk.cz);
    if (!this.chunks.has(key)) this.chunks.set(key, chunk);
  }

  unloadChunk(cx: number, cz: number): void {
    const key = chunkKey(cx, cz);
    if (!this.edited.has(key)) this.chunks.delete(key);
  }

  /** Change a block. Returns false if the chunk isn't loaded or the height is out of range. */
  setBlock(x: number, y: number, z: number, id: number): boolean {
    if (y < 0 || y >= CHUNK_HEIGHT) return false;
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const key = chunkKey(cx, cz);
    const chunk = this.chunks.get(key);
    if (!chunk) return false;
    chunk.set(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE, id);
    this.edited.add(key);
    this.dirty.add(key);
    return true;
  }

  /** Chunks changed since the last call, as [key, copy of blocks], ready to save. */
  takeDirty(): [string, Uint8Array][] {
    const out: [string, Uint8Array][] = [];
    for (const key of this.dirty) {
      const chunk = this.chunks.get(key);
      if (chunk) out.push([key, chunk.blocks.slice()]);
    }
    this.dirty.clear();
    return out;
  }

  /** Start from a save: these chunks replace generated terrain when they load. */
  restore(saved: Map<string, Uint8Array>) {
    this.saved = saved;
  }

  /** A saved chunk's blocks, once (then it lives in memory as an edited chunk). */
  takeSaved(cx: number, cz: number): Uint8Array | undefined {
    const key = chunkKey(cx, cz);
    const blocks = this.saved.get(key);
    if (blocks) {
      this.saved.delete(key);
      this.edited.add(key);
    }
    return blocks;
  }

  isLoaded(x: number, z: number): boolean {
    return this.chunks.has(chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)));
  }

  /** Block at world coordinates; 0 (air) outside loaded chunks or the height range. */
  getBlock(x: number, y: number, z: number): number {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return 0;
    return chunk.get(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE);
  }
}
