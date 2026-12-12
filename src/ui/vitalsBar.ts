import { MAX_AIR, type Vitals } from '../player/vitals';

/**
 * Hearts (health), hunger icons and, underwater, air bubbles, drawn just above the hotbar.
 * Each icon is a tiny pixel sprite drawn once in full, half and empty versions.
 */
type Shape = string[];
const HEART: Shape = [
  '.##.##.',
  '#######',
  '#######',
  '.#####.',
  '..###..',
  '...#...',
];
const FOOD: Shape = [
  '...##..',
  '..####.',
  '.#####.',
  '.####..',
  '#.##...',
  '##.....',
];
const BUBBLE: Shape = [
  '.###.',
  '#..##',
  '#...#',
  '#...#',
  '.###.',
];

function sprite(shape: Shape, fill: string, light: string, fraction: number, empty = 'rgba(0,0,0,0.45)'): string {
  const scale = 3, w = shape[0].length, h = shape.length;
  const c = document.createElement('canvas');
  c.width = (w + 2) * scale;
  c.height = (h + 2) * scale;
  const ctx = c.getContext('2d')!;
  // Outline first, then the body: the left part filled, the rest dark.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (shape[y][x] !== '#') continue;
      ctx.fillStyle = '#16090b';
      ctx.fillRect(x * scale, y * scale, scale * 3, scale * 3);
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (shape[y][x] !== '#') continue;
      const filled = (x + 0.5) / w <= fraction;
      ctx.fillStyle = filled ? (y < 2 && x < 3 ? light : fill) : empty;
      ctx.fillRect((x + 1) * scale, (y + 1) * scale, scale, scale);
    }
  return c.toDataURL();
}

export class VitalsBar {
  private readonly root: HTMLDivElement;
  private readonly hearts: HTMLImageElement[] = [];
  private readonly food: HTMLImageElement[] = [];
  private readonly bubbles: HTMLImageElement[] = [];
  private readonly airRow: HTMLDivElement;
  private readonly icons = {
    heart: [sprite(HEART, '#d8263a', '#ff8a8a', 0), sprite(HEART, '#d8263a', '#ff8a8a', 0.5), sprite(HEART, '#d8263a', '#ff8a8a', 1)],
    food: [sprite(FOOD, '#b0662c', '#f0b070', 0), sprite(FOOD, '#b0662c', '#f0b070', 0.5), sprite(FOOD, '#b0662c', '#f0b070', 1)],
    bubble: sprite(BUBBLE, '#7cc8ff', '#e8f6ff', 1, 'rgba(0,0,0,0)'),
  };
  private lastKey = '';

  constructor(hud: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'vitals';
    const left = document.createElement('div');
    left.className = 'vitals-row';
    const right = document.createElement('div');
    right.className = 'vitals-row right';
    this.airRow = document.createElement('div');
    this.airRow.className = 'vitals-row right air';
    for (let i = 0; i < 10; i++) {
      this.hearts.push(img(left));
      this.food.push(img(right));
      this.bubbles.push(img(this.airRow));
    }
    const rightCol = document.createElement('div');
    rightCol.className = 'vitals-col';
    rightCol.append(this.airRow, right);
    this.root.append(left, rightCol);
    hud.prepend(this.root);
  }

  set visible(v: boolean) {
    this.root.style.visibility = v ? 'visible' : 'hidden';
  }

  update(v: Vitals, underwater: boolean) {
    const air = Math.ceil(v.air);
    const key = `${v.health}|${v.hunger}|${underwater ? air : -1}|${v.hurtCooldown > 0.3}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (let i = 0; i < 10; i++) {
      this.hearts[i].src = this.icons.heart[Math.max(0, Math.min(2, v.health - i * 2))];
      // Hunger fills from the right, like a mirror of the hearts.
      this.food[9 - i].src = this.icons.food[Math.max(0, Math.min(2, v.hunger - i * 2))];
      this.bubbles[9 - i].style.visibility = i < air ? 'visible' : 'hidden';
      this.bubbles[9 - i].src = this.icons.bubble;
    }
    this.airRow.style.display = underwater || v.air < MAX_AIR ? 'flex' : 'none';
    // Hearts shake when low on health.
    this.root.classList.toggle('low', v.health <= 4);
    this.root.classList.toggle('hurt', v.hurtCooldown > 0.3);
  }
}

function img(parent: HTMLElement): HTMLImageElement {
  const i = document.createElement('img');
  i.draggable = false;
  i.alt = '';
  parent.appendChild(i);
  return i;
}
