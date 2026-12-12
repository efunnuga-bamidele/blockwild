import * as THREE from 'three';
import { Chunk, CHUNK_SIZE, chunkKey } from '../world/chunk';
import { buildPaddedFromChunks, type ChunkMeshData, type MeshData } from '../world/mesher';
import type { World } from '../world/world';
import type { WorkerPool } from './workerPool';

interface ChunkMeshes {
  opaque: THREE.Mesh | null;
  liquid: THREE.Mesh | null;
}

/** Most jobs waiting on each worker at once; more would only delay nearer chunks. */
const JOBS_PER_WORKER = 3;

/**
 * Streams the world around the player. Terrain generation and meshing run on background workers,
 * nearest chunks first; this class decides what to ask for, keeps results that are still wanted,
 * and unloads chunks that fall out of range. Block edits are re-meshed right away on the main
 * thread so they appear instantly.
 */
export class ChunkRenderer {
  private readonly meshes = new Map<string, ChunkMeshes>();
  private readonly group = new THREE.Group();
  private readonly generating = new Set<string>();
  private readonly meshing = new Set<string>();
  /** Bumped on every edit, so a worker mesh built from older blocks is thrown away. */
  private readonly versions = new Map<string, number>();
  private wanted: [number, number][] = [];
  private centre: [number, number] | null = null;
  private disposed = false;
  /** Neighbours whose light may have changed after an edit, rebuilt a couple per frame. */
  private readonly relight = new Set<string>();

  constructor(
    private readonly world: World,
    scene: THREE.Scene,
    private readonly materials: { opaque: THREE.Material; liquid: THREE.Material },
    public renderDistance: number,
    private readonly pool: WorkerPool,
  ) {
    scene.add(this.group);
  }

  get meshedCount(): number {
    return this.meshes.size;
  }

  get jobsInFlight(): number {
    return this.pool.inFlight;
  }

