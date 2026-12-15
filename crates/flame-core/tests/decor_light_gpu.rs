//! Offscreen only. All copies/maps are explicit, after Core::frame has returned.
#![cfg(not(target_arch = "wasm32"))]
use flame_core::{
    context::{campaign_lock, request_device},
    field::Field,
    grid::Tier,
    recipe,
    render::decor_light::{DecorLightMode, reference_gain},
    scene::{CoreScene, PropMesh, StandardMaterial},
    sim::Core,
};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn root() -> PathBuf {
    std::env::var_os("FLAME_C138_OUTPUT").map_or_else(
        || PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C138"),
        PathBuf::from,
    )
}
fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    pollster::block_on(request_device(&adapter)).unwrap()
}
fn map(device: &wgpu::Device, buffer: wgpu::Buffer) -> Vec<u8> {
    let (send, recv) = std::sync::mpsc::channel();
    buffer.map_async(wgpu::MapMode::Read, .., move |r| send.send(r).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    recv.recv().unwrap().unwrap();
    let data = buffer.get_mapped_range(..).unwrap().to_vec();
    buffer.unmap();
    data
}
fn image(core: &Core) -> Vec<u8> {
    map(&core.device, core.copy_image())
}
fn dump(core: &Core, field: &Field, path: &Path) {
    let read = field.copy_to_buffer(&core.device, &core.queue, 8);
    // Keep the padded copy separate from the structural resources.
    let bytes = map(&core.device, read.buffer.clone());
    fs::write(path, read.unpad(&bytes)).unwrap();
}
fn native(device: &wgpu::Device, queue: &wgpu::Queue, id: &str, tier: Tier) -> Core {
    let recipe = recipe::native(id).unwrap();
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
#[test]
#[ignore = "explicit C136 witness and C125 live TSL exchange on Metal; needs c138-capture"]
fn campaign() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut core = native(&device, &queue, "bois", Tier::S);
    core.resize(320, 224).unwrap();
    core.set_render_params(&serde_json::json!({"fireGlow":0,"edgeFade":0,"sharpen":0}))
        .unwrap();
    core.reset();
    for _ in 0..30 {
        core.frame(None, true, true, None);
    }
    let before = image(&core);
    let fingerprint = before.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, &v| {
        (h ^ u64::from(v)).wrapping_mul(0x0100_0000_01b3)
    });
    assert_eq!(fingerprint, 0xf11f_af0a_1ad4_e647);
    if root().join("witness.rgba").is_file() {
        assert!(fs::read(root().join("witness.rgba")).unwrap() == before);
    }
    core.set_decor_light(DecorLightMode::Field).unwrap();
    core.frame(None, false, true, None);
    assert!(image(&core) != before);
    core.set_decor_light(DecorLightMode::Point).unwrap();
    core.frame(None, false, true, None);
    assert!(core.decor_light().is_none() && image(&core) == before);
    fs::write(root().join("off.rgba"), &before).unwrap();
    core.dispose();
    core.dispose();

    for id in ["bois", "piece", "brasier"] {
        let tsl = root().join("tsl").join(id);
        let out = root().join("native").join(id);
        fs::create_dir_all(&out).unwrap();
        let state: serde_json::Value =
            serde_json::from_slice(&fs::read(tsl.join("state.json")).unwrap()).unwrap();
        let recipe = state["recipe"].as_str().unwrap();
        let mut core = native(&device, &queue, recipe, Tier::M);
        assert_eq!(serde_json::to_value(&core.grid).unwrap(), state["grid"]);
        assert_eq!(f64::from(reference_gain(recipe)), state["gain"]);
        let props: Vec<PropMesh> = serde_json::from_value(state["props"].clone()).unwrap();
        core.set_props(&props).unwrap();
        core.set_obstacle_mask(&fs::read(tsl.join("solidMask.bin")).unwrap())
            .unwrap();
        core.resize(1280, 900).unwrap();
        core.set_pressure_cycles(1).unwrap();
        core.set_camera_pose(serde_json::from_value(state["pose"].clone()).unwrap())
            .unwrap();
        core.set_framing_offset(0.);
        core.set_render_params(&serde_json::json!({"raySteps":96,"renderScale":0.5}))
            .unwrap();
        for params in [
            serde_json::to_value(core.render.params()).unwrap(),
            serde_json::to_value(core.render.native_look()).unwrap(),
        ] {
            for (key, value) in params.as_object().unwrap() {
                let observed = &state["params"][key];
                if let Some(list) = value.as_array() {
                    assert_eq!(list.len(), observed.as_array().unwrap().len());
                    for (a, b) in list.iter().zip(observed.as_array().unwrap()) {
                        assert_eq!(a.as_f64(), b.as_f64(), "{id}.{key}");
                    }
                } else {
                    assert_eq!(value.as_f64(), observed.as_f64(), "{id}.{key}");
                }
            }
        }
        core.reset();
        for step in 0..120 {
            core.frame(None, true, false, None);
            if step % 8 == 7 {
                device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            }
        }
        for (name, mode) in [
            ("point", DecorLightMode::Point),
            ("field", DecorLightMode::Field),
        ] {
            core.set_decor_light(mode).unwrap();
            for _ in 0..12 {
                core.frame(None, false, false, None);
            }
            fs::write(out.join(format!("{name}.rgba")), image(&core)).unwrap();
        }
        // Separate kernel test: replace the native scalar input by the actual TSL snapshot.
        let scalars = fs::read(tsl.join("scalars.bin")).unwrap();
        assert_eq!(scalars.len(), core.grid.cell_count * 8);
        core.scalars.upload(&queue, &scalars, 8);
        core.frame(None, false, true, None);
        let field = core.decor_light().unwrap();
        for (name, f) in [
            ("emission", &field.emission),
            ("clusterPower", &field.power),
            ("clusterCentre", &field.centres),
            ("lightList", &field.list),
            ("irradiance", &field.irradiance),
            ("direction", &field.direction),
        ] {
            dump(&core, f, &out.join(format!("{name}.bin")));
        }
        core.dispose();
        println!("{id}: 120 steps, two images, six field exports");
    }
}

