//! C43 composed image and native performance; never run without the campaign lock.
use flame_core::{
    context::*,
    grid::{Grid, Tier},
    render_cpu::V4,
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

fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    println!("Adapter: {:?}", adapter.get_info());
    pollster::block_on(request_device(&adapter)).unwrap()
}
#[test]
#[ignore = "C43 GPU composed image, under 47391"]
fn composed_image_depth_resize_and_lifecycle() {
    use flame_core::scene::*;
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut recipe = flame_core::recipe::get("bois").unwrap();
    recipe.solids.clear();
    let grid = Grid::with_dims(Tier::S, recipe.world_height, [8, 16, 8]).unwrap();
    let mut core = Core::with_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        grid.clone(),
    )
    .unwrap();
    core.reset();
    core.resize(64, 48).unwrap();
    core.set_camera_pose(flame_core::render::CameraPose {
        position: [0., 0.5, 2.],
        target: [0., 0.5, 0.],
        fov: 40.,
    })
    .unwrap();
    core.set_render_params(&serde_json::json!({"renderScale":1.,"temporalBlend":0.,"bloomStrength":0.,"detailAmplitude":0.})).unwrap();
    let hot = [0., 1.5, 0.1, 0.2].map(|v| half::f16::from_f32(v).to_bits());
    let scalars: Vec<u16> = (0..grid.cell_count).flat_map(|_| hot).collect();
    core.upload_scalars(bytemuck::cast_slice(&scalars)).unwrap();
    core.set_props(&[]).unwrap();
    core.frame(None, false, true, None);
    let visible = half_field(&device, &queue, &core.render.volume_field().texture);
    assert!(visible.iter().any(|v| v[3] > 0.1));
    let pane = PropMesh {
        name: "foreground pane".into(),
        positions: vec![
            [-2., -2., 0.6],
            [2., -2., 0.6],
            [2., 3., 0.6],
            [-2., 3., 0.6],
        ],
        normals: vec![[0., 0., 1.]; 4],
        colors: vec![],
        indices: vec![0, 1, 2, 0, 2, 3],
        world: IDENTITY,
        material: StandardMaterial {
            color: [0.; 3],
            roughness: 1.,
            metalness: 0.,
            emissive: [0.25, 0.1, 0.02],
            double_sided: false,
        },
    };
    core.set_props(std::slice::from_ref(&pane)).unwrap();
    core.frame(None, false, true, None);
    assert!(
        half_field(&device, &queue, &core.render.volume_field().texture)
            .iter()
            .all(|v| *v == [0.; 4]),
        "opaque scene depth clips the volume"
    );
    let scene = half_field(
        &device,
        &queue,
        core.scene.as_ref().unwrap().pass.color_texture(),
    );
    let image = read(&device, &queue, &core.render.output.texture, 4);
    for (i, s) in scene.iter().enumerate() {
        let expected = flame_core::render_cpu::composite([s[0], s[1], s[2]], [0.; 4], [0.; 3]);
        for c in 0..3 {
            assert!(
                (f64::from(image[i * 4 + c]) - expected[c] * 255.).abs() < 2.,
                "linear scene before ACES"
            );
        }
    }
    let mut bad = pane.clone();
    bad.world[0][0] = f32::NAN;
    assert!(core.set_props(&[bad]).is_err());
    core.frame(None, false, true, None);
    assert_eq!(
        image,
        read(&device, &queue, &core.render.output.texture, 4),
        "invalid props preserve the prior image"
    );
    core.set_props(&[]).unwrap();
    core.frame(None, false, true, None);
    assert_eq!(
        visible,
        half_field(&device, &queue, &core.render.volume_field().texture),
        "removed props restore depth"
    );
    for [w, h] in [[63, 47], [80, 60]] {
        core.resize(w, h).unwrap();
        core.set_props(std::slice::from_ref(&pane)).unwrap();
        core.frame(None, false, true, None);
        assert_eq!(core.scene.as_ref().unwrap().pass.depth_texture().width(), w);
        assert!(
            half_field(&device, &queue, &core.render.volume_field().texture)
                .iter()
                .all(|v| *v == [0.; 4])
        );
    }
    core.reconfigure("bougie", Tier::S).unwrap();
    assert_eq!(core.render.size(), [80, 60]);
    assert!(core.scene.as_ref().unwrap().pass.mesh_count() > 1);
    core.frame(None, true, false, None);
    core.dispose();
    core.dispose();
    assert!(core.set_props(&[]).is_err());
}

fn buffer_read(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Vec<u8> {
    let (tx, rx) = std::sync::mpsc::channel();
    buffer.map_async(wgpu::MapMode::Read, .., move |v| tx.send(v).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv().unwrap().unwrap();
    let bytes = buffer.get_mapped_range(..).unwrap().to_vec();
    buffer.unmap();
    bytes
}
#[test]
#[ignore = "C43 native Bois M 120/600 frames, under 47391"]
fn measure_bois_m_with_decor() {
    use flame_core::scene::*;
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut core = Core::for_recipe(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        "bois",
        Tier::M,
    )
    .unwrap();
    let reference = reference();
    let mut props = vec![reference.floor];
    props.extend(
        reference
            .recipes
            .into_iter()
            .find(|r| r.id == "bois")
            .unwrap()
            .props,
    );
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    props.extend(load_gltf(root.join("public/scene-library/piece-v2.gltf"), IDENTITY).unwrap());
    core.set_props(&props).unwrap();
    core.reset();
    let q = device.create_query_set(&wgpu::QuerySetDescriptor {
        label: Some("C43 scene timestamps"),
        ty: wgpu::QueryType::Timestamp,
        count: 1200,
    });
    core.volumetric_mut()
        .unwrap()
        .scene
        .as_mut()
        .unwrap()
        .queries = Some(q.clone());
    for _ in 0..120 {
        core.frame(None, true, false, None);
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    }
    for f in 0..600 {
        core.frame(Some(f), true, false, None);
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    }
    // All readbacks below are after the timed window.
    core.resolve_timestamps(600);
    let raw = buffer_read(&device, &core.timestamps.query_read);
    let b = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 9600,
        usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let r = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 9600,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut e = device.create_command_encoder(&Default::default());
    e.resolve_query_set(&q, 0..1200, &b, 0);
    e.copy_buffer_to_buffer(&b, 0, &r, 0, 9600);
    queue.submit([e.finish()]);
    let ticks = |bytes: &[u8]| {
        bytes
            .as_chunks::<8>()
            .0
            .iter()
            .map(|b| u64::from_le_bytes(*b).to_string())
            .collect::<Vec<_>>()
    };
    let scene = buffer_read(&device, &r);
    let dir = root.join("artifacts/refonte/C43/native");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("measurements.json"),serde_json::json!({"frames":600,"warmup":120,"recipe":"bois","tier":"M","size":[1280,900],"scene":"floor + Bois props + piece-v2 glTF, identity transform","timestampStride":TIMESTAMP_STRIDE,"sections":SECTIONS,"timestampPeriodNs":queue.get_timestamp_period(),"ticks":ticks(&raw),"sceneTicks":ticks(&scene)}).to_string()).unwrap();
    let image = read(&device, &queue, &core.render.output.texture, 4);
    std::fs::write(dir.join("bois.rgba8"), image).unwrap();
    r.destroy();
    b.destroy();
    q.destroy();
    core.dispose();
}
