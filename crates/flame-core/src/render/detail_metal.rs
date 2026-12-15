//! C142c offline image campaign, including deliberately incorrect noise.
use crate::{context, field::Field, grid::Tier, recipe, sim::Core};
use std::{fs, path::Path};

fn metal_device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    pollster::block_on(context::request_device(&adapter)).unwrap()
}

#[test]
#[ignore = "Metal sous verrou 47391, export C142c"]
fn images_detaillees_et_contre_temoins() {
    export_images(
        &["normal", "octave-coupee", "treillis-decale", "avant"],
        &["bois", "torche", "brasier"],
        None,
    );
}

#[test]
#[ignore = "Metal sous verrou 47391, champs TSL C142f"]
fn fumee_torche_a_champs_communs() {
    export_images(&["historique-tsl"], &["torche"], Some(&c142f_fields()));
}

fn c142f_fields() -> std::path::PathBuf {
    std::env::var_os("FLAME_C142F_FIELDS")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C142/stepf")
        })
}

fn export_images(variants: &[&str], recipes: &[&str], inputs: Option<&Path>) {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal_device();
    let step = if inputs.is_some() { "stepg" } else { "stepc" };
    let root = std::env::var_os("FLAME_C142C_OUTPUT").map_or_else(
        || {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../artifacts/refonte/C142")
                .join(step)
        },
        std::path::PathBuf::from,
    );
    let cameras: serde_json::Value = serde_json::from_slice(
        &fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../scripts/fixtures/c140-images-b32fd1c.json"),
        )
        .unwrap(),
    )
    .unwrap();
    for &variant in variants {
        let out = root.join(variant);
        fs::create_dir_all(&out).unwrap();
        for &id in recipes {
            let mut r = recipe::native(id).unwrap();
            r.select_native(&serde_json::Value::Null).unwrap();
            let grid = r.grid(Tier::L);
            let mut core = Core::with_native_grid(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                r,
                grid,
            )
            .unwrap();
            core.volumetric_mut().unwrap().scene =
                Some(crate::scene::CoreScene::new(&device, &queue, id, [1280, 900]).unwrap());
            core.bind_scene().unwrap();
            core.resize(1280, 900).unwrap();
            core.set_framing_offset(0.);
            let _ = core.set_render_profile("detailed").unwrap();
            core.set_camera_pose(
                serde_json::from_value(cameras["recipes"][id]["camera"].clone()).unwrap(),
            )
            .unwrap();
            match variant {
                "avant" => core.set_lattice_octaves(0).unwrap(),
                "octave-coupee" => core.set_lattice_octaves(1).unwrap(),
                "treillis-decale" => {
                    for (mut bytes, view) in crate::cpu::detail_lattice::bands()
                        .into_iter()
                        .zip(&core.render.ray_views[6..])
                    {
                        bytes.rotate_left(4);
                        Field {
                            texture: view.texture().clone(),
                            view: view.clone(),
                        }
                        .upload(&queue, &bytes, 4);
                    }
                }
                _ => {}
            }
            core.reset();
            for step in 0..=120 {
                if let Some(fields) = inputs.filter(|_| step > 0) {
                    core.step();
                    let volume = core.volumetric_mut().unwrap();
                    for (name, field) in
                        [("scalars", &volume.scalars), ("velocity", &volume.velocity)]
                    {
                        let path = fields.join(format!("history-tsl-{id}-{step}-{name}"));
                        field.upload(&queue, &fs::read(path).unwrap(), 8);
                    }
                }
                core.frame(None, inputs.is_none() && step > 0, false, None);
                if [0, 30, 120].contains(&step) {
                    let buffer = core.copy_image();
                    let (tx, rx) = std::sync::mpsc::channel();
                    buffer
                        .slice(..)
                        .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
                    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
                    rx.recv().unwrap().unwrap();
                    fs::write(
                        out.join(format!("{id}-{step}.rgba")),
                        &*buffer.slice(..).get_mapped_range().unwrap(),
                    )
                    .unwrap();
                    buffer.unmap();
                }
            }
            if inputs.is_some() {
                let status = std::process::Command::new("node")
                    .current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
                    .args(["--input-type=module", "-e", r#"
                        import assert from 'node:assert/strict';
                        import { readFileSync } from 'node:fs';
                        import { join } from 'node:path';
                        import { indicators } from './scripts/recipes/analysis.mjs';
                        import { RECIPES, VIEWPORT } from './scripts/recipes/config.mjs';
                        import { parityReference } from './scripts/recipes/parity.mjs';
                        const image = step => ({...VIEWPORT, data: readFileSync(join(process.argv[1], 'torche-' + step + '.rgba'))});
                        for (const [step, centre] of [[30, 37], [120, 14323]]) {
                            const {smokeArea} = indicators(image(step), image(0), 'torche', RECIPES.torche);
                            assert.ok(Math.abs(smokeArea - centre) <= parityReference({centre}, 'smokeArea').allowance, String(smokeArea));
                        }
                    "#]).arg(&out).status().unwrap();
                assert!(status.success());
            }
        }
    }
}

/// Sample the production WGSL reader at known positions, independently of
/// lighting, smoke visibility and the simulation field.
#[test]
#[ignore = "Metal sous verrou 47391, oracle du déplacement"]
fn bruit_deux_octaves_sur_metal() {
    use crate::pipeline::{buf, group, module, sampler};
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal_device();
    let r = recipe::native("bois").unwrap();
    let grid = r.grid(Tier::S);
    let mut core = Core::with_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        grid,
    )
    .unwrap();
    core.set_render_params(&serde_json::json!({"detailScale":1}))
        .unwrap();
    let render = &mut core.volumetric_mut().unwrap().render;
    let mut source = crate::pipeline::shader_sources(&render.grid)[2].clone();
    source.push_str(include_str!("../../shaders/detail_lattice.wgsl"));
    source.push_str(
        r#"
@group(0) @binding(19) var<storage,read_write> samples:array<vec4f>;
@compute @workgroup_size(1) fn sample_detail(@builtin(global_invocation_id) id:vec3u) {
    let k=f32(id.x);
    samples[id.x]=vec4f(detail_noise(vec3f(k*0.03125-0.5,k*0.125,k*0.0625)),1);
}"#,
    );
    let shader = module(&device, "C142c noise probe", source);
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: None,
        layout: None,
        module: &shader,
        entry_point: Some("sample_detail"),
        compilation_options: Default::default(),
        cache: None,
    });
    let buffer = |usage| {
        device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 64 * 16,
            usage,
            mapped_at_creation: false,
        })
    };
    let results = buffer(wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC);
    let staging = buffer(wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ);
    let view = wgpu::BindingResource::TextureView;
    let entries = [
        (0, buf(&render.uniform)),
        (2, sampler(&render.repeat)),
        (5, view(&render.ray_views[2])),
        (13, buf(&render.extra)),
        (17, view(&render.ray_views[6])),
        (18, view(&render.ray_views[7])),
        (19, buf(&results)),
    ];
    let bindings = group(&device, &pipeline.get_bind_group_layout(0), &entries);
    let bands = crate::cpu::detail_lattice::bands();
    for (variant, time) in [
        ("normal", 0.),
        ("octave-coupee", 0.),
        ("torche", 1691.),
        ("bois", 16182.),
        ("brasier", 16182.),
        ("treillis-decale", 0.),
    ] {
        let (scale, rise) = if time > 0. {
            let r = recipe::native(variant).unwrap();
            (
                r.render["detailScale"].as_f64().unwrap(),
                r.render["detailRise"].as_f64().unwrap(),
            )
        } else {
            (1., 0.)
        };
        render
            .set_render_params(
                &device,
                &serde_json::json!({"detailScale":scale,"detailRise":rise}),
            )
            .unwrap();
        render.detail_noise = if variant == "octave-coupee" {
            super::DetailNoise::OneLatticeOctave
        } else {
            super::DetailNoise::TwoLatticeOctaves
        };
        if variant == "treillis-decale" {
            for (bytes, view) in bands.iter().zip(&render.ray_views[6..]) {
                let mut shifted = bytes.clone();
                shifted.rotate_left(4);
                Field {
                    texture: view.texture().clone(),
                    view: view.clone(),
                }
                .upload(&queue, &shifted, 4);
            }
        }
        render.sync(&queue, time, 0, false);
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_compute_pass(&Default::default());
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &bindings, &[]);
            pass.dispatch_workgroups(64, 1, 1);
        }
        encoder.copy_buffer_to_buffer(&results, 0, &staging, 0, 64 * 16);
        queue.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        staging
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        rx.recv().unwrap().unwrap();
        let data = staging.slice(..).get_mapped_range().unwrap();
        let mut worst = 0f64;
        for (i, pixel) in bytemuck::cast_slice::<u8, f32>(&data)
            .as_chunks::<4>()
            .0
            .iter()
            .enumerate()
        {
            let k = i as f32;
            let position = [k * 0.03125 - 0.5, k * 0.125, k * 0.0625];
            // Periodic double-precision reference preserves the spatial offset before upload.
            let stable = |frequency: f64, offset: [f64; 3]| {
                std::array::from_fn(|axis| {
                    let translation = if axis == 1 { -time * rise * scale } else { 0. };
                    let phase = (translation * frequency + offset[axis]).rem_euclid(1.);
                    (f64::from(position[axis]) * scale * frequency + phase) as f32
                })
            };
            let low = crate::cpu::detail_lattice::sample(&bands, stable(1., [0.; 3]));
            let high = crate::cpu::detail_lattice::sample(&bands, stable(2.13, [0.37, 0.19, 0.73]));
            for c in 0..3 {
                worst = worst
                    .max((f64::from(pixel[c]) - (low[c] - 0.5 + 0.38 * (high[c] - 0.5))).abs());
            }
        }
        drop(data);
        staging.unmap();
        println!("{variant}: écart maximal {worst}");
        if time == 0. {
            assert_eq!(worst <= 1.38 / 255., variant == "normal");
        }
    }
}

