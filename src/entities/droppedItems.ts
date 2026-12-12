import * as THREE from 'three';
import type { ItemStack } from '../items/inventory';
import { moveBody, type Body, type SolidTest } from '../player/physics';
import { isBlock } from '../items/items';
import { spriteMaterial } from '../items/itemSprites';
import { blockDef } from '../world/blocks';

const SIZE = 0.26;
const GRAVITY = 24;
const PICKUP_DELAY = 0.6; // seconds before a fresh drop can be picked up
const THROW_PICKUP_DELAY = 1.5; // longer for items the player throws, so they don't come straight back
const PICKUP_RANGE = 1.4;
const ATTRACT_RANGE = 2.6;
const LIFETIME = 300;
const MAX_ITEMS = 300;

interface Dropped {
  stack: ItemStack;
  body: Body;
  mesh: THREE.Mesh;
  age: number;
  pickupDelay: number;
  spin: number;
}

/** Face table for a unit cube: corners (counter-clockwise from outside), shade, and which texture. */
const CUBE: { corners: number[][]; shade: number; which: 'top' | 'bottom' | 'side' }[] = [
  { corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.86, which: 'side' },
  { corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.72, which: 'side' },
  { corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1, which: 'top' },
  { corners: [[1, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 0]], shade: 0.5, which: 'bottom' },
  { corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.8, which: 'side' },
  { corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.66, which: 'side' },
];
const UVS = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** A small textured cube (or a flat crossed sprite for plants), centred on the origin. */
export function itemGeometry(id: number, size = SIZE): THREE.BufferGeometry {
  const def = blockDef(id);
  const pos: number[] = [], uv: number[] = [], layer: number[] = [], light: number[] = [], levels: number[] = [], index: number[] = [];
  const quad = (corners: number[][], tile: number, shade: number, twoSided: boolean) => {
    const v = pos.length / 3;
    corners.forEach((c, i) => {
      pos.push((c[0] - 0.5) * size, (c[1] - 0.5) * size, (c[2] - 0.5) * size);
      uv.push(UVS[i][0], UVS[i][1]);
      layer.push(tile);
      light.push(shade);
      levels.push(1, 0);
    });
    index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    if (twoSided) index.push(v, v + 2, v + 1, v, v + 3, v + 2);
  };
  if (def.render === 'plant') {
    quad([[0, 0, 0.5], [1, 0, 0.5], [1, 1, 0.5], [0, 1, 0.5]], def.side, 0.95, true);
    quad([[0.5, 0, 1], [0.5, 0, 0], [0.5, 1, 0], [0.5, 1, 1]], def.side, 0.95, true);
  } else {
    for (const f of CUBE) quad(f.corners, f.which === 'top' ? def.top : f.which === 'bottom' ? def.bottom : def.side, f.shade, false);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('layer', new THREE.Float32BufferAttribute(layer, 1));
  g.setAttribute('light', new THREE.Float32BufferAttribute(light, 1));
  g.setAttribute('levels', new THREE.Float32BufferAttribute(levels, 2));
  g.setIndex(index);
  return g;
}

/**
 * Items lying in the world: they pop out of broken blocks, fall and slide to a stop, spin and bob
 * gently, then drift towards the player when close and are picked up.
 */
export class DroppedItems {
  private readonly items: Dropped[] = [];
  private readonly geometries = new Map<number, THREE.BufferGeometry>();
  private readonly group = new THREE.Group();

  constructor(scene: THREE.Scene, private readonly material: THREE.Material) {
    scene.add(this.group);
  }

  /** Remove every item (when leaving this world). */
  dispose() {
    this.group.removeFromParent();
    this.items.length = 0;
  }

  get count(): number {
    return this.items.length;
  }

  /** Drop a stack at a point with a starting velocity. */
  spawn(stack: ItemStack, x: number, y: number, z: number, vx: number, vy: number, vz: number, thrown = false) {
    if (this.items.length >= MAX_ITEMS) this.remove(0);
    let geometry = this.geometries.get(stack.id);
    if (!geometry) {
      geometry = isBlock(stack.id) ? itemGeometry(stack.id) : new THREE.PlaneGeometry(0.42, 0.42);
      this.geometries.set(stack.id, geometry);
    }
    const mesh = new THREE.Mesh(geometry, isBlock(stack.id) ? this.material : spriteMaterial(stack.id));
    this.group.add(mesh);
    this.items.push({
      stack: { ...stack },
      body: { pos: { x, y, z }, vel: { x: vx, y: vy, z: vz }, width: SIZE, height: SIZE, onGround: false },
      mesh,
      age: 0,
      pickupDelay: thrown ? THROW_PICKUP_DELAY : PICKUP_DELAY,
      spin: Math.random() * Math.PI * 2,
    });
  }

  /** Pop an item out of a broken block, with a little random hop. */
  spawnFromBlock(stack: ItemStack, bx: number, by: number, bz: number) {
    const a = Math.random() * Math.PI * 2;
    this.spawn(stack, bx + 0.5, by + 0.35, bz + 0.5, Math.cos(a) * 1.2, 4, Math.sin(a) * 1.2);
  }

  /**
   * Move every item. `collect` is asked to take an item when the player is close enough;
   * it returns how many it could not take.
   */
  update(dt: number, isSolid: SolidTest, playerFeet: THREE.Vector3, time: number, collect: (stack: ItemStack) => number) {
    const target = new THREE.Vector3(playerFeet.x, playerFeet.y + 0.6, playerFeet.z);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      const b = it.body;
      it.age += dt;
      if (it.age > LIFETIME) { this.remove(i); continue; }

      const dx = target.x - b.pos.x, dy = target.y - b.pos.y, dz = target.z - b.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      const ready = it.age > it.pickupDelay;
      if (ready && dist < PICKUP_RANGE) {
        const left = collect(it.stack);
        if (left === 0) { this.remove(i); continue; }
        it.stack.count = left;
      }
      if (ready && dist < ATTRACT_RANGE) {
        // Drift towards the player.
        const pull = 14 * dt / Math.max(dist, 0.3);
        b.vel.x += dx * pull; b.vel.y += dy * pull; b.vel.z += dz * pull;
      } else {
        b.vel.y -= GRAVITY * dt;
        const friction = b.onGround ? Math.exp(-8 * dt) : Math.exp(-0.5 * dt);
        b.vel.x *= friction;
        b.vel.z *= friction;
      }
      // Feet-based body: keep the cube's centre at pos + SIZE/2.
      moveBody(b, dt, isSolid);

      it.spin += dt * 1.6;
      it.mesh.position.set(b.pos.x, b.pos.y + SIZE / 2 + 0.06 + Math.sin(time * 2.4 + i) * 0.05, b.pos.z);
      it.mesh.rotation.y = it.spin;
    }
  }

  private remove(i: number) {
    this.group.remove(this.items[i].mesh);
    this.items.splice(i, 1);
  }
}
