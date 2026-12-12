/**
 * One input layer for the whole game. Keyboard and mouse feed it now; touch controls will feed the
 * same fields in stage 8, so gameplay code never needs to know which device is in use.
 */
export interface InputState {
  /** -1..1: backwards/forwards. */
  forward: number;
  /** -1..1: left/right. */
  strafe: number;
  /** Jump / swim up / fly up is held. */
  jump: boolean;
  /** Sneak / fly down is held. */
  sneak: boolean;
  sprint: boolean;
  /** Break (primary action) is held. */
  breaking: boolean;
  /** Place / use (secondary action) is held. */
  placing: boolean;
}

export const IDLE_INPUT: InputState = {
  forward: 0, strafe: 0, jump: false, sneak: false, sprint: false, breaking: false, placing: false,
};

const DOUBLE_TAP_MS = 300;

export class Input {
  private readonly keys = new Set<string>();
  private readonly buttons = new Set<number>();
  private lookX = 0;
  private lookY = 0;
  private lastForwardTap = 0;
  private lastJumpTap = 0;
  private sprintLatched = false;
  private flyToggle = false;
  private pickRequested = false;
  private slotDelta = 0;
  private slotChoice: number | null = null;
  locked = false;
  /** Touch screen in use: there is no pointer lock, and on-screen controls feed this layer. */
  readonly touch = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
  /** Set by the touch controls each frame. */
  touchMove = { forward: 0, strafe: 0, sprint: false };
  touchJump = false;
  touchSneak = false;
  touchBreak = false;
  /** Holding to use the held item (eating) rather than break. */
  touchUse = false;
  /** Placing stays held until this time (a short tap gives a brief pulse). */
  touchPlaceUntil = 0;
  onLockChange: (locked: boolean) => void = () => {};
  onKey: (code: string) => void = () => {};

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'F3', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      const now = performance.now();
      if (e.code === 'KeyW') {
        if (now - this.lastForwardTap < DOUBLE_TAP_MS) this.sprintLatched = true;
        this.lastForwardTap = now;
      }
      if (e.code === 'Space') {
        if (now - this.lastJumpTap < DOUBLE_TAP_MS) {
          this.flyToggle = true;
          this.lastJumpTap = 0;
        } else this.lastJumpTap = now;
      }
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit) this.slotChoice = Number(digit[1]) - 1;
      this.keys.add(e.code);
      this.onKey(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyW') this.sprintLatched = false;
    });
    window.addEventListener('blur', () => this.release());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 1) {
        e.preventDefault();
        this.pickRequested = true;
      } else this.buttons.add(e.button);
    });
    document.addEventListener('mouseup', (e) => this.buttons.delete(e.button));
    document.addEventListener('contextmenu', (e) => { if (this.locked) e.preventDefault(); });
    document.addEventListener('wheel', (e) => { if (this.locked) this.slotDelta += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      if (this.touch) return;
      this.locked = document.pointerLockElement === this.target;
      if (!this.locked) this.release();
      this.onLockChange(this.locked);
    });
  }

  private release() {
    this.keys.clear();
    this.buttons.clear();
    this.sprintLatched = false;
    this.touchMove = { forward: 0, strafe: 0, sprint: false };
    this.touchJump = this.touchSneak = this.touchBreak = this.touchUse = false;
    this.touchPlaceUntil = 0;
  }

  requestLock() {
    if (this.touch) {
      if (this.locked) return;
      this.locked = true;
      this.onLockChange(true);
      return;
    }
    this.target.requestPointerLock();
  }

  /** Give the mouse back (or, on touch, leave play for a menu). */
  unlock() {
    if (this.touch) {
      if (!this.locked) return;
      this.locked = false;
      this.release();
      this.onLockChange(false);
      return;
    }
    document.exitPointerLock();
  }

  /** Touch controls: add look movement, request a fly toggle, choose a slot. */
  addLook(dx: number, dy: number) {
    this.lookX += dx;
    this.lookY += dy;
  }

  requestFlyToggle() {
    this.flyToggle = true;
  }

  chooseSlot(i: number) {
    this.slotChoice = i;
  }

  /** Mouse movement since the last call, in pixels. */
  consumeLook(): [number, number] {
    const out: [number, number] = [this.lookX, this.lookY];
    this.lookX = this.lookY = 0;
    return out;
  }

  /** True once after Space was double-tapped. */
  consumeFlyToggle(): boolean {
    const v = this.flyToggle;
    this.flyToggle = false;
    return v;
  }

  /** True once after the middle mouse button was pressed (pick the targeted block). */
  consumePick(): boolean {
    const v = this.pickRequested;
    this.pickRequested = false;
    return v;
  }

  /** Slot changes since the last call: an absolute choice (number keys) and/or scroll steps. */
  consumeSlot(): { choice: number | null; delta: number } {
    const out = { choice: this.slotChoice, delta: this.slotDelta };
    this.slotChoice = null;
    this.slotDelta = 0;
    return out;
  }

  state(): InputState {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    return {
      forward: clamp(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') + this.touchMove.forward),
      strafe: clamp(k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + this.touchMove.strafe),
      jump: this.keys.has('Space') || this.touchJump,
      sneak: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSneak,
      sprint: this.sprintLatched || this.touchMove.sprint,
      breaking: this.buttons.has(0) || this.touchBreak,
      placing: this.buttons.has(2) || this.touchUse || performance.now() < this.touchPlaceUntil,
    };
  }
}
