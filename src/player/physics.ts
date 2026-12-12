/**
 * Axis-aligned box physics against the block grid. The body's position is the centre of its feet.
 * Movement is resolved one axis at a time (Y, then X, then Z) in small steps, so fast falls can
 * never tunnel through a block.
 */
export interface Vec3 { x: number; y: number; z: number }
type Axis = 'x' | 'y' | 'z';

export interface Body {
  pos: Vec3;
  vel: Vec3;
  /** Full width (X and Z). */
  width: number;
  height: number;
  onGround: boolean;
}

/** Is the block cell at integer coordinates solid? */
export type SolidTest = (x: number, y: number, z: number) => boolean;

const EPS = 1e-4;
const MAX_STEP = 0.4;

export function boxOverlapsSolid(
  minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, isSolid: SolidTest,
): boolean {
  for (let y = Math.floor(minY); y < Math.ceil(maxY); y++)
    for (let z = Math.floor(minZ); z < Math.ceil(maxZ); z++)
      for (let x = Math.floor(minX); x < Math.ceil(maxX); x++)
        if (isSolid(x, y, z)) return true;
  return false;
}

export function bodyOverlapsSolid(b: Body, isSolid: SolidTest, dx = 0, dy = 0, dz = 0): boolean {
  const h = b.width / 2;
  return boxOverlapsSolid(b.pos.x + dx - h, b.pos.y + dy, b.pos.z + dz - h, b.pos.x + dx + h, b.pos.y + dy + b.height, b.pos.z + dz + h, isSolid);
}

/** Does the body overlap the block cell (x, y, z)? Used to stop placing a block inside the player. */
export function bodyOverlapsCell(b: Body, x: number, y: number, z: number): boolean {
  const h = b.width / 2;
  return b.pos.x - h < x + 1 && b.pos.x + h > x && b.pos.y < y + 1 && b.pos.y + b.height > y && b.pos.z - h < z + 1 && b.pos.z + h > z;
}

function moveAxis(b: Body, axis: Axis, delta: number, isSolid: SolidTest): boolean {
  if (delta === 0) return false;
  const steps = Math.ceil(Math.abs(delta) / MAX_STEP);
  const step = delta / steps;
  for (let i = 0; i < steps; i++) {
    b.pos[axis] += step;
    if (!bodyOverlapsSolid(b, isSolid)) continue;
    // Snap flush against the block we ran into.
    if (axis === 'y') {
      b.pos.y = step > 0 ? Math.ceil(b.pos.y + b.height) - 1 - b.height - EPS : Math.floor(b.pos.y) + 1 + EPS;
    } else {
      const h = b.width / 2;
      b.pos[axis] = step > 0 ? Math.ceil(b.pos[axis] + h) - 1 - h - EPS : Math.floor(b.pos[axis] - h) + 1 + h + EPS;
    }
    return true;
  }
  return false;
}

/**
 * Move the body by its velocity for `dt` seconds, stopping at solid blocks.
 * With `keepOnEdges`, horizontal moves that would leave the ground are cancelled (sneaking).
 */
export function moveBody(b: Body, dt: number, isSolid: SolidTest, keepOnEdges = false): void {
  const wasOnGround = b.onGround;
  if (moveAxis(b, 'y', b.vel.y * dt, isSolid)) {
    b.onGround = b.vel.y < 0;
    b.vel.y = 0;
  } else {
    b.onGround = false;
  }
  for (const axis of ['x', 'z'] as const) {
    const delta = b.vel[axis] * dt;
    if (keepOnEdges && wasOnGround && b.onGround) {
      const dx = axis === 'x' ? delta : 0, dz = axis === 'z' ? delta : 0;
      if (!bodyOverlapsSolid(b, isSolid, dx, -0.1, dz)) {
        b.vel[axis] = 0;
        continue;
      }
    }
    if (moveAxis(b, axis, delta, isSolid)) b.vel[axis] = 0;
  }
}
