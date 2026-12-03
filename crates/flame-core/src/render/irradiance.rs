//! Single scattering of native blackbody emission on a quarter-resolution grid.
use super::{Render, decor_light};
use crate::{field::Field, grid::Tier, pipeline::*};
use wgpu::util::DeviceExt;

const BLOCK: u32 = 4;
struct SmokeIrradiance {
    injected: Field,
    received: Field,
    steps: [Compute; 2],
    ray: Draw,
}

// Retain the specialized native WGSL only when a profile can request the extra pipeline.
pub(super) fn ray_module(
    device: &wgpu::Device,
    source: String,
    native: bool,
) -> (wgpu::ShaderModule, Option<String>) {
    let save = native && std::env::var("FLAME_NATIVE_SMOKE_IRRADIANCE").as_deref() == Ok("on");
    let saved = save.then(|| source.clone());
    (module(device, "render", source), saved)
}

pub(super) struct VolumeRay {
    base: Draw,
    source: Option<String>,
    requested: bool,
    light_dirty: bool,
    smoke: Option<SmokeIrradiance>,
}

impl VolumeRay {
    pub(super) fn refresh_light(&mut self, frame: u32, stride: u32) -> bool {
        std::mem::take(&mut self.light_dirty) || frame.is_multiple_of(stride)
    }

    // A single collector per frame: look.x drives C136, glow_tint.w drives C151.
    pub(super) fn glow_gains(&self, gain: f32) -> [f32; 2] {
        if self.smoke.is_some() {
            [0., gain]
        } else {
            [gain, 0.]
        }
    }

    pub(super) fn new(base: Draw, source: Option<String>) -> Self {
        Self {
            base,
            source,
            requested: false,
            light_dirty: false,
            smoke: None,
        }
    }
    pub(super) fn bind_views<'a>(
        &mut self,
        device: &wgpu::Device,
        views: &'a [wgpu::TextureView],
        entries: &mut Vec<(u32, wgpu::BindingResource<'a>)>,
    ) {
        for (binding, view) in [3, 4, 5, 6, 7, 8, 17, 18].into_iter().zip(views) {
            entries.push((binding, wgpu::BindingResource::TextureView(view)));
        }
        if let Some(smoke) = &mut self.smoke {
            let mut active = entries.clone();
            active.push((19, tex(&smoke.received)));
            smoke.ray.group = group(
                device,
                &smoke.ray.pipeline.get_bind_group_layout(0),
                &active,
            );
        }
    }
}

impl std::ops::Deref for VolumeRay {
    type Target = Draw;
    fn deref(&self) -> &Draw {
        &self.base
    }
}
impl std::ops::DerefMut for VolumeRay {
    fn deref_mut(&mut self) -> &mut Draw {
        &mut self.base
    }
}

impl crate::sim::VolumetricCore {
    pub(crate) fn restore_render_options(&self, next: &mut Self) {
        next.decor_override = self.decor_override;
        next.render
            .set_smoke_irradiance(&self.device, self.render.ray.requested);
    }
}
impl Render {
    pub(super) fn prepare_ray(&self, encoder: &mut wgpu::CommandEncoder) -> &Draw {
        if let Some(smoke) = &self.ray.smoke {
            smoke.encode(encoder);
            &smoke.ray
        } else {
            &self.ray.base
        }
    }
    pub(super) fn drop_fire_effects(&mut self) {
        self.embers.take();
        self.ray.smoke.take();
    }
    #[cfg(test)]
    pub(crate) fn has_smoke_irradiance(&self) -> bool {
        self.ray.smoke.is_some()
    }

    pub(crate) fn set_smoke_irradiance(&mut self, device: &wgpu::Device, requested: bool) {
        self.ray.requested = requested;
        let active = requested && self.grid.tier != Tier::S && self.ray.source.is_some();
        if active != self.ray.smoke.is_some() {
            self.ray.smoke = self
                .ray
                .source
                .as_ref()
                .filter(|_| active)
                .map(|source| SmokeIrradiance::new(device, self, source));
            self.ray.light_dirty = true;
            self.reset();
        }
    }
}

