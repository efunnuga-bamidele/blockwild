export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 128;
export const SEA_LEVEL = 62;

/** A 16 × 128 × 16 column of blocks. Index = x + z*16 + y*256. */
export class Chunk {
  readonly blocks: Uint8Array;
  constructor(readonly cx: number, readonly cz: number, blocks?: Uint8Array) {
    this.blocks = blocks ?? new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * CHUNK_HEIGHT);
  }

  static index(x: number, y: number, z: number): number {
    return x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
  }
  get(x: number, y: number, z: number): number {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    return this.blocks[Chunk.index(x, y, z)];
  }
  set(x: number, y: number, z: number, id: number): void {
    if (y < 0 || y >= CHUNK_HEIGHT) return;
    this.blocks[Chunk.index(x, y, z)] = id;
  }
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}
