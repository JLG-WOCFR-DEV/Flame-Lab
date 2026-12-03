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
    let root = std::env::var_os("FLAME_C144_OUTPUT").map_or_else(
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
                            .chunks_exact(2)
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
                id: "couloir".into(),
                tier: Tier::S,
            };
            assert!(
                core.apply_commands(&[unavailable])
                    .unwrap_err()
                    .contains("non disponible")
            );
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
