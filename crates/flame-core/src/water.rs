//! Native mirror of the Brasier watering session and WetFuel.
use crate::recipe::{Brush, Kind, Shape};

#[derive(Clone)]
pub(crate) struct Can {
    pub held: bool,
    pub point: [f64; 3],
    level: f64,
    remaining: f64,
}

impl Default for Can {
    fn default() -> Self {
        Self {
            held: false,
            point: [0.; 3],
            level: 0.,
            remaining: 3.2,
        }
    }
}

fn envelope(level: &mut f64, held: bool, dt: f64) -> f64 {
    let target = f64::from(held);
    let duration = if held { 0.08 } else { 0.16 };
    let moving = dt.min((target - *level).abs() * duration);
    let end = if held {
        (*level + dt / duration).min(1.)
    } else {
        (*level - dt / duration).max(0.)
    };
    let gain = ((*level + end) * 0.5 * moving + target * (dt - moving)) / dt;
    *level = end;
    gain
}

#[derive(Clone, Default)]
pub(crate) struct Bellows {
    pub held: bool,
    pub point: [f64; 3],
    pub direction: [f64; 3],
    level: f64,
}

impl Bellows {
    pub fn jet(&mut self, bed: &Brush, height: f64, dt: f64) -> Option<Brush> {
        let gain = envelope(&mut self.level, self.held, dt);
        if gain <= 0. {
            return None;
        }
        let mut jet = bed.clone();
        jet.id = "outil-souffle".into();
        jet.kind = Kind::Force;
        jet.shape = Shape::Sphere;
        jet.a = self.point;
        jet.direction = self.direction;
        jet.radius = height * 0.12;
        jet.softness = height * 0.08;
        jet.strength = height * 25. * gain;
        jet.heat = 0.;
        jet.fuel_rate = 0.;
        Some(jet)
    }
}
impl Can {
    pub fn jet(&mut self, bed: &Brush, height: f64, dt: f64) -> Option<Brush> {
        let mut gain = envelope(&mut self.level, self.held, dt);
        if self.held {
            let remaining = self.remaining;
            let available = dt.min(remaining);
            gain *= (remaining / 0.35).min(1.) * available / dt;
            self.remaining -= available;
            if available == remaining {
                self.level = 0.;
            }
        } else {
            self.remaining = 3.2;
        }
        if gain <= 0. {
            return None;
        }
        let mut jet = bed.clone();
        jet.id = "outil-eau".into();
        jet.kind = Kind::Quench;
        jet.shape = Shape::Capsule;
        jet.a = self.point;
        jet.b = self.point;
        jet.b[1] += height * 0.065;
        jet.radius = height * 0.087;
        jet.softness = height * 0.035;
        jet.strength = 14. * gain;
        jet.heat = 0.;
        jet.fuel_rate = 0.;
        Some(jet)
    }
}