#[test]
#[ignore = "Metal sous verrou 47391, octaves appliquées"]
fn gouverneur_octaves_appliquees() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal_device();
    let r = recipe::native("bois").unwrap();
    let grid = r.grid(Tier::S);
    let mut core = Core::with_native_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        grid,
    )
    .unwrap();
    core.volumetric_mut().unwrap().scene =
        Some(crate::scene::CoreScene::new(&device, &queue, "bois", core.render.size()).unwrap());
    core.bind_scene().unwrap();
    core.resize(128, 96).unwrap();
    for ceiling in ["detailed", "ultra"] {
        let _ = core.enable_quality_governor(ceiling).unwrap();
        let mut single = false;
        let mut fallback = false;
        for _ in 0..1800 {
            if let Some(decision) = core.govern(1000. / 30.).unwrap() {
                single |= decision.settings.detail_octaves == 1
                    && core.render.detail_noise == super::DetailNoise::OneLatticeOctave;
                if decision.profile.is_some() {
                    assert!(core.render.detail_noise != super::DetailNoise::TwoLatticeOctaves);
                    fallback = true;
                    break;
                }
            }
        }
        assert!(single && fallback);
        for _ in 0..2400 {
            core.govern(1000. / 60.).unwrap();
            if core.render.detail_noise == super::DetailNoise::TwoLatticeOctaves {
                break;
            }
        }
        assert!(core.render.detail_noise == super::DetailNoise::TwoLatticeOctaves);
    }
}

