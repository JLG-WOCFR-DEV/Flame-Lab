//! Independent pass-by-pass mirror of sim.wgsl / FlameSolver.ts.
//! Arithmetic uses f64; every RGBA16F and R32F store rounds like the GPU field.
use super::stabilizers::{
    SPONGE_TOP_SCALE, Stabilizers, side_distance, sponge_factor, sponge_ramp, top_distance,
};
use super::{brushes, coord, hierarchy, ix, number, smoothstep, v_cycle};
#[cfg(not(target_arch = "wasm32"))]
use crate::bar::{PaddleShape, Pose};
use crate::{
    grid::Grid,
    recipe::{Brush, Recipe},
    sim::SIMULATION_DT,
};
type V3 = [f64; 3];
pub type V4 = [f64; 4];
fn add(a: V3, b: V3) -> V3 {
    std::array::from_fn(|i| a[i] + b[i])
}
fn sub(a: V3, b: V3) -> V3 {
    std::array::from_fn(|i| a[i] - b[i])
}
fn mul(a: V3, b: f64) -> V3 {
    a.map(|v| v * b)
}
fn xyz(a: V4) -> V3 {
    [a[0], a[1], a[2]]
}
fn length(a: V3) -> f64 {
    a.iter().map(|v| v * v).sum::<f64>().sqrt()
}
fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn half_store(v: V4) -> V4 {
    v.map(|x| half::f16::from_f32(x as f32).to_f64())
}
fn sample(data: &[V4], d: [usize; 3], uv: V3, repeat: bool) -> V4 {
    let p = std::array::from_fn::<_, 3, _>(|a| uv[a] * d[a] as f64 - 0.5);
    let base = p.map(|v| v.floor() as i64);
    let f = p.map(|v| v - v.floor());
    let mut taps = [[0.0; 4]; 8];
    for (o, tap) in taps.iter_mut().enumerate() {
        let c = std::array::from_fn(|a| {
            let raw = base[a] + ((o >> a) & 1) as i64;
            if repeat {
                raw.rem_euclid(d[a] as i64) as usize
            } else {
                raw.clamp(0, d[a] as i64 - 1) as usize
            }
        });
        *tap = data[ix(d, c)];
    }
    let mix = |a: f64, b: f64, t: f64| a + (b - a) * t;
    std::array::from_fn(|a| {
        mix(
            mix(
                mix(taps[0][a], taps[1][a], f[0]),
                mix(taps[2][a], taps[3][a], f[0]),
                f[1],
            ),
            mix(
                mix(taps[4][a], taps[5][a], f[0]),
                mix(taps[6][a], taps[7][a], f[0]),
                f[1],
            ),
            f[2],
        )
    })
}
fn neighbour(d: [usize; 3], c: [usize; 3], axis: usize, dir: i32) -> ([usize; 3], bool) {
    let raw = c[axis] as i32 + dir;
    let mut n = c;
    n[axis] = raw.clamp(0, d[axis] as i32 - 1) as usize;
    (n, raw != n[axis] as i32)
}
fn bed_factor(bed: &[u8; 256], source: &Brush, p: V3) -> f64 {
    let [x, z] = [0, 2].map(|a| {
        (((p[a] - source.a[a]) / (2. * source.b[a].max(1e-5)) + 0.5) * 16. - 0.5).clamp(0., 15.)
    });
    let cell = |x: usize, z: usize| f64::from(bed[z.min(15) * 16 + x.min(15)]) / 255.;
    let row = |z| cell(x as usize, z) * (1. - x.fract()) + cell(x as usize + 1, z) * x.fract();
    row(z as usize) * (1. - z.fract()) + row(z as usize + 1) * z.fract()
}
// The TSL tool graphs round normalized texel coordinates before the world transform.
fn tool_cell_world(cell: [usize; 3], dims: [usize; 3], size: V3, origin: V3) -> V3 {
    std::array::from_fn(|axis| {
        let uv = (cell[axis] as f32 + 0.5) * (dims[axis] as f32).recip();
        f64::from(uv.mul_add(size[axis] as f32, origin[axis] as f32))
    })
}

