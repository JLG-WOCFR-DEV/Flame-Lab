/** CPU-only camera/viewport admission. No allocations or GPU observations per frame. */
export class TemporalViewHistory {
  private readonly world = new Float64Array(16);
  private readonly projection = new Float64Array(16);
  private initialized = false;
  private width = 0;
  private height = 0;
  private scale = 0;

  reset(): void { this.initialized = false; }

  update(world: ArrayLike<number>, projection: ArrayLike<number>, width: number, height: number, scale: number): boolean {
    let changed = !this.initialized || width !== this.width || height !== this.height || scale !== this.scale;
    for (let index = 0; index < 16; index++) {
      if (Math.abs(world[index] - this.world[index]) > 1e-5
        || Math.abs(projection[index] - this.projection[index]) > 1e-5) changed = true;
      this.world[index] = world[index];
      this.projection[index] = projection[index];
    }
    this.width = width; this.height = height; this.scale = scale; this.initialized = true;
    return changed;
  }
}
