import { Ambience, type Surroundings } from './ambience';
import { AudioEngine } from './audioEngine';
import { MusicPlayer } from './music';
import { Sounds } from './sounds';

/** Everything audible in the game, started together on the first click (browsers require a click). */
export class GameAudio {
  readonly sounds: Sounds;
  readonly music: MusicPlayer;
  readonly ambience: Ambience;

  private constructor(readonly engine: AudioEngine) {
    this.sounds = new Sounds(engine);
    this.music = new MusicPlayer(engine);
    this.ambience = new Ambience(engine);
  }

  static start(): GameAudio | null {
    const engine = AudioEngine.create();
    return engine ? new GameAudio(engine) : null;
  }

  update(dt: number, surroundings: Surroundings) {
    this.engine.resume();
    this.music.update();
    this.ambience.update(dt, surroundings);
  }
}
