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
    core.scene = Some(CoreScene::new(device, queue, "bois", core.render.size()).unwrap());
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
