//! Explicit offscreen exports. Every acquisition happens after the frame has returned.
use flame_core::{context::*, grid::Tier, render::PostEffect, scene::CoreScene, sim::Core};
use std::{fs, path::PathBuf};

fn map(device: &wgpu::Device, buffer: &wgpu::Buffer, size: u64) -> Vec<u8> {
    let (send, receive) = std::sync::mpsc::channel();
    buffer.map_async(wgpu::MapMode::Read, ..size, move |v| send.send(v).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    receive.recv().unwrap().unwrap();
    let data = buffer.get_mapped_range(..size).unwrap().to_vec();
    buffer.unmap();
    data
}

fn device() -> (wgpu::Device, wgpu::Queue) {
    let (_, device, queue) = metal_context();
    (device, queue)
}

fn metal_context() -> (wgpu::Instance, wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(request_device(&adapter)).unwrap();
    (instance, device, queue)
}

fn output() -> PathBuf {
    std::env::var_os("FLAME_C136_OUTPUT").map_or_else(
        || PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C136"),
        PathBuf::from,
    )
}

fn image(core: &Core) -> Vec<u8> {
    let [w, h] = core.render.size();
    assert_eq!(w * 4 % 256, 0);
    map(&core.device, &core.copy_image(), u64::from(w * h * 4))
}

fn with_native_scene(device: &wgpu::Device, queue: &wgpu::Queue, id: &str, tier: Tier) -> Core {
    let recipe = flame_core::recipe::native(id).unwrap();
    let grid = recipe.grid(tier);
    let mut core = Core::with_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        grid,
    )
    .unwrap();
    core.volumetric_mut().unwrap().scene =
        Some(CoreScene::new(device, queue, id, core.render.size()).unwrap());
    core.bind_scene().unwrap();
    core
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h, &b| {
        (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
    })
}

#[test]
#[ignore = "explicit offscreen campaign with the shared GPU lock"]
fn frozen_reference() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let historical = output().join("frozen-bois.rgba");
    let reference = historical.is_file().then(|| fs::read(historical).unwrap());
    // C136 review: a clean checkout has no artifact; check both renders against
    // the historical witness fingerprint (Apple M4 Metal, SHA-256 1a9628b1…7258c2f5,
    // 286 720 bytes) instead of trusting the candidate's own first render.
    const FROZEN_FNV1A64: u64 = 0xf11f_af0a_1ad4_e647;
    if let Some(bytes) = &reference {
        assert_eq!(
            fnv1a64(bytes),
            FROZEN_FNV1A64,
            "historical witness file changed"
        );
    }
    for native in [false, true] {
        let mut core = if native {
            let mut core = with_native_scene(&device, &queue, "bois", Tier::S);
            core.set_render_params(&serde_json::json!({"fireGlow":0,"edgeFade":0,"sharpen":0}))
                .unwrap();
            core
        } else {
            Core::for_recipe(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                "bois",
                Tier::S,
            )
            .unwrap()
        };
        core.resize(320, 224).unwrap();
        core.reset();
        for _ in 0..30 {
            core.frame(None, true, true, None);
        }
        let actual = image(&core);
        assert_eq!(actual.len(), 286_720);
        if let Some(expected) = &reference {
            assert!(
                actual == *expected,
                "frozen GPU image differs, native selection {native}"
            );
        }
        assert_eq!(
            fnv1a64(&actual),
            FROZEN_FNV1A64,
            "frozen GPU image differs from the historical witness, native selection {native}"
        );
    }
}