// A segment through a grid edge has two simultaneously reachable faces.
// Repeated additions of face times can order them differently in f32 and f64.
fn touches_edge(start: [f64; 3], end: [f64; 3]) -> bool {
    let mut crossings = Vec::new();
    for axis in 0..3 {
        let delta = end[axis] - start[axis];
        if delta.abs() < 1e-6 {
            continue;
        }
        for face in 0..=8 {
            let time = (f64::from(face) - start[axis]) / delta;
            if time > 0. && time < 1. {
                crossings.push((axis, time));
            }
        }
    }
    crossings.iter().any(|&(axis, time)| {
        crossings
            .iter()
            .any(|&(other, t)| axis != other && (time - t).abs() < 1e-6)
    })
}

/// Test the very same visibility() as the renderer, exposing its direct fraction
/// before the intentional 20% bounce. Inputs cover the thin-wall cases of C125.
#[test]
#[ignore = "explicit Metal thin-wall campaign"]
fn walls() {
    use flame_core::{cpu::decor_light::visibility, render::decor_light::SHADER};
    use wgpu::util::DeviceExt;
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let code = format!(
        "{SHADER}\n{}",
        r#"
struct Segment {start_cell:vec4u, end_pos:vec4f}
@group(0) @binding(12) var<storage,read> segments:array<Segment>;
@group(0) @binding(13) var<storage,read_write> result:array<f32>;
@compute @workgroup_size(64) fn probe(@builtin(global_invocation_id) id:vec3u) {
    if id.x<arrayLength(&result){result[id.x]=visibility(segments[id.x].start_cell.xyz,segments[id.x].end_pos.xyz);}
}"#
    );
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("C138 wall probe"),
        source: wgpu::ShaderSource::Wgsl(code.into()),
    });
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("wall probe"),
        layout: None,
        module: &module,
        entry_point: Some("probe"),
        compilation_options: Default::default(),
        cache: None,
    });
    let buffer = |label: &str, bytes: &[u8], usage| {
        device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(label),
            contents: bytes,
            usage,
        })
    };
    let domain = buffer(
        "domain",
        bytemuck::cast_slice(&[0u32, 0, 0, 1f32.to_bits(), 4, 1f32.to_bits(), 0, 0]),
        wgpu::BufferUsages::UNIFORM,
    );
    let cover = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("mean wall cover"),
        size: wgpu::Extent3d {
            width: 8,
            height: 8,
            depth_or_array_layers: 4,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D3,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let view = cover.create_view(&Default::default());
    let mut report = vec![];
    for (name, thickness) in [("axis", 1), ("diagonal", 1), ("diagonal", 2)] {
        let mut worst = 0f64;
        let mut pairs = 0;
        let mut maximum_error = 0f64;
        let mut edge_ties = 0;
        for offset in -3i32..=3 {
            let mut cells = vec![0f64; 8 * 8 * 4];
            for z in 0..16 {
                for y in 0..32 {
                    for x in 0..32 {
                        let solid = if name == "axis" {
                            x as i32 == 16 + offset
                        } else {
                            (0..thickness).contains(&(x as i32 - y as i32 - offset))
                        };
                        if solid {
                            cells[x / 4 + 8 * (y / 4 + 8 * (z / 4))] += 1. / 64.;
                        }
                    }
                }
            }
            let raw: Vec<u16> = cells
                .iter()
                .flat_map(|&v| [0, 0, 0, half::f16::from_f64(v).to_bits()])
                .collect();
            queue.write_texture(
                cover.as_image_copy(),
                bytemuck::cast_slice(&raw),
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(64),
                    rows_per_image: Some(8),
                },
                cover.size(),
            );
            let mut rays = vec![];
            let mut expected = vec![];
            let mut grazing = vec![];
            for ay in 0..8 {
                for ax in 0..8 {
                    for by in 0..8 {
                        for bx in 0..8 {
                            let side = |x: i32, y: i32| {
                                if name == "axis" {
                                    x * 4 + 2 - 16 - offset
                                } else {
                                    (x - y) * 4 - offset
                                }
                            };
                            let a = side(ax, ay);
                            let b = side(bx, by);
                            if !(a > thickness + 5 && b < -6 || b > thickness + 5 && a < -6) {
                                continue;
                            }
                            for (ox, oy) in [(0.5f32, 0.5f32), (0.1, 0.9), (0.9, 0.1), (0.3, 0.6)] {
                                let end = [bx as f32 + ox, by as f32 + oy, 1. + ox];
                                let from = [f64::from(ax) + 0.5, f64::from(ay) + 0.5, 1.5];
                                rays.extend([
                                    ax as u32,
                                    ay as u32,
                                    1,
                                    0,
                                    end[0].to_bits(),
                                    end[1].to_bits(),
                                    end[2].to_bits(),
                                    0,
                                ]);
                                grazing.push(touches_edge(from, end.map(f64::from)));
                                expected.push(visibility(
                                    |p| cells[p[0] + 8 * (p[1] + 8 * p[2])],
                                    from,
                                    end.map(f64::from),
                                    [8, 8, 4],
                                    4,
                                ));
                            }
                        }
                    }
                }
            }
            let input = buffer(
                "C125 rays",
                bytemuck::cast_slice(&rays),
                wgpu::BufferUsages::STORAGE,
            );
            let size = expected.len() as u64 * 4;
            let make = |usage| {
                device.create_buffer(&wgpu::BufferDescriptor {
                    label: None,
                    size,
                    usage,
                    mapped_at_creation: false,
                })
            };
            let out = make(wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC);
            let read = make(wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST);
            let g = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: domain.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 8,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 12,
                        resource: input.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 13,
                        resource: out.as_entire_binding(),
                    },
                ],
            });
            let mut enc = device.create_command_encoder(&Default::default());
            {
                let mut pass = enc.begin_compute_pass(&Default::default());
                pass.set_pipeline(&pipeline);
                pass.set_bind_group(0, &g, &[]);
                pass.dispatch_workgroups((expected.len() as u32).div_ceil(64), 1, 1);
            }
            enc.copy_buffer_to_buffer(&out, 0, &read, 0, Some(size));
            queue.submit([enc.finish()]);
            let bytes = map(&device, read);
            for ((chunk, reference), tie) in
                bytes.as_chunks::<4>().0.iter().zip(expected).zip(grazing)
            {
                let gpu = f64::from(f32::from_ne_bytes(*chunk));
                assert!(gpu.is_finite());
                worst = worst.max(gpu);
                let error = (gpu - reference).abs();
                if error > 1e-6 {
                    assert!(tie, "ordinary segment differs: {gpu} vs {reference}");
                    edge_ties += 1;
                }
                maximum_error = maximum_error.max(error);
                pairs += 1;
            }
        }
        let bound = if name == "diagonal" && thickness == 1 {
            0.25
        } else {
            0.
        };
        assert!(
            pairs > 1000 && worst <= bound,
            "{name} {thickness}: {worst}, CPU error {maximum_error}"
        );
        report.push(serde_json::json!({"wall":name,"thickness":thickness,"pairs":pairs,"maxTransmission":worst,"maxCpuError":maximum_error,"edgeTies":edge_ties}));
    }
    fs::create_dir_all(root()).unwrap();
    fs::write(
        root().join("walls.json"),
        serde_json::to_string_pretty(&report).unwrap(),
    )
    .unwrap();
}

