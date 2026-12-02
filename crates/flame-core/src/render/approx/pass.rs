use super::{ApproxLayer, ApproxState};
use crate::render::camera::{Camera, dot, sub};

type Sprite = [[f32; 4]; 5];
const CAPACITY: usize = 1 + super::MAX_PUFFS * 3 + super::MAX_EMBERS;

pub struct ApproxPass {
    pipeline: wgpu::RenderPipeline,
    group: wgpu::BindGroup,
    instances: wgpu::Buffer,
    sprites: Vec<Sprite>,
}

impl ApproxPass {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = crate::pipeline::module(
            device,
            "Basique",
            include_str!("../../../shaders/approx.wgsl").into(),
        );
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("Basique"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vertex"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fragment"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let instances = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("Instances Basique"),
            size: (CAPACITY * size_of::<Sprite>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let group = crate::pipeline::group(
            device,
            &pipeline.get_bind_group_layout(0),
            &[(0, crate::pipeline::buf(&instances))],
        );
        Self {
            pipeline,
            group,
            instances,
            sprites: Vec::with_capacity(CAPACITY),
        }
    }

    pub fn encode(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        state: &ApproxState,
        camera: &Camera,
        size: [u32; 2],
        world_height: f64,
    ) {
        let [w, h] = size.map(f64::from);
        if w == 0. || h == 0. {
            return;
        }
        let [forward, right, up] = camera.basis();
        let focal = h * 0.5 / (camera.pose.fov.to_radians() * 0.5).tan();
        let distance_sq = |p: [f32; 3]| {
            let d = sub(p.map(f64::from), camera.pose.position);
            dot(d, d) as f32
        };
        let bounds = |p: [f32; 3], radius: f64| {
            let d = sub(p.map(f64::from), camera.pose.position);
            let z = dot(d, forward);
            (z >= camera.near && z <= camera.far).then(|| {
                [
                    2. * dot(d, right) * focal / (z * w),
                    2. * dot(d, up) * focal / (z * h) + 2. * camera.framing_offset,
                    2. * radius / w,
                    2. * radius / h,
                ]
                .map(|v| v as f32)
            })
        };
        let color = |rgb: [u8; 3], alpha: f32| {
            [
                f32::from(rgb[0]) * alpha / 255.,
                f32::from(rgb[1]) * alpha / 255.,
                f32::from(rgb[2]) * alpha / 255.,
                alpha,
            ]
        };
        self.sprites.clear();
        let radius = (world_height * 0.75 * focal
            / f64::from(distance_sq([0.; 3])).sqrt().max(0.1))
        .min(w * 0.75)
        .max(8.);
        if let Some(b) = bounds([0.; 3], radius) {
            let f = state.ground_glow();
            self.sprites.push([
                b,
                color([255, 118, 38], 0.22 * f),
                color([120, 48, 16], 0.1 * f),
                [0.; 4],
                [0.45, 1., 0., 0.],
            ]);
        }
        let mut particles = state.primitives();
        let group = |l| match l {
            ApproxLayer::Smoke => 0,
            ApproxLayer::Ember => 2,
            _ => 1,
        };
        particles.sort_by(|a, b| {
            group(a.layer).cmp(&group(b.layer)).then_with(|| {
                if group(a.layer) == 2 {
                    a.slot.cmp(&b.slot)
                } else {
                    distance_sq(b.position).total_cmp(&distance_sq(a.position))
                }
            })
        });
        for p in particles {
            let base =
                f64::from(p.radius) * focal / f64::from(distance_sq(p.position)).max(1e-4).sqrt();
            let radius = match p.layer {
                ApproxLayer::Smoke => (base * 1.45).max(3.).min(w * 0.35),
                ApproxLayer::Ember => f64::from(p.radius),
                _ => base.max(2.5).min(w * 0.3) * f64::from(p.radius_scale),
            };
            let Some(b) = bounds(p.position, radius) else {
                continue;
            };
            let inner = color(p.colors[0], p.alpha[0]);
            let middle = if matches!(p.layer, ApproxLayer::Ember) {
                inner
            } else {
                color(p.colors[1], p.alpha[1])
            };
            self.sprites.push([
                b,
                inner,
                middle,
                color(p.colors[2], p.alpha[2]),
                [
                    p.stops.get(1).copied().unwrap_or(1.),
                    if matches!(p.layer, ApproxLayer::Smoke) {
                        1.
                    } else {
                        0.
                    },
                    0.,
                    0.,
                ],
            ]);
        }
        queue.write_buffer(&self.instances, 0, bytemuck::cast_slice(&self.sprites));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("Basique"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
                resolve_target: None,
                depth_slice: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 11. / 255.,
                        g: 11. / 255.,
                        b: 14. / 255.,
                        a: 1.,
                    }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.group, &[]);
        pass.draw(0..6, 0..self.sprites.len() as u32);
    }
}
