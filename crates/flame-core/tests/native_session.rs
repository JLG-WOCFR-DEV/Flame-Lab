#![cfg(not(target_arch = "wasm32"))]

use flame_core::session::{Playback, Score, Session};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Trace {
    mode: String,
    frames: u64,
    commands: Vec<Value>,
}

fn compare(actual: &Value, expected: &Value, path: &str) {
    match (actual, expected) {
        (Value::Number(a), Value::Number(b)) if a.is_f64() && b.is_f64() => {
            let (a, b) = (a.as_f64().unwrap(), b.as_f64().unwrap());
            assert!((a - b).abs() <= 1e-12, "{path}: {a} != {b}");
        }
        (Value::Number(a), Value::Number(b)) => {
            assert_eq!(a.as_f64(), b.as_f64(), "{path}");
        }
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(a.len(), b.len(), "{path}");
            for (key, value) in b {
                compare(&a[key], value, &format!("{path}.{key}"));
            }
        }
        (Value::Array(a), Value::Array(b)) => {
            assert_eq!(a.len(), b.len(), "{path}");
            for (i, (a, b)) in a.iter().zip(b).enumerate() {
                compare(a, b, &format!("{path}[{i}]"));
            }
        }
        _ => assert_eq!(actual, expected, "{path}"),
    }
}

#[test]
#[ignore = "requires the dated JSON produced by c144b-trace.mjs"]
fn dated_typescript_mirror() {
    let source = std::env::var("FLAME_C144B_TRACE").expect("trace TS requise");
    let traces: Vec<Trace> = serde_json::from_slice(&std::fs::read(source).unwrap()).unwrap();
    for trace in traces {
        let playback = if trace.mode == "loop" {
            Playback::Loop
        } else {
            Playback::Once
        };
        let mut session = Session::new(Score::festival().unwrap(), playback);
        let mut commands = Vec::new();
        for frame in 0..trace.frames {
            if trace.mode == "cancel" {
                match frame {
                    100 => session.set_paused(true),
                    135 => session.set_paused(false),
                    500 => {
                        commands.extend(session.cancel(frame));
                    }
                    _ => {}
                }
            }
            commands.extend(session.tick(frame));
        }
        assert_eq!(commands.len(), trace.commands.len(), "{}", trace.mode);
        for (index, (actual, expected)) in commands.into_iter().zip(&trace.commands).enumerate() {
            compare(
                &serde_json::to_value(actual).unwrap(),
                expected,
                &format!("{}[{index}]", trace.mode),
            );
        }
        println!(
            "{} : {} commandes conformes",
            trace.mode,
            trace.commands.len()
        );
    }
}

