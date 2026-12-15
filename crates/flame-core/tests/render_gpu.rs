//! Explicit native GPU comparison, isolated from frame loops and held under 47391.
use flame_core::{
    context::*,
    grid::{Grid, Tier},
    render::FlameRenderParams,
    render_cpu::*,
    sim::Core,
};
fn read(device: &wgpu::Device, queue: &wgpu::Queue, t: &wgpu::Texture, bpp: u32) -> Vec<u8> {
    let s = t.size();
    let row = (s.width * bpp).div_ceil(256) * 256;
    let size = u64::from(row * s.height * s.depth_or_array_layers);
    let b = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("explicit render test read"),
        size,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut e = device.create_command_encoder(&Default::default());
    e.copy_texture_to_buffer(
        t.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &b,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(row),
                rows_per_image: Some(s.height),
            },
        },
        s,
    );
    queue.submit([e.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    b.map_async(wgpu::MapMode::Read, .., move |v| tx.send(v).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv().unwrap().unwrap();
    let mapped = b.get_mapped_range(..).unwrap();
    let bytes = mapped
        .chunks(row as usize)
        .flat_map(|r| r[..(s.width * bpp) as usize].iter().copied())
        .collect();
    drop(mapped);
    b.unmap();
    b.destroy();
    bytes
}
fn half_field(device: &wgpu::Device, queue: &wgpu::Queue, t: &wgpu::Texture) -> Vec<V4> {
    read(device, queue, t, 8)
        .as_chunks::<8>()
        .0
        .iter()
        .map(|c| {
            std::array::from_fn(|i| {
                half::f16::from_bits(u16::from_le_bytes([c[2 * i], c[2 * i + 1]])).to_f64()
            })
        })
        .collect()
}
fn compare(a: &[V4], b: &[V4], label: &str, abs: f64, relative: f64) {
    assert_eq!(a.len(), b.len());
    for (i, (a, b)) in a.iter().zip(b).enumerate() {
        for c in 0..4 {
            assert!(
                a[c].is_finite() && (a[c] - b[c]).abs() <= abs + relative * b[c].abs(),
                "{label} texel {i} channel {c}: {} != {}",
                a[c],
                b[c]
            );
        }
    }
}
#[test]
#[ignore = "native GPU campaign, run rust:render:gpu under exclusive lock"]
fn all_render_kernels_and_lifecycle() {
    let _lock = campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(request_device(&adapter)).unwrap();
    for mut recipe in flame_core::recipe::recipes() {
        // Smooth synthetic oracle: obstacle thresholds are exercised separately below.
        recipe.solids.clear();
        let grid = Grid::with_dims(Tier::S, recipe.world_height, [8, 16, 8]).unwrap();
        let mut core = Core::with_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe.clone(),
            grid.clone(),
        )
        .unwrap();
        core.reset();
        core.volumetric_mut()
            .unwrap()
            .render
            .resize(&device, 64, 48)
            .unwrap();
        let patch = serde_json::json!({"detailAmplitude":0,"lightSteps":5,"raySteps":48,"renderScale":0.75});
        core.volumetric_mut()
            .unwrap()
            .render
            .set_render_params(&device, &patch)
            .unwrap();
        let params: FlameRenderParams = core.render.params().clone();
        let mask = flame_core::cpu::brushes::rasterize(&grid, &recipe.solids);
        let scalars = (0..grid.cell_count)
            .map(|i| {
                flame_core::cpu::solver::half_store([
                    0.,
                    0.7 + (i % 8) as f64 * 0.13,
                    0.03 + (i / 8 % 16) as f64 * 0.002,
                    0.1,
                ])
            })
            .collect::<Vec<_>>();
        let bytes: Vec<u16> = scalars
            .iter()
            .flat_map(|v| v.map(|x| half::f16::from_f32(x as f32).to_bits()))
            .collect();
        core.upload_scalars(bytemuck::cast_slice(&bytes)).unwrap();
        let cpu = RenderFields::new(grid.clone(), params.clone(), scalars, &mask);
        core.frame(None, false, false, None);
        let light = half_field(&device, &queue, &core.render.light_field().texture);
        compare(&light, &cpu.light, "light", 0.003, 0.003);
        let raw = half_field(&device, &queue, &core.render.volume_field().texture);
        let resolved = half_field(&device, &queue, &core.render.resolved_field().texture);
        assert_eq!(raw, resolved, "first frame discards history");
        let expected = (0..48 * 36)
            .map(|i| {
                cpu.raymarch(
                    core.render.camera(),
                    [(i % 48) as f64 + 0.5, (i / 48) as f64 + 0.5],
                    [48, 36],
                    0.,
                    0,
                )
            })
            .collect::<Vec<_>>();
        compare(&raw, &expected, &recipe.id, 0.015, 0.015);
        let gpu_bloom = half_field(&device, &queue, &core.render.bloom_field().texture);
        let (cpu_bloom, _) = bloom_image(&resolved, [48, 36], [64, 48], &params);
        compare(&gpu_bloom, &cpu_bloom, "bloom", 0.004, 0.007);
        core.frame(None, false, false, None);
        let raw2 = half_field(&device, &queue, &core.render.volume_field().texture);
        let res2 = half_field(&device, &queue, &core.render.resolved_field().texture);
        let expected = (0..48 * 36)
            .map(|i| {
                let x = i % 48;
                let y = i / 48;
                let taps = (-1..=1)
                    .flat_map(|dy| {
                        (-1..=1).map(move |dx| {
                            ((x as i32 + dx).clamp(0, 47) + 48 * (y as i32 + dy).clamp(0, 35))
                                as usize
                        })
                    })
                    .map(|j| raw2[j])
                    .collect::<Vec<_>>();
                flame_core::cpu::solver::half_store(temporal(
                    raw2[i],
                    resolved[i],
                    &taps,
                    params.temporal_blend,
                ))
            })
            .collect::<Vec<_>>();
        compare(&res2, &expected, "temporal", 0.002, 0.002);
        core.volumetric_mut()
            .unwrap()
            .render
            .set_render_params(
                &device,
                &serde_json::json!({"temporalBlend":0,"emptySpaceSkip":0}),
            )
            .unwrap();
        core.frame(None, false, true, None);
        let fixed = half_field(&device, &queue, &core.render.volume_field().texture);
        assert_eq!(
            half_field(&device, &queue, &core.render.resolved_field().texture),
            fixed
        );
        core.volumetric_mut()
            .unwrap()
            .render
            .set_render_params(&device, &serde_json::json!({"emptySpaceSkip":1}))
            .unwrap();
        core.frame(None, false, true, None);
        compare(
            &half_field(&device, &queue, &core.render.volume_field().texture),
            &fixed,
            "skip rollback",
            0.0001,
            0.0001,
        );
        // Borrow a C42-compatible scene view; composition must use linear colour.
        let scene = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("test scene"),
            size: wgpu::Extent3d {
                width: 64,
                height: 48,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let color = [0.1, 0.2, 0.3, 1.].map(|v| half::f16::from_f32(v).to_bits());
        let color_data: Vec<u16> = (0..64 * 48).flat_map(|_| color).collect();
        queue.write_texture(
            scene.as_image_copy(),
            bytemuck::cast_slice(&color_data),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(64 * 8),
                rows_per_image: Some(48),
            },
            scene.size(),
        );
        core.volumetric_mut()
            .unwrap()
            .render
            .set_scene_color(&device, Some(&scene.create_view(&Default::default())))
            .unwrap();
        core.frame(None, false, true, None);
        let pixels = read(&device, &queue, &core.render.output.texture, 4);
        let bloom = half_field(&device, &queue, &core.render.bloom_field().texture);
        for i in 0..64 * 48 {
            let uv = [
                (i % 64) as f64 / 64. + 0.5 / 64.,
                (i / 64) as f64 / 48. + 0.5 / 48.,
                0.5,
            ];
            let v = sample(&fixed, [48, 36, 1], uv, false);
            let b = sample(&bloom, [32, 24, 1], uv, false);
            let expected = composite(
                [0.1, 0.2, 0.3].map(|v| half::f16::from_f32(v).to_f64()),
                v,
                [b[0], b[1], b[2]],
            );
            for c in 0..3 {
                assert!(
                    (f64::from(pixels[i * 4 + c]) - expected[c] * 255.).abs() < 2.,
                    "composite {i}/{c}"
                );
            }
        }
        core.volumetric_mut()
            .unwrap()
            .render
            .set_scene_color(&device, None)
            .unwrap();
        scene.destroy();
        // C42 depth at the near plane must hide the entire volume; removing it
        // restores the exact fixed-jitter image, without any GPU -> CPU picking.
        let depth = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("test opaque near depth"),
            size: scene.size(),
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        let depth_view = depth.create_view(&Default::default());
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("clear opaque depth"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(0.),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
        }
        queue.submit([encoder.finish()]);
        core.volumetric_mut()
            .unwrap()
            .render
            .set_scene_depth(&device, Some(&depth_view))
            .unwrap();
        core.frame(None, false, true, None);
        assert!(
            half_field(&device, &queue, &core.render.volume_field().texture)
                .iter()
                .all(|v| *v == [0.; 4])
        );
        core.volumetric_mut()
            .unwrap()
            .render
            .set_scene_depth(&device, None)
            .unwrap();
        core.frame(None, false, true, None);
        assert_eq!(
            half_field(&device, &queue, &core.render.volume_field().texture),
            fixed
        );
        depth.destroy();
        for size in [[1, 1], [63, 47], [64, 48]] {
            core.resize(size[0], size[1]).unwrap();
            core.frame(None, false, false, None);
            let export = core.copy_image();
            assert_eq!(
                export.size(),
                u64::from((size[0] * 4).div_ceil(256) * 256 * size[1])
            );
            device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            export.destroy();
        }
        let previous_pose = core.get_camera_pose();
        core.set_framing_offset(0.2);
        assert!(
            core.pick_world([0., 0.])
                .unwrap()
                .iter()
                .all(|v| v.is_finite())
        );
        let mut pose = previous_pose.clone();
        pose.position[0] += 0.1;
        core.set_camera_pose(pose.clone()).unwrap();
        assert_eq!(core.get_camera_pose(), pose);
        core.set_framing_offset(0.);
        core.set_camera_pose(previous_pose).unwrap();
        if recipe.id == "bois" {
            // The attachment performs the sRGB transfer when its format is sRGB;
            // WGSL must not apply it twice (native surface and web canvas paths).
            let mut srgb = Core::with_grid(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8UnormSrgb,
                recipe.clone(),
                grid.clone(),
            )
            .unwrap();
            srgb.reset();
            srgb.resize(64, 48).unwrap();
            srgb.upload_scalars(bytemuck::cast_slice(&bytes)).unwrap();
            srgb.set_render_params(&serde_json::to_value(core.render_params()).unwrap())
                .unwrap();
            core.frame(None, false, true, None);
            srgb.frame(None, false, true, None);
            let a = read(&device, &queue, &core.render.output.texture, 4);
            let b = read(&device, &queue, &srgb.render.output.texture, 4);
            assert!(a.iter().zip(b).all(|(a, b)| a.abs_diff(b) <= 1));
            srgb.set_framing_offset(0.2);
            let mut pose = srgb.get_camera_pose();
            pose.position[0] += 0.1;
            srgb.set_camera_pose(pose.clone()).unwrap();
            srgb.reconfigure("bois", Tier::S).unwrap();
            assert_eq!(srgb.render.size(), [64, 48]);
            assert_eq!(srgb.get_camera_pose(), pose);
            assert_eq!(srgb.render.camera().framing_offset, 0.2);
            srgb.dispose();
        }
        core.volumetric_mut()
            .unwrap()
            .render
            .set_render_params(
                &device,
                &serde_json::json!({"detailAmplitude":8,"lightSteps":64}),
            )
            .unwrap();
        core.frame(None, false, true, None);
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        core.set_obstacle_mask(&vec![255; grid.cell_count]).unwrap();
        core.frame(None, false, true, None);
        assert!(
            half_field(&device, &queue, &core.render.volume_field().texture)
                .iter()
                .all(|v| *v == [0.; 4])
        );
        core.dispose();
        core.dispose();
        assert!(
            core.volumetric_mut()
                .unwrap()
                .render
                .set_render_params(&device, &serde_json::json!({"exposure":1}))
                .is_err()
        );
        println!(
            "{}: GPU light/ray/temporal/bloom/composite, resize and disposal PASS",
            recipe.id
        );
    }
}
