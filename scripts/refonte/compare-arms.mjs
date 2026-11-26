/** C61: compares two paired campaigns. Ratios of two arms are only set against each other when
 * their GPU times show the same machine state (armsGap); otherwise it reports and concludes nothing.
 *   node scripts/refonte/compare-arms.mjs <arm-a> <arm-b>
 */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { armsGap, ARM_TOLERANCE } from './calm-gate.mjs';

const percent = value => `${(value * 100).toFixed(1)} %`;
const median = values => { const a = values.toSorted((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const load = async path => JSON.parse(await readFile(path.endsWith('.json') ? resolve(path) : join(resolve(path), 'campaign.json'), 'utf8'));

const [first, second] = process.argv.slice(2);
if (!first || !second) throw Error('Usage : compare-arms.mjs <bras-a> <bras-b>');
const [a, b] = await Promise.all([load(first), load(second)]);
const gap = armsGap(a.paired, b.paired);
console.log(`Bras A ${a.commit?.slice(0, 9)} ${a.startedAt} Chrome ${a.browser}`);
console.log(`Bras B ${b.commit?.slice(0, 9)} ${b.startedAt} Chrome ${b.browser}`);
console.log(`Écart des temps : ${percent(gap.gap)} sur ${gap.key} (${gap.a.toFixed(2)} contre ${gap.b.toFixed(2)} ms), tolérance ${percent(ARM_TOLERANCE)}.`);
for (const { preset, pairs } of a.paired) {
  const other = b.paired.find(p => p.preset === preset).pairs;
  const [left, right] = [pairs, other].map(list => median(list.map(p => p.ratio)));
  console.log(`${preset.padEnd(8)} ratio A ${left.toFixed(3)}  ratio B ${right.toFixed(3)}${gap.comparable ? `  écart ${(right - left >= 0 ? '+' : '') + (right - left).toFixed(3)}` : ''}`);
}
console.log(gap.comparable ? 'Bras comparables.' : 'Bras NON comparables : états de machine différents, aucun écart de ratio à lire.');
if (!gap.comparable) process.exitCode = 1;
