// Edited by hand since C205; its former source, shaders/pressure_smooth.slang, stayed with the legacy.
struct SimulationParams {
  grid: vec4<f32>,
  time: vec4<f32>,
  emitter: vec4<f32>,
  flow: vec4<f32>,
  chemistry: vec4<f32>,
  render: vec4<f32>,
  obstacleA: vec4<f32>,
  obstacleB: vec4<f32>,
  solver: vec4<f32>,
  numerics: vec4<f32>,
  background: vec4<f32>,
}

@group(0) @binding(0) var<uniform> params: SimulationParams;
@group(0) @binding(1) var inputPressure: texture_2d<f32>;
@group(0) @binding(2) var inputRhs: texture_2d<f32>;
@group(0) @binding(3) var inputSdf: texture_2d<f32>;
@group(0) @binding(4) var outputPressure: texture_storage_2d<r32float, write>;

/**
 * Up to four damped Jacobi sweeps per dispatch, same result as that many dispatches of one sweep.
 * Each group reads its 16x16 cells and `sweeps` cells around them once, then sweeps in group memory;
 * the valid region loses one ring per sweep and ends exactly on the 16x16 cells.
 */
override sweeps: i32 = 1;
const CORE = 16;
const SIDE = 24;
const CELLS = 576;
var<workgroup> fieldA: array<f32, CELLS>;
var<workgroup> fieldB: array<f32, CELLS>;
var<workgroup> source: array<f32, CELLS>;
// 0: wall. 1: fluid. 2: open top, pressure held at 0 but counted as a neighbour.
var<workgroup> kind: array<f32, CELLS>;

fn open(i: i32) -> f32 { return min(kind[i], 1.0); }
fn relax(i: i32, old: f32, sum: f32) -> f32 {
  if (kind[i] != 1.0) { return 0.0; }
  let count = open(i - 1) + open(i + 1) + open(i - SIDE) + open(i + SIDE);
  return mix(old, (sum - source[i]) / max(count, 1.0), 0.82);
}

@compute @workgroup_size(16, 16, 1)
fn computeMain(@builtin(workgroup_id) group: vec3<u32>, @builtin(local_invocation_id) local: vec3<u32>, @builtin(local_invocation_index) index: u32) {
  let size = vec2<i32>(textureDimensions(outputPressure));
  let origin = vec2<i32>(group.xy) * CORE - sweeps;
  let span = CORE + 2 * sweeps;
  let h = params.grid.x / f32(size.x);
  let obstacle = params.obstacleA.x != 0.0;
  for (var n = i32(index); n < span * span; n += 256) {
    let at = vec2<i32>(n % span, n / span);
    let c = origin + at;
    let i = at.y * SIDE + at.x;
    var k = 0.0; var p = 0.0; var s = 0.0;
    if (c.y >= size.y) {
      k = 2.0;
    } else if (all(c >= vec2<i32>(0)) && c.x < size.x) {
      if (!obstacle || textureLoad(inputSdf, c, 0).x >= 0.0) {
        k = select(1.0, 2.0, c.y == size.y - 1);
        p = textureLoad(inputPressure, c, 0).x;
        s = h * h * textureLoad(inputRhs, c, 0).x;
      }
    }
    kind[i] = k; fieldA[i] = p; source[i] = s;
  }
  for (var sweep = 1; sweep <= sweeps; sweep += 1) {
    workgroupBarrier();
    let inner = span - 2 * sweep;
    for (var n = i32(index); n < inner * inner; n += 256) {
      let i = (n / inner + sweep) * SIDE + n % inner + sweep;
      if ((sweep & 1) == 1) {
        fieldB[i] = relax(i, fieldA[i], fieldA[i - 1] + fieldA[i + 1] + fieldA[i - SIDE] + fieldA[i + SIDE]);
      } else {
        fieldA[i] = relax(i, fieldB[i], fieldB[i - 1] + fieldB[i + 1] + fieldB[i - SIDE] + fieldB[i + SIDE]);
      }
    }
  }
  workgroupBarrier();
  let c = vec2<i32>(group.xy) * CORE + vec2<i32>(local.xy);
  if (any(c >= size)) { return; }
  let i = (i32(local.y) + sweeps) * SIDE + i32(local.x) + sweeps;
  textureStore(outputPressure, c, vec4<f32>(select(fieldA[i], fieldB[i], (sweeps & 1) == 1), 0.0, 0.0, 0.0));
}
