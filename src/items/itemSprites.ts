import * as THREE from 'three';
import { itemIcon } from './icons';

/**
 * Flat, double-sided materials showing an item's icon, for items that aren't blocks (tools,
 * coal, food) when they lie on the ground or sit in the player's hand.
 */
const cache = new Map<number, THREE.MeshBasicMaterial>();

export function spriteMaterial(id: number): THREE.MeshBasicMaterial {
  let m = cache.get(id);
  if (m) return m;
  const img = new Image();
  const tex = new THREE.Texture(img);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  img.onload = () => (tex.needsUpdate = true);
  img.src = itemIcon(id);
  m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.5, transparent: false });
  cache.set(id, m);
  return m;
}

/** Darken every sprite for night time (brightness is linear, 0–1). */
export function setSpriteBrightness(b: number) {
  for (const m of cache.values()) m.color.setScalar(b);
}
