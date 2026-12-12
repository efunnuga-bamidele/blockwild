/**
 * Time of day. `t` runs 0..1 over one full day:
 * 0 = sunrise, 0.25 = noon, 0.5 = sunset, 0.75 = midnight.
 */
export const DAY_LENGTH_SECONDS = 20 * 60;
export const START_TIME = 0.04; // early morning

type V3 = [number, number, number];
export const NIGHT_LIGHT = 0.1;
type RGB = [number, number, number];

/** Direction towards the sun: rises in the east (+X), sets in the west, tilted a little south. */
export function sunDirection(t: number): V3 {
  const a = t * Math.PI * 2;
  const x = Math.cos(a), y = Math.sin(a), z = -0.3;
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
}

const smooth = (a: number, b: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** How much sunlight reaches the world: 1 at day, a dim 0.1 (moonlight) at night. */
export function daylight(t: number): number {
  const sunHeight = sunDirection(t)[1];
  return NIGHT_LIGHT + (1 - NIGHT_LIGHT) * smooth(-0.18, 0.2, sunHeight);
}

/** 0..1: how strongly the sky glows orange (sun near the horizon). */
export function sunsetAmount(t: number): number {
  const sunHeight = sunDirection(t)[1];
  return Math.max(0, 1 - Math.abs(sunHeight + 0.02) / 0.28);
}

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const DAY_ZENITH = hex('#3f86e0'), DAY_HORIZON = hex('#b9daf5');
const NIGHT_ZENITH = hex('#060a1a'), NIGHT_HORIZON = hex('#141c33');
const SUNSET_HORIZON = hex('#f09a5a'), SUNSET_ZENITH = hex('#4a5a9a');

/** Sky colours (sRGB 0..1) for the top of the sky and the horizon. The horizon is also the fog colour. */
export function skyColours(t: number): { zenith: RGB; horizon: RGB } {
  const d = smooth(NIGHT_LIGHT, 1, daylight(t));
  const s = sunsetAmount(t);
  let zenith = mix(NIGHT_ZENITH, DAY_ZENITH, d);
  let horizon = mix(NIGHT_HORIZON, DAY_HORIZON, d);
  zenith = mix(zenith, SUNSET_ZENITH, s * 0.4);
  horizon = mix(horizon, SUNSET_HORIZON, s * 0.55);
  return { zenith, horizon };
}

/** A clock label for the debug screen, e.g. "06:00". */
export function clockLabel(t: number): string {
  const hours = (6 + t * 24) % 24;
  const h = Math.floor(hours), m = Math.floor((hours - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function isNight(t: number): boolean {
  return sunDirection(t)[1] < -0.05;
}
