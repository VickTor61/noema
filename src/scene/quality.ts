/**
 * Adaptive quality: watches frame time and trades raymarch resolution and
 * step count for smoothness. Steps down quickly, steps up cautiously.
 */
const LEVELS = [
  { scale: 0.3, steps: 32 },
  { scale: 0.4, steps: 40 },
  { scale: 0.5, steps: 48 },
  { scale: 0.62, steps: 56 },
  { scale: 0.75, steps: 64 },
] as const;

export class Quality {
  private index = 2;
  private acc = 0;
  private frames = 0;
  private cooldown = 1.5;

  get level() {
    return LEVELS[this.index];
  }

  /** Returns true when the level changed. */
  sample(dt: number): boolean {
    this.cooldown -= dt;
    this.acc += dt;
    this.frames++;
    if (this.acc < 1 || this.cooldown > 0) {
      if (this.cooldown > 0) { this.acc = 0; this.frames = 0; }
      return false;
    }
    const avg = this.acc / this.frames;
    this.acc = 0;
    this.frames = 0;
    if (avg > 1 / 45 && this.index > 0) {
      this.index--;
      this.cooldown = 1;
      return true;
    }
    if (avg < 1 / 58 && this.index < LEVELS.length - 1) {
      this.index++;
      this.cooldown = 4;
      return true;
    }
    return false;
  }
}
