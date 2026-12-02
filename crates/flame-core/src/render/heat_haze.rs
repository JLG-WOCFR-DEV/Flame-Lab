//! C126 profile switch. The frozen renderer has neither these pipelines nor a target.
use super::{Render, draw_pass, post};
use crate::{field::Field, pipeline::*, sim::Core};

pub(super) struct HeatHaze {
    pub field: Field,
    march: Draw,
    composite: [Draw; 3],
    gain: wgpu::Buffer,
    strength: f32,
    dirty: bool,
    device: wgpu::Device,
}

impl HeatHaze {
    fn new(device: &wgpu::Device, render: &Render, strength: f32) -> Self {
        let field = post::target(
            device,
            "heat deviation",
            render.size.map(|v| (v / 4).max(1)),
            wgpu::TextureFormat::Rgba16Float,
        );
        let gain = post::uniform(device, "heat haze gain", &[strength]);
        let mut source = crate::pipeline::shader_sources(&render.grid)[2].clone();
        source.push_str(include_str!("../../shaders/heat_haze.wgsl"));
        let shader = module(device, "native heat haze", source);
        let march = draw(
            device,
            &shader,
            "heat_deviation",
            wgpu::TextureFormat::Rgba16Float,
            &Self::march_inputs(render),
        );
        let composite = render.haze_volumes().map(|volume| {
            draw(
                device,
                &shader,
                "hazed_composite",
                render.format,
                &Self::composite_inputs(render, volume, &field, &gain),
            )
        });
        Self {
            field,
            march,
            composite,
            gain,
            strength,
            dirty: false,
            device: device.clone(),
        }
    }

    fn march_inputs(r: &Render) -> [(u32, wgpu::BindingResource<'_>); 5] {
        let view = wgpu::BindingResource::TextureView;
        [
            (0, buf(&r.uniform)),
            (1, sampler(&r.linear)),
            (3, view(&r.ray_views[0])),
            (13, buf(&r.extra)),
            (16, view(&r.scene_depth)),
        ]
    }

    fn composite_inputs<'a>(
        r: &'a Render,
        volume: &'a Field,
        field: &'a Field,
        gain: &'a wgpu::Buffer,
    ) -> [(u32, wgpu::BindingResource<'a>); 9] {
        let view = wgpu::BindingResource::TextureView;
        [
            (0, buf(&r.uniform)),
            (1, sampler(&r.linear)),
            (12, tex(volume)),
            (13, buf(&r.extra)),
            (14, view(&r.scene_color)),
            (15, tex(&r.post.horizontal[0])),
            (16, view(&r.scene_depth)),
            (17, tex(field)),
            (18, buf(gain)),
        ]
    }

    pub(super) fn march(&self, encoder: &mut wgpu::CommandEncoder) {
        draw_pass(
            encoder,
            Some(&self.march),
            &self.field.view,
            "heat deviation",
            None,
        );
    }
}

impl Drop for HeatHaze {
    fn drop(&mut self) {
        self.field.texture.destroy();
        self.gain.destroy();
    }
}

impl Render {
    // All changed input views (scene, volume, depth or size) must reach both passes.
    pub(super) fn resize_haze(&mut self, device: &wgpu::Device) {
        if let Some(old) = self.heat_haze.take() {
            let strength = old.strength;
            drop(old);
            self.heat_haze = Some(HeatHaze::new(device, self, strength));
        }
    }

    // ScenePass replaces and destroys both attachments on resize. Its setters
    // arrive separately; wait until both views are current before binding.
    pub(super) fn invalidate_haze_bindings(&mut self) {
        if let Some(h) = &mut self.heat_haze {
            h.dirty = true;
        }
    }

    pub(super) fn refresh_haze_bindings(&mut self) {
        if !self.heat_haze.as_ref().is_some_and(|h| h.dirty) {
            return;
        }
        let mut h = self.heat_haze.take().unwrap();
        h.march.group = group(
            &h.device,
            &h.march.pipeline.get_bind_group_layout(0),
            &HeatHaze::march_inputs(self),
        );
        for (draw, volume) in h.composite.iter_mut().zip(self.haze_volumes()) {
            draw.group = group(
                &h.device,
                &draw.pipeline.get_bind_group_layout(0),
                &HeatHaze::composite_inputs(self, volume, &h.field, &h.gain),
            );
        }
        h.dirty = false;
        self.heat_haze = Some(h);
    }

    // With C137 embers the haze composes the HDR that already holds the particles,
    // exactly as the ordinary ember composite does; otherwise the resolved volume.
    fn haze_volumes(&self) -> [&Field; 3] {
        if self.embers.is_some() {
            [self.hdr_before_halo(); 3]
        } else {
            self.post.resolved_inputs()
        }
    }

    pub(super) fn hazed_composite(&self, current: usize) -> Option<&Draw> {
        self.heat_haze.as_ref().map(|h| &h.composite[current])
    }

    /// Explicit bench export. No mapping or copy during a frame.
    pub fn heat_haze_field(&self) -> Option<&Field> {
        self.heat_haze.as_ref().map(|h| &h.field)
    }
}

impl Core {
    /// The last haze request, so a recipe change can replay it with the new recipe's strength.
    pub fn heat_haze_request(&self) -> Option<(String, Option<String>, bool)> {
        self.render.haze_request.clone()
    }
    /// Apply only the haze component of a native render profile. This is not a scene parameter.
    pub fn set_heat_haze_profile(
        &mut self,
        profile: &str,
        mode: Option<&str>,
        reduced_motion: bool,
    ) -> Result<(), String> {
        self.render.alive()?;
        let profile_on = match profile {
            "approx" | "fluid" | "balanced" => false,
            "detailed" | "ultra" => true,
            _ => return Err(format!("Profil de distorsion inconnu : {profile}")),
        };
        let enabled = match mode {
            None => profile_on,
            Some("on") => true,
            Some("off") => false,
            Some(other) => return Err(format!("Mode de distorsion inconnu : {other}")),
        };
        let strength = if enabled && !reduced_motion {
            match self.recipe_id() {
                "bois" | "lance" | "festival" | "arene" | "cabane" => 2.,
                "torche" | "couloir" => 1.5,
                "brasier" => 3.,
                _ => 1.,
            }
        } else {
            0.
        };
        self.render.haze_request = Some((profile.into(), mode.map(Into::into), reduced_motion));
        if strength != self.render.heat_haze.as_ref().map_or(0., |h| h.strength) {
            self.render.heat_haze =
                (strength > 0.).then(|| HeatHaze::new(&self.device, &self.render, strength));
        }
        Ok(())
    }
}
