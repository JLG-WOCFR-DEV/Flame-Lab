import assert from 'node:assert/strict';
import { PNG_ALPHA_METHOD, COVERAGE_PNG_ALPHA_METHOD } from '../src/volume/deterministicBake.ts';
import {
  STILL_IMAGE_EXPORT_METHOD,
  composeStillImage,
  parseStillImageDimension,
  resolveStillImageOutputSize,
  sanitizeStillImageExport,
  stillImageFileSuffix,
  stillImagePlacement,
  stillImagePlateColor,
} from '../src/volume/stillImageExport.ts';
import { sanitizeHighQualityCaptureOptions } from '../src/volume/highQualityCapture.ts';

assert.equal(parseStillImageDimension(''), null);
assert.equal(parseStillImageDimension('abc'), null);
assert.equal(parseStillImageDimension('12'), 64);
assert.equal(parseStillImageDimension('99999'), 4096);
assert.equal(parseStillImageDimension('1920.4'), 1920);

const defaults = sanitizeStillImageExport();
assert.equal(defaults.method, STILL_IMAGE_EXPORT_METHOD);
assert.equal(defaults.framing, 'canvas');
assert.equal(defaults.background, 'viewport');
assert.equal(defaults.alphaMethod, null);
assert.equal(defaults.width, 1920);
assert.equal(defaults.height, 1080);

const transparent = sanitizeStillImageExport({
  framing: 'contain',
  background: 'transparent',
  width: 8,
  height: 8000,
  backgroundColor: 'red',
});
assert.equal(transparent.width, 64);
assert.equal(transparent.height, 4096);
assert.equal(transparent.alphaMethod, PNG_ALPHA_METHOD);
assert.equal(transparent.backgroundColor, '#151d25');
assert.equal(stillImagePlateColor(transparent, '#d8d3c8'), '#000000');
assert.equal(
  stillImagePlateColor(sanitizeStillImageExport({ background: 'solid', backgroundColor: '#050508' }), '#d8d3c8'),
  '#050508',
);
assert.equal(stillImagePlateColor(defaults, '#d8d3c8'), '#d8d3c8');

assert.deepEqual(resolveStillImageOutputSize(800, 450, defaults), { width: 800, height: 450 });
assert.deepEqual(
  resolveStillImageOutputSize(800, 450, sanitizeStillImageExport({ framing: 'contain', width: 1920, height: 1080 })),
  { width: 1920, height: 1080 },
);

const contain = stillImagePlacement(100, 50, 200, 200, 'contain');
assert.equal(contain.destWidth, 200);
assert.equal(contain.destHeight, 100);
assert.equal(contain.destY, 50);
assert.equal(contain.sourceX, 0);

const cover = stillImagePlacement(100, 50, 50, 50, 'cover');
assert.equal(cover.destWidth, 50);
assert.equal(cover.destHeight, 50);
assert.equal(cover.sourceWidth, 50);
assert.equal(cover.sourceX, 25);

const source = new Uint8ClampedArray([
  255, 0, 0, 255, 0, 255, 0, 255,
  0, 0, 255, 255, 0, 0, 0, 255,
]);
const fitted = composeStillImage({
  source,
  sourceWidth: 2,
  sourceHeight: 2,
  still: {
    ...sanitizeStillImageExport({
      framing: 'contain',
      background: 'solid',
      backgroundColor: '#ff00ff',
    }),
    width: 4,
    height: 2,
  },
});
assert.equal(fitted.width, 4);
assert.equal(fitted.height, 2);
assert.deepEqual([...fitted.pixels.slice(0, 4)], [255, 0, 255, 255], 'letterbox gauche = fond');
assert.deepEqual([...fitted.pixels.slice(4, 8)], [255, 0, 0, 255], 'premier pixel source');
assert.deepEqual([...fitted.pixels.slice(12, 16)], [255, 0, 255, 255], 'letterbox droit = fond');

