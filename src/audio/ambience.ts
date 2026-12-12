import type { AudioEngine } from './audioEngine';

/** Where the player is, as far as background sound is concerned. */
export interface Surroundings {
  /** 0..1: how open to the sky (1 = outdoors on the surface, 0 = deep underground). */
  outdoors: number;
  /** 0..1: how much bird life there is (forests and meadows). */
  birds: number;
  /** 0..1: wind strength (mountains, tundra, high up). */
  wind: number;
  underwater: boolean;
  /** 0..1: how much it is night (crickets and owls instead of birds). */
  night: number;
}

/**
 * Background soundscape: birdsong on the surface, wind on peaks and snowfields, and slow drips
 * echoing in caves. Layers fade smoothly as the player moves between places.
 */
export class Ambience {
  private readonly windGain: GainNode;
  private readonly windFilter: BiquadFilterNode;
  private readonly caveGain: GainNode;
  private readonly underwaterFilter: BiquadFilterNode;
  private nextBird = 0;
  private nextDrip = 0;
  private nextCricket = 0;
  private nextOwl = 0;
  private time = 0;

  constructor(private readonly audio: AudioEngine) {
    const ctx = audio.ctx;
    // Wind: endless noise through a slowly moving filter.
    const wind = ctx.createBufferSource();
    wind.buffer = audio.noiseBuffer();
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 400;
    this.windFilter.Q.value = 0.6;
    this.windGain = audio.gain(0, audio.ambient);
    wind.connect(this.windFilter).connect(this.windGain);
    wind.start();

    // Cave hum: a very low, quiet rumble.
    const hum = ctx.createBufferSource();
    hum.buffer = audio.noiseBuffer();
    hum.loop = true;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 120;
    this.caveGain = audio.gain(0, audio.ambient);
    hum.connect(humFilter).connect(this.caveGain);
    hum.start();

    // Everything sounds muffled underwater.
    this.underwaterFilter = ctx.createBiquadFilter();
    this.underwaterFilter.type = 'lowpass';
    this.underwaterFilter.frequency.value = 20000;
    audio.master.disconnect();
    audio.master.connect(this.underwaterFilter).connect(ctx.destination);
  }

  update(dt: number, s: Surroundings) {
    const a = this.audio;
    const t = a.now;
    this.time += dt;

    const windTarget = s.wind * s.outdoors * 0.35 * (0.7 + 0.3 * Math.sin(this.time * 0.37) * Math.sin(this.time * 0.13));
    this.windGain.gain.setTargetAtTime(windTarget, t, 0.8);
    this.windFilter.frequency.setTargetAtTime(300 + 500 * (0.5 + 0.5 * Math.sin(this.time * 0.21)), t, 1);
    this.caveGain.gain.setTargetAtTime((1 - s.outdoors) * 0.25, t, 1.5);
    this.underwaterFilter.frequency.setTargetAtTime(s.underwater ? 600 : 20000, t, 0.1);

    if (t >= this.nextCricket) {
      if (Math.random() < s.night * s.outdoors * Math.max(0.3, s.birds)) this.cricket();
      this.nextCricket = t + 0.4 + Math.random() * 1.6;
    }
    if (t >= this.nextOwl) {
      if (Math.random() < s.night * s.outdoors * s.birds * 0.5) this.owl();
      this.nextOwl = t + 12 + Math.random() * 25;
    }
    if (t >= this.nextBird) {
      if (Math.random() < s.birds * s.outdoors * (1 - s.night)) this.birdSong();
      this.nextBird = t + 2.5 + Math.random() * 7;
    }
    if (t >= this.nextDrip) {
      if (Math.random() < 1 - s.outdoors) this.drip();
      this.nextDrip = t + 2 + Math.random() * 8;
    }
  }

  /** A short phrase of chirps from a bird somewhere to the left or right. */
  private birdSong() {
    const a = this.audio;
    const pan = Math.random() * 1.6 - 0.8;
    const base = 2600 + Math.random() * 1800;
    const notes = 2 + Math.floor(Math.random() * 5);
    const style = Math.random();
    let at = a.now + 0.05;
    for (let i = 0; i < notes; i++) {
      const f = base * (style < 0.5 ? 1 + (i % 2) * 0.18 : 1 - i * 0.04);
      a.tone({ at, freq: f, freqEnd: f * (style < 0.5 ? 1.25 : 0.8), duration: 0.07 + Math.random() * 0.05, gain: 0.05, to: a.ambient, pan, reverbSend: 0.15 });
      at += 0.1 + Math.random() * 0.08;
    }
  }

  /** A cricket somewhere in the grass: a quick train of very high pulses. */
  private cricket() {
    const a = this.audio;
    const pan = Math.random() * 1.8 - 0.9;
    const f = 4200 + Math.random() * 900;
    const pulses = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < pulses; i++) {
      a.tone({ at: a.now + i * 0.045, freq: f, duration: 0.025, gain: 0.018, to: a.ambient, pan, type: 'sine' });
    }
  }

  /** A soft two-note hoot from far away. */
  private owl() {
    const a = this.audio;
    const pan = Math.random() * 1.6 - 0.8;
    a.tone({ freq: 400, freqEnd: 380, duration: 0.35, gain: 0.04, to: a.ambient, pan, reverbSend: 0.6 });
    a.tone({ at: a.now + 0.5, freq: 370, freqEnd: 330, duration: 0.6, gain: 0.035, to: a.ambient, pan, reverbSend: 0.6 });
  }

  /** A single water drop in a big echoing space. */
  private drip() {
    const a = this.audio;
    const f = 900 + Math.random() * 900;
    a.tone({ freq: f * 1.6, freqEnd: f, duration: 0.09, gain: 0.08, to: a.ambient, pan: Math.random() * 1.4 - 0.7, reverbSend: 1.2 });
  }
}
