import type { CreatureKind } from '../entities/models';
import type { AudioEngine } from './audioEngine';

/** Where a sound comes from, as heard by the player: stereo position and loudness. */
export interface Place {
  pan: number;
  volume: number;
}

/** Vowel sounds as pairs of resonant frequencies (formants). */
const VOWELS: [number, number][] = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [660, 1720], [400, 2000], [500, 1000]];

/**
 * Voices for creatures, and the Wayfolk's made-up mumbling speech. Everything is synthesised:
 * a buzzing tone shaped by vowel filters gives a voice-like babble without any real words.
 */
export class Voices {
  constructor(private readonly audio: AudioEngine) {}

  /**
   * Babble for a line of speech. Each Wayfolk has their own pitch (from `seed`); the mood bends
   * the melody: up for questions and greetings, down for grumbles.
   */
  mumble(seed: number, syllables: number, at: Place, mood: 'happy' | 'neutral' | 'cross' = 'neutral') {
    const a = this.audio, ctx = a.ctx;
    const base = 150 + (seed % 7) * 18;
    let t = a.now + 0.02;
    let rand = seed * 9301 + 49297;
    const next = () => ((rand = (rand * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < syllables; i++) {
      const len = 0.08 + next() * 0.1;
      const contour = mood === 'happy' ? 1 + (i / syllables) * 0.35 : mood === 'cross' ? 1.15 - (i / syllables) * 0.3 : 0.95 + next() * 0.15;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(base * contour, t);
      osc.frequency.linearRampToValueAtTime(base * contour * (0.9 + next() * 0.2), t + len);
      const env = a.envelope(t, 0.02, len, 0.09 * at.volume);
      const [f1, f2] = VOWELS[Math.floor(next() * VOWELS.length)];
      for (const [f, gain] of [[f1, 1], [f2, 0.5]] as const) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = f;
        bp.Q.value = 6;
        const g = a.gain(gain);
        osc.connect(bp).connect(g).connect(env);
      }
      a.route(env, a.sfx, at.pan, 0.08);
      osc.start(t);
      osc.stop(t + len + 0.05);
      t += len + 0.03 + (next() < 0.2 ? 0.12 : 0);
    }
  }

  /** The sound a creature makes now and then. */
  call(kind: CreatureKind, at: Place, seed = 0) {
    const a = this.audio, v = at.volume;
    switch (kind) {
      case 'mossback':
        a.tone({ freq: 130, freqEnd: 95, duration: 0.6, gain: 0.22 * v, type: 'triangle', pan: at.pan });
        a.tone({ freq: 260, freqEnd: 190, duration: 0.5, gain: 0.05 * v, type: 'sawtooth', pan: at.pan });
        break;
      case 'hare':
        for (let i = 0; i < 2; i++) a.tone({ at: a.now + i * 0.09, freq: 1500, freqEnd: 2100, duration: 0.05, gain: 0.06 * v, pan: at.pan });
        break;
      case 'gloom':
        a.noiseBurst({ duration: 1.4, gain: 0.16 * v, type: 'bandpass', freq: 700, freqEnd: 260, q: 4, attack: 0.4, pan: at.pan, reverbSend: 0.5 });
        a.tone({ freq: 62, freqEnd: 48, duration: 1.2, gain: 0.2 * v, attack: 0.3, pan: at.pan });
        break;
      case 'wayfolk':
        this.mumble(seed, 2 + (seed % 3), at, 'neutral');
        break;
    }
  }

  hurt(kind: CreatureKind, at: Place, seed = 0) {
    const a = this.audio, v = at.volume;
    if (kind === 'wayfolk') return this.mumble(seed + 3, 3, at, 'cross');
    const f = kind === 'hare' ? 1800 : kind === 'gloom' ? 220 : 240;
    a.tone({ freq: f, freqEnd: f * 1.4, duration: 0.15, gain: 0.2 * v, type: kind === 'gloom' ? 'sawtooth' : 'triangle', pan: at.pan });
    a.noiseBurst({ duration: 0.1, gain: 0.2 * v, type: 'lowpass', freq: 900, pan: at.pan });
  }

  death(kind: CreatureKind, at: Place) {
    const a = this.audio, v = at.volume;
    const f = kind === 'hare' ? 1400 : kind === 'gloom' ? 180 : 200;
    a.tone({ freq: f, freqEnd: f * 0.4, duration: 0.6, gain: 0.22 * v, type: 'triangle', pan: at.pan, reverbSend: 0.2 });
    a.noiseBurst({ duration: 0.4, gain: 0.15 * v, type: 'lowpass', freq: 600, freqEnd: 150, pan: at.pan });
  }

  /** A soft chime when a trade goes through. */
  trade() {
    const a = this.audio;
    [880, 1109, 1319].forEach((f, i) => a.tone({ at: a.now + i * 0.06, freq: f, duration: 0.25, gain: 0.08, type: 'triangle' }));
  }
}
