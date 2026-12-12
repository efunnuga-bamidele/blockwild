import { BLOCKS, type RenderKind } from './blocks';
import { Chunk, CHUNK_HEIGHT, CHUNK_SIZE } from './chunk';
import { computeLight } from './light';
import { hash3 } from './rng';

/**
 * Turns a chunk's blocks into triangle data. Only faces that touch a see-through neighbour are
 * emitted (face culling), and each vertex gets an ambient-occlusion darkening from the blocks
 * around it, which gives the soft, solid look in corners.
 */

/**
 * Padded copy of a chunk plus a border from its neighbours: wide enough (15 blocks) for light to
 * flow in from around the chunk, and so faces at the edges cull correctly.
 */
export const PAD = 15;
export const PAD_W = CHUNK_SIZE + PAD * 2;
export const PAD_H = CHUNK_HEIGHT + 2;
export function padIndex(x: number, y: number, z: number): number {
  return x + PAD + (z + PAD) * PAD_W + (y + 1) * PAD_W * PAD_W;
}

export interface MeshData {
  positions: Float32Array;
  uvs: Float32Array;
  layers: Float32Array;
  /** Corner shading (face direction × ambient occlusion). */
  light: Float32Array;
  /** Sky light and block light (0–1) per vertex, mixed with the time of day in the shader. */
  levels: Float32Array;
  indices: Uint32Array;
}

export interface ChunkMeshData {
  /** Solid and cut-out (leaves) faces. */
  opaque: MeshData;
  /** Water faces, drawn see-through after everything else. */
  liquid: MeshData;
}

const KIND_NONE = 0, KIND_OPAQUE = 1, KIND_CUTOUT = 2, KIND_LIQUID = 3, KIND_PLANT = 4, KIND_TORCH = 5;
const kindCode: Record<RenderKind, number> = {
  none: KIND_NONE, opaque: KIND_OPAQUE, cutout: KIND_CUTOUT, liquid: KIND_LIQUID, plant: KIND_PLANT, torch: KIND_TORCH,
};
const KIND = new Uint8Array(256);
for (const b of BLOCKS) if (b) KIND[b.id] = kindCode[b.render];

interface Face {
  dir: [number, number, number];
  /** Corners in counter-clockwise order seen from outside: bottom-left, bottom-right, top-right, top-left. */
  corners: [number, number, number][];
  shade: number;
  which: 'top' | 'bottom' | 'side';
}

// Faces are lit as if by a sun high in the east: top brightest, bottom darkest.
const FACES: Face[] = [
  { dir: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.86, which: 'side' },
  { dir: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.72, which: 'side' },
  { dir: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0, which: 'top' },
  { dir: [0, -1, 0], corners: [[1, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 0]], shade: 0.5, which: 'bottom' },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.8, which: 'side' },
  { dir: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.66, which: 'side' },
];
const QUAD_UVS = [[0, 0], [1, 0], [1, 1], [0, 1]];
/** Brightness for 0..3 open sides around a vertex (0 = tucked in a corner). */
const AO_CURVE = [0.42, 0.62, 0.8, 1.0];
const WATER_DROP = 0.125;

class MeshBuilder {
  positions: number[] = [];
  uvs: number[] = [];
  layers: number[] = [];
  light: number[] = [];
  levels: number[] = [];
  indices: number[] = [];
  vertexCount = 0;

  build(): MeshData {
    return {
      positions: new Float32Array(this.positions),
      uvs: new Float32Array(this.uvs),
      layers: new Float32Array(this.layers),
      light: new Float32Array(this.light),
      levels: new Float32Array(this.levels),
      indices: new Uint32Array(this.indices),
    };
  }
}

/** Is a face of `self` visible when its neighbour on that side is `other`? */
function faceVisible(self: number, other: number): boolean {
  const s = KIND[self], o = KIND[other];
  if (s === KIND_LIQUID) return o === KIND_NONE || o === KIND_CUTOUT || o === KIND_PLANT;
  if (self === other && BLOCKS[self].glassy) return false; // glass next to glass: no inner faces
  return o !== KIND_OPAQUE && !(o === KIND_LIQUID && s === KIND_LIQUID);
}

/** Whether a block darkens the corners next to it. */
function occludes(id: number): number {
  const k = KIND[id];
  return k === KIND_OPAQUE || k === KIND_CUTOUT ? 1 : 0;
}

/** Plant light: a touch darker at the roots so tufts sit into the ground. */
const PLANT_LIGHT_BOTTOM = 0.7, PLANT_LIGHT_TOP = 0.95;
const PLANT_INSET = 0.15;

/**
 * A plant is two crossed quads, each drawn from both sides so it is visible from every angle.
 * Each plant is nudged slightly at random so rows of grass don't line up.
 */
