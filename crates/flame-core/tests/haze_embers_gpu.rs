//! C137 × C139 integration on Metal. Copies and maps only after Core::frame.
#![cfg(not(target_arch = "wasm32"))]
use flame_core::{
    context::{campaign_lock, request_device},
    grid::Tier,
    recipe,
    scene::CoreScene,
    sim::Core,
};

fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    pollster::block_on(request_device(&adapter)).unwrap()
}
fn image(core: &Core) -> Vec<u8> {
    let buffer = core.copy_image();
    let (send, recv) = std::sync::mpsc::channel();
    buffer.map_async(wgpu::MapMode::Read, .., move |r| send.send(r).unwrap());
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    recv.recv().unwrap().unwrap();
    let data = buffer.get_mapped_range(..).unwrap().to_vec();
    buffer.unmap();
    data
}
fn bois(device: &wgpu::Device, queue: &wgpu::Queue, embers: bool, haze: bool) -> Core {
    let recipe = recipe::native("bois").unwrap();
    let grid = recipe.grid(Tier::S);
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let (d, q) = (device.clone(), queue.clone());
    let mut core = if embers {
        Core::with_native_grid(d, q, format, recipe, grid).unwrap()
    } else {
        Core::with_grid(d, q, format, recipe, grid).unwrap()
    };
    core.volumetric_mut().unwrap().scene =
        Some(CoreScene::new(device, queue, "bois", core.render.size()).unwrap());
    core.bind_scene().unwrap();
    core.resize(320, 224).unwrap();
    let mode = if haze { "on" } else { "off" };
    core.set_heat_haze_profile("balanced", Some(mode), false)
        .unwrap();
    core.reset();
    core
}
/// Same frozen state for the four cores: 60 steps, jitter frozen.
fn run(cores: &mut [Core], steps: u32) -> Vec<Vec<u8>> {
    for core in cores.iter_mut() {
        for _ in 0..steps {
            core.frame(None, true, true, None);
        }
    }
    cores.iter().map(image).collect()
}

#[test]
#[ignore = "explicit Metal integration of embers and heat haze under 47391"]
fn embers_and_heat_haze() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    // Order: (embers, haze) = 00, 01, 10, 11.
    let mut cores: Vec<Core> = [(false, false), (false, true), (true, false), (true, true)]
        .into_iter()
        .map(|(e, h)| bois(&device, &queue, e, h))
        .collect();
    for (label, images) in [
        ("320×224", run(&mut cores, 60)),
        ("after resize 256×192", {
            for core in &mut cores {
                core.resize(256, 192).unwrap();
            }
            run(&mut cores, 30)
        }),
    ] {
        let [a, b, c, d] = [&images[0], &images[1], &images[2], &images[3]];
        assert!(a != b && c != d, "{label}: haze changes nothing");
        assert!(a != c, "{label}: embers invisible without haze");
        assert!(b != d, "{label}: embers invisible under haze");
        // The haze must compose the particles themselves, not only their halo.
        // Its displaced bilinear lookup spreads each spark over more pixels, so the
        // hazed contribution exceeds the plain one (1.79 and 1.48 measured on the M4);
        // composing only the halo drops it to 0.13 and 0.43.
        let delta = |x: &[u8], y: &[u8]| -> u64 {
            x.iter()
                .zip(y)
                .map(|(&p, &q)| u64::from(p.abs_diff(q)))
                .sum()
        };
        let ratio = delta(b, d) as f64 / delta(a, c) as f64;
        println!("{label}: ember contribution hazed/plain = {ratio:.3}");
        assert!(ratio >= 0.75, "{label}: hazed embers ratio {ratio}");
    }
    // Freeing embers while hazed composes the plain resolved volume again,
    // identical to the core that never had embers.
    cores[3].set_ember_rate(0.).unwrap();
    cores[1].frame(None, false, true, None);
    cores[3].frame(None, false, true, None);
    assert!(
        image(&cores[1]) == image(&cores[3]),
        "freed embers still composed under haze"
    );
    // A recipe change keeps the haze choice (on or off) of each core.
    for (i, core) in cores.iter_mut().enumerate() {
        core.reconfigure("brasier", Tier::S).unwrap();
        let hazed = i % 2 == 1;
        assert_eq!(
            core.render.heat_haze_field().is_some(),
            hazed,
            "core {i}: haze lost on reconfigure"
        );
        core.frame(None, true, true, None);
    }
    for core in &mut cores {
        core.dispose();
    }
}

