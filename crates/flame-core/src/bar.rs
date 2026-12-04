//! Thermal state in blade-local coordinates, with insulated ends.
pub(crate) mod runoff;
pub const SECTIONS: usize = 24;

pub fn step(
    temperature: &[f32; SECTIONS],
    targets: &[f32; SECTIONS],
    wet: &[f32; SECTIONS],
    dt: f32,
) -> [f32; SECTIONS] {
    std::array::from_fn(|i| {
        let middle = temperature[i];
        let laplacian = temperature[i.saturating_sub(1)] + temperature[(i + 1).min(SECTIONS - 1)]
            - 2.0 * middle;
        let previous = middle + (16.0 * dt).min(0.48) * laplacian;
        half::f16::from_f32(integrate_cell(previous, targets[i], wet[i], dt, 16.)).to_f32()
    })
}

pub(crate) fn integrate_cell(
    previous: f32,
    dry_target: f32,
    wet: f32,
    dt: f32,
    cooling_seconds: f32,
) -> f32 {
    let target = dry_target * (1.0 - wet);
    let seconds = if target > previous {
        1.5
    } else {
        cooling_seconds
    };
    let dry_gain = -(-dt / seconds).exp_m1();
    let water_gain = -(-dt / 0.35).exp_m1();
    previous + (target - previous) * (dry_gain + wet * (water_gain - dry_gain))
}

