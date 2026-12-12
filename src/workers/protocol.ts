import type { ChunkMeshData } from '../world/mesher';

/** Messages between the game and its background world workers. */
export type WorkerRequest =
  | { type: 'generate'; id: number; seed: number; cx: number; cz: number }
  | { type: 'mesh'; id: number; padded: Uint8Array; originX: number; originZ: number };

export type WorkerResponse =
  | { type: 'generated'; id: number; blocks: Uint8Array }
  | { type: 'meshed'; id: number; mesh: ChunkMeshData };
