// One group covers one 8³ brick; one lane reads a column of eight cells.
@group(0) @binding(1) var scalars: texture_3d<f32>;
@group(0) @binding(2) var solids: texture_3d<f32>;
@group(0) @binding(3) var<storage, read_write> seeds: array<u32>;
@group(0) @binding(4) var<storage, read_write> lifetime: array<u32>;
struct ActiveList {
    total: atomic<u32>,
    dense: atomic<u32>,
    ids: array<u32>,
}
@group(0) @binding(5) var<storage, read_write> list: ActiveList;
var<workgroup> occupied: atomic<u32>;

fn brick_id(b: vec3u) -> u32 {
    return b.x + BD.x * (b.y + BD.y * b.z);
}

@compute @workgroup_size(8, 8, 1)
fn classify(@builtin(workgroup_id) b: vec3u, @builtin(local_invocation_id) lane: vec3u) {
    let base = b * 8u;
    var active_cell = false;
    for (var z = 0u; z < 8u; z++) {
        let c = base + lane + vec3u(0, 0, z);
        if all(c < vec3u(D)) {
            active_cell = active_cell || any(abs(textureLoad(scalars, c, 0)) > vec4f(THRESHOLD))
                || textureLoad(solids, c, 0).r > 0.0;
        }
    }
    if active_cell { atomicOr(&occupied, 1u); }
    workgroupBarrier();
    if all(lane == vec3u(0)) {
        // The signed distances are 1-Lipschitz. The circumsphere also covers
        // a source smaller than a voxel, or just outside the domain.
        let extent = vec3f(min(vec3u(8), vec3u(D) - base)) * CELL;
        let center = ORIGIN + vec3f(base) * CELL + extent * 0.5;
        var seed = atomicLoad(&occupied);
        for (var slot = 0u; slot < 8u; slot++) {
            if u.brushes[slot*5u].z > 0.5 &&
                brush_distance(slot, center) <= (length(extent) + u.brushes[slot*5u+2u].w) * 0.5 {
                seed = 1u;
            }
        }
        seeds[brick_id(b)] = seed;
    }
}

@compute @workgroup_size(64)
fn compact(@builtin(global_invocation_id) invocation: vec3u) {
    let id = invocation.x;
    if id >= BD.x * BD.y * BD.z { return; }
    let b = coord(id, vec3i(BD));
    var touched = false;
    for (var z = -1; z <= 1; z++) {
        for (var y = -1; y <= 1; y++) {
            for (var x = -1; x <= 1; x++) {
                let n = clamp(b + vec3i(x, y, z), vec3i(0), vec3i(BD) - 1);
                touched = touched || seeds[brick_id(vec3u(n))] != 0u;
            }
        }
    }
    let remaining = lifetime[id];
    let age = select(remaining - min(remaining, 1u), HOLD, touched);
    lifetime[id] = age;
    if age > 0u {
        let slot = atomicAdd(&list.total, 1u);
        if slot < arrayLength(&list.ids) { list.ids[slot] = id; }
        else { atomicStore(&list.dense, 1u); }
    }
}
