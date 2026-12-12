/** Player preferences, kept in localStorage (separate from worlds). */
export interface Settings {
  /** Volumes, 0–100. */
  master: number;
  music: number;
  sfx: number;
  ambient: number;
  /** Chunks visible in each direction. */
  renderDistance: number;
  fov: number;
  /** Mouse sensitivity in percent (100 = default). */
  sensitivity: number;
}

export const DEFAULT_SETTINGS: Settings = { master: 85, music: 60, sfx: 80, ambient: 70, renderDistance: 8, fov: 72, sensitivity: 100 };

export const SETTING_RANGES: Record<keyof Settings, [number, number, number]> = {
  master: [0, 100, 1],
  music: [0, 100, 1],
  sfx: [0, 100, 1],
  ambient: [0, 100, 1],
  renderDistance: [4, 12, 1],
  fov: [60, 100, 1],
  sensitivity: [25, 250, 5],
};

const KEY = 'blockwild-settings';

/** Stored settings, with anything missing or out of range replaced by the default. */
export function loadSettings(storage: Pick<Storage, 'getItem'> = localStorage): Settings {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(storage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    raw = {};
  }
  const out = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = raw[k];
    const [min, max] = SETTING_RANGES[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max) out[k] = v;
  }
  return out;
}

export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(KEY, JSON.stringify(s));
}
