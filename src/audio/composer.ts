import { mulberry32 } from '../world/rng';

/**
 * Writes calm, sparse piano pieces from a seed: a slow chord progression in the left hand and a
 * wandering melody with plenty of rests in the right. Pure and deterministic, so it can be tested
 * and every seed always gives the same piece.
 */
export interface Note {
  /** Start, in seconds from the beginning of the piece. */
  time: number;
  /** MIDI note number (60 = middle C). */
  midi: number;
  /** How long the key is held, in seconds (the sound rings on a little after). */
  duration: number;
  /** 0..1 loudness. */
  velocity: number;
}

export interface Piece {
  title: string;
  tempo: number;
  notes: Note[];
  /** Total length in seconds, including the final ring-out. */
  length: number;
}

const SCALES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

/** Chord progressions as scale degrees (0 = the home chord). */
const PROGRESSIONS = [
  [0, 5, 3, 4], [0, 3, 5, 4], [0, 4, 5, 3], [5, 3, 0, 4], [0, 2, 3, 0], [3, 0, 4, 5], [0, 5, 1, 4],
];

const TITLE_A = ['Quiet', 'Morning', 'Distant', 'Soft', 'Hollow', 'Amber', 'Drifting', 'Still', 'Mossy', 'Lantern', 'Pale', 'Wandering', 'Low', 'Evening', 'Green'];
const TITLE_B = ['Meadow', 'Hills', 'Rain', 'Embers', 'Shore', 'Pines', 'Fields', 'Light', 'Stone', 'River', 'Clouds', 'Hearth', 'Valley', 'Snow', 'Path'];

export function composePiece(seed: number): Piece {
  const rand = mulberry32(seed);
  const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)];

  const scaleName = pick(Object.keys(SCALES));
  const scale = SCALES[scaleName];
  const root = 48 + Math.floor(rand() * 8); // C3..G3
  const tempo = 58 + Math.floor(rand() * 18); // slow: 58–75 beats per minute
  const beat = 60 / tempo;
  const progression = pick(PROGRESSIONS);
  const beatsPerChord = rand() < 0.5 ? 8 : 6;
  const cycles = 3 + Math.floor(rand() * 3); // how many times the progression repeats
  const title = `${pick(TITLE_A)} ${pick(TITLE_B)}`;

  /** MIDI note for a scale degree (can go past 7 into higher octaves). */
  const degree = (d: number, octave = 0) => {
    const oct = Math.floor(d / 7);
    return root + scale[((d % 7) + 7) % 7] + 12 * (oct + octave);
  };

  const notes: Note[] = [];
  // The first phrase of melody is remembered and sometimes repeated later, which makes it sound composed.
  const motif: { offset: number; step: number; len: number }[] = [];
  let melodyDegree = 7 + pick([0, 2, 4]);
  let t = 0;

  for (let cycle = 0; cycle < cycles; cycle++) {
    for (let c = 0; c < progression.length; c++) {
      const chord = progression[c];
      const chordStart = t;
      const last = cycle === cycles - 1 && c === progression.length - 1;

      // Left hand: a slow broken chord (root, fifth, tenth), sometimes with notes left out.
      const pattern = [0, 4, 9, 4];
      for (let b = 0; b < beatsPerChord; b += 2) {
        if (b > 0 && rand() < 0.25) continue;
        const interval = pattern[(b / 2) % pattern.length];
        notes.push({
          time: chordStart + b * beat + (rand() - 0.5) * 0.03,
          midi: degree(chord + interval, -1),
          duration: beat * 2.5,
          velocity: (b === 0 ? 0.42 : 0.3) * (0.85 + rand() * 0.3),
        });
      }

      // Right hand: melody, mostly stepwise, with rests. Quieter in the first cycle.
      const useMotif = cycle >= 2 && motif.length > 0 && rand() < 0.5;
      if (useMotif) {
        const shift = pick([0, 2, -2]);
        for (const m of motif) {
          if (m.offset >= beatsPerChord) break;
          notes.push({ time: chordStart + m.offset * beat, midi: degree(m.step + shift), duration: m.len * beat, velocity: 0.38 });
        }
      } else if (cycle > 0 || rand() < 0.4) {
        let b = rand() < 0.5 ? 0 : 1;
        while (b < beatsPerChord - 1) {
          const len = pick([1, 1, 2, 2, 3]);
          if (rand() < 0.3) { b += len; continue; } // rest
          melodyDegree += pick([-2, -1, -1, 1, 1, 2, 0]);
          // Stay in a comfortable range, and lean towards notes of the current chord on strong beats.
          melodyDegree = Math.max(5, Math.min(13, melodyDegree));
          if (b % 2 === 0 && rand() < 0.5) melodyDegree = chord + 7 + pick([0, 2, 4]);
          notes.push({
            time: chordStart + b * beat + (rand() - 0.5) * 0.04,
            midi: degree(melodyDegree),
            duration: len * beat,
            velocity: 0.33 + rand() * 0.15,
          });
          if (cycle === 1 && c === 0) motif.push({ offset: b, step: melodyDegree, len });
          b += len;
        }
      }
      t += beatsPerChord * beat;
      if (last) {
        // End on the home chord, held long.
        for (const d of [0, 4, 7, 9]) notes.push({ time: t, midi: degree(d, d === 0 ? -1 : 0), duration: beat * 6, velocity: 0.3 });
        t += beat * 6;
      }
    }
  }

  notes.sort((a, b) => a.time - b.time);
  for (const n of notes) n.time = Math.max(0, n.time);
  return { title, tempo, notes, length: t + 4 };
}

/** Frequency in hertz for a MIDI note. */
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}
