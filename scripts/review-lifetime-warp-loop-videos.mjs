import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';

const folder = process.argv[2], motionFolder = process.argv[3];
const indexBytes = await readFile(join(folder, 'index.json')), index = JSON.parse(indexBytes);
const imageBytes = await readFile(join(folder, 'image-review.json')), pictures = JSON.parse(imageBytes);
const reportBytes = await readFile(join(motionFolder, 'report.json')), report = JSON.parse(reportBytes);
assert.equal(report.status, 'received-review-pending'); assert.deepEqual(report.errors, []);
assert.equal(index.status, 'pass-derived-segments'); assert.equal(pictures.status, 'pass-derived-images');
assert.equal(pictures.videoIndexSha256, sha256(indexBytes));
assert.equal(index.indexerSha256, sha256(await readFile('scripts/index-lifetime-warp-loop-videos.mjs')));
assert.equal(pictures.producerSha256, sha256(await readFile('scripts/index-lifetime-warp-loop-video-stills.py')));
assert.equal(index.videoRetimed, false); assert.equal(index.videoReencoded, false); assert.equal(index.rawVideoBytesUnchanged, true);
assert.equal(pictures.retimed, false); assert.equal(pictures.videoReencoded, false); assert.equal(pictures.exactDecodedFramePtsClaimed, false);
assert.equal(index.videos, report.cases.length); assert.equal(index.segments, report.cases.length);
let markerSamples = 0, imageCount = 0;
for (const receipt of index.metadataReceipts) {
  const bytes = await readFile(receipt.path); assert.equal(sha256(bytes), receipt.sha256);
  const meta = JSON.parse(bytes); assert.deepEqual(meta.size, [1280, 900]); assert.equal(meta.segments.length, 1);
  const video = await readFile(meta.source); assert.equal(sha256(video), meta.sourceSha256);
  let last = -1;
  for (const point of meta.points) { assert(point.ptsSeconds >= last); assert(point.requestedSeconds > 0);
    assert.equal(point.mean.length, 3); assert(point.mean.every(Number.isFinite)); last = point.ptsSeconds; }
  markerSamples += meta.points.length;
}
for (const item of index.items) {
  const c = report.cases.find(c => c.id === item.case); assert(c); assert.equal(item.sourceSha256, c.video.sha256);
  assert.equal(item.retimed, false); assert.equal(item.reencoded, false);
  assert(item.startPts < item.cutPts && item.cutPts < item.endPts);
  assert(Math.abs(item.durationSeconds - c.cycles[0].observation.wallSeconds) < .3);
}
for (const c of pictures.cases) {
  assert(report.cases.some(x => x.id === c.case)); assert.equal(c.frames.length, 8);
  for (const f of c.frames) {
    const b = await readFile(f.path), p = utilsBundle.PNG.sync.read(b); assert.equal(sha256(b), f.sha256);
    assert.deepEqual([p.width, p.height], [1280, 900]); assert.equal(f.actualDecodedPtsSeconds, null); imageCount++;
  }
}
assert.equal(imageCount, pictures.images);
const review = { method: 'received-engine-loop-warp-video-index-and-stills-review-v1', status: 'pass-derived-video-receipts',
  motionReportSha256: sha256(reportBytes), videoIndexSha256: sha256(indexBytes), imageReviewSha256: sha256(imageBytes),
  readerSha256: sha256(await readFile(import.meta.filename)), counts: { videos: index.videos, segments: index.segments, markerSamples, imageCount },
  scope: { nativeUi: false, videoRetimed: false, videoReencoded: false, exactDecodedIllustrationPts: false,
    normalSpeedVisualApproval: false, continuousMotionQualified: false } };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts }));
