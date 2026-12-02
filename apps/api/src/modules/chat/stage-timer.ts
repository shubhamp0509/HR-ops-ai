/** Stage durations plus time to first token and total, stored on every assistant message and eval result. */
export class StageTimer {
  private readonly start = performance.now();
  private last = this.start;
  readonly marks: Record<string, number> = {};

  stage(name: string): void {
    const now = performance.now();
    this.marks[name] = Math.round(now - this.last);
    this.last = now;
  }

  since(name: string): void {
    this.marks[name] ??= Math.round(performance.now() - this.start);
  }
}