function emitPlant(out: MeshBuilder, wx: number, y: number, wz: number, layer: number, sky: number, blk: number) {
  const jx = (hash3(wx, y, wz, 31) - 0.5) * 0.3, jz = (hash3(wx, y, wz, 32) - 0.5) * 0.3;
  const a = PLANT_INSET, b = 1 - PLANT_INSET;
  const diagonals: [number, number, number, number][] = [[a, a, b, b], [a, b, b, a]];
  for (const [x0, z0, x1, z1] of diagonals) {
    const quad = [
      [wx + x0 + jx, y, wz + z0 + jz], [wx + x1 + jx, y, wz + z1 + jz],
      [wx + x1 + jx, y + 1, wz + z1 + jz], [wx + x0 + jx, y + 1, wz + z0 + jz],
    ];
    for (let i = 0; i < 4; i++) {
      out.positions.push(quad[i][0], quad[i][1], quad[i][2]);
      out.uvs.push(QUAD_UVS[i][0], QUAD_UVS[i][1]);
      out.layers.push(layer);
      out.light.push(i < 2 ? PLANT_LIGHT_BOTTOM : PLANT_LIGHT_TOP);
      out.levels.push(sky, blk);
    }
    const v = out.vertexCount;
    out.indices.push(v, v + 1, v + 2, v, v + 2, v + 3); // front
    out.indices.push(v, v + 2, v + 1, v, v + 3, v + 2); // back
    out.vertexCount += 4;
  }
}

/**
 * A torch: a thin stick (2×10 pixels of its tile) standing in the middle of the block, its tip lit.
 */
function emitTorch(out: MeshBuilder, wx: number, y: number, wz: number, layer: number) {
  const a = 7 / 16, b = 9 / 16, t = 10 / 16;
  for (const face of FACES) {
    for (let i = 0; i < 4; i++) {
      const c = face.corners[i];
      out.positions.push(wx + (c[0] ? b : a), y + c[1] * t, wz + (c[2] ? b : a));
      // Sides show the stick's middle columns; top and bottom show the flame/stick end.
      const u = face.which === 'side' ? a + (QUAD_UVS[i][0] * 2) / 16 : a + (QUAD_UVS[i][0] * 2) / 16;
      const v = face.which === 'side' ? QUAD_UVS[i][1] * t : face.which === 'top' ? t - 2 / 16 + (QUAD_UVS[i][1] * 2) / 16 : (QUAD_UVS[i][1] * 2) / 16;
      out.uvs.push(u, v);
      out.layers.push(layer);
      out.light.push(1);
      out.levels.push(1, 1);
    }
    const v = out.vertexCount;
    out.indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    out.vertexCount += 4;
  }
}

/**
 * @param padded blocks of the chunk with a 1-block border (see padIndex)
 * @param originX world x of the chunk's first column (used for per-block texture variation)
 * @param originZ world z of the chunk's first column
 */
