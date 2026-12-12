import * as THREE from 'three';
import type { InputState } from '../engine/input';
import { BlockId, blockDef } from '../world/blocks';
import type { World } from '../world/world';
import { bodyOverlapsCell } from './physics';
import type { Player } from './player';
import { raycastBlocks, type BlockHit } from './raycast';

const REACH = 5;
const REPEAT_DELAY = 0.22; // seconds between repeated breaks/places while a button is held
const CRACK_STAGES = 6;

/** Crack overlays, drawn once: thin dark lines spreading out from the middle. */
function crackTextures(): THREE.Texture[] {
  const out: THREE.Texture[] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const lines: [number, number, number, number][] = [];
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, len = 2 + rand() * 4;
    const r0 = (i / 26) * 7;
    const x = 8 + Math.cos(a) * r0, y = 8 + Math.sin(a) * r0;
    lines.push([x, y, x + Math.cos(a + 0.6) * len, y + Math.sin(a + 0.6) * len]);
  }
  for (let stage = 1; stage <= CRACK_STAGES; stage++) {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.lineWidth = 1;
    for (const [x0, y0, x1, y1] of lines.slice(0, Math.ceil((stage / CRACK_STAGES) * lines.length))) {
      ctx.beginPath();
      ctx.moveTo(Math.round(x0) + 0.5, Math.round(y0) + 0.5);
      ctx.lineTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5);
      ctx.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    out.push(t);
  }
  return out;
}

export interface BlockEditor {
  setBlock(x: number, y: number, z: number, id: number): boolean;
}

/** Aims at blocks, draws the outline on the targeted block, and breaks/places blocks. */
export class Interaction {
  target: BlockHit | null = null;
  onBreak: (id: number, x: number, y: number, z: number) => void = () => {};
  onPlace: (id: number) => void = () => {};
  /** Called on each dig stroke while breaking takes time (for the tapping sound). */
  onHit: (id: number) => void = () => {};
  /** Right-click on a block; return true if it did something (opened a table), so nothing is placed. */
  onUse: (id: number, x: number, y: number, z: number) => boolean = () => false;
  /** Seconds to break a block (0 = instant; Infinity = can't). */
  breakTime: (id: number) => number = () => 0;
  readonly outline: THREE.LineSegments;
  private readonly crack: THREE.Mesh;
  private readonly cracks = crackTextures();
  private progress = 0;
  private progressKey = '';
  private hitTimer = 0;
  private breakCooldown = 0;
  private placeCooldown = 0;
  private wasBreaking = false;
  private wasPlacing = false;
  private readonly dir = new THREE.Vector3();

