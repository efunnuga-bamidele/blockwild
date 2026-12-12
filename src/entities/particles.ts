import * as THREE from 'three';
import type { SolidTest } from '../player/physics';
import { blockDef } from '../world/blocks';
import { itemGeometry } from './droppedItems';

interface Bit {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

/** Little chips of a block that fly out when it breaks, bounce once, and fade. */
export class Particles {
  private readonly bits: Bit[] = [];
  private readonly geometries = new Map<number, THREE.BufferGeometry>();
  private readonly group = new THREE.Group();

  constructor(scene: THREE.Scene, private readonly material: THREE.Material) {
    scene.add(this.group);
  }

  burst(id: number, x: number, y: number, z: number, count = 10) {
    if (blockDef(id).render === 'none' || blockDef(id).render === 'liquid') return;
    let g = this.geometries.get(id);
    if (!g) this.geometries.set(id, (g = itemGeometry(id, 0.11)));
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(g, this.material);
      mesh.position.set(x + 0.2 + Math.random() * 0.6, y + 0.2 + Math.random() * 0.6, z + 0.2 + Math.random() * 0.6);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      const vel = new THREE.Vector3((mesh.position.x - x - 0.5) * 6, 2 + Math.random() * 3, (mesh.position.z - z - 0.5) * 6);
      this.group.add(mesh);
      this.bits.push({ mesh, vel, life: 0.5 + Math.random() * 0.5 });
    }
    // Keep it cheap: never more than a few hundred chips at once.
    while (this.bits.length > 300) this.group.remove(this.bits.shift()!.mesh);
  }

  update(dt: number, isSolid: SolidTest) {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.group.remove(b.mesh);
        this.bits.splice(i, 1);
        continue;
      }
      b.vel.y -= 22 * dt;
      const p = b.mesh.position;
      const nx = p.x + b.vel.x * dt, ny = p.y + b.vel.y * dt, nz = p.z + b.vel.z * dt;
      if (isSolid(Math.floor(nx), Math.floor(ny - 0.05), Math.floor(nz))) {
        b.vel.set(b.vel.x * 0.3, Math.abs(b.vel.y) * 0.25, b.vel.z * 0.3);
      } else p.set(nx, ny, nz);
      b.mesh.scale.setScalar(Math.min(1, b.life * 3));
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.bits.length = 0;
  }
}