  /** Fraction (0–1) of chunks within `radius` of the player that are visible. */
  progress(radius: number): number {
    if (!this.centre) return 0;
    const [ccx, ccz] = this.centre;
    let total = 0, done = 0;
    for (let dz = -radius; dz <= radius; dz++)
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dz * dz > radius * radius) continue;
        total++;
        if (this.meshes.has(chunkKey(ccx + dx, ccz + dz))) done++;
      }
    return total ? done / total : 1;
  }

  update(cameraX: number, cameraZ: number) {
    const ccx = Math.floor(cameraX / CHUNK_SIZE), ccz = Math.floor(cameraZ / CHUNK_SIZE);
    if (!this.centre || this.centre[0] !== ccx || this.centre[1] !== ccz) {
      this.centre = [ccx, ccz];
      this.recomputeWanted(ccx, ccz);
      this.unloadFar(ccx, ccz);
    }

    let relit = 0;
    for (const key of this.relight) {
      if (relit++ >= 2) break;
      this.relight.delete(key);
      const [rx, rz] = key.split(',').map(Number);
      if (this.meshes.has(key) && this.neighboursLoaded(rx, rz)) this.requestMesh(rx, rz);
    }

    const limit = this.pool.size * JOBS_PER_WORKER;
    for (const [cx, cz] of this.wanted) {
      if (this.pool.inFlight >= limit) break;
      const key = chunkKey(cx, cz);
      if (this.meshes.has(key) || this.meshing.has(key)) continue;
      // A chunk is meshed only when its 8 neighbours exist (edge faces, corner shading, overhanging trees).
      let ready = true;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (this.world.getChunk(cx + dx, cz + dz)) continue;
          ready = false;
          if (this.pool.inFlight < limit) this.requestGenerate(cx + dx, cz + dz);
        }
      if (ready) this.requestMesh(cx, cz);
    }
  }

  /**
   * Change a block and rebuild the meshes around it in the background: its own chunk and any
   * neighbour whose border faces touch it go to the urgent worker (back within a frame or two);
   * the other neighbours follow, because light from the change can reach 14 blocks into them.
   */
  setBlock(x: number, y: number, z: number, id: number): boolean {
    if (!this.world.setBlock(x, y, z, id)) return false;
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const key = chunkKey(cx + dx, cz + dz);
        if (!this.meshes.has(key)) continue;
        this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
        const touchesX = dx === 0 || (dx === -1 && lx === 0) || (dx === 1 && lx === CHUNK_SIZE - 1);
        const touchesZ = dz === 0 || (dz === -1 && lz === 0) || (dz === 1 && lz === CHUNK_SIZE - 1);
        if (!this.neighboursLoaded(cx + dx, cz + dz)) continue;
        if (touchesX && touchesZ) this.requestMesh(cx + dx, cz + dz, true);
        else this.relight.add(key);
      }
    return true;
  }

  /** Change how far the world is drawn (chunks in each direction). */
  setRenderDistance(r: number) {
    if (r === this.renderDistance) return;
    this.renderDistance = r;
    this.centre = null; // recompute what's wanted on the next update
  }

  /** Remove every mesh (when leaving this world). Results still on their way from workers are ignored. */
  dispose() {
    this.disposed = true;
    for (const m of this.meshes.values()) this.disposeMeshes(m);
    this.meshes.clear();
    this.group.removeFromParent();
  }

  private neighboursLoaded(cx: number, cz: number): boolean {
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) if (!this.world.getChunk(cx + dx, cz + dz)) return false;
    return true;
  }

  private padded(chunk: Chunk): Uint8Array {
    return buildPaddedFromChunks(chunk, (cx, cz) => this.world.getChunk(cx, cz));
  }

  private requestGenerate(cx: number, cz: number) {
    const key = chunkKey(cx, cz);
    if (this.generating.has(key)) return;
    const saved = this.world.takeSaved(cx, cz);
    if (saved) {
      this.world.addChunk(new Chunk(cx, cz, saved));
      return;
    }
    this.generating.add(key);
    this.pool.run({ type: 'generate', seed: this.world.seed, cx, cz }).then((r) => {
      this.generating.delete(key);
      if (this.disposed) return;
      if (r.type !== 'generated' || !this.inRange(cx, cz, this.renderDistance + 2)) return;
      this.world.addChunk(new Chunk(cx, cz, r.blocks));
    });
  }

  private requestMesh(cx: number, cz: number, urgent = false) {
    const key = chunkKey(cx, cz);
    const chunk = this.world.getChunk(cx, cz)!;
    const version = this.versions.get(key) ?? 0;
    const padded = this.padded(chunk);
    this.meshing.add(key);
    this.pool
      .run({ type: 'mesh', padded, originX: cx * CHUNK_SIZE, originZ: cz * CHUNK_SIZE }, [padded.buffer], urgent)
      .then((r) => {
        this.meshing.delete(key);
        if (this.disposed || r.type !== 'meshed') return;
        // Drop results for chunks that were edited meanwhile or are now out of range.
        if ((this.versions.get(key) ?? 0) !== version || !this.inRange(cx, cz, this.renderDistance + 1)) return;
        if (!this.world.getChunk(cx, cz)) return;
        this.applyMesh(cx, cz, r.mesh);
      });
  }

  private inRange(cx: number, cz: number, radius: number): boolean {
    if (!this.centre) return true;
    return (cx - this.centre[0]) ** 2 + (cz - this.centre[1]) ** 2 <= radius * radius;
  }

  private recomputeWanted(ccx: number, ccz: number) {
    const r = this.renderDistance;
    const list: [number, number, number][] = [];
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        const d = dx * dx + dz * dz;
        if (d <= r * r) list.push([ccx + dx, ccz + dz, d]);
      }
    list.sort((a, b) => a[2] - b[2]);
    this.wanted = list.map(([x, z]) => [x, z]);
  }

  private unloadFar(ccx: number, ccz: number) {
    const keep = this.renderDistance + 1;
    for (const [key, m] of this.meshes) {
      const [cx, cz] = key.split(',').map(Number);
      if ((cx - ccx) ** 2 + (cz - ccz) ** 2 > keep * keep) {
        this.disposeMeshes(m);
        this.meshes.delete(key);
      }
    }
    // Block data is kept one ring further out; edited chunks are never dropped (see World.unloadChunk).
    const keepData = keep + 1;
    for (const chunk of [...this.world.chunks.values()]) {
      if ((chunk.cx - ccx) ** 2 + (chunk.cz - ccz) ** 2 > keepData * keepData) this.world.unloadChunk(chunk.cx, chunk.cz);
    }
  }

  private applyMesh(cx: number, cz: number, data: ChunkMeshData) {
    const key = chunkKey(cx, cz);
    const old = this.meshes.get(key);
    if (old) this.disposeMeshes(old);
    const entry: ChunkMeshes = {
      opaque: this.toMesh(data.opaque, this.materials.opaque),
      liquid: this.toMesh(data.liquid, this.materials.liquid),
    };
    if (entry.liquid) entry.liquid.renderOrder = 1;
    this.meshes.set(key, entry);
  }

  private toMesh(d: MeshData, material: THREE.Material): THREE.Mesh | null {
    if (d.indices.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uvs, 2));
    g.setAttribute('layer', new THREE.BufferAttribute(d.layers, 1));
    g.setAttribute('light', new THREE.BufferAttribute(d.light, 1));
    g.setAttribute('levels', new THREE.BufferAttribute(d.levels, 2));
    g.setIndex(new THREE.BufferAttribute(d.indices, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  private disposeMeshes(m: ChunkMeshes) {
    for (const mesh of [m.opaque, m.liquid]) {
      if (!mesh) continue;
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
  }
}