#[test]
#[ignore = "Metal sous verrou 47391, champ scalaire TSL de Torche C142f"]
fn reaction_torche_detaillee_au_premier_pas() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = metal_device();
    let mut recipe = recipe::native("torche").unwrap();
    recipe.select_native(&serde_json::Value::Null).unwrap();
    let grid = recipe.grid(Tier::L);
    let mut core = Core::with_native_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        grid,
    )
    .unwrap();
    core.volumetric_mut().unwrap().scene =
        Some(crate::scene::CoreScene::new(&device, &queue, "torche", [1280, 900]).unwrap());
    core.bind_scene().unwrap();
    let _ = core.set_render_profile("detailed").unwrap();
    core.reset();
    core.step();
    let copy = core.scalars.copy_to_buffer(&device, &queue, 8);
    let (tx, rx) = std::sync::mpsc::channel();
    copy.buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv().unwrap().unwrap();
    let actual = copy.unpad(&copy.buffer.slice(..).get_mapped_range().unwrap());
    let expected = fs::read(c142f_fields().join("tsl-torche-1-scalars")).unwrap();
    assert_eq!(actual.len(), expected.len());
    assert_eq!(
        actual
            .as_chunks::<2>()
            .0
            .iter()
            .zip(expected.as_chunks::<2>().0)
            .filter(|(a, b)| a != b)
            .count(),
        0
    );
}