const viewportStill = sanitizeStillImageExport({ framing: 'contain', background: 'viewport' });
assert.equal(viewportStill.backgroundColor, '#151d25');
const viewportPlate = stillImagePlateColor(viewportStill, '#050508');
assert.equal(viewportPlate, '#050508');
const viewportFitted = composeStillImage({
  source,
  sourceWidth: 2,
  sourceHeight: 2,
  still: {
    ...viewportStill,
    width: 4,
    height: 2,
    backgroundColor: viewportPlate,
  },
});
assert.deepEqual([...viewportFitted.pixels.slice(0, 4)], [5, 5, 8, 255], 'letterbox = plaque viewport');

const keyed = composeStillImage({
  source: new Uint8ClampedArray([0, 0, 0, 255, 128, 64, 0, 255]),
  sourceWidth: 2,
  sourceHeight: 1,
  still: {
    ...sanitizeStillImageExport({ background: 'transparent', framing: 'canvas' }),
    width: 2,
    height: 1,
  },
});
assert.equal(keyed.alphaMethod, PNG_ALPHA_METHOD);
const coveredStill=composeStillImage({source:new Uint8ClampedArray([0,0,0,255,0,0,0,255]),coverage:new Uint8Array([255,0]),sourceWidth:2,sourceHeight:1,still:sanitizeStillImageExport({background:'transparent',framing:'canvas'})});
assert.equal(coveredStill.alphaMethod,COVERAGE_PNG_ALPHA_METHOD);
assert.deepEqual([...coveredStill.pixels],[0,0,0,255,0,0,0,0]);
assert.throws(()=>composeStillImage({source:new Uint8ClampedArray(4),sourceWidth:1,sourceHeight:1,still:{...sanitizeStillImageExport({background:'transparent'}),alphaMethod:COVERAGE_PNG_ALPHA_METHOD}}),/Couverture alpha absente/);
assert.deepEqual([...keyed.pixels.slice(0, 4)], [0, 0, 0, 0]);
assert.deepEqual([...keyed.pixels.slice(4, 7)], [255, 128, 0]);
assert.equal(
  keyed.pixels[7],
  Math.round(Math.min(1, (128 / 255 - 0.01) / 0.99) * 255),
);

assert.match(
  stillImageFileSuffix({
    ...sanitizeStillImageExport({ framing: 'contain', background: 'solid' }),
    width: 4,
    height: 2,
  }, { width: 4, height: 2 }),
  /4x2-contain-solid/,
);

const hq = sanitizeHighQualityCaptureOptions({}, {
  raySteps: 22,
  renderScale: 0.5,
  denoise: false,
  denoiseStrength: 0.2,
});
assert.equal(hq.still.method, STILL_IMAGE_EXPORT_METHOD);
assert.equal(hq.still.framing, 'canvas');
assert.doesNotMatch(
  await import('node:fs/promises').then((fs) => fs.readFile(
    new URL('../src/volume/stillImageExport.ts', import.meta.url),
    'utf8',
  )),
  /\b(?:GPUDevice|GPUBuffer|mapAsync|copyTextureToBuffer)\b/,
);

const engine = await import('node:fs/promises').then((fs) => fs.readFile(
  new URL('../src/volume/VolumeFireEngine.ts', import.meta.url),
  'utf8',
));
assert.match(engine, /composeStillImage/);
assert.match(engine, /stillImagePlateColor/);
assert.match(engine, /backgroundColor: plate/);
assert.match(engine, /getImageData/);
const hqStart = engine.indexOf('async captureHighQualityFrameBlob(');
const hqEnd = engine.indexOf('async captureHighQualityFrame(', hqStart + 1);
assert.ok(hqStart >= 0 && hqEnd > hqStart);
assert.doesNotMatch(
  engine.slice(hqStart, hqEnd),
  /\b(?:mapAsync|copyTextureToBuffer|getMappedRange)\b/,
);

const testApi = await import('node:fs/promises').then((fs) => fs.readFile(
  new URL('../src/hooks/useFlameLabTestApi.ts', import.meta.url),
  'utf8',
));
assert.match(testApi, /captureHighQualityStill/);
assert.match(testApi, /captureHighQualityFrameBlob/);
assert.match(testApi, /downloadBlob\(artifact\.blob, artifact\.fileName\)/);

console.log('[still-image-export:behavior] taille, cadrage, plaque noire et compose CPU vérifiés.');
