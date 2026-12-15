//! Pure mirrors of the render kernels and temporal admission, in JS/f64 arithmetic.
use crate::{
    cpu::native_look,
    grid::Grid,
    recipe::Boundary,
    render::NativeLook,
    render::{FlameRenderParams, camera::*},
};
pub fn bounded_blend(v: f64) -> f64 {
    if v.is_finite() { v.clamp(0., 0.95) } else { 0. }
}
pub fn temporal(current: [f64; 4], history: [f64; 4], taps: &[[f64; 4]], blend: f64) -> [f64; 4] {
    let w = bounded_blend(blend);
    if w == 0. {
        return current;
    }
    assert_eq!(taps.len(), 9);
    std::array::from_fn(|i| {
        let lo = taps.iter().fold(current[i], |a, v| a.min(v[i]));
        let hi = taps.iter().fold(current[i], |a, v| a.max(v[i]));
        current[i] + (history[i].clamp(lo, hi) - current[i]) * w
    })
}
#[derive(Clone, Default)]
pub struct TemporalHistory {
    valid: bool,
    size: [u32; 2],
    time: f64,
    anchor: [f64; 16],
    #[cfg(not(target_arch = "wasm32"))]
    previous: [f64; 16],
}
impl TemporalHistory {
    pub fn reset(&mut self) {
        self.valid = false;
    }
    pub fn update(
        &mut self,
        m: [f64; 16],
        size: [u32; 2],
        time: f64,
        blend: f64,
        reduced: bool,
        grid: &Grid,
    ) -> f64 {
        let weight = if reduced { 0. } else { bounded_blend(blend) };
        let moved = (0..8).any(|corner| {
            let origin = grid.origin();
            let p: V3 = std::array::from_fn(|i| {
                origin[i]
                    + if corner & (1 << i) != 0 {
                        grid.world_size[i]
                    } else {
                        0.
                    }
            });
            let project = |a: &[f64; 16], row: usize| {
                a[row] * p[0] + a[4 + row] * p[1] + a[8 + row] * p[2] + a[12 + row]
            };
            let old = project(&self.anchor, 3);
            let new = project(&m, 3);
            let dx =
                (project(&m, 0) / new - project(&self.anchor, 0) / old) * f64::from(size[0]) / 2.;
            let dy =
                (project(&m, 1) / new - project(&self.anchor, 1) / old) * f64::from(size[1]) / 2.;
            old * new <= 0.
                || !(old + new).is_finite()
                || !(dx + dy).is_finite()
                || dx.hypot(dy) > 0.75
        });
        let reset = !self.valid || weight == 0. || size != self.size || time < self.time || moved;
        if reset {
            self.anchor = m;
        }
        self.size = size;
        self.time = time;
        self.valid = weight > 0.;
        if reset { 0. } else { weight }
    }
}
#[cfg(not(target_arch = "wasm32"))]
impl TemporalHistory {
    /// C66 admission. A returned matrix belongs to the preceding rendered image.
    pub fn update_with_reprojection(
        &mut self,
        matrix: [f64; 16],
        size: [u32; 2],
        time: f64,
        blend: f64,
        reduced: bool,
        grid: &Grid,
    ) -> (f64, Option<[f64; 16]>) {
        const STATIC_LIMIT: f64 = 0.75;
        const REPROJECT_LIMIT: f64 = 48.;
        const MIN_SCALE: f64 = 0.35;
        let base_weight = if reduced { 0. } else { bounded_blend(blend) };
        let hard_reset = !self.valid || base_weight == 0. || size != self.size || time < self.time;
        let previous = std::mem::replace(&mut self.previous, matrix);
        self.size = size;
        self.time = time;
        self.valid = base_weight > 0.;
        let frame_shift = if hard_reset {
            f64::INFINITY
        } else {
            max_corner_shift(&previous, &matrix, size, grid)
        };
        if frame_shift > REPROJECT_LIMIT {
            self.anchor = matrix;
            return (0., None);
        }
        if max_corner_shift(&self.anchor, &matrix, size, grid) <= STATIC_LIMIT {
            return (base_weight, None);
        }
        self.anchor = matrix;
        let t = ((frame_shift - STATIC_LIMIT) / (REPROJECT_LIMIT - STATIC_LIMIT)).clamp(0., 1.);
        let smooth = t * t * (3. - 2. * t);
        let weight = base_weight * (1. - smooth * (1. - MIN_SCALE));
        (weight, (weight > 0.).then_some(previous))
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn transform(matrix: &[f64; 16], [x, y, z]: V3) -> [f64; 4] {
    std::array::from_fn(|i| matrix[i] * x + matrix[4 + i] * y + matrix[8 + i] * z + matrix[12 + i])
}

#[cfg(not(target_arch = "wasm32"))]
fn max_corner_shift(reference: &[f64; 16], matrix: &[f64; 16], size: [u32; 2], grid: &Grid) -> f64 {
    let origin = grid.origin();
    let mut max_shift: f64 = 0.;
    for corner in 0..8 {
        let point = std::array::from_fn(|i| {
            origin[i]
                + if corner & (1 << i) == 0 {
                    0.
                } else {
                    grid.world_size[i]
                }
        });
        let [old_x, old_y, _, old_w] = transform(reference, point);
        let [new_x, new_y, _, new_w] = transform(matrix, point);
        if old_w * new_w <= 0. || !(old_w + new_w).is_finite() {
            return f64::INFINITY;
        }
        let dx = (new_x / new_w - old_x / old_w) * f64::from(size[0]) / 2.;
        let dy = (new_y / new_w - old_y / old_w) * f64::from(size[1]) / 2.;
        let shift = dx.hypot(dy);
        if !shift.is_finite() {
            return f64::INFINITY;
        }
        max_shift = max_shift.max(shift);
    }
    max_shift
}

/// CPU mirror of temporal_motion.wgsl. None bypasses history for this texel.
#[cfg(not(target_arch = "wasm32"))]
pub fn reproject_volume_uv(
    uv: [f64; 2],
    inverse_clip: &[f64; 16],
    previous_clip: &[f64; 16],
    grid: &Grid,
) -> Option<[f64; 2]> {
    let unproject = |depth| {
        let [x, y, z, w] = transform(inverse_clip, [2. * uv[0] - 1., 1. - 2. * uv[1], depth]);
        let divisor = if w.abs() < 1e-6 { 1. } else { w };
        [x / divisor, y / divisor, z / divisor]
    };
    let origin = unproject(0.);
    let delta = sub(unproject(1.), origin);
    let length = dot(delta, delta).sqrt().max(1e-6);
    let direction = delta.map(|v| v / length);
    let inv_direction = direction.map(|v| 1. / if v.abs() < 1e-6 { 1e-6 } else { v });
    let box_min = grid.origin();
    let t0: V3 = std::array::from_fn(|i| (box_min[i] - origin[i]) * inv_direction[i]);
    let t1: V3 =
        std::array::from_fn(|i| (box_min[i] + grid.world_size[i] - origin[i]) * inv_direction[i]);
    let near = (0..3).map(|i| t0[i].min(t1[i])).fold(0., f64::max);
    let far = (0..3)
        .map(|i| t0[i].max(t1[i]))
        .fold(f64::INFINITY, f64::min);
    let centre_offset = std::array::from_fn(|i| box_min[i] + 0.5 * grid.world_size[i] - origin[i]);
    let midpoint = if far > near {
        0.5 * (near + far)
    } else {
        dot(centre_offset, direction).max(1e-3)
    };
    let point = std::array::from_fn(|i| origin[i] + direction[i] * midpoint);
    let [x, y, _, w] = transform(previous_clip, point);
    let previous_uv = [0.5 + 0.5 * (x / w), 0.5 - 0.5 * (y / w)];
    (w > 1e-5 && previous_uv.iter().all(|v| (0. ..=1.).contains(v))).then_some(previous_uv)
}

pub fn visible(heat: f64, soot: f64, reaction: f64, h: f64, p: &FlameRenderParams) -> bool {
    soot.max(0.) * p.soot_extinction * h > 1e-4
        || heat > p.heat_floor
        || reaction.max(0.) * p.blue_strength > 1e-4
}
pub fn occupancy(
    s: &[[f64; 4]],
    solid: &[u8],
    d: [usize; 3],
    h: f64,
    p: &FlameRenderParams,
) -> Vec<f64> {
    occupancy_with_boost(s, solid, d, h, p, 1.)
}
fn occupancy_with_boost(
    s: &[V4],
    solid: &[u8],
    d: [usize; 3],
    h: f64,
    p: &FlameRenderParams,
    boost: f64,
) -> Vec<f64> {
    let cd = d.map(|v| v.div_ceil(4));
    let mut out = vec![0.; cd.iter().product()];
    for z in 0..d[2] {
        for y in 0..d[1] {
            for x in 0..d[0] {
                let i = x + d[0] * (y + d[1] * z);
                let v = s[i];
                if solid[i] > 0 || visible(v[1] * boost, v[2] * boost, v[3], h, p) {
                    out[x / 4 + cd[0] * (y / 4 + cd[1] * (z / 4))] = 1.;
                }
            }
        }
    }
    out
}
pub fn dilate(input: &[f64], d: [usize; 3]) -> Vec<f64> {
    let mut out = vec![0.; input.len()];
    for z in 0..d[2] {
        for y in 0..d[1] {
            for x in 0..d[0] {
                let mut v: f64 = 0.;
                for dz in -1..=1 {
                    for dy in -1..=1 {
                        for dx in -1..=1 {
                            let c = [x, y, z]
                                .into_iter()
                                .zip([dx, dy, dz])
                                .enumerate()
                                .map(|(i, (v, o))| {
                                    (v as i32 + o).clamp(0, d[i] as i32 - 1) as usize
                                })
                                .collect::<Vec<_>>();
                            v = v.max(input[c[0] + d[0] * (c[1] + d[1] * c[2])]);
                        }
                    }
                }
                out[x + d[0] * (y + d[1] * z)] = v;
            }
        }
    }
    out
}
pub fn cell_exit(p: V3, d: V3) -> f64 {
    (0..3)
        .map(|i| {
            if d[i].abs() < 1e-8 {
                1e30
            } else {
                (p[i].floor() + if d[i] > 0. { 1. } else { 0. } - p[i]) / d[i]
            }
        })
        .fold(1e30, f64::min)
        .max(0.)
}
pub fn skipped_samples(distance: f64, ds: f64, coarse_size: f64) -> u32 {
    ((distance + 1e-5 * coarse_size) / ds.max(1e-12))
        .ceil()
        .max(1.) as u32
}
pub fn high_pass(v: [f64; 4], threshold: f64) -> [f64; 4] {
    let w = crate::cpu::smoothstep(
        threshold,
        threshold + 0.01,
        dot([v[0], v[1], v[2]], [0.2126, 0.7152, 0.0722]),
    );
    v.map(|x| x * w)
}
pub fn gaussian(radius: usize) -> Vec<f64> {
    let sigma = radius as f64 / 3.;
    (0..radius)
        .map(|i| 0.39894 * (-0.5 * (i * i) as f64 / (sigma * sigma)).exp() / sigma)
        .collect()
}
pub fn bloom_sum(mips: [[f64; 4]; 5], radius: f64, strength: f64) -> [f64; 4] {
    std::array::from_fn(|c| {
        mips.iter()
            .zip([1., 0.8, 0.6, 0.4, 0.2])
            .map(|(m, f)| m[c] * (f + (1.2 - 2. * f) * radius))
            .sum::<f64>()
            * strength
    })
}
pub fn aces(color: V3) -> V3 {
    let m = [
        [0.59719, 0.35458, 0.04823],
        [0.076, 0.90834, 0.01566],
        [0.0284, 0.13383, 0.83777],
    ];
    let v = m
        .map(|r| dot(r, color) / 0.6)
        .map(|v| (v * (v + 0.0245786) - 0.000090537) / (v * (v + 0.4329510) * 0.983729 + 0.238081));
    [
        [1.60475, -0.53108, -0.07367],
        [-0.10208, 1.10813, -0.00605],
        [-0.00327, -0.07276, 1.07602],
    ]
    .map(|r| dot(r, v).clamp(0., 1.))
}
pub fn srgb(v: f64) -> f64 {
    if v <= 0.0031308 {
        v * 12.92
    } else {
        1.055 * v.powf(1. / 2.4) - 0.055
    }
}
pub fn composite(scene: V3, volume: [f64; 4], bloom: V3) -> V3 {
    aces(std::array::from_fn(|i| {
        scene[i] * (1. - volume[3]) + volume[i] + bloom[i]
    }))
    .map(srgb)
}
/// Homogeneous analytic step, identical to Kirchhoff integration in raymarch.
pub fn integrate(radiance: V3, transmission: f64, source: V3, sigma: f64, ds: f64) -> (V3, f64) {
    let step = (-sigma * ds).exp();
    let w = if sigma > 1e-4 {
        (1. - step) / sigma
    } else {
        ds
    };
    (
        std::array::from_fn(|i| radiance[i] + source[i] * w * transmission),
        transmission * step,
    )
}

pub type V4 = [f64; 4];
/// Texel-centred trilinear sampling, independent of GPU samplers.
pub fn sample(data: &[V4], d: [usize; 3], uv: V3, repeat: bool) -> V4 {
    let p: V3 = std::array::from_fn(|i| uv[i] * d[i] as f64 - 0.5);
    let f = p.map(|v| v - v.floor());
    let mut out = [0.; 4];
    for o in 0..8 {
        let mut weight = 1.;
        let c: [usize; 3] = std::array::from_fn(|i| {
            let bit = (o >> i) & 1;
            weight *= if bit == 0 { 1. - f[i] } else { f[i] };
            let a = p[i].floor() as i64 + bit as i64;
            if repeat {
                a.rem_euclid(d[i] as i64) as usize
            } else {
                a.clamp(0, d[i] as i64 - 1) as usize
            }
        });
        let v = data[c[0] + d[0] * (c[1] + d[1] * c[2])];
        for i in 0..4 {
            out[i] += v[i] * weight;
        }
    }
    out
}
pub fn box_intersection(origin: V3, direction: V3, grid: &Grid) -> [f64; 2] {
    let min = grid.origin();
    let mut near: f64 = 0.;
    let mut far: f64 = 1e30;
    for i in 0..3 {
        let inverse = 1.
            / if direction[i].abs() < 1e-6 {
                1e-6
            } else {
                direction[i]
            };
        let a = (min[i] - origin[i]) * inverse;
        let b = (min[i] + grid.world_size[i] - origin[i]) * inverse;
        near = near.max(a.min(b));
        far = far.min(a.max(b));
    }
    [near, far]
}
pub struct RenderFields {
    look: NativeLook,
    boundary: Boundary,
    tint: V3,
    mask_subdivisions: Option<std::num::NonZeroU32>,
    pub grid: Grid,
    pub params: FlameRenderParams,
    pub scalars: Vec<V4>,
    pub mask: Vec<V4>,
    pub light: Vec<V4>,
    pub occupancy: Vec<f64>,
    pub noise: Vec<V4>,
    pub lut: Vec<V4>,
}
impl RenderFields {
    pub fn new(grid: Grid, params: FlameRenderParams, scalars: Vec<V4>, mask: &[u8]) -> Self {
        Self::with_look(
            grid,
            params,
            scalars,
            mask,
            NativeLook::default(),
            Boundary {
                top_open: 0,
                sides_open: 0,
            },
        )
    }
    pub fn with_look(
        grid: Grid,
        params: FlameRenderParams,
        scalars: Vec<V4>,
        mask: &[u8],
        look: NativeLook,
        boundary: Boundary,
    ) -> Self {
        let boost = if look.sharpen > 0. { 1.5 } else { 1. };
        let occupancy = dilate(
            &occupancy_with_boost(
                &scalars,
                mask,
                grid.dims.map(|v| v as usize),
                grid.cell_size,
                &params,
                boost,
            ),
            grid.dims.map(|v| v.div_ceil(4) as usize),
        );
        let mask = mask
            .iter()
            .map(|v| [f64::from(*v) / 255., 0., 0., 1.])
            .collect();
        let noise = crate::cpu::noise_volume()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|v| std::array::from_fn(|i| f64::from(v[i]) / 255.))
            .collect();
        let lut = crate::cpu::blackbody_lut()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|v| std::array::from_fn(|i| f64::from(v[i])))
            .collect();
        let tint = crate::cpu::chromaticity(
            (params.kelvin_base + 1.2 * params.kelvin_per_heat).clamp(800., 6500.),
        );
        let mut result = Self {
            look,
            boundary,
            tint,
            mask_subdivisions: None,
            grid,
            params,
            scalars,
            mask,
            light: vec![],
            occupancy,
            noise,
            lut,
        };
        result.light = result.light_volume();
        result
    }
    /// Optional fixed-point sampler oracle for a hardware run. The analytic
    /// reference keeps continuous weights. This only changes CPU-side sampling.
    pub fn quantize_mask_weights(&mut self, subdivisions: std::num::NonZeroU32) {
        self.mask_subdivisions = Some(subdivisions);
        self.light = self.light_volume();
    }
    fn mask_at(&self, uv: V3) -> f64 {
        let dims = self.grid.dims;
        let rounded = self.mask_subdivisions.map_or(uv, |steps| {
            std::array::from_fn(|i| {
                let texels = uv[i] * f64::from(dims[i]) - 0.5;
                let steps = f64::from(steps.get());
                ((texels * steps).round() / steps + 0.5) / f64::from(dims[i])
            })
        });
        sample(&self.mask, dims.map(|v| v as usize), rounded, false)[0]
    }
    fn fade(&self, uv: V3) -> f64 {
        if self.look.edge_fade == 0. {
            return 1.;
        }
        let dims = self.grid.dims.map(f64::from);
        native_look::fade(
            std::array::from_fn(|i| uv[i] * dims[i]),
            dims,
            self.boundary,
            self.look.edge_fade_cells,
            |at| self.mask_at(std::array::from_fn(|a| at[a] / dims[a])),
        )
    }
    pub fn light_volume(&self) -> Vec<V4> {
        let d = self.grid.dims.map(|v| v.div_ceil(2) as usize);
        let direction = normalize(self.params.light_direction);
        let origin = self.grid.origin();
        (0..d.iter().product())
            .map(|i| {
                let c = [i % d[0], i / d[0] % d[1], i / (d[0] * d[1])];
                let p: V3 = std::array::from_fn(|a| {
                    origin[a] + (c[a] as f64 + 0.5) / d[a] as f64 * self.grid.world_size[a]
                });
                let ds = box_intersection(p, direction, &self.grid)[1].max(0.)
                    / f64::from(self.params.light_steps());
                let mut depth = 0.;
                for k in 0..self.params.light_steps() {
                    let uv = std::array::from_fn(|a| {
                        (p[a] + direction[a] * ds * (f64::from(k) + 0.5) - origin[a])
                            / self.grid.world_size[a]
                    });
                    depth += (sample(&self.scalars, self.grid.dims.map(|v| v as usize), uv, false)
                        [2]
                        * self.params.soot_extinction
                        * self.fade(uv)
                        + self.mask_at(uv) * 60.)
                        * ds;
                }
                let dims = self.grid.dims.map(f64::from);
                let uv: V3 = std::array::from_fn(|a| (c[a] as f64 + 0.5) / d[a] as f64);
                let fine = self.grid.dims.map(|v| v as usize);
                let at = |point: V3| std::array::from_fn(|a| point[a] / dims[a]);
                let glow = native_look::glow(
                    std::array::from_fn(|a| uv[a] * dims[a]),
                    dims,
                    self.grid.cell_size,
                    &self.params,
                    self.look,
                    |point| sample(&self.scalars, fine, at(point), false),
                    |point| self.mask_at(at(point)),
                );
                let low = if self.look.sharpen > 0. {
                    let s = sample(&self.scalars, fine, uv, false);
                    [s[1], s[2]]
                } else {
                    [0., 1.]
                };
                crate::cpu::solver::half_store([(-depth).exp(), glow, low[0], low[1]])
            })
            .collect()
    }
    pub fn raymarch(
        &self,
        camera: &Camera,
        pixel: [f64; 2],
        size: [u32; 2],
        time: f64,
        frame: u32,
    ) -> V4 {
        let p = &self.params;
        let dir = camera.ray([
            pixel[0] / f64::from(size[0]) * 2. - 1.,
            1. - pixel[1] / f64::from(size[1]) * 2.,
        ]);
        let eye = camera.pose.position;
        let [near, far] = box_intersection(eye, dir, &self.grid);
        let far = far.min(camera.far / dot(dir, camera.basis()[0]).max(1e-4));
        if far <= near {
            return [0.; 4];
        }
        let ds = (far - near) / f64::from(p.ray_steps());
        // Exact visual jitter constant from TS, deliberately not mathematical pi.
        #[allow(clippy::approx_constant)]
        let screen = [
            pixel[0] as f32 + (frame % 4096) as f32 * 5.588238,
            pixel[1] as f32 + (frame % 4096) as f32 * 3.1416,
        ];
        let jitter =
            (52.982_918_f32 * (screen[0] * 0.06711056 + screen[1] * 0.00583715).fract()).fract();
        let mut t = near + ds * f64::from(jitter);
        let mut radiance = [0.; 3];
        let mut transmission = 1.;
        let cos_theta = dot(dir, normalize(p.light_direction));
        let phase = crate::cpu::phase(cos_theta, p.anisotropy);
        #[cfg(not(target_arch = "wasm32"))]
        let dual_phase = (self.look.multi_scatter > 0.).then(|| {
            let back_phase = crate::cpu::phase(cos_theta, p.anisotropy * -0.35);
            phase * (1. - 0.32) + back_phase * 0.32
        });
        let d = self.grid.dims.map(|v| v as usize);
        let cd = d.map(|v| v.div_ceil(4));
        let min = self.grid.origin();
        let coarse_size = self.grid.cell_size * 4.;
        let mut index = 0;
        while index < p.ray_steps() {
            let position: V3 = std::array::from_fn(|i| eye[i] + dir[i] * t);
            let cp: V3 = std::array::from_fn(|i| (position[i] - min[i]) / coarse_size);
            let c: [usize; 3] =
                std::array::from_fn(|i| (cp[i].floor() as i32).clamp(0, cd[i] as i32 - 1) as usize);
            if p.skip() && self.occupancy[c[0] + cd[0] * (c[1] + cd[1] * c[2])] < 0.5 {
                let count =
                    skipped_samples(cell_exit(cp, dir.map(|v| v / coarse_size)), ds, coarse_size);
                t += f64::from(count) * ds;
                index += count;
                continue;
            }
            let uv: V3 = std::array::from_fn(|i| (position[i] - min[i]) / self.grid.world_size[i]);
            if self.mask_at(uv) > 0.5 {
                break;
            }
            let mut noise_uv = position.map(|v| v * p.detail_scale);
            noise_uv[1] -= time * p.detail_rise * p.detail_scale;
            let noise = sample(&self.noise, [64; 3], noise_uv, true);
            let warped = std::array::from_fn(|i| {
                uv[i]
                    + (noise[i] - 0.5) * self.grid.cell_size / self.grid.world_size[i]
                        * p.detail_amplitude
            });
            let mut s = sample(&self.scalars, d, warped, false);
            if self.look.sharpen > 0. {
                let low = sample(&self.light, d.map(|v| v.div_ceil(2)), warped, false);
                s[1] = native_look::sharpen(s[1], low[2], self.look.sharpen);
                s[2] = native_look::sharpen(s[2], low[3], self.look.sharpen);
            }
            let soot = s[2].max(0.);
            let sigma = p.soot_extinction * soot;
            let coord =
                ((p.kelvin_base + s[1].max(0.) * p.kelvin_per_heat - 800.) / 5700.).clamp(0., 1.);
            let chroma = sample(&self.lut, [256, 1, 1], [coord, 0.5, 0.5], false);
            let intensity = p.exposure
                * (s[1] - p.heat_floor).max(0.).powf(p.emission_gamma)
                * (sigma * (1. - p.smoke_albedo) + p.gas_glow);
            let blue = p.blue_strength
                * s[3].max(0.)
                * (1. - crate::cpu::smoothstep(0., p.blue_soot_cut, soot));
            let light = sample(&self.light, d.map(|v| v.div_ceil(2)), uv, false);
            #[cfg(not(target_arch = "wasm32"))]
            let scatter = dual_phase.map(|dual_phase| {
                light[0] * phase
                    + (self.look.multi_scatter * 0.45) * light[0].max(0.).powf(0.35) * dual_phase
            });
            let glow = native_look::source_scale(light[1], s[1], soot, p, self.look.fire_glow);
            let source = std::array::from_fn(|i| {
                #[cfg(not(target_arch = "wasm32"))]
                let lit = scatter.map_or_else(
                    || p.light_color[i] * light[0] * phase,
                    |scatter| p.light_color[i] * scatter,
                );
                #[cfg(target_arch = "wasm32")]
                let lit = p.light_color[i] * light[0] * phase;
                chroma[i] * intensity
                    + p.blue_color[i] * blue
                    + (lit + p.ambient_color[i]) * sigma * p.smoke_albedo
                    + self.tint[i] * glow
            });
            let fade = self.fade(uv);
            (radiance, transmission) = integrate(
                radiance,
                transmission,
                source.map(|v| v * fade),
                sigma * fade,
                ds,
            );
            t += ds;
            index += 1;
            if transmission < 0.01 {
                break;
            }
        }
        crate::cpu::solver::half_store([radiance[0], radiance[1], radiance[2], 1. - transmission])
    }
}
/// Full CPU bloom pyramid, with half stores and bilinear sampling between levels.
pub fn bloom_image(
    input: &[V4],
    input_size: [usize; 2],
    output_size: [usize; 2],
    p: &FlameRenderParams,
) -> (Vec<V4>, [usize; 2]) {
    let base = output_size.map(|v| (v / 2).max(1));
    let mut dims = base;
    let mut source = (0..dims[0] * dims[1])
        .map(|i| {
            crate::cpu::solver::half_store(high_pass(
                sample(
                    input,
                    [input_size[0], input_size[1], 1],
                    [
                        (i % dims[0]) as f64 / dims[0] as f64 + 0.5 / dims[0] as f64,
                        (i / dims[0]) as f64 / dims[1] as f64 + 0.5 / dims[1] as f64,
                        0.5,
                    ],
                    false,
                ),
                p.bloom_threshold,
            ))
        })
        .collect::<Vec<_>>();
    let mut source_size = dims;
    let mut mips = vec![];
    for radius in [6, 10, 14, 18, 22] {
        let weights = gaussian(radius);
        for axis in 0..2 {
            let dest = (0..dims[0] * dims[1])
                .map(|i| {
                    let uv = [
                        (i % dims[0]) as f64 / dims[0] as f64 + 0.5 / dims[0] as f64,
                        (i / dims[0]) as f64 / dims[1] as f64 + 0.5 / dims[1] as f64,
                        0.5,
                    ];
                    let mut sum = sample(&source, [source_size[0], source_size[1], 1], uv, false)
                        .map(|v| v * weights[0]);
                    for (k, w) in weights.iter().enumerate().skip(1) {
                        for sign in [-1., 1.] {
                            let mut tap = uv;
                            tap[axis] += sign * k as f64 / dims[axis] as f64;
                            let c =
                                sample(&source, [source_size[0], source_size[1], 1], tap, false);
                            for a in 0..3 {
                                sum[a] += c[a] * w;
                            }
                        }
                    }
                    sum[3] = 1.;
                    crate::cpu::solver::half_store(sum)
                })
                .collect();
            source = dest;
            source_size = dims;
        }
        mips.push((source.clone(), dims));
        dims = dims.map(|v| (v / 2).max(1));
    }
    (
        (0..base[0] * base[1])
            .map(|i| {
                let uv = [
                    (i % base[0]) as f64 / base[0] as f64 + 0.5 / base[0] as f64,
                    (i / base[0]) as f64 / base[1] as f64 + 0.5 / base[1] as f64,
                    0.5,
                ];
                crate::cpu::solver::half_store(bloom_sum(
                    std::array::from_fn(|m| {
                        sample(&mips[m].0, [mips[m].1[0], mips[m].1[1], 1], uv, false)
                    }),
                    p.bloom_radius,
                    p.bloom_strength,
                ))
            })
            .collect(),
        base,
    )
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use crate::{grid::Tier, recipe};

    #[test]
    fn native_raymarch_adds_multiple_scattering() {
        let grid = Grid::with_dims(Tier::S, 1., [2; 3]).unwrap();
        let mut params =
            FlameRenderParams::from_value(recipe::get("torche").unwrap().render).unwrap();
        params.exposure = 0.;
        params.blue_strength = 0.;
        params.empty_space_skip = 0;
        params.detail_amplitude = 0.;
        params.light_direction = [0.8, 0., -0.6];
        params.light_color = [1., 0.5, 0.25];
        params.ambient_color = [0.; 3];
        params.soot_extinction = 1.4;
        params.smoke_albedo = 0.75;
        params.anisotropy = 0.55;

        let mut fields = RenderFields::new(grid, params, vec![[0., 0., 1., 0.]; 8], &[0; 8]);
        fields.light[0] = [0.4, 0., 0., 0.];
        let camera = Camera::new(
            CameraPose {
                position: [0., 0.5, 2.],
                target: [0., 0.5, 0.],
                fov: 45.,
            },
            1.,
            [1; 2],
        )
        .unwrap();

        // Uniform smoke over one world unit. The TSL source integrates to
        // scatter * albedo * (1 - exp(-sigma)) before the RGBA16F store.
        let primary = fields.raymarch(&camera, [0.5; 2], [1; 2], 0., 0);
        fields.look.multi_scatter = 0.35;
        let detailed = fields.raymarch(&camera, [0.5; 2], [1; 2], 0., 0);
        assert_eq!(
            primary,
            [
                0.02435302734375,
                0.012176513671875,
                0.0060882568359375,
                0.75341796875
            ]
        );
        assert_eq!(
            detailed,
            [
                0.0301971435546875,
                0.01509857177734375,
                0.007549285888671875,
                0.75341796875
            ]
        );
    }
}
