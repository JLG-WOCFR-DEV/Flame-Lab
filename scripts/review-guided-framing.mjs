/** Read the real scene files, half-field review and decoded bake archive. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import utils from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const root = resolve('artifacts/plan-codex-2026-10-16/3.1/guided-height');
const json = async p => JSON.parse(await readFile(join(root, p), 'utf8'));
const source = await fingerprintRuntimeSource(process.cwd()), final = await json('final/report.json'), native = await json('native/report.json'), legacy = await json('legacy/report.json'), bake = await json('bake/report.json');
for (const r of [final, native, legacy, bake]) {
  assert.equal(r.result, 'PASS'); assert.deepEqual(r.errors, []);
  assert.equal(r.source.value, source.value); assert.equal(r.sourceAfter.value, source.value);
}
const before = await json('../scene-order/heights/report.json'), height = await json('final/review.json');
assert.equal(before.result, 'PASS'); assert.equal(height.valuesRead, 37748736);
const guides = [];
for (const id of ['bois', 'nappe', 'piece']) {
  const old = before.scenes.find(s => s.id === id), current = final.scenes.find(s => s.id === id), h = height.scenes.find(s => s.id === id);
  assert(h.meanWithinTarget); assert(h.captures.every(c => c.topTemperature === 0 && c.topDensity === 0));
  for (let i = 0; i < current.captures.length; i++) {
    const a = current.captures[i], b = old.captures[i]; assert.equal(a.controls.domainHeight, 6);
    const changed = Object.keys(a.controls).filter(k => JSON.stringify(a.controls[k]) !== JSON.stringify(b.controls[k]));
    assert(changed.every(k => k === 'domainHeight' || id === 'nappe' && k === 'buoyancy'));
    assert.deepEqual(a.emitters[0].settings, b.emitters[0].settings);
    a.emitters[0].worldBoundsSize.forEach((v, axis) => assert(Math.abs(v - b.emitters[0].worldBoundsSize[axis] * (id === 'piece' ? 1.05 : 1)) < 1e-8));
    if (id === 'piece') assert.equal(a.collisionStatus, 'ready');
  }
  if (id === 'nappe') {
    assert.equal(current.captures[0].controls.buoyancy, 2.7);
    assert.equal(current.captures[0].emitters[0].floorFilmSourceState, 'active');
    assert.equal(current.captures[1].emitters[0].floorFilmSourceState, 'spent');
    assert(current.captures[1].emitters[0].floorFilmStockFraction < .03);
  }
  const n = native.cases.find(c => c.id === id && c.quality === 'safe'); assert(n.afterPlume && n.afterCandle && n.nativeImport && n.history);
  const configBytes = await readFile(join(root, 'native', id, 'flame-lab.config.json')), config = JSON.parse(configBytes);
  const bundle = await readFile(join(root, 'native', id, 'scene.flame-scene')), header = JSON.parse(bundle.subarray(16, 16 + bundle.readUInt32LE(12)));
  assert.equal(config.schemaVersion, 1); assert.equal(config.bundle.schemaVersion, 2); assert.equal(bundle.readUInt32LE(8), 2);
  assert.equal(sha256(bundle), config.bundle.sha256); assert.equal(sha256(bundle), n.bundleSha256); assert.equal(sha256(configBytes), n.jsonSha256);
  assert.deepEqual(header.scene.controls, n.baselineControls); assert.equal(header.scene.controls.domainHeight, 6);
  guides.push({ id, meanTipBefore: (old.captures[0].tipFraction + old.captures[1].tipFraction) / 2, meanTipAfter: h.meanTip,
    worldSize: current.captures[0].emitters[0].worldBoundsSize, sourceSettingsUnchanged: true });
}
assert.equal(native.cases.length, 5); assert(native.legacyRoom.controlsUnchanged && native.legacyRoom.emittersUnchanged);
assert.equal(legacy.legacy.length, 6); for (const r of legacy.legacy) { assert(r.aa.pixels.identical); assert.equal(r.aa.hashA, r.expected); }
const p = final.performance, context = final.performanceContext;
assert(p.medianFps >= 55 && p.intervalP95Ms <= 20 || p.intervalMeanMs <= before.performance.intervalMeanMs * 1.1);
assert.equal(context.raySteps, 40); assert.equal(context.renderScale, .42); assert.equal(context.domainHeight, 6); assert.deepEqual(context.canvas, [1279, 852]);
const file = async f => { assert(/^[a-zA-Z0-9-]+\.(png|zip|raw\.gz)$/.test(f.file)); const b = await readFile(join(root, 'bake', f.file)); assert.equal(b.length, f.bytes); assert.equal(sha256(b), f.sha256); return b; };
const zipReader = `import sys,json,zipfile,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 m=json.loads(z.read('sequence.json'))
 assert z.namelist()==['sequence.json','README.txt']+[f['fileName'] for f in m['frames']]
 print(json.dumps({'manifest':m,'images':[base64.b64encode(z.read(f['fileName'])).decode() for f in m['frames']]}))`;
const bakes = [];
assert.equal(bake.cases.length, 2);
for (const c of bake.cases) {
  assert.equal(c.before.cpu.controls.domainHeight, 6); assert(Math.abs(c.before.cpu.time - 3) < 1e-8);
  assert.equal(c.simulationReadCallsDuringBake, 0); assert.equal(c.nativeCopyLifetime.live, 0); assert.equal(c.nativeCopyLifetime.doubleDestroy, 0);
  assert(c.cases.every(r => r.restored && r.receipt.restored && r.receipt.released));
  assert.deepEqual(c.before.fields, c.cases[0].after.fields); assert.deepEqual(c.futureAfterBake.fields, c.futureDirect.fields);
  const a = utils.PNG.sync.read(await file(c.beforeImage)), b = utils.PNG.sync.read(await file(c.afterImage)); assert.deepEqual(a.data, b.data);
  let values = 0;
  for (const p of c.before.payloads) {
    const raw = gunzipSync(await file(p.gzip)); assert.equal(sha256(raw), p.sha256); assert.equal(p.format, 'r32float');
    assert.equal(raw.length, p.levels.reduce((n, l) => n + l.bytes, 0)); let offset = 0;
    for (const l of p.levels) {
      for (let z = 0; z < l.grid[2]; z++) for (let y = 0; y < l.grid[1]; y++) for (let x = 0; x < l.grid[0]; x++) {
        assert(Number.isFinite(raw.readFloatLE(offset + (z * l.grid[1] + y) * l.bytesPerRow + x * 4))); values++;
      }
      offset += l.bytes;
    }
  }
  await file(c.archive);
  const zip = spawnSync('python3', ['-c', zipReader, join(root, 'bake', c.archive.file)], { encoding: 'utf8', maxBuffer: 64000000 }); assert.equal(zip.status, 0, zip.stderr);
  const received = JSON.parse(zip.stdout); assert.deepEqual(received.manifest, c.manifest); assert.equal(received.images.length, 2);
  const frames = received.images.map(v => { const png = utils.PNG.sync.read(Buffer.from(v, 'base64')); assert.deepEqual([png.width, png.height], c.manifest.frameSize); return sha256(png.data); });
  assert.equal(new Set(frames).size, 2); bakes.push({ id: c.kind, checkpointPixelsExact: true, continuationFieldsExact: true, values, decodedDistinctFrames: frames.length });
}
const result = { result: 'PASS', sourceSha256: source.value, guides, beforePerformance: before.performance, performance: p, context,
  fieldValuesRead: height.valuesRead, nativeExports: 3, historyPairs: 3, historicalAa: 6, oldRoomUnchanged: true, bakes,
  remainingFraming: height.scenes.filter(s => !s.meanWithinTarget && !['braise', 'fumee-froide'].includes(s.id)).map(s => ({ id: s.id, meanTip: s.meanTip })),
  scope: 'Three new guided scenes and fixed-tick bake continuation. Existing effect media retained; complete framing, global realism, physics and Windows not claimed.' };
await writeFile(join(root, 'review.json'), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result));
