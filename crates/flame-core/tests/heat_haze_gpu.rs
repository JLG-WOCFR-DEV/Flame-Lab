//! Real native entry points. All transfers below are explicit offscreen probes after frame().
use flame_core::{
    context::{campaign_lock, request_device},
    field::Field,
    grid::Tier,
    render::PostEffect,
    sim::VolumetricCore as Core,
};
use std::{fs, path::Path};
use wgpu::util::DeviceExt;

fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    pollster::block_on(request_device(&adapter)).unwrap()
}

fn bytes(core: &Core, field: &Field, bpp: u32) -> Vec<u8> {
    let read = field.copy_to_buffer(&core.device, &core.queue, bpp);
    let (send, recv) = std::sync::mpsc::channel();
    read.buffer
        .map_async(wgpu::MapMode::Read, .., move |r| send.send(r).unwrap());
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    recv.recv().unwrap().unwrap();
    let data = read.unpad(&read.buffer.get_mapped_range(..).unwrap());
    read.buffer.unmap();
    data
}

fn texture(
    core: &Core,
    size: [u32; 2],
    format: wgpu::TextureFormat,
    usage: wgpu::TextureUsages,
) -> wgpu::Texture {
    core.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("C139 paired scene"),
        size: wgpu::Extent3d {
            width: size[0],
            height: size[1],
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: usage | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
}

// A depth attachment can only be populated through a render pass on WebGPU.
fn write_depth(core: &Core, target: &wgpu::TextureView, width: u32, data: &[u8]) {
    let storage = core
        .device
        .create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("TSL depth samples"),
            contents: data,
            usage: wgpu::BufferUsages::STORAGE,
        });
    let source = format!(
        r#"
        @group(0) @binding(0) var<storage,read> depths:array<f32>;
        @vertex fn vertex(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {{
            let p=vec2f(f32((i<<1u)&2u),f32(i&2u));return vec4f(p*2.0-1.0,0,1);
        }}
        @fragment fn depth(@builtin(position) p:vec4f)->@builtin(frag_depth) f32 {{return depths[u32(p.y)*{width}u+u32(p.x)];}}
    "#
    );
    let module = core
        .device
        .create_shader_module(wgpu::ShaderModuleDescriptor {
            label: None,
            source: wgpu::ShaderSource::Wgsl(source.into()),
        });
    let pipeline = core
        .device
        .create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: None,
            layout: None,
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vertex"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            primitive: Default::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Always),
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("depth"),
                targets: &[],
                compilation_options: Default::default(),
            }),
            multiview_mask: None,
            cache: None,
        });
    let group = core.device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout: &pipeline.get_bind_group_layout(0),
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: storage.as_entire_binding(),
        }],
    });
    let mut encoder = core.device.create_command_encoder(&Default::default());
    {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: target,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Clear(1.),
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            ..Default::default()
        });
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, &group, &[]);
        pass.draw(0..3, 0..1);
    }
    core.queue.submit([encoder.finish()]);
}

fn compose(core: &mut Core) -> Vec<u8> {
    let mut encoder = core.device.create_command_encoder(&Default::default());
    core.render
        .encode_post_profile(&mut encoder, &core.queue, PostEffect::Composite, None);
    core.queue.submit([encoder.finish()]);
    bytes(core, &core.render.output, 4)
}

// Feed the independent f64 oracle the full TSL depth and half-float heat,
// without using the GPU's coverage or its ray endpoints.
fn rust_field(core: &Core, depth_bytes: &[u8], scalar_bytes: &[u8]) -> Vec<f32> {
    use flame_core::{
        cpu::heat_haze::{HazeRay, march},
        render::camera::dot,
        render_cpu::sample,
    };
    let cam = core.render.camera();
    let [forward, right, up] = cam.basis();
    let [w, h] = core.render.size();
    let [fw, fh] = [w / 4, h / 4];
    let mut output = Vec::with_capacity((fw * fh * 4) as usize);
    let scalar: Vec<_> = scalar_bytes
        .as_chunks::<8>()
        .0
        .iter()
        .map(|p| {
            let heat = half::f16::from_le_bytes([p[2], p[3]]).to_f64();
            [0., heat, 0., 0.]
        })
        .collect();
    let dims = core.grid.dims.map(|d| d as usize);
    for y in 0..fh {
        for x in 0..fw {
            let uv = [
                (f64::from(x) + 0.5) / f64::from(fw),
                (f64::from(y) + 0.5) / f64::from(fh),
            ];
            let direction = cam.ray([2. * uv[0] - 1., 1. - 2. * uv[1]]);
            let at = 4
                * ((uv[0] * f64::from(w)) as usize + w as usize * (uv[1] * f64::from(h)) as usize);
            let z = f64::from(f32::from_le_bytes(
                depth_bytes[at..at + 4].try_into().unwrap(),
            ));
            let view_z = cam.near * cam.far / (cam.far - z * (cam.far - cam.near));
            let ray = HazeRay {
                origin: cam.pose.position,
                direction,
                right,
                up,
                forward,
                box_min: core.grid.origin(),
                box_size: core.grid.world_size,
                cell_size: core.grid.cell_size,
                scene_t: view_z / dot(direction, forward),
            };
            output.extend(march(&ray, |uv| sample(&scalar, dims, uv, false)[1]).map(|v| v as f32));
        }
    }
    output
}

