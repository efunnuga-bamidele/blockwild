import { describe, expect, it } from 'vitest';
import { fallDamage, MAX_AIR, Vitals } from '../src/player/vitals';

const still = { moved: 0, sprinting: false, headUnderwater: false };
const run = (v: Vitals, seconds: number, ctx = still) => { for (let t = 0; t < seconds; t += 0.05) v.update(0.05, ctx); };

describe('vitals', () => {
  it('hurts only from falls higher than three blocks', () => {
    const speedFrom = (h: number) => Math.sqrt(2 * 28 * h);
    expect(fallDamage(speedFrom(3))).toBe(0);
    expect(fallDamage(speedFrom(5.2))).toBe(2);
    expect(fallDamage(speedFrom(23))).toBe(20);
  });

  it('drowns after ten seconds of no air, and recovers breath on the surface', () => {
    const v = new Vitals();
    run(v, MAX_AIR - 0.2, { ...still, headUnderwater: true });
    expect(v.health).toBe(20);
    run(v, 3.2, { ...still, headUnderwater: true });
    expect(v.health).toBeLessThan(20);
    run(v, 3);
    expect(v.air).toBe(MAX_AIR);
  });

  it('heals when fed and gets hungry from sprinting', () => {
    const v = new Vitals();
    v.damage(6, 'fall');
    run(v, 9);
    expect(v.health).toBe(16);
    const before = v.hunger;
    run(v, 30, { moved: 0.3, sprinting: true, headUnderwater: false });
    expect(v.hunger).toBeLessThan(before);
  });

  it('ignores a second hit straight after the first, and reports death once', () => {
    const v = new Vitals();
    let deaths = 0;
    v.onDeath = () => deaths++;
    expect(v.damage(4, 'creature')).toBe(true);
    expect(v.damage(4, 'creature')).toBe(false);
    v.damage(30, 'fall', true);
    v.damage(30, 'fall', true);
    expect(v.dead).toBe(true);
    expect(deaths).toBe(1);
  });

  it('stops starving at half a heart', () => {
    const v = new Vitals();
    v.hunger = 0; v.saturation = 0;
    run(v, 200);
    expect(v.health).toBe(1);
  });
});