#[test]
fn tsl_vectors_and_native_selection() {
    use flame_core::{
        cpu::{chromaticity, native_look::*},
        recipe,
        render::{FlameRenderParams, NativeLook},
    };
    let r = recipe::get("bois").unwrap();
    let p = FlameRenderParams::from_value(r.render.clone()).unwrap();
    let native = recipe::native("bois").unwrap();
    let look = NativeLook::reference("bois").unwrap();
    assert!(r.render.get("sharpen").is_none());
    assert!(FlameRenderParams::from_value(native.render.clone()).is_err());
    let output = std::process::Command::new("node")
        .current_dir(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .arg("scripts/refonte/c136-oracle.mjs")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let v: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let compare = |a: f64, b: f64| assert!((a - b).abs() < 1e-10, "{a} vs {b}");
    for case in v["gathers"].as_array().unwrap() {
        let wall = case["wall"].as_bool().unwrap();
        let g = glow(
            [case["x"].as_f64().unwrap(), 17., 17.],
            [32.; 3],
            0.1,
            &p,
            look,
            |[x, _, _]| {
                [
                    0.,
                    if (18. ..=23.).contains(&x) { 2. } else { 0. },
                    0.125,
                    0.,
                ]
            },
            |[x, _, _]| if wall && x == 15. { 0.125 } else { 0. },
        );
        compare(g, case["value"].as_f64().unwrap());
        for (i, c) in chromaticity((p.kelvin_base + 1.2 * p.kelvin_per_heat).clamp(800., 6500.))
            .into_iter()
            .enumerate()
        {
            compare(
                c * source_scale(g, 0.45, 0.125, &p, look.fire_glow),
                case["source"][i].as_f64().unwrap(),
            );
        }
    }
    for case in v["edges"].as_array().unwrap() {
        let open = case["open"].as_u64().unwrap() as u8;
        let pos = serde_json::from_value(case["position"].clone()).unwrap();
        compare(
            fade(
                pos,
                [32.; 3],
                recipe::Boundary {
                    top_open: open,
                    sides_open: open,
                },
                10.,
                |q| if q[0] == 0.5 { 0.25 } else { 0. },
            ),
            case["value"].as_f64().unwrap(),
        );
    }
    for case in v["sharp"].as_array().unwrap() {
        compare(
            sharpen(
                case["fine"].as_f64().unwrap(),
                case["low"].as_f64().unwrap(),
                look.sharpen,
            ),
            case["value"].as_f64().unwrap(),
        );
    }
}

fn read_field(core: &Core, field: &flame_core::field::Field, bytes: u32) -> Vec<u8> {
    let copy = field.copy_to_buffer(&core.device, &core.queue, bytes);
    copy.unpad(&map(&core.device, &copy.buffer, copy.buffer.size()))
}

fn check_half(bytes: &[u8], cpu: &[[f64; 4]], abs: f64, rel: f64) {
    assert_eq!(cpu.len() * 8, bytes.len());
    for (i, (v, expected)) in bytes
        .as_chunks::<2>()
        .0
        .iter()
        .zip(cpu.iter().flatten())
        .enumerate()
    {
        let actual = half::f16::from_bits(u16::from_le_bytes(*v)).to_f64();
        assert!(
            actual.is_finite()
                && actual >= 0.
                && (actual - expected).abs() <= abs + rel * expected.abs(),
            "component {i}: GPU {actual}, CPU {expected}"
        );
    }
}

#[test]
#[ignore = "explicit Metal CPU/GPU comparison under port 47391"]
fn kernels_on_held_fields() {
    use flame_core::{
        cpu::{brushes::rasterize, solver::half_store},
        grid::Grid,
        recipe,
        render_cpu::RenderFields,
    };
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    for (open, hot, wall) in [
        (1, true, false),
        (0, true, false),
        (1, false, false),
        (1, true, true),
    ] {
        let mut r = recipe::native("bois").unwrap();
        r.solids.clear();
        r.boundary = recipe::Boundary {
            top_open: open,
            sides_open: open,
        };
        let grid = Grid::with_dims(Tier::S, r.world_height, [16, 32, 16]).unwrap();
        if wall {
            // A thin wall on the west boundary suppresses the fade, one between fire
            // and receiver tests glow occlusion while leaving the shadow march active.
            for x in [0.5, 4.5] {
                r.solids.push(recipe::Solid {
                    shape: recipe::Shape::Box,
                    a: [
                        grid.origin()[0] + x * grid.cell_size,
                        r.world_height / 2.,
                        0.,
                    ],
                    b: [grid.cell_size * 0.49, r.world_height, r.world_height],
                    radius: 0.,
                });
            }
        }
        let mask = rasterize(&grid, &r.solids);
        let mut core = Core::with_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            r.clone(),
            grid.clone(),
        )
        .unwrap();
        core.resize(128, 96).unwrap();
        core.set_render_params(&serde_json::json!({"lightSteps":5,"raySteps":48,"renderScale":0.5,"fireGlowRadius":6,"edgeFadeCells":4})).unwrap();
        let look = core.render.native_look().unwrap();
        assert!(
            core.set_render_params(&serde_json::json!({"sharpen":3,"fireGlow":0}))
                .is_err()
        );
        assert_eq!(look, core.render.native_look().unwrap());
        let scalars: Vec<_> = (0..grid.cell_count)
            .map(|i| {
                let x = i % 16;
                // Cool receiving smoke beside a hot slab. A cold negative control shares the same density.
                half_store([
                    0.,
                    if hot && (6..9).contains(&x) { 2. } else { 0. },
                    0.125 + (i / 16 % 32) as f64 / 512.,
                    0.,
                ])
            })
            .collect();
        let bytes: Vec<u16> = scalars
            .iter()
            .flatten()
            .map(|&v| half::f16::from_f64(v).to_bits())
            .collect();
        core.upload_scalars(bytemuck::cast_slice(&bytes)).unwrap();
        let mut cpu = RenderFields::with_look(
            grid,
            core.render.params().clone(),
            scalars,
            &mask,
            look,
            r.boundary,
        );
        core.frame(None, false, true, None);
        let actual_light = read_field(&core, core.render.light_field(), 8);
        if wall {
            // Oblique shadow taps cross a one-cell jump in R8Unorm. Compare the
            // continuous oracle and the M4 subtexel-weight model on the same bytes.
            let red_error = |cpu: &RenderFields| {
                actual_light
                    .as_chunks::<8>()
                    .0
                    .iter()
                    .zip(&cpu.light)
                    .map(|(rgba, expected)| {
                        let red =
                            half::f16::from_bits(u16::from_le_bytes([rgba[0], rgba[1]])).to_f64();
                        (red - expected[0]).abs()
                    })
                    .fold(0., f64::max)
            };
            let continuous = red_error(&cpu);
            cpu.quantize_mask_weights(std::num::NonZeroU32::new(256).unwrap());
            println!(
                "Wall R, max absolute error: continuous {continuous}, 8-bit filter {}",
                red_error(&cpu)
            );
        }
        check_half(&actual_light, &cpu.light, 0.003, 0.005);
        let expected: Vec<_> = (0..64 * 48)
            .map(|i| {
                cpu.raymarch(
                    core.render.camera(),
                    [(i % 64) as f64 + 0.5, (i / 64) as f64 + 0.5],
                    [64, 48],
                    0.,
                    0,
                )
            })
            .collect();
        check_half(
            &read_field(&core, core.render.volume_field(), 8),
            &expected,
            0.02,
            0.025,
        );
        if !hot {
            assert!(cpu.light.iter().all(|l| l[1] == 0.));
            // One sub-threshold voxel can cross the visibility floor only with sharpen enabled.
            let mut scalar_words = vec![0u16; core.grid.cell_count * 4];
            scalar_words[1] = half::f16::from_f32(0.45).to_bits();
            core.upload_scalars(bytemuck::cast_slice(&scalar_words))
                .unwrap();
            for (gain, expected_cells) in [(1., 8), (0., 0)] {
                core.set_render_params(&serde_json::json!({"sharpen":gain,"emptySpaceSkip":1}))
                    .unwrap();
                core.frame(None, false, true, None);
                let bytes = read_field(&core, core.render.occupancy_field(), 4);
                let visible = bytes
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .filter(|b| f32::from_le_bytes(**b) == 1.)
                    .count();
                assert_eq!(visible, expected_cells);
            }
        }
        core.dispose();
        core.dispose();
    }
}