fn transport_shader() -> String {
    format!(
        "{}\n{}",
        decor_light::SHADER,
        include_str!("../../shaders/irradiance.wgsl")
    )
}

impl SmokeIrradiance {
    fn new(device: &wgpu::Device, render: &Render, source: &str) -> Self {
        let grid = &render.grid;
        let dims = grid.dims.map(|d| d.div_ceil(BLOCK));
        let [x, y, z] = grid.origin().map(|v| (v as f32).to_bits());
        let cell = (grid.cell_size * f64::from(BLOCK)) as f32;
        let domain = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("smoke emission domain"),
            contents: bytemuck::cast_slice(&[x, y, z, cell.to_bits(), BLOCK, 0, 0, 0]),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let field = |label| {
            Field::new(
                device,
                label,
                dims,
                wgpu::TextureFormat::Rgba16Float,
                wgpu::TextureDimension::D3,
                true,
            )
        };
        let injected = field("fire RGB and half-cell transmission");
        let received = field("single-scatter irradiance");
        let shader = module(device, "smoke irradiance", transport_shader());
        let make = |entry, entries: &[(u32, wgpu::BindingResource<'_>)]| {
            let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: None,
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            });
            compute(device, &pipeline, entries, dims.iter().product())
        };
        let view = wgpu::BindingResource::TextureView;
        let steps = [
            make(
                "inject_smoke",
                &[
                    (0, buf(&render.uniform)),
                    (1, buf(&domain)),
                    (2, view(&render.ray_views[0])),
                    (3, view(&render.ray_views[1])),
                    (4, tex(&render.lut)),
                    (5, sampler(&render.linear)),
                    (6, tex(&injected)),
                ],
            ),
            make(
                "propagate_smoke",
                &[(6, tex(&received)), (8, tex(&injected))],
            ),
        ];
        let glow = "extra.glow_tint.rgb*(extra.look.x*illumination.g*sigma*u.r2.y*cool)";
        assert_eq!(
            source.matches(glow).count(),
            1,
            "local smoke source changed"
        );
        // Only the fragment entry of this module is used. Relocate its gain so
        // the regular light pass can skip C136's local gather.
        let sample = "textureSampleLevel(smoke_rgb,linear_s,coarse_pos/vec3f(CD),0).rgb";
        let scatter = format!("{sample}*(extra.look.x*sigma*u.r2.y*cool)");
        let mut source = source
            .replace(glow, &scatter)
            .replace("extra.look.x", "extra.glow_tint.w");
        source.push_str("\n@group(0) @binding(19) var smoke_rgb:texture_3d<f32>;");
        let shader = module(device, "single-scatter raymarch", source);
        let mut entries = vec![
            (0, buf(&render.uniform)),
            (1, sampler(&render.linear)),
            (2, sampler(&render.repeat)),
            (13, buf(&render.extra)),
            (16, view(&render.scene_depth)),
            (19, tex(&received)),
        ];
        for (binding, input) in [3, 4, 5, 6, 7, 8, 17, 18]
            .into_iter()
            .zip(&render.ray_views)
        {
            entries.push((binding, view(input)));
        }
        let ray = draw(
            device,
            &shader,
            "raymarch",
            wgpu::TextureFormat::Rgba16Float,
            &entries,
        );
        Self {
            injected,
            received,
            steps,
            ray,
        }
    }

    pub(super) fn encode(&self, encoder: &mut wgpu::CommandEncoder) {
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("smoke irradiance"),
            timestamp_writes: None,
        });
        for step in &self.steps {
            pass.set_pipeline(&step.pipeline);
            pass.set_bind_group(0, &step.group, &[]);
            pass.dispatch_workgroups(step.count, 1, 1);
        }
    }
}

impl Drop for SmokeIrradiance {
    fn drop(&mut self) {
        self.injected.texture.destroy();
        self.received.texture.destroy();
    }
}

#[cfg(test)]
mod tests;
