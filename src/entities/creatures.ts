import * as THREE from 'three';
import type { ItemStack } from '../items/inventory';
import { ItemId } from '../items/items';
import { moveBody, type Body, type SolidTest } from '../player/physics';
import { BlockId } from '../world/blocks';
import { CHUNK_SIZE } from '../world/chunk';
import type { Camp } from '../world/terrain';
import type { World } from '../world/world';
import { buildModel, type CreatureKind, type Model } from './models';

interface KindInfo {
  width: number;
  height: number;
  health: number;
  speed: number;
  hostile: boolean;
  /** Hops instead of walking. */
  hops: boolean;
  drops: (rand: () => number) => ItemStack[];
}

export const KINDS: Record<CreatureKind, KindInfo> = {
  mossback: { width: 0.9, height: 1.15, health: 10, speed: 1.5, hostile: false, hops: false, drops: (r) => [{ id: ItemId.RawMeat, count: 1 + Math.floor(r() * 2) }] },
  hare: { width: 0.4, height: 0.55, health: 4, speed: 3, hostile: false, hops: true, drops: () => [{ id: ItemId.RawMeat, count: 1 }] },
  gloom: { width: 0.6, height: 2.1, health: 16, speed: 2.9, hostile: true, hops: false, drops: (r) => (r() < 0.6 ? [{ id: ItemId.Coal, count: 1 + Math.floor(r() * 2) }] : []) },
  wayfolk: { width: 0.6, height: 1.9, health: 20, speed: 1.1, hostile: false, hops: false, drops: () => [] },
};

const GRAVITY = 28;
const DESPAWN_DISTANCE = 72;
const MAX_PASSIVE = 10;
const MAX_HOSTILE = 7;

export interface Creature {
  id: number;
  kind: CreatureKind;
  body: Body;
  model: Model;
  yaw: number;
  health: number;
  /** Where it wants to go (unit vector) and for how long. */
  dir: { x: number; z: number };
  thinkTimer: number;
  hurtTimer: number;
  attackCooldown: number;
  dyingTimer: number;
  walkPhase: number;
  /** Seconds left running away after being hit. */
  fleeTimer: number;
  /** Seconds until its next call. */
  callTimer: number;
  /** Wayfolk only: their trade, a name, and the camp they live at. */
  trade?: string;
  name?: string;
  home?: { x: number; y: number; z: number };
  /** Wayfolk only: stands still facing the player while talking. */
  talking?: boolean;
}

export interface CreatureWorld {
  world: World;
  isSolid: SolidTest;
  player: THREE.Vector3;
  /** Is the player someone hostile creatures go after (Survival and alive)? */
  playerTargetable: boolean;
  daylight: number;
  night: boolean;
}

export interface CreatureEvents {
  attack(c: Creature): void;
  call(c: Creature): void;
  hurt(c: Creature): void;
  die(c: Creature): void;
}

let nextId = 1;
const NAMES_A = ['Ash', 'Bryn', 'Cael', 'Dara', 'Edda', 'Fen', 'Garr', 'Hollis', 'Ivo', 'Juna', 'Kestrel', 'Lark', 'Moss', 'Nell', 'Orrin', 'Pell', 'Quill', 'Rook', 'Sorrel', 'Tamsin', 'Wren'];
const TRADES = ['forager', 'smith', 'glazier'];

/**
 * Every creature in the world: animals that wander by day, Glooms that come out in the dark, and
 * the Wayfolk who live at camps. Handles spawning near the player, movement, simple behaviour,
 * and being hit.
 */
export class Creatures {
  readonly list: Creature[] = [];
  private readonly group = new THREE.Group();
  private spawnTimer = 0;
  private readonly campsDone = new Set<string>();

  constructor(scene: THREE.Scene, private readonly events: CreatureEvents) {
    scene.add(this.group);
  }

  dispose() {
    this.group.removeFromParent();
    this.list.length = 0;
  }

  spawn(kind: CreatureKind, x: number, y: number, z: number, extra: Partial<Creature> = {}): Creature {
    const info = KINDS[kind];
    const model = buildModel(kind, extra.trade);
    const c: Creature = {
      id: nextId++,
      kind,
      body: { pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, width: info.width, height: info.height, onGround: false },
      model,
      yaw: Math.random() * Math.PI * 2,
      health: info.health,
      dir: { x: 0, z: 0 },
      thinkTimer: Math.random() * 2,
      hurtTimer: 0,
      attackCooldown: 0,
      dyingTimer: 0,
      walkPhase: 0,
      fleeTimer: 0,
      callTimer: 4 + Math.random() * 12,
      ...extra,
    };
    this.group.add(model.root);
    this.list.push(c);
    return c;
  }

