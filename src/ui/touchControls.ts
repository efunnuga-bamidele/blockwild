import type { Input } from '../engine/input';

const DEAD_ZONE = 0.18;
const SPRINT_AT = 0.92;
const HOLD_MS = 280;
const TAP_MOVE_PX = 12;
const LOOK_SCALE = 2.2;
const DOUBLE_TAP_MS = 300;

/**
 * On-screen controls for phones and tablets: a thumb stick on the left, look by dragging anywhere
 * else, tap to place or use, hold to break or attack, and buttons for jump, sneak, inventory,
 * dropping an item and pausing. They write into the same input layer as the keyboard.
 */
export class TouchControls {
  readonly root: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly base: HTMLElement;
  private stickId: number | null = null;
  private stickCentre = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private lookStart = { x: 0, y: 0, t: 0 };
  private lookMoved = false;
  private holdTimer = 0;
  private lastJump = 0;
  onInventory: () => void = () => {};
  onPause: () => void = () => {};
  onDrop: () => void = () => {};
  /** True when holding should use the held item (food) instead of breaking. */
  holdUses: () => boolean = () => false;

  constructor(parent: HTMLElement, private readonly input: Input) {
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.root.innerHTML = `
      <div class="touch-look"></div>
      <div class="touch-stick"><div class="touch-knob"></div></div>
      <button class="touch-btn jump" aria-label="Jump">▲</button>
      <button class="touch-btn sneak" aria-label="Sneak">▼</button>
      <button class="touch-btn small inv" aria-label="Inventory">▦</button>
      <button class="touch-btn small drop" aria-label="Drop item">⇣</button>
      <button class="touch-btn small pause" aria-label="Pause">❚❚</button>`;
    parent.appendChild(this.root);
    this.base = this.root.querySelector('.touch-stick')!;
    this.knob = this.root.querySelector('.touch-knob')!;
    const look = this.root.querySelector<HTMLElement>('.touch-look')!;

    // Thumb stick
    this.base.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.stickId = t.identifier;
      const r = this.base.getBoundingClientRect();
      this.stickCentre = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      this.moveStick(t.clientX, t.clientY);
    }, { passive: false });

    // Look area: drag to look, tap to place/use, hold to break/attack.
    look.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.lookId !== null) return;
      const t = e.changedTouches[0];
      this.lookId = t.identifier;
      this.lookLast = { x: t.clientX, y: t.clientY };
      this.lookStart = { x: t.clientX, y: t.clientY, t: performance.now() };
      this.lookMoved = false;
      this.holdTimer = window.setTimeout(() => {
        if (this.lookId === null || this.lookMoved) return;
        if (this.holdUses()) this.input.touchUse = true;
        else this.input.touchBreak = true;
      }, HOLD_MS);
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) this.moveStick(t.clientX, t.clientY);
        if (t.identifier === this.lookId) {
          this.input.addLook((t.clientX - this.lookLast.x) * LOOK_SCALE, (t.clientY - this.lookLast.y) * LOOK_SCALE);
          this.lookLast = { x: t.clientX, y: t.clientY };
          if (!this.lookMoved && Math.hypot(t.clientX - this.lookStart.x, t.clientY - this.lookStart.y) > TAP_MOVE_PX) {
            this.lookMoved = true;
            clearTimeout(this.holdTimer);
          }
        }
      }
    }, { passive: true });

    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) {
          this.stickId = null;
          this.input.touchMove = { forward: 0, strafe: 0, sprint: false };
          this.knob.style.transform = '';
        }
        if (t.identifier === this.lookId) {
          this.lookId = null;
          clearTimeout(this.holdTimer);
          const quick = performance.now() - this.lookStart.t < HOLD_MS;
          if (!this.input.touchBreak && !this.input.touchUse && !this.lookMoved && quick) this.input.touchPlaceUntil = performance.now() + 90;
          this.input.touchBreak = this.input.touchUse = false;
        }
      }
    };
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);

    this.hold('.jump', (down) => {
      this.input.touchJump = down;
      if (down) {
        const now = performance.now();
        if (now - this.lastJump < DOUBLE_TAP_MS) this.input.requestFlyToggle();
        this.lastJump = now;
      }
    });
    this.hold('.sneak', (down) => (this.input.touchSneak = down));
    this.tap('.inv', () => this.onInventory());
    this.tap('.pause', () => this.onPause());
    this.tap('.drop', () => this.onDrop());
  }

  show(on: boolean) {
    this.root.classList.toggle('show', on);
  }

  private moveStick(x: number, y: number) {
    const radius = this.base.offsetWidth / 2;
    let dx = (x - this.stickCentre.x) / radius, dy = (y - this.stickCentre.y) / radius;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    this.knob.style.transform = `translate(${dx * radius * 0.6}px, ${dy * radius * 0.6}px)`;
    const mag = Math.min(1, len);
    this.input.touchMove = mag < DEAD_ZONE
      ? { forward: 0, strafe: 0, sprint: false }
      : { forward: -dy, strafe: dx, sprint: -dy > SPRINT_AT && Math.abs(dx) < 0.4 };
  }

  private hold(sel: string, f: (down: boolean) => void) {
    const el = this.root.querySelector<HTMLElement>(sel)!;
    el.addEventListener('touchstart', (e) => { e.preventDefault(); el.classList.add('down'); f(true); }, { passive: false });
    const up = (e: TouchEvent) => { e.preventDefault(); el.classList.remove('down'); f(false); };
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
  }

  private tap(sel: string, f: () => void) {
    const el = this.root.querySelector<HTMLElement>(sel)!;
    el.addEventListener('touchstart', (e) => { e.preventDefault(); el.classList.add('down'); }, { passive: false });
    el.addEventListener('touchend', (e) => { e.preventDefault(); el.classList.remove('down'); f(); });
  }
}
