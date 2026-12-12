import { itemIcon } from '../items/icons';
import type { ItemStack } from '../items/inventory';

/** Build an empty inventory slot element. */
export function createSlot(extraClass = ''): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `slot ${extraClass}`.trim();
  const img = document.createElement('img');
  img.draggable = false;
  img.alt = '';
  const count = document.createElement('span');
  count.className = 'slot-count';
  el.append(img, count);
  return el;
}

/** Show a stack (or nothing) in a slot element. */
export function renderSlot(el: HTMLElement, stack: ItemStack | null) {
  const img = el.querySelector('img')!;
  const count = el.querySelector('.slot-count')!;
  if (!stack) {
    img.style.visibility = 'hidden';
    count.textContent = '';
    return;
  }
  const src = itemIcon(stack.id);
  if (img.getAttribute('src') !== src) img.src = src;
  img.style.visibility = 'visible';
  count.textContent = stack.count > 1 ? String(stack.count) : '';
}
