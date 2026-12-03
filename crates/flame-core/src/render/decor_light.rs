//! Native scene lighting. Point mode owns no field resources or dispatches.
use super::{Render, buf, compute, group, sampler, tex};
use crate::{field::Field, pipeline::Compute, scene::ScenePass, sim::VolumetricCore as Core};
use wgpu::util::DeviceExt;

pub const SHADER: &str = include_str!("../../shaders/decor_light.wgsl");
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum DecorLightMode {
    Point,
    Field,
}

pub fn reference_gain(id: &str) -> f32 {
    match id {
        "bois" => 140.,
        "bougie" | "fumee" => 10.,
        "torche" => 30.,
        "lance" | "festival" => 1.5,
        "cabane" => 28.,
        "couloir" => crate::scene::catalogue::catalogue().corridor.lighting.gain,
        "arene" => 100.,
        _ => 1.,
    }
}

impl Render {
    // Split submissions may draw the scene before the volume uploads its frame.
    // Publish live look edits at the structural change, even for the first frame.
    pub(super) fn sync_decor_look(&self) {
        if let Some(queue) = &self.decor_queue {
            let p = &self.params;
            let values = [
                p.exposure,
                p.kelvin_base,
                p.kelvin_per_heat,
                p.heat_floor,
                p.emission_gamma,
                p.gas_glow,
                p.blue_strength,
                p.blue_soot_cut,
                p.soot_extinction,
                p.smoke_albedo,
                p.anisotropy,
                p.detail_amplitude,
            ]
            .map(|v| v as f32);
            queue.write_buffer(&self.uniform, 7 * 16, bytemuck::cast_slice(&values));
            if self.species_view().is_some() {
                queue.write_buffer(
                    &self.uniform,
                    14 * 16,
                    bytemuck::cast_slice(&p.blue_color.map(|x| x as f32)),
                );
            }
        }
    }
}

impl Core {
    pub fn set_decor_light(&mut self, mode: DecorLightMode) -> Result<(), String> {
        self.apply_decor_light(mode)?;
        self.decor_override = Some(mode);
        Ok(())
    }
    pub(crate) fn apply_decor_light(&mut self, mode: DecorLightMode) -> Result<(), String> {
        if self.render.disposed {
            return Err("Rendu détruit".into());
        }
        let gain = reference_gain(self.recipe_id());
        let pass = &mut self
            .scene
            .as_mut()
            .ok_or("Scène requise pour la lumière du décor")?
            .pass;
        match mode {
            DecorLightMode::Point => {
                pass.decor.take();
                self.render.decor_queue = None;
            }
            DecorLightMode::Field if pass.decor.is_none() => {
                self.render.decor_queue = Some(self.queue.clone());
                self.render.sync_decor_look();
                let mut field = DecorLight::new(&self.device, &self.render, pass, gain);
                if let Some(lighting) = pass.corridor_lighting {
                    field.stride = lighting.stride;
                }
                pass.decor = Some(field);
            }
            DecorLightMode::Field => {}
        }
        Ok(())
    }
    pub fn set_decor_light_stride(&mut self, stride: u32) -> Result<(), String> {
        if self.disposed || !(1..=4).contains(&stride) {
            return Err("Intervalle du décor invalide".into());
        }
        if let Some(field) = self.scene.as_mut().and_then(|s| s.pass.decor.as_mut()) {
            field.stride = stride;
            field.invalidate();
        }
        Ok(())
    }
    /// Explicit bench access. None in point mode; no copy or mapping here.
    pub fn decor_light(&self) -> Option<&DecorLight> {
        self.scene.as_ref()?.pass.decor.as_ref()
    }
}

pub struct DecorLight {
    stride: u32,
    frames_until_refresh: std::sync::atomic::AtomicU32,
    pub emission: Field,
    pub power: Field,
    pub centres: Field,
    pub list: Field,
    pub irradiance: Field,
    pub direction: Field,
    pub(crate) surface: wgpu::BindGroup,
    pub(crate) pipelines: [wgpu::RenderPipeline; 2],
    domain: wgpu::Buffer,
    steps: Vec<Compute>,
}

impl DecorLight {
    pub(crate) fn invalidate(&mut self) {
        *self.frames_until_refresh.get_mut() = 0;
    }