/// Reuse the eight trace rows acquired at steps 113..120. Only the overwritten
/// section pairs are exported. Each effect is submitted and completed by itself.
fn isolated_cost(core: &mut Core) -> serde_json::Value {
    if !core
        .device
        .features()
        .contains(wgpu::Features::TIMESTAMP_QUERY)
    {
        return serde_json::Value::Null;
    }
    let effects = [
        PostEffect::Occupancy,
        PostEffect::Light,
        PostEffect::Raymarch,
    ];
    for effect in effects {
        for f in 0..9_u32 {
            let mut encoder = core.device.create_command_encoder(&Default::default());
            let core: &mut flame_core::sim::VolumetricCore = core.volumetric_mut().unwrap();
            core.render.encode_post_profile(
                &mut encoder,
                &core.queue,
                effect,
                f.checked_sub(1).map(|i| (&core.timestamps, i)),
            );
            core.queue.submit([encoder.finish()]);
            core.device
                .poll(wgpu::PollType::wait_indefinitely())
                .unwrap();
        }
    }
    core.resolve_timestamps(8);
    let bytes = map(
        &core.device,
        &core.timestamps.query_read,
        u64::from(8 * TIMESTAMP_STRIDE) * 8,
    );
    let rows = core.timestamp_rows(&bytes);
    let mut budget = serde_json::Map::new();
    for index in 1..=4 {
        let samples: Vec<_> = rows.iter().map(|r| r[index]).collect();
        budget.insert(SECTIONS[index].into(), serde_json::json!(samples));
    }
    budget.into()
}