#[test]
#[ignore = "explicit Metal replay of c139-capture under 47391"]
fn paired_detailed_sequence() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let r = flame_core::recipe::native("bois").unwrap();
    let g = r.grid(Tier::M);
    let mut core = Core::with_grid(device, queue, wgpu::TextureFormat::Rgba8Unorm, r, g).unwrap();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C139");
    let mut last_time: Option<f64> = None;
    for i in 0..4 {
        let dir = root.join(format!("frame-{i}"));
        let m: serde_json::Value =
            serde_json::from_slice(&fs::read(dir.join("meta.json")).unwrap()).unwrap();
        let size: [u32; 2] = serde_json::from_value(m["size"].clone()).unwrap();
        assert_eq!(m["profile"], "detailed");
        assert_eq!(m["dims"], serde_json::json!(core.grid.dims));
        let time = m["time"].as_f64().unwrap();
        if let Some(last) = last_time {
            assert!((time - last - 1.0_f64 / 60.).abs() < 1e-7);
        }
        last_time = Some(time);
        core.resize(size[0], size[1]).unwrap();
        core.set_camera_pose(serde_json::from_value(m["pose"].clone()).unwrap())
            .unwrap();
        core.set_render_params(&serde_json::json!({"renderScale":m["renderScale"],"bloomStrength":0,"temporalBlend":0})).unwrap();
        let cam = core.render.camera();
        assert!((cam.near - m["scene"]["near"].as_f64().unwrap()).abs() < 1e-8);
        assert!((cam.far - m["scene"]["far"].as_f64().unwrap()).abs() < 1e-8);
        let color = texture(
            &core,
            size,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureUsages::COPY_DST,
        );
        let raw = fs::read(dir.join("color.bin")).unwrap();
        assert_eq!(raw.len(), (size[0] * size[1] * 8) as usize);
        core.queue.write_texture(
            color.as_image_copy(),
            &raw,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(size[0] * 8),
                rows_per_image: None,
            },
            color.size(),
        );
        core.render
            .set_scene_color(&core.device, Some(&color.create_view(&Default::default())))
            .unwrap();
        let depth = texture(
            &core,
            size,
            wgpu::TextureFormat::Depth32Float,
            wgpu::TextureUsages::RENDER_ATTACHMENT,
        )
        .create_view(&Default::default());
        let raw = fs::read(dir.join("depth.bin")).unwrap();
        assert_eq!(raw.len(), (size[0] * size[1] * 4) as usize);
        write_depth(&core, &depth, size[0], &raw);
        core.render
            .set_scene_depth(&core.device, Some(&depth))
            .unwrap();
        let scalars = fs::read(dir.join("scalars.bin")).unwrap();
        core.upload_scalars(&scalars).unwrap();
        let cpu = rust_field(&core, &raw, &scalars);
        fs::write(dir.join("rust-field.f32"), bytemuck::cast_slice(&cpu)).unwrap();
        core.set_heat_haze_profile("detailed", None, false).unwrap();
        core.frame(None, false, true, None);
        let field = core.render.heat_haze_field().unwrap();
        fs::write(dir.join("native-field.bin"), bytes(&core, field, 8)).unwrap();
        let resolved = core.render.resolved_field();
        let vol = fs::read(dir.join("volume.bin")).unwrap();
        assert_eq!(
            vol.len(),
            (resolved.texture.width() * resolved.texture.height() * 8) as usize
        );
        resolved.upload(&core.queue, &vol, 8);
        fs::write(dir.join("native-on.rgba"), compose(&mut core)).unwrap();
        core.set_heat_haze_profile("balanced", None, false).unwrap();
        fs::write(dir.join("native-off.rgba"), compose(&mut core)).unwrap();
    }
}