    fn new(device: &wgpu::Device, render: &Render, scene: &ScenePass, gain: f32) -> Self {
        let grid = &render.grid;
        let block = (*grid.dims.iter().max().unwrap()).div_ceil(32).max(2);
        let dims = grid.dims.map(|v| v.div_ceil(block));
        let cluster_dims = dims.map(|v| v.div_ceil(4));
        let cell = (grid.cell_size * f64::from(block)) as f32;
        let [x, y, z] = grid.origin().map(|v| v as f32);
        let domain = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("decor domain"),
            contents: bytemuck::cast_slice(&[
                x.to_bits(),
                y.to_bits(),
                z.to_bits(),
                cell.to_bits(),
                block,
                gain.to_bits(),
                0,
                0,
            ]),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let field = |name, d| {
            Field::new(
                device,
                name,
                d,
                wgpu::TextureFormat::Rgba16Float,
                wgpu::TextureDimension::D3,
                true,
            )
        };
        let emission = field("decor emission", dims);
        let power = field("decor cluster power", cluster_dims);
        let centres = field("decor cluster centres", cluster_dims);
        let list = field("decor light list", [25, 1, 1]);
        let irradiance = field("decor irradiance", dims);
        let direction = field("decor direction", dims);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("C138 decor"),
            source: wgpu::ShaderSource::Wgsl(if render.species_view().is_some() {
                crate::species::light_shader(SHADER).into()
            } else {
                SHADER.into()
            }),
        });
        let make = |entry, entries: &[(u32, wgpu::BindingResource<'_>)], n| {
            let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: None,
                module: &module,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            });
            compute(device, &pipeline, entries, n)
        };
        let cells = dims.iter().product();
        let clusters = cluster_dims.iter().product();
        let injection = [
            (0, buf(&render.uniform)),
            (1, buf(&domain)),
            (2, wgpu::BindingResource::TextureView(&render.ray_views[0])),
            (3, wgpu::BindingResource::TextureView(&render.ray_views[1])),
            (4, tex(&render.lut)),
            (5, sampler(&render.linear)),
            (6, tex(&emission)),
        ];
        let injection = render.emission_bindings(&injection);
        let steps = vec![
            make("blocks", &injection, cells),
            make(
                "clusters",
                &[(6, tex(&power)), (7, tex(&centres)), (8, tex(&emission))],
                clusters,
            ),
            make(
                "rank_lights",
                &[(6, tex(&list)), (9, tex(&power))],
                clusters,
            ),
            make(
                "receivers",
                &[
                    (1, buf(&domain)),
                    (6, tex(&irradiance)),
                    (7, tex(&direction)),
                    (8, tex(&emission)),
                    (9, tex(&power)),
                    (10, tex(&centres)),
                    (11, tex(&list)),
                ],
                cells,
            ),
        ];
        let binding = |binding, ty| wgpu::BindGroupLayoutEntry {
            binding,
            ty,
            visibility: wgpu::ShaderStages::FRAGMENT,
            count: None,
        };
        let volume = wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D3,
            multisampled: false,
        };
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("decor surface"),
            entries: &[
                binding(
                    0,
                    wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                ),
                binding(1, volume),
                binding(2, volume),
            ],
        });
        let surface = group(
            device,
            &layout,
            &[
                (0, buf(&domain)),
                (1, tex(&irradiance)),
                (2, tex(&direction)),
            ],
        );
        let pipelines = scene.field_pipelines(&layout);
        Self {
            stride: 1,
            frames_until_refresh: 0.into(),
            emission,
            power,
            centres,
            list,
            irradiance,
            direction,
            domain,
            steps,
            surface,
            pipelines,
        }
    }
    pub(crate) fn encode(&self, encoder: &mut wgpu::CommandEncoder) {
        use std::sync::atomic::Ordering::Relaxed;
        if self.stride > 1 {
            let remaining = self.frames_until_refresh.load(Relaxed);
            if remaining > 0 {
                self.frames_until_refresh.store(remaining - 1, Relaxed);
                return;
            }
            self.frames_until_refresh.store(self.stride - 1, Relaxed);
        }
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("decor light field"),
            timestamp_writes: None,
        });
        for step in &self.steps {
            pass.set_pipeline(&step.pipeline);
            pass.set_bind_group(0, &step.group, &[]);
            pass.dispatch_workgroups(step.count, 1, 1);
        }
    }
}

impl Drop for DecorLight {
    fn drop(&mut self) {
        for field in [
            &self.emission,
            &self.power,
            &self.centres,
            &self.list,
            &self.irradiance,
            &self.direction,
        ] {
            field.texture.destroy();
        }
        self.domain.destroy();
    }
}