#[derive(Clone)]
pub(crate) struct WetFuel {
    pub bed: [u8; 256],
    doses: [f32; 256],
    heat: [f32; 256],
    heated_at: [f64; 256],
    pub steam: Vec<Steam>,
    births: usize,
    next_steam: f64,
}
#[derive(Clone, Copy, Debug)]
pub struct Steam {
    pub point: [f64; 3],
    pub born: f64,
    pub height: f64,
    pub phase: f64,
}
impl Default for WetFuel {
    fn default() -> Self {
        Self {
            bed: [255; 256],
            doses: [0.; 256],
            heat: [1.; 256],
            heated_at: [0.; 256],
            steam: Vec::with_capacity(24),
            births: 0,
            next_steam: 0.,
        }
    }
}
impl WetFuel {
    pub fn heat_at(&self, i: usize, time: f64) -> f64 {
        let burning = f64::from(self.bed[i]) / 255.;
        burning
            + (f64::from(self.heat[i]) - burning)
                * (-(time - self.heated_at[i]).max(0.) / 14.).exp()
    }
    fn change_dose(&mut self, cell: usize, delta: f64) -> i16 {
        let old = self.bed[cell];
        self.doses[cell] = (f64::from(self.doses[cell]) + delta).clamp(0., 1.) as f32;
        self.bed[cell] = (255. * (1. - f64::from(self.doses[cell]))).round() as u8;
        i16::from(old) - i16::from(self.bed[cell])
    }
    pub fn water(&mut self, source: &Brush, jets: &[Brush], h: f64, dt: f64, time: f64) -> bool {
        let mut dried = false;
        let mut loss = 0u32;
        let mut sum = [0.; 2];
        for jet in jets.iter().filter(|j| {
            j.enabled && (j.kind == Kind::Quench || j.id == "outil-souffle") && j.strength > 0.
        }) {
            let dx = jet.b[0] - jet.a[0];
            let dz = jet.b[2] - jet.a[2];
            let radius = jet.radius + jet.softness;
            for i in 0..256 {
                let x = source.a[0] + ((i % 16) as f64 / 8. + 0.0625 - 1.) * source.b[0];
                let z = source.a[2] + ((i / 16) as f64 / 8. + 0.0625 - 1.) * source.b[2];
                if jet.id == "outil-souffle" {
                    let heat = self.heat_at(i, time);
                    if heat < 0.10 || (heat >= 1. && self.bed[i] == 255) {
                        continue;
                    }
                    let flow = crate::cpu::brushes::weight(jet, [x, source.a[1], z])
                        * (jet.strength / (h * 25.)).min(1.);
                    if flow > 0. {
                        let boosted = (heat + flow * dt * 0.85).min(1.);
                        self.heat[i] = boosted as f32;
                        self.heated_at[i] = time;
                        if boosted >= 0.48 {
                            dried |= self.change_dose(i, -flow * dt * 0.78) != 0;
                        }
                    }
                    continue;
                }
                let rx = x - jet.a[0];
                let rz = z - jet.a[2];
                let t = ((rx * dx + rz * dz) / (dx * dx + dz * dz).max(1e-9)).clamp(0., 1.);
                let dy = jet.a[1] + t * (jet.b[1] - jet.a[1]) - source.a[1];
                if dy > h * 0.22 + radius || dy < -radius {
                    continue;
                }
                let coverage =
                    (1. - ((rx - t * dx).powi(2) + (rz - t * dz).powi(2)) / radius.powi(2)).max(0.);
                let dose = coverage * jet.strength * dt / 10.;
                if dose <= 0. {
                    continue;
                }
                let heat = self.heat_at(i, time);
                self.heat[i] = (heat * (-dose * 0.42).exp()) as f32;
                self.heated_at[i] = time;
                let change = self.change_dose(i, dose) as u8;
                loss += u32::from(change);
                sum[0] += x * f64::from(change);
                sum[1] += z * f64::from(change);
            }
        }
        if loss > 0 && time >= self.next_steam {
            self.next_steam = time + 0.09;
            let index = self.births % 24;
            self.births += 1;
            let puff = Steam {
                point: [
                    sum[0] / f64::from(loss),
                    source.a[1] + source.b[1],
                    sum[1] / f64::from(loss),
                ],
                born: time,
                height: h,
                phase: self.births as f64 * 2.39996,
            };
            if index == self.steam.len() {
                self.steam.push(puff);
            } else {
                self.steam[index] = puff;
            }
        }
        dried || loss > 0
    }
}

