import type { AudioEngine } from './audioEngine';
import { composePiece, midiToHz, type Note, type Piece } from './composer';

const LOOKAHEAD = 1.5; // seconds of notes scheduled ahead of time
const FIRST_DELAY: [number, number] = [8, 25];
const GAP: [number, number] = [90, 240]; // silence between pieces, like a quiet world that sometimes sings

/**
 * Plays generated piano pieces now and then, with long silences between them.
 * Each piece is new: it is composed from a fresh seed when it starts.
 */
export class MusicPlayer {
  enabled = true;
  onPieceStart: (title: string) => void = () => {};
  private piece: Piece | null = null;
  private start = 0;
  private next = 0;
  private nextPieceAt: number;
  private readonly bus: GainNode;

  constructor(private readonly audio: AudioEngine, private readonly rand: () => number = Math.random) {
    this.bus = audio.gain(1, audio.music);
    this.nextPieceAt = audio.now + this.between(FIRST_DELAY);
  }

  get playing(): string | null {
    return this.piece?.title ?? null;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    const t = this.audio.now;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(on ? 1 : 0, t + 1.5);
    if (on && !this.piece) this.nextPieceAt = t + 3;
  }

  /** Call regularly (every frame is fine). */
  update() {
    const now = this.audio.now;
    if (!this.piece) {
      if (!this.enabled || now < this.nextPieceAt) return;
      this.piece = composePiece(Math.floor(this.rand() * 2 ** 31));
      this.start = now + 0.2;
      this.next = 0;
      this.onPieceStart(this.piece.title);
    }
    const p = this.piece;
    while (this.next < p.notes.length && this.start + p.notes[this.next].time < now + LOOKAHEAD) {
      this.playNote(p.notes[this.next], this.start + p.notes[this.next].time);
      this.next++;
    }
    if (now > this.start + p.length) {
      this.piece = null;
      this.nextPieceAt = now + this.between(GAP);
    }
  }

  /** A soft piano-like voice: a few harmonics that fade at different speeds, through a gentle filter. */
  private playNote(n: Note, at: number) {
    const ctx = this.audio.ctx;
    const f = midiToHz(n.midi);
    const ring = n.duration + 1.8;
    const out = ctx.createBiquadFilter();
    out.type = 'lowpass';
    out.frequency.setValueAtTime(1200 + n.velocity * 3000, at);
    out.frequency.exponentialRampToValueAtTime(500 + n.velocity * 600, at + ring);
    const harmonics: [number, number, number][] = [[1, 1, 1], [2, 0.35, 0.6], [3, 0.12, 0.35], [4, 0.05, 0.25]];
    for (const [mult, level, decayScale] of harmonics) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f * mult * (1 + (Math.random() - 0.5) * 0.0015);
      const env = this.audio.envelope(at, 0.006, ring * decayScale, n.velocity * level * 0.45);
      osc.connect(env).connect(out);
      osc.start(at);
      osc.stop(at + ring + 0.1);
    }
    this.audio.route(out, this.bus, (n.midi - 60) / 40, 0.55);
  }

  private between([lo, hi]: [number, number]): number {
    return lo + this.rand() * (hi - lo);
  }
}