  /**
   * Hit a creature. Returns true if it took damage. Wayfolk only complain; others are knocked back
   * and, when out of health, fall over and drop things.
   */
  hit(c: Creature, damage: number, fromX: number, fromZ: number): boolean {
    if (c.dyingTimer > 0 || c.hurtTimer > 0.25) return false;
    const dx = c.body.pos.x - fromX, dz = c.body.pos.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    c.body.vel.x = (dx / len) * 6;
    c.body.vel.z = (dz / len) * 6;
    c.body.vel.y = 5;
    c.hurtTimer = 0.4;
    if (c.kind === 'wayfolk') { this.events.hurt(c); return true; }
    c.health -= damage;
    c.fleeTimer = KINDS[c.kind].hostile ? 0 : 5;
    if (c.health <= 0) {
      c.dyingTimer = 0.8;
      this.events.die(c);
    } else this.events.hurt(c);
    return true;
  }

  /** The nearest creature hit by a ray (for attacking and talking), within `reach`. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, reach: number): { creature: Creature; distance: number } | null {
    let best: { creature: Creature; distance: number } | null = null;
    for (const c of this.list) {
      if (c.dyingTimer > 0) continue;
      const b = c.body, hw = b.width / 2 + 0.1;
      const t = rayBox(origin, dir, b.pos.x - hw, b.pos.y, b.pos.z - hw, b.pos.x + hw, b.pos.y + b.height, b.pos.z + hw);
      if (t !== null && t <= reach && (!best || t < best.distance)) best = { creature: c, distance: t };
    }
    return best;
  }

  update(dt: number, w: CreatureWorld, time: number) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1;
      this.spawnAround(w);
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      const dist = Math.hypot(c.body.pos.x - w.player.x, c.body.pos.z - w.player.z);
      const gone = c.kind !== 'wayfolk' && dist > DESPAWN_DISTANCE;
      // Glooms can't stand daylight: they fade away when caught outside in the sun.
      const sunburnt = c.kind === 'gloom' && w.daylight > 0.6 && this.outdoors(w.world, c);
      if (gone || (c.dyingTimer > 0 && (c.dyingTimer -= dt) <= 0) || (sunburnt && Math.random() < dt * 0.5)) {
        this.group.remove(c.model.root);
        this.list.splice(i, 1);
        continue;
      }
      // Wayfolk far from the player stay put (their chunk may not even be loaded).
      if (c.kind === 'wayfolk' && dist > 96) continue;
      this.think(c, dt, w);
      this.move(c, dt, w.isSolid);
      this.animate(c, dt, w, time);
    }
  }

  // ---------- Behaviour ----------

  private think(c: Creature, dt: number, w: CreatureWorld) {
    const info = KINDS[c.kind];
    c.hurtTimer = Math.max(0, c.hurtTimer - dt);
    c.attackCooldown = Math.max(0, c.attackCooldown - dt);
    c.fleeTimer = Math.max(0, c.fleeTimer - dt);
    if (c.dyingTimer > 0) { c.dir.x = c.dir.z = 0; return; }

    const px = w.player.x - c.body.pos.x, pz = w.player.z - c.body.pos.z, py = w.player.y - c.body.pos.y;
    const dist = Math.hypot(px, pz);

    if (c.talking) {
      c.dir.x = c.dir.z = 0;
      c.yaw = turnTowards(c.yaw, Math.atan2(px, pz), dt * 6);
      return;
    }

    if (info.hostile && w.playerTargetable && dist < 20 && Math.abs(py) < 8) {
      // Chase.
      c.dir.x = px / (dist || 1);
      c.dir.z = pz / (dist || 1);
      if (dist < 1.3 && Math.abs(py) < 1.6 && c.attackCooldown <= 0) {
        c.attackCooldown = 1.1;
        this.events.attack(c);
      }
      return;
    }
    if (c.fleeTimer > 0) {
      c.dir.x = -px / (dist || 1);
      c.dir.z = -pz / (dist || 1);
      return;
    }

    c.callTimer -= dt;
    if (c.callTimer <= 0) {
      c.callTimer = 8 + Math.random() * 20;
      if (dist < 24) this.events.call(c);
    }

    c.thinkTimer -= dt;
    if (c.thinkTimer > 0) return;
    c.thinkTimer = 2 + Math.random() * 4;
    if (Math.random() < 0.45) {
      c.dir.x = c.dir.z = 0;
      return;
    }
    let a = Math.random() * Math.PI * 2;
    // Wayfolk drift back home if they wander too far from their camp.
    if (c.home) {
      const hx = c.home.x - c.body.pos.x, hz = c.home.z - c.body.pos.z;
      if (Math.hypot(hx, hz) > 6) a = Math.atan2(hx, hz) + (Math.random() - 0.5);
    }
    c.dir.x = Math.sin(a);
    c.dir.z = Math.cos(a);
  }

  private move(c: Creature, dt: number, isSolid: SolidTest) {
    const info = KINDS[c.kind];
    const b = c.body;
    const flee = c.fleeTimer > 0 ? 1.8 : 1;
    const speed = info.speed * flee;
    const moving = c.dir.x !== 0 || c.dir.z !== 0;
    const inWater = isWaterAt(b);
    const blend = b.onGround ? 1 - Math.exp(-10 * dt) : 1 - Math.exp(-2 * dt);
    if (c.hurtTimer < 0.25) {
      b.vel.x += (c.dir.x * speed - b.vel.x) * blend;
      b.vel.z += (c.dir.z * speed - b.vel.z) * blend;
    }
    if (inWater) {
      b.vel.y = Math.min(b.vel.y + 30 * dt, 2); // paddle to the surface
    } else b.vel.y = Math.max(-40, b.vel.y - GRAVITY * dt);
    const before = { x: b.pos.x, z: b.pos.z };
    moveBody(b, dt, isSolid);
    const moved = Math.hypot(b.pos.x - before.x, b.pos.z - before.z);
    // Jump over a one-block step when walking into it (hares hop all the time).
    if (moving && b.onGround && (moved < speed * dt * 0.3 || (info.hops && Math.random() < dt * 4))) b.vel.y = info.hops ? 6 : 8.4;
    if (moving) c.yaw = turnTowards(c.yaw, Math.atan2(c.dir.x, c.dir.z), dt * 5);
    c.walkPhase += moved * (info.hops ? 3 : 4.2);
  }

  private animate(c: Creature, dt: number, w: CreatureWorld, time: number) {
    const m = c.model, b = c.body;
    m.root.position.set(b.pos.x, b.pos.y, b.pos.z);
    m.root.rotation.y = c.yaw;
    const speed = Math.hypot(b.vel.x, b.vel.z);
    const swing = Math.sin(c.walkPhase) * Math.min(0.8, speed * 0.35);
    m.legs.forEach((leg, i) => (leg.rotation.x = (i % 2 === 0) !== (i >= 2) ? swing : -swing));
    if (c.kind === 'gloom' && w.playerTargetable) {
      // Arms reach forward while chasing.
      m.arms.forEach((arm, i) => (arm.rotation.x = -1.2 + Math.sin(time * 6 + i) * 0.15));
    } else m.arms.forEach((arm, i) => (arm.rotation.x = (i ? swing : -swing) * 0.7));
    m.extras.forEach((e, i) => (e.rotation.z = (i % 2 ? 0.15 : -0.15) + Math.sin(time * 3 + i) * 0.1));
    // Heads look at the player when close.
    const px = w.player.x - b.pos.x, pz = w.player.z - b.pos.z;
    const near = Math.hypot(px, pz) < 6;
    const look = near ? wrap(Math.atan2(px, pz) - c.yaw) : 0;
    m.head.rotation.y += (Math.max(-0.9, Math.min(0.9, look)) - m.head.rotation.y) * Math.min(1, dt * 6);
    // Falling over when dying.
    m.root.rotation.z = c.dyingTimer > 0 ? (1 - c.dyingTimer / 0.8) * (Math.PI / 2) : 0;

    // Light: daylight when out in the open, dim in caves; red flash when hurt.
    const lit = this.outdoors(w.world, c) ? w.daylight : 0.12;
    const brightness = Math.pow(Math.max(0.06, lit), 2.2);
    for (const mat of m.materials) {
      if (c.hurtTimer > 0.15) mat.color.setRGB(Math.min(1, brightness * 2 + 0.4), brightness * 0.35, brightness * 0.35);
      else mat.color.setScalar(brightness);
    }
  }

  private outdoors(world: World, c: Creature): boolean {
    const x = Math.floor(c.body.pos.x), z = Math.floor(c.body.pos.z);
    return c.body.pos.y >= world.generator.heightAt(x, z) - 1;
  }

  // ---------- Spawning ----------

  private spawnAround(w: CreatureWorld) {
    const world = w.world;
    let passive = 0, hostile = 0;
    for (const c of this.list) {
      if (KINDS[c.kind].hostile) hostile++;
      else if (c.kind !== 'wayfolk') passive++;
    }
    const rand = Math.random;
    const ring = (min: number, max: number) => {
      const a = rand() * Math.PI * 2, r = min + rand() * (max - min);
      return [Math.floor(w.player.x + Math.cos(a) * r), Math.floor(w.player.z + Math.sin(a) * r)];
    };

    // Animals graze on grass in daylight.
    if (passive < MAX_PASSIVE && w.daylight > 0.5 && rand() < 0.5) {
      const [x, z] = ring(24, 44);
      const y = world.generator.heightAt(x, z);
      if (world.isLoaded(x, z) && world.getBlock(x, y, z) === BlockId.Grass && world.getBlock(x, y + 1, z) !== BlockId.Water && isClear(w.isSolid, x, y + 1, z, 2)) {
        const kind: CreatureKind = rand() < 0.6 ? 'mossback' : 'hare';
        const herd = kind === 'mossback' ? 1 + Math.floor(rand() * 3) : 1;
        for (let i = 0; i < herd; i++) this.spawn(kind, x + 0.5 + (i % 2), y + 1, z + 0.5 + Math.floor(i / 2));
      }
    }

    // Glooms: on the surface at night, or in dark caves at any time.
    if (hostile < MAX_HOSTILE && rand() < 0.6) {
      const [x, z] = ring(18, 36);
      if (!world.isLoaded(x, z)) return;
      const ground = world.generator.heightAt(x, z);
      let y = -1;
      if (w.night && world.getBlock(x, ground, z) !== BlockId.Water && world.getBlock(x, ground + 1, z) === BlockId.Air) y = ground + 1;
      else {
        // Try a spot in a cave below the player.
        const top = Math.min(ground - 8, Math.floor(w.player.y) + 6);
        for (let yy = top; yy > Math.max(5, w.player.y - 20); yy--) {
          if (w.isSolid(x, yy - 1, z) && !w.isSolid(x, yy, z) && !w.isSolid(x, yy + 1, z) && world.getBlock(x, yy, z) === BlockId.Air) { y = yy; break; }
        }
        if (y >= 0 && torchNear(world, x, y, z, 7)) y = -1;
      }
      if (y > 0 && isClear(w.isSolid, x, y, z, 3)) this.spawn('gloom', x + 0.5, y, z + 0.5);
    }
  }

  /** Wayfolk live at camps: two per camp, made the first time the player comes near. */
  spawnCampFolk(camps: Camp[], player: THREE.Vector3, world: World) {
    for (const camp of camps) {
      const key = `${camp.x},${camp.z}`;
      if (this.campsDone.has(key)) continue;
      if (Math.hypot(camp.x - player.x, camp.z - player.z) > 80 || !world.isLoaded(camp.x, camp.z)) continue;
      this.campsDone.add(key);
      for (let i = 0; i < 2; i++) {
        const seed = Math.abs(Math.floor(camp.x * 31 + camp.z * 17 + i * 7));
        this.spawn('wayfolk', camp.x + 0.5 + (i ? 1.5 : -1.5), camp.y + 1, camp.z + 4.5, {
          trade: TRADES[seed % TRADES.length],
          name: NAMES_A[(seed >> 2) % NAMES_A.length],
          home: { x: camp.x + 0.5, y: camp.y + 1, z: camp.z + 0.5 },
        });
      }
    }
  }