pub(crate) struct Watering {
    pub steam_pass: crate::water_steam::SteamPass,
    pub external_tools: Vec<Brush>,
    pub studio_brushes: bool,
    pub bellows: Bellows,
    pub can: Can,
    pub wet: WetFuel,
    pub bed: wgpu::Texture,
    pub reaction: crate::pipeline::Compute,
}
impl Watering {
    pub fn new(core: &crate::sim::VolumetricCore) -> Self {
        use crate::pipeline::*;
        use wgpu::util::DeviceExt;
        let device = &core.device;
        let mut src = shader_sources(&core.grid)[0].clone();
        src.push_str(include_str!("../shaders/wet_bed.wgsl"));
        let m = module(device, "foyer mouillé", src);
        let kernel = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("réaction du foyer mouillé"),
            layout: None,
            module: &m,
            entry_point: Some("react_wet"),
            compilation_options: Default::default(),
            cache: None,
        });
        let rep = device.create_sampler(&wgpu::SamplerDescriptor {
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            ..Default::default()
        });
        let bed = device.create_texture_with_data(
            &core.queue,
            &wgpu::TextureDescriptor {
                label: Some("sécheresse du foyer"),
                size: wgpu::Extent3d {
                    width: 16,
                    height: 16,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::R8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            },
            wgpu::util::TextureDataOrder::LayerMajor,
            &[255; 256],
        );
        let bed_view = bed.create_view(&Default::default());
        let bed_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            min_filter: wgpu::FilterMode::Linear,
            mag_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let mut options = vec![0f32; 4];
        options.extend(
            core.recipe
                .native
                .as_ref()
                .map_or([[0.; 4]; 8], |o| o.profiles)
                .iter()
                .flatten(),
        );
        let profile = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("profils du foyer"),
            contents: bytemuck::cast_slice(&options),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let reaction = compute(
            device,
            &kernel,
            &[
                (0, buf(&core.sim_uniform)),
                (2, sampler(&rep)),
                (4, tex(&core.owned[2])),
                (6, tex(&core.pressure[0].solid)),
                (8, tex(&core.owned[4])),
                (9, tex(&core.scalars)),
                (12, buf(&profile)),
                (15, wgpu::BindingResource::TextureView(&bed_view)),
                (16, sampler(&bed_sampler)),
            ],
            core.grid.cell_count as u32,
        );
        Self {
            steam_pass: crate::water_steam::SteamPass::new(
                device,
                wgpu::TextureFormat::Rgba16Float,
                &core.render.scene_depth,
            ),
            external_tools: core.tool_brushes.clone(),
            studio_brushes: false,
            bellows: Default::default(),
            can: Default::default(),
            wet: Default::default(),
            bed,
            reaction,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cold_coals_stay_extinguished() {
        let recipe = crate::recipe::get("brasier").unwrap();
        let bed = &recipe.brushes[0];
        let h = recipe.world_height;
        let dt = 1. / 60.;
        let mut wet = WetFuel::default();
        let mut can = Can {
            point: bed.a,
            held: true,
            ..Default::default()
        };
        for tick in 0..150 {
            wet.water(bed, can.jet(bed, h, dt).as_slice(), h, dt, tick as f64 * dt);
        }
        let cell = 8 * 16 + 8;
        assert_eq!(wet.bed[cell], 0);
        let mut wind = Bellows {
            point: bed.a,
            held: true,
            direction: [0., 0., -1.],
            ..Default::default()
        };
        for tick in 0..180 {
            wet.water(
                bed,
                wind.jet(bed, h, dt).as_slice(),
                h,
                dt,
                120. + tick as f64 * dt,
            );
        }
        assert_eq!(wet.bed[cell], 0);
        assert!(wet.heat_at(cell, 123.) < 0.10);
    }
    #[test]
    fn held_released_and_disabled_match_ts() {
        let recipe = crate::recipe::get("brasier").unwrap();
        let vectors: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../tests/fixtures/c141b-water.json")).unwrap();
        for enabled in [true, false] {
            let mut wet = WetFuel::default();
            let mut can = Can {
                point: [0., 0.02, 0.],
                ..Default::default()
            };
            for tick in 1..=3720 {
                can.held = enabled && tick <= 120;
                let dt = 1. / 60.;
                let jet = can.jet(&recipe.brushes[0], recipe.world_height, dt);
                wet.water(
                    &recipe.brushes[0],
                    jet.as_slice(),
                    recipe.world_height,
                    dt,
                    f64::from(tick - 1) * dt,
                );
                if let Some(record) = vectors
                    .iter()
                    .find(|r| r["paddle"] == false && r["enabled"] == enabled && r["tick"] == tick)
                {
                    let expected: Vec<u8> = serde_json::from_value(record["bed"].clone()).unwrap();
                    assert_eq!(&wet.bed[..], expected, "tick {tick}");
                    assert_eq!(wet.steam.len(), record["steam"].as_u64().unwrap() as usize);
                    if tick >= 120 {
                        assert_eq!(
                            *wet.bed.iter().min().unwrap(),
                            if enabled { 0 } else { 255 }
                        );
                    }
                }
            }
        }
    }
}