fn paddle_confinement(velocity: V3, gradient: V3, curl: V3, spatial_dt: f32, strength: f32) -> V3 {
    let gradient = gradient.map(|v| v as f32);
    let norm = gradient.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-5);
    let normal = gradient.map(|x| x / norm);
    std::array::from_fn(|axis| {
        let j = (axis + 1) % 3;
        let k = (axis + 2) % 3;
        let rotation = normal[j] * curl[k] as f32 - normal[k] * curl[j] as f32;
        f64::from((rotation * spatial_dt).mul_add(strength, velocity[axis] as f32))
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn reaction_sphere_weight(
    slot: &[f32],
    cell: [usize; 3],
    cell_scale: [f32; 3],
    origin: [f32; 3],
) -> f64 {
    // Match the contracted Metal texel-to-source transform and dot product.
    let [x, y, z] = std::array::from_fn(|i| {
        (cell[i] as f32 + 0.5).mul_add(cell_scale[i], origin[i] - slot[4 + i])
    });
    let squared = z.mul_add(z, y.mul_add(y, x * x));
    let base = squared.max(f32::MIN_POSITIVE);

    // A compensated Newton step removes the double rounding of sqrt().recip().
    let inverse = base.sqrt().recip();
    let product = base * inverse;
    let tail = base.mul_add(inverse, -product);
    let residual = (-product).mul_add(inverse, 1.);
    let residual = (-tail).mul_add(inverse, residual);
    let inverse = (0.5 * inverse).mul_add(residual, inverse);

    let distance = squared.mul_add(inverse, -slot[7]);
    let width = slot[11];
    let t = ((distance + 0.5 * width) * width.recip()).clamp(0., 1.);
    f64::from((-(t * t)).mul_add(3. - 2. * t, 1.))
}

fn sphere_weight(slot: &[f32], point: V3) -> f64 {
    let delta = std::array::from_fn::<_, 3, _>(|i| point[i] as f32 - slot[4 + i]);
    let squared = delta.iter().map(|x| x * x).sum::<f32>();
    let inverse_length = squared.max(f32::MIN_POSITIVE).sqrt().recip();
    let distance = squared.mul_add(inverse_length, -slot[7]);
    let width = slot[11];
    let t = ((distance + 0.5 * width) / width).clamp(0., 1.);
    f64::from(1. - t * t * (3. - 2. * t))
}

fn packed_weight(slot: &[f32], p: V3) -> f64 {
    if slot[2] < 0.5 {
        return 0.0;
    }
    let shape = match slot[1] as u8 {
        0 => crate::recipe::Shape::Sphere,
        1 => crate::recipe::Shape::Capsule,
        _ => crate::recipe::Shape::Box,
    };
    let a = std::array::from_fn(|i| f64::from(slot[4 + i]));
    let b = std::array::from_fn(|i| f64::from(slot[8 + i]));
    let soft = f64::from(slot[11]);
    1.0 - smoothstep(
        -soft / 2.0,
        soft / 2.0,
        brushes::distance(shape, a, b, f64::from(slot[7]), p),
    )
}
fn react_oxygen(cell: V4, p: &serde_json::Value, dt: f64) -> V4 {
    let k = |key| number(p, key);
    let q = k("oxygenDemand").max(1e-6);
    let [mut fuel, mut heat, mut soot, deficit] = cell.map(|v| v.max(0.));
    let gate = smoothstep(
        k("ignitionHeat"),
        k("ignitionHeat") + k("ignitionWidth"),
        heat,
    );
    let burn =
        (fuel * (1. - (-k("burnRate") * gate * dt).exp())).min((1. - deficit.clamp(0., 1.)) / q);
    fuel -= burn;
    heat += k("heatRelease") * burn;
    let spent = (deficit + q * burn).min(1.);
    let formed = fuel * (1. - (-k("sootFormation") * gate * spent * dt).exp());
    fuel -= formed;
    soot += k("sootYield") * (burn + formed);
    heat = heat / (1. + 3. * k("radiativeCooling") * heat.powi(3) * dt).cbrt()
        * (-k("linearCooling") * dt).exp();
    let oxidation = k("sootOxidation")
        * smoothstep(k("sootOxidationHeat"), k("sootOxidationHeat") + 0.4, heat)
        * (1. - spent);
    soot *= (-(k("sootDissipation") + oxidation) * dt).exp();
    fuel *= (-k("fuelDissipation") * dt).exp();
    [
        fuel.min(4.),
        heat.min(4.),
        soot.min(4.),
        if dt > 0. { burn / dt } else { 0. },
    ]
}
pub struct Solver {
    pub grid: Grid,
    pub recipe: Recipe,
    pub scalars: Vec<V4>,
    pub velocity: Vec<V4>,
    pub pressure: Vec<super::Level>,
    pub mask: Vec<u8>,
    pub wet_bed: Option<[u8; 256]>,
    noise: Vec<V4>,
    pub steps: u32,
    tools: Vec<Brush>,
    #[cfg(not(target_arch = "wasm32"))]
    paddle: Option<Pose>,
    #[cfg(not(target_arch = "wasm32"))]
    static_mask: Vec<u8>,
}
impl Solver {
    /// C81b. Paired signed face fluxes share the receiving cell's free capacity.
    fn transport_deficit(&self, i: usize, curl: &[V4], mix: f64, dt_over_h: f64) -> f64 {
        let d = self.pressure[0].dims;
        let flags = self.recipe.boundary.flags();
        let solid = &self.pressure[0].solid;
        let velocity = &self.velocity;
        if solid[i] > 0.5 {
            return 1.;
        }
        let c = coord(d, i);
        let dc = velocity[i][3].clamp(0., 1.);
        let cap = 1. / 6. - mix;
        let mut delta = 0.;
        for a in 0..3 {
            for dir in [-1, 1] {
                let (nc, out) = neighbour(d, c, a, dir);
                let j = ix(d, nc);
                if out {
                    if !(a == 1 && dir < 0) && flags[usize::from(a != 1)] > 0.5 {
                        delta -= (velocity[i][a] * f64::from(dir) * dt_over_h).clamp(0., cap) * dc;
                    }
                } else if solid[j] <= 0.5 {
                    let dn = velocity[j][3].clamp(0., 1.);
                    let face = (velocity[i][a] + velocity[j][a]) * 0.5 * f64::from(dir);
                    let cfl = (face * dt_over_h).clamp(-cap, cap);
                    let flux = if cfl > 0. {
                        (cfl * dc).min(cap * (1. - dn))
                    } else {
                        -(-cfl * dn).min(cap * (1. - dc))
                    };
                    delta +=
                        mix * (curl[i][3].min(curl[j][3]) / 8.).clamp(0., 1.) * (dn - dc) - flux;
                }
            }
        }
        (dc + delta).clamp(0., 1.)
    }

    pub fn new(recipe: Recipe, grid: Grid) -> Self {
        let mask = brushes::rasterize(&grid, &recipe.solids);
        let solid = mask
            .iter()
            .map(|v| if *v > 127 { 1.0 } else { 0.0 })
            .collect::<Vec<_>>();
        let pressure = hierarchy(grid.dims.map(|v| v as usize), &solid);
        let n = grid.cell_count;
        let noise = super::noise_volume()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|v| std::array::from_fn(|i| f64::from(v[i]) / 255.0))
            .collect();
        Self {
            grid,
            recipe,
            #[cfg(not(target_arch = "wasm32"))]
            static_mask: mask.clone(),
            mask,
            #[cfg(not(target_arch = "wasm32"))]
            paddle: None,
            pressure,
            noise,
            scalars: vec![[0.0; 4]; n],
            velocity: vec![[0.0; 4]; n],
            steps: 0,
            tools: vec![],
            wet_bed: None,
        }
    }
    pub fn set_tool_brushes(&mut self, tools: &[Brush]) {
        self.tools = tools
            .iter()
            .take(8 - self.recipe.brushes.len())
            .cloned()
            .collect();
    }
    pub fn set_obstacle_mask(&mut self, mask: &[u8]) {
        assert!(mask.is_empty() || mask.len() == self.grid.cell_count);
        self.mask = brushes::rasterize(&self.grid, &self.recipe.solids);
        for (a, b) in self.mask.iter_mut().zip(mask) {
            *a = (*a).max(*b);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.static_mask.clone_from(&self.mask);
            self.rasterize_paddle();
        }
        self.refresh_pressure_mask();
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub fn set_paddle(
        &mut self,
        paddle: Option<(PaddleShape, [f64; 3], f64)>,
    ) -> Result<(), String> {
        let pose = paddle
            .map(|(shape, center, angle)| Pose::new(&self.grid, shape, center, angle))
            .transpose()?;
        if self.paddle.is_none() {
            self.static_mask.clone_from(&self.mask);
        }
        self.paddle = pose;
        self.mask.clone_from(&self.static_mask);
        self.rasterize_paddle();
        self.refresh_pressure_mask();
        Ok(())
    }
    #[cfg(not(target_arch = "wasm32"))]
    fn rasterize_paddle(&mut self) {
        if let Some(pose) = self.paddle {
            pose.mask(&self.grid, &mut self.mask);
        }
    }
    fn refresh_pressure_mask(&mut self) {
        let solid = self
            .mask
            .iter()
            .map(|v| if *v > 127 { 1.0 } else { 0.0 })
            .collect::<Vec<_>>();
        #[cfg(not(target_arch = "wasm32"))]
        let levels = if let Some(pose) = self.paddle {
            let base: Vec<f32> = self
                .static_mask
                .iter()
                .map(|v| f32::from(*v > 127))
                .collect();
            let mut levels = hierarchy(self.grid.dims.map(|v| v as usize), &base);
            levels[0].solid = solid;
            for (index, level) in levels.iter_mut().enumerate().skip(1) {
                pose.cover_coarse(&self.grid, index, level);
            }
            levels
        } else {
            hierarchy(self.grid.dims.map(|v| v as usize), &solid)
        };
        #[cfg(target_arch = "wasm32")]
        let levels = hierarchy(self.grid.dims.map(|v| v as usize), &solid);
        for (a, b) in self.pressure.iter_mut().zip(levels) {
            a.solid = b.solid;
            a.paddle_weights = b.paddle_weights;
        }
    }
    pub fn reset(&mut self) {
        self.scalars.fill([0.0; 4]);
        self.velocity.fill([0.0; 4]);
        for l in &mut self.pressure {
            l.a.fill(0.0);
            l.b.fill(0.0);
            l.rhs.fill(0.0);
        }
        self.steps = 0;
        self.wet_bed = None;
    }
    /// Public step: an installed paddle selects the paddle force arithmetic, as the GPU
    /// selects its paddle pipelines.
    pub fn step(&mut self) {
        #[cfg(not(target_arch = "wasm32"))]
        let paddle_forces = self.paddle.is_some();
        #[cfg(target_arch = "wasm32")]
        let paddle_forces = false;
        self.step_inner(paddle_forces, |_| {});
    }

    /// Gas-force arithmetic used by the paddle pipeline. Wall coverage is supplied separately.
    pub fn step_with_paddle_forces(&mut self, paddle_forces: bool) {
        self.step_inner(paddle_forces, |_| {});
    }

    /// Step while exposing the advected fields to a test probe.
    #[cfg(all(test, not(target_arch = "wasm32")))]
    pub(crate) fn step_with_advection(&mut self, paddle_forces: bool, inspect: impl FnOnce(&[V4])) {
        self.step_inner(paddle_forces, inspect);
    }

    fn step_inner(&mut self, paddle_forces: bool, inspect: impl FnOnce(&[V4])) {
        let d = self.grid.dims.map(|v| v as usize);
        let n = self.grid.cell_count;
        let h = self.grid.cell_size as f32 as f64;
        let size = self.grid.world_size.map(|v| v as f32 as f64);
        let origin = self.grid.origin().map(|v| v as f32 as f64);
        let dt = SIMULATION_DT as f32 as f64;
        let time = (self.steps as f32 * SIMULATION_DT as f32) as f64;
        let flags = self.recipe.boundary.flags();
        let solid = &self.pressure[0].solid;
        let mask = &self.mask;
        #[cfg(not(target_arch = "wasm32"))]
        let mask = self.paddle.as_ref().map_or(mask, |_| &self.static_mask);
        let mask = mask
            .iter()
            .map(|v| [f64::from(*v) / 255.0, 0.0, 0.0, 0.0])
            .collect::<Vec<_>>();
        let uv = |c: [usize; 3]| std::array::from_fn(|a| (c[a] as f64 + 0.5) / d[a] as f64);
        let world = |uv: V3| std::array::from_fn(|a| origin[a] + uv[a] * size[a]);
        let backtrace = |uv: V3| {
            let v0 = xyz(sample(&self.velocity, d, uv, false));
            let mid = std::array::from_fn(|a| uv[a] - v0[a] / size[a] * dt * 0.5);
            let v1 = xyz(sample(&self.velocity, d, mid, false));
            let back = std::array::from_fn(|a| uv[a] - v1[a] / size[a] * dt);
            let blocked = sample(&mask, d, back, false)[0] > 0.5;
            #[cfg(not(target_arch = "wasm32"))]
            let blocked = blocked
                || self
                    .paddle
                    .is_some_and(|pose| pose.blade_distance(world(back).map(|v| v as f32)) < 0.);
            if blocked { uv } else { back }
        };
        let inside = |back: V3| {
            let margin = 0.5 / *d.iter().max().unwrap() as f64;
            let side = back[0] < -margin
                || back[0] > 1.0 + margin
                || back[2] < -margin
                || back[2] > 1.0 + margin;
            1.0 - (if side { flags[1] } else { 0.0 }).max(if back[1] > 1.0 + margin {
                flags[0]
            } else {
                0.0
            })
        };
        // curl, RK2 transport, bounded MacCormack.
        let curl: Vec<V4> = (0..n)
            .map(|i| {
                let c = coord(d, i);
                let diff = |a| {
                    sub(
                        xyz(self.velocity[ix(d, neighbour(d, c, a, 1).0)]),
                        xyz(self.velocity[ix(d, neighbour(d, c, a, -1).0)]),
                    )
                };
                let dx = mul(diff(0), 0.5 / h);
                let dy = mul(diff(1), 0.5 / h);
                let dz = mul(diff(2), 0.5 / h);
                let w = [dy[2] - dz[1], dz[0] - dx[2], dx[1] - dy[0]];
                half_store([w[0], w[1], w[2], length(w)])
            })
            .collect();
        let [demand, _, mix_rate] = self.recipe.oxygen().map(f64::from);
        let mix = ((1. - (-mix_rate * dt).exp()) / 6.).min(1. / 12.);
        let wind = self.recipe.wind_at(f64::from(self.steps) * SIMULATION_DT);
        let advected: Vec<V4> = (0..n)
            .map(|i| {
                let back = backtrace(uv(coord(d, i)));
                let mut value = sample(&self.scalars, d, back, false).map(|v| v * inside(back));
                if demand > 0. {
                    value[3] = self.transport_deficit(i, &curl, mix, dt / h);
                }
                half_store(value)
            })
            .collect();
        inspect(&advected);
        let corrected: Vec<V4> = (0..n)
            .map(|i| {
                let c = coord(d, i);
                let v = uv(c);
                let ahead = std::array::from_fn(|a| v[a] + self.velocity[i][a] / size[a] * dt);
                let reversed = sample(&advected, d, ahead, false);
                let back = backtrace(v);
                let base = std::array::from_fn::<_, 3, _>(|a| {
                    (back[a] * d[a] as f64 - 0.5).floor() as i32
                });
                let mut lo = [1e9_f64; 4];
                let mut hi = [-1e9_f64; 4];
                for o in 0..8 {
                    let c = std::array::from_fn(|a| {
                        (base[a] + ((o >> a) & 1)).clamp(0, d[a] as i32 - 1) as usize
                    });
                    let tap = self.scalars[ix(d, c)];
                    for a in 0..4 {
                        lo[a] = lo[a].min(tap[a]);
                        hi[a] = hi[a].max(tap[a]);
                    }
                }
                half_store(std::array::from_fn(|a| {
                    if a == 3 && demand > 0. {
                        return advected[i][3];
                    }
                    (advected[i][a] + (self.scalars[i][a] - reversed[a]) * 0.5).clamp(lo[a], hi[a])
                        * inside(back)
                }))
            })
            .collect();
        let mut all = self.recipe.brushes.clone();
        all.extend(self.tools.clone());
        let packed = brushes::pack(&all, SIMULATION_DT).unwrap();
        let mut params = self.recipe.combustion.clone();
        for (_, v) in params.as_object_mut().unwrap() {
            *v = serde_json::json!(v.as_f64().unwrap() as f32 as f64);
        }
        let st = Stabilizers::from_flow(&self.recipe.flow);
        #[cfg(not(target_arch = "wasm32"))]
        let native_l_spheres = self.grid.tier == crate::grid::Tier::L
            && self.recipe.native.is_some()
            && self.wet_bed.is_none();
        #[cfg(not(target_arch = "wasm32"))]
        let (cell_scale, origin_f32) = (
            std::array::from_fn(|i| size[i] as f32 / d[i] as f32),
            origin.map(|v| v as f32),
        );
        // Source injection followed by the tested reaction mirror.
        let scalars: Vec<V4> = (0..n)
            .map(|i| {
                let cell = coord(d, i);
                let p = if self.wet_bed.is_some() {
                    tool_cell_world(cell, d, size, origin)
                } else {
                    world(uv(cell))
                };
                let mut s = corrected[i].map(|v| v.max(0.0));
                let noise = sample(
                    &self.noise,
                    [64; 3],
                    add(mul(p, 2.5), [0.0, -time * 1.7, 0.0]),
                    true,
                )[0] * 2.0
                    - 1.0;
                for (id, slot) in packed.as_chunks::<20>().0.iter().enumerate() {
                    #[cfg(target_arch = "wasm32")]
                    let w = packed_weight(slot, p);
                    #[cfg(not(target_arch = "wasm32"))]
                    let w = if native_l_spheres && slot[2] >= 0.5 && slot[1] < 0.5 {
                        reaction_sphere_weight(slot, cell, cell_scale, origin_f32)
                    } else {
                        packed_weight(slot, p)
                    };
                    let dry = if id == 0 && w > 0. {
                        self.wet_bed
                            .as_ref()
                            .map_or(1., |bed| bed_factor(bed, &all[0], p))
                    } else {
                        1.
                    };
                    let kind = slot[0];
                    if kind < 0.5 {
                        let mut fuel_weight = w;
                        if let Some(native) = &self.recipe.native
                            && w > 0.
                            && native.profiles[id][2] != 0.
                        {
                            let noise = sample(&self.noise, [64; 3], mul(p, 0.3), true)[3];
                            fuel_weight =
                                brushes::fuel_weight(&all[id], native.profiles[id], p, noise, w);
                        }
                        s[0] += f64::from(slot[16])
                            * dry
                            * fuel_weight
                            * (1.0 + noise * f64::from(slot[3])).max(0.0)
                            * dt;
                    }
                    if !(0.5..=2.5).contains(&kind) {
                        s[1] = s[1].max(f64::from(slot[17]) * w * dry);
                    }
                    if kind > 1.5 && kind < 2.5 {
                        let q = (-f64::from(slot[18]) * w * dt).exp();
                        s[0] *= q;
                        s[1] *= q;
                    }
                }
                let mut r = if demand > 0. {
                    react_oxygen(s, &params, dt)
                } else {
                    super::react(s, &params, dt)
                };
                if st.sponge_top > 0.0 {
                    let width = st.sponge_cells * SPONGE_TOP_SCALE;
                    r[2] *= sponge_factor(
                        st.sponge_top,
                        sponge_ramp(top_distance(coord(d, i), d), width),
                        dt,
                    );
                }
                half_store(r.map(|v| v * (1.0 - f64::from(solid[i]))))
            })
            .collect();
        let f = |key| number(&self.recipe.flow, key) as f32 as f64;
        let vel_b: Vec<V4> = (0..n)
            .map(|i| {
                let c = coord(d, i);
                let p = world(uv(c));
                let mut v = xyz(sample(&self.velocity, d, backtrace(uv(c)), false));
                let s = scalars[i];
                let hot = smoothstep(0.15, 0.9, s[1]);
                v[1] += (f("buoyancy") * s[1] - f("sootWeight") * s[2]) * dt;
                if st.viscosity > 0.0 {
                    let mut lap = mul(xyz(self.velocity[i]), -6.0);
                    for a in 0..3 {
                        for dir in [1, -1] {
                            let j = ix(d, neighbour(d, c, a, dir).0);
                            if solid[j] <= 0.5 {
                                lap = add(lap, xyz(self.velocity[j]));
                            }
                        }
                    }
                    v = add(v, mul(lap, st.viscosity_weight(s[1], dt, h)));
                }
                let gradient = std::array::from_fn(|a| {
                    curl[ix(d, neighbour(d, c, a, 1).0)][3]
                        - curl[ix(d, neighbour(d, c, a, -1).0)][3]
                });
                let normal = mul(gradient, 1.0 / length(gradient).max(1e-5));
                let gate = if st.gate_active() {
                    let source = packed
                        .as_chunks::<20>()
                        .0
                        .iter()
                        .filter(|slot| slot[0] < 0.5)
                        .map(|slot| packed_weight(slot, p))
                        .fold(0.0, f64::max);
                    st.gate(s[1], source, uv(c)[1] * size[1])
                } else {
                    1.0
                };
                if paddle_forces && !st.gate_active() {
                    let rotation_scale = f("vorticity") as f32
                        * (1.0 + f("vorticityFlameBoost") as f32 * hot as f32);
                    v = paddle_confinement(
                        v,
                        gradient,
                        xyz(curl[i]),
                        h as f32 * dt as f32,
                        rotation_scale,
                    );
                } else {
                    v = add(
                        v,
                        mul(
                            cross(normal, xyz(curl[i])),
                            f("vorticity") * h * (1.0 + f("vorticityFlameBoost") * hot) * gate * dt,
                        ),
                    );
                }
                let noise = sample(
                    &self.noise,
                    [64; 3],
                    add(
                        mul(p, f("turbulenceScale")),
                        [0.0, -time * f("turbulenceRise") * f("turbulenceScale"), 0.0],
                    ),
                    true,
                );
                for a in 0..3 {
                    v[a] += (noise[a] * 2.0 - 1.0) * f("turbulence") * hot * dt + wind[a] * dt;
                }
                for slot in packed.as_chunks::<20>().0 {
                    let kind = slot[0];
                    let w = if paddle_forces
                        && (0.5..1.5).contains(&kind)
                        && slot[1] < 0.5
                        && slot[2] > 0.5
                    {
                        sphere_weight(slot, tool_cell_world(c, d, size, origin))
                    } else {
                        packed_weight(slot, p)
                    };
                    let dir = std::array::from_fn::<_, 3, _>(|a| f64::from(slot[12 + a]));
                    if kind < 0.5 && slot[15] > 0.0 {
                        for a in 0..3 {
                            v[a] += (dir[a] * f64::from(slot[15]) - v[a]) * w * f64::from(slot[19]);
                        }
                    }
                    if kind > 0.5 && kind < 1.5 {
                        v = add(v, mul(dir, f64::from(slot[18]) * w * dt));
                    }
                }
                v = mul(v, (-f("drag") * dt).exp() * (1.0 - f64::from(solid[i])));
                if st.sponge_side > 0.0 {
                    let k = sponge_factor(
                        st.sponge_side,
                        sponge_ramp(side_distance(c, d), st.sponge_cells),
                        dt,
                    );
                    v[0] *= k;
                    v[2] *= k;
                }
                let deficit = if demand <= 0. {
                    0.
                } else if solid[i] > 0.5 {
                    1.
                } else {
                    (advected[i][3] + demand * dt * s[3]).clamp(0., 1.)
                };
                half_store([v[0], v[1], v[2], deficit])
            })
            .collect();
        let rhs: Vec<f32> = (0..n)
            .map(|i| {
                if solid[i] >= 0.999 {
                    return 0.0;
                }
                let c = coord(d, i);
                let side = |a, dir| {
                    let (nc, out) = neighbour(d, c, a, dir);
                    if out {
                        if (a == 1 && dir < 0)
                            || (self.recipe.native.is_some() && flags[usize::from(a != 1)] < 0.5)
                        {
                            -vel_b[i][a]
                        } else {
                            vel_b[i][a]
                        }
                    } else if solid[ix(d, nc)] > 0.5 {
                        0.0
                    } else {
                        vel_b[ix(d, nc)][a]
                    }
                };
                ((0..3).map(|a| side(a, 1) - side(a, -1)).sum::<f64>() / (2.0 * h)
                    - number(&params, "expansion") * scalars[i][3]) as f32
            })
            .collect();
        self.pressure[0].rhs = rhs;
        v_cycle(&mut self.pressure, h, flags);
        let pressure = &self.pressure[0];
        let velocity = (0..n)
            .map(|i| {
                let c = coord(d, i);
                let qc = f64::from(pressure.a[i]);
                let side = |a, dir| {
                    let (nc, out) = neighbour(d, c, a, dir);
                    if out {
                        qc * if a == 1 && dir < 0 {
                            1.0
                        } else {
                            1.0 - 2.0 * flags[usize::from(a != 1)]
                        }
                    } else if pressure.solid[ix(d, nc)] > 0.5 {
                        qc
                    } else {
                        f64::from(pressure.a[ix(d, nc)])
                    }
                };
                let mut v = std::array::from_fn::<_, 3, _>(|a| {
                    let difference = side(a, 1) - side(a, -1);
                    if paddle_forces {
                        let inverse_spacing = 1.0 / (2.0 * h as f32);
                        f64::from(
                            (-(difference as f32)).mul_add(inverse_spacing, vel_b[i][a] as f32),
                        )
                    } else {
                        vel_b[i][a] - difference / (2.0 * h)
                    }
                });
                if c[1] == 0 {
                    v[1] = v[1].max(0.0);
                }
                if self.recipe.native.is_some() {
                    for a in 0..3 {
                        if flags[usize::from(a != 1)] < 0.5 {
                            if c[a] == 0 {
                                v[a] = v[a].max(0.);
                            }
                            if c[a] + 1 == d[a] {
                                v[a] = v[a].min(0.);
                            }
                        }
                    }
                }
                v = mul(v, 1.0 - f64::from(pressure.solid[i]));
                if paddle_forces {
                    for component in &mut v {
                        let rounded = half::f16::from_f64(*component);
                        let bits =
                            rounded.to_bits() - u16::from(rounded.to_f64().abs() > component.abs());
                        *component = half::f16::from_bits(bits).to_f64();
                    }
                }
                half_store([v[0], v[1], v[2], vel_b[i][3]])
            })
            .collect();
        self.scalars = scalars;
        self.velocity = velocity;
        self.steps += 1;
    }
}

#[cfg(test)]
mod paddle_force_tests {
    use super::*;
    #[test]
    fn confinement_before_publication_at_90198() {
        let updated = paddle_confinement(
            [-0.0091552734375, 0., 0.],
            [0.65625, 16.1875, -0.9375],
            [-7.734375, -33.25, 25.8125],
            0.045f32 * (1.0f32 / 60.),
            0.5,
        );
        assert_eq!((updated[0] as f32).to_bits(), 0xb966b380);
    }

    /// `set_paddle` followed by `step()` must use the paddle forces, like the GPU pipeline.
    #[test]
    fn installed_paddle_selects_paddle_forces() {
        let recipe = crate::recipe::get("brasier").unwrap();
        let grid = recipe.grid(crate::grid::Tier::S);
        let make = || {
            let mut solver = Solver::new(recipe.clone(), grid.clone());
            solver
                .set_paddle(Some((PaddleShape::Paddle, [0., 0.9, 0.], 0.65)))
                .unwrap();
            solver
        };
        let (mut public, mut forced, mut plain) = (make(), make(), make());
        for _ in 0..3 {
            public.step();
            forced.step_with_paddle_forces(true);
            plain.step_with_paddle_forces(false);
        }
        assert_eq!(
            public.velocity, forced.velocity,
            "step() suit le pipeline palette"
        );
        assert_ne!(
            plain.velocity, forced.velocity,
            "contre-témoin : forces de palette actives"
        );
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod reaction_weight_tests {
    use super::*;
    use crate::{grid::Tier, recipe};

    #[test]
    fn native_l_torch_weights_match_metal() {
        let recipe = recipe::native("torche").unwrap();
        let grid = recipe.grid(Tier::L);
        let dims = grid.dims.map(|v| v as usize);
        let cell_scale = std::array::from_fn(|i| grid.world_size[i] as f32 / grid.dims[i] as f32);
        let origin = grid.origin().map(|v| v as f32);
        let packed = brushes::pack(&recipe.brushes, SIMULATION_DT).unwrap();
        let slot = &packed[..20];

        // Torche source, GPU capture C142g/weights.json.
        let cells = [684716, 703341, 721297, 722059];
        let actual = cells.map(|i| {
            let cell = coord(dims, i);
            let weight = reaction_sphere_weight(slot, cell, cell_scale, origin);
            (weight as f32).to_bits()
        });
        let expected = [0x3c2b9536, 0x3ed30725, 0x3ea0ae6f, 0x3eaefa17];
        assert!(
            actual == expected,
            "cellules {cells:?} : CPU {actual:08x?}, Metal {expected:08x?}"
        );
    }
}
