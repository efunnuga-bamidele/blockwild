import { BlockId } from '../world/blocks';
import type { AudioEngine } from './audioEngine';

/** What a block sounds like when walked on, dug or placed. */
export type Material = 'grass' | 'dirt' | 'stone' | 'sand' | 'gravel' | 'wood' | 'snow' | 'glass' | 'plant' | 'water';

const MATERIAL: Record<number, Material> = {
  [BlockId.Grass]: 'grass', [BlockId.Leaves]: 'plant', [BlockId.SpruceLeaves]: 'plant',
  [BlockId.TallGrass]: 'plant', [BlockId.FlowerRed]: 'plant', [BlockId.FlowerYellow]: 'plant', [BlockId.DeadBush]: 'plant',
  [BlockId.Cactus]: 'plant', [BlockId.Dirt]: 'dirt', [BlockId.Sand]: 'sand', [BlockId.Gravel]: 'gravel',
  [BlockId.Log]: 'wood', [BlockId.Snow]: 'snow', [BlockId.Ice]: 'glass', [BlockId.Water]: 'water',
  [BlockId.Planks]: 'wood', [BlockId.CraftingTable]: 'wood', [BlockId.Torch]: 'wood', [BlockId.Glass]: 'glass',
};

export function materialOf(id: number): Material {
  return MATERIAL[id] ?? 'stone';
}

/** Noise colour per material: filter type, centre frequency, length and loudness. */
interface Voice { type: BiquadFilterType; freq: number; q: number; dur: number; gain: number; grains: number; click?: number }
const VOICES: Record<Material, Voice> = {
  grass: { type: 'bandpass', freq: 2400, q: 0.6, dur: 0.11, gain: 0.5, grains: 2 },
  plant: { type: 'highpass', freq: 3200, q: 0.5, dur: 0.09, gain: 0.35, grains: 3 },
  dirt: { type: 'lowpass', freq: 900, q: 0.7, dur: 0.12, gain: 0.7, grains: 2 },
  sand: { type: 'highpass', freq: 2600, q: 0.4, dur: 0.16, gain: 0.3, grains: 1 },
  gravel: { type: 'bandpass', freq: 1500, q: 1.2, dur: 0.07, gain: 0.55, grains: 4 },
  stone: { type: 'bandpass', freq: 1900, q: 2.2, dur: 0.06, gain: 0.6, grains: 2, click: 900 },
  wood: { type: 'lowpass', freq: 700, q: 3, dur: 0.09, gain: 0.7, grains: 1, click: 240 },
  snow: { type: 'lowpass', freq: 1700, q: 0.5, dur: 0.14, gain: 0.45, grains: 3 },
  glass: { type: 'highpass', freq: 4200, q: 1, dur: 0.08, gain: 0.35, grains: 2, click: 2400 },
  water: { type: 'lowpass', freq: 1100, q: 0.5, dur: 0.2, gain: 0.4, grains: 2 },
};

/** Every sound effect in the game. All synthesised. */
export class Sounds {
  constructor(private readonly audio: AudioEngine) {}

  /** A material sound made of a few short grains, slightly randomised so no two are identical. */
  private crunch(m: Material, loud: number, length: number, spread: number) {
    const v = VOICES[m];
    const a = this.audio;
    const t = a.now;
    const pitch = 0.85 + Math.random() * 0.3;
    for (let i = 0; i < v.grains; i++) {
      a.noiseBurst({
        at: t + i * spread * (0.6 + Math.random() * 0.8),
        duration: v.dur * length * (0.7 + Math.random() * 0.6),
        gain: v.gain * loud * (i === 0 ? 1 : 0.6),
        type: v.type,
        freq: v.freq * pitch,
        q: v.q,
      });
    }
    if (v.click) a.tone({ freq: v.click * pitch, freqEnd: v.click * pitch * 0.6, duration: 0.05 * length, gain: 0.12 * loud, type: 'triangle' });
  }

  step(blockBelow: number, sprinting: boolean) {
    this.crunch(materialOf(blockBelow), sprinting ? 0.45 : 0.32, 1, 0.025);
  }

