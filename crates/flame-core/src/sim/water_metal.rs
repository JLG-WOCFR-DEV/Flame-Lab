#[path = "paddle_probe.rs"]
mod paddle_probe;
use super::{VolumetricCore as Core, *};
use crate::{bar::PaddleShape, context, grid::Tier};
fn core() -> Core {
    core_with_recipe(recipe::get("brasier").unwrap())
}
fn core_with_recipe(recipe: recipe::Recipe) -> Core {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (d, q) = pollster::block_on(context::request_device(&adapter)).unwrap();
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
fn bellows_velocity_fp16_at_tick_331() {
    let _lock = context::campaign_lock().unwrap();
    let mut recipe = recipe::native("brasier").unwrap();
    recipe.select_native(&serde_json::json!({})).unwrap();
    let mut core = core_with_recipe(recipe);
    core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
        .unwrap();
    core.blow_at(Some([-0.45, 0.02, 0.]), [0., 0., -1.])
        .unwrap();
    for _ in 285..331 {
        core.step_water();
    }
    core.step_count = 330;
    core.write_simulation_clock();
    // At 84481 the filtered vertical velocity, heat and soot are exactly zero.
    // Only the curl stencil and the spherical force contribute to the y component.
    let index = 84481usize;
    let mut curl = vec![[0u16; 4]; core.grid.cell_count];
    curl[index] = [-0.330810546875, 14.6015625, 3.4921875, 15.015625]
        .map(|v| half::f16::from_f64(v).to_bits());
    for (offset, magnitude) in [
        (-1, 13.6953125),
        (1, 18.6875),
        (-48, 2.59375),
        (48, 13.6328125),
        (-3840, 12.6875),
        (3840, 16.921875),
    ] {
        let j = index.checked_add_signed(offset).unwrap();
        curl[j][3] = half::f16::from_f64(magnitude).to_bits();
    }
    core.owned[3].upload(&core.queue, bytemuck::cast_slice(&curl), 8);
    let mut encoder = core.device.create_command_encoder(&Default::default());
    let velocity = &core.paddle.as_ref().unwrap().wall[0];
    core.dispatch(
        &mut encoder,
        std::slice::from_ref(velocity),
        "vitesse",
        None,
    );
    core.queue.submit([encoder.finish()]);
    let copy = core.owned[0].copy_to_buffer(&core.device, &core.queue, 8);
    let actual = copy.unpad(&read(&core, &copy.buffer));
    let y = &actual[index * 8 + 2..index * 8 + 4];
    assert_eq!(
        y,
        &half::f16::from_f64(-0.0003502368927001953).to_le_bytes()
    );
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn wet_reaction_fp16_at_tick_465() {
    let _lock = context::campaign_lock().unwrap();
    let mut recipe = recipe::native("brasier").unwrap();
    recipe.select_native(&serde_json::json!({})).unwrap();
    let mut core = core_with_recipe(recipe);
    core.blow_at(Some([-0.45, 0.02, 0.]), [0., 0., -1.])
        .unwrap();
    core.step_count = 464;
    core.step_water();
    core.write_simulation_clock();
    // Common MacCormack input from TSL. Reaction reads only its own scalar texel.
    let witnesses = [
        (69152, 0.7646484375, 0, 0.0032024383544921875),
        (122900, 0.66259765625, 2, 0.0056304931640625),
    ];
    let mut corrected = vec![0u8; core.grid.cell_count * 8];
    for (index, heat, _, _) in witnesses {
        corrected[index * 8 + 2..index * 8 + 4]
            .copy_from_slice(&half::f16::from_f64(heat).to_le_bytes());
    }
    core.owned[2].upload(&core.queue, &corrected, 8);
    let mut encoder = core.device.create_command_encoder(&Default::default());
    let reaction = &core.watering.as_ref().unwrap().reaction;
    core.dispatch(
        &mut encoder,
        std::slice::from_ref(reaction),
        "reaction",
        None,
    );
    core.queue.submit([encoder.finish()]);
    let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
    let actual = copy.unpad(&read(&core, &copy.buffer));
    for (index, _, channel, expected) in witnesses {
        let start = 8 * index + 2 * channel;
        assert_eq!(
            &actual[start..start + 2],
            &half::f16::from_f64(expected).to_le_bytes(),
            "texel {index}"
        );
    }
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn temperature_minifiee_de_la_lame() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    core.scene =
        Some(crate::scene::CoreScene::new(&core.device, &core.queue, "brasier", [96, 64]).unwrap());
    core.bind_scene().unwrap();
    core.resize(96, 64).unwrap();
    core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
        .unwrap();
    let draw = |core: &mut Core, values: &[f32]| {
        core.queue.write_buffer(
            &core.paddle.as_ref().unwrap().heat,
            0,
            bytemuck::cast_slice(values),
        );
        core.frame(None, false, true, None);
        read(core, &core.copy_image())
    };
    let cold = draw(&mut core, &[0.; 384]);
    let average = draw(&mut core, &[0.5; 384]);
    let checker = std::array::from_fn::<_, 384, _>(|i| ((i / 24 + i % 24) % 2) as f32);
    let filtered = draw(&mut core, &checker);
    assert!(cold != average);
    assert!(
        filtered == average,
        "Le damier thermique sous-pixel doit donner sa moyenne"
    );
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn vapeur_dans_la_couleur_du_decor() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    core.scene = Some(
        crate::scene::CoreScene::new(&core.device, &core.queue, "brasier", [320, 240]).unwrap(),
    );
    core.bind_scene().unwrap();
    core.resize(320, 240).unwrap();
    core.water_at(Some([0., 0.9, 0.])).unwrap();
    let draw_scene = |core: &mut Core| {
        core.frame(None, false, true, None);
        let pass = &core.scene.as_ref().unwrap().pass;
        let color = crate::field::Field {
            texture: pass.color_texture().clone(),
            view: pass.color_view().clone(),
        };
        let copy = color.copy_to_buffer(&core.device, &core.queue, 8);
        copy.unpad(&read(core, &copy.buffer))
    };
    let dry = draw_scene(&mut core);
    core.watering
        .as_mut()
        .unwrap()
        .wet
        .steam
        .push(crate::water::Steam {
            point: [0., 0.9, 0.],
            born: -0.25,
            height: 3.6,
            phase: 0.,
        });
    let wet = draw_scene(&mut core);
    assert!(
        dry != wet,
        "La vapeur doit participer à la composition du volume"
    );
    assert!(wet == draw_scene(&mut core));
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn image_barre_sans_gaz() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    core.scene = Some(
        crate::scene::CoreScene::new(&core.device, &core.queue, "brasier", [480, 320]).unwrap(),
    );
    core.bind_scene().unwrap();
    core.resize(480, 320).unwrap();
    core.reset();
    let draw = |core: &mut Core| {
        core.frame(None, false, true, None);
        read(core, &core.copy_image())
    };
    let hidden = draw(&mut core);
    core.place_paddle(PaddleShape::Bar, [0., 0.9, 0.], 0.65)
        .unwrap();
    let cold = draw(&mut core);
    let heat = &core.paddle.as_ref().unwrap().heat;
    assert_eq!(heat.size(), 24 * 4);
    core.queue
        .write_buffer(heat, 0, bytemuck::cast_slice(&[0.8f32; 24]));
    let hot = draw(&mut core);
    assert!(cold != hot && hidden != cold);
    core.move_paddle([0.3, 1.1, 0.], 0.6).unwrap();
    assert!(draw(&mut core) != hot);
    core.remove_paddle().unwrap();
    assert!(draw(&mut core) == hidden);
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn backtrace_palette_inclinee() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    core.reset();
    core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
        .unwrap();
    // movingCoverage at the RK2 departure is one. Interpolating the rasterized
    // blade here yields 0.375; this used to transport the marker through metal.
    let [nx, ny, _] = core.grid.dims.map(|v| v as usize);
    let at = 18 + nx * (17 + ny * 24);
    let speed = half::f16::from_f64(0.375 * core.grid.cell_size / SIMULATION_DT).to_bits();
    let mut input = vec![[0u16; 4]; core.grid.cell_count];
    input[at][0] = half::f16::ONE.to_bits();
    core.scalars
        .upload(&core.queue, bytemuck::cast_slice(&input), 8);
    input.fill([speed, speed, 0, 0]);
    core.velocity
        .upload(&core.queue, bytemuck::cast_slice(&input), 8);
    core.step();
    let copy = core.owned[1].copy_to_buffer(&core.device, &core.queue, 8);
    let bytes = copy.unpad(&read(&core, &copy.buffer));
    let value = half::f16::from_le_bytes(bytes[8 * at..8 * at + 2].try_into().unwrap()).to_f32();
    assert_eq!(value, 1.0, "marqueur transporté dans la palette");
    let mut cpu = crate::cpu::solver::Solver::new(core.recipe.clone(), core.grid.clone());
    cpu.set_paddle(Some((PaddleShape::Paddle, [0., 0.9, 0.], 0.65)))
        .unwrap();
    cpu.scalars[at][0] = 1.;
    let speed = half::f16::from_bits(speed).to_f64();
    cpu.velocity.fill([speed, speed, 0., 0.]);
    cpu.step_with_advection(true, |advected| {
        let marker = advected[at][0];
        eprintln!("marqueur après advection RK2 GPU={value} CPU={marker}");
        assert_eq!(marker, f64::from(value));
    });
}

// Cold-gas fixture with the water jet aimed at the middle of the inclined blade.
fn quench_coverage(grid: &crate::grid::Grid, height: f64) -> [f32; 384] {
    let [w, h, d] = grid.world_size;
    let scale = (w / 1.65).min(h / 2.4).min(d / 1.25);
    std::array::from_fn(|i| {
        let x = ((i % 24) as f64 + 0.5) / 12. - 1.;
        let z = ((i / 24) as f64 + 0.5) / 8. - 1.;
        let x = x * 0.32 * scale;
        let y = x * 0.65f64.sin();
        let distance = (x * 0.65f64.cos())
            .hypot(y - y.clamp(0., height * 0.065))
            .hypot(z * 0.22 * scale);
        let reach = height * (0.087 + 0.035) + (0.045 * scale).max(grid.cell_size);
        let t = (distance / (reach * 0.5) - 1.).clamp(0., 1.);
        (1. - t * t * (3. - 2. * t)) as f32
    })
}

#[test]
fn trempe_analytique_sans_publication() {
    let recipe = recipe::get("brasier").unwrap();
    let coverage = quench_coverage(&recipe.grid(Tier::S), recipe.world_height);
    let records = vectors();
    for enabled in [true, false] {
        let mut can = crate::water::Can::default();
        can.held = enabled;
        let mut heat = [1f32; 384];
        for tick in 1..=120 {
            let flow = can
                .jet(&recipe.brushes[0], recipe.world_height, SIMULATION_DT)
                .map_or(0., |jet| (jet.strength / 7.).min(1.) as f32);
            for (v, w) in heat.iter_mut().zip(coverage) {
                *v = crate::bar::integrate_cell(*v, 0., flow * w, SIMULATION_DT as f32, 5.);
            }
            if let Some(record) = records
                .iter()
                .find(|r| r["paddle"] == true && r["enabled"] == enabled && r["tick"] == tick)
            {
                for (v, reference) in heat.iter().zip(record["thermal"].as_array().unwrap()) {
                    assert!((f64::from(*v) - reference.as_f64().unwrap()).abs() <= 0.005);
                }
            }
        }
    }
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
        let mut cpu_cells = [1f32; 384];
        let coverage = quench_coverage(&core.grid, core.recipe.world_height);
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
            if tick <= 120 {
                for (v, w) in cpu_cells.iter_mut().zip(coverage) {
                    *v = crate::bar::publish_paddle(crate::bar::integrate_cell(
                        *v,
                        0.,
                        flow * w,
                        SIMULATION_DT as f32,
                        5.,
                    ));
                }
            }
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
                        .as_chunks::<4>()
                        .0
                        .iter()
                        .map(|p| f32::from_le_bytes(*p))
                        .collect();
                    let max_error = cells
                        .iter()
                        .zip(cpu_cells)
                        .map(|(a, b)| (a - b).abs())
                        .fold(0f32, f32::max);
                    eprintln!(
                        "eau={enabled} pas={tick} 384 cellules écart GPU/CPU publié={max_error}"
                    );
                    assert!(max_error <= 0.005);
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
    for (enabled, blow) in [(false, false), (true, false), (true, true)] {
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
        if blow {
            core.blow_at(Some([0., 0.02, 0.]), [0., 0., -1.]).unwrap();
            for _ in 0..180 {
                core.step_water();
                core.step_count += 1;
            }
        }
        let tick = core.step_count;
        core.step();
        let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
        let bytes = copy.unpad(&read(&core, &copy.buffer));
        let mut cpu = crate::cpu::solver::Solver::new(core.recipe.clone(), core.grid.clone());
        cpu.wet_bed = core.watering.as_ref().map(|w| w.wet.bed);
        cpu.steps = tick;
        cpu.set_tool_brushes(&core.tool_brushes);
        cpu.step();
        for channel in 0..4 {
            let mut max = 0f64;
            let mut squared = 0.;
            let mut scale = 0f64;
            for (p, expected) in bytes.as_chunks::<8>().0.iter().zip(&cpu.scalars) {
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
            .as_chunks::<8>()
            .0
            .iter()
            .map(|p| half::f16::from_le_bytes([p[0], p[1]]).to_f64())
            .sum::<f64>();
        eprintln!("eau={enabled} souffle={blow} combustible={fuel}");
        sums.push(fuel);
    }
    eprintln!(
        "combustible total eau coupée={} foyer mouillé={}",
        sums[0], sums[1]
    );
    assert!(sums[1] < sums[0] && sums[1] > 0. && sums[2] > sums[1]);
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
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| f32::from_le_bytes(*p))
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

#[test]
#[ignore = "Metal sous verrou 47391"]
fn paddle_water_bellows() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    let images = std::env::var_os("C141B_IMAGES").is_some();
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../artifacts/refonte/C141b")
        .join(
            if std::env::var("C141B_IMAGE_DIR").as_deref() == Ok("step9") {
                "step9"
            } else if std::env::var("C141B_IMAGE_DIR").as_deref() == Ok("step7") {
                "step7"
            } else if std::env::var("C141B_IMAGE_DIR").as_deref() == Ok("step6") {
                "step6"
            } else if std::env::var_os("C141B_STEP5").is_some() {
                "step5"
            } else {
                "step4"
            },
        );
    let step5 = images && std::env::var_os("C141B_STEP5").is_some();
    let replay = images.then(|| std::env::var("C141B_REPLAY").ok()).flatten();
    if let Some(mode) = replay.as_deref() {
        assert!(dir.ends_with("step9") && step5);
        assert!(matches!(
            mode,
            "recalibrated" | "wrong-step" | "without-metal"
        ));
    }
    let perturb = step5 && std::env::var_os("C141B_ULP").is_some();
    let dir = if perturb {
        let d = dir.join("ulp");
        std::fs::create_dir_all(&d).unwrap();
        d
    } else {
        dir
    };
    if images {
        let mut r = recipe::native("brasier").unwrap();
        if let Ok(scale) = std::env::var("C141B_RENDER_SCALE") {
            r.render["renderScale"] = serde_json::json!(scale.parse::<f64>().unwrap());
        }
        let polar = std::f64::consts::PI * 0.495;
        let camera = serde_json::json!({"position":[0.,1.8+10.08*polar.cos(),10.08*polar.sin()],"target":[0.,1.8,0.],"fov":40});
        let doc = serde_json::json!({"version":1,"preset":"brasier","tier":"S","camera":camera,"flow":{},"combustion":{},"render":r.render});
        let plan =
            recipe::DocumentRecipe::prepare(&crate::document::parse(&doc.to_string()).unwrap())
                .unwrap();
        core = Core::with_native_grid(
            core.device.clone(),
            core.queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            plan.recipe,
            plan.grid,
        )
        .unwrap();
        core.scene = Some(
            crate::scene::CoreScene::new(&core.device, &core.queue, "brasier", [1280, 900])
                .unwrap(),
        );
        core.bind_scene().unwrap();
        core.set_decor_light(crate::render::decor_light::DecorLightMode::Field)
            .unwrap();
        core.set_heat_haze_profile("balanced", None, false).unwrap();
        core.resize(1280, 900).unwrap();
        core.set_camera_pose(serde_json::from_value(camera).unwrap())
            .unwrap();
        core.set_framing_offset(0.);
        if let Ok(scale) = std::env::var("C141B_RENDER_SCALE") {
            assert_eq!(
                core.render.params().render_scale,
                scale.parse::<f64>().unwrap()
            );
        }
        std::fs::write(
            dir.join("camera.json"),
            serde_json::to_string(&core.get_camera_pose()).unwrap(),
        )
        .unwrap();
    }
    core.reset();
    let records: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../../tests/fixtures/c141b-bellows.json")).unwrap();
    core.place_paddle(PaddleShape::Paddle, [0.01, 0.9, 0.], 0.65)
        .unwrap();
    core.move_paddle([0., 0.9, 0.], 0.65).unwrap();
    if images {
        core.frame(None, false, false, None);
        std::fs::write(dir.join("native-0.rgba"), read(&core, &core.copy_image())).unwrap();
    }
    let cell = records.iter().find(|r| r["tick"] == 285).unwrap()["bed"]
        .as_array()
        .unwrap()
        .iter()
        .position(|v| v == 0)
        .unwrap();
    let muted_water = std::env::var_os("C141B_WATER_OFF").is_some();
    let muted_wind = std::env::var_os("C141B_BELLOWS_OFF").is_some();
    let mut witness = Vec::new();
    let mut temperatures = Vec::new();
    let mut recovery = Vec::new();
    for tick in 1..=465 {
        if tick == 121 && perturb {
            paddle_probe::perturb(&mut core);
        }
        match tick {
            121 if std::env::var_os("C141B_WATER_OFF").is_none() => {
                core.water_at(Some([0., 0.9, 0.])).unwrap()
            }
            241 => core.water_at(None).unwrap(),
            286 if std::env::var_os("C141B_BELLOWS_OFF").is_none() => core
                .blow_at(Some([-0.45, 0.02, 0.]), [0., 0., -1.])
                .unwrap(),
            _ => {}
        }
        if tick == 332
            && let Ok(mode) = std::env::var("C141B_GROWTH")
        {
            paddle_probe::load_previous(&mut core, &dir, tick);
            if mode == "ulp" {
                // Largest observed reaction difference at step 331, one binary16 fuel ULP.
                let mut raw = std::fs::read(dir.join("tsl-scalars-331.bin")).unwrap();
                let offset = 2 * 399612;
                let fuel = u16::from_le_bytes(raw[offset..offset + 2].try_into().unwrap());
                assert_eq!(fuel, 0x2bd4);
                raw[offset..offset + 2].copy_from_slice(&(fuel + 1).to_le_bytes());
                core.scalars.upload(&core.queue, &raw, 8);
            }
            if mode == "velocity" {
                // Step 331, largest measured difference in the projected velocity.
                let mut raw = std::fs::read(dir.join("tsl-velocity-331.bin")).unwrap();
                let offset = 2 * 353566;
                let v = u16::from_le_bytes(raw[offset..offset + 2].try_into().unwrap());
                assert_eq!(half::f16::from_bits(v).to_f32(), -1.311_523_4);
                raw[offset..offset + 2].copy_from_slice(&(v + 1).to_le_bytes());
                core.velocity.upload(&core.queue, &raw, 8);
            }
            for n in tick..=465 {
                core.frame(None, true, false, None);
                if [332, 340, 365, 400, 465].contains(&n) {
                    let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
                    std::fs::write(
                        dir.join(format!("growth-{mode}-{n}.bin")),
                        copy.unpad(&read(&core, &copy.buffer)),
                    )
                    .unwrap();
                }
            }
            return;
        }
        if step5
            && std::env::var("C141B_PASSES")
                .ok()
                .and_then(|v| v.parse().ok())
                == Some(tick)
        {
            paddle_probe::passes(&mut core, &dir, tick);
            return;
        }
        if let Some(mode) = replay.as_deref() {
            if [331, 391, 451].contains(&tick) {
                let source = if mode == "wrong-step" && tick == 451 {
                    285
                } else {
                    tick - 1
                };
                paddle_probe::load_fields(&mut core, &dir, source, Some(mode != "without-metal"));
            }
            core.frame(None, true, false, None);
            if tick == 465 {
                std::fs::write(
                    dir.join(format!("native-{mode}-465.rgba")),
                    read(&core, &core.copy_image()),
                )
                .unwrap();
                if mode == "recalibrated" {
                    // Redessiner le même pas avec le même indice de tramage.
                    let paddle = core.paddle.take().unwrap();
                    core.render_count -= 1;
                    core.frame(None, false, false, None);
                    core.paddle = Some(paddle);
                    std::fs::write(
                        dir.join("native-hidden-paddle-465.rgba"),
                        read(&core, &core.copy_image()),
                    )
                    .unwrap();
                }
            }
            continue;
        }
        if images {
            core.frame(None, true, false, None);
            if [120, 240, 285, 330, 465].contains(&tick) {
                for (name, field) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
                    let copy = field.copy_to_buffer(&core.device, &core.queue, 8);
                    std::fs::write(
                        dir.join(format!("native-{name}-{tick}.bin")),
                        copy.unpad(&read(&core, &copy.buffer)),
                    )
                    .unwrap();
                }
                std::fs::write(
                    dir.join(format!("native-{tick}.rgba")),
                    read(&core, &core.copy_image()),
                )
                .unwrap();
                if step5 && std::env::var_os("C141B_SHARED_RENDER").is_some() {
                    paddle_probe::shared_render(&mut core, &dir, tick);
                }
            }
        } else {
            core.step();
        }
        if tick >= 285 {
            let b = &core.recipe.brushes[0];
            let g = &core.grid;
            let col = |axis: usize, index: usize| {
                ((b.a[axis] + ((index as f64 + 0.5) / 8. - 1.) * b.b[axis] - g.origin()[axis])
                    / g.cell_size)
                    .floor() as usize
            };
            let voxel =
                col(0, cell % 16) + g.dims[0] as usize * g.dims[1] as usize * col(2, cell / 16);
            let copy = core.scalars.copy_to_buffer(&core.device, &core.queue, 8);
            let raw = copy.unpad(&read(&core, &copy.buffer));
            let t = half::f16::from_le_bytes(raw[8 * voxel + 2..8 * voxel + 4].try_into().unwrap())
                .to_f32();
            let dry = core.watering.as_ref().map_or(255, |w| w.wet.bed[cell]);
            recovery.push((tick, dry, t));
            if [285, 465].contains(&tick) {
                temperatures.push(t);
                eprintln!("pas {tick} cellule {cell} voxel {voxel} température {t}");
            }
        }
        if let Some(record) = records.iter().find(|r| r["tick"] == tick) {
            let expected: Vec<u8> = serde_json::from_value(record["bed"].clone()).unwrap();
            let bed = core.watering.as_ref().map_or([255; 256], |w| w.wet.bed);
            witness.push(bed[cell]);
            if !muted_water && !muted_wind {
                assert_eq!(bed.as_slice(), expected, "pas {tick}");
                let heat: Vec<f32> = serde_json::from_value(record["heat"].clone()).unwrap();
                for (i, expected) in heat.into_iter().enumerate() {
                    let actual = core
                        .watering
                        .as_ref()
                        .map_or(1., |w| w.wet.heat_at(i, tick as f64 / 60.) as f32);
                    assert_eq!(actual, expected, "charbon {i} au pas {tick}");
                }
            }
        }
    }
    if replay.is_some() {
        return;
    }
    if step5 {
        paddle_probe::controls(&mut core, &dir);
    }
    if images && std::env::var_os("C141B_SUBSTITUTE_GAS").is_some() {
        for (name, field) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
            field.upload(
                &core.queue,
                &std::fs::read(dir.join(format!("tsl-{name}-465.bin"))).unwrap(),
                8,
            );
        }
        core.frame(None, false, false, None);
        std::fs::write(
            dir.join("native-tsl-gas-465.rgba"),
            read(&core, &core.copy_image()),
        )
        .unwrap();
    }
    if images {
        std::fs::write(
            dir.join("native-recovery.json"),
            serde_json::to_string(&recovery).unwrap(),
        )
        .unwrap();
        std::fs::write(
            dir.join("native-temperature.json"),
            serde_json::to_string(&temperatures).unwrap(),
        )
        .unwrap();
    }
    eprintln!("cellule {cell} sécheresse {witness:?} températures {temperatures:?}");
    assert_eq!(witness[3], 0, "transition mouillée");
    assert_eq!(witness.last(), Some(&255), "retour au sec");
    assert!(temperatures[1] > temperatures[0], "{temperatures:?}");
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn paddle_projection_fp16_at_tick_331() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
        .unwrap();
    core.write_simulation_clock();
    let cell = 15923;
    let mut p = vec![0f32; core.grid.cell_count];
    p[cell + 1] = f32::from_bits(0x3c06_78e0);
    p[cell - 1] = f32::from_bits(0x3c1d_df45);
    core.pressure[0]
        .a
        .upload(&core.queue, bytemuck::cast_slice(&p), 4);
    let mut v = vec![[0u16; 4]; core.grid.cell_count];
    v[cell][0] = 0x360e;
    core.owned[0].upload(&core.queue, bytemuck::cast_slice(&v), 8);
    let mut encoder = core.device.create_command_encoder(&Default::default());
    core.dispatch(
        &mut encoder,
        &core.paddle.as_ref().unwrap().wall[2..3],
        "projection",
        None,
    );
    core.queue.submit([encoder.finish()]);
    let copy = core.velocity.copy_to_buffer(&core.device, &core.queue, 8);
    let bytes = copy.unpad(&read(&core, &copy.buffer));
    assert_eq!(
        u16::from_le_bytes(bytes[cell * 8..cell * 8 + 2].try_into().unwrap()),
        0x364e
    );
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn paddle_coarse_jacobi_tick_331() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
        .unwrap();
    let level = &core.pressure[1];
    let mut rhs = vec![0f32; core.grid.cell_count / 8];
    rhs[7984] = f32::from_bits(0x3c70048b);
    level.rhs.upload(&core.queue, bytemuck::cast_slice(&rhs), 4);
    let mut encoder = core.device.create_command_encoder(&Default::default());
    core.dispatch(
        &mut encoder,
        &core.pressure_cycle()[4..5],
        "coarse Jacobi",
        None,
    );
    core.queue.submit([encoder.finish()]);
    let copy = level.b.copy_to_buffer(&core.device, &core.queue, 4);
    let bytes = copy.unpad(&read(&core, &copy.buffer));
    assert_eq!(
        u32::from_le_bytes(bytes[7984 * 4..7985 * 4].try_into().unwrap()),
        0xb79470e4
    );
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn paddle_weighted_neighbours_tick_331() {
    let _lock = context::campaign_lock().unwrap();
    let mut core = core();
    core.place_paddle(PaddleShape::Paddle, [0., 0.9, 0.], 0.65)
        .unwrap();
    // Second Jacobi, level 1. Seven pressure samples and the RHS are from the TSL capture.
    let cell = 7881;
    let level = &core.pressure[1];
    let mut values = vec![0f32; core.grid.cell_count / 8];
    for (index, bits) in [
        (cell, 0xb8841d38),
        (cell + 1, 0x372ff827),
        (cell - 1, 0xb8468930),
        (cell + 24, 0xb6970bce),
        (cell - 24, 0xb91bd6f9),
        (cell + 960, 0xb7b38f01),
        (cell - 960, 0xb92ca216),
    ] {
        values[index] = f32::from_bits(bits);
    }
    level
        .b
        .upload(&core.queue, bytemuck::cast_slice(&values), 4);
    values.fill(0.);
    values[cell] = f32::from_bits(0x3d1ac4bf);
    level
        .rhs
        .upload(&core.queue, bytemuck::cast_slice(&values), 4);
    let mut encoder = core.device.create_command_encoder(&Default::default());
    core.dispatch(
        &mut encoder,
        &core.pressure_cycle()[5..6],
        "weighted neighbours",
        None,
    );
    core.queue.submit([encoder.finish()]);
    let copy = level.a.copy_to_buffer(&core.device, &core.queue, 4);
    let bytes = copy.unpad(&read(&core, &copy.buffer));
    assert_eq!(
        u32::from_le_bytes(bytes[cell * 4..(cell + 1) * 4].try_into().unwrap()),
        0xb9097ae7
    );
}
