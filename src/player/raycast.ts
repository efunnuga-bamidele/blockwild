/** Result of a block raycast: the block hit and the face it was hit on (as a unit normal). */
export interface BlockHit {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  distance: number;
}

/**
 * Walk the grid cell by cell along a ray (Amanatides & Woo) and return the first cell for which
 * `isTarget` is true, within `maxDistance`. `dir` must be normalised.
 */
export function raycastBlocks(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDistance: number,
  isTarget: (x: number, y: number, z: number) => boolean,
): BlockHit | null {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const stepX = Math.sign(dx), stepY = Math.sign(dy), stepZ = Math.sign(dz);
  const tDeltaX = stepX ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ ? Math.abs(1 / dz) : Infinity;
  let tMaxX = stepX > 0 ? (x + 1 - ox) * tDeltaX : stepX < 0 ? (ox - x) * tDeltaX : Infinity;
  let tMaxY = stepY > 0 ? (y + 1 - oy) * tDeltaY : stepY < 0 ? (oy - y) * tDeltaY : Infinity;
  let tMaxZ = stepZ > 0 ? (z + 1 - oz) * tDeltaZ : stepZ < 0 ? (oz - z) * tDeltaZ : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;

  while (t <= maxDistance) {
    if (isTarget(x, y, z)) return { x, y, z, nx, ny, nz, distance: t };
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX; t = tMaxX; tMaxX += tDeltaX; nx = -stepX; ny = 0; nz = 0;
    } else if (tMaxY < tMaxZ) {
      y += stepY; t = tMaxY; tMaxY += tDeltaY; nx = 0; ny = -stepY; nz = 0;
    } else {
      z += stepZ; t = tMaxZ; tMaxZ += tDeltaZ; nx = 0; ny = 0; nz = -stepZ;
    }
  }
  return null;
}
