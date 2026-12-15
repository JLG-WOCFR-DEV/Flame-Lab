use crate::{
    pipeline::{self, Draw},
    recipe::Brush,
    render::Render,
    scene::ScenePass,
    water::WetFuel,
};

pub(crate) struct CoalBed {
    data: Vec<f32>,
    uniform: wgpu::Buffer,
    draw: Draw,
    updated: Option<f64>,
}
impl CoalBed {
    pub fn new(device: &wgpu::Device, source: &Brush) -> Self {
        let shader = pipeline::module(
            device,
            "cendre",
            include_str!("../shaders/coals.wgsl").into(),
        );
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("charbons et cendre"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("coal"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            primitive: Default::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("color"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let mut data = vec![0.; 16 + 256 * 8];
        let grain = |i: usize| {
            let x = (73.3 * i as f64 + 8.7).sin() * 43973.13;
            x - x.floor()
        };
        for (i, c) in data[16..].as_chunks_mut::<8>().0.iter_mut().enumerate() {
            let size = (0.75 + 0.35 * grain(i + 1)) * source.b[0] / 16.;
            c.copy_from_slice(
                &[
                    source.a[0]
                        + ((i % 16) as f64 + 0.25 + 0.5 * grain(i)).mul_add(0.125, -1.)
                            * source.b[0],
                    source.a[1] + size * 0.15,
                    source.a[2]
                        + ((i / 16) as f64 + 0.25 + 0.5 * grain(i + 5)).mul_add(0.125, -1.)
                            * source.b[2],
                    size,
                    0.4 + grain(i + 3) * 0.55,
                    grain(i + 8) * std::f64::consts::PI,
                    1.,
                    0.,
                ]
                .map(|v| v as f32),
            );
        }
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("charbons"),
            size: (data.len() * 4) as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let group = pipeline::group(
            device,
            &pipeline.get_bind_group_layout(0),
            &[(0, pipeline::buf(&uniform))],
        );
        Self {
            data,
            uniform,
            draw: Draw { pipeline, group },
            updated: None,
        }
    }
    pub fn encode(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        scene: &ScenePass,
        render: &Render,
        wet: Option<&WetFuel>,
        time: f64,
    ) {
        queue.write_buffer(
            &self.uniform,
            0,
            bytemuck::cast_slice(&render.camera().view_projection().map(|v| v as f32)),
        );
        if self
            .updated
            .is_none_or(|last| time < last || (wet.is_some() && time - last >= 0.1))
        {
            for (i, c) in self.data[16..]
                .as_chunks_mut::<8>()
                .0
                .iter_mut()
                .enumerate()
            {
                c[6] = wet.map_or(1., |w| w.heat_at(i, time) as f32);
            }
            queue.write_buffer(&self.uniform, 64, bytemuck::cast_slice(&self.data[16..]));
            self.updated = Some(time);
        }
        let ops = wgpu::Operations {
            load: wgpu::LoadOp::Load,
            store: wgpu::StoreOp::Store,
        };
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("braises sous la cendre"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: scene.color_view(),
                depth_slice: None,
                resolve_target: None,
                ops,
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: scene.depth_view(),
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            ..Default::default()
        });
        pass.set_pipeline(&self.draw.pipeline);
        pass.set_bind_group(0, &self.draw.group, &[]);
        pass.draw(0..108, 0..512);
    }
}