#[cfg(test)]
pub(crate) fn publish_paddle(value: f32) -> f32 {
    let rounded = half::f16::from_f32(value);
    if rounded.to_f32() > value {
        half::f16::from_bits(rounded.to_bits() - 1).to_f32()
    } else {
        rounded.to_f32()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pression_palette_inclinee() {
        let grid = crate::recipe::get("brasier")
            .unwrap()
            .grid(crate::grid::Tier::S);
        let pose = Pose::new(&grid, PaddleShape::Paddle, [0., 0.9, 0.], 0.65).unwrap();
        let mut bytes = vec![0; grid.cell_count];
        pose.mask(&grid, &mut bytes);
        let solid = bytes.iter().map(|v| f32::from(*v > 0)).collect::<Vec<_>>();
        let mut levels = crate::cpu::hierarchy(grid.dims.map(|v| v as usize), &solid);
        let level = &mut levels[1];
        let reduced = level.solid.clone();
        level.solid.fill(0.);
        pose.cover_coarse(&grid, 1, level);
        // TS movingCoverage([0.315, 1.125, -0.315], 0.09, false).
        assert_eq!(reduced[7983], 0.);
        assert_eq!(level.solid[7983].to_bits(), 0x3e4c_ccc7);
    }
    #[test]
    fn publication_palette_fp16() {
        // First texel of C44 step 331: previous TSL red, sampled dry goal, TSL output red.
        let previous = half::f16::from_bits(0x3ae7).to_f32();
        let target = f32::from_bits(0x3f0ebe1b);
        let value = integrate_cell(previous, target, 0., 1. / 60., 5.);
        let actual = if std::env::var_os("C141B_NO_PUBLICATION").is_some() {
            value
        } else {
            publish_paddle(value)
        };
        assert_eq!(actual, half::f16::from_bits(0x3ae4).to_f32());
    }
    #[test]
    fn asymmetric_heat() {
        let reference: serde_json::Value =
            serde_json::from_str(include_str!("../tests/fixtures/c141b-bar.json")).unwrap();
        let targets = std::array::from_fn(|i| reference["targets"][i].as_f64().unwrap() as f32);
        let mut actual = [0.0; SECTIONS];
        for _ in 0..reference["ticks"].as_u64().unwrap() {
            actual = step(
                &actual,
                &targets,
                &[0.0; SECTIONS],
                reference["dt"].as_f64().unwrap() as f32,
            );
        }
        if std::env::var_os("C141B_REVERSE").is_some() {
            actual.reverse();
        }
        for (i, value) in actual.iter().enumerate() {
            let expected = reference["temperatures"][i].as_f64().unwrap() as f32;
            assert!(
                (value - expected).abs() <= 0.005,
                "section {i}: {value} vs {expected}"
            );
        }
    }
}

use crate::{
    grid::Grid,
    pipeline::{self, Compute},
    sim::VolumetricCore as Core,
};

pub fn default_studio_center(tier: crate::grid::Tier) -> Result<[f64; 3], String> {
    let grid = crate::recipe::get("brasier")?.grid(tier);
    let [w, h, d] = grid.world_size;
    let scale = (w / 1.65).min(h / 2.4).min(d / 1.25);
    let half_x = 0.32 * scale;
    let half_y = (0.045 * scale).max(grid.cell_size);
    Ok([(w / 2. - half_x.hypot(half_y)) * 0.58, h * 0.32, 0.])
}

#[derive(Clone, Copy)]
pub enum PaddleShape {
    Paddle,
    Bar,
}

pub(crate) const HANDLE_START: f32 = 0.30;
pub(crate) const HANDLE_END: f32 = 0.92;
pub(crate) const HANDLE_RADIUS: f32 = 0.022;
pub(crate) const HANDLE_SIDES: u32 = 12;

pub(crate) struct Paddle {
    pub(crate) draw: Option<crate::scene::paddle::PaddleDraw>,
    runoff: runoff::Runoff,
    pub pose: Pose,
    pub(crate) motion_start: Option<(u32, Pose)>,
    pub uniform: wgpu::Buffer,
    pub heat: wgpu::Buffer,
    pub compute: Compute,
    pub wall: [Compute; 5],
    pub species_transport: Option<[Compute; 2]>,
    pub pressure_cycle: Vec<Compute>,
    pub pressure_weights: Vec<crate::field::Field>,
    pub static_mask: crate::field::Field,
}
impl Paddle {
    pub(crate) fn copy_state(&self, to: &mut Self, encoder: &mut wgpu::CommandEncoder) {
        to.runoff = self.runoff.clone();
        to.motion_start = self.motion_start;
        encoder.copy_buffer_to_buffer(&self.heat, 0, &to.heat, 0, self.heat.size());
        encoder.copy_buffer_to_buffer(&self.uniform, 0, &to.uniform, 0, self.uniform.size());
    }

    pub(crate) fn runoff(
        &mut self,
        jet: Option<&crate::recipe::Brush>,
        source: &crate::recipe::Brush,
        height: f64,
        impacts: &mut Vec<crate::recipe::Brush>,
    ) -> bool {
        self.runoff.step(
            self.pose,
            jet,
            source,
            height,
            crate::sim::SIMULATION_DT,
            impacts,
        )
    }
    pub(crate) fn drops(&self) -> &[runoff::Drop] {
        &self.runoff.drops
    }
    pub(crate) fn clear_runoff(&mut self) {
        self.runoff = Default::default();
    }
}
#[derive(Clone, Copy)]
pub(crate) struct Pose {
    center: [f64; 3],
    angle: f64,
    pub(crate) half: [f64; 3],
    limits: [(f64, f64); 3],
    pub(crate) has_handle: bool,
}
impl Pose {
    pub(crate) fn new(
        grid: &Grid,
        shape: PaddleShape,
        center: [f64; 3],
        angle: f64,
    ) -> Result<Self, String> {
        let base = crate::recipe::get("brasier")?.grid(grid.tier).world_size;
        let scale = (base[0] / 1.65).min(base[1] / 2.4).min(base[2] / 1.25);
        let [w, h, d] = grid.world_size;
        let half = match shape {
            PaddleShape::Bar => {
                let y = (0.038 * scale).max(grid.cell_size);
                [(0.69 * scale).min(w * 0.44).min(2.), y, y]
            }
            PaddleShape::Paddle => [
                0.32 * scale,
                (0.045 * scale).max(grid.cell_size),
                0.22 * scale,
            ],
        };
        let r = half[0].hypot(half[1]);
        let limits = [
            (-w / 2. + r, w / 2. - r),
            (r.max(base[1] * 0.24), h - r),
            (-d / 2. + half[2], d / 2. - half[2]),
        ];
        if limits.iter().any(|(lo, hi)| lo > hi) {
            return Err("Domaine trop petit".into());
        }
        Self {
            center,
            angle,
            half,
            limits,
            has_handle: matches!(shape, PaddleShape::Paddle),
        }
        .target(center, angle)
    }
    pub(crate) fn target(mut self, center: [f64; 3], angle: f64) -> Result<Self, String> {
        if !angle.is_finite() || !center.iter().all(|v| v.is_finite()) {
            return Err("Pose non finie".into());
        }
        self.center = std::array::from_fn(|i| center[i].clamp(self.limits[i].0, self.limits[i].1));
        self.angle = angle.clamp(-std::f64::consts::FRAC_PI_3, std::f64::consts::FRAC_PI_3);
        Ok(self)
    }
    pub(crate) fn studio_pose(self) -> ([f64; 3], f64) {
        (self.center, self.angle)
    }

    pub(crate) fn at_target(self, center: [f64; 3], angle: f64) -> bool {
        self.target(center, angle).is_ok_and(|target| {
            (0..3).all(|axis| (self.center[axis] - target.center[axis]).abs() < 1e-10)
                && (self.angle - target.angle).abs() < 1e-10
        })
    }

    pub(crate) fn ray_hit(
        self,
        eye: [f64; 3],
        ray: [f64; 3],
        include_handle: bool,
    ) -> Option<[f64; 3]> {
        use crate::render::camera::sub;
        let (sin, cos) = self.angle.sin_cos();
        let local = |[x, y, z]: [f64; 3]| [cos * x + sin * y, -sin * x + cos * y, z];
        let origin = local(sub(eye, self.center));
        let direction = local(ray);
        let distance = |planes: &mut dyn Iterator<Item = (f64, f64, f64)>| {
            let (mut front, mut back) = (0_f64, f64::INFINITY);
            for (offset, speed, limit) in planes {
                if speed.abs() < 1e-12 {
                    if offset > limit {
                        return None;
                    }
                } else {
                    let t = (limit - offset) / speed;
                    if speed < 0. {
                        front = front.max(t);
                    } else {
                        back = back.min(t);
                    }
                }
            }
            (front <= back && front.is_finite()).then_some(front)
        };
        let blade = distance(&mut (0..3).flat_map(|axis| {
            [-1., 1.].map(|sign| (sign * origin[axis], sign * direction[axis], self.half[axis]))
        }));
        let handle = if self.has_handle && include_handle {
            let scale = self.half[0] / 0.32;
            let caps = [
                (-origin[0], -direction[0], -f64::from(HANDLE_START) * scale),
                (origin[0], direction[0], f64::from(HANDLE_END) * scale),
            ];
            let half_angle = std::f64::consts::PI / f64::from(HANDLE_SIDES);
            let apothem = f64::from(HANDLE_RADIUS) * scale * half_angle.cos();
            let faces = (0..HANDLE_SIDES).map(|side| {
                let (s, c) = ((2. * f64::from(side) + 1.) * half_angle).sin_cos();
                (
                    c * origin[1] + s * origin[2],
                    c * direction[1] + s * direction[2],
                    apothem,
                )
            });
            distance(&mut caps.into_iter().chain(faces))
        } else {
            None
        };
        let front = blade.into_iter().chain(handle).reduce(f64::min)?;
        Some(std::array::from_fn(|i| eye[i] + front * ray[i]))
    }

    pub fn mask(&self, grid: &Grid, mask: &mut [u8]) {
        let [nx, ny, _] = grid.dims.map(|v| v as usize);
        let origin = grid.origin();
        let (s, c) = self.angle.sin_cos();
        let [hx, hy, hz] = self.half;
        let extent = [c.abs() * hx + s.abs() * hy, s.abs() * hx + c.abs() * hy, hz];
        let index = |axis: usize, side: f64| {
            ((self.center[axis] + side * extent[axis] - origin[axis]) / grid.cell_size)
                .floor()
                .clamp(0., f64::from(grid.dims[axis] - 1)) as usize
        };
        let range = |axis| index(axis, -1.)..=index(axis, 1.);
        for iz in range(2) {
            for iy in range(1) {
                for ix in range(0) {
                    let at = [ix, iy, iz];
                    let [x, y, z] = std::array::from_fn(|j| {
                        origin[j] + (at[j] as f64 + 0.5) * grid.cell_size - self.center[j]
                    });
                    if (c * x + s * y).abs() < hx && (c * y - s * x).abs() < hy && z.abs() < hz {
                        mask[ix + nx * (iy + ny * iz)] = 255;
                    }
                }
            }
        }
    }
    /// Signed distance to the inclined blade, from a point relative to its centre.
    fn relative_distance(&self, relative: [f32; 3], coarse_face: bool) -> f32 {
        let [x, y, z] = relative;
        let (s, c) = self.angle.sin_cos();
        let (s, c) = (s as f32, c as f32);
        // The TSL face stencil contracts the cosine product on Metal. RK2 contracts sine.
        let local_x = if coarse_face {
            c.mul_add(x, s * y)
        } else {
            s.mul_add(y, c * x)
        };
        let local = [local_x, c.mul_add(y, -s * x), z];
        let q: [f32; 3] = std::array::from_fn(|i| local[i].abs() - self.half[i] as f32);
        // Metal evaluates length as squared length times its rounded reciprocal square root.
        let squared = q.iter().map(|v| v.max(0.).powi(2)).sum::<f32>();
        let outside = if squared > 0. {
            squared * (1.0 / f64::from(squared).sqrt()) as f32
        } else {
            0.
        };
        outside + q[0].max(q[1]).max(q[2]).min(0.)
    }
    /// Signed distance to the inclined blade, used by the CPU mirror of the RK2 departure.
    pub(crate) fn blade_distance(&self, point: [f32; 3]) -> f32 {
        self.relative_distance(
            std::array::from_fn(|i| point[i] - self.center[i] as f32),
            false,
        )
    }
    /// TSL MovingObstacleNodes.coverage evaluates the oriented box at the coarse cell centre.
    fn coarse_coverage(&self, relative: [f32; 3], spacing: f32, diagonal: bool) -> f32 {
        (-self.relative_distance(relative, diagonal))
            .mul_add(spacing.recip(), 0.5)
            .clamp(0., 1.)
    }
    pub(crate) fn cover_coarse(&self, grid: &Grid, index: usize, level: &mut crate::cpu::Level) {
        let spacing = grid.cell_size as f32 * (1u32 << index) as f32;
        let origin = grid.origin().map(|v| v as f32);
        let [nx, ny, _] = level.dims;
        let mut weights = level.solid.clone();
        for (i, value) in level.solid.iter_mut().enumerate() {
            let cell = [i % nx, i / nx % ny, i / (nx * ny)];
            let point = std::array::from_fn(|axis| {
                (cell[axis] as f32 + 0.5).mul_add(spacing, origin[axis] - self.center[axis] as f32)
            });
            weights[i] = value.max(self.coarse_coverage(point, spacing, false));
            *value = value.max(self.coarse_coverage(point, spacing, true));
        }
        level.paddle_weights = Some(weights);
    }
    fn upload(&self, core: &Core, uniform: &wgpu::Buffer) {
        let [x, y, z] = self.center;
        let [a, b, c] = core.grid.origin();
        let values = [
            x,
            y,
            z,
            self.angle,
            self.half[0],
            self.half[1],
            core.grid.cell_size,
            1. / 60.,
            a,
            b,
            c,
            self.half[2],
        ]
        .map(|v| v as f32);
        core.queue
            .write_buffer(uniform, 0, bytemuck::cast_slice(&values));
        let (sin, cos) = self.angle.sin_cos();
        core.queue.write_buffer(
            uniform,
            112,
            bytemuck::cast_slice(&[cos as f32, sin as f32]),
        );
    }
}
impl Core {
    pub fn place_paddle(
        &mut self,
        shape: PaddleShape,
        center: [f64; 3],
        angle: f64,
    ) -> Result<(), String> {
        if self.recipe_id() != "brasier" || self.disposed {
            return Err("Brasier actif requis".into());
        }
        let pose = Pose::new(&self.grid, shape, center, angle)?;
        let device = &self.device;
        let make = |size, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("palette"),
                size,
                usage,
                mapped_at_creation: false,
            })
        };
        use wgpu::BufferUsages as U;
        let depth = if matches!(shape, PaddleShape::Bar) {
            1
        } else {
            16
        };
        let uniform = make(128, U::UNIFORM | U::COPY_SRC | U::COPY_DST);
        let heat = make(96 * depth, U::STORAGE | U::COPY_SRC | U::COPY_DST);
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let module = pipeline::module(
            device,
            "palette",
            include_str!("../shaders/bar.wgsl").into(),
        );
        let kernel = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("palette"),
            layout: None,
            module: &module,
            entry_point: Some("integrate"),
            compilation_options: Default::default(),
            cache: None,
        });
        let compute = pipeline::compute(
            device,
            &kernel,
            &[
                (0, pipeline::tex(&self.scalars)),
                (1, pipeline::sampler(&sampler)),
                (2, pipeline::buf(&uniform)),
                (3, pipeline::buf(&heat)),
            ],
            64 * depth as u32,
        );
        pose.upload(self, &uniform);
        let static_mask = crate::field::Field::new(
            device,
            "obstacles fixes",
            self.grid.dims,
            wgpu::TextureFormat::R8Unorm,
            wgpu::TextureDimension::D3,
            false,
        );
        let (pressure_cycle, pressure_weights) = self.paddle_pressure();
        let wall = self.paddle_wall(&uniform, &static_mask, &sampler);
        let species_transport = self
            .species()
            .map(|s| s.paddle_transport(self, &static_mask, &uniform));
        self.paddle = Some(Paddle {
            species_transport,
            wall,
            pressure_cycle,
            pressure_weights,
            static_mask,
            draw: None,
            runoff: Default::default(),
            motion_start: None,
            pose,
            uniform,
            heat,
            compute,
        });
        self.refresh_paddle_mask()
    }
    /// Advance the blade by one bounded 1/60 s motion sample toward the target.
    /// Hosts issue structural commands between steps while the tool is being dragged.
    pub fn move_paddle(&mut self, center: [f64; 3], angle: f64) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        let paddle = self.paddle.as_ref().ok_or("Palette absente")?;
        let old = paddle
            .motion_start
            .filter(|(tick, _)| *tick == self.step_count)
            .map_or(paddle.pose, |(_, start)| start);
        let mut pose = old.target(center, angle)?;
        // One structural command advances one C74 motion sample.
        let dt = crate::sim::SIMULATION_DT;

        let delta: [f64; 3] = std::array::from_fn(|i| pose.center[i] - old.center[i]);
        let length = delta.iter().map(|v| v * v).sum::<f64>().sqrt();
        let travel = (0.9 * dt).min(0.4 * self.grid.cell_size);
        let radius = pose.half.iter().map(|v| v * v).sum::<f64>().sqrt();
        let rotation = (1.2 * dt).min(0.4 * self.grid.cell_size / radius);
        let spin = (pose.angle - old.angle).clamp(-rotation, rotation);
        pose.angle = old.angle + spin;
        let velocity = delta.map(|v| v * if length > travel { travel / length } else { 1. } / dt);
        pose.center = std::array::from_fn(|i| old.center[i] + dt * velocity[i]);
        let speed = [velocity[0], velocity[1], velocity[2], spin / dt].map(|v| v as f32);
        self.queue
            .write_buffer(&paddle.uniform, 48, bytemuck::cast_slice(&speed));
        pose.upload(self, &paddle.uniform);
        let paddle = self.paddle.as_mut().unwrap();
        paddle.motion_start = Some((self.step_count, old));
        paddle.pose = pose;
        self.refresh_paddle_mask()
    }
    pub fn remove_paddle(&mut self) -> Result<(), String> {
        if self.disposed {
            return Err("Core détruit".into());
        }
        self.paddle = None;
        self.refresh_paddle_mask()
    }
}

#[cfg(test)]
#[path = "bar/metal.rs"]
mod metal;