#[test]
#[ignore = "Metal sous verrou TCP 47391"]
fn festival_metal() {
    use flame_core::{context, grid::Tier, recipe, scene::CoreScene, session::Command, sim::Core};
    let _lock = loop {
        match context::campaign_lock() {
            Ok(lock) => break lock,
            Err(error) if error.contains("Address already in use") => {
                std::thread::sleep(std::time::Duration::from_secs(5))
            }
            Err(error) => panic!("{error}"),
        }
    };
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let live = || {
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let hub = instance.generate_report().unwrap().hub;
        [
            hub.buffers,
            hub.textures,
            hub.texture_views,
            hub.bind_groups,
            hub.render_pipelines,
            hub.compute_pipelines,
            hub.query_sets,
        ]
        .map(|r| r.num_kept_from_user)
    };
    let map = |buffer: &wgpu::Buffer| {
        let (send, receive) = std::sync::mpsc::channel();
        buffer.map_async(wgpu::MapMode::Read, .., move |result| {
            send.send(result).unwrap()
        });
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        receive.recv().unwrap().unwrap();
        let bytes = buffer.get_mapped_range(..).unwrap().to_vec();
        buffer.unmap();
        bytes
    };
    let initial = live();
    let root = std::env::var_os("FLAME_C144_OUTPUT")
        .or_else(|| std::env::var_os("FLAME_C144B_OUTPUT"))
        .map_or_else(
            || {
                std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("../../artifacts/refonte/C144/stepc")
            },
            std::path::PathBuf::from,
        );
    std::fs::create_dir_all(&root).unwrap();

    for mode in ["native", "permute", "cancel"] {
        let recipe = recipe::native("festival").unwrap();
        let grid = recipe.grid(Tier::M);
        let mut core = Core::with_native_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe,
            grid,
        )
        .unwrap();
        core.volumetric_mut().unwrap().scene =
            Some(CoreScene::new(&device, &queue, "festival", [1280, 900]).unwrap());
        core.bind_scene().unwrap();
        assert!(
            core.decor_light().is_some(),
            "Festival utilise le champ Équilibré"
        );
        core.resize(1280, 900).unwrap();
        core.set_render_params(&serde_json::json!({"raySteps":96, "renderScale":0.5}))
            .unwrap();
        let score = Score::festival().unwrap();
        let total = score.total_steps();
        let mut session = Session::new(Score::festival().unwrap(), Playback::Once);
        let samples: &[u64] = match mode {
            "native" => &[0, 120, 960, 2520, 3520],
            "permute" => &[0, 120],
            _ => &[0, 100, 465, 466],
        };
        let mut background = Vec::new();
        for step in 0..=*samples.last().unwrap() {
            if samples.contains(&step) {
                core.frame(None, false, false, None);
                let bytes = map(&core.copy_image());
                if step == 0 {
                    background.clone_from(&bytes);
                }
                if [120, 960, 2520].contains(&step) {
                    assert_ne!(bytes, background, "{mode}-{step}");
                }
                std::fs::write(root.join(format!("{mode}-{step}.rgba")), bytes).unwrap();
                for field in [&core.scalars, &core.velocity] {
                    let copy = field.copy_to_buffer(&device, &queue, 8);
                    assert!(
                        copy.unpad(&map(&copy.buffer))
                            .as_chunks::<2>()
                            .0
                            .iter()
                            .all(|p| half::f16::from_le_bytes([p[0], p[1]]).is_finite())
                    );
                }
                println!("{mode} pas {step} : champs finis");
            }
            if mode == "cancel" && step == 100 {
                session.set_paused(true);
                for frame in 100..135 {
                    assert!(session.tick(frame).is_none());
                }
                assert_eq!(core.step_count, 100);
                session.set_paused(false);
            }
            let command = match mode {
                "permute" => Some(Command::ShowBrushes {
                    brushes: score.sample((step + 800) % total),
                }),
                "cancel" if step == 465 => session.cancel(500).map(|timed| timed.command),
                _ => session
                    .tick(step + u64::from(mode == "cancel" && step >= 100) * 35)
                    .map(|timed| timed.command),
            };
            if let Some(command) = command {
                core.apply_commands(&[command]).unwrap();
            }
            if step < *samples.last().unwrap() {
                core.step();
                // Keep a render history identical to the one-step TSL clock at image samples.
                if mode != "cancel" && step < 2520 && !samples.contains(&(step + 1)) {
                    core.frame(None, false, false, None);
                }
            }
        }
        if mode == "native" {
            assert_eq!(u64::from(core.step_count), total);
        }
        if mode == "permute" {
            core.reset();
            core.frame(None, false, false, None);
            assert!(map(&core.copy_image()) == background, "halo après reset");
        } else {
            assert!(session.ended());
        }
        if mode == "cancel" {
            let unavailable = Command::Recipe {
                id: "recette-inconnue".into(),
                tier: Tier::S,
            };
            assert!(
                core.apply_commands(&[unavailable])
                    .unwrap_err()
                    .contains("Recette inconnue")
            );
            assert_eq!(core.recipe_id(), "festival");
            assert!(
                core.apply_commands(&[Command::Water {
                    point: Some([0., 0.1, 0.])
                }])
                .is_err()
            );
            let _ = core.set_render_profile("basic").unwrap();
            let mut session = Session::new(Score::festival().unwrap(), Playback::Once);
            for frame in 0..120 {
                let timed = session.tick(frame).unwrap();
                core.apply_commands(&[timed.command]).unwrap();
                core.step();
            }
            assert_eq!(core.simulation_step(), 120);
            core.apply_commands(&[session.cancel(120).unwrap().command])
                .unwrap();
            core.step();
            assert!(core.is_basic());
            println!("Basique : 120 pas et annulation via les commandes");
        }
        core.dispose();
        drop(core);
        assert_eq!(live(), initial, "{mode}");
        println!("{mode} : ressources revenues à {initial:?}");
    }
}

fn corridor_commands(
    session: &mut flame_core::session::CorridorSession,
    frame: u64,
) -> [flame_core::session::Command; 2] {
    let dt = 1. / 60.;
    let yaw = frame.min(29) as f64 * dt * 0.3;
    let walk = if frame < 30 {
        [yaw.cos(), yaw.sin()]
    } else {
        [0.; 2]
    };
    session
        .tick(
            dt,
            yaw,
            (-0.05_f64).atan(),
            walk,
            (15..60).contains(&frame),
            frame < 80,
        )
        .unwrap()
}

