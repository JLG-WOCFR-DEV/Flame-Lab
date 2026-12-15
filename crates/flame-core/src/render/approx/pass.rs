use super::{ApproxLayer, ApproxState};
use crate::render::camera::{Camera, dot, sub};

type Sprite = [[f32; 4]; 5];
const CAPACITY: usize = 1 + super::MAX_PUFFS * 3 + super::MAX_EMBERS + super::MAX_DECOR_SPRITES;

pub struct ApproxPass {
    pipeline: wgpu::RenderPipeline,
    group: wgpu::BindGroup,
    instances: wgpu::Buffer,
    sprites: Vec<Sprite>,
    #[cfg(test)]
    timestamps: Option<(wgpu::QuerySet, u32)>,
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
            #[cfg(test)]
            timestamps: None,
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
        let radius = (state.world_height() * 0.75 * focal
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
        let project = |point| {
            let d = sub(point, camera.pose.position);
            let z = dot(d, forward);
            let xy = [
                dot(d, right) * focal / z,
                dot(d, up) * focal / z + h * camera.framing_offset,
            ];
            (xy, z, dot(d, d).sqrt())
        };
        let visible = |z| z >= camera.near && z <= camera.far;
        let pixel_bounds = |[x, y]: [f64; 2], [rx, ry]: [f64; 2]| {
            [2. * x / w, 2. * y / h, 2. * rx / w, 2. * ry / h].map(|v| v as f32)
        };
        let mut shape = |center, extent, fill, geometry, kind| {
            self.sprites.push([
                pixel_bounds(center, extent),
                fill,
                geometry,
                [extent[0] as f32, extent[1] as f32, 0., 0.],
                [0., 0., kind, 0.],
            ]);
        };
        let (coals, props) = state.decor();
        for (i, &[x, y, z, size, ash]) in coals.iter().enumerate() {
            let ([x, y], depth, _) = project([x, y, z]);
            if !visible(depth) {
                continue;
            }
            let r = size * focal / depth;
            let heat = state.coal_heat[i];
            let hot = [
                (35. + 215. * heat).round() as u8,
                (22. + 75. * heat.powi(3)).round() as u8,
                20,
            ];
            shape([x, y], [r * 1.3, r * 0.8], color(hot, 1.), [0.; 4], 1.);
            let rgb = if ash > 0.7 {
                [86, 81, 75]
            } else {
                [66, 61, 57]
            };
            shape(
                [x, y + r * 0.25],
                [r * ash, r * ash * 0.7],
                color(rgb, 1.),
                [0.; 4],
                1.,
            );
        }
        for prop in props {
            let ([x, y], depth, distance) = project(prop.a);
            match prop.shape {
                super::BrushShape::Capsule => {
                    let ([bx, by], end_depth, _) = project(prop.b);
                    if (depth > camera.far && end_depth > camera.far)
                        || ![x, y, bx, by].iter().all(|v| v.is_finite())
                    {
                        continue;
                    }
                    let center = std::array::from_fn(|i| (prop.a[i] + prop.b[i]) * 0.5);
                    let (_, _, distance) = project(center);
                    let r = (prop.radius * focal / distance.max(0.05)).max(1.);
                    let [dx, dy] = [(bx - x) * 0.5, (by - y) * 0.5];
                    shape(
                        [x + dx, y + dy],
                        [dx.abs() + r, dy.abs() + r],
                        color(prop.rgb, 1.),
                        [dx as f32, dy as f32, r as f32, 0.],
                        2.,
                    );
                }
                super::BrushShape::Box if visible(depth) => {
                    let extent =
                        [prop.b[0], prop.b[1]].map(|v| (v * focal / distance.max(0.1)).max(2.));
                    shape([x, y], extent, color(prop.rgb, 0.65), [0.; 4], 3.);
                }
                _ => {}
            }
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
            #[cfg(test)]
            timestamp_writes: self.timestamps.as_ref().map(|(query_set, index)| {
                wgpu::RenderPassTimestampWrites {
                    query_set,
                    beginning_of_pass_write_index: Some(*index),
                    end_of_pass_write_index: Some(*index + 1),
                }
            }),
            ..Default::default()
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.group, &[]);
        pass.draw(0..6, 0..self.sprites.len() as u32);
    }
}

