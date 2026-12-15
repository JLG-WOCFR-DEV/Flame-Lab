use super::*;
use crate::{context, grid::Tier, recipe};
fn read(core: &Core, b: &wgpu::Buffer) -> Vec<u8> {
    let (tx, rx) = std::sync::mpsc::channel();
    b.slice(..)
        .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    rx.recv().unwrap().unwrap();
    let data = b.slice(..).get_mapped_range().unwrap().to_vec();
    b.unmap();
    data
}
#[test]
#[ignore = "Campagne Metal sous verrou 47391"]
fn placed_then_moved() {
    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (d, q) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let recipe = recipe::get("brasier").unwrap();
    let grid = recipe.grid(Tier::S);
    let mut core =
        Core::with_native_grid(d, q, wgpu::TextureFormat::Rgba8Unorm, recipe, grid.clone())
            .unwrap();
    core.reset();
    let mut external = vec![0; grid.cell_count];
    external[0] = 255;
    core.set_obstacle_mask(&external).unwrap();
    let mask_bytes = |core: &Core| {
        let copy = core.mask.copy_to_buffer(&core.device, &core.queue, 1);
        copy.unpad(&read(core, &copy.buffer))
    };
    let original = mask_bytes(&core);
    core.place_paddle(PaddleShape::Bar, [0., 0.9, 0.], 0.65)
        .unwrap();
    let placed = mask_bytes(&core);
    assert!(placed != original);
    let mut cpu = [0.; SECTIONS];
    let mut trace = Vec::new();
    let dims = grid.dims.map(|v| v as usize);
    for tick in 0..120 {
        let before = core.paddle.as_ref().unwrap().pose.center;
        let old_angle = core.paddle.as_ref().unwrap().pose.angle;
        if tick >= 80 {
            core.move_paddle([0.3, 1.9, 0.35], -0.4).unwrap();
        }
        core.step();
        let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
        let gas = copy.unpad(&read(&core, &copy.buffer));
        let p = &core.paddle.as_ref().unwrap().pose;
        let (s, c) = p.angle.sin_cos();
        if tick == 80 {
            let copy = core.velocity.copy_to_buffer(&core.device, &core.queue, 8);
            let vel = copy.unpad(&read(&core, &copy.buffer));
            let mask = mask_bytes(&core);
            let mut cells = 0;
            for (i, &solid) in mask.iter().enumerate() {
                if solid != 255 || original[i] != 0 {
                    continue;
                }
                let at = [i % dims[0], i / dims[0] % dims[1], i / dims[0] / dims[1]];
                let offset: [f64; 3] = std::array::from_fn(|a| {
                    grid.origin()[a] + (at[a] as f64 + 0.5) * grid.cell_size - p.center[a]
                });
                let spin = 60. * (p.angle - old_angle);
                let translation: [f64; 3] =
                    std::array::from_fn(|a| 60. * (p.center[a] - before[a]));
                let expected = [
                    translation[0] - spin * offset[1],
                    translation[1] + spin * offset[0],
                    translation[2],
                ];
                for (a, value) in expected.iter().enumerate() {
                    let n = 8 * i + 2 * a;
                    let actual =
                        half::f16::from_le_bytes(vel[n..n + 2].try_into().unwrap()).to_f64();
                    assert!(
                        (actual - value).abs() < 0.002,
                        "cellule {i}, axe {a}: {actual} / {value}"
                    );
                }
                cells += 1;
            }
            assert!(cells > 0);
        }
        let targets = std::array::from_fn(|i| {
            let x = ((i as f64 + 0.5) / 12. - 1.) * p.half[0];
            let sample = |side: f64| {
                let off = side * (p.half[1] + 2. * grid.cell_size);
                let world = [
                    p.center[0] + c * x - s * off,
                    p.center[1] + s * x + c * off,
                    p.center[2],
                ];
                let index: [f64; 3] = std::array::from_fn(|a| {
                    ((world[a] - grid.origin()[a]) / grid.cell_size - 0.5)
                        .clamp(0., (dims[a] - 1) as f64)
                });
                (0..8)
                    .map(|corner| {
                        let mut weight = 1.;
                        let at: [usize; 3] = std::array::from_fn(|a| {
                            let bit = (corner >> a) & 1;
                            weight *= if bit == 1 {
                                index[a].fract()
                            } else {
                                1. - index[a].fract()
                            };
                            (index[a] as usize + bit).min(dims[a] - 1)
                        });
                        let n = 8 * (at[0] + dims[0] * (at[1] + dims[1] * at[2])) + 2;
                        weight
                            * half::f16::from_le_bytes(gas[n..n + 2].try_into().unwrap()).to_f64()
                    })
                    .sum::<f64>()
            };
            let t = ((sample(1.).max(sample(-1.)) - 0.1) / 1.15).clamp(0., 1.);
            (t * t * (3. - 2. * t)) as f32
        });
        trace.push(targets);
        cpu = step(&cpu, &targets, &[0.; SECTIONS], 1. / 60.);
    }
    let mut child = std::process::Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../scripts/refonte/c141b-bar.mjs"
        ))
        .arg("--contact-trace")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    serde_json::to_writer(child.stdin.take().unwrap(), &trace).unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    let ts: [f32; SECTIONS] = serde_json::from_slice(&out.stdout).unwrap();
    let heat = &core.paddle.as_ref().unwrap().heat;
    let staging = core.device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 192,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut e = core.device.create_command_encoder(&Default::default());
    e.copy_buffer_to_buffer(heat, 0, &staging, 0, 96);
    for i in 0..24 {
        e.copy_buffer_to_buffer(heat, (23 - i) * 4, &staging, 96 + i * 4, 4);
    }
    core.queue.submit([e.finish()]);
    let bytes = read(&core, &staging);
    let gpu: Vec<f32> = bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
        .collect();
    let err = |values: &[f32]| {
        values
            .iter()
            .zip(ts)
            .map(|(a, b)| (a - b).abs())
            .fold(0., f32::max)
    };
    let gpu_cpu = gpu[..24]
        .iter()
        .zip(cpu)
        .map(|(a, b)| (a - b).abs())
        .fold(0., f32::max);
    eprintln!("GPU {:?} CPU {:?} TS {:?}", &gpu[..24], cpu, ts);
    eprintln!(
        "GPU/CPU {gpu_cpu} GPU/TS {} CPU/TS {} inversé {}",
        err(&gpu[..24]),
        err(&cpu),
        err(&gpu[24..])
    );
    assert!(err(&gpu[..24]) <= 0.005 && err(&cpu) <= 0.005 && err(&gpu[24..]) > 0.005);
    for (a, b) in gpu.iter().zip(cpu) {
        assert!((a - b).abs() <= 0.005);
    }
    assert!(mask_bytes(&core) != placed);
    core.remove_paddle().unwrap();
    assert!(mask_bytes(&core) == original);
}
