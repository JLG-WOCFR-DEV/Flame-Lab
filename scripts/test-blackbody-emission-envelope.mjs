import assert from 'node:assert/strict';
import * as blackbody from '../src/volume/blackbody.ts';
import { normalizeFireTemperature, fireTongueRadiance } from '../src/volume/fireEmissionTransfer.ts';

// Legacy has no cooling window. Its actual unit-luminance LUT lifts cool reds.
const gain = blackbody.blackbodyCoolingEmissionGain ?? (() => 1);
const cool = gain(.09), core = gain(normalizeFireTemperature(12));
console.log(JSON.stringify({method:'blackbody-cooling-window-proxy-v1',cool,core}));
assert.ok(cool < .02, `Cooling red must lose emission; got ${cool}`);
assert.equal(blackbody.BLACKBODY_COOLING_METHOD,'artistic-blackbody-cooling-window-v1');
assert.equal(core,1,'Peak core stays unchanged');
assert.equal(gain(0),0); assert.equal(gain(-1),0); assert.equal(gain(NaN),0);
assert.equal(gain(.5),1,'Warm structures remain unchanged');
const warmTongue = .28;
assert.ok(gain(warmTongue) >= .7,'Do not remove a warm tongue to pass the cool-glow test');
assert.ok(gain(normalizeFireTemperature(3.4)) === 1,'The warm braise sample is unchanged');
let previous=0;
for(let i=0;i<=200;i++){
  const value=gain(i/200);
  assert.ok(Number.isFinite(value)&&value>=0&&value<=1&&value>=previous);
  previous=value;
}
const lut=blackbody.generateBlackbodyLut();
for(let i=0;i<lut.length;i+=4){
  assert.equal(lut[i+3],1,'LUT and chromaticity remain unchanged');
  assert.ok(Math.abs(.2126*lut[i]+.7152*lut[i+1]+.0722*lut[i+2]-1)<1e-6);
}
const coldRadiance=fireTongueRadiance(.09,1.8,24)*gain(.09);
const warmRadiance=fireTongueRadiance(warmTongue,1.8,24)*gain(warmTongue);
assert.ok(warmRadiance > coldRadiance * 50,'Preserve warm/cooling emission separation');
console.log('[blackbody-emission-envelope] PASS: bounded monotonic cooling window, retained warm tongues/core, unchanged LUT; GPU proof separate.');
