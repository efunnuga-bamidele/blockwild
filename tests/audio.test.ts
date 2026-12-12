import { describe, expect, it } from 'vitest';
import { composePiece, midiToHz } from '../src/audio/composer';
import { materialOf } from '../src/audio/sounds';
import { BLOCKS, BlockId } from '../src/world/blocks';

describe('music composer', () => {
  it('writes the same piece for the same seed, and different pieces for different seeds', () => {
    expect(composePiece(7)).toEqual(composePiece(7));
    expect(composePiece(7).notes).not.toEqual(composePiece(8).notes);
  });

  it('writes calm pieces: slow tempo, a sensible length, notes in a piano range', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const p = composePiece(seed);
      expect(p.tempo).toBeGreaterThanOrEqual(55);
      expect(p.tempo).toBeLessThanOrEqual(80);
      expect(p.length).toBeGreaterThan(40);
      expect(p.length).toBeLessThan(260);
      expect(p.notes.length).toBeGreaterThan(20);
      for (const n of p.notes) {
        expect(n.midi).toBeGreaterThanOrEqual(30);
        expect(n.midi).toBeLessThanOrEqual(90);
        expect(n.velocity).toBeGreaterThan(0);
        expect(n.velocity).toBeLessThanOrEqual(1);
        expect(n.time).toBeGreaterThanOrEqual(0);
        expect(n.time + n.duration).toBeLessThanOrEqual(p.length);
      }
      expect(p.title).toMatch(/^\w+ \w+$/);
    }
  });

  it('keeps every note in the piece’s key (at most 7 pitch classes)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const classes = new Set(composePiece(seed).notes.map((n) => n.midi % 12));
      expect(classes.size).toBeLessThanOrEqual(7);
    }
  });

  it('leaves space: the melody has rests, not a wall of notes', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const p = composePiece(seed);
      const beat = 60 / p.tempo;
      // Average less than 1.5 notes per beat across both hands.
      expect(p.notes.length / (p.length / beat)).toBeLessThan(1.5);
    }
  });

  it('converts MIDI notes to the right frequencies', () => {
    expect(midiToHz(69)).toBeCloseTo(440);
    expect(midiToHz(60)).toBeCloseTo(261.63, 1);
    expect(midiToHz(81)).toBeCloseTo(880);
  });
});

describe('block sounds', () => {
  it('gives every block a material sound', () => {
    for (const b of BLOCKS) expect(materialOf(b.id)).toBeTruthy();
    expect(materialOf(BlockId.Grass)).toBe('grass');
    expect(materialOf(BlockId.Log)).toBe('wood');
    expect(materialOf(BlockId.IronOre)).toBe('stone');
    expect(materialOf(BlockId.TallGrass)).toBe('plant');
    expect(materialOf(BlockId.Sand)).toBe('sand');
  });
});
