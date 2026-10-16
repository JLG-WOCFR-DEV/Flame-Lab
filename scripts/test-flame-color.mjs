import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { flameColorGains, sanitizeFlameColorControls } from '../src/volume/flameColorModel.ts';
import { sanitizeVolumeControls } from '../src/scene/sceneDocument.ts';
const source = await readFile(new URL('../src/components/volumeControlConfig.ts', import.meta.url), 'utf8');
const code = stripTypeScriptTypes(source.replace("'../volume/domain'", JSON.stringify(new URL('../src/volume/domain.ts', import.meta.url).href)));
const { DEFAULT_VOLUME_CONTROLS } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const neutral = { emissionGamma: 1, flameBlueStrength: 0, sootStrength: 0 };
assert.deepEqual(sanitizeFlameColorControls({}), neutral);
assert.deepEqual(sanitizeFlameColorControls({ emissionGamma: NaN, flameBlueStrength: true, sootStrength: '1' }), neutral);
assert.deepEqual(sanitizeFlameColorControls({ emissionGamma: 99, flameBlueStrength: -2, sootStrength: 5 }), { emissionGamma: 4, flameBlueStrength: 0, sootStrength: 1 });
const oldScene = sanitizeVolumeControls({}, { ...DEFAULT_VOLUME_CONTROLS, emissionGamma: 3, flameBlueStrength: 1, sootStrength: 1 });
for (const key of Object.keys(neutral)) assert.equal(oldScene[key], neutral[key], 'historical scene never inherits the current colour');
for (const t of [0,.1,.4,.8,1]) for (const age of [0,.35,.8,2.2,12]) {
  const gain = flameColorGains(t, age, neutral);
  assert.equal(gain.gammaGain,1); assert.equal(gain.blueMask,0); assert.equal(gain.darkGain,1);
  assert.equal(gain.extinctionGain,1); assert.deepEqual(gain.albedo,[1,1,1]);
}
const blue = { emissionGamma: 2.6, flameBlueStrength: 1, sootStrength: 1 };
assert.equal(flameColorGains(.8,.35,blue).blueMask,0,'blue disappears after .35 simulated seconds');
assert.equal(flameColorGains(0,0,blue).blueMask,0,'cold smoke never emits blue');
assert.equal(flameColorGains(0,2.2,blue).extinctionGain,2.5);
assert.deepEqual(flameColorGains(0,2.2,blue).albedo,[.08,.07,.06].map(d=>1+((.55+(d-.55))-1)));
console.log('[flame-colour] legacy neutral, sanitization, bounded age/temperature responses PASS; CPU only.');
