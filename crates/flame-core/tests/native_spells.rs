#![cfg(not(target_arch = "wasm32"))]

use flame_core::{
    grid::Tier,
    recipe,
    session::{Command, SpellBook, SpellSpace, TimedCommand, Timeline},
    sim::SIMULATION_DT,
};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Trace {
    casts: Vec<TimedCommand>,
    replacements: Vec<usize>,
    samples: Vec<Sample>,
}

#[derive(Deserialize)]
struct Sample {
    frame: u64,
    brushes: Value,
}

fn traces() -> Vec<Trace> {
    let source = if let Some(path) = std::env::var_os("FLAME_C144E_TRACE") {
        std::fs::read(path).unwrap()
    } else {
        let output = std::process::Command::new("node")
            .args([
                "--experimental-strip-types",
                "scripts/refonte/c144e-trace.mjs",
            ])
            .current_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."))
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        output.stdout
    };
    serde_json::from_slice(&source).unwrap()
}

fn compare(actual: &Value, expected: &Value, path: &str) {
    match (actual, expected) {
        (Value::Number(a), Value::Number(b)) => {
            let (a, b) = (a.as_f64().unwrap(), b.as_f64().unwrap());
            assert!((a - b).abs() <= 1e-12, "{path}: {a} != {b}");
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
#[ignore = "exécute le TypeScript de référence"]
fn dated_spell_mirror() {
    let arena = recipe::native("arene").unwrap();
    let grid = arena.grid(Tier::M);
    let min = grid.origin();
    let max = std::array::from_fn(|i| min[i] + grid.world_size[i]);
    let cases = traces();
    assert_eq!(cases.len(), 7);
    for (index, trace) in cases.into_iter().enumerate() {
        let timeline = Timeline::new(trace.casts);
        let mut book = SpellBook::default();
        let mut replacements = Vec::new();
        let mut brushes = Vec::new();
        let frames = trace.samples.len();
        for (frame, sample) in trace.samples.into_iter().enumerate() {
            assert_eq!(sample.frame, frame as u64);
            for timed in timeline.at(sample.frame) {
                let Command::CastSpell { id, aim } = timed.command else {
                    panic!("commande de sort requise")
                };
                replacements.push(
                    book.cast(
                        id,
                        aim,
                        timed.frame,
                        8 - arena.brushes.len(),
                        SpellSpace {
                            min,
                            max,
                            solids: &arena.solids,
                        },
                        SIMULATION_DT,
                    )
                    .unwrap(),
                );
            }
            brushes.clear();
            book.sample(sample.frame, &mut brushes);
            compare(
                &serde_json::to_value(&brushes).unwrap(),
                &sample.brushes,
                &format!("scénario {index}, pas {frame}"),
            );
        }
        assert_eq!(replacements, trace.replacements);
        println!("scénario {index} : {frames} pas, remplacements {replacements:?}");
    }
}
#[test]
#[ignore = "Metal sous verrou TCP 47391"]
fn arena_metal() {
    use flame_core::{context, scene::CoreScene, sim::Core};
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
    let root =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C144/stepe");
    std::fs::create_dir_all(&root).unwrap();
    let mode = std::env::var("FLAME_C144E_MODE").unwrap_or_else(|_| "native".into());
    let mut trace = traces().pop().unwrap();
    if mode == "shifted" {
        for cast in &mut trace.casts {
            cast.frame += 35;
        }
    }
    let timeline = Timeline::new(trace.casts);
    let arena = recipe::native("arene").unwrap();
    let grid = arena.grid(Tier::M);
    let mut core = Core::with_native_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        arena,
        grid,
    )
    .unwrap();
    core.volumetric_mut().unwrap().scene =
        Some(CoreScene::new(&device, &queue, "arene", [1280, 900]).unwrap());
    core.bind_scene().unwrap();
    assert!(
        core.decor_light().is_some(),
        "Arène utilise le champ Équilibré"
    );
    core.resize(1280, 900).unwrap();
    core.set_render_params(&serde_json::json!({"raySteps":96, "renderScale":0.5}))
        .unwrap();
    let mut background = Vec::new();
    for step in 0..=100 {
        if [0, 10, 40, 100].contains(&step) {
            if mode == "injected" && step > 0 {
                let bytes = std::fs::read(root.join(format!("tsl-scalars-{step}.bin"))).unwrap();
                core.scalars.upload(&queue, &bytes, 8);
            }
            core.frame(None, false, false, None);
            let bytes = map(&core.copy_image());
            assert!(bytes.as_chunks::<4>().0.iter().any(|p| p[..3] != [0, 0, 0]));
            if step == 0 {
                background.clone_from(&bytes);
            } else {
                assert_ne!(bytes, background);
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
            println!("{mode}, pas {step} : image non nulle, champs finis");
        }
        for timed in timeline.at(step) {
            core.apply_commands(std::slice::from_ref(&timed.command))
                .unwrap();
        }
        if step < 100 {
            core.step();
            if ![10, 40, 100].contains(&(step + 1)) {
                core.frame(None, false, false, None);
            }
        }
    }
    if mode == "native" {
        // The Arène refreshes its decor field every other frame: a reset must
        // not let the first image reuse the irradiance of the last spells.
        core.reset();
        core.frame(None, false, false, None);
        assert!(
            map(&core.copy_image()) == background,
            "éclairage de sort après reset"
        );
        println!("native, reset : image identique au fond initial");
    }
    core.dispose();
    drop(core);
    assert_eq!(live(), initial);
    println!("Ressources après fermeture : {:?}", live());
}
