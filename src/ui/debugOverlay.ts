import { CHUNK_SIZE } from '../world/chunk';

export interface DebugInfo {
  seed: string;
  position: { x: number; y: number; z: number };
  chunksLoaded: number;
  chunksVisible: number;
  drawCalls: number;
  triangles: number;
  /** More lines to show (player state, target block…). */
  extra?: string[];
}

/** F3 overlay: frames per second, position and world stats. */
export class DebugOverlay {
  private frames = 0;
  private elapsed = 0;
  private fps = 0;

  constructor(private readonly el: HTMLPreElement) {}

  toggle() {
    this.el.hidden = !this.el.hidden;
  }

  update(dt: number, info: DebugInfo) {
    this.frames++;
    this.elapsed += dt;
    if (this.elapsed >= 0.5) {
      this.fps = Math.round(this.frames / this.elapsed);
      this.frames = 0;
      this.elapsed = 0;
    }
    if (this.el.hidden) return;
    const p = info.position;
    this.el.textContent = [
      `Blockwild 0.7 (stage 7)`,
      `${this.fps} fps`,
      `XYZ ${p.x.toFixed(1)} / ${p.y.toFixed(1)} / ${p.z.toFixed(1)}`,
      `Chunk ${Math.floor(p.x / CHUNK_SIZE)}, ${Math.floor(p.z / CHUNK_SIZE)}`,
      `Chunks ${info.chunksVisible} visible / ${info.chunksLoaded} loaded`,
      `Draw calls ${info.drawCalls} · ${(info.triangles / 1000).toFixed(0)}k triangles`,
      `Seed ${info.seed}`,
      ...(info.extra ?? []),
    ].join('\n');
  }
}
