import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hasSeenVolumeWelcome, markVolumeWelcomeSeen, volumeWelcomeSuppressed } from '../src/workbench/workbenchPreferences.ts';

for (const query of ['', '?theme=dark', '?unrelated=1']) assert.equal(volumeWelcomeSuppressed(query), false);
for (const query of ['?quality=safe', '?quality=', '?quality=invalid', '?flameBaseline=quick',
  '?flameRigidCampaign=combined', '?flameCampaign=quality-preference-qa', '?autorun=1', '?campagne=1']) {
  assert.equal(volumeWelcomeSuppressed(query), true, `campaign/default path must be protected: ${query}`);
}
const store = new Map();
globalThis.window = { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } };
assert.equal(hasSeenVolumeWelcome(), false);
markVolumeWelcomeSeen(); assert.equal(hasSeenVolumeWelcome(), true);
assert.deepEqual([...store.keys()], ['flame-lab-welcome-seen-v1'], 'welcome cannot rewrite scene/quality preferences');
store.set('flame-lab-welcome-seen-v1', 'corrupt'); assert.equal(hasSeenVolumeWelcome(), false);
globalThis.window = { get localStorage() { throw Error('private mode'); } };
assert.equal(hasSeenVolumeWelcome(), false); assert.doesNotThrow(markVolumeWelcomeSeen);
delete globalThis.window;
assert.equal(hasSeenVolumeWelcome(), false); assert.doesNotThrow(markVolumeWelcomeSeen);

const hook = await readFile(new URL('../src/hooks/useVolumeWelcome.ts', import.meta.url), 'utf8');
assert.match(hook, /workspace\.actions\.applySceneLibrary\('bois'\)/);
assert.match(hook, /sceneAssetStore\.hasAutosave\(\).*await current\.workspace\.actions\.restoreSceneLocally\(\)/);
assert.match(hook, /workspace\.actions\.startSceneLibrary\(\)/);
assert.match(hook, /clearTimeout\(ignitionTimer\.current\)/);
assert.match(hook, /cancelAnimationFrame\(frame\)/, 'StrictMode may cancel startup before it claims the scene operation');
assert.doesNotMatch(hook, /captureFieldSnapshot|mapAsync|readNativeTexture3D|new GPU/);
console.log('PASS: welcome preference, campaign exclusions, legacy/private state and real workspace paths; browser flow verified separately.');