/// C137 × C138 integration: embers off/on × point/field, then resize and recipe change.
#[test]
#[ignore = "explicit Metal integration of embers and decor light"]
fn embers_and_decor_light() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    let mut images = vec![];
    for embers in [false, true] {
        let recipe = recipe::native("bois").unwrap();
        let grid = recipe.grid(Tier::S);
        let format = wgpu::TextureFormat::Rgba8Unorm;
        let (d, q) = (device.clone(), queue.clone());
        let mut core = if embers {
            Core::with_native_grid(d, q, format, recipe, grid).unwrap()
        } else {
            Core::with_grid(d, q, format, recipe, grid).unwrap()
        };
        core.volumetric_mut().unwrap().scene =
            Some(CoreScene::new(&device, &queue, "bois", core.render.size()).unwrap());
        core.bind_scene().unwrap();
        core.resize(320, 224).unwrap();
        core.reset();
        for _ in 0..60 {
            core.frame(None, true, true, None);
        }
        let point = image(&core);
        core.set_decor_light(DecorLightMode::Field).unwrap();
        core.frame(None, false, true, None);
        let field = image(&core);
        assert!(
            field != point,
            "embers={embers}: field light changes nothing"
        );
        // field → point → field returns the same image on the same frozen state.
        core.set_decor_light(DecorLightMode::Point).unwrap();
        core.frame(None, false, true, None);
        assert!(
            image(&core) == point,
            "embers={embers}: point mode not restored"
        );
        core.set_decor_light(DecorLightMode::Field).unwrap();
        core.frame(None, false, true, None);
        assert!(
            image(&core) == field,
            "embers={embers}: field mode not restored"
        );
        images.push((point, field));
        // Resize keeps the field and renders the new size.
        core.resize(256, 192).unwrap();
        core.frame(None, true, true, None);
        assert!(core.decor_light().is_some());
        assert_eq!(image(&core).len(), 256 * 192 * 4);
        // A recipe change keeps the field mode, embers and native selection.
        core.reconfigure("brasier", Tier::S).unwrap();
        assert!(
            core.decor_light().is_some(),
            "embers={embers}: field lost on reconfigure"
        );
        assert_eq!(core.recipe_id(), "brasier");
        for _ in 0..10 {
            core.frame(None, true, true, None);
        }
        assert!(image(&core).iter().any(|&v| v != 0));
        core.reconfigure("bois", Tier::S).unwrap();
        assert!(core.decor_light().is_some());
        core.dispose();
        core.dispose();
    }
    // Embers are composed in both light modes.
    assert!(images[0].0 != images[1].0, "embers invisible in point mode");
    assert!(images[0].1 != images[1].1, "embers invisible in field mode");
}