  land(blockBelow: number, speed: number) {
    this.crunch(materialOf(blockBelow), Math.min(1, 0.35 + speed / 25), 1.4, 0.03);
    if (speed > 14) this.audio.tone({ freq: 90, freqEnd: 45, duration: 0.18, gain: 0.35 }); // hard landing thud
  }

  breakBlock(id: number) {
    const m = materialOf(id);
    this.crunch(m, 1, 1.6, 0.04);
    // A second, quieter crumble as the pieces fall.
    setTimeout(() => this.crunch(m, 0.45, 1.2, 0.05), 70);
  }

  placeBlock(id: number) {
    const m = materialOf(id);
    this.crunch(m, 0.85, 1.1, 0.02);
    this.audio.tone({ freq: 140, freqEnd: 80, duration: 0.07, gain: 0.25 });
  }

  splash(strength: number) {
    const a = this.audio;
    a.noiseBurst({ duration: 0.5, gain: 0.5 * strength, type: 'lowpass', freq: 2500, freqEnd: 400, attack: 0.01, reverbSend: 0.2 });
    for (let i = 0; i < 4; i++) {
      const f = 500 + Math.random() * 700;
      a.tone({ at: a.now + 0.05 + Math.random() * 0.3, freq: f, freqEnd: f * 1.8, duration: 0.06, gain: 0.08 * strength });
    }
  }

  swimStroke() {
    this.audio.noiseBurst({ duration: 0.25, gain: 0.18, type: 'lowpass', freq: 900, freqEnd: 400, attack: 0.03 });
  }

  /** A soft pop when an item is picked up; pitch varies a little each time. */
  pickup() {
    const f = 700 + Math.random() * 500;
    this.audio.tone({ freq: f, freqEnd: f * 1.9, duration: 0.07, gain: 0.12, type: 'sine' });
  }

  /** A quick whoosh for throwing an item. */
  toss() {
    this.audio.noiseBurst({ duration: 0.16, gain: 0.18, type: 'bandpass', freq: 900, freqEnd: 2400, q: 1, attack: 0.03 });
  }

  /** One tap of the tool while digging. */
  dig(id: number) {
    this.crunch(materialOf(id), 0.4, 0.8, 0.02);
  }

  /** The player gets hurt: a dull thump and a short grunt-like tone. */
  hurt() {
    const a = this.audio;
    a.tone({ freq: 160, freqEnd: 70, duration: 0.18, gain: 0.4 });
    a.noiseBurst({ duration: 0.12, gain: 0.25, type: 'lowpass', freq: 700, attack: 0.005 });
    const f = 300 + Math.random() * 60;
    a.tone({ at: a.now + 0.02, freq: f, freqEnd: f * 0.7, duration: 0.16, gain: 0.12, type: 'sawtooth' });
  }

  /** Munching: a few soft crunches. */
  eat() {
    const a = this.audio;
    for (let i = 0; i < 3; i++) {
      a.noiseBurst({ at: a.now + i * 0.17, duration: 0.09, gain: 0.25, type: 'bandpass', freq: 1300 + Math.random() * 600, q: 1.2 });
    }
  }

  /** A tool wears out. */
  toolBreak() {
    const a = this.audio;
    a.tone({ freq: 1400, freqEnd: 500, duration: 0.25, gain: 0.2, type: 'square' });
    a.noiseBurst({ duration: 0.2, gain: 0.25, type: 'highpass', freq: 3000 });
  }

  /** A short, falling tone on death. */
  death() {
    this.audio.tone({ freq: 330, freqEnd: 110, duration: 1.2, gain: 0.3, type: 'triangle', reverbSend: 0.4 });
  }

  uiClick() {
    this.audio.tone({ freq: 1250, freqEnd: 900, duration: 0.05, gain: 0.18, type: 'triangle' });
  }

  select() {
    this.audio.tone({ freq: 1800, duration: 0.03, gain: 0.07, type: 'sine' });
  }
}
