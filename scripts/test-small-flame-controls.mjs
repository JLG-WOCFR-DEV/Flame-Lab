import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import{stripTypeScriptTypes}from'node:module';
import {sanitizeVolumeControls,sanitizeVolumeSceneDocument} from '../src/scene/sceneDocument.ts';
import {sanitizeVolumeDomain,VOLUME_DOMAIN_PRESETS} from '../src/volume/domain.ts';
import {sanitizeVolumeEmissionGain} from '../src/volume/volumeEmissionGain.ts';
import {sanitizeStudioAmbient} from '../src/volume/studioSurfaceLighting.ts';
import {createLookSnapshot,parseLookSnapshot} from '../src/diagnostics/lookSnapshot.ts';
import {validateLookSnapshot} from '../src/diagnostics/lookImageComparison.ts';
const source=await readFile(new URL('../src/components/volumeControlConfig.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace("'../volume/domain'",JSON.stringify(new URL('../src/volume/domain.ts',import.meta.url).href)));
const{DEFAULT_VOLUME_CONTROLS:base}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
for(const bad of[undefined,null,true,'32',NaN,Infinity,-Infinity]){assert.equal(sanitizeVolumeEmissionGain(bad),1);assert.equal(sanitizeStudioAmbient(bad),1);}
assert.equal(sanitizeVolumeEmissionGain(.2),1);assert.equal(sanitizeVolumeEmissionGain(100),64);
const active={...base,miniatureDomain:true,volumeEmissionGain:32,studioAmbient:.05};
const old=sanitizeVolumeControls({domainWidth:2,domainHeight:2,domainDepth:2.5},active);
assert.equal(old.miniatureDomain,false);assert.equal(old.volumeEmissionGain,1);assert.equal(old.studioAmbient,1);assert.deepEqual([old.domainWidth,old.domainHeight,old.domainDepth],[6,6,8]);
for(const bad of['true',1,null,{},false])assert.equal(sanitizeVolumeControls({miniatureDomain:bad},active).miniatureDomain,false);
const miniature=sanitizeVolumeControls({...base,...VOLUME_DOMAIN_PRESETS.miniature.values,volumeEmissionGain:32},base),domain=sanitizeVolumeDomain(miniature);
assert.deepEqual([domain.width,domain.height,domain.depth],[2,2,2.5]);assert.equal(domain.bottomY,.8);assert.equal(domain.centerY,1.8);
const document={kind:'flame-lab-volume-scene',schemaVersion:9,quality:'safe',controls:miniature,emitters:[],selectedEmitterId:null,simulationTime:0,fieldMigrationMode:'reset'};
assert.equal(sanitizeVolumeSceneDocument(document,base).controls.volumeEmissionGain,32);
for(const schemaVersion of[1,4,8]){const parsed=sanitizeVolumeSceneDocument({...document,controls:active,schemaVersion},active);assert.equal(parsed.controls.miniatureDomain,false);assert.equal(parsed.controls.volumeEmissionGain,1);assert.equal(parsed.controls.studioAmbient,1);assert.equal(parsed.controls.domainWidth,12);}
const look=createLookSnapshot({controls:active,label:'small flame'});assert.equal(parseLookSnapshot(look).fingerprint.values.volumeEmissionGain,32);
delete look.fingerprint.values.volumeEmissionGain;assert.equal(parseLookSnapshot(look).fingerprint.values.volumeEmissionGain,1);assert.equal(validateLookSnapshot(look).fingerprint.values.volumeEmissionGain,1);
delete look.fingerprint.values.studioAmbient;assert.equal(parseLookSnapshot(look).fingerprint.values.studioAmbient,1);assert.equal(validateLookSnapshot(look).fingerprint.values.studioAmbient,1);
for(const bad of[0,65,true,'32']){const corrupt=structuredClone(look);corrupt.fingerprint.values.volumeEmissionGain=bad;assert.equal(validateLookSnapshot(corrupt).ok,false);}
for(const bad of[-1,3,true,'1']){const corrupt=structuredClone(look);corrupt.fingerprint.values.studioAmbient=bad;assert.equal(validateLookSnapshot(corrupt).ok,false);}
console.log('[small-flame] PASS: explicit small-domain opt-in, historical bounds and gain neutrality, old reserved keys ignored, Look migration/corruption. CPU only.');
