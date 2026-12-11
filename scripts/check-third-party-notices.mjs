#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const read = (p) => readFile(new URL(`../${p}`, import.meta.url));
const notices = (await read('THIRD_PARTY_NOTICES.md')).toString();
const license = await read('references/upstream/threejs-r185/LICENSE.threejs');
assert.equal(createHash('sha1').update(`blob ${license.length}\0`).update(license).digest('hex'),
  '8ada2a5f982916b0ba4b7a0aa7de347587e745d7', 'Licence Three.js modifiée');
for (const phrase of ['three@0.188.0-dev.bbb0634', 'three@0.185.1', 'MIT', 'Copyright © 2010-2026 three.js authors',
  'src/core/render/TemporalVolumeNode.ts', 'src/shared/blackbody.ts', 'src/shared/fireAudio.ts',
  'public/scene-library/piece-v2.gltf', 'public/scene-library/bougie-v1.gltf', 'legacy-final']) {
  assert.ok(notices.includes(phrase), `Notice absente : ${phrase}`);
}
assert.ok(notices.includes(license.toString().trim()), 'Licence intégrale requise');
console.log('[notices:check] licence Three.js intacte, adaptations v2 et provenance des deux décors vérifiées.');
