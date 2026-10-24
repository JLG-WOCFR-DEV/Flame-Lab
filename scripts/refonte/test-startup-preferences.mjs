// Admission parity with the frozen audio contract, including corrupt/blocked storage.
import assert from 'node:assert/strict';
import { loadPreferences, savePreferences, audioSuppressed } from '../../src/app/audio/preferences.ts';
import { loadFireAudioPreferences, saveFireAudioPreferences, fireAudioSuppressed } from '../../src/shared/fireAudio.ts';
for (const stored of [null, '', '{', 'null', '[]', '{}', 'false',
  ...[{ muted: true, volume: 0 }, { muted: false, volume: 1 }, { muted: false, volume: 0.3 },
    { muted: 'true', volume: 0.3 }, { muted: true, volume: -1 }, { muted: true, volume: 1.1 }].map(JSON.stringify)]) {
  let value = stored;
  const storage = { getItem: () => value, setItem: (_key, next) => { value = next; } };
  globalThis.window = { localStorage: storage };
  assert.deepEqual(loadPreferences(), loadFireAudioPreferences(storage));
  savePreferences({ muted: true, volume: 0.4 });
  const saved = value;
  saveFireAudioPreferences(storage, { muted: true, volume: 0.4 });
  assert.equal(value, saved);
}
globalThis.window = { get localStorage() { throw new Error('blocked'); } };
assert.deepEqual(loadPreferences(), loadFireAudioPreferences(undefined));
savePreferences({ muted: true, volume: 0 });
for (const query of ['', '?preset=bois', '?campaign=1', '?autorun', '?myBaseline=1', '?campagne=0']) {
  assert.equal(audioSuppressed(query), fireAudioSuppressed(query));
}
delete globalThis.window;
console.log('[C32] PASS: existing audio storage/suppression contract, boundaries, malformed and blocked storage.');
