use super::*;
use crate::{bar::PaddleShape, context, grid::Tier};
fn core() -> Core {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (d, q) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let recipe = recipe::get("brasier").unwrap();
    let grid = recipe.grid(Tier::S);
    Core::with_native_grid(d, q, wgpu::TextureFormat::Rgba8Unorm, recipe, grid).unwrap()
}
fn vectors() -> Vec<serde_json::Value> {
    serde_json::from_str(include_str!("../../tests/fixtures/c141b-water.json")).unwrap()
}
fn read(core: &Core, b: &wgpu::Buffer) -> Vec<u8> {
    let (tx, rx) = std::sync::mpsc::channel();
    b.slice(..)
        .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    rx.recv().unwrap().unwrap();
    let bytes = b.slice(..).get_mapped_range().unwrap().to_vec();
    b.unmap();
    bytes
}
#[test]
#[ignore = "Metal sous verrou 47391"]
fn heated_paddle_then_water() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    let records = vectors();
    for enabled in [true, false] {
        core.reset();
        core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
            .unwrap();
        core.queue.write_buffer(
            &core.paddle.as_ref().unwrap().heat,
            0,
            bytemuck::cast_slice(&[1f32; 384]),
        );
        if enabled {
            core.water_at(Some([0., 0.9, 0.])).unwrap();
        }
        let mut cpu_temperature = 1f32;
        for tick in 1..=3720 {
            if tick == 121 {
                core.water_at(None).unwrap();
            }
            // Controlled thermal input: both gas faces stay cold as in the TS vector.
            core.step_water();
            let flow = core
                .tool_brushes
                .iter()
                .find(|b| b.id == "outil-eau")
                .map_or(0., |b| (b.strength / 7.).min(1.) as f32);
            cpu_temperature =
                crate::bar::cool_cell(cpu_temperature, 0., flow, SIMULATION_DT as f32, 5.);
            core.write_simulation_clock();
            let paddle = core.paddle.as_ref().unwrap();
            let expected = records
                .iter()
                .find(|r| r["paddle"] == true && r["enabled"] == enabled && r["tick"] == tick);
            if tick <= 180 {
                let mut encoder = core.device.create_command_encoder(&Default::default());
                core.dispatch(
                    &mut encoder,
                    std::slice::from_ref(&paddle.compute),
                    "trempe",
                    None,
                );
                core.queue.submit([encoder.finish()]);
            }
            core.step_count += 1;
            if let Some(record) = expected {
                let dry = core.watering.as_ref().map_or([255; 256], |w| w.wet.bed);
                let reference: Vec<u8> = serde_json::from_value(record["bed"].clone()).unwrap();
                assert_eq!(&dry[..], reference, "tick {tick}");
                assert_eq!(
                    core.bed_steam().len(),
                    record["steam"].as_u64().unwrap() as usize
                );
                if tick <= 120 {
                    let staging = core.device.create_buffer(&wgpu::BufferDescriptor {
                        label: None,
                        size: 384 * 4,
                        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                        mapped_at_creation: false,
                    });
                    let mut e = core.device.create_command_encoder(&Default::default());
                    e.copy_buffer_to_buffer(&paddle.heat, 0, &staging, 0, 384 * 4);
                    core.queue.submit([e.finish()]);
                    let bytes = read(&core, &staging);
                    let cells: Vec<_> = bytes
                        .chunks_exact(4)
                        .map(|p| f32::from_le_bytes(p.try_into().unwrap()))
                        .collect();
                    let thermal: Vec<f32> =
                        serde_json::from_value(record["thermal"].clone()).unwrap();
                    let max_error = cells
                        .iter()
                        .zip(thermal)
                        .map(|(a, b)| (a - b).abs())
                        .fold(0f32, f32::max);
                    eprintln!("eau={enabled} pas={tick} 384 cellules max={max_error}");
                    assert!(max_error <= 0.005);
                    let actual = cells[8 * 24 + 12];
                    let reference = record["temperature"].as_f64().unwrap() as f32;
                    assert!(
                        (actual - cpu_temperature).abs() <= 0.005
                            && (cpu_temperature - reference).abs() <= 0.005
                    );
                    assert!(
                        (actual - reference).abs() <= 0.005,
                        "{actual} vs {reference}"
                    );
                    eprintln!("eau={enabled} pas={tick} thermique={actual:.8} TS={reference:.8}");
                }
                eprintln!(
                    "eau={enabled} pas={tick} min={} bouffées={}",
                    dry.iter().min().unwrap(),
                    core.bed_steam().len()
                );
                if !enabled {
                    assert_eq!(dry, [255; 256]);
                    assert!(core.bed_steam().is_empty());
                }
                if enabled && tick >= 180 {
                    assert_eq!(dry.iter().min(), Some(&0));
                }
                if tick == 60 {
                    core.frame(None, false, true, None);
                }
            }
        }
        core.remove_paddle().unwrap();
    }
}
#[test]
#[ignore = "Metal sous verrou 47391"]
fn wet_reaction_after_release() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    // Start from identical zero gas. A saturated bed is the sole difference.
    let mut sums = Vec::new();
    for enabled in [false, true] {
        core.reset();
        if enabled {
            core.water_at(Some([0., 0.02, 0.])).unwrap();
            for tick in 0..180 {
                if tick == 120 {
                    core.water_at(None).unwrap();
                }
                core.step_water();
                core.step_count += 1;
            }
        } else {
            core.step_count = 180;
        }
        core.step();
        let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
        let bytes = copy.unpad(&read(&core, &copy.buffer));
        let mut cpu = crate::cpu::solver::Solver::new(core.recipe.clone(), core.grid.clone());
        cpu.wet_bed = core.watering.as_ref().map(|w| w.wet.bed);
        cpu.steps = 180;
        cpu.step();
        for channel in 0..4 {
            let mut max = 0f64;
            let mut squared = 0.;
            let mut scale = 0f64;
            for (p, expected) in bytes.chunks_exact(8).zip(&cpu.scalars) {
                let a = channel * 2;
                let actual = half::f16::from_le_bytes([p[a], p[a + 1]]).to_f64();
                let delta = (actual - expected[channel]).abs();
                max = max.max(delta);
                squared += delta * delta;
                scale = scale.max(expected[channel].abs());
            }
            let rms = (squared / cpu.scalars.len() as f64).sqrt();
            eprintln!("eau={enabled} canal={channel} max={max} rms={rms}");
            assert!(max <= 0.002 + 0.01 * scale && rms <= 0.0005 + 0.002 * scale);
        }
        let fuel = bytes
            .chunks_exact(8)
            .map(|p| half::f16::from_le_bytes([p[0], p[1]]).to_f64())
            .sum::<f64>();
        sums.push(fuel);
    }
    eprintln!(
        "combustible total eau coupée={} foyer mouillé={}",
        sums[0], sums[1]
    );
    assert!(sums[1] < sums[0] && sums[1] > 0.);
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn persistent_bed_through_public_steps() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    let records = vectors();
    for enabled in [true, false] {
        core.reset();
        core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
            .unwrap();
        for _ in 0..120 {
            core.step();
        }
        let staging = core.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("préchauffage mesuré"),
            size: 384 * 4,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut encoder = core.device.create_command_encoder(&Default::default());
        encoder.copy_buffer_to_buffer(&core.paddle.as_ref().unwrap().heat, 0, &staging, 0, 384 * 4);
        core.queue.submit([encoder.finish()]);
        let hot = read(&core, &staging)
            .chunks_exact(4)
            .map(|p| f32::from_le_bytes(p.try_into().unwrap()))
            .fold(0f32, f32::max);
        eprintln!("Préchauffage réel eau={enabled}: maximum {hot}");
        assert!(hot > 0.06);
        let water_on = enabled && std::env::var_os("C141B_WATER_OFF").is_none();
        core.water_at(water_on.then_some([0., 0.9, 0.])).unwrap();
        for tick in 1..=3720 {
            if tick == 121 {
                core.water_at(None).unwrap();
            }
            core.step();
            if tick % 60 == 0 {
                core.device
                    .poll(wgpu::PollType::wait_indefinitely())
                    .unwrap();
            }
            if let Some(record) = records
                .iter()
                .find(|r| r["enabled"] == enabled && r["paddle"] == true && r["tick"] == tick)
            {
                let bed = core.watering.as_ref().map_or([255; 256], |w| w.wet.bed);
                let reference: Vec<u8> = serde_json::from_value(record["bed"].clone()).unwrap();
                assert_eq!(&bed[..], reference);
                assert_eq!(
                    core.bed_steam().len(),
                    record["steam"].as_u64().unwrap() as usize
                );
                eprintln!(
                    "Core::step eau={enabled} pas={tick} min={} bouffées={}",
                    bed.iter().min().unwrap(),
                    core.bed_steam().len()
                );
            }
        }
        core.remove_paddle().unwrap();
    }
}
