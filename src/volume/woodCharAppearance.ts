/** Deterministic render-only charcoal plates and ember cracks. No fuel/heat state. */
export const WOOD_CHAR_PATTERN_METHOD = 'tiled-char-ember-mask-v1' as const;
export const WOOD_CHAR_PATTERN_SIZE = 128;
export const WOOD_CHAR_PATTERN_MAX_CANDIDATES = WOOD_CHAR_PATTERN_SIZE ** 2 * 9;
const CELLS = 6;
const wrap = (value: number) => ((value % CELLS) + CELLS) % CELLS;
const smooth = (low: number, high: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** One fixed 64 KiB CPU image, at most nine candidate sites per texel. */
export function createWoodCharPattern(): Uint8Array {
  let seed = 0x57a3c9d1;
  const random = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 0x100000000;
  };
  const sites = Array.from({ length: CELLS ** 2 }, () => ({
    x: .08 + .84 * random(), y: .08 + .84 * random(), shade: .3 + .7 * random(),
  }));
  const data = new Uint8Array(WOOD_CHAR_PATTERN_SIZE ** 2 * 4);
  for (let y = 0; y < WOOD_CHAR_PATTERN_SIZE; y++) {
    for (let x = 0; x < WOOD_CHAR_PATTERN_SIZE; x++) {
      const px = (x + .5) * CELLS / WOOD_CHAR_PATTERN_SIZE;
      const py = (y + .5) * CELLS / WOOD_CHAR_PATTERN_SIZE;
      const cellX = Math.floor(px), cellY = Math.floor(py);
      let nearest = Infinity, second = Infinity, shade = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const site = sites[wrap(cellY + dy) * CELLS + wrap(cellX + dx)];
        const distance = (cellX + dx + site.x - px) ** 2 + (cellY + dy + site.y - py) ** 2;
        if (distance < nearest) { second = nearest; nearest = distance; shade = site.shade; }
        else if (distance < second) second = distance;
      }
      const gap = Math.sqrt(second) - Math.sqrt(nearest);
      const crack = 1 - smooth(.018, .085, gap);
      const offset = (y * WOOD_CHAR_PATTERN_SIZE + x) * 4;
      data[offset] = Math.round(255 * crack);
      data[offset + 1] = Math.round(255 * shade);
      data[offset + 2] = 0;
      data[offset + 3] = 255;
    }
  }
  return data;
}
