/** Pure CPU timestamp-range analysis. Passes may overlap on this Metal GPU:
 * their sum is NOT an elapsed GPU frame time. Keep union, span and sums apart.
 */
export interface TimestampRange { uid: string; startNs: string; endNs: string }
export function rangeTiming(ranges: readonly TimestampRange[]): { unionMs: number; spanMs: number } {
  if (!ranges.length) return { unionMs: 0, spanMs: 0 };
  const sorted = ranges.map((r) => ({ start: BigInt(r.startNs), end: BigInt(r.endNs) }))
    .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  if (sorted.some((r) => r.end < r.start)) throw new Error('Plage GPU inversée.');
  let start = sorted[0].start, end = sorted[0].end, sum = 0n;
  for (const range of sorted.slice(1)) {
    if (range.start > end) { sum += end - start; start = range.start; }
    if (range.end > end) end = range.end;
  }
  return { unionMs: Number(sum + end - start) / 1e6, spanMs: Number(end - sorted[0].start) / 1e6 };
}