#[test]
#[ignore = "six offscreen C37 exports plus short timestamps and a held-field Bois sequence"]
fn c37_images() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut report = vec![];
    for id in ["bois", "bougie", "torche", "brasier", "lance", "fumee"] {
        let observed: serde_json::Value = serde_json::from_slice(
            &fs::read(output().join(format!("tsl/1-{id}/c136-observed.json")))
                .expect("run npm run c136 -- --capture first"),
        )
        .unwrap();
        let mut core = with_native_scene(&device, &queue, id, Tier::M);
        // OrbitControls clamps the requested C37 polar angle. Render the *observed* pose.
        core.set_camera_pose(serde_json::from_value(observed["pose"].clone()).unwrap())
            .unwrap();
        core.set_framing_offset(0.);
        core.set_render_params(&serde_json::json!({"raySteps":96,"renderScale":0.5}))
            .unwrap();
        core.set_pressure_cycles(1).unwrap();
        core.reset();
        core.frame(None, false, false, None);
        fs::write(output().join(format!("{id}-0.rgba")), image(&core)).unwrap();
        let trace = device.features().contains(wgpu::Features::TIMESTAMP_QUERY);
        for step in 0..120 {
            core.frame(
                if trace && step >= 112 {
                    Some(step - 112)
                } else {
                    None
                },
                true,
                false,
                None,
            );
            if step % 8 == 7 {
                device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            }
        }
        let rows = if trace {
            core.resolve_timestamps(8);
            core.timestamp_rows(&map(
                &device,
                &core.timestamps.query_read,
                u64::from(8 * TIMESTAMP_STRIDE) * 8,
            ))
        } else {
            vec![]
        };
        fs::write(output().join(format!("{id}-2.rgba")), image(&core)).unwrap();
        let isolated = isolated_cost(&mut core);
        report.push(serde_json::json!({"isolatedMs":isolated,"id":id,"grid":core.grid,"camera":core.get_camera_pose(),"size":core.render.size(),
            "time":core.step_count as f64/60.,"params":core.render.params(),"look":core.render.native_look(),"sections":SECTIONS,"gpuMs":rows}));
        if id == "bois" {
            for _ in 0..24 {
                core.frame(None, false, false, None);
            }
            for i in 0..8 {
                core.frame(None, false, false, None);
                fs::write(output().join(format!("bois-held-{i}.rgba")), image(&core)).unwrap();
            }
            core.frame(None, false, true, None);
            let active = image(&core);
            let budget = isolated_cost(&mut core);
            fs::write(
                output().join("bois-on-cost.json"),
                serde_json::to_vec_pretty(&budget).unwrap(),
            )
            .unwrap();
            core.set_render_params(&serde_json::json!({"sharpen":0,"edgeFade":0,"fireGlow":0}))
                .unwrap();
            core.frame(None, false, true, None);
            let off = image(&core);
            let budget = isolated_cost(&mut core);
            fs::write(
                output().join("bois-off-cost.json"),
                serde_json::to_vec_pretty(&budget).unwrap(),
            )
            .unwrap();
            assert!(
                active != off,
                "native switches must change the held Bois image"
            );
            // Compare the same simulated fields, camera, fixed jitter and background after restoring all gains.
            core.set_render_params(&serde_json::json!({"sharpen":1,"edgeFade":1,"fireGlow":0.25}))
                .unwrap();
            core.frame(None, false, true, None);
            assert!(
                active == image(&core),
                "switching the gains back must reproduce the held frame"
            );
        }
        core.dispose();
    }
    fs::write(
        output().join("native.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .unwrap();
}

#[test]
fn compute_pass_storage_counts() {
    // wgpu's automatic layout includes globals statically used by each entry.
    let grid = flame_core::recipe::get("bois").unwrap().grid(Tier::M);
    let shader = &flame_core::pipeline::shader_sources(&grid)[2];
    let module = naga::front::wgsl::parse_str(shader).unwrap();
    let info = naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    )
    .validate(&module)
    .unwrap();
    for (index, entry) in module
        .entry_points
        .iter()
        .enumerate()
        .filter(|(_, e)| e.stage == naga::ShaderStage::Compute)
    {
        let used = info.get_entry_point(index);
        let storage: Vec<_> = module
            .global_variables
            .iter()
            .filter(|(h, v)| {
                !used[*h].is_empty()
                    && matches!(
                        module.types[v.ty].inner,
                        naga::TypeInner::Image {
                            class: naga::ImageClass::Storage { .. },
                            ..
                        }
                    )
            })
            .map(|(_, v)| v.binding.as_ref().unwrap().binding)
            .collect();
        assert_eq!(
            storage,
            vec![if entry.name == "light_volume" { 9 } else { 10 }],
            "{}",
            entry.name
        );
    }
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn changements_de_profil() {
    use flame_core::render::decor_light::DecorLightMode;
    let _lock = campaign_lock().unwrap();
    let (instance, device, queue) = metal_context();
    let live_resources = || {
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
    let initial = live_resources();
    for recipe in ["bois", "torche", "brasier"] {
        let make_core = || {
            let r = flame_core::recipe::native(recipe).unwrap();
            let grid = r.grid(Tier::S);
            let mut core = Core::with_native_grid(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                r,
                grid,
            )
            .unwrap();
            core.set_props(&[]).unwrap();
            core.set_fire_light(flame_core::scene::cpu::FireLight {
                position: [1., 2., 3.],
                intensity: 0.25,
            })
            .unwrap();
            core
        };
        let mut actual = make_core();
        let mut direct = make_core();
        for core in [&mut actual, &mut direct] {
            core.resize(128, 96).unwrap();
            core.reset();
            core.set_heat_haze_profile("balanced", Some("on"), false)
                .unwrap();
        }
        let base = direct.render.params().clone();
        let look = direct.render.native_look().unwrap();
        for id in ["fluid", "ultra", "balanced", "detailed"] {
            let applied = actual.set_render_profile(id).unwrap();
            assert_eq!(applied.active_tier, applied.recommended_tier);
            assert_eq!(actual.recipe_id(), recipe);
            assert_eq!(
                actual
                    .scene
                    .as_ref()
                    .unwrap()
                    .external_light
                    .unwrap()
                    .position,
                [1., 2., 3.]
            );

            let spec = flame_core::render::profiles::profile(id).unwrap();
            direct
                .reconfigure_profile_grid(spec.recommended_tier)
                .unwrap();
            direct.set_render_params(&serde_json::json!({
                "multiScatter":if id=="detailed" {spec.multi_scatter} else {0.},
                "renderScale":spec.render_scale.unwrap_or(base.render_scale),
                "lightSteps":spec.light_steps.map(f64::from).unwrap_or(base.light_steps),
                "raySteps":if recipe=="brasier" && matches!(id,"ultra"|"detailed"){96.} else {spec.ray_steps.map(f64::from).unwrap_or(base.ray_steps)},
                "fireGlow":(look.fire_glow*spec.fire_glow_factor).min(4.),
                "sharpen":(look.sharpen*spec.sharpen_factor).min(2.),
                "bloomStrength":(base.bloom_strength*spec.bloom_factor).min(5.),
                "detailAmplitude":if spec.detail_octaves==0 {0.} else {base.detail_amplitude}
            })).unwrap();
            direct
                .set_profile_sampling(spec.bloom_scale, spec.light_update_stride)
                .unwrap();
            direct
                .set_lattice_octaves(if spec.detail_lattice == 0 {
                    0
                } else {
                    spec.detail_octaves
                })
                .unwrap();
            direct.set_pressure_cycles(spec.pressure_cycles).unwrap();
            direct
                .set_decor_light(if spec.decor_light > 0. {
                    DecorLightMode::Field
                } else {
                    DecorLightMode::Point
                })
                .unwrap();
            direct
                .set_decor_light_stride(spec.decor_light_stride)
                .unwrap();
            direct.set_heat_haze_profile(id, Some("on"), false).unwrap();
            assert!(actual.render.heat_haze_field().is_some());
            for core in [&mut actual, &mut direct] {
                core.frame(None, true, true, None);
            }
            let pixels = image(&actual);
            assert!(pixels.as_chunks::<4>().0.iter().any(|p| p[..3] != [0; 3]));
            assert!(pixels == image(&direct), "{recipe}/{id}");
        }
        actual.dispose();
        actual.dispose();
        drop(actual);
        drop(direct);
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        assert_eq!(
            live_resources(),
            initial,
            "ressources encore détenues après {recipe}"
        );
    }
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn gouverneur_metal_et_profil_explicite() {
    let _lock = campaign_lock().unwrap();
    let (instance, device, queue) = metal_context();
    let live_resources = || {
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
    let initial = live_resources();
    let recipe = flame_core::recipe::native("bois").unwrap();
    let grid = recipe.grid(Tier::M);
    let mut core = Core::with_native_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        grid,
    )
    .unwrap();
    core.volumetric_mut().unwrap().scene = Some(
        flame_core::scene::CoreScene::new(&device, &queue, "bois", core.render.size()).unwrap(),
    );
    core.bind_scene().unwrap();
    core.resize(128, 96).unwrap();
    core.set_fire_light(flame_core::scene::cpu::FireLight {
        position: [1., 2., 3.],
        intensity: 0.25,
    })
    .unwrap();
    let _ = core.enable_quality_governor("balanced").unwrap();
    let pose = core.get_camera_pose();
    let overrides = serde_json::json!({"fireGlow":0.55});
    core.set_render_params(&overrides).unwrap();

    let mut slow_profile = None;
    for _ in 0..900 {
        if let Some(decision) = core.govern(1000. / 30.).unwrap() {
            slow_profile = decision.profile.or(slow_profile);
        }
    }
    assert_eq!(slow_profile, Some("fluid"));
    assert_eq!(core.grid.tier, Tier::S);
    let mut fast_profile = None;
    for _ in 0..1800 {
        if let Some(decision) = core.govern(1000. / 60.).unwrap() {
            fast_profile = decision.profile.or(fast_profile);
        }
    }
    assert_eq!(fast_profile, Some("balanced"));
    assert_eq!(core.grid.tier, Tier::M);
    assert_eq!(core.recipe_id(), "bois");
    assert_eq!(core.get_camera_pose(), pose);
    assert_eq!(
        core.scene
            .as_ref()
            .unwrap()
            .external_light
            .unwrap()
            .position,
        [1., 2., 3.]
    );
    assert_eq!(core.render.native_look().unwrap().fire_glow, 0.55);
    core.frame(None, true, true, None);
    assert!(
        image(&core)
            .as_chunks::<4>()
            .0
            .iter()
            .any(|p| p[..3] != [0; 3])
    );

    let _ = core.set_render_profile("balanced").unwrap();
    let fixed = core.render_params().clone();
    for _ in 0..900 {
        assert!(core.govern(1000. / 30.).unwrap().is_none());
    }
    assert_eq!(core.grid.tier, Tier::M);
    assert_eq!(*core.render_params(), fixed);
    println!("Bois : balanced → fluid → balanced, profil explicite maintenu sous surcharge");

    core.dispose();
    core.dispose();
    drop(core);
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    assert_eq!(live_resources(), initial);
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn historique_vide_apres_changement_de_recette() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut warm = with_native_scene(&device, &queue, "bois", Tier::S);
    warm.resize(128, 96).unwrap();
    for _ in 0..30 {
        warm.frame(None, true, false, None);
    }
    let before = image(&warm);
    warm.reconfigure("torche", Tier::S).unwrap();
    let mut cold = with_native_scene(&device, &queue, "bois", Tier::S);
    cold.resize(128, 96).unwrap();
    cold.reconfigure("torche", Tier::S).unwrap();
    for core in [&mut warm, &mut cold] {
        core.frame(None, true, false, None);
    }
    let after = image(&warm);
    assert!(before != after);
    assert!(after == image(&cold));
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn historique_apres_transitions_natives() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut cores = std::array::from_fn::<_, 2, _>(|_| {
        let mut core = with_native_scene(&device, &queue, "bois", Tier::S);
        core.resize(128, 96).unwrap();
        core
    });
    for transition in ["profil", "tier", "taille", "pause", "gouverneur"] {
        for core in &mut cores {
            if transition == "gouverneur" {
                let _ = core.enable_quality_governor("balanced").unwrap();
            }
            for _ in 0..12 {
                core.frame(None, true, false, None);
            }
            match transition {
                "profil" => {
                    let _ = core.set_render_profile("fluid").unwrap();
                }
                "tier" => core.reconfigure_profile_grid(Tier::M).unwrap(),
                "taille" => core.resize(192, 96).unwrap(),
                "pause" => core.reset_quality_timing(),
                "gouverneur" => {
                    assert!((0..900).any(|_| core.govern(1000. / 30.).unwrap().is_some()));
                }
                _ => unreachable!(),
            }
        }
        cores[1].volumetric_mut().unwrap().render.reset();
        for core in &mut cores {
            core.frame(None, true, false, None);
        }
        assert!(image(&cores[0]) == image(&cores[1]), "{transition}");
    }
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn basic_particle_images() {
    use flame_core::render::{Camera, approx::*};
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let size = wgpu::Extent3d {
        width: 256,
        height: 192,
        depth_or_array_layers: 1,
    };
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("Basique"),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let target = texture.create_view(&Default::default());
    let bytes = u64::from(size.width * size.height * 4);
    let read = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: bytes,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    for id in ["bois", "torche", "brasier"] {
        let recipe = flame_core::recipe::native(id).unwrap();
        let pixels = [size.width, size.height];
        let camera = Camera::new(
            serde_json::from_value(recipe.camera).unwrap(),
            recipe.world_height,
            pixels,
        )
        .unwrap();
        let capture = |steps| {
            let mut pass = ApproxPass::new(&device, format);
            let mut state = ApproxState::new(id, DEFAULT_APPROX_SEED).unwrap();
            for _ in 0..steps {
                state.step(APPROX_DT);
            }
            let mut encoder = device.create_command_encoder(&Default::default());
            pass.encode(&queue, &mut encoder, &target, &state, &camera, pixels);
            encoder.copy_texture_to_buffer(
                texture.as_image_copy(),
                wgpu::TexelCopyBufferInfo {
                    buffer: &read,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(size.width * 4),
                        rows_per_image: None,
                    },
                },
                size,
            );
            queue.submit([encoder.finish()]);
            map(&device, &read, bytes)
        };
        let image = capture(60);
        assert!(
            image.as_chunks::<4>().0.iter().any(|p| p[0] > 80),
            "{id}: particules absentes"
        );
        assert_eq!(fnv1a64(&image), fnv1a64(&capture(60)), "{id}");
        if let Some(dir) = std::env::var_os("FLAME_C142D4_CAPTURE").map(PathBuf::from) {
            fs::write(dir.join(format!("{id}-60.rgba")), image).unwrap();
            fs::write(dir.join(format!("{id}-180.rgba")), capture(180)).unwrap();
            fs::write(
                dir.join(format!("{id}-camera.json")),
                serde_json::to_vec(&camera.pose).unwrap(),
            )
            .unwrap();
        }
    }
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn bascule_basique_memoire() {
    use flame_core::render::decor_light::DecorLightMode;
    let _lock = campaign_lock().unwrap();
    let (instance, device, queue) = metal_context();
    let live = || {
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let hub = instance.generate_report().unwrap().hub;
        [
            hub.textures,
            hub.buffers,
            hub.texture_views,
            hub.bind_groups,
            hub.compute_pipelines,
            hub.render_pipelines,
            hub.query_sets,
        ]
        .map(|report| report.num_kept_from_user)
    };
    let memory = || {
        let hal = device.get_internal_counters().hal;
        [hal.texture_memory.read(), hal.buffer_memory.read()]
    };
    let initial = live();
    for recipe in ["bois", "torche", "brasier"] {
        let make = || {
            let recipe_id = recipe;
            let recipe = flame_core::recipe::native(recipe_id).unwrap();
            let grid = recipe.grid(Tier::S);
            let mut core = Core::with_native_grid(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                recipe,
                grid,
            )
            .unwrap();
            core.reconfigure(recipe_id, Tier::S).unwrap();
            core.resize(256, 192).unwrap();
            let _ = core.set_render_profile("balanced").unwrap();
            core.set_heat_haze_profile("balanced", Some("on"), false)
                .unwrap();
            core.set_decor_light(DecorLightMode::Field).unwrap();
            core.set_ember_rate(37.).unwrap();
            let mut camera = core.get_camera_pose();
            camera.position[0] += 0.125;
            core.set_camera_pose(camera).unwrap();
            core.reset();
            core
        };
        let mut core = make();
        let camera = serde_json::to_value(core.get_camera_pose()).unwrap();
        core.frame(None, true, true, None);
        let _ = core.set_render_profile("basic").unwrap();
        assert!(core.is_basic());
        assert!(core.volumetric().is_none());
        core.set_obstacle_mask(&[255]).unwrap();
        core.set_props(&[]).unwrap();
        core.set_tool_brushes(&[]).unwrap();
        core.water_at(Some([0., 0.1, 0.])).unwrap();
        core.blow_at(Some([0., 0.1, 0.]), [0., 0., -1.]).unwrap();
        core.blow_at(None, [0., 0., -1.]).unwrap();
        assert_eq!(
            core.water_at(Some([f64::NAN, 0., 0.])).unwrap_err(),
            "Visée et hauteur de domaine finies et représentables requises."
        );
        assert_eq!(core.dispatches_per_step(), 0);
        let basic = live();
        println!("{recipe} basic hal_octets={:?}", memory());
        println!(
            "{recipe} basic textures={} buffers={} vues={} groupes={} compute={} render={} queries={}",
            basic[0], basic[1], basic[2], basic[3], basic[4], basic[5], basic[6]
        );
        assert_eq!(
            basic,
            std::array::from_fn(|i| initial[i] + [1, 1, 1, 1, 0, 1, 0][i]),
            "{recipe}: ressources Basique"
        );
        for _ in 0..60 {
            core.frame(None, true, true, None);
        }
        let pixels = map(&device, &core.copy_image(), 256 * 192 * 4);
        let hot = pixels
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|p| p[0] > 80)
            .count();
        assert!(hot > 0, "{recipe}: image Basique");
        let _ = core.set_render_profile("balanced").unwrap();
        assert!(!core.is_basic());
        assert_eq!(
            serde_json::to_value(core.get_camera_pose()).unwrap(),
            camera
        );
        assert_eq!(
            core.render.ember_capacity(),
            flame_core::cpu::embers::capacity(37.).unwrap()
        );
        assert!(core.decor_light().is_some());
        assert!(core.render.heat_haze_field().is_some());
        assert_eq!(core.heat_haze_request().unwrap().1.as_deref(), Some("on"));
        core.frame(None, true, true, None);
        let mut fresh = make();
        fresh.frame(None, true, true, None);
        let first = image(&core);
        let reference = image(&fresh);
        let delta = first
            .iter()
            .zip(reference)
            .map(|(a, b)| a.abs_diff(b))
            .max()
            .unwrap();
        println!("{recipe} basic pixels_rouges={hot} retour_ecart_max={delta}");
        assert_eq!(delta, 0, "{recipe}: retour Équilibré");
        drop(fresh);
        let _ = core.set_render_profile("fluid").unwrap();
        let fluid = live();
        println!("{recipe} fluid hal_octets={:?}", memory());
        println!(
            "{recipe} fluid textures={} buffers={} vues={} groupes={} compute={} render={} queries={}",
            fluid[0], fluid[1], fluid[2], fluid[3], fluid[4], fluid[5], fluid[6]
        );
        core.dispose();
        core.dispose();
        assert_eq!(live(), initial, "{recipe}: ressources après double dispose");
    }
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn bascule_basique_rejoue_les_maillages() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut core = with_native_scene(&device, &queue, "bois", Tier::S);
    core.resize(256, 192).unwrap();
    let _ = core.set_render_profile("balanced").unwrap();
    let frame = |core: &mut Core| {
        core.reset();
        core.frame(None, true, true, None);
        fnv1a64(&image(core))
    };
    let default = frame(&mut core);
    let mut floor = flame_core::scene::reference().floor;
    floor.material.color = [0.05, 0.7, 0.1];
    core.set_props(&[floor]).unwrap();
    let custom = frame(&mut core);
    assert_ne!(
        default, custom,
        "Le décor de recette doit échouer comme contre-témoin"
    );
    let _ = core.set_render_profile("basic").unwrap();
    let _ = core.set_render_profile("balanced").unwrap();
    assert_eq!(core.scene.as_ref().unwrap().pass.mesh_count(), 1);
    assert_eq!(frame(&mut core), custom);

    // Rebuilding the Basic recipe clears the cached props, reproducing the
    // old return path without modifying the production switch.
    let _ = core.set_render_profile("basic").unwrap();
    core.reconfigure("bois", Tier::S).unwrap();
    let _ = core.set_render_profile("balanced").unwrap();
    let without_replay = frame(&mut core);
    assert_eq!(without_replay, default);
    assert_ne!(without_replay, custom);
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn basique_api_publique() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut core = with_native_scene(&device, &queue, "bois", Tier::S);
    let _ = core.set_render_profile("basic").unwrap();

    let mut audited = std::collections::BTreeSet::new();
    macro_rules! call {
        ($name:ident($($arg:expr),* $(,)?)) => {{
            audited.insert(stringify!($name));
            core.$name($($arg),*)
        }};
    }
    let unavailable = "Scène volumique requise";
    assert_eq!(call!(set_pressure_cycles(1)).unwrap_err(), unavailable);
    assert_eq!(call!(bind_scene()).unwrap_err(), unavailable);
    assert_eq!(call!(set_lattice_octaves(1)).unwrap_err(), unavailable);
    assert_eq!(
        call!(set_profile_sampling(0.5, 2)).unwrap_err(),
        unavailable
    );
    assert_eq!(call!(set_decor_light_stride(2)).unwrap_err(), unavailable);
    assert_eq!(
        call!(reconfigure_profile_grid(Tier::S)).unwrap_err(),
        unavailable
    );
    assert_eq!(call!(upload_scalars(&[])).unwrap_err(), unavailable);
    assert_eq!(call!(volumetric_mut()).err().unwrap(), unavailable);
    assert_eq!(
        call!(place_paddle(
            flame_core::bar::PaddleShape::Paddle,
            [0.; 3],
            0.
        ))
        .unwrap_err(),
        unavailable
    );
    assert_eq!(call!(move_paddle([0.; 3], 0.)).unwrap_err(), unavailable);
    assert_eq!(call!(remove_paddle()).unwrap_err(), unavailable);
    assert!(call!(volumetric()).is_none());
    assert_eq!(call!(export_visual_rgba(256)).err().unwrap(), unavailable);
    call!(resolve_timestamps(0));
    assert!(call!(timestamp_rows(&[])).is_empty());
    assert!(call!(is_basic()));
    let _ = call!(set_render_profile("basic")).unwrap();
    call!(resize(64, 64)).unwrap();
    call!(frame(None, true, true, None));
    call!(step());
    call!(step_with_timestamps(None));
    call!(advance(0.02)).unwrap();
    assert_eq!(call!(simulation_step()), 4);
    call!(reset());
    assert_eq!(call!(simulation_step()), 0);
    core.apply_commands(&[flame_core::session::Command::ShowBrushes { brushes: vec![] }])
        .unwrap();
    assert_eq!(call!(dispatches_per_step()), 0);
    assert_eq!(call!(recipe_id()), "bois");
    call!(set_obstacle_mask(&[255])).unwrap();
    call!(set_props(&[])).unwrap();
    call!(set_tool_brushes(&[])).unwrap();
    call!(reconfigure("bois", Tier::S)).unwrap();
    assert!(call!(settings()).is_object());
    assert_eq!(call!(studio_fire_activity()), 1.);
    call!(set_simulation_params(&serde_json::json!({}))).unwrap();
    call!(set_render_params(&serde_json::json!({"exposure":0.2}))).unwrap();
    call!(set_ember_rate(1.)).unwrap();
    call!(set_decor_light(
        flame_core::render::decor_light::DecorLightMode::Point
    ))
    .unwrap();
    assert!(call!(decor_light()).is_none());
    call!(set_heat_haze_profile("basic", None, false)).unwrap();
    assert!(call!(heat_haze_request()).is_some());
    assert!(call!(govern(16.)).unwrap().is_none());
    call!(reset_quality_timing());
    assert!(call!(enable_quality_governor("basic")).is_err());
    call!(set_fire_light(Default::default())).unwrap();
    call!(water_at(None)).unwrap();
    call!(blow_at(None, [0., 0., -1.])).unwrap();
    assert!(call!(bed_steam()).is_empty());
    assert!(call!(active_grid()).is_some());
    assert_eq!(
        call!(corridor_session()).err().unwrap(),
        "Recette Couloir requise"
    );
    assert_eq!(call!(render_params()).exposure, 0.2);
    let pose = call!(get_camera_pose());
    call!(set_camera_pose(pose)).unwrap();
    call!(set_framing_offset(0.));
    let _ = call!(pick_world([0.; 2]));
    drop(call!(copy_image()));
    assert!(core.is_basic());
    call!(dispose());
    assert_eq!(core.studio_fire_activity(), 0.);
    assert_eq!(core.simulation_step(), 0);
    assert_eq!(
        flame_core::session::StudioView::effective_studio_wind(&core),
        None
    );

    let recipe = flame_core::recipe::native("brasier").unwrap();
    let mut placed = serde_json::json!({"version":2,"preset":"brasier","tier":"S","camera":recipe.camera,
        "combustion":{},"flow":{},"render":{},"emitters":{"nappe":[0.25,0.12,0.1]}});
    let document = flame_core::document::parse(&placed.to_string()).unwrap();
    let plan = flame_core::recipe::DocumentRecipe::prepare(&document).unwrap();
    let mut core =
        Core::with_document_plan(device, queue, wgpu::TextureFormat::Rgba8Unorm, plan, None)
            .unwrap();
    let bed = |core: &Core| flame_core::session::StudioView::studio_bed(core).unwrap().a;
    assert_eq!(bed(&core), [0.25, 0.12, 0.1]);
    placed["emitters"]["nappe"] = serde_json::json!([-0.25, 0.15, 0.15]);
    core.apply_commands(&[flame_core::session::Command::RecipeDocument {
        document: placed,
        profile: "balanced".into(),
    }])
    .unwrap();
    assert_eq!(bed(&core), [-0.25, 0.15, 0.15]);

    let source = include_str!("../src/sim/basic.rs")
        .split("impl Basic {")
        .next()
        .unwrap();
    let expected = source
        .split("pub fn ")
        .skip(1)
        .map(|signature| signature.split('(').next().unwrap())
        .filter(|name| {
            ![
                "new",
                "for_recipe",
                "with_grid",
                "with_native_grid",
                "with_document_plan",
            ]
            .contains(name)
        })
        .collect();
    assert_eq!(audited, expected);
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn bascule_basique_conserve_les_reglages() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let render = serde_json::json!({
        "exposure": 0.2, "sootExtinction": 4., "smokeAlbedo": 0.21, "fireGlow": 1.4,
        "heatFloor": 0.15, "blueStrength": 0.21, "kelvinBase": 1200., "kelvinPerHeat": 600.
    });
    let simulation = serde_json::json!({
        "flow": {"drag":0.9,"wind":[0.3,0.,0.],"turbulence":0.7,"turbulenceScale":2.,"buoyancy":1.2,"sootWeight":0.1},
        "combustion":{"linearCooling":0.2,"radiativeCooling":0.15,"sootYield":0.6,"sootDissipation":0.3}
    });
    for (name, render, simulation) in [
        (
            "exposure",
            serde_json::json!({"exposure":0.2}),
            serde_json::json!({}),
        ),
        ("Canvas", render, simulation),
    ] {
        let run = |before| {
            let mut core = with_native_scene(&device, &queue, "bois", Tier::S);
            core.resize(256, 192).unwrap();
            let patch = |core: &mut Core| {
                core.set_render_params(&render).unwrap();
                core.set_simulation_params(&simulation).unwrap();
            };
            if before {
                patch(&mut core);
            }
            let _ = core.set_render_profile("basic").unwrap();
            if !before {
                patch(&mut core);
            }
            for _ in 0..60 {
                core.step();
            }
            core.frame(None, false, true, None);
            map(&device, &core.copy_image(), 256 * 192 * 4)
        };
        let before = run(true);
        let after = run(false);
        println!(
            "{name}: {:016x} / {:016x}",
            fnv1a64(&before),
            fnv1a64(&after)
        );
        assert!(before.as_chunks::<4>().0.iter().any(|p| p[0] > 80));
        assert!(before == after, "{name}: la bascule a changé l’image");
    }
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn bascule_basique_refuse_la_palette_active() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut core = with_native_scene(&device, &queue, "brasier", Tier::M);
    core.resize(64, 64).unwrap();
    core.place_paddle(flame_core::bar::PaddleShape::Paddle, [0., 0.3, 0.], 0.)
        .unwrap();
    let expected = core.set_render_profile("fluid").err().unwrap();
    let settings = core.settings();
    core.frame(None, false, true, None);
    let before = image(&core);
    assert_eq!(core.set_render_profile("basic").err().unwrap(), expected);
    assert!(!core.is_basic());
    assert_eq!(core.settings(), settings);
    core.frame(None, false, true, None);
    assert!(image(&core) == before);
    core.move_paddle([0., 0.31, 0.], 0.).unwrap();
}

fn catalogue_output() -> PathBuf {
    std::env::var_os("FLAME_C144_OUTPUT").map_or_else(
        || PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C144/stepa"),
        PathBuf::from,
    )
}

#[test]
#[ignore = "Metal sous verrou 47391"]
fn studio_catalogue_lifecycle() {
    let _lock = campaign_lock().unwrap();
    let (instance, device, queue) = metal_context();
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
    let root = catalogue_output();
    fs::create_dir_all(&root).unwrap();
    let check = |core: &mut Core, label: &str| {
        core.resize(256, 192).unwrap();
        for _ in 0..12 {
            core.frame(None, true, true, None);
        }
        let bytes = image(core);
        assert!(
            bytes
                .as_chunks::<4>()
                .0
                .iter()
                .any(|p| p[..3].iter().any(|&v| v != 0)),
            "{label}"
        );
        for field in [&core.scalars, &core.velocity] {
            let copy = field.copy_to_buffer(&device, &queue, 8);
            let bytes = map(&device, &copy.buffer, copy.buffer.size());
            assert!(
                copy.unpad(&bytes)
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .all(|p| half::f16::from_le_bytes([p[0], p[1]]).is_finite()),
                "{label}"
            );
        }
        fs::write(root.join(format!("{label}.rgba")), bytes).unwrap();
    };
    let initial = live();
    let ids: Vec<_> = flame_core::recipe::native_catalogue()
        .iter()
        .filter(|entry| entry.unavailable.is_none())
        .map(|entry| entry.id.as_str())
        .collect();
    let open = |id| {
        let recipe = flame_core::recipe::native(id).unwrap();
        let grid = recipe.grid(Tier::S);
        let mut core = Core::with_native_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe,
            grid,
        )
        .unwrap();
        core.volumetric_mut().unwrap().scene =
            Some(CoreScene::new(&device, &queue, id, core.render.size()).unwrap());
        core.bind_scene().unwrap();
        core
    };
    for &id in &ids {
        let mut core = open(id);
        check(&mut core, id);
        core.dispose();
        assert_eq!(live(), initial, "{id}");
    }
    let mut core = open(ids[0]);
    for &id in &ids[1..] {
        core.reconfigure(id, Tier::S).unwrap();
        check(&mut core, &format!("transition-{id}"));
        let switched = live();
        core.dispose();
        assert_eq!(live(), initial, "{id}");
        core = open(id);
        core.resize(256, 192).unwrap();
        assert_eq!(switched, live(), "{id}");
    }
    core.dispose();
    assert_eq!(live(), initial);
    for decor in flame_core::scene::studio_decors() {
        let mut core = decor
            .open(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                Tier::S,
            )
            .unwrap();
        check(&mut core, &format!("decor-{}", decor.id));
        core.dispose();
        assert_eq!(live(), initial, "{}", decor.id);
    }
}

#[test]
#[ignore = "Champs sans outil sur Metal sous verrou 47391"]
fn catalogue_no_tool_fields() {
    use flame_core::recipe;
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let root = catalogue_output().join("fields");
    fs::create_dir_all(&root).unwrap();
    for id in ["brasier", "bois", "cabane"] {
        let config = if id == "cabane" {
            recipe::native(id)
        } else {
            recipe::get(id)
        }
        .unwrap();
        let grid = config.grid(Tier::S);
        let mut core = Core::with_native_grid(
            device.clone(),
            queue.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            config,
            grid,
        )
        .unwrap();
        core.reset();
        for n in 1..=12 {
            core.step();
            if [1, 4, 12].contains(&n) {
                for (name, field) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
                    let copy = field.copy_to_buffer(&device, &queue, 8);
                    let bytes = map(&device, &copy.buffer, copy.buffer.size());
                    fs::write(root.join(format!("{id}-{n}-{name}")), copy.unpad(&bytes)).unwrap();
                }
            }
        }
    }
}
