import { describe, expect, it } from 'vitest';
import { bodyOverlapsCell, moveBody, type Body } from '../src/player/physics';
import { raycastBlocks } from '../src/player/raycast';

/** A flat floor: every block with y < 10 is solid, plus any extra solid cells given. */
function floorWorld(extra: [number, number, number][] = []) {
  const set = new Set(extra.map((c) => c.join(',')));
  return (x: number, y: number, z: number) => y < 10 || set.has(`${x},${y},${z}`);
}
function body(x: number, y: number, z: number): Body {
  return { pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, width: 0.6, height: 1.8, onGround: false };
}
/** Simulate falling under gravity for `seconds`, in small steps. */
function simulate(b: Body, isSolid: (x: number, y: number, z: number) => boolean, seconds: number, each?: (b: Body) => void) {
  const dt = 1 / 120;
  for (let t = 0; t < seconds; t += dt) {
    b.vel.y -= 28 * dt;
    each?.(b);
    moveBody(b, dt, isSolid);
  }
}

describe('player physics', () => {
  it('falls and comes to rest on top of the ground', () => {
    const b = body(0.5, 20, 0.5);
    simulate(b, floorWorld(), 3);
    expect(b.pos.y).toBeCloseTo(10, 3);
    expect(b.onGround).toBe(true);
    expect(b.vel.y).toBe(0);
  });

  it('does not tunnel through the ground when falling very fast', () => {
    const b = body(0.5, 60, 0.5);
    b.vel.y = -200;
    moveBody(b, 0.5, floorWorld());
    expect(b.pos.y).toBeCloseTo(10, 3);
  });

  it('is stopped by a wall and does not pass through it', () => {
    const wall: [number, number, number][] = [[3, 10, 0], [3, 11, 0]];
    const b = body(0.5, 10.001, 0.5);
    b.onGround = true;
    for (let i = 0; i < 240; i++) {
      b.vel.x = 5;
      moveBody(b, 1 / 120, floorWorld(wall));
    }
    expect(b.pos.x + 0.3).toBeLessThanOrEqual(3);
    expect(b.pos.x).toBeGreaterThan(2.6);
  });

  it('cannot walk up a 1-block step without jumping, but a jump clears it', () => {
    // Floor at y < 10, and a raised platform one block higher for every x >= 2.
    const stepped = (x: number, y: number) => y < 10 || (y === 10 && x >= 2);
    const walker = body(0.5, 10.001, 0.5);
    simulate(walker, stepped, 1.5, (b) => { b.vel.x = 4; });
    expect(walker.pos.x).toBeLessThan(2);
    expect(walker.pos.y).toBeCloseTo(10, 2);

    const jumper = body(0.5, 10.001, 0.5);
    let jumped = false;
    simulate(jumper, stepped, 1.5, (b) => {
      b.vel.x = 4;
      if (!jumped && b.onGround && b.pos.x > 1.2) { b.vel.y = 8.6; jumped = true; }
    });
    expect(jumper.pos.x).toBeGreaterThan(2.5);
    expect(jumper.pos.y).toBeCloseTo(11, 2);
  });

  it('jumps about 1.3 blocks high', () => {
    const b = body(0.5, 10.001, 0.5);
    b.vel.y = 8.6;
    let peak = 0;
    simulate(b, floorWorld(), 1, (x) => { peak = Math.max(peak, x.pos.y); });
    expect(peak - 10).toBeGreaterThan(1.2);
    expect(peak - 10).toBeLessThan(1.45);
  });

  it('bumps its head on a ceiling', () => {
    const ceiling: [number, number, number][] = [[0, 12, 0]];
    const b = body(0.5, 10.001, 0.5);
    b.vel.y = 8.6;
    let peak = 0;
    simulate(b, floorWorld(ceiling), 1, (x) => { peak = Math.max(peak, x.pos.y); });
    expect(peak + 1.8).toBeLessThanOrEqual(12);
  });

  it('stays on the edge of a ledge while sneaking', () => {
    // Floor only at x < 1 (a one-block-wide ledge), y = 9.
    const ledge = (x: number, y: number) => y === 9 && x < 1;
    const b = body(0.5, 10.001, 0.5);
    b.onGround = true;
    for (let i = 0; i < 240; i++) {
      b.vel.y -= 28 / 120;
      b.vel.x = 3;
      moveBody(b, 1 / 120, ledge, true);
    }
    expect(b.pos.y).toBeCloseTo(10, 2);
    expect(b.pos.x - 0.3).toBeLessThan(1);
  });

  it('knows when a block cell would overlap the player', () => {
    const b = body(0.5, 10, 0.5);
    expect(bodyOverlapsCell(b, 0, 10, 0)).toBe(true);
    expect(bodyOverlapsCell(b, 0, 11, 0)).toBe(true);
    expect(bodyOverlapsCell(b, 0, 12, 0)).toBe(false);
    expect(bodyOverlapsCell(b, 1, 10, 0)).toBe(false);
    expect(bodyOverlapsCell(b, 0, 9, 0)).toBe(false);
  });
});

describe('block raycast', () => {
  it('hits the block straight ahead and reports the face it entered', () => {
    const hit = raycastBlocks(0.5, 10.5, 0.5, 1, 0, 0, 10, (x, y, z) => x === 4 && y === 10 && z === 0);
    expect(hit).toMatchObject({ x: 4, y: 10, z: 0, nx: -1, ny: 0, nz: 0 });
    expect(hit!.distance).toBeCloseTo(3.5);
  });

  it('hits the ground from above with an upward face', () => {
    const d = Math.SQRT1_2;
    const hit = raycastBlocks(0.5, 12.5, 0.5, d, -d, 0, 10, (_x, y) => y < 10);
    expect(hit).toMatchObject({ y: 9, ny: 1 });
  });

  it('returns nothing beyond its reach', () => {
    expect(raycastBlocks(0.5, 10.5, 0.5, 1, 0, 0, 5, (x) => x === 9)).toBeNull();
  });

  it('works when looking in negative directions', () => {
    const hit = raycastBlocks(0.5, 10.5, 0.5, 0, 0, -1, 10, (_x, _y, z) => z === -3);
    expect(hit).toMatchObject({ x: 0, y: 10, z: -3, nz: 1 });
  });
});