  /** Which camps (from the terrain) lie around a point. */
  static campsNear(world: World, x: number, z: number): Camp[] {
    const region = CHUNK_SIZE * 8;
    const rx = Math.floor(x / region), rz = Math.floor(z / region);
    const out: Camp[] = [];
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const camp = world.generator.campInRegion(rx + dx, rz + dz);
        if (camp) out.push(camp);
      }
    return out;
  }
}

function isWaterAt(b: Body): boolean {
  return waterTest?.(Math.floor(b.pos.x), Math.floor(b.pos.y + 0.3), Math.floor(b.pos.z)) ?? false;
}
let waterTest: ((x: number, y: number, z: number) => boolean) | null = null;
/** Tell creatures where water is (they swim up in it). */
export function setWaterTest(f: (x: number, y: number, z: number) => boolean) {
  waterTest = f;
}

function isClear(isSolid: SolidTest, x: number, y: number, z: number, height: number): boolean {
  for (let i = 0; i < height; i++) if (isSolid(x, y + i, z)) return false;
  return true;
}

function torchNear(world: World, x: number, y: number, z: number, r: number): boolean {
  for (let dy = -3; dy <= 3; dy++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) if (world.getBlock(x + dx, y + dy, z + dz) === BlockId.Torch) return true;
  return false;
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function turnTowards(from: number, to: number, maxStep: number): number {
  const d = wrap(to - from);
  return from + Math.max(-maxStep, Math.min(maxStep, d));
}

/** Distance along a ray to a box, or null if it misses. */
function rayBox(o: THREE.Vector3, d: THREE.Vector3, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): number | null {
  let tmin = 0, tmax = Infinity;
  for (const [oa, da, lo, hi] of [[o.x, d.x, minX, maxX], [o.y, d.y, minY, maxY], [o.z, d.z, minZ, maxZ]]) {
    if (Math.abs(da) < 1e-9) {
      if (oa < lo || oa > hi) return null;
      continue;
    }
    let t1 = (lo - oa) / da, t2 = (hi - oa) / da;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}
