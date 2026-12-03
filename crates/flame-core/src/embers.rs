//! Native Bois particles. Slots are independent, so each GPU invocation can update in place.
use super::{Camera, Render, post};
use crate::{
    cpu::embers::{self as model, Source},
    field::Field,
    pipeline::*,
    recipe::Brush,
};
use wgpu::{BindingResource::TextureView as View, util::DeviceExt};
pub const SHADER: &str = include_str!("../shaders/embers.wgsl");
const HDR: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

fn dead_slots(count: u32) -> Vec<[f32; 8]> {
    vec![[0., 0., 0., -1., 0., 0., 0., 0.]; count as usize]
}

pub(super) struct Embers {
    capacity: u32,
    rate: f64,
    state: wgpu::Buffer,
    clock: wgpu::Buffer,
    domain: wgpu::Buffer,
    view: wgpu::Buffer,
    update: Compute,
    shader: wgpu::ShaderModule,
    sprite: Draw,
    resolved: Vec<Draw>,
    hdr: Field,
    pub(super) high: Draw,
    pub(super) composite: Draw,
}

impl Embers {
    pub(super) fn new(
        render: &Render,
        device: &wgpu::Device,
        velocity: &Field,
        brushes: &[Brush],
        rate: f64,
        capacity: u32,
        cabin: Option<&crate::cabin::CabinGpu>,
    ) -> Self {
        let sources = model::sources(brushes);
        let mut data = vec![0f32; 8 + 8 * 12];
        data[..3].copy_from_slice(&render.grid.origin().map(|x| x as f32));
        data[3] = sources.len() as f32;
        data[4..7].copy_from_slice(&render.grid.world_size.map(|x| x as f32));
        data[8..8 + sources.len() * 12]
            .copy_from_slice(bytemuck::cast_slice::<Source, f32>(&sources));
        data[7] = render.grid.cell_size as f32;
        let profile = if cabin.is_some() {
            model::CABANE
        } else {
            model::BOIS
        };
        data.extend(
            [
                profile.life_min,
                profile.life_max - profile.life_min,
                profile.fall,
                profile.radius,
                profile.kick,
                profile.cooling,
                profile.intensity,
                0.,
            ]
            .map(|v| v as f32),
        );
        let b = cabin.and_then(|c| c.ember_box).unwrap_or(model::WoodBox {
            dims: [0; 3],
            offset: [0; 3],
        });
        for v in [b.offset, b.dims] {
            data.extend(v.map(|n| n as f32));
            data.push(0.);
        }
        let domain = post::uniform(device, "ember domain and fuel sources", &data);
        let clock = post::uniform(device, "ember birth window", &[0.; 4]);
        let view = post::uniform(device, "ember camera", &[0.; 36]);
        let state = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("ember slots"),
            contents: bytemuck::cast_slice(&dead_slots(capacity)),
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::COPY_DST
                | wgpu::BufferUsages::COPY_SRC,
        });
        let shader = module(device, "C77 embers", SHADER.into());
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("ember step"),
            layout: None,
            module: &shader,
            entry_point: Some(if cabin.is_some() {
                "cabin_ember_step"
            } else {
                "ember_step"
            }),
            compilation_options: Default::default(),
            cache: None,
        });
        let v = &render.ray_views;
        let mut bindings = vec![
            (0, buf(&domain)),
            (1, buf(&clock)),
            (2, buf(&state)),
            (3, tex(velocity)),
            (4, View(&v[0])),
            (5, View(&v[1])),
            (6, View(&v[2])),
            (7, sampler(&render.linear)),
            (8, sampler(&render.repeat)),
        ];
        if let Some(cabin) = cabin {
            bindings.push((14, buf(&cabin.wood)));
        }
        let update = compute(device, &pipeline, &bindings, capacity);
        let add = wgpu::BlendComponent {
            src_factor: wgpu::BlendFactor::One,
            dst_factor: wgpu::BlendFactor::One,
            operation: wgpu::BlendOperation::Add,
        };
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("ember streaks"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("sprite"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("spark"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR,
                    blend: Some(wgpu::BlendState {
                        color: add,
                        alpha: add,
                    }),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let group = Self::sprite_group(device, &pipeline, render, &state, &domain, &view);
        let sprite = Draw { pipeline, group };
        let hdr = post::target(device, "resolved volume plus embers", render.size, HDR);
        let (resolved, high, composite) = Self::bindings(device, render, &shader, &view, &hdr);
        Self {
            capacity,
            rate,
            state,
            clock,
            domain,
            view,
            update,
            shader,
            sprite,
            resolved,
            hdr,
            high,
            composite,
        }
    }
    fn sprite_group(
        device: &wgpu::Device,
        pipeline: &wgpu::RenderPipeline,
        render: &Render,
        state: &wgpu::Buffer,
        domain: &wgpu::Buffer,
        view: &wgpu::Buffer,
    ) -> wgpu::BindGroup {
        group(
            device,
            &pipeline.get_bind_group_layout(0),
            &[
                (0, buf(domain)),
                (4, View(&render.ray_views[0])),
                (7, sampler(&render.linear)),
                (9, buf(state)),
                (10, buf(view)),
                (11, tex(&render.lut)),
                (12, View(&render.scene_depth)),
            ],
        )
    }
    fn bindings(
        device: &wgpu::Device,
        render: &Render,
        shader: &wgpu::ShaderModule,
        view: &wgpu::Buffer,
        hdr: &Field,
    ) -> (Vec<Draw>, Draw, Draw) {
        let resolved = [
            &render.post.volume,
            &render.post.history[0],
            &render.post.history[1],
        ]
        .map(|field| {
            draw(
                device,
                shader,
                "copy_resolved",
                HDR,
                &[
                    (7, sampler(&render.linear)),
                    (10, buf(view)),
                    (13, tex(field)),
                ],
            )
        })
        .into();
        let pipeline = render.post.high[0].pipeline.clone();
        let high = Draw {
            group: group(
                device,
                &pipeline.get_bind_group_layout(0),
                &[
                    (0, buf(&render.post.bloom_uniform)),
                    (1, sampler(&render.linear)),
                    (2, tex(hdr)),
                ],
            ),
            pipeline,
        };
        let pipeline = render.composite[0].pipeline.clone();
        let composite = Draw {
            group: group(
                device,
                &pipeline.get_bind_group_layout(0),
                &[
                    (0, buf(&render.uniform)),
                    (1, sampler(&render.linear)),
                    (12, tex(hdr)),
                    (13, buf(&render.extra)),
                    (14, View(&render.scene_color)),
                    (15, tex(&render.post.horizontal[0])),
                ],
            ),
            pipeline,
        };
        (resolved, high, composite)
    }
    pub(super) fn refresh(&mut self, device: &wgpu::Device, render: &Render) {
        let d = self.hdr.texture.size();
        if [d.width, d.height] != render.size {
            self.hdr.texture.destroy();
            self.hdr = post::target(device, "resolved volume plus embers", render.size, HDR);
        }
        (self.resolved, self.high, self.composite) =
            Self::bindings(device, render, &self.shader, &self.view, &self.hdr);
    }
    pub(super) fn step(&self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, step: u32) {
        let [start, count] = model::window(step, self.rate, self.capacity);
        queue.write_buffer(
            &self.clock,
            0,
            bytemuck::cast_slice(&[step, start, count, self.capacity]),
        );
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("ember step"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.update.pipeline);
        pass.set_bind_group(0, &self.update.group, &[]);
        pass.dispatch_workgroups(self.update.count, 1, 1);
    }
    pub(super) fn reset(&self, queue: &wgpu::Queue) {
        queue.write_buffer(
            &self.state,
            0,
            bytemuck::cast_slice(&dead_slots(self.capacity)),
        );
    }
    pub(super) fn encode(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        queue: &wgpu::Queue,
        current: usize,
        camera: &Camera,
        size: [u32; 2],
        extinction: f64,
    ) {
        let mut values = [0f32; 36];
        values[..16].copy_from_slice(&camera.view_projection().map(|x| x as f32));
        let [forward, right, up] = camera.basis();
        for (i, (v, w)) in [
            (camera.pose.position, extinction),
            (forward, 0.),
            (right, f64::from(size[0])),
            (up, f64::from(size[1])),
        ]
        .into_iter()
        .enumerate()
        {
            let at = 16 + i * 4;
            values[at..at + 3].copy_from_slice(&v.map(|x| x as f32));
            values[at + 3] = w as f32;
        }
        values[32..].copy_from_slice(
            &[
                camera.near,
                camera.far,
                2. * (camera.pose.fov.to_radians() / 2.).tan() / f64::from(size[1]),
                0.,
            ]
            .map(|x| x as f32),
        );
        queue.write_buffer(&self.view, 0, bytemuck::cast_slice(&values));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("volume and ember radiance"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &self.hdr.view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        let resolve = &self.resolved[current];
        pass.set_pipeline(&resolve.pipeline);
        pass.set_bind_group(0, &resolve.group, &[]);
        pass.draw(0..3, 0..1);
        pass.set_pipeline(&self.sprite.pipeline);
        pass.set_bind_group(0, &self.sprite.group, &[]);
        pass.draw(0..6, 0..self.capacity);
    }
}
impl Drop for Embers {
    fn drop(&mut self) {
        for b in [&self.clock, &self.state, &self.domain, &self.view] {
            b.destroy();
        }
        self.hdr.texture.destroy();
    }
}

impl Render {
    pub(crate) fn set_ember_rate(
        &mut self,
        device: &wgpu::Device,
        velocity: &Field,
        brushes: &[Brush],
        rate: f64,
        cabin: Option<&crate::cabin::CabinGpu>,
    ) -> Result<(), String> {
        self.alive()?;
        let capacity = model::profile_capacity(
            rate,
            if cabin.is_some() {
                model::CABANE
            } else {
                model::BOIS
            },
        )?;
        if self.embers.as_ref().map_or(0., |e| e.rate) != rate {
            self.embers = (capacity > 0)
                .then(|| Embers::new(self, device, velocity, brushes, rate, capacity, cabin));
            // Created, replaced or freed: the haze composite must read the new HDR.
            self.invalidate_haze_bindings();
        }
        Ok(())
    }
    pub(crate) fn ember_rate(&self) -> f64 {
        self.embers.as_ref().map_or(0., |e| e.rate)
    }
    pub fn ember_capacity(&self) -> u32 {
        self.embers.as_ref().map_or(0, |e| e.capacity)
    }
    pub(super) fn refresh_ember_depth(&mut self, device: &wgpu::Device) {
        if let Some(mut e) = self.embers.take() {
            e.sprite.group = Embers::sprite_group(
                device,
                &e.sprite.pipeline,
                self,
                &e.state,
                &e.domain,
                &e.view,
            );
            self.embers = Some(e);
        }
    }
    pub(super) fn refresh_ember_targets(&mut self, device: &wgpu::Device) {
        if let Some(mut e) = self.embers.take() {
            e.refresh(device, self);
            self.embers = Some(e);
        }
    }
    /// The ordinary bloom input, including particles at output resolution when enabled.
    pub fn hdr_before_halo(&self) -> &Field {
        self.embers
            .as_ref()
            .map_or_else(|| self.resolved_field(), |e| &e.hdr)
    }
    /// Native diagnostics and held-field probes. Copies are explicit outside the frame loop.
    pub fn ember_state(&self) -> Option<&wgpu::Buffer> {
        self.embers.as_ref().map(|e| &e.state)
    }
    /// Encode C77 on completed solver fields; also used by held-field comparisons.
    pub fn step_embers(&self, q: &wgpu::Queue, enc: &mut wgpu::CommandEncoder, step: u32) {
        if let Some(e) = &self.embers {
            e.step(q, enc, step);
        }
    }
    pub(crate) fn reset_embers(&self, q: &wgpu::Queue) {
        if let Some(e) = &self.embers {
            e.reset(q);
        }
    }
}

// Uses the native raymarch module's existing ACES function and HDR bindings.
// C79 straight sRGB: quantize visual alpha upward before unpremultiplying.
const EXPORT_FRAGMENT: &str = r#"
@fragment fn export_visual(@builtin(position) pixel:vec4f)->@location(0) vec4f {
    let uv=pixel.xy/u.viewport.zw;
    let v=textureSampleLevel(volume,linear_s,uv,0);
    let color=aces(v.rgb+textureSampleLevel(bloom_color,linear_s,uv,0).rgb);
    let alpha=max(clamp(v.a,0.0,1.0),max(color.r,max(color.g,color.b)));
    if alpha<1.0/8192.0 {return vec4f(0);}
    let stored=ceil(alpha*255.0-1e-9)/255.0;
    let straight=clamp(color/stored,vec3f(0),vec3f(1));
    let srgb=select(1.055*pow(straight,vec3f(1.0/2.4))-0.055,straight*12.92,straight<=vec3f(0.0031308));
    return vec4f(srgb,stored);
}
"#;

impl crate::sim::VolumetricCore {
    /// Explicit frozen-time export of one visual frame (straight sRGB RGBA8).
    /// The volume sees the whole box; only the particles test the opaque scene.
    /// Resizing restores the ordinary viewport and invalidates temporal history.
    pub fn export_visual_rgba(&mut self, side: u32) -> Result<crate::field::Readback, String> {
        if !matches!(side, 256 | 512) {
            return Err("Export : 256 ou 512 pixels requis".into());
        }
        let ordinary = self.render.size();
        let framing = self.render.camera().framing_offset;
        self.resize(side, side)?;
        self.set_framing_offset(0.);
        let r = &mut self.render;
        let far = r.fallback_depth.create_view(&Default::default());
        let opaque = std::mem::replace(&mut r.scene_depth, far);
        r.rebind_depth(&self.device);
        r.scene_depth = opaque;
        let count = self.render_count;
        self.frame(None, false, true, None);
        self.render_count = count;
        let r = &mut self.render;
        r.rebind_depth(&self.device);
        let source = r.hdr_before_halo();
        let shader = module(
            &self.device,
            "visual alpha",
            format!("{}\n{}", shader_sources(&r.grid)[2], EXPORT_FRAGMENT),
        );
        let format = wgpu::TextureFormat::Rgba8Unorm;
        let target = post::target(&self.device, "straight RGBA export", r.size(), format);
        let export = draw(
            &self.device,
            &shader,
            "export_visual",
            format,
            &[
                (0, buf(&r.uniform)),
                (1, sampler(&r.linear)),
                (12, tex(source)),
                (15, tex(&r.post.horizontal[0])),
            ],
        );
        let mut encoder = self.device.create_command_encoder(&Default::default());
        super::draw_pass(
            &mut encoder,
            Some(&export),
            &target.view,
            "visual alpha",
            None,
        );
        self.queue.submit([encoder.finish()]);
        let copy = target.copy_to_buffer(&self.device, &self.queue, 4);
        target.texture.destroy();
        self.set_framing_offset(framing);
        self.resize(ordinary[0], ordinary[1])?;
        Ok(copy)
    }
}
