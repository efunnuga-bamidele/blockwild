/// <reference lib="webworker" />
import { meshChunk, type MeshData } from '../world/mesher';
import { TerrainGenerator } from '../world/terrain';
import type { WorkerRequest, WorkerResponse } from './protocol';

/** Background thread: builds terrain and chunk meshes so the game never stutters. */
const scope = self as unknown as DedicatedWorkerGlobalScope;
let generator: TerrainGenerator | null = null;

function buffers(m: MeshData): ArrayBuffer[] {
  return [m.positions.buffer, m.uvs.buffer, m.layers.buffer, m.light.buffer, m.levels.buffer, m.indices.buffer] as ArrayBuffer[];
}

scope.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === 'generate') {
    if (!generator || generator.seed !== msg.seed) generator = new TerrainGenerator(msg.seed);
    const chunk = generator.generate(msg.cx, msg.cz);
    const reply: WorkerResponse = { type: 'generated', id: msg.id, blocks: chunk.blocks };
    scope.postMessage(reply, [chunk.blocks.buffer as ArrayBuffer]);
  } else {
    const mesh = meshChunk(msg.padded, msg.originX, msg.originZ);
    const reply: WorkerResponse = { type: 'meshed', id: msg.id, mesh };
    scope.postMessage(reply, [...buffers(mesh.opaque), ...buffers(mesh.liquid)]);
  }
};