#[test]
#[ignore = "trace TS produite par native-catalog.mjs --corridor-trace"]
fn corridor_typescript_mirror() {
    use flame_core::{
        grid::Tier,
        recipe,
        session::{Command, CorridorSession, TimedCommand},
    };
    let source = std::env::var("FLAME_C144D2_TRACE").expect("trace TS requise");
    let witness: Value = serde_json::from_slice(&std::fs::read(source).unwrap()).unwrap();
    let recipe = recipe::native("couloir").unwrap();
    let grid = recipe.grid(Tier::M);
    let native = serde_json::to_value(recipe).unwrap();
    for field in [
        "id",
        "worldHeight",
        "aspect",
        "boundary",
        "camera",
        "brushes",
        "solids",
    ] {
        compare(&native[field], &witness["preset"][field], field);
    }
    let catalogue: Value =
        serde_json::from_str(include_str!("../assets/native-recipes.json")).unwrap();
    let lighting = &catalogue["corridor"]["lighting"];
    compare(
        &lighting["gain"],
        &witness["preset"]["decorLight"],
        "decorLight.gain",
    );
    compare(
        &lighting["hemisphere"],
        &witness["preset"]["sceneLight"]["hemisphere"],
        "decorLight.hemisphere",
    );
    compare(
        &lighting["key"],
        &witness["preset"]["sceneLight"]["key"],
        "decorLight.key",
    );
    for key in ["exposure", "ambientColor"] {
        compare(
            &native["render"][key],
            &witness["preset"]["render"][key],
            key,
        );
    }
    let settings = &catalogue["corridor"]["session"];
    assert_eq!(
        catalogue["corridor"]["scene"]["props"]
            .as_array()
            .unwrap()
            .len(),
        witness["preset"]["props"].as_array().unwrap().len()
    );
    compare(&settings["carried"], &witness["carried"], "carried");
    compare(
        &settings["firstPerson"],
        &witness["preset"]["firstPerson"],
        "firstPerson",
    );

    let mut session = CorridorSession::new(grid).unwrap();
    let trace = witness["trace"].as_array().unwrap();
    assert_eq!(trace.len(), 180);
    for frame in 0..90 {
        for (index, command) in corridor_commands(&mut session, frame)
            .into_iter()
            .enumerate()
        {
            if let Command::Camera { pose } = &command
                && let Some(expected) = witness["nozzlePoses"][frame as usize].as_array()
            {
                use flame_core::{render::Camera, session::corridor_nozzle_matrix};
                let camera = Camera::new(pose.clone(), 2.6, [1280, 900]).unwrap();
                for (actual, expected) in corridor_nozzle_matrix(&camera)
                    .into_iter()
                    .flatten()
                    .zip(expected)
                {
                    assert!((f64::from(actual) - expected.as_f64().unwrap()).abs() < 1e-6);
                }
            }
            let index = 2 * frame as usize + index;
            let native = serde_json::to_value(TimedCommand { frame, command }).unwrap();
            compare(&native, &trace[index], &format!("trace[{index}]"));
        }
    }
    println!("180 commandes comparées");
}

