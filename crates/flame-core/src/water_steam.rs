use crate::{
    pipeline::{self, Draw},
    render::Render,
    water::Steam,
};

pub(crate) struct WaterFrame<'a> {
    pub time: f64,
    pub height: f64,
    pub puffs: &'a [Steam],
    pub drops: &'a [crate::bar::runoff::Drop],
}
pub(crate) struct SteamPass {
    format: wgpu::TextureFormat,
    depth: wgpu::TextureView,
    draw: Draw,
    uniform: wgpu::Buffer,
}
impl SteamPass {
    pub fn new(
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        depth: &wgpu::TextureView,
    ) -> Self {
        let shader = pipeline::module(
            device,
            "vapeur",
            include_str!("../shaders/steam.wgsl").into(),
        );
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("vapeur du foyer"),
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
                entry_point: Some("cloud"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("bouffées"),
            size: (24 + 8 * 120) * 4,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let group = pipeline::group(
            device,
            &pipeline.get_bind_group_layout(0),
            &[
                (0, pipeline::buf(&uniform)),
                (1, wgpu::BindingResource::TextureView(depth)),
            ],
        );
        Self {
            format,
            depth: depth.clone(),
            draw: Draw { pipeline, group },
            uniform,
        }
    }
    pub fn bind_target(
        &mut self,
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        depth: &wgpu::TextureView,
    ) {
        if format != self.format {
            *self = Self::new(device, format, depth);
            return;
        }
        if depth != &self.depth {
            self.draw.group = pipeline::group(
                device,
                &self.draw.pipeline.get_bind_group_layout(0),
                &[
                    (0, pipeline::buf(&self.uniform)),
                    (1, wgpu::BindingResource::TextureView(depth)),
                ],
            );
            self.depth = depth.clone();
        }
    }
    pub fn encode(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        view: &wgpu::TextureView,
        render: &Render,
        frame: WaterFrame,
    ) {
        let WaterFrame {
            time,
            height,
            puffs,
            drops,
        } = frame;
        let camera = render.camera();
        let mut data = [0f32; 24 + 120 * 8];
        let mut count = 0usize;
        for puff in puffs {
            let t = (time - puff.born) / 1.35;
            if !(0.0..1.0).contains(&t) {
                continue;
            }
            let [x, y, z] = puff.point;
            let h = puff.height;
            let at = 24 + count * 8;
            data[at..at + 6].copy_from_slice(
                &[
                    x + h * t * 0.055 * (puff.phase + t * 2.).sin(),
                    y + h * (0.025 + 0.38 * t),
                    z + h * t * 0.04 * (puff.phase + t * 2.).cos(),
                    h * (0.065 + 0.23 * t),
                    (t * 12.).min(1.) * (1. - t).powf(1.5) * 0.72,
                    puff.phase,
                ]
                .map(|v| v as f32),
            );
            count += 1;
        }
        let clouds = count as u32;
        for drop in drops {
            let at = 24 + count * 8;
            let [x, y, z] = drop.point;
            data[at..at + 8].copy_from_slice(
                &[
                    x,
                    y,
                    z,
                    height,
                    0.72,
                    drop.velocity[1].atan2(drop.velocity[0]),
                    if drop.falling { 0.009 } else { 0.016 },
                    1.,
                ]
                .map(|v| v as f32),
            );
            count += 1;
        }
        if count == 0 {
            return;
        }
        data[..16].copy_from_slice(&camera.view_projection().map(|v| v as f32));
        let [_, right, up] = camera.basis();
        data[16..19].copy_from_slice(&right.map(|v| v as f32));
        data[20..23].copy_from_slice(&up.map(|v| v as f32));
        data[19] = render.size()[0] as f32;
        data[23] = render.size()[1] as f32;
        queue.write_buffer(
            &self.uniform,
            0,
            bytemuck::cast_slice(&data[..24 + count * 8]),
        );
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("vapeur"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        pass.set_pipeline(&self.draw.pipeline);
        pass.set_bind_group(0, &self.draw.group, &[]);
        pass.draw(0..6, 0..clouds);
        pass.draw(0..240, clouds..count as u32);
    }
}