#[test]
#[ignore = "explicit Metal cold/occlusion/lifecycle and C136 witness under 47391"]
fn rollback_and_lifecycle() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut core = Core::for_recipe(
        device,
        queue,
        wgpu::TextureFormat::Rgba8Unorm,
        "bois",
        Tier::S,
    )
    .unwrap();
    core.resize(323, 227).unwrap();
    core.set_heat_haze_profile("detailed", None, false).unwrap();
    core.frame(None, false, true, None);
    let field = core.render.heat_haze_field().unwrap();
    assert_eq!([field.texture.width(), field.texture.height()], [80, 56]);
    assert!(bytes(&core, field, 8).iter().all(|v| *v == 0));
    core.resize(320, 224).unwrap();
    for _ in 0..30 {
        core.frame(None, true, true, None);
    }
    let field = core.render.heat_haze_field().unwrap();
    assert!(bytes(&core, field, 8).iter().any(|v| *v != 0));
    let before = bytes(&core, &core.render.output, 4);
    core.set_heat_haze_profile("ultra", None, false).unwrap();
    core.set_heat_haze_profile("balanced", None, false).unwrap();
    let plain = compose(&mut core);
    assert_ne!(before, plain);
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C139");
    if let Ok(reference) = fs::read(root.join("reference-c136.rgba")) {
        assert!(reference == plain, "C136 byte mismatch");
    }
    if root.is_dir() {
        fs::write(root.join("rollback.rgba"), &plain).unwrap();
    }
    assert_eq!(
        plain
            .iter()
            .fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ u64::from(*b))
                .wrapping_mul(0x0100_0000_01b3)),
        0xf11f_af0a_1ad4_e647
    );
    for mode in ["fluid", "approx", "balanced"] {
        core.set_heat_haze_profile("detailed", None, false).unwrap();
        core.set_heat_haze_profile(mode, None, false).unwrap();
        assert!(core.render.heat_haze_field().is_none());
    }
    core.render.set_scene_color(&core.device, None).unwrap();
    core.render.set_scene_depth(&core.device, None).unwrap();
    core.set_heat_haze_profile("balanced", Some("on"), false)
        .unwrap();
    assert!(core.render.heat_haze_field().is_some());
    assert!(
        core.set_heat_haze_profile("detailed", Some("unknown"), false)
            .is_err()
    );
    assert!(core.render.heat_haze_field().is_some());
    core.set_heat_haze_profile("detailed", Some("on"), true)
        .unwrap();
    assert!(core.render.heat_haze_field().is_none());
    core.set_heat_haze_profile("ultra", Some("off"), false)
        .unwrap();
    assert!(core.render.heat_haze_field().is_none());
    core.scene = None;
    core.set_heat_haze_profile("detailed", None, false).unwrap();
    let depth = texture(
        &core,
        [1, 1],
        wgpu::TextureFormat::Depth32Float,
        wgpu::TextureUsages::RENDER_ATTACHMENT,
    )
    .create_view(&Default::default());
    write_depth(&core, &depth, 1, &0_f32.to_le_bytes());
    core.render
        .set_scene_depth(&core.device, Some(&depth))
        .unwrap();
    core.frame(None, false, true, None);
    assert!(
        bytes(&core, core.render.heat_haze_field().unwrap(), 8)
            .iter()
            .all(|v| *v == 0)
    );
    core.dispose();
    core.dispose();
    assert!(core.render.heat_haze_field().is_none());
    assert!(core.set_heat_haze_profile("detailed", None, false).is_err());
}

