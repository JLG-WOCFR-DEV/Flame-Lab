import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';

const arg = key => { const i = process.argv.indexOf('--' + key); assert(i >= 0 && process.argv[i + 1]); return process.argv[i + 1]; };
const folder = arg('folder'), out = arg('out');
const read = path => readFile(resolve(path));
const json = async path => JSON.parse(await read(path));
const report = await json(join(folder, 'report.json'));
const nativeReview = await json(join(folder, 'review.json'));
const indexBytes = await read(join(out, 'index.json'));
const index = JSON.parse(indexBytes), illustrations = await json(join(out, 'image-review.json'));
assert.equal(report.status, 'pass-receipts');
assert.equal(nativeReview.status, 'pass-receipts-only');
assert.equal(index.status, 'pass-derived-segments');
assert.equal(illustrations.status, 'pass-derived-images');
for (const key of ['buildId', 'sourceSha256', 'outputsSha256']) {
  assert.equal(index[key], report[key]); assert.equal(nativeReview[key], report[key]);
}
assert.equal(index.indexerSha256, sha256(await read('scripts/index-native-dye-videos.mjs')));
assert.equal(illustrations.producerSha256, sha256(await read('scripts/index-native-dye-video-stills.py')));
assert.equal(illustrations.videoIndexSha256, sha256(indexBytes));
assert.equal(index.videoRetimed, false); assert.equal(index.videoReencoded, false);
assert.equal(illustrations.exactDecodedFramePtsClaimed, false);
assert.equal(index.items.length, nativeReview.cycles);
assert.equal(index.videos, report.cases.length);
let sampled = 0, images = 0, itemIndex = 0;
const receipts = [];
for (const [caseIndex, c] of report.cases.entries()) {
  const receipt = index.metadataReceipts[caseIndex], bytes = await read(receipt.path);
  assert.equal(sha256(bytes), receipt.sha256);
  const metadata = JSON.parse(bytes), videoPath = join(folder, c.quality + '-' + c.recipe, c.video.file);
  assert.equal(metadata.source, videoPath); assert.equal(metadata.sourceSha256, c.video.sha256);
  const videoBytes = await read(videoPath); assert.equal(sha256(videoBytes), c.video.sha256);
  assert.equal(videoBytes.length, c.video.bytes); assert.deepEqual(metadata.size, [1280, 900]);
  assert.equal(metadata.stepSeconds, .16);
  let previous = -1, active = null;
  const found = [];
  for (const [i, point] of metadata.points.entries()) {
    assert(point.ptsSeconds >= previous); assert(point.requestedSeconds <= metadata.duration);
    assert(Math.abs(point.requestedSeconds - point.ptsSeconds) < .1); previous = point.ptsSeconds;
    const [r, g, b] = point.mean;
    const phase = r > 180 && b > 180 && g < 80 ? 'source'
      : g > 180 && b > 180 && r < 80 ? 'cut' : r > 180 && g > 180 && b < 80 ? 'end' : 'idle';
    assert.equal(point.phase, phase);
    const before = metadata.points[i - 1];
    if (phase === 'source' && before?.phase !== 'source') {
      assert.equal(active, null);
      active = { startPts: point.ptsSeconds, startBracket: [before?.ptsSeconds ?? 0, point.ptsSeconds] };
    } else if (phase === 'cut' && active && !active.cutPts) {
      active.cutPts = point.ptsSeconds; active.cutBracket = [before.ptsSeconds, point.ptsSeconds];
    } else if (phase === 'end' && active) {
      assert(active.cutPts); active.endPts = point.ptsSeconds;
      active.endBracket = [before.ptsSeconds, point.ptsSeconds]; found.push(active); active = null;
    }
  }
  assert.equal(active, null); assert.deepEqual(found, metadata.segments);
  assert.equal(found.length, c.cycles.length); sampled += metadata.points.length;
  for (const [i, cycle] of c.cycles.entries()) {
    const item = index.items[itemIndex], derived = illustrations.cases[itemIndex++];
    assert.equal(item.case, c.quality + '-' + c.recipe); assert.equal(item.mode, cycle.mode);
    for (const [key, value] of Object.entries(found[i])) assert.deepEqual(item[key], value);
    assert.equal(item.durationSeconds, item.endPts - item.startPts);
    assert.equal(item.traceWallSeconds, cycle.observation.wallSeconds);
    assert.equal(item.markerVsTraceDeltaSeconds, item.durationSeconds - item.traceWallSeconds);
    assert(Math.abs(item.markerVsTraceDeltaSeconds) < .3);
    assert.equal(item.retimed, false); assert.equal(item.reencoded, false);
    assert.equal(item.url, 'http://127.0.0.1:5199/' + videoPath + '#t=' + item.startPts + ',' + item.endPts);
    assert.equal(derived.case, item.case); assert.equal(derived.mode, item.mode); assert.equal(derived.frames.length, 8);
    const times = [item.startPts + 3, item.startPts + 3.12, item.startPts + 3.24,
      item.startPts + 3.36, item.startPts + 3.48, item.cutPts + .2, item.cutPts + 2, item.cutPts + 5];
    for (const [frameIndex, f] of derived.frames.entries()) {
      assert(Math.abs(f.requestedPtsSeconds - times[frameIndex]) < 1e-8);
      assert(f.requestedPtsSeconds > item.startPts && f.requestedPtsSeconds < item.endPts);
      assert.equal(f.actualDecodedPtsSeconds, null);
      const bytes = await read(f.path); assert.equal(sha256(bytes), f.sha256);
      const image = utilsBundle.PNG.sync.read(bytes); assert.deepEqual([image.width, image.height], [1280, 900]);
      images++; receipts.push({ path: f.path, bytes: bytes.length, sha256: sha256(bytes) });
    }
  }
}
assert.equal(images, illustrations.images);
const review = { method: 'received-native-dye-video-index-multi-case-review-v1', status: 'pass-derived-only',
  buildId: report.buildId, sourceSha256: report.sourceSha256, outputsSha256: report.outputsSha256,
  readerSha256: sha256(await read(import.meta.filename)), videos: report.cases.length,
  segments: itemIndex, sampledMarkerFrames: sampled, illustrativePng: images,
  rawVideoBytesUnchanged: true, retimed: false, reencoded: false, exactIllustrationFramePtsClaimed: false,
  normalSpeedVisualApproval: false, receipts };
await writeFile(join(out, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, videos: review.videos, segments: itemIndex,
  sampledMarkerFrames: sampled, illustrativePng: images }));