fn field_bytes(core: &Core, field: &flame_core::field::Field, bpp: u32) -> Vec<u8> {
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

struct HdrImage {
    size: [usize; 3],
    pixels: Vec<[f64; 4]>,
}

impl HdrImage {
    fn read(core: &Core, field: &flame_core::field::Field) -> Self {
        assert_eq!(field.texture.format(), wgpu::TextureFormat::Rgba16Float);
        let pixels = field_bytes(core, field, 8)
            .as_chunks::<8>()
            .0
            .iter()
            .map(|p| {
                std::array::from_fn(|c| half::f16::from_le_bytes([p[2 * c], p[2 * c + 1]]).to_f64())
            })
            .collect::<Vec<_>>();
        assert!(pixels.iter().flatten().all(|v| v.is_finite()));
        Self {
            size: [
                field.texture.width() as usize,
                field.texture.height() as usize,
                1,
            ],
            pixels,
        }
    }

    fn sample(&self, [u, v]: [f64; 2]) -> [f64; 4] {
        flame_core::render_cpu::sample(&self.pixels, self.size, [u, v, 0.5], false)
    }
}

#[test]
#[ignore = "explicit Metal per-pixel embers composite under 47391"]
fn hazed_embers_match_cpu_per_pixel() {
    use flame_core::{cpu::heat_haze::lookup, field::Field, render_cpu::composite};

    // One RGB8 level for UNORM quantization, one for GPU filtering/arithmetic
    // versus the f64 oracle, as in the existing C139 stripe test.
    const RGB8_TOLERANCE: u8 = 2;
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut core = bois(&device, &queue, true, true);
    core.set_render_params(&serde_json::json!({"bloomStrength": 0, "renderScale": 1}))
        .unwrap();
    for _ in 0..60 {
        core.frame(None, true, true, None);
    }
    core.frame(None, false, true, None);

    let scene = &core.scene.as_ref().unwrap().pass;
    let scene_color = HdrImage::read(
        &core,
        &Field {
            texture: scene.color_texture().clone(),
            view: scene.color_view().clone(),
        },
    );
    let depth = field_bytes(
        &core,
        &Field {
            texture: scene.depth_texture().clone(),
            view: scene.depth_view().clone(),
        },
        4,
    );
    let hdr = HdrImage::read(&core, core.render.hdr_before_halo());
    let resolved = HdrImage::read(&core, core.render.resolved_field());
    let deviation = HdrImage::read(&core, core.render.heat_haze_field().unwrap());
    let bloom = HdrImage::read(&core, core.render.bloom_field());
    assert!(bloom.pixels.iter().all(|p| p[..3] == [0.; 3]));
    let output = field_bytes(&core, &core.render.output, 4);

    let [w, h] = core.render.size().map(|n| n as usize);
    assert_eq!(scene_color.size, [w, h, 1]);
    assert_eq!(hdr.size, resolved.size);
    let camera = core.render.camera();
    let py = 1. / (camera.pose.fov.to_radians() / 2.).tan();
    let view_depth = |uv: [f64; 2]| {
        let x = ((uv[0] * w as f64) as usize).min(w - 1);
        let y = ((uv[1] * h as f64) as usize).min(h - 1);
        let i = (y * w + x) * 4;
        let z = f64::from(f32::from_le_bytes(depth[i..i + 4].try_into().unwrap()));
        camera.near * camera.far / (camera.far - z * (camera.far - camera.near))
    };

    let mut max_error = [0; 3];
    let mut rejected = [0; 3];
    let mut flames = 0;
    let mut bright_embers = 0;
    let mut bright_ember_rejected = [0; 3];
    for (i, gpu) in output.as_chunks::<4>().0.iter().enumerate() {
        let uv = [(i % w) as f64 + 0.5, (i / w) as f64 + 0.5];
        let uv = [uv[0] / w as f64, uv[1] / h as f64];
        let land = lookup(
            deviation.sample(uv),
            2.,
            [py / camera.aspect, py],
            uv,
            6. * core.grid.cell_size,
            view_depth,
        );
        let [r, g, b, _] = scene_color.sample(land);
        let volume = resolved.sample(land);
        let with_embers = hdr.sample(land);
        // The sprite pass adds RGB and preserves the volume alpha.
        let doubled = std::array::from_fn(|c| {
            if c == 3 {
                with_embers[c]
            } else {
                2. * with_embers[c] - volume[c]
            }
        });
        let displaced = land != uv;
        let flame = displaced && volume[0] > 0.1;
        let bright_ember =
            displaced && volume[3] < 0.2 && g >= 0.15 && with_embers[0] - volume[0] > 0.03;
        flames += usize::from(flame);
        bright_embers += usize::from(bright_ember);
        for (case, input) in [with_embers, volume, doubled].into_iter().enumerate() {
            let rgb = composite([r, g, b], input, [0.; 3]).map(|v| (v * 255.).round() as u8);
            let error = gpu[..3]
                .iter()
                .zip(rgb)
                .map(|(&a, b)| a.abs_diff(b))
                .max()
                .unwrap();
            max_error[case] = max_error[case].max(error);
            rejected[case] += usize::from(error > RGB8_TOLERANCE);
            bright_ember_rejected[case] += usize::from(bright_ember && error > RGB8_TOLERANCE);
        }
    }
    println!(
        "{} pixels, {flames} displaced flame pixels, {bright_embers} displaced bright-background ember pixels;          max RGB8 error {max_error:?}; rejected pixels {rejected:?};          rejected bright-background ember pixels {bright_ember_rejected:?}",
        w * h
    );
    assert!(flames > 1 && bright_embers > 0);
    assert_eq!(rejected[0], 0, "correct HDR exceeded RGB8 tolerance");
    assert!(bright_ember_rejected[1] > 0, "missing embers passed");
    assert!(bright_ember_rejected[2] > 0, "doubled embers passed");
    core.dispose();
}