#[test]
#[ignore = "explicit Metal two-sided depth guard and screen edges under 47391"]
fn composite_guards_on_stripes() {
    use flame_core::{cpu::heat_haze::lookup, render_cpu::composite};
    const W: u32 = 384;
    const H: u32 = 256;
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let recipe = flame_core::recipe::native("bois").unwrap();
    let grid = recipe.grid(Tier::S);
    let mut core =
        Core::with_grid(device, queue, wgpu::TextureFormat::Rgba8Unorm, recipe, grid).unwrap();
    core.resize(W, H).unwrap();
    let color = texture(
        &core,
        [W, H],
        wgpu::TextureFormat::Rgba16Float,
        wgpu::TextureUsages::COPY_DST,
    );
    let stripe = |x: u32| if x % 4 < 2 { 0.015625 } else { 0.5 };
    let colors: Vec<u16> = (0..W * H)
        .flat_map(|i| [stripe(i % W), 0.125, 0.25, 1.].map(|v| half::f16::from_f64(v).to_bits()))
        .collect();
    core.queue.write_texture(
        color.as_image_copy(),
        bytemuck::cast_slice(&colors),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(W * 8),
            rows_per_image: None,
        },
        color.size(),
    );
    core.render
        .set_scene_color(&core.device, Some(&color.create_view(&Default::default())))
        .unwrap();
    let depth = texture(
        &core,
        [W, H],
        wgpu::TextureFormat::Depth32Float,
        wgpu::TextureUsages::RENDER_ATTACHMENT,
    )
    .create_view(&Default::default());
    let z: Vec<f32> = (0..W * H)
        .map(|p| {
            if (192..224).contains(&(p % W)) {
                0.
            } else {
                1.
            }
        })
        .collect();
    write_depth(&core, &depth, W, bytemuck::cast_slice(&z));
    core.render
        .set_scene_depth(&core.device, Some(&depth))
        .unwrap();
    core.set_heat_haze_profile("detailed", None, false).unwrap();
    core.frame(None, false, true, None);
    let field = [-100., 0., 3., 1.];
    let packed = field
        .map(|v| half::f16::from_f64(v).to_bits())
        .repeat((W * H / 16) as usize);
    core.render
        .heat_haze_field()
        .unwrap()
        .upload(&core.queue, bytemuck::cast_slice(&packed), 8);
    let actual = compose(&mut core);
    core.set_heat_haze_profile("balanced", None, false).unwrap();
    let plain = compose(&mut core);
    let camera = core.render.camera();
    let py = 1. / (camera.pose.fov.to_radians() / 2.).tan();
    let mut protected = 0;
    for y in 0..H {
        for x in 0..W {
            let at = ((y * W + x) * 4) as usize;
            let uv = [
                (f64::from(x) + 0.5) / f64::from(W),
                (f64::from(y) + 0.5) / f64::from(H),
            ];
            let land = lookup(
                field,
                2.,
                [py / camera.aspect, py],
                uv,
                6. * core.grid.cell_size,
                |[u, _]| {
                    if (192..224).contains(&((u * f64::from(W)) as u32)) {
                        camera.near
                    } else {
                        camera.far
                    }
                },
            );
            let sample = (land[0] * f64::from(W) - 0.5).clamp(0., f64::from(W - 1));
            let x0 = sample.floor() as u32;
            let red = stripe(x0) + (stripe((x0 + 1).min(W - 1)) - stripe(x0)) * sample.fract();
            let expected =
                composite([red, 0.125, 0.25], [0.; 4], [0.; 3]).map(|v| (v * 255.).round() as u8);
            for (got, want) in actual[at..at + 3].iter().zip(expected) {
                assert!(got.abs_diff(want) <= 2, "({x},{y}) {got} vs {want}");
            }
            if land == uv {
                assert_eq!(&actual[at..at + 4], &plain[at..at + 4]);
                protected += 1;
            }
        }
    }
    assert!(protected > 32 * H); // Both the foreground itself and rays landing inside it.
    assert_ne!(actual, plain);
}

#[test]
#[ignore = "explicit replay of four externally captured C126 cases under 47391"]
fn c126_parity_cases() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C139/c126");
    for id in ["bois", "piece", "brasier", "bougie"] {
        let dir = root.join(id);
        let m: serde_json::Value =
            serde_json::from_slice(&fs::read(dir.join("meta.json")).unwrap()).unwrap();
        let size: [u32; 2] = serde_json::from_value(m["canvas"].clone()).unwrap();
        let [w, h] = size.map(|n| n / 4);
        let recipe = flame_core::recipe::native(m["preset"].as_str().unwrap()).unwrap();
        let grid = recipe.grid(Tier::M);
        assert_eq!(m["dims"], serde_json::json!(grid.dims));
        let mut core = Core::with_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe,
            grid,
        )
        .unwrap();
        core.resize(size[0], size[1]).unwrap();
        core.set_camera_pose(serde_json::from_value(m["pose"].clone()).unwrap())
            .unwrap();
        let depth = texture(
            &core,
            [w, h],
            wgpu::TextureFormat::Depth32Float,
            wgpu::TextureUsages::RENDER_ATTACHMENT,
        )
        .create_view(&Default::default());
        let raw = fs::read(dir.join("depth.bin")).unwrap();
        assert_eq!(raw.len(), (w * h * 4) as usize);
        write_depth(&core, &depth, w, &raw);
        core.render
            .set_scene_depth(&core.device, Some(&depth))
            .unwrap();
        core.upload_scalars(&fs::read(dir.join("scalars.bin")).unwrap())
            .unwrap();
        core.set_heat_haze_profile("detailed", None, false).unwrap();
        core.frame(None, false, true, None);
        let field = core.render.heat_haze_field().unwrap();
        fs::write(dir.join("native-field.bin"), bytes(&core, field, 8)).unwrap();
    }
}
