import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';

const moduleUrl = pathToFileURL(`${process.cwd()}/src/volume/render/volumeRayBounds.ts`);
const { clipVolumeRaySegment, VOLUME_RAY_BOUNDS_METHOD, opaqueRaySegmentFraction, OPAQUE_RAY_DEPTH_METHOD } = await import(moduleUrl.href);
assert.equal(VOLUME_RAY_BOUNDS_METHOD, 'domain-slab-segment-v1');
assert.equal(OPAQUE_RAY_DEPTH_METHOD, 'camera-forward-opaque-segment-v1');

class Scalar {
  constructor(value) { this.value = value instanceof Scalar ? value.value : value; }
  toVar() { return new Scalar(this.value); }
  assign(value) { this.value = new Scalar(value).value; return this; }
  sub(other) { return new Scalar(this.value - new Scalar(other).value); }
  div(other) { return new Scalar(this.value / new Scalar(other).value); }
  abs() { return new Scalar(Math.abs(this.value)); }
  min(other) { return new Scalar(Math.min(this.value, new Scalar(other).value)); }
  max(other) { return new Scalar(Math.max(this.value, new Scalar(other).value)); }
  lessThan(other) { return new Scalar(this.value < new Scalar(other).value); }
  greaterThan(other) { return new Scalar(this.value > new Scalar(other).value); }
  or(other) { return new Scalar(this.value || new Scalar(other).value); }
}
const ops = {
  float: value => new Scalar(value),
  If: (condition, then) => {
    const pass = new Scalar(condition).value;
    if (pass) then();
    return { Else: otherwise => { if (!pass) otherwise(); } };
  },
};
const vector = values => Object.fromEntries(['x', 'y', 'z'].map((axis, i) => [axis, new Scalar(values[i])]));
for (const [start, end, opaque, expected] of [[0,-10,-3,.3], [0,-10,-20,1],
  [0,-10,1,0], [-2,-10,-3,.125], [0,-.00001,-.000005,.5], [0,0,-1,1]]) {
  const fraction = opaqueRaySegmentFraction(new Scalar(start), new Scalar(end), new Scalar(opaque), ops).value;
  assert(Math.abs(fraction - expected) < 1e-12);
}
const lower = vector([-1, -1, -1]), upper = vector([1, 1, 1]);
function interval(start, end, boxLower=lower, boxUpper=upper) {
  const result = clipVolumeRaySegment(vector(start), vector(end.map((v, i) => v-start[i])), boxLower, boxUpper, ops);
  return [result.entry.value, result.exit.value];
}
function close(actual, expected, message) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => assert.ok(Number.isFinite(value) && Math.abs(value-expected[i]) < 1e-9, `${message}: ${actual}`));
}
close(interval([0, 0, 10], [0, 0, -1]), [9/11, 1], 'camera outside: use only the box, not nine empty units');
close(interval([0, 0, -1], [0, 0, 10]), [0, 2/11], 'reverse segment');
close(interval([0, 0, 0], [0, 0, -5]), [0, .2], 'camera inside');
close(interval([-5, -5, -5], [5, 5, 5]), [.4, .6], 'diagonal through both corners');
close(interval([1, 0, 10], [1, 0, -1]), [9/11, 1], 'parallel axis exactly on a face');
close(interval([2, 0, 10], [2, 0, -1]), [1, 1], 'parallel axis outside: no contributing length');
close(interval([0, 0, 10], [0, 0, 5]), [1, 1], 'box beyond segment: zero length');
close(interval([0, 0, 0], [0, 0, 0]), [0, 1], 'stationary inside segment stays finite, world length zero');
close(interval([2, 0, 0], [2, 0, 0]), [1, 1], 'stationary outside');
close(interval([0, 0, 10], [1e-8, 0, -1]), [9/11, 1], 'near-parallel axis');
close(interval([1,5,20], [1,5,-10], vector([-2,3,-4]), vector([4,7,8])), [.4,.8], 'translated anisotropic domain');
close(interval([0,0,-10], [0,0,-15]), [0,0], 'box behind the segment: zero length');
for (let axis=0; axis<3; axis++) {
  const start=[0,0,0], end=[0,0,0]; start[axis]=10; end[axis]=-10;
  close(interval(start, end), [.45, .55], `axis ${axis}`);
}
const model = await readFile('src/volume/render/FlameVolumetricLightingModel.ts', 'utf8');
assert.match(model, /clipVolumeRaySegment\(/, 'the tested recipe must be wired into the material march');
assert.match(model, /flameBoundsMinNode/, 'bounds must come from the active domain');
assert.ok(model.indexOf('clipVolumeRaySegment(') < model.indexOf('Loop(marchSteps'), 'slab work happens once per ray, before the sampling loop');
console.log('[volume-ray-bounds] PASS: actual graph recipe evaluated through scalar node operations; GPU compilation/integration remains a separate native check.');
