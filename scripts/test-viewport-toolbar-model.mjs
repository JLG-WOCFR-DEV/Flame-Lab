/**
 * Pure toolbar helpers — seed parse, wizard steps, bookmark writes.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({
  root,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});
try {
  const {
    clampCaptureRaySteps,
    nextCaptureWizardStep,
    parseCaptureSeed,
    parseFlipbookFrameCount,
    parseFlipbookFps,
    planarShortcutRows,
    previousCaptureWizardStep,
    storePlanarBookmark,
    storeVolumeBookmark,
    bookmarkIdFromCode,
  } = await vite.ssrLoadModule('/src/components/viewportToolbarModel.ts');

  assert.equal(parseCaptureSeed(''), null);
  assert.equal(parseCaptureSeed('abc'), null);
  assert.equal(parseCaptureSeed('12.4'), 12);
  assert.equal(parseCaptureSeed('-3'), 0);
  assert.equal(parseCaptureSeed('99999'), 65535);
  assert.equal(parseFlipbookFrameCount(''), null);
  assert.equal(parseFlipbookFrameCount('16'), 16);
  assert.equal(parseFlipbookFrameCount('0'), 1);
  assert.equal(parseFlipbookFrameCount('999'), 256);
  assert.equal(parseFlipbookFps('24'), 24);
  assert.equal(parseFlipbookFps('200'), 120);

  assert.equal(nextCaptureWizardStep('seed'), 'steps');
  assert.equal(nextCaptureWizardStep('steps'), 'export');
  assert.equal(nextCaptureWizardStep('export'), 'export');
  assert.equal(previousCaptureWizardStep('seed'), null);
  assert.equal(previousCaptureWizardStep('steps'), 'seed');
  assert.equal(previousCaptureWizardStep('export'), 'steps');

  assert.equal(clampCaptureRaySteps(4), 8);
  assert.equal(clampCaptureRaySteps(400), 256);
  assert.equal(clampCaptureRaySteps(128), 128);

  assert.equal(planarShortcutRows(false)[0].label, 'Crop UV');
  assert.match(planarShortcutRows(true)[0].label, /MAC au focus/);

  const empty = { volume: { a: null, b: null, c: null }, planar: { a: null, b: null, c: null } };
  const withVol = storeVolumeBookmark(empty, 'a', {
    target: [0, 1, 2],
    position: [3, 4, 5],
    fov: 45,
    freeFly: false,
  });
  assert.equal(withVol.volume.a.kind, 'volume3d');
  assert.equal(empty.volume.a, null, 'bookmark write is immutable');

  const withPlanar = storePlanarBookmark(empty, 'b', { centerU: 0.4, centerV: 0.6, scale: 0.5 });
  assert.equal(withPlanar.planar.b.kind, 'planar2d');

  assert.equal(bookmarkIdFromCode('Digit1'), 'a');
  assert.equal(bookmarkIdFromCode('Numpad2'), 'b');
  assert.equal(bookmarkIdFromCode('Digit3'), 'c');
  assert.equal(bookmarkIdFromCode('KeyA'), null);

  const wizard = await readFile(join(root, 'src/components/ViewportCaptureWizard.tsx'), 'utf8');
  assert.match(wizard, /value=\{widthDraft\}/);
  assert.match(wizard, /value=\{heightDraft\}/);
  assert.match(wizard, /onBlur=\{commitWidth\}/);
  assert.match(wizard, /onBlur=\{commitHeight\}/);
  assert.match(wizard, /new ResizeObserver\(refreshSource\)/);
  assert.match(wizard, /attributeFilter: \['width', 'height'\]/);
  assert.match(wizard, /resizeObserver\?\.disconnect\(\)/);
  assert.match(wizard, /attributeObserver\?\.disconnect\(\)/);
  assert.match(wizard, /onExport\(\{ \.\.\.request, \.\.\.currentOutput \}\)/);
  assert.match(wizard, /aria-label="Seed déterministe de capture"/);
  assert.match(wizard, /aria-label="Seed déterministe du flipbook"/);
  assert.doesNotMatch(wizard, /useMemo|requestAnimationFrame|setInterval|getImageData/);

  const toolbar = await readFile(join(root, 'src/components/ViewportToolbar.tsx'), 'utf8');
  assert.ok(toolbar.split('\n').length < 260, 'toolbar shell must stay below giant-component threshold');
  assert.match(toolbar, /ViewportCaptureWizard/);
  assert.doesNotMatch(toolbar, /1 \/ 3 · Seed/);

  console.log('[viewport-toolbar-model:behavior] seed parse, wizard steps and bookmarks verified.');
} finally {
  await vite.close();
}