  constructor(private readonly world: World, private readonly editor: BlockEditor, scene: THREE.Scene) {
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004));
    this.outline = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x101418, transparent: true, opacity: 0.55, depthTest: true }),
    );
    this.outline.visible = false;
    scene.add(this.outline);
    this.crack = new THREE.Mesh(
      new THREE.BoxGeometry(1.006, 1.006, 1.006),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    );
    this.crack.visible = false;
    scene.add(this.crack);
  }

  /** How far through breaking the targeted block (0–1). */
  get breakProgress(): number {
    return this.progress;
  }

  /** Remove the outline and crack marks from the scene. */
  dispose() {
    this.outline.removeFromParent();
    this.crack.removeFromParent();
  }

  /** Can the crosshair stop on this block? Air and water are passed through. */
  private targetable = (x: number, y: number, z: number): boolean => {
    const render = blockDef(this.world.getBlock(x, y, z)).render;
    return render === 'opaque' || render === 'cutout' || render === 'plant' || render === 'torch';
  };

  /** @param selectedBlock the block to place, or null if the player holds nothing placeable */
  update(dt: number, player: Player, input: InputState, selectedBlock: number | null) {
    const eye = player.eye();
    player.camera.updateMatrixWorld();
    player.camera.getWorldDirection(this.dir);
    this.target = raycastBlocks(eye.x, eye.y, eye.z, this.dir.x, this.dir.y, this.dir.z, REACH, this.targetable);

    this.outline.visible = !!this.target;
    if (this.target) this.outline.position.set(this.target.x + 0.5, this.target.y + 0.5, this.target.z + 0.5);

    this.breakCooldown -= dt;
    this.placeCooldown -= dt;
    this.updateBreaking(dt, input.breaking);
    if (input.placing && (!this.wasPlacing || this.placeCooldown <= 0)) {
      const t = this.target;
      const freshPress = !this.wasPlacing;
      if (t && freshPress && this.onUse(this.world.getBlock(t.x, t.y, t.z), t.x, t.y, t.z)) this.placeCooldown = REPEAT_DELAY;
      else if (selectedBlock !== null && this.placeAtTarget(player, selectedBlock)) this.placeCooldown = REPEAT_DELAY;
    }
    this.wasBreaking = input.breaking;
    this.wasPlacing = input.placing;
  }

  /**
   * Holding the button chips away at the block. Blocks that break instantly (Creative, plants)
   * repeat at a steady pace instead.
   */
  private updateBreaking(dt: number, held: boolean) {
    const t = this.target;
    const key = t ? `${t.x},${t.y},${t.z}` : '';
    if (!held || !t || key !== this.progressKey) {
      this.progress = 0;
      this.progressKey = key;
    }
    if (held && t) {
      const id = this.world.getBlock(t.x, t.y, t.z);
      const time = this.breakTime(id);
      if (time <= 0) {
        if ((!this.wasBreaking || this.breakCooldown <= 0) && this.breakTarget()) this.breakCooldown = REPEAT_DELAY;
      } else if (Number.isFinite(time) && this.breakCooldown <= 0) {
        this.progress += dt / time;
        this.hitTimer -= dt;
        if (this.hitTimer <= 0) { this.onHit(id); this.hitTimer = 0.25; }
        if (this.progress >= 1) {
          this.progress = 0;
          // A short pause before the next block starts, so you don't dig two by accident.
          if (this.breakTarget()) this.breakCooldown = 0.15;
        }
      }
    }
    const stage = Math.floor(this.progress * CRACK_STAGES);
    this.crack.visible = this.progress > 0 && !!t;
    if (this.crack.visible && t) {
      (this.crack.material as THREE.MeshBasicMaterial).map = this.cracks[Math.min(CRACK_STAGES - 1, stage)];
      (this.crack.material as THREE.MeshBasicMaterial).needsUpdate = true;
      this.crack.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
    }
  }

  /** The block id under the crosshair, if any. */
  targetedBlock(): number | null {
    return this.target ? this.world.getBlock(this.target.x, this.target.y, this.target.z) : null;
  }

  private breakTarget(): boolean {
    const t = this.target;
    const id = t ? this.world.getBlock(t.x, t.y, t.z) : BlockId.Air;
    if (!t || !Number.isFinite(blockDef(id).hardness)) return false;
    if (!this.editor.setBlock(t.x, t.y, t.z, BlockId.Air)) return false;
    this.onBreak(id, t.x, t.y, t.z);
    // Plants and cacti can't float: whatever stood on the broken block breaks too.
    for (let y = t.y + 1; ; y++) {
      const above = this.world.getBlock(t.x, y, t.z);
      if (blockDef(above).render !== 'plant' && blockDef(above).render !== 'torch' && above !== BlockId.Cactus) break;
      this.editor.setBlock(t.x, y, t.z, BlockId.Air);
      this.onBreak(above, t.x, y, t.z);
    }
    return true;
  }

  private placeAtTarget(player: Player, id: number): boolean {
    const t = this.target;
    if (!t) return false;
    // Placing on a plant replaces the plant, like placing into grass.
    const onPlant = blockDef(this.world.getBlock(t.x, t.y, t.z)).render === 'plant';
    // Torches and plants need solid ground below them.
    const needsGround = blockDef(id).render === 'plant' || blockDef(id).render === 'torch';
    const x = onPlant ? t.x : t.x + t.nx, y = onPlant ? t.y : t.y + t.ny, z = onPlant ? t.z : t.z + t.nz;
    const existing = blockDef(this.world.getBlock(x, y, z)).render;
    if (existing !== 'none' && existing !== 'liquid' && existing !== 'plant') return false;
    if (needsGround && blockDef(this.world.getBlock(x, y - 1, z)).render !== 'opaque') return false;
    const solid = blockDef(id).render === 'opaque' || blockDef(id).render === 'cutout';
    if (solid && bodyOverlapsCell(player.body, x, y, z)) return false;
    if (!this.editor.setBlock(x, y, z, id)) return false;
    this.onPlace(id);
    return true;
  }
}