/// C141a × C138: replacing the props then rebinding the scene keeps the field
/// pipelines consistent with the cabin group (light at group 3).
#[test]
#[ignore = "explicit Metal cabin rebind in field mode under 47391"]
fn cabin_field_rebind() {
    let _lock = campaign_lock().unwrap();
    let (device, queue) = device();
    // The cabin only exists on the native host path (with_native_grid).
    let recipe = recipe::native("cabane").unwrap();
    let grid = recipe.grid(Tier::S);
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let mut core =
        Core::with_native_grid(device.clone(), queue.clone(), format, recipe, grid).unwrap();
    core.volumetric_mut().unwrap().scene =
        Some(CoreScene::new(&device, &queue, "cabane", core.render.size()).unwrap());
    core.bind_scene().unwrap();
    core.set_decor_light(DecorLightMode::Field).unwrap();
    core.resize(320, 224).unwrap();
    core.reset();
    for _ in 0..10 {
        core.frame(None, true, true, None);
    }
    let lit = image(&core);
    // set_props drops the cabin binding; bind_scene installs it again. At least
    // one mesh must be drawn, or no bind group is ever validated.
    let pane = PropMesh {
        name: "floor".into(),
        positions: vec![[-2., 0., -2.], [2., 0., -2.], [2., 0., 2.], [-2., 0., 2.]],
        normals: vec![[0., 1., 0.]; 4],
        colors: vec![],
        indices: vec![0, 2, 1, 0, 3, 2],
        world: [
            [1., 0., 0., 0.],
            [0., 1., 0., 0.],
            [0., 0., 1., 0.],
            [0., 0., 0., 1.],
        ],
        material: StandardMaterial {
            color: [0.6; 3],
            roughness: 1.,
            metalness: 0.,
            emissive: [0.; 3],
            double_sided: true,
        },
    };
    core.set_props(std::slice::from_ref(&pane)).unwrap();
    core.frame(None, false, true, None);
    core.bind_scene().unwrap();
    core.frame(None, false, true, None);
    let rebound = image(&core);
    // bind_scene is idempotent on an already bound cabin.
    core.bind_scene().unwrap();
    core.frame(None, false, true, None);
    assert!(
        image(&core) == rebound,
        "second bind_scene changed the image"
    );
    assert!(core.decor_light().is_some());
    assert!(rebound.iter().any(|&v| v != 0) && lit.iter().any(|&v| v != 0));
    core.dispose();
    core.dispose();
}