#[test]
#[ignore = "Metal sous verrou 47391, timestamps hors boucle"]
fn cout_gpu_basique_et_fluide() {
    use crate::{context, grid::Tier, render::approx::*, sim::Core};
    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
    assert!(device.features().contains(wgpu::Features::TIMESTAMP_QUERY));
    const FRAMES: u32 = 30;
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let size = [256, 192];
    let target = crate::render::post::target(&device, "Mesure Basique", size, format);
    let read = |buffer: &wgpu::Buffer, bytes: u64| {
        let slice = buffer.slice(..bytes);
        let (send, receive) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            send.send(result).unwrap()
        });
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        receive.recv().unwrap().unwrap();
        let data = slice
            .get_mapped_range()
            .unwrap()
            .as_chunks::<8>()
            .0
            .iter()
            .map(|bytes| u64::from_le_bytes(*bytes))
            .collect::<Vec<_>>();
        buffer.unmap();
        data
    };
    let report = |recipe: &str, profile: &str, ticks: &[u64], stride: usize, end: usize| {
        let mut ms = ticks
            .chunks_exact(stride)
            .map(|row| {
                assert!(
                    row[0] > 0 && row[end] >= row[0],
                    "{recipe} {profile}: {} → {}",
                    row[0],
                    row[end]
                );
                (row[end] - row[0]) as f64 * f64::from(queue.get_timestamp_period()) / 1e6
            })
            .collect::<Vec<_>>();
        ms.sort_by(f64::total_cmp);
        println!(
            "{recipe} {profile} n={} median_ms={:.4} p95_ms={:.4}",
            ms.len(),
            (ms[14] + ms[15]) / 2.,
            ms[28]
        );
    };
    for recipe in ["bois", "torche", "brasier"] {
        let config = crate::recipe::native(recipe).unwrap();
        let grid = config.grid(Tier::S);
        let mut volume =
            Core::with_native_grid(device.clone(), queue.clone(), format, config, grid).unwrap();
        volume.reconfigure(recipe, Tier::S).unwrap();
        volume.resize(size[0], size[1]).unwrap();
        let _ = volume.set_render_profile("fluid").unwrap();
        let camera = volume.render.camera().clone();
        let mut state = ApproxState::new(recipe, DEFAULT_APPROX_SEED).unwrap();
        let mut pass = ApproxPass::new(&device, format);
        let queries = device.create_query_set(&wgpu::QuerySetDescriptor {
            label: Some("Mesure Basique"),
            ty: wgpu::QueryType::Timestamp,
            count: 2 * FRAMES,
        });
        for i in 0..60 + FRAMES {
            if i == 60 {
                device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            }
            if i >= 60 {
                pass.timestamps = Some((queries.clone(), 2 * (i - 60)));
            }
            state.step(APPROX_DT);
            let mut encoder = device.create_command_encoder(&Default::default());
            pass.encode(&queue, &mut encoder, &target.view, &state, &camera, size);
            queue.submit([encoder.finish()]);
        }
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let bytes = u64::from(FRAMES) * 16;
        let buffer = |usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: bytes,
                mapped_at_creation: false,
                usage,
            })
        };
        let resolve = buffer(wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC);
        let mapped = buffer(wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST);
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.resolve_query_set(&queries, 0..2 * FRAMES, &resolve, 0);
        encoder.copy_buffer_to_buffer(&resolve, 0, &mapped, 0, bytes);
        queue.submit([encoder.finish()]);
        report(recipe, "basic", &read(&mapped, bytes), 2, 1);

        for i in 0..60 + FRAMES {
            volume.frame(i.checked_sub(60), true, true, None);
        }
        volume.resolve_timestamps(FRAMES);
        let ticks = read(
            &volume.timestamps.query_read,
            u64::from(FRAMES * context::TIMESTAMP_STRIDE) * 8,
        );
        report(
            recipe,
            "fluid",
            &ticks,
            context::TIMESTAMP_STRIDE as usize,
            context::QUERIES_PER_FRAME as usize - 1,
        );
    }
}
