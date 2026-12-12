import * as THREE from 'three';
import { mulberry32 } from '../world/rng';

/**
 * Creature models, built from boxes with small painted pixel textures (no model files).
 * Each model faces +Z. Limbs hang from pivot groups so they can swing when walking.
 */
export type CreatureKind = 'mossback' | 'hare' | 'gloom' | 'wayfolk';

export interface Model {
  root: THREE.Group;
  /** Every material, so the creature can be darkened at night or flashed red when hurt. */
  materials: THREE.MeshBasicMaterial[];
  /** Materials that glow and ignore darkness (eyes). */
  glowing: THREE.MeshBasicMaterial[];
  legs: THREE.Object3D[];
  arms: THREE.Object3D[];
  head: THREE.Object3D;
  /** Ears or a tail: wobble a little. */
  extras: THREE.Object3D[];
}

type Painter = (ctx: CanvasRenderingContext2D, rand: () => number, w: number, h: number) => void;

let seedCounter = 1;
function texture(w: number, h: number, paint: Painter): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  paint(ctx, mulberry32(seedCounter++ * 977), w, h);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Speckled fill from a palette. */
function speckle(colours: string[]): Painter {
  return (ctx, rand, w, h) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        ctx.fillStyle = colours[Math.floor(rand() * colours.length)];
        ctx.fillRect(x, y, 1, 1);
      }
  };
}

/** A face: speckled skin plus eyes (and an optional mouth). */
function face(skin: string[], eye: string, opts: { pupil?: string; mouth?: string; hood?: string } = {}): Painter {
  return (ctx, rand, w, h) => {
    speckle(skin)(ctx, rand, w, h);
    if (opts.hood) { ctx.fillStyle = opts.hood; ctx.fillRect(0, 0, w, 2); ctx.fillRect(0, 0, 1, h); ctx.fillRect(w - 1, 0, 1, h); }
    ctx.fillStyle = eye;
    ctx.fillRect(1, 3, 2, 2);
    ctx.fillRect(w - 3, 3, 2, 2);
    if (opts.pupil) { ctx.fillStyle = opts.pupil; ctx.fillRect(2, 4, 1, 1); ctx.fillRect(w - 3, 4, 1, 1); }
    if (opts.mouth) { ctx.fillStyle = opts.mouth; ctx.fillRect(Math.floor(w / 2) - 1, 6, 2, 1); }
  };
}

/** Per-face shading baked into vertex colours: top bright, bottom dark. */
function shadedBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const n = g.attributes.normal;
  const colours = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i), nx = n.getX(i);
    const s = ny > 0.5 ? 1 : ny < -0.5 ? 0.5 : nx !== 0 ? 0.8 : 0.9;
    colours.set([s, s, s], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

class Builder {
  readonly materials: THREE.MeshBasicMaterial[] = [];
  readonly glowing: THREE.MeshBasicMaterial[] = [];

  mat(map: THREE.Texture, glow = false): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ map, vertexColors: !glow });
    (glow ? this.glowing : this.materials).push(m);
    return m;
  }

  /** A box; `front` (the +Z face) can have its own texture. */
  box(w: number, h: number, d: number, skin: THREE.Texture, front?: THREE.Texture, frontGlow = false): THREE.Mesh {
    const side = this.mat(skin);
    const mats = front ? [side, side, side, side, this.mat(front, frontGlow), side] : side;
    return new THREE.Mesh(shadedBox(w, h, d), mats);
  }

  /** A limb hanging from a pivot at its top. */
  limb(parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, skin: THREE.Texture): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const m = this.box(w, h, d, skin);
    m.position.y = -h / 2;
    pivot.add(m);
    parent.add(pivot);
    return pivot;
  }
}

function mossback(): Model {
  const b = new Builder();
  const root = new THREE.Group();
  const fur = texture(8, 8, speckle(['#6b4f36', '#7a5a3d', '#5e4530', '#86654a']));
  const moss = texture(8, 8, speckle(['#4f7a2a', '#5f8d33', '#3f6a22', '#6e9c3c', '#7a5a3d']));
  const body = new THREE.Group();
  body.position.y = 0.7;
  root.add(body);
  const torso = b.box(0.85, 0.62, 1.25, fur);
  body.add(torso);
  const back = b.box(0.9, 0.18, 1.1, moss);
  back.position.y = 0.36;
  body.add(back);
  const head = new THREE.Group();
  head.position.set(0, 0.12, 0.7);
  body.add(head);
  const headBox = b.box(0.5, 0.48, 0.45, fur, texture(8, 8, face(['#6b4f36', '#7a5a3d'], '#141414', { mouth: '#3a2818' })));
  headBox.position.z = 0.15;
  head.add(headBox);
  const horn = texture(2, 2, speckle(['#d8cfb8', '#c2b89c']));
  for (const sx of [-1, 1]) {
    const h = b.box(0.08, 0.18, 0.08, horn);
    h.position.set(sx * 0.2, 0.3, 0.12);
    head.add(h);
  }
  const legs = [[-0.28, 0.42], [0.28, 0.42], [-0.28, -0.42], [0.28, -0.42]].map(([x, z]) => b.limb(root, x, 0.45, z, 0.2, 0.45, 0.2, fur));
  const tail = b.limb(body, 0, 0.15, -0.63, 0.12, 0.3, 0.12, moss);
  tail.rotation.x = 0.5;
  return { root, materials: b.materials, glowing: b.glowing, legs, arms: [], head, extras: [tail] };
}

