//! Scene GPU probes: linear radiance vs f64 mirror, depth, replacement and disposal.
use flame_core::scene::*;
fn read(device: &wgpu::Device, queue: &wgpu::Queue, texture: &wgpu::Texture) -> Vec<u8> {
    let depth = texture.format() == wgpu::TextureFormat::Depth32Float;
    let bpp = if depth { 4 } else { 8 };
    let row = 256u32;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("scene explicit parity read"),
        size: u64::from(row * texture.height()),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    let mut src = texture.as_image_copy();
    if depth {
        src.aspect = wgpu::TextureAspect::DepthOnly;
    }
    encoder.copy_texture_to_buffer(
        src,
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(row),
                rows_per_image: Some(texture.height()),
            },
        },
        texture.size(),
    );
    queue.submit([encoder.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv().unwrap().unwrap();
    let data = buffer
        .slice(..)
        .get_mapped_range()
        .unwrap()
        .chunks_exact(row as usize)
        .flat_map(|r| r[..texture.width() as usize * bpp].to_vec())
        .collect();
    buffer.unmap();
    buffer.destroy();
    data
}
fn render(scene: &ScenePass, device: &wgpu::Device, queue: &wgpu::Queue) {
    let mut e = device.create_command_encoder(&Default::default());
    scene.encode(&mut e, None).unwrap();
    queue.submit([e.finish()]);
}
#[test]
#[ignore = "GPU campaign; npm run rust:scene:gpu"]
fn standard_material_depth_and_lifecycle() {
    let _lock = flame_core::context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::PRIMARY,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let mut scene = ScenePass::new(&device, &queue, 1, 1).unwrap();
    let camera = SceneCamera::perspective(
        CameraPose {
            position: [0., 0., 2.],
            target: [0.; 3],
            fov: 60.,
        },
        1.,
        0.1,
        20.,
        0.,
    )
    .unwrap();
    let key = [-0.45, 0.8, 0.4];
    let light = cpu::FireLight {
        position: [0.2, 0.3, 1.],
        intensity: 1.3,
    };
    scene.update(camera, key, light).unwrap();
    let mut mesh = PropMesh {
        name: "test plane".into(),
        positions: vec![[-1., -1., 0.], [1., -1., 0.], [1., 1., 0.], [-1., 1., 0.]],
        normals: vec![[0., 0., 1.]; 4],
        colors: vec![],
        indices: vec![0, 1, 2, 0, 2, 3],
        world: IDENTITY,
        material: StandardMaterial {
            color: [0.2, 0.4, 0.7],
            roughness: 0.5,
            metalness: 0.,
            emissive: [0.01, 0.02, 0.03],
            double_sided: false,
        },
    };
    let lut = reference().dfg;
    for roughness in [0.01f32, 0.2, 0.9, 1.] {
        for metalness in [0.0f32, 0.5, 1.] {
            mesh.material.roughness = roughness;
            mesh.material.metalness = metalness;
            scene.set_props(&[mesh.clone()]).unwrap();
            render(&scene, &device, &queue);
            let data = read(&device, &queue, scene.color_texture());
            let got: [f64; 4] = std::array::from_fn(|i| {
                half::f16::from_bits(u16::from_le_bytes([data[i * 2], data[i * 2 + 1]])).to_f64()
            });
            let base = mesh.material.color.map(f64::from);
            let surface = || cpu::Surface {
                base,
                metalness: f64::from(metalness),
                roughness: f64::from(roughness).max(0.0525),
                normal: [0., 0., 1.],
                view: [0., 0., 1.],
            };
            let k = cpu::direct(
                surface(),
                cpu::normalize(key.map(f64::from)),
                cpu::color(0xfff1e0).map(|v| v * 0.35),
                &lut,
            );
            let f = cpu::direct(
                surface(),
                cpu::normalize(light.position),
                cpu::color(0xff9a4a).map(|v| {
                    v * light.intensity / cpu::dot(light.position, light.position).max(0.01)
                }),
                &lut,
            );
            let sky = cpu::color(0x8899aa);
            let ground = cpu::color(0x1a1410);
            for i in 0..3 {
                let expected = k[i]
                    + f[i]
                    + (sky[i] + ground[i]) * 0.125 * base[i] * (1. - f64::from(metalness))
                        / std::f64::consts::PI
                    + f64::from(mesh.material.emissive[i]);
                assert!(
                    (got[i] - expected).abs() < 0.001 + expected * 0.002,
                    "rough {roughness} metal {metalness} channel {i}: {} vs {expected}",
                    got[i]
                );
            }
            assert_eq!(got[3], 1.);
        }
    }
    let depth = read(&device, &queue, scene.depth_texture());
    let z = f32::from_le_bytes(depth.try_into().unwrap());
    assert!((z - 0.9547739).abs() < 1e-6);
    let before = read(&device, &queue, scene.color_texture());
    let mut bad = mesh.clone();
    bad.indices[0] = u32::MAX;
    assert!(scene.set_props(&[bad]).is_err());
    render(&scene, &device, &queue);
    assert_eq!(before, read(&device, &queue, scene.color_texture()));
    // Reflected nonuniform transforms preserve outward winding and normal matrix.
    mesh.world[0][0] = -2.;
    mesh.world[1][1] = 0.5;
    scene.set_props(&[mesh]).unwrap();
    render(&scene, &device, &queue);
    assert_eq!(before, read(&device, &queue, scene.color_texture()));
    scene.set_props(&[]).unwrap();
    render(&scene, &device, &queue);
    let depth = read(&device, &queue, scene.depth_texture());
    assert_eq!(f32::from_le_bytes(depth.try_into().unwrap()), 1.);
    assert!(scene.resize(0, 2).is_err());
    scene.resize(2, 2).unwrap();
    assert_eq!(scene.color_texture().width(), 2);
    render(&scene, &device, &queue);
    scene.dispose();
    scene.dispose();
    assert!(scene.set_props(&[]).is_err());
    assert!(scene.update(camera, key, light).is_err());
    assert!(scene.resize(1, 1).is_err());
    // Same borrowed device remains usable by a successor.
    let successor = ScenePass::new(&device, &queue, 1, 1).unwrap();
    successor.update(camera, key, light).unwrap();
    render(&successor, &device, &queue);
    println!(
        "C42 GPU material, depth, transform and lifecycle PASS on {:?}",
        adapter.get_info()
    );
}
