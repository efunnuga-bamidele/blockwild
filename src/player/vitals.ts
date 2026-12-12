/**
 * Health, hunger and breath (Survival only). Units: health and hunger run 0–20 (two per heart /
 * per hunger icon); breath runs 0–10 seconds.
 *
 * Hunger drops as you use energy (walking, sprinting, jumping, healing). While well fed you heal
 * slowly; with an empty stomach you lose health. Under water you lose breath, then health.
 */
export const MAX_HEALTH = 20;
export const MAX_HUNGER = 20;
export const MAX_AIR = 10;

export type DamageCause = 'fall' | 'drown' | 'starve' | 'creature' | 'cactus' | 'void';

export interface VitalsContext {
  /** Horizontal distance moved this step, in blocks. */
  moved: number;
  sprinting: boolean;
  headUnderwater: boolean;
}

export class Vitals {
  health = MAX_HEALTH;
  hunger = MAX_HUNGER;
  /** Extra fullness used up before hunger itself drops. */
  saturation = 5;
  air = MAX_AIR;
  /** Energy used; every 4 points costs one point of saturation or hunger. */
  exhaustion = 0;
  /** Seconds of invulnerability after being hurt, so one hit doesn't land many times. */
  hurtCooldown = 0;
  onDamage: (amount: number, cause: DamageCause) => void = () => {};
  onDeath: (cause: DamageCause) => void = () => {};
  private regenTimer = 0;
  private starveTimer = 0;
  private drownTimer = 0;

  get dead(): boolean {
    return this.health <= 0;
  }

  reset() {
    this.health = MAX_HEALTH;
    this.hunger = MAX_HUNGER;
    this.saturation = 5;
    this.air = MAX_AIR;
    this.exhaustion = 0;
    this.hurtCooldown = 0;
  }

  update(dt: number, ctx: VitalsContext) {
    if (this.dead) return;
    this.hurtCooldown = Math.max(0, this.hurtCooldown - dt);
    this.exhaust(ctx.moved * (ctx.sprinting ? 0.1 : 0.01));

    // Breath.
    if (ctx.headUnderwater) {
      this.air = Math.max(0, this.air - dt);
      if (this.air === 0) {
        this.drownTimer += dt;
        if (this.drownTimer >= 1) { this.drownTimer = 0; this.damage(2, 'drown', true); }
      }
    } else {
      this.air = Math.min(MAX_AIR, this.air + dt * 4);
      this.drownTimer = 0;
    }

    // Healing when well fed; starving when empty.
    if (this.hunger >= 18 && this.health < MAX_HEALTH) {
      this.regenTimer += dt;
      if (this.regenTimer >= 4) {
        this.regenTimer = 0;
        this.health = Math.min(MAX_HEALTH, this.health + 1);
        this.exhaust(3);
      }
    } else this.regenTimer = 0;
    if (this.hunger <= 0) {
      this.starveTimer += dt;
      // Starving takes you down to half a heart, but doesn't finish you off.
      if (this.starveTimer >= 4) { this.starveTimer = 0; if (this.health > 1) this.damage(1, 'starve', true); }
    } else this.starveTimer = 0;
  }

  exhaust(amount: number) {
    this.exhaustion += amount;
    while (this.exhaustion >= 4) {
      this.exhaustion -= 4;
      if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1);
      else this.hunger = Math.max(0, this.hunger - 1);
    }
  }

  /** Returns whether the damage landed (it doesn't during the short cooldown after a hit). */
  damage(amount: number, cause: DamageCause, ignoreCooldown = false): boolean {
    if (this.dead || amount <= 0) return false;
    if (!ignoreCooldown && this.hurtCooldown > 0) return false;
    this.hurtCooldown = 0.5;
    this.health = Math.max(0, this.health - amount);
    this.exhaust(0.1);
    this.onDamage(amount, cause);
    if (this.dead) this.onDeath(cause);
    return true;
  }

  canEat(): boolean {
    return this.hunger < MAX_HUNGER;
  }

  eat(hunger: number, saturation: number) {
    this.hunger = Math.min(MAX_HUNGER, this.hunger + hunger);
    this.saturation = Math.min(this.hunger, this.saturation + saturation);
  }
}

/** Damage from a fall, from the speed on landing (blocks per second, gravity 28). */
export function fallDamage(fallSpeed: number): number {
  const distance = (fallSpeed * fallSpeed) / (2 * 28);
  return Math.max(0, Math.floor(distance - 3));
}
