import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';
const base = 'artifacts/video-realism-reference-2026-10-14';
const hash = b => createHash('sha256').update(b).digest('hex');
const reportBytes = await readFile(base + '/staging-v2/report.json');
const report = JSON.parse(reportBytes);
assert.equal(report.status, 'pass-CPU-staging-only');
assert.equal(report.sourceBefore.value, report.sourceAfter.value);
assert.equal(report.runtimeModified, false); assert.equal(report.nativeVisualAcceptance, false);
const vite = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true } });
const receipts = [];
try {
  const { DEFAULT_VOLUME_CONTROLS: defaults } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { decodeVolumeSceneBundle } = await vite.ssrLoadModule('/src/scene/scenePersistence.ts');
  const { parseVolumeSceneDocument } = await vite.ssrLoadModule('/src/scene/sceneDocument.ts');
  const { volumeEmitterSceneOps } = await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
  const { MeshStandardMaterial } = await import('three/webgpu');
  for (const c of report.cases) {
    const bytes = await readFile(c.path); assert.equal(hash(bytes), c.sha256);
    const decoded = await decodeVolumeSceneBundle(new Blob([bytes]), defaults);
    const jsonBytes = await readFile(base + '/staging-v2/candle-match-' + c.quality + '.json');
    const document = parseVolumeSceneDocument(jsonBytes.toString(), defaults);
    assert.deepEqual(decoded.document, document); assert.equal(document.schemaVersion, 9);
    assert.equal(document.realism.requested, 'visual-vfx-v1'); assert.equal(document.simulationTime, 0);
    assert.equal(document.emitters.length, 2); assert.equal(document.controls.paused, true);
    assert.equal(document.controls.collisionsEnabled, false); assert.equal(document.controls.timelineEnabled, false);
    assert.equal(document.emitters[1].lifecycle, 'off'); assert.equal(document.emitters[1].envelope, 0);
    assert.equal(document.emitters[1].settings.surfaceEmissionRate, 0);
    assert.equal(document.emitters[1].settings.temperature, 0);
    const catalog = [];
    for (const emitter of document.emitters) {
      const model = volumeEmitterSceneOps.createPrimitiveModel.call({
        createEmitterSurfaceMaterial: () => new MeshStandardMaterial(), attachEmitterWireframe() {},
      }, emitter.source, 'reference-review');
      try {
        const supported = new Set(model.catalog.primitives.map(p => p.info.id));
        assert(emitter.selectedPrimitiveIds.every(id => supported.has(id)));
        catalog.push({ source: emitter.source, primitives: supported.size, selected: emitter.selectedPrimitiveIds.length });
      } finally {
        const materials = new Set(), geometries = new Set();
        model.root.traverse(o => { if (o.geometry) geometries.add(o.geometry);
          for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) materials.add(m); });
        for (const g of geometries) g.dispose(); for (const m of materials) m.dispose();
      }
    }
    receipts.push({ quality: c.quality, bundleSha256: hash(bytes), documentSha256: hash(jsonBytes),
      receivedBytes: bytes.length, catalog, cpuModelResourcesDisposed: true });
  }
} finally { await vite.close(); }
const result = { status: 'pass-received-files-CPU-only', reportSha256: hash(reportBytes),
  readerSha256: hash(await readFile('scripts/review-candle-match-reference.mjs')), receipts,
  gpuAllocation: false, shaderCompilation: false, nativeVisualAcceptance: false, contactIgnitionImplemented: false };
await writeFile(base + '/staging-v2/review.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ status: result.status, filesRead: receipts.length * 2, shapesVerified: receipts.length * 2 }));
