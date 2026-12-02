//! C77 reference in world metres and simulated seconds. The Bois recipe uses fuel brushes.
use super::{
    brushes::{MAX_BRUSHES, power},
    smoothstep,
};
use crate::{
    grid::Grid,
    recipe::{Brush, Shape},
    render::camera::V3,
    sim::SIMULATION_DT,
};
use serde::{Deserialize, Serialize};

pub const BOIS_RATE: f64 = 36.;
pub const MAX_EMBERS: u32 = 4096;
#[derive(Clone, Copy)]
pub struct Profile {
    pub life_min: f64,
    pub life_max: f64,
    pub fall: f64,
    pub radius: f64,
    pub kick: f64,
    pub cooling: f64,
    pub intensity: f64,
}
pub const BOIS: Profile = Profile {
    life_min: 0.9,
    life_max: 2.8,
    fall: 0.35,
    radius: 0.0019,
    kick: 0.7,
    cooling: 0.45,
    intensity: 22.,
};
pub const CABANE: Profile = Profile {
    life_min: 1.4,
    life_max: 4.,
    fall: 0.18,
    radius: 0.0022,
    kick: 1.3,
    cooling: 0.3,
    intensity: 30.,
};
#[derive(Clone, Copy)]
pub struct WoodBox {
    pub offset: [u32; 3],
    pub dims: [u32; 3],
}
impl WoodBox {
    pub fn from_mask(grid: &Grid, combustible: &[u8]) -> Option<Self> {
        let mut lo = grid.dims;
        let mut hi = [0; 3];
        let [nx, ny, _] = grid.dims;
        for (index, &v) in combustible.iter().enumerate() {
            if v <= 127 {
                continue;
            }
            let i = index as u32;
            for (axis, c) in [i % nx, i / nx % ny, i / (nx * ny)].into_iter().enumerate() {
                lo[axis] = lo[axis].min(c);
                hi[axis] = hi[axis].max(c);
            }
        }
        if lo == grid.dims {
            return None;
        }
        let offset = lo.map(|x| x.saturating_sub(1));
        Some(Self {
            offset,
            dims: std::array::from_fn(|i| (hi[i] + 2).min(grid.dims[i]) - offset[i]),
        })
    }
}
pub fn capacity(rate: f64) -> Result<u32, String> {
    profile_capacity(rate, BOIS)
}
pub fn profile_capacity(rate: f64, profile: Profile) -> Result<u32, String> {
    if !rate.is_finite() || !(0. ..=1000.).contains(&rate) {
        return Err("Débit de braises invalide".into());
    }
    if rate == 0. {
        return Ok(0);
    }
    let count =
        ((rate * (profile.life_max + 4. * SIMULATION_DT)).ceil() as u32 + 1).next_multiple_of(64);
    if count > MAX_EMBERS {
        return Err("Capacité de braises dépassée".into());
    }
    Ok(count)
}

pub fn window(step: u32, rate: f64, capacity: u32) -> [u32; 2] {
    if capacity == 0 {
        return [0, 0];
    }
    let births = |n: u64| (n as f64 * rate * SIMULATION_DT + 1e-9).floor() as u64;
    let before = births(u64::from(step));
    [
        (before % u64::from(capacity)) as u32,
        (births(u64::from(step) + 1) - before) as u32,
    ]
}

