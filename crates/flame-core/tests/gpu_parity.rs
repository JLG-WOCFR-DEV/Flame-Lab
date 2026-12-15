//! Explicit native GPU campaign; ignored by rust:check, locked by rust:gpu.
use flame_core::{
    context::request_device,
    cpu::solver::{Solver, V4, half_store},
    grid::{Grid, Tier},
    recipe,
    sim::Core,
};
use serde_json::json;
fn upload(core: &Core, field: &flame_core::field::Field, data: &[V4]) {
    let bytes = data
        .iter()
        .flat_map(|v| {
            v.iter()
                .flat_map(|x| half::f16::from_f32(*x as f32).to_bits().to_le_bytes())
        })
        .collect::<Vec<_>>();
    field.upload(&core.queue, &bytes, 8);
}
fn read(core: &Core, field: &flame_core::field::Field) -> Vec<V4> {
    let size = field.texture.size();
    let row = (size.width * 8).div_ceil(256) * 256;
    let bytes = u64::from(row) * u64::from(size.height) * u64::from(size.depth_or_array_layers);
    let buffer = core.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("explicit parity readback"),
        size: bytes,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = core.device.create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(
        field.texture.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(row),
                rows_per_image: Some(size.height),
            },
        },
        size,
    );
    core.queue.submit([encoder.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        tx.send(r).unwrap();
    });
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    rx.recv().unwrap().unwrap();
    let mapped = buffer.slice(..).get_mapped_range().unwrap();
    let mut out = Vec::new();
    for row_bytes in mapped.chunks_exact(row as usize) {
        for pixel in row_bytes[..size.width as usize * 8].as_chunks::<8>().0 {
            out.push(std::array::from_fn(|a| {
                half::f16::from_bits(u16::from_le_bytes([pixel[a * 2], pixel[a * 2 + 1]])).to_f64()
            }));
        }
    }
    drop(mapped);
    buffer.unmap();
    buffer.destroy();
    out
}
fn compare(actual: &[V4], expected: &[V4], label: &str) -> serde_json::Value {
    assert_eq!(actual.len(), expected.len());
    let mut max = [0.0_f64; 4];
    let mut rms = [0.0; 4];
    let mut scale = [0.0_f64; 4];
    for (a, b) in actual.iter().zip(expected) {
        for k in 0..4 {
            assert!(a[k].is_finite() && b[k].is_finite(), "nonfinite {label}");
            max[k] = max[k].max((a[k] - b[k]).abs());
            scale[k] = scale[k].max(b[k].abs());
            rms[k] += (a[k] - b[k]).powi(2);
        }
    }
    for k in 0..4 {
        rms[k] = (rms[k] / actual.len() as f64).sqrt();
        assert!(
            max[k] <= 0.002 + 0.01 * scale[k],
            "{label}[{k}] max {} scale {} RMS {}",
            max[k],
            scale[k],
            rms[k]
        );
        assert!(rms[k] <= 0.0005 + 0.002 * scale[k], "{label}[{k}] RMS");
    }
    json!({"maxAbs":max,"rms":rms,"scale":scale,"toleranceMax":"0.002 + 0.01 * channel max", "toleranceRms":"0.0005 + 0.002 * channel max"})
}
#[test]
#[ignore = "native GPU required; npm run rust:gpu holds campaign port 47391"]
fn all_recipes_gpu_cpu_and_lifecycle() {
    let _lock = flame_core::context::campaign_lock().expect("GPU campaign lock unavailable");
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::PRIMARY,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter =
        pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))
            .unwrap();
    let (device, queue) = pollster::block_on(request_device(&adapter)).unwrap();
    let mut reports = vec![];
    for recipe in recipe::recipes() {
        for small in [true, false] {
            let grid = if small {
                Grid::with_dims(Tier::S, recipe.world_height, [8, 16, 8]).unwrap()
            } else {
                recipe.grid(Tier::S)
            };
            let mut gpu = Core::with_grid(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                recipe.clone(),
                grid.clone(),
            )
            .unwrap();
            let mut cpu = Solver::new(recipe.clone(), grid.clone());
            gpu.reset();
            let mut tools = vec![];
            if small {
                for (kind, index) in [
                    (recipe::Kind::Force, 0),
                    (recipe::Kind::Quench, 1),
                    (recipe::Kind::Heat, 2),
                ] {
                    let mut b = recipe.brushes[0].clone();
                    b.kind = kind;
                    b.a = [0.0, recipe.world_height * (0.25 + index as f64 * 0.1), 0.0];
                    b.b = [0.1; 3];
                    b.shape = recipe::Shape::Sphere;
                    b.radius = recipe.world_height * 0.2;
                    b.softness = recipe.world_height * 0.1;
                    b.direction = [0.3, 0.4, 0.5];
                    b.strength = 3.0;
                    b.heat = 1.1;
                    tools.push(b);
                }
            }
            gpu.set_tool_brushes(&tools).unwrap();
            cpu.set_tool_brushes(&tools);
            let mut mask = vec![0; grid.cell_count];
            if small {
                for (i, v) in mask.iter_mut().enumerate() {
                    if i % 37 == 0 {
                        *v = 255;
                    } else if i % 41 == 0 {
                        *v = 127;
                    }
                }
                gpu.set_obstacle_mask(&mask).unwrap();
                cpu.set_obstacle_mask(&mask);
            }
            for i in 0..if small { grid.cell_count } else { 0 } {
                let x = (i % grid.dims[0] as usize) as f64;
                let y = (i / grid.dims[0] as usize % grid.dims[1] as usize) as f64;
                cpu.scalars[i] = half_store([
                    0.2 + 0.03 * (x * 0.7).sin(),
                    0.6 + 0.3 * (y * 0.3).sin(),
                    0.04,
                    0.2,
                ]);
                cpu.velocity[i] =
                    half_store([0.07 * (y * 0.2).sin(), 0.04 * (x * 0.3).cos(), -0.03, 0.0]);
            }
            upload(&gpu, &gpu.scalars, &cpu.scalars);
            upload(&gpu, &gpu.velocity, &cpu.velocity);
            // Small domains exercise seeded transport, warm pressure and nonzero noise time.
            // Full S starts from reset: adversarial seed velocities at an obstacle can
            // put filtered R8 masks within hardware precision of the discontinuous 0.5 cutoff.
            for step in 1..=if small { 2 } else { 1 } {
                gpu.step();
                cpu.step();
                let scalar = compare(
                    &read(&gpu, &gpu.scalars),
                    &cpu.scalars,
                    &format!("{} scalars {small} step {step}", recipe.id),
                );
                let velocity = compare(
                    &read(&gpu, &gpu.velocity),
                    &cpu.velocity,
                    &format!("{} velocity {small} step {step}", recipe.id),
                );
                reports.push(json!({"recipe":recipe.id,"tier":"S","dims":grid.dims,"step":step,"scalars":scalar,"velocity":velocity}));
            }
            if small {
                // Removal must clear stale masks/tool slots, without clearing the warm pressure.
                gpu.set_tool_brushes(&[]).unwrap();
                cpu.set_tool_brushes(&[]);
                gpu.set_obstacle_mask(&[]).unwrap();
                cpu.set_obstacle_mask(&[]);
                // Compare the transition from identical half-float input fields.
                // Prior trajectory differences are amplified by the nonlinear ignition gate.
                cpu.scalars = read(&gpu, &gpu.scalars);
                cpu.velocity = read(&gpu, &gpu.velocity);
                gpu.step();
                cpu.step();
                compare(
                    &read(&gpu, &gpu.scalars),
                    &cpu.scalars,
                    "removed tools scalars",
                );
                compare(
                    &read(&gpu, &gpu.velocity),
                    &cpu.velocity,
                    "removed obstacles velocity",
                );
                assert!(gpu.set_obstacle_mask(&[1]).is_err());
                gpu.reset();
                assert_eq!(gpu.step_count, 0);
                assert!(read(&gpu, &gpu.scalars).iter().flatten().all(|v| *v == 0.0));
                assert!(
                    read(&gpu, &gpu.velocity)
                        .iter()
                        .flatten()
                        .all(|v| *v == 0.0)
                );
                assert_eq!(gpu.advance(0.1).unwrap(), 2);
                assert_eq!(gpu.advance(0.3).unwrap(), 0);
                assert!(gpu.advance(f64::NAN).is_err());
            }
            gpu.dispose();
            gpu.dispose();
            assert!(gpu.set_tool_brushes(&[]).is_err());
        }
        println!("{}: seeded small and reset full S GPU/CPU PASS", recipe.id);
    }
    // All tiers allocate and dispatch, including XL's second workgroup row; same device survives replacements.
    let mut gpu = Core::new(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
    );
    for recipe in recipe::recipes() {
        for tier in [Tier::S, Tier::M, Tier::L, Tier::XL] {
            gpu.reconfigure(&recipe.id, tier).unwrap();
            gpu.step();
            assert_eq!(gpu.dispatches_per_step(), gpu.grid.dispatches_per_step());
            let data = read(&gpu, &gpu.scalars);
            assert!(data.iter().flatten().all(|v| v.is_finite()));
            assert!(
                read(&gpu, &gpu.velocity)
                    .iter()
                    .flatten()
                    .all(|v| v.is_finite())
            );
            assert!(
                data.iter().any(|v| v[1] > 0.0),
                "{} {tier:?} source missing",
                recipe.id
            );
            println!(
                "{} {tier:?} {:?}: {} dispatches",
                recipe.id,
                gpu.grid.dims,
                gpu.dispatches_per_step()
            );
        }
    }
    let before = gpu.recipe_id().to_string();
    assert!(gpu.reconfigure("missing", Tier::S).is_err());
    assert_eq!(gpu.recipe_id(), before);
    gpu.dispose();
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C40");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(
        root.join("gpu-parity.json"),
        serde_json::to_string_pretty(
            &json!({"schema":1,"adapter":format!("{:?}",adapter.get_info()),"reports":reports}),
        )
        .unwrap(),
    )
    .unwrap();
}
#[test]
#[ignore = "native GPU required; npm run rust:gpu holds campaign port 47391"]
fn stabilizers_gpu_cpu() {
    let _lock = flame_core::context::campaign_lock().expect("GPU campaign lock unavailable");
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::PRIMARY,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter =
        pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))
            .unwrap();
    let (device, queue) = pollster::block_on(request_device(&adapter)).unwrap();
    // Each stabilizer alone, then all together; viscosity both below and at its cap.
    let variants = [
        (
            "gate",
            json!({"confinementHeatMin":0.3,"confinementHeatMax":1.2,"confinementSourceCut":1,"confinementFloor":0.3}),
        ),
        ("viscosity", json!({"viscosity":0.01,"viscosityHeat":2})),
        ("viscosity-cap", json!({"viscosity":0.05,"viscosityHeat":2})),
        (
            "sponges",
            json!({"spongeSide":6,"spongeTop":3,"spongeCells":3}),
        ),
        (
            "all",
            json!({"confinementHeatMin":0.3,"confinementHeatMax":1.2,"confinementSourceCut":1,"confinementFloor":0.3,"viscosity":0.005,"viscosityHeat":2,"spongeSide":6,"spongeTop":3,"spongeCells":3}),
        ),
    ];
    for id in ["bois", "torche", "brasier"] {
        // Each variant is compared with a stabilizer-free solver (C49 gives Bois a gate).
        let mut base = recipe::get(id).unwrap().clone();
        for key in [
            "confinementHeatMin",
            "confinementHeatMax",
            "confinementSourceCut",
            "confinementFloor",
        ] {
            base.flow[key] = json!(0);
        }
        let grid = Grid::with_dims(Tier::S, base.world_height, [8, 16, 8]).unwrap();
        for (label, flow) in &variants {
            let mut modified = base.clone();
            for (key, value) in flow.as_object().unwrap() {
                modified.flow[key] = value.clone();
            }
            let mut gpu = Core::with_grid(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                base.clone(),
                grid.clone(),
            )
            .unwrap();
            // The live studio path: overrides written into the existing uniform buffer.
            gpu.set_simulation_params(&json!({ "flow": flow })).unwrap();
            let mut cpu = Solver::new(modified, grid.clone());
            gpu.reset();
            for i in 0..grid.cell_count {
                let x = (i % grid.dims[0] as usize) as f64;
                let y = (i / grid.dims[0] as usize % grid.dims[1] as usize) as f64;
                cpu.scalars[i] = half_store([
                    0.2 + 0.03 * (x * 0.7).sin(),
                    0.6 + 0.3 * (y * 0.3).sin(),
                    0.3 + 0.1 * (x * 0.5).cos(),
                    0.2,
                ]);
                cpu.velocity[i] =
                    half_store([0.4 * (y * 0.2).sin(), 0.3 * (x * 0.3).cos(), -0.2, 0.0]);
            }
            upload(&gpu, &gpu.scalars, &cpu.scalars);
            upload(&gpu, &gpu.velocity, &cpu.velocity);
            // The variant must actually change the step, or the comparison proves nothing.
            let mut neutral = Solver::new(base.clone(), grid.clone());
            neutral.scalars = cpu.scalars.clone();
            neutral.velocity = cpu.velocity.clone();
            for step in 1..=2 {
                gpu.step();
                cpu.step();
                neutral.step();
                if step == 1 {
                    let effect = cpu
                        .scalars
                        .iter()
                        .zip(&neutral.scalars)
                        .chain(cpu.velocity.iter().zip(&neutral.velocity))
                        .flat_map(|(a, b)| (0..3).map(move |k| (a[k] - b[k]).abs()))
                        .fold(0.0, f64::max);
                    assert!(effect > 1e-3, "{id} {label}: no effect ({effect})");
                }
                compare(
                    &read(&gpu, &gpu.scalars),
                    &cpu.scalars,
                    &format!("{id} {label} scalars step {step}"),
                );
                compare(
                    &read(&gpu, &gpu.velocity),
                    &cpu.velocity,
                    &format!("{id} {label} velocity step {step}"),
                );
            }
            gpu.dispose();
            println!("{id} {label}: stabilizers GPU/CPU PASS");
        }
    }
}