#[test]
#[ignore = "Metal sous verrou TCP 47391"]
fn corridor_metal() {
    use flame_core::{
        context,
        grid::Tier,
        recipe,
        scene::CoreScene,
        session::{Command, CorridorSession},
        sim::Core,
    };
    let _lock = loop {
        match context::campaign_lock() {
            Ok(lock) => break lock,
            Err(error) if error.contains("Address already in use") => {
                std::thread::sleep(std::time::Duration::from_secs(5))
            }
            Err(error) => panic!("{error}"),
        }
    };
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let live = || {
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let hub = instance.generate_report().unwrap().hub;
        [
            hub.buffers,
            hub.textures,
            hub.texture_views,
            hub.bind_groups,
            hub.render_pipelines,
            hub.compute_pipelines,
            hub.query_sets,
        ]
        .map(|report| report.num_kept_from_user)
    };
    let map = |buffer: &wgpu::Buffer| {
        let (send, receive) = std::sync::mpsc::channel();
        buffer.map_async(wgpu::MapMode::Read, .., move |result| {
            send.send(result).unwrap()
        });
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        receive.recv().unwrap().unwrap();
        let bytes = buffer.get_mapped_range(..).unwrap().to_vec();
        buffer.unmap();
        bytes
    };
    let root = std::env::var_os("FLAME_C144D_OUTPUT").map_or_else(
        || {
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../artifacts/refonte/C144/stepd3")
        },
        std::path::PathBuf::from,
    );
    std::fs::create_dir_all(&root).unwrap();
    let modes = if std::env::var_os("FLAME_C144D2_INJECT").is_some() {
        vec!["inject"]
    } else {
        vec!["native", "camera-shift", "no-nozzle"]
    };
    assert_eq!(live(), [0; 7]);
    for mode in modes {
        let recipe = recipe::native("couloir").unwrap();
        let grid = recipe.grid(Tier::M);
        let mut session = CorridorSession::new(grid.clone()).unwrap();
        let mut core = Core::with_native_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe,
            grid,
        )
        .unwrap();
        core.volumetric_mut().unwrap().scene =
            Some(CoreScene::new(&device, &queue, "couloir", [1280, 900]).unwrap());
        core.bind_scene().unwrap();
        if mode == "no-nozzle" {
            let catalogue: Value =
                serde_json::from_str(include_str!("../assets/native-recipes.json")).unwrap();
            let mut props = vec![flame_core::scene::reference().floor];
            props.extend(
                serde_json::from_value::<Vec<flame_core::scene::PropMesh>>(
                    catalogue["corridor"]["scene"]["props"].clone(),
                )
                .unwrap(),
            );
            core.set_props(&props).unwrap();
        }
        assert!(core.volumetric_mut().unwrap().decor_light().is_some());
        core.resize(1280, 900).unwrap();
        core.set_render_params(&serde_json::json!({"raySteps": 96, "renderScale": 0.5}))
            .unwrap();
        let initial_pose = core.get_camera_pose();
        let mut initial_image = None;
        for step in 0..=90 {
            if step > 0 {
                let mut commands = corridor_commands(&mut session, step - 1);
                if mode == "camera-shift" {
                    let Command::Camera { pose } = &mut commands[0] else {
                        unreachable!()
                    };
                    pose.target[2] += 0.9;
                }
                core.apply_commands(&commands).unwrap();
                core.step();
            }
            let sample = step % 30 == 0;
            if mode == "inject" && sample {
                for (field, name) in [(&core.scalars, "scalars"), (&core.velocity, "velocity")] {
                    field.upload(
                        &queue,
                        &std::fs::read(root.join(format!("tsl-{step}-{name}.bin"))).unwrap(),
                        8,
                    );
                }
            }
            core.frame(None, false, false, None);
            if sample {
                let image = map(&core.copy_image());
                assert!(
                    image
                        .as_chunks::<4>()
                        .0
                        .iter()
                        .any(|p| p[..3].iter().any(|&v| v != 0))
                );
                std::fs::write(root.join(format!("{mode}-{step}.rgba")), &image).unwrap();
                if step == 0 && mode == "native" {
                    initial_image = Some(image);
                }
                for field in [&core.scalars, &core.velocity] {
                    let copy = field.copy_to_buffer(&device, &queue, 8);
                    assert!(
                        copy.unpad(&map(&copy.buffer))
                            .as_chunks::<2>()
                            .0
                            .iter()
                            .all(|p| half::f16::from_le_bytes([p[0], p[1]]).is_finite())
                    );
                }
                println!("{mode} pas {step}, image non nulle et champs finis");
            }
        }
        assert_eq!(core.step_count, 90);
        if let Some(initial_image) = initial_image {
            core.set_tool_brushes(&[]).unwrap();
            core.set_camera_pose(initial_pose).unwrap();
            core.reset();
            core.frame(None, false, false, None);
            assert!(
                map(&core.copy_image()) == initial_image,
                "Fond après réinitialisation"
            );
        }
        core.dispose();
        assert_eq!(live(), [0; 7]);
    }
}

