import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three/webgpu';
import { sanitizeToneMapper } from '../src/volume/volumeToneMapping.ts';
import { sanitizeVolumeControls } from '../src/scene/sceneDocument.ts';
import { createLookSnapshot, parseLookSnapshot } from '../src/diagnostics/lookSnapshot.ts';
import { validateLookSnapshot } from '../src/diagnostics/lookImageComparison.ts';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
const source=await readFile(new URL('../src/components/volumeControlConfig.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace("'../volume/domain'",JSON.stringify(new URL('../src/volume/domain.ts',import.meta.url).href)));
const {DEFAULT_VOLUME_CONTROLS}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
assert.equal(THREE.REVISION,'185');assert.equal(THREE.AgXToneMapping,6);assert.notEqual(THREE.AgXToneMapping,THREE.ACESFilmicToneMapping);
assert.equal(DEFAULT_VOLUME_CONTROLS.toneMapper,'aces');assert.equal(DEFAULT_VOLUME_CONTROLS.bloom,false);
assert.equal(VOLUME_QUALITY_PROFILES.safe.defaultBloom,false);assert.equal(VOLUME_QUALITY_PROFILES.low.defaultBloom,false);
for(const value of [undefined,null,true,NaN,'unknown','ACES',6]){
  assert.equal(sanitizeToneMapper(value),'aces');
  assert.equal(sanitizeVolumeControls({toneMapper:value},{...DEFAULT_VOLUME_CONTROLS,toneMapper:'agx'}).toneMapper,'aces');
}
assert.equal(sanitizeVolumeControls({toneMapper:'agx'},DEFAULT_VOLUME_CONTROLS).toneMapper,'agx');
const old=createLookSnapshot({controls:DEFAULT_VOLUME_CONTROLS,label:'old'});delete old.fingerprint.values.toneMapper;
assert.equal(parseLookSnapshot(old).fingerprint.values.toneMapper,'aces');
assert.equal(validateLookSnapshot(old).fingerprint.values.toneMapper,'aces');
const bad=structuredClone(old);bad.fingerprint.values.toneMapper='unknown';assert.equal(validateLookSnapshot(bad).ok,false);
console.log('[volume-tone-mapping] pinned AgX API, neutral migration, malformed enums and old look slots PASS; native renderer checked separately.');
