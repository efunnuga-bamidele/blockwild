import * as THREE from 'three';
import { itemGeometry } from '../entities/droppedItems';
import { isBlock } from '../items/items';
import { spriteMaterial } from '../items/itemSprites';

/**
 * The item in the player's hand, drawn in its own little scene on top of the world so it never
 * pokes into walls. It sways while walking and swings when digging, placing or attacking.
 */
export class HeldItem {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
  private readonly holder = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private shownId = -1;
  private swing = 0;
  private bob = 0;
  private readonly blockGeometries = new Map<number, THREE.BufferGeometry>();
  private readonly spriteGeometry = new THREE.PlaneGeometry(0.44, 0.44);

  constructor(private readonly blockMaterial: THREE.Material) {
    this.scene.add(this.holder);
  }

  /** Start a swing (break, place, hit). */
  swingNow() {
    this.swing = 1;
  }

  update(dt: number, id: number | null, walkSpeed: number, aspect: number) {
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    const want = id ?? -1;
    if (want !== this.shownId) {
      this.shownId = want;
      if (this.mesh) this.holder.remove(this.mesh);
      this.mesh = null;
      if (id !== null) {
        if (isBlock(id)) {
          let g = this.blockGeometries.get(id);
          if (!g) this.blockGeometries.set(id, (g = itemGeometry(id, 0.34)));
          this.mesh = new THREE.Mesh(g, this.blockMaterial);
          this.mesh.rotation.set(0.15, Math.PI / 4, 0);
        } else {
          this.mesh = new THREE.Mesh(this.spriteGeometry, spriteMaterial(id));
          this.mesh.rotation.set(0, -Math.PI / 2.6, 0.25);
        }
        this.holder.add(this.mesh);
        this.swing = 0.6; // a little raise when switching items
      }
    }
    this.swing = Math.max(0, this.swing - dt * 4);
    this.bob += dt * walkSpeed * 2.2;
    const s = Math.sin(this.swing * Math.PI);
    const bx = Math.cos(this.bob) * 0.02 * Math.min(1, walkSpeed / 4);
    const by = Math.abs(Math.sin(this.bob)) * 0.025 * Math.min(1, walkSpeed / 4);
    this.holder.position.set(0.52 + bx - s * 0.18, -0.42 + by + s * 0.1, -0.9 - s * 0.15);
    this.holder.rotation.set(-s * 0.9, s * 0.3, 0);
  }
}
