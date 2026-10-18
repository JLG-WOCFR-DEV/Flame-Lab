import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { flickerGain, sanitizeFlickerAmount, FLAME_FLICKER_AMPLITUDE } from '../src/volume/flameFlicker.ts';
import { flamePointLightLocalY } from '../src/volume/flamePointLight.ts';
import { sanitizeVolumeControls } from '../src/scene/sceneDocument.ts';
import { createLookSnapshot, parseLookSnapshot } from '../src/diagnostics/lookSnapshot.ts';
import { validateLookSnapshot } from '../src/diagnostics/lookImageComparison.ts';
const source=await readFile(new URL('../src/components/volumeControlConfig.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace("'../volume/domain'",JSON.stringify(new URL('../src/volume/domain.ts',import.meta.url).href)));
const {DEFAULT_VOLUME_CONTROLS}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
assert.equal(DEFAULT_VOLUME_CONTROLS.flickerAmount,0);
for(const value of [undefined,null,NaN,Infinity,true,'1',{}])assert.equal(sanitizeFlickerAmount(value),0);
assert.equal(sanitizeFlickerAmount(-1),0);assert.equal(sanitizeFlickerAmount(2),1);
for(const value of [{},{flickerAmount:'1'},{flickerAmount:null}]){
  const clean=sanitizeVolumeControls(value,{...DEFAULT_VOLUME_CONTROLS,flickerAmount:1});
  assert.equal(clean.flickerAmount,0,'old/corrupt scene never inherits an active look');
}
let min=Infinity,max=-Infinity;
for(let slot=0;slot<8;slot++)for(let step=0;step<=1200;step++){
  const time=step/120,a=flickerGain(time,slot,1);
  assert.deepEqual(a,flickerGain(time,slot,1),'a checkpoint replays the same sample');
  assert(a.gain>=1-FLAME_FLICKER_AMPLITUDE&&a.gain<=1+FLAME_FLICKER_AMPLITUDE);
  assert(a.tint>=0&&a.tint<=1);
  assert.deepEqual(flickerGain(time,slot,0),{gain:1,tint:.5});
  const half=flickerGain(time,slot,.5);assert(Math.abs(half.gain-1-(a.gain-1)*.5)<1e-15);
  min=Math.min(min,a.gain);max=Math.max(max,a.gain);
}
assert(min<.9&&max>1.1,'the bounded signal is not a constant lamp');
assert.notDeepEqual(flickerGain(3,0,1),flickerGain(3,1,1),'emitters are dephased');
assert.equal(flamePointLightLocalY(0,2.4,0),2.05,'old local clearance stays exact');
assert.equal(flamePointLightLocalY(0,2.4,1)*2.4,2.05,'new clearance uses world units');
assert.equal(flamePointLightLocalY(3,2.4,1),3,'tall selected fuel keeps its own centre');
assert.deepEqual(flickerGain(NaN,NaN,NaN),flickerGain(0,0,0));
// Value noise has no discontinuity at its three-Hz lattice boundaries.
for(let i=1;i<30;i++)assert(Math.abs(flickerGain(i/3-1e-8,2,1).gain-flickerGain(i/3+1e-8,2,1).gain)<1e-6);
const old=createLookSnapshot({controls:DEFAULT_VOLUME_CONTROLS,label:'old'});delete old.fingerprint.values.flickerAmount;
assert.equal(parseLookSnapshot(old).fingerprint.values.flickerAmount,0);
assert.equal(validateLookSnapshot(old).fingerprint.values.flickerAmount,0);
const bad=structuredClone(old);bad.fingerprint.values.flickerAmount=true;assert.equal(validateLookSnapshot(bad).ok,false);
const helper=await readFile(new URL('../src/volume/flameFlicker.ts',import.meta.url),'utf8');
assert.doesNotMatch(helper,/Math\.random|performance\.now|Date\./);
console.log(JSON.stringify({method:'flame-light-cpu-v1',samples:8*1201,min,max,result:'PASS',scope:'CPU only; GPU/bake checked separately'}));