function hare(): Model {
  const b = new Builder();
  const root = new THREE.Group();
  const coat = texture(8, 8, speckle(['#b9925e', '#c9a46e', '#a8814f', '#3f2e1e']));
  const body = new THREE.Group();
  body.position.y = 0.3;
  root.add(body);
  body.add(b.box(0.36, 0.32, 0.5, coat));
  const head = new THREE.Group();
  head.position.set(0, 0.14, 0.28);
  body.add(head);
  const headBox = b.box(0.3, 0.28, 0.26, coat, texture(6, 8, face(['#c9a46e', '#b9925e'], '#1a1208', { pupil: '#ffffff' })));
  head.add(headBox);
  const ears = [-1, 1].map((sx) => {
    const e = b.limb(head, sx * 0.08, 0.12, -0.02, 0.07, 0.28, 0.05, coat);
    e.rotation.x = Math.PI;
    e.rotation.z = sx * 0.15;
    return e;
  });
  const legs = [[-0.12, 0.15], [0.12, 0.15], [-0.12, -0.18], [0.12, -0.18]].map(([x, z]) => b.limb(root, x, 0.18, z, 0.1, 0.18, 0.12, coat));
  return { root, materials: b.materials, glowing: b.glowing, legs, arms: [], head, extras: ears };
}

function gloom(): Model {
  const b = new Builder();
  const root = new THREE.Group();
  const shade = texture(8, 8, speckle(['#1b1d26', '#22252f', '#15161d', '#2b2e3a', '#191b22']));
  const eyes = texture(8, 8, (ctx, rand, w, h) => {
    ctx.clearRect(0, 0, w, h);
    speckle(['#1b1d26', '#15161d', '#22252f'])(ctx, rand, w, h);
    ctx.fillStyle = '#7ff7ff';
    ctx.fillRect(1, 3, 2, 1);
    ctx.fillRect(5, 3, 2, 1);
    ctx.fillStyle = '#d8ffff';
    ctx.fillRect(1, 3, 1, 1);
    ctx.fillRect(5, 3, 1, 1);
  });
  const body = new THREE.Group();
  body.position.y = 1.15;
  root.add(body);
  const torso = b.box(0.5, 0.85, 0.28, shade);
  torso.position.y = 0.3;
  body.add(torso);
  const head = new THREE.Group();
  head.position.set(0, 0.75, 0);
  body.add(head);
  const headBox = b.box(0.46, 0.46, 0.42, shade, eyes, true);
  headBox.position.y = 0.23;
  head.add(headBox);
  const arms = [-1, 1].map((sx) => b.limb(body, sx * 0.33, 0.66, 0, 0.14, 0.95, 0.14, shade));
  const legs = [-1, 1].map((sx) => b.limb(root, sx * 0.13, 1.15, 0, 0.16, 1.15, 0.16, shade));
  return { root, materials: b.materials, glowing: b.glowing, legs, arms, head, extras: [] };
}

/** Robe colours by trade. */
export const WAYFOLK_ROBES: Record<string, string[]> = {
  forager: ['#4f6b2e', '#5c7a36', '#45602a'],
  smith: ['#5a4a3e', '#6a5848', '#4e4036'],
  glazier: ['#2f5a7a', '#386a8e', '#2a4f6a'],
};

function wayfolk(trade: string): Model {
  const b = new Builder();
  const root = new THREE.Group();
  const robe = texture(8, 8, speckle(WAYFOLK_ROBES[trade] ?? WAYFOLK_ROBES.forager));
  const skin = ['#c99a74', '#d2a57f', '#be8f6a'];
  const scarf = texture(4, 4, speckle(['#c4553a', '#d0644a', '#b04a32']));
  const body = new THREE.Group();
  body.position.y = 0.75;
  root.add(body);
  const torso = b.box(0.5, 0.72, 0.3, robe);
  torso.position.y = 0.36;
  body.add(torso);
  const scarfBox = b.box(0.54, 0.12, 0.34, scarf);
  scarfBox.position.y = 0.68;
  body.add(scarfBox);
  const head = new THREE.Group();
  head.position.set(0, 0.74, 0);
  body.add(head);
  const hoodColour = (WAYFOLK_ROBES[trade] ?? WAYFOLK_ROBES.forager)[0];
  const headBox = b.box(0.46, 0.46, 0.44, robe, texture(8, 8, face(skin, '#2a1c12', { pupil: '#f2e8da', mouth: '#7a4a38', hood: hoodColour })));
  headBox.position.y = 0.23;
  head.add(headBox);
  const arms = [-1, 1].map((sx) => b.limb(body, sx * 0.32, 0.64, 0, 0.14, 0.62, 0.14, robe));
  const legs = [-1, 1].map((sx) => b.limb(root, sx * 0.12, 0.75, 0, 0.18, 0.75, 0.2, robe));
  return { root, materials: b.materials, glowing: b.glowing, legs, arms, head, extras: [] };
}

export function buildModel(kind: CreatureKind, trade = 'forager'): Model {
  switch (kind) {
    case 'mossback': return mossback();
    case 'hare': return hare();
    case 'gloom': return gloom();
    case 'wayfolk': return wayfolk(trade);
  }
}