export function meshChunk(padded: Uint8Array, originX: number, originZ: number): ChunkMeshData {
  const opaque = new MeshBuilder();
  const liquid = new MeshBuilder();
  const ao = [0, 0, 0, 0];
  const { sky, block } = computeLight(padded, PAD_W, PAD_H);
  const lightAt = (x: number, y: number, z: number) => {
    const i = padIndex(x, y, z);
    return [sky[i], block[i]];
  };

  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const id = padded[padIndex(x, y, z)];
        const kind = KIND[id];
        if (kind === KIND_NONE) continue;
        const def = BLOCKS[id];
        if (kind === KIND_PLANT) {
          const [s, b] = lightAt(x, y, z);
          emitPlant(opaque, originX + x, y, originZ + z, def.side, s / 15, b / 15);
          continue;
        }
        if (kind === KIND_TORCH) {
          emitTorch(opaque, originX + x, y, originZ + z, def.side);
          continue;
        }
        const isLiquid = kind === KIND_LIQUID;
        const out = isLiquid ? liquid : opaque;
        const lowerTop = isLiquid && KIND[padded[padIndex(x, y + 1, z)]] !== KIND_LIQUID;
        const rot = def.randomRotate ? Math.floor(hash3(originX + x, y, originZ + z, 77) * 4) : 0;

        for (const face of FACES) {
          const [dx, dy, dz] = face.dir;
          const neighbour = padded[padIndex(x + dx, y + dy, z + dz)];
          if (!faceVisible(id, neighbour)) continue;

          const layer = face.which === 'top' ? def.top : face.which === 'bottom' ? def.bottom : def.side;
          const uvRot = face.which === 'side' ? 0 : rot;

          const bx = x + dx, by = y + dy, bz = z + dz;
          for (let i = 0; i < 4; i++) {
            const c = face.corners[i];
            // The three blocks touching this corner on the face's outer side.
            let s1x = 0, s1y = 0, s1z = 0, s2x = 0, s2y = 0, s2z = 0;
            if (dx !== 0) { s1y = c[1] ? 1 : -1; s2z = c[2] ? 1 : -1; }
            else if (dy !== 0) { s1x = c[0] ? 1 : -1; s2z = c[2] ? 1 : -1; }
            else { s1x = c[0] ? 1 : -1; s2y = c[1] ? 1 : -1; }
            const i1 = padIndex(bx + s1x, by + s1y, bz + s1z);
            const i2 = padIndex(bx + s2x, by + s2y, bz + s2z);
            const i3 = padIndex(bx + s1x + s2x, by + s1y + s2y, bz + s1z + s2z);
            const side1 = occludes(padded[i1]), side2 = occludes(padded[i2]), corner = occludes(padded[i3]);
            ao[i] = isLiquid ? 3 : side1 && side2 ? 0 : 3 - (side1 + side2 + corner);
            // Smooth light: average the open cells around this corner.
            const i0 = padIndex(bx, by, bz);
            let ls = sky[i0], lb = block[i0], count = 1;
            if (!side1 && i1 >= 0 && i1 < sky.length) { ls += sky[i1]; lb += block[i1]; count++; }
            if (!side2 && i2 >= 0 && i2 < sky.length) { ls += sky[i2]; lb += block[i2]; count++; }
            if (!corner && !(side1 && side2) && i3 >= 0 && i3 < sky.length) { ls += sky[i3]; lb += block[i3]; count++; }
            out.levels.push(ls / count / 15, lb / count / 15);
            const py = y + c[1] - (lowerTop && c[1] === 1 ? WATER_DROP : 0);
            out.positions.push(originX + x + c[0], py, originZ + z + c[2]);
            const uv = QUAD_UVS[(i + uvRot) % 4];
            out.uvs.push(uv[0], uv[1]);
            out.layers.push(layer);
            out.light.push(face.shade * AO_CURVE[ao[i]]);
          }

          // Split the quad along the diagonal that keeps AO gradients smooth.
          const v = out.vertexCount;
          if (ao[0] + ao[2] > ao[1] + ao[3]) out.indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
          else out.indices.push(v + 1, v + 2, v + 3, v + 1, v + 3, v);
          out.vertexCount += 4;
        }
      }
    }
  }

  return { opaque: opaque.build(), liquid: liquid.build() };
}

/**
 * Copy a chunk plus a 1-block border into a padded array for meshChunk.
 * The chunk's own blocks are copied directly; the border comes from `getBlock` (world coordinates).
 */
export function buildPadded(chunk: Chunk, getBlock: (x: number, y: number, z: number) => number): Uint8Array {
  const padded = new Uint8Array(PAD_W * PAD_W * PAD_H);
  const ox = chunk.cx * CHUNK_SIZE, oz = chunk.cz * CHUNK_SIZE;
  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    for (let z = -PAD; z < CHUNK_SIZE + PAD; z++) {
      for (let x = -PAD; x < CHUNK_SIZE + PAD; x++) {
        const inside = x >= 0 && z >= 0 && x < CHUNK_SIZE && z < CHUNK_SIZE;
        padded[padIndex(x, y, z)] = inside ? chunk.blocks[Chunk.index(x, y, z)] : getBlock(ox + x, y, oz + z);
      }
    }
  }
  return padded;
}

/**
 * The fast way to build the padded volume: copy whole rows straight out of the chunk and its
 * 8 neighbours. Missing neighbours are left as air.
 */
export function buildPaddedFromChunks(chunk: Chunk, getChunk: (cx: number, cz: number) => Chunk | undefined): Uint8Array {
  const padded = new Uint8Array(PAD_W * PAD_W * PAD_H);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const src = dx === 0 && dz === 0 ? chunk : getChunk(chunk.cx + dx, chunk.cz + dz);
      if (!src) continue;
      // The part of this chunk (local x/z range) that falls inside the padded area.
      const x0 = dx < 0 ? CHUNK_SIZE - PAD : 0, x1 = dx > 0 ? PAD : CHUNK_SIZE;
      const z0 = dz < 0 ? CHUNK_SIZE - PAD : 0, z1 = dz > 0 ? PAD : CHUNK_SIZE;
      const offX = dx * CHUNK_SIZE, offZ = dz * CHUNK_SIZE;
      for (let y = 0; y < CHUNK_HEIGHT; y++) {
        for (let z = z0; z < z1; z++) {
          const from = Chunk.index(x0, y, z);
          padded.set(src.blocks.subarray(from, from + (x1 - x0)), padIndex(x0 + offX, y, z + offZ));
        }
      }
    }
  }
  return padded;
}
