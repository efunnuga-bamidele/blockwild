/**
 * The game's sound system, built on the Web Audio API. Everything is synthesised in code: no
 * sound files, so nothing to download and nothing borrowed from other games.
 *
 * Signal flow:  music ─┐
 *               sfx ───┼─► master ─► speakers
 *               ambient┘      ▲
 *               (each bus also sends some signal to a shared reverb ──┘)
 */
export class AudioEngine {
  readonly ctx: BaseAudioContext;
  readonly master: GainNode;
  readonly music: GainNode;
  readonly sfx: GainNode;
  readonly ambient: GainNode;
  /** Send to this for a sense of space (caves, music). */
  readonly reverb: GainNode;
  private noise: AudioBuffer | null = null;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.master = this.gain(0.85);
    this.master.connect(ctx.destination);
    this.music = this.gain(0.5, this.master);
    this.sfx = this.gain(0.75, this.master);
    this.ambient = this.gain(0.55, this.master);

    const convolver = ctx.createConvolver();
    convolver.buffer = this.impulse(2.8, 2.6);
    this.reverb = this.gain(0.9);
    this.reverb.connect(convolver);
    convolver.connect(this.master);
  }

  /** Create the engine on a real audio output. Must be called from a click or key press. */
  static create(): AudioEngine | null {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return Ctor ? new AudioEngine(new Ctor({ latencyHint: 'interactive' })) : null;
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  resume() {
    if (this.ctx instanceof AudioContext && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  gain(value: number, to?: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  }

  /** Two seconds of white noise, shared by every noisy sound. */
  noiseBuffer(): AudioBuffer {
    if (!this.noise) {
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
      }
    }
    return this.noise;
  }

  /** A burst of filtered noise: the base of footsteps, digging and splashes. */
  noiseBurst(opts: {
    at?: number; duration: number; gain: number; type: BiquadFilterType; freq: number; q?: number;
    freqEnd?: number; attack?: number; to?: AudioNode; pan?: number; reverbSend?: number;
  }) {
    const t = opts.at ?? this.now;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.setValueAtTime(opts.freq, t);
    if (opts.freqEnd) filter.frequency.exponentialRampToValueAtTime(opts.freqEnd, t + opts.duration);
    filter.Q.value = opts.q ?? 0.8;
    const env = this.envelope(t, opts.attack ?? 0.004, opts.duration, opts.gain);
    src.connect(filter).connect(env);
    this.route(env, opts.to ?? this.sfx, opts.pan, opts.reverbSend);
    src.start(t, Math.random() * 1.5);
    src.stop(t + opts.duration + 0.05);
  }

  /** A short pitched tone with an optional pitch slide. */
  tone(opts: {
    at?: number; freq: number; freqEnd?: number; duration: number; gain: number; type?: OscillatorType;
    attack?: number; to?: AudioNode; pan?: number; reverbSend?: number;
  }) {
    const t = opts.at ?? this.now;
    const osc = this.ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(opts.freq, t);
    if (opts.freqEnd) osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, t + opts.duration);
    const env = this.envelope(t, opts.attack ?? 0.005, opts.duration, opts.gain);
    osc.connect(env);
    this.route(env, opts.to ?? this.sfx, opts.pan, opts.reverbSend);
    osc.start(t);
    osc.stop(t + opts.duration + 0.05);
  }

  /** Quick rise, then an exponential fade to silence over `duration`. */
  envelope(t: number, attack: number, duration: number, peak: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(duration, attack + 0.01));
    return g;
  }

  /** Connect a sound to a bus, with optional stereo position (-1 left … 1 right) and reverb. */
  route(node: AudioNode, bus: AudioNode, pan = 0, reverbSend = 0) {
    let out: AudioNode = node;
    if (pan !== 0 && 'createStereoPanner' in this.ctx) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p);
      out = p;
    }
    out.connect(bus);
    if (reverbSend > 0) out.connect(this.gain(reverbSend, this.reverb));
  }

  /** A decaying noise tail, used as the reverb's "room". */
  private impulse(seconds: number, decay: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }
}