#[test]
#[ignore = "Metal sous verrou TCP 47391"]
fn studio_document_profile_priority_matches_typescript() {
    use flame_core::{context, grid::Tier, recipe, session::Command, sim::Core};
    use serde_json::{Value, json};

    let output = std::process::Command::new("node")
        .args([
            concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/tests/export-render-profiles.mjs"
            ),
            "--studio",
        ])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let cases: Vec<Value> = serde_json::from_slice(&output.stdout).unwrap();
    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();

    let apply = |core: &mut Core, command| core.apply_commands(&[command]).unwrap();
    for case in cases {
        let document = &case["document"];
        let preset = document["preset"].as_str().unwrap();
        let recipe = recipe::native(preset).unwrap();
        let mut core = Core::with_native_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe.clone(),
            recipe.grid(Tier::S),
        )
        .unwrap();
        core.resize(128, 96).unwrap();
        let assert_profile = |core: &Core, id: &str| {
            let mut actual = serde_json::to_value(core.render_params()).unwrap();
            if let Some(volume) = core.volumetric() {
                let look = volume.render.native_look().unwrap();
                actual["fireGlow"] = json!(look.fire_glow);
                actual["sharpen"] = json!(look.sharpen);
                actual["multiScatter"] = json!(look.multi_scatter);
            }
            for key in [
                "fireGlow",
                "sharpen",
                "bloomStrength",
                "renderScale",
                "raySteps",
                "lightSteps",
                "multiScatter",
            ] {
                if id == "basic" && matches!(key, "fireGlow" | "sharpen" | "multiScatter") {
                    continue;
                }
                let value = actual[key].as_f64().unwrap();
                let expected =
                    if key == "multiScatter" && id == "ultra" && document["render"][key] == 0. {
                        // C142: the native Ultra default falls back to zero.
                        0.
                    } else {
                        case["profiles"][id][key].as_f64().unwrap()
                    };
                assert!(
                    (value - expected).abs() < 1e-12,
                    "{preset} {id} {key}: {value} != {expected}"
                );
            }
            assert_eq!(core.is_basic(), id == "basic");
        };
        for id in ["fluid", "balanced", "detailed", "ultra", "basic"] {
            apply(
                &mut core,
                Command::RecipeDocument {
                    document: document.clone(),
                    profile: id.into(),
                },
            );
            assert_profile(&core, id);
        }
        for id in ["fluid", "detailed", "basic", "ultra", "balanced"] {
            apply(&mut core, Command::Profile { id: id.into() });
            assert_profile(&core, id);
        }
        apply(
            &mut core,
            Command::Render {
                patch: json!({"sharpen": 0.65}),
            },
        );
        apply(&mut core, Command::Profile { id: "fluid".into() });
        assert_eq!(
            core.volumetric()
                .unwrap()
                .render
                .native_look()
                .unwrap()
                .sharpen,
            0.65
        );
    }
}

#[test]
#[ignore = "Metal sous verrou TCP 47391"]
fn bois_grid_refuses_an_active_external_mask() {
    use flame_core::{context, grid::Tier, recipe, session::Command, sim::Core};
    use serde_json::json;

    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let recipe = recipe::native("bois").unwrap();
    let document = json!({
        "version": 1, "preset": "bois", "tier": "M", "camera": recipe.camera,
        "combustion": {}, "flow": {}, "render": {}
    });
    let grid = recipe.grid(Tier::S);
    let mut core =
        Core::with_native_grid(device, queue, wgpu::TextureFormat::Rgba8Unorm, recipe, grid)
            .unwrap();
    let grid_change = Command::Grid {
        document,
        profile: "balanced".into(),
    };
    let mut mask = vec![0; core.active_grid().unwrap().cell_count];
    mask[0] = 255;
    core.set_obstacle_mask(&mask).unwrap();
    let error = core
        .apply_commands(std::slice::from_ref(&grid_change))
        .unwrap_err();
    assert!(error.contains("masque actif"), "{error}");
    assert_eq!(core.active_grid().unwrap().tier, Tier::S);
    core.set_obstacle_mask(&[]).unwrap();
    core.apply_commands(&[grid_change]).unwrap();
    assert_eq!(core.active_grid().unwrap().tier, Tier::M);
}

