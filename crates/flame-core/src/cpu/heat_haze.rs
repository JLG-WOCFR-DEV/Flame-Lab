//! CPU mirror of the refractive-contrast integral and the two depth guards (C126).
use crate::render::camera::{V3, dot};

pub struct HazeRay {
    pub origin: V3,
    pub direction: V3,
    pub forward: V3,
    pub right: V3,
    pub up: V3,
    pub box_min: V3,
    pub box_size: V3,
    pub cell_size: f64,
    pub scene_t: f64,
}

/// RG are the signed transverse gradient integral, B its first depth moment, A its weight.
pub fn march(ray: &HazeRay, heat: impl Fn(V3) -> f64) -> [f64; 4] {
    let (mut near, mut far) = (0_f64, ray.scene_t);
    for a in 0..3 {
        let d = if ray.direction[a].abs() < 1e-6 {
            1e-6
        } else {
            ray.direction[a]
        };
        let t0 = (ray.box_min[a] - ray.origin[a]) / d;
        let t1 = (ray.box_min[a] + ray.box_size[a] - ray.origin[a]) / d;
        near = near.max(t0.min(t1));
        far = far.min(t0.max(t1));
    }
    let mut sum = [0.; 4];
    if far <= near {
        return sum;
    }
    let ds = (far - near) / 24.;
    let reach = 1.5 * ray.cell_size;
    let cosine = dot(ray.forward, ray.direction);
    for i in 0..24 {
        let t = near + (f64::from(i) + 0.5) * ds;
        let gradient = |axis: V3| {
            let contrast = |offset: f64| {
                let uvw = std::array::from_fn(|a| {
                    (ray.origin[a] + ray.direction[a] * t + axis[a] * offset - ray.box_min[a])
                        / ray.box_size[a]
                });
                let h = heat(uvw).max(0.);
                h / (h + 0.293)
            };
            (contrast(reach) - contrast(-reach)) / (2. * reach)
        };
        let gx = gradient(ray.right);
        let gy = gradient(ray.up);
        let w = ds * ((ray.scene_t - t) / (6. * ray.cell_size)).clamp(0., 1.);
        let magnitude = gx.hypot(gy) * w;
        sum[0] += gx * w;
        sum[1] += gy * w;
        sum[2] += magnitude * t * cosine;
        sum[3] += magnitude;
    }
    sum
}

pub fn lookup(
    field: [f64; 4],
    gain: f64,
    projection: [f64; 2],
    uv: [f64; 2],
    contact: f64,
    depth: impl Fn([f64; 2]) -> f64,
) -> [f64; 2] {
    let [x, y] = [
        -0.5 * field[0] * projection[0],
        0.5 * field[1] * projection[1],
    ]
    .map(|v| v * gain * 2.9e-4);
    let extent = (x * projection[1] / projection[0]).hypot(y);
    let edge = uv[0].min(uv[1]).min(1. - uv[0]).min(1. - uv[1]);
    let scale = (0.006 / extent.max(1e-9)).min(1.) * super::smoothstep(0., 0.05, edge);
    let mean_depth = field[2] / field[3].max(1e-6);
    let guard = |at| ((depth(at) - mean_depth) / contact + 1.).clamp(0., 1.);
    let displaced = |w: f64| [uv[0] + x * scale * w, uv[1] + y * scale * w];
    let own = guard(uv);
    displaced(own * guard(displaced(own)))
}
