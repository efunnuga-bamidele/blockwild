import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../src/save/settings';
import { World } from '../src/world/world';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('settings', () => {
  it('round-trips, and falls back to defaults for missing, broken or out-of-range values', () => {
    const store = memory();
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    saveSettings({ ...DEFAULT_SETTINGS, music: 20, fov: 90 }, store);
    expect(loadSettings(store)).toMatchObject({ music: 20, fov: 90 });
    store.setItem('blockwild-settings', JSON.stringify({ music: 500, fov: 'wide', sfx: 10 }));
    expect(loadSettings(store)).toEqual({ ...DEFAULT_SETTINGS, sfx: 10 });
    store.setItem('blockwild-settings', '{not json');
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('world saving', () => {
  it('tracks changed chunks until they are saved, and restores saved chunks over generated ones', () => {
    const w = new World(7);
    w.ensureChunk(0, 0);
    w.setBlock(3, 70, 3, 3);
    expect(w.takeDirty().map(([k]) => k)).toEqual(['0,0']);
    expect(w.takeDirty()).toEqual([]);

    const saved = w.getChunk(0, 0)!.blocks.slice();
    const w2 = new World(7);
    w2.restore(new Map([['0,0', saved]]));
    expect(w2.takeSaved(0, 0)).toBe(saved);
    expect(w2.takeSaved(0, 0)).toBeUndefined();
  });
});