fn pcg(value: u32) -> u32 {
    let state = value.wrapping_mul(747796405).wrapping_add(2891336453);
    let word = ((state >> ((state >> 28) + 4)) ^ state).wrapping_mul(277803737);
    (word >> 22) ^ word
}
fn random(seed: u32) -> impl FnMut() -> f64 {
    let mut state = seed;
    move || {
        state = pcg(state);
        f64::from(((state as f32) * 2f32.powi(-32)).min(1. - 2f32.powi(-24)))
    }
}
pub fn traits(slot: u32) -> [f64; 4] {
    profile_traits(slot, BOIS)
}
pub fn profile_traits(slot: u32, p: Profile) -> [f64; 4] {
    let mut draw = random(pcg(slot.wrapping_add(0x5bd1e995)));
    [
        p.life_min + (p.life_max - p.life_min) * draw().powi(2),
        p.fall * (0.5 + draw()),
        p.radius * (0.45 + 1.1 * draw().powi(3)),
        draw(),
    ]
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Ember {
    pub position: V3,
    pub age: f64,
    pub velocity: V3,
    pub temperature: f64,
}
pub const DEAD: Ember = Ember {
    position: [0.; 3],
    age: -1.,
    velocity: [0.; 3],
    temperature: 0.,
};
pub type Source = [[f32; 4]; 3];
pub fn sources(brushes: &[Brush]) -> Vec<Source> {
    let fuel: Vec<_> = brushes
        .iter()
        .filter(|b| power(b) > 0.)
        .take(MAX_BRUSHES)
        .collect();
    let total = fuel.iter().map(|b| power(b)).sum::<f64>();
    let mut cumulative = 0.;
    fuel.iter()
        .enumerate()
        .map(|(i, b)| {
            cumulative += power(b) / total;
            let [x, y, z] = b.a.map(|v| v as f32);
            let [bx, by, bz] = if b.shape == Shape::Sphere { b.a } else { b.b }.map(|v| v as f32);
            [
                [x, y, z, b.radius as f32],
                [
                    bx,
                    by,
                    bz,
                    match b.shape {
                        Shape::Sphere => 0.,
                        Shape::Capsule => 1.,
                        Shape::Box => 2.,
                    },
                ],
                [
                    if i + 1 == fuel.len() {
                        1.
                    } else {
                        cumulative as f32
                    },
                    b.softness as f32,
                    0.,
                    0.,
                ],
            ]
        })
        .collect()
}
pub trait Fields {
    fn wood_emission(&self, _cell: [u32; 3]) -> f64 {
        0.
    }
    fn velocity(&self, p: V3) -> V3;
    fn scalars(&self, p: V3) -> [f64; 4];
    fn solid(&self, p: V3) -> f64;
    /// Centred, repeat-sampled noise at texture coordinates.
    fn noise(&self, uv: V3) -> V3;
}
fn length(v: V3) -> f64 {
    v.iter().map(|n| n * n).sum::<f64>().sqrt()
}
fn direction(r0: f64, r1: f64, lift: f64) -> V3 {
    let y = 2. * r0 - 1.;
    let radial = (1. - y * y).max(0.).sqrt();
    let (sin, cos) = (r1 * std::f64::consts::TAU).sin_cos();
    let d = [radial * cos, y + lift, radial * sin];
    d.map(|x| x / length(d).max(1e-6))
}
pub fn birth(slot: u32, step: u32, brushes: &[Source], grid: &Grid, fields: &impl Fields) -> Ember {
    profile_birth(slot, step, brushes, grid, fields, BOIS, None)
}
pub fn profile_birth(
    slot: u32,
    step: u32,
    brushes: &[Source],
    grid: &Grid,
    fields: &impl Fields,
    profile: Profile,
    wood: Option<WoodBox>,
) -> Ember {
    let mut draw = random(pcg(slot.wrapping_add(pcg(step))));
    let from_wood = draw() < 0.85;
    let selected = wood.filter(|_| from_wood);
    if selected.is_none() && brushes.is_empty() {
        return DEAD;
    }
    let low = grid.origin();
    for _ in 0..8 {
        let r: [f64; 5] = std::array::from_fn(|_| draw());
        let accept = draw();
        let (position, valid) = if let Some(b) = selected {
            let cell: [u32; 3] = std::array::from_fn(|i| {
                b.offset[i] + ((r[i] * f64::from(b.dims[i])) as u32).min(b.dims[i] - 1)
            });
            let d = direction(r[3], r[4], 0.5);
            let p = std::array::from_fn(|i| {
                low[i] + (f64::from(cell[i]) + 0.5 + 1.6 * d[i]) * grid.cell_size
            });
            (
                p,
                fields.wood_emission(cell) > 0.001 && fields.scalars(p)[1] > 0.3,
            )
        } else {
            let [a, b, info] = brushes
                .iter()
                .find(|s| r[0] < f64::from(s[2][0]))
                .unwrap()
                .map(|v| v.map(f64::from));
            let position = if b[3] > 1.5 {
                [
                    a[0] + (r[1] * 2. - 1.) * b[0],
                    a[1] + r[4] * (b[1] + a[3] + info[1]),
                    a[2] + (r[2] * 2. - 1.) * b[2],
                ]
            } else {
                let d = direction(r[2], r[3], 0.35);
                let distance = (a[3] + info[1] * (2. * r[4] - 1.)).max(0.);
                std::array::from_fn(|i| a[i] + (b[i] - a[i]) * r[1] + d[i] * distance)
            };
            (
                position,
                accept < smoothstep(0.3, 2., fields.scalars(position)[3]),
            )
        };
        if (0..3).any(|i| position[i] <= low[i] || position[i] >= low[i] + grid.world_size[i])
            || !valid
            || fields.solid(position) > 0.5
        {
            continue;
        }
        let gas = fields.velocity(position);
        let d = direction(r[3], r[1], 0.8);
        return Ember {
            position,
            age: 0.,
            velocity: std::array::from_fn(|i| 0.6 * gas[i] + profile.kick * (0.4 + r[0]) * d[i]),
            temperature: 1350. + 400. * r[4],
        };
    }
    DEAD
}
pub fn step(ember: Ember, slot: u32, grid: &Grid, fields: &impl Fields) -> Ember {
    profile_step(ember, slot, grid, fields, BOIS)
}
pub fn profile_step(
    ember: Ember,
    slot: u32,
    grid: &Grid,
    fields: &impl Fields,
    profile: Profile,
) -> Ember {
    if ember.age < 0. {
        return DEAD;
    }
    let low = grid.origin();
    let outside = |p: V3| {
        length(std::array::from_fn(|i| {
            (p[i] - low[i] - grid.world_size[i])
                .max(if i == 1 { 0. } else { low[i] - p[i] })
                .max(0.)
        }))
    };
    let blocked = |p| outside(p) == 0. && fields.solid(p) > 0.5;
    let [life, fall, _, phase] = profile_traits(slot, profile);
    let dt = SIMULATION_DT;
    let p = ember.position;
    let weight = (-outside(p) / 0.6).exp();
    let gas = fields.velocity(p);
    let noise = fields.noise(p.map(|x| x * 1.7 + phase));
    let mut velocity: V3 = std::array::from_fn(|i| {
        let target = gas[i] * weight - if i == 1 { fall } else { 0. };
        ember.velocity[i]
            + (target - ember.velocity[i]) * (1. - (-7. * dt).exp())
            + noise[i] * 13. * dt
    });
    let factor = (12. / length(velocity).max(1e-6)).min(1.);
    velocity = velocity.map(|x| x * factor);
    let mut position = std::array::from_fn(|i| p[i] + velocity[i] * dt);
    if position[1] < low[1] {
        position[1] = low[1];
        velocity = [0.; 3];
    }
    if blocked(position) {
        if blocked(p) {
            return DEAD;
        }
        position = p;
        velocity = [0.; 3];
    }
    let shelter = 1. - 0.85 * smoothstep(0.2, 1., fields.scalars(position)[1] * weight);
    let temperature = 450. + (ember.temperature - 450.) * (-profile.cooling * dt * shelter).exp();
    let age = ember.age + dt;
    if age >= life || temperature <= 800. {
        DEAD
    } else {
        Ember {
            position,
            velocity,
            temperature,
            age,
        }
    }
}

/// Radiance before distribution across the projected streak and soot attenuation.
pub fn radiance(e: Ember, slot: u32) -> f64 {
    profile_radiance(e, slot, BOIS)
}
pub fn profile_radiance(e: Ember, slot: u32, profile: Profile) -> f64 {
    if e.age < 0. {
        return 0.;
    }
    let [life, _, _, phase] = profile_traits(slot, profile);
    let heat = ((e.temperature - 800.) / 950.).max(0.);
    let fade = smoothstep(0., 0.06, e.age) * (1. - smoothstep(life * 0.65, life, e.age));
    profile.intensity
        * heat.powf(2.2)
        * fade
        * (0.8 + 0.2 * (e.age * (9. + 14. * phase) + phase * 40.).sin())
}
pub fn transmission(eye: V3, p: V3, grid: &Grid, soot: impl Fn(V3) -> f64, extinction: f64) -> f64 {
    let delta: V3 = std::array::from_fn(|i| p[i] - eye[i]);
    let distance = length(delta);
    if distance < 1e-6 {
        return 1.;
    }
    let dir = delta.map(|x| x / distance);
    let low = grid.origin();
    let (mut near, mut far) = (0f64, distance);
    for i in 0..3 {
        let d = if dir[i].abs() < 1e-6 { 1e-6 } else { dir[i] };
        let a = (low[i] - eye[i]) / d;
        let b = (low[i] + grid.world_size[i] - eye[i]) / d;
        near = near.max(a.min(b));
        far = far.min(a.max(b));
    }
    let ds = (far - near).max(0.) / 16.;
    let depth: f64 = (0..16)
        .map(|i| {
            let t = near + (f64::from(i) + 0.5) * ds;
            soot(std::array::from_fn(|j| eye[j] + t * dir[j])).max(0.) * ds
        })
        .sum();
    (-extinction * depth).exp()
}

/// Sample a C77 streak at a pixel centre. Positive depth is distance on the view axis.
pub fn streak_radiance(
    e: Ember,
    slot: u32,
    camera: &crate::render::Camera,
    size: [u32; 2],
    pixel: [u32; 2],
    scene_z: f64,
    transmission: f64,
) -> V3 {
    use crate::render::camera::{dot, sub};
    let [forward, right, up] = camera.basis();
    let rel = sub(e.position, camera.pose.position);
    let z = dot(rel, forward);
    if e.age < 0. || e.temperature <= 800. || z < camera.near || z > camera.far {
        return [0.; 3];
    }
    let tangent = (camera.pose.fov.to_radians() / 2.).tan();
    let metre_per_pixel = 2. * z * tangent / f64::from(size[1]);
    let xy = [dot(rel, right), dot(rel, up)];
    let drift = [right, up]
        .map(|axis| (dot(e.velocity, axis) - dot(rel, axis) * dot(e.velocity, forward) / z) / 150.);
    let streak = drift[0].hypot(drift[1]);
    let axis = if streak > 1e-6 {
        drift.map(|x| x / streak)
    } else {
        [0., 1.]
    };
    let radius = traits(slot)[2];
    let half = radius.max(1.1 * metre_per_pixel);
    let along = half + 0.5 * streak;
    let dx = (f64::from(pixel[0]) + 0.5 - 0.5 * f64::from(size[0])) * metre_per_pixel - xy[0];
    let dy = ((0.5 - camera.framing_offset) * f64::from(size[1]) - f64::from(pixel[1]) - 0.5)
        * metre_per_pixel
        - xy[1];
    let across = (dx * axis[1] - dy * axis[0]) / half;
    let axial = (dx * axis[0] + dy * axis[1]) / half;
    let straight = along / half - 1.;
    let cap = axial - axial.clamp(-straight, straight);
    let profile = (1. - across * across - cap * cap).max(0.).powi(2);
    if profile == 0. {
        return [0.; 3];
    }
    let energy = (radius / half).powi(2) * (half / along).max(0.35);
    let visible = ((scene_z - z) / (2. * half) + 0.5).clamp(0., 1.);
    let entry = (((e.temperature - 800.) / 5700.).clamp(0., 1.) * 255.).round();
    super::chromaticity(800. + entry * 5700. / 255.)
        .map(|v| v * radiance(e, slot) * profile * visible * energy * transmission)
}
