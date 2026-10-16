import assert from 'node:assert/strict';
import {
  createDeterministicBakeFrames,
  createDeterministicBakeSidecar,
  deriveStraightAlphaPixels,
  deriveCoveredStraightAlphaPixels,
  COVERAGE_PNG_ALPHA_METHOD,
  PNG_ALPHA_METHOD,
  parsePngAlphaMethod,
  sanitizeDeterministicBakeOptions,
} from '../src/volume/deterministicBake.ts';
import { createParameterVariationManifest } from '../src/volume/variationLab.ts';

const options = sanitizeDeterministicBakeOptions({
  frameCount: 4,
  fps: 24,
  startTime: 0.1,
  columns: 2,
  seed: 42,
});
const frames = createDeterministicBakeFrames(options, 1 / 120);
assert.deepEqual(frames.map((frame) => frame.simulationStep), [12, 17, 22, 27]);
const pixels = deriveStraightAlphaPixels(new Uint8ClampedArray([
  0, 0, 0, 255,
  128, 64, 0, 255,
]), 0);
assert.deepEqual([...pixels.slice(0, 4)], [0, 0, 0, 0]);
assert.deepEqual([...pixels.slice(4, 7)], [255, 128, 0]);
assert.equal(pixels[7], 128);
const covered=deriveCoveredStraightAlphaPixels(new Uint8ClampedArray([
  0,0,0,255, 0,0,0,255, 128,64,0,255, 2,1,0,255,
]),new Uint8Array([255,0,64,255]));
assert.deepEqual([...covered],[0,0,0,255, 0,0,0,0, 255,128,0,128, 2,1,0,255]);
assert.throws(()=>deriveCoveredStraightAlphaPixels(new Uint8ClampedArray(8),new Uint8Array(1)),/taille incompatible/);
// Straight alpha reproduces its black plate within one display code; opaque
// black remains covered and threshold cannot erase dark geometry.
for(let value=0;value<256;value++)for(const opacity of [0,1,63,128,255]){
 const source=new Uint8ClampedArray([value,Math.floor(value/2),0,255]);
 const result=deriveCoveredStraightAlphaPixels(source,new Uint8Array([opacity]),0);
 for(let k=0;k<3;k++)assert(Math.abs(Math.round(result[k]*result[3]/255)-source[k])<=1);
 if(opacity===255)assert.equal(result[3],255);
}
const sidecar = createDeterministicBakeSidecar({
  applicationVersion: 'test',
  options,
  frameSize: [64, 32],
  camera: { position: [1, 2, 3], quaternion: [0, 0, 0, 1], fov: 52 },
  controlsFingerprint: 'abc',
  frames,
  generatedAt: '2026-01-01T00:00:00.000Z',
});
assert.deepEqual(sidecar.atlasSize, [128, 64]);
assert.equal(createDeterministicBakeSidecar({applicationVersion:'test',options,frameSize:[64,32],camera:sidecar.camera,controlsFingerprint:'same',frames,alphaMethod:COVERAGE_PNG_ALPHA_METHOD}).alphaMethod,COVERAGE_PNG_ALPHA_METHOD);
assert.equal(Object.hasOwn(sanitizeDeterministicBakeOptions({legacyAlpha:true}),'legacyAlpha'),false);
for(const method of [PNG_ALPHA_METHOD,COVERAGE_PNG_ALPHA_METHOD,'opaque'])assert.equal(parsePngAlphaMethod(method),method);
for(const method of [null,{},'scene-coverage-transmittance-max-emission-v2'])assert.throws(()=>parsePngAlphaMethod(method),/inconnue/);

const variationInput = {
  seed: 42,
  count: 4,
  simulationTime: 1.5,
  camera: { position: [1, 2, 3], quaternion: [0, 0, 0, 1], fov: 52 },
  parameters: [
    { key: 'buoyancy', minimum: 0.5, maximum: 2 },
    { key: 'turbulence', minimum: 0, maximum: 1 },
  ],
};
const first = createParameterVariationManifest(variationInput);
const second = createParameterVariationManifest(variationInput);
assert.deepEqual(first, second);
assert.equal(new Set(first.variations.map((item) => item.overrides.buoyancy)).size, 4);
console.log('[deterministic-bake:behavior] schedule, alpha, sidecar and fixed-seed variations verified.');

const shoot = sanitizeDeterministicBakeOptions({ libraryPlate: '#465365', tileSize: 256, frameCount: 48, fps: 16 });
assert.equal(shoot.libraryPlate, '#465365');
assert.equal(shoot.tileSize, 256);
assert.equal(sanitizeDeterministicBakeOptions({ libraryPlate: 'url(unsafe)', tileSize: Infinity }).libraryPlate, null);
assert.equal(sanitizeDeterministicBakeOptions({ tileSize: 99999 }).tileSize, 1024);
assert.equal(createDeterministicBakeSidecar({ applicationVersion: 'test', options: shoot, frameSize: [256,256], camera: sidecar.camera, controlsFingerprint: 'test', frames: createDeterministicBakeFrames(shoot, 1/120) }).alphaMethod, 'opaque');

// Cancellation is transient: it never enters sanitized options or the JSON sidecar.
const cancellation = new AbortController();
const cancelledOptions = sanitizeDeterministicBakeOptions({ signal: cancellation.signal });
assert.equal(Object.hasOwn(cancelledOptions, 'signal'), false);
const {runCancellableBakeTick,encodeCancellableBakePng,throwIfBakeCancelled}=await import('../src/volume/bakeCancellation.ts');
let tick=null,actions=0;
const renderer={setAnimationLoop(callback){tick=callback;}};
const waiting=runCancellableBakeTick(renderer,cancellation.signal,()=>actions++);
assert.equal(typeof tick,'function');cancellation.abort();
await assert.rejects(waiting,error=>error.name==='AbortError');assert.equal(tick,null);assert.equal(actions,0);
assert.throws(()=>throwIfBakeCancelled(cancellation.signal),error=>error.name==='AbortError');
await assert.rejects(runCancellableBakeTick(renderer,cancellation.signal,()=>actions++),error=>error.name==='AbortError');
const resumed=runCancellableBakeTick(renderer,undefined,()=>actions++);tick();await resumed;
assert.equal(actions,1);assert.equal(tick,null);
const failed=runCancellableBakeTick(renderer,undefined,()=>{throw new Error('tick fault');});tick();
await assert.rejects(failed,/tick fault/);assert.equal(tick,null);
const encodingController=new AbortController();let callback;
const canvas={toBlob(cb){callback=cb;}};
const encoding=encodeCancellableBakePng(canvas,encodingController.signal,'encoding fault');
encodingController.abort();await assert.rejects(encoding,error=>error.name==='AbortError');
callback(new Blob(['late'])); // A late browser encoder callback cannot resolve a cancelled export.
const nullEncoding=encodeCancellableBakePng(canvas,undefined,'encoding fault');callback(null);
await assert.rejects(nullEncoding,/encoding fault/);
console.log('[deterministic-bake:behavior] abort before/during tick and encoding, late callback, recovery and non-serialized signal verified.');

await import('./test-bake-source-provenance.mjs');