#[test]
#[ignore = "Metal sous verrou TCP 47391"]
fn studio_settings_commands() {
    use flame_core::{grid::Tier, recipe, scene::studio_decors, session::Command, sim::Core};
    use serde_json::json;

    let _lock = flame_core::context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) =
        pollster::block_on(flame_core::context::request_device(&adapter)).unwrap();
    let reference = recipe::native("bois").unwrap();
    let mut core = Core::with_native_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        reference.clone(),
        reference.grid(Tier::S),
    )
    .unwrap();
    core.resize(128, 96).unwrap();
    let document = json!({
        "version": 1, "preset": "bois", "tier": "S", "camera": reference.camera,
        "combustion": {"heatRelease": 1.15}, "flow": {"wind":[0.25, 0, 0]},
        "render": {"kelvinBase": 1300}, "domainSteps": [1, 0, 0],
    });
    core.apply_commands(&[Command::RecipeDocument {
        document: document.clone(),
        profile: "fluid".into(),
    }])
    .unwrap();
    let initial_grid = core.active_grid().unwrap().dims;
    core.apply_commands(&[Command::Profile { id: "basic".into() }])
        .unwrap();
    assert!(core.is_basic());
    let mut next = document.clone();
    next["tier"] = json!("M");
    core.apply_commands(&[Command::Grid {
        document: next.clone(),
        profile: "basic".into(),
    }])
    .unwrap();
    assert!(core.is_basic());
    assert_eq!(core.active_grid().unwrap().tier, Tier::M);
    assert_ne!(core.active_grid().unwrap().dims, initial_grid);
    let resized = core.active_grid().unwrap().dims;
    core.apply_commands(&[Command::Profile { id: "fluid".into() }])
        .unwrap();
    assert!(!core.is_basic());
    assert_eq!(core.active_grid().unwrap().dims, resized);
    assert_eq!(core.settings()["flow"]["wind"], json!([0.25, 0, 0]));
    assert_eq!(core.render_params().kelvin_base, 1300.);
    assert_eq!(core.settings()["combustion"]["heatRelease"], 1.15);

    let grid = |document| Command::Grid {
        document,
        profile: "balanced".into(),
    };
    let mut brasier = document.clone();
    brasier["preset"] = json!("brasier");
    let reset_brasier = Command::RecipeDocument {
        document: brasier.clone(),
        profile: "fluid".into(),
    };
    core.apply_commands(std::slice::from_ref(&reset_brasier))
        .unwrap();
    brasier["tier"] = json!("M");
    let before = core.settings();
    core.apply_commands(&[Command::Water {
        point: Some([0., 0.1, 0.]),
    }])
    .unwrap();
    let error = core.apply_commands(&[grid(brasier.clone())]).unwrap_err();
    assert!(error.contains("eau"), "{error}");
    let error = core
        .apply_commands(&[Command::Profile { id: "basic".into() }])
        .unwrap_err();
    assert!(error.contains("eau"), "{error}");
    assert_eq!(core.settings(), before);
    assert_eq!(core.active_grid().unwrap().tier, Tier::S);

    core.apply_commands(&[reset_brasier]).unwrap();
    core.place_paddle(flame_core::bar::PaddleShape::Paddle, [0.0, 0.25, 0.0], 0.)
        .unwrap();
    let error = core.apply_commands(&[grid(brasier.clone())]).unwrap_err();
    assert!(error.contains("palette"), "{error}");
    assert_eq!(core.active_grid().unwrap().tier, Tier::S);

    core.remove_paddle().unwrap();
    let mut mask = vec![0; core.active_grid().unwrap().cell_count];
    mask[0] = 255;
    core.set_obstacle_mask(&mask).unwrap();
    let error = core.apply_commands(&[grid(brasier)]).unwrap_err();
    assert!(error.contains("masque actif"), "{error}");
    assert_eq!(core.active_grid().unwrap().tier, Tier::S);

    for decor in studio_decors() {
        let document = json!({
            "version": 1, "preset": decor.preset, "tier": "S", "camera": decor.camera,
            "combustion": {}, "flow": {}, "render": {},
        });
        core.apply_commands(&[Command::Decor {
            id: decor.id.clone(),
            document: document.clone(),
            profile: "balanced".into(),
        }])
        .unwrap();
        assert_eq!(core.get_camera_pose(), decor.camera);
        assert_eq!(core.recipe_id(), decor.preset);
        let mut next = document;
        next["tier"] = json!("M");
        let meshes = || {
            core.volumetric()
                .unwrap()
                .scene
                .as_ref()
                .unwrap()
                .pass
                .mesh_count()
        };
        let before = meshes();
        let error = core
            .apply_commands(&[Command::Profile { id: "basic".into() }])
            .unwrap_err();
        assert!(error.contains("masque du décor actif"), "{error}");
        core.apply_commands(&[grid(next)]).unwrap();
        assert_eq!(core.active_grid().unwrap().tier, Tier::M);
        assert_eq!(core.get_camera_pose(), decor.camera);
        let after = core
            .volumetric()
            .unwrap()
            .scene
            .as_ref()
            .unwrap()
            .pass
            .mesh_count();
        assert_eq!(after, before, "{} : décor conservé", decor.id);
        core.frame(None, true, true, None);
    }
}
