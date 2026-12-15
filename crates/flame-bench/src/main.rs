use flame_core::gpu::{HEIGHT, SECTIONS, WIDTH, request_device};
use flame_core::sim::VolumetricCore as Core;
use serde_json::json;
use std::{error::Error, fs, path::PathBuf, time::Instant};
mod render_cost;
fn wait(device: &wgpu::Device) -> Result<(), Box<dyn Error>> {
    device.poll(wgpu::PollType::wait_indefinitely())?;
    Ok(())
}
fn read(
    device: &wgpu::Device,
    buffer: &wgpu::Buffer,
    size: u64,
) -> Result<Vec<u8>, Box<dyn Error>> {
    let (tx, rx) = std::sync::mpsc::channel();
    buffer
        .slice(..size)
        .map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
    wait(device)?;
    rx.recv()??;
    let data = buffer.slice(..size).get_mapped_range()?.to_vec();
    buffer.unmap();
    Ok(data)
}
fn main() -> Result<(), Box<dyn Error>> {
    // All invocations, including smoke tests, share the browser campaign lock.
    let _lock = flame_core::context::campaign_lock()?;
    let args: Vec<String> = std::env::args().collect();
    let arg = |key: &str| args.windows(2).find(|p| p[0] == key).map(|p| p[1].clone());
    let recipe = arg("--recipe").unwrap_or("bois".into());
    let tier = arg("--tier")
        .unwrap_or("M".into())
        .parse::<flame_core::grid::Tier>()?;
    let single_in_flight = args.iter().any(|arg| arg == "--single-in-flight");
    let frames: u32 = arg("--frames").unwrap_or("600".into()).parse()?;
    let warmup: u32 = arg("--warmup").unwrap_or("120".into()).parse()?;
    if !(1..=flame_core::context::MAX_FRAMES).contains(&frames) {
        return Err("frames doit être entre 1 et 600".into());
    }
    let out = PathBuf::from(
        arg("--out").unwrap_or(format!("artifacts/refonte/C41/native/{recipe}-{tier:?}")),
    );
    fs::create_dir_all(&out)?;
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter =
        pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))?;
    let info = adapter.get_info();
    let start = Instant::now();
    let (device, queue) = pollster::block_on(request_device(&adapter))?;
    let native_march = args.iter().any(|arg| arg == "--profile-native-march");
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let mut core = if native_march {
        let doc = json!({"version":1,"preset":recipe,"tier":tier,
            "camera":flame_core::recipe::get(&recipe)?.camera,"flow":{},"combustion":{},"render":{}});
        let plan = flame_core::recipe::DocumentRecipe::prepare(&flame_core::document::parse(
            &doc.to_string(),
        )?)?;
        let mut core = Core::with_native_grid(device, queue, format, plan.recipe, plan.grid)?;
        core.scene = Some(flame_core::scene::CoreScene::new(
            &core.device,
            &core.queue,
            &recipe,
            core.render.size(),
        )?);
        core.bind_scene()?;
        core
    } else {
        Core::for_recipe(device, queue, format, &recipe, tier)?
    };
    // C48: simulation overrides (stabilizers) through the studio's uniform path.
    if let Some(patch) = arg("--sim-params") {
        core.set_simulation_params(&serde_json::from_str(&patch)?)?;
    }
    if let Some(patch) = arg("--render-params") {
        core.render
            .set_render_params(&core.device, &serde_json::from_str(&patch)?)?;
    }
    if let Some(field) = arg("--restore-fields") {
        core.reset();
        core.upload_scalars(&fs::read(field)?)?;
        core.step_count = 480;
        for _ in 0..32 {
            core.frame(None, false, false, None);
            wait(&core.device)?;
        }
        let buffer = core.copy_image();
        let pixels = read(&core.device, &buffer, u64::from(WIDTH * HEIGHT * 4))?;
        let mut encoder = png::Encoder::new(fs::File::create(out.join("rust.png"))?, WIDTH, HEIGHT);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.write_header()?.write_image_data(&pixels)?;
        buffer.destroy();
        fs::write(
            out.join("image-config.json"),
            serde_json::to_string_pretty(
                &json!({"recipe":recipe,"tier":tier,"grid":core.grid,"params":core.render.params(),"camera":core.render.camera().pose,"simulationTime":8,"holdFrames":32,"resolution":[WIDTH,HEIGHT],"adapter":format!("{info:?}")}),
            )?,
        )?;
        core.dispose();
        return Ok(());
    }
    if native_march || args.iter().any(|arg| arg == "--profile-post") {
        render_cost::run(&mut core, frames, warmup, &out, native_march)?;
        core.dispose();
        return Ok(());
    }
    core.reset();
    core.frame(None, true, false, None);
    wait(&core.device)?;
    let startup = start.elapsed().as_secs_f64() * 1000.0;
    core.reset();
    for _ in 0..warmup {
        core.frame(None, true, false, None);
        if single_in_flight {
            wait(&core.device)?;
        }
    }
    wait(&core.device)?;
    let measured = Instant::now();
    for f in 0..frames {
        core.frame(Some(f), true, false, None);
        if single_in_flight {
            wait(&core.device)?;
        }
    }
    wait(&core.device)?; // Explicit campaign boundary, never in frame().
    core.resolve_timestamps(frames);
    let bytes = read(
        &core.device,
        &core.timestamps.query_read,
        u64::from(frames * flame_core::context::TIMESTAMP_STRIDE) * 8,
    )?;
    let wall_ms = measured.elapsed().as_secs_f64() * 1000.0;
    fs::write(out.join("timestamps.bin"), &bytes)?;
    let rows = core.timestamp_rows(&bytes);
    let ticks: Vec<String> = bytes
        .as_chunks::<8>()
        .0
        .iter()
        .map(|b| u64::from_le_bytes(*b).to_string())
        .collect();
    fs::write(
        out.join("measurements.json"),
        serde_json::to_string_pretty(
            &json!({"singleInFlight":single_in_flight,"schema":1,"recipe":recipe,"tier":tier,"grid":core.grid,"dispatchesPerStep":core.dispatches_per_step(),"engine":"wgpu-native","adapter":format!("{info:?}"),"wgpu":"30.0.2","startupMs":startup,"warmup":warmup,"frames":frames,"timestampStride":flame_core::context::TIMESTAMP_STRIDE,"sections":SECTIONS,"rowsMs":rows,"ticks":ticks,"timestampPeriodNs":core.queue.get_timestamp_period(),"wallMs":wall_ms,"resolution":[WIDTH,HEIGHT],"dt":1.0/60.0,"readback":"after campaign only"}),
        )?,
    )?;
    if frames > 2 && !args.iter().any(|arg| arg == "--no-image") {
        core.reset();
        for _ in 0..480 {
            core.frame(None, true, false, None);
            if single_in_flight {
                wait(&core.device)?;
            }
        }
        core.frame(None, false, true, None);
        let image = core.copy_image();
        let pixels = read(&core.device, &image, u64::from(WIDTH * HEIGHT * 4))?;
        let mut encoder = png::Encoder::new(
            fs::File::create(out.join(format!("{recipe}-8s.png")))?,
            WIDTH,
            HEIGHT,
        );
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.write_header()?.write_image_data(&pixels)?;
        image.destroy();
    }
    core.dispose();
    core.dispose();
    println!(
        "Flame native: {frames} samples after {warmup} warmup; startup {startup:.2} ms -> {}",
        out.display()
    );
    Ok(())
}
