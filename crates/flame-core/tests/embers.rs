//! Explicit Metal acquisitions on the shared campaign lock. No native window.
use flame_core::{
    context::{campaign_lock, request_device},
    grid::Tier,
    recipe,
    scene::CoreScene,
    sim::Core,
};
use serde_json::json;
use std::{fs, path::PathBuf};

fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    pollster::block_on(request_device(&adapter)).unwrap()
}
fn core(device: &wgpu::Device, q: &wgpu::Queue, tier: Tier) -> Core {
    let r = recipe::native("bois").unwrap();
    let grid = r.grid(tier);
    Core::with_native_grid(
        device.clone(),
        q.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        grid,
    )
    .unwrap()
}
fn map(d: &wgpu::Device, b: &wgpu::Buffer) -> Vec<u8> {
    let (tx, rx) = std::sync::mpsc::channel();
    b.map_async(wgpu::MapMode::Read, .., move |r| tx.send(r).unwrap());
    d.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv().unwrap().unwrap();
    let bytes = b.get_mapped_range(..).unwrap().to_vec();
    b.unmap();
    bytes
}
fn directory() -> PathBuf {
    std::env::var_os("FLAME_C137_OUTPUT").map_or_else(
        || PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C137"),
        PathBuf::from,
    )
}
fn save(name: &str, v: serde_json::Value) {
    fs::write(
        directory().join(name),
        serde_json::to_string_pretty(&v).unwrap(),
    )
    .unwrap();
}

#[test]
#[ignore = "Bois C37, deux bras appariés, verrou GPU partagé"]
fn bois() {
    let _lock = campaign_lock().unwrap();
    let (d, q) = device();
    let observed: serde_json::Value = serde_json::from_slice(
        &fs::read(directory().join("tsl/1-bois/c136-observed.json")).unwrap(),
    )
    .unwrap();
    for (seconds, manifest) in [(2, "native.json"), (8, "native-8.json")] {
        save(
            manifest,
            json!(capture_bois(&d, &q, &observed["pose"], seconds)),
        );
    }
}

fn capture_bois(
    d: &wgpu::Device,
    q: &wgpu::Queue,
    pose: &serde_json::Value,
    seconds: u32,
) -> Vec<serde_json::Value> {
    let mut arms = vec![];
    for rate in [0., 36.] {
        let mut core = core(d, q, Tier::M);
        core.set_ember_rate(rate).unwrap();
        core.volumetric_mut().unwrap().scene =
            Some(CoreScene::new(d, q, "bois", core.render.size()).unwrap());
        core.bind_scene().unwrap();
        core.set_camera_pose(serde_json::from_value(pose.clone()).unwrap())
            .unwrap();
        core.set_framing_offset(0.);
        core.set_render_params(&json!({"raySteps":96,"renderScale":0.5}))
            .unwrap();
        core.set_pressure_cycles(1).unwrap();
        core.reset();
        core.frame(None, false, false, None);
        let background = map(d, &core.copy_image());
        for i in 0..seconds * 60 {
            core.frame(None, true, false, None);
            if i % 8 == 7 {
                d.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            }
        }
        let name = if rate == 0. { "off" } else { "on" };
        let pixels = map(d, &core.copy_image());
        let captured_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64;
        let base = directory().join(format!("bois-{name}-0.rgba"));
        if seconds == 2 {
            fs::write(base, background).unwrap();
        } else {
            assert!(
                background == fs::read(base).unwrap(),
                "fond Bois à {seconds} s"
            );
        }
        fs::write(
            directory().join(format!("bois-{name}-{seconds}.rgba")),
            pixels,
        )
        .unwrap();
        arms.push(json!({"rate":rate,"capacity":core.render.ember_capacity(),"dispatches":core.dispatches_per_step(),
            "steps":core.step_count,"capturedUnixMs":captured_ms,"camera":core.get_camera_pose(),"grid":core.grid,"size":core.render.size(),
            "params":core.render.params(),"look":core.render.native_look()}));
        if rate > 0. {
            core.frame(None, false, true, None);
            let live = map(d, &core.copy_image());
            let dead =
                vec![[0f32, 0., 0., -1., 0., 0., 0., 0.]; core.render.ember_capacity() as usize];
            q.write_buffer(
                core.render.ember_state().unwrap(),
                0,
                bytemuck::cast_slice(&dead),
            );
            core.frame(None, false, true, None);
            let cleared = map(d, &core.copy_image());
            let changed = live
                .as_chunks::<4>()
                .0
                .iter()
                .zip(cleared.as_chunks::<4>().0)
                .filter(|(a, b)| a != b)
                .count();
            assert!(changed > 0);
            arms.last_mut().unwrap()["heldParticlePixels"] = json!(changed);
        }
        core.dispose();
        core.dispose();
    }
    arms
}

#[test]
#[ignore = "Depth32Float et alpha du véritable export natif aux deux résolutions"]
fn depth_and_export() {
    let _lock = campaign_lock().unwrap();
    let (d, q) = device();
    let mut core = core(&d, &q, Tier::S);
    core.resize(320, 224).unwrap();
    core.reset();
    core.set_framing_offset(0.12);
    let camera = core.render.camera().clone();
    let forward = camera.basis()[0];
    let position = camera.pose.target;
    let eye = camera.pose.position;
    let z: f64 = (0..3).map(|i| (position[i] - eye[i]) * forward[i]).sum();
    let mut results = vec![];
    for side in [256, 512] {
        for (label, offset, live) in [
            ("front", 0.15, true),
            ("behind", -0.15, true),
            ("removed", 1., true),
            ("empty", 1., false),
        ] {
            core.reset();
            let texture = d.create_texture(&wgpu::TextureDescriptor {
                label: Some("opaque plane"),
                size: wgpu::Extent3d {
                    width: side,
                    height: side,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Depth32Float,
                usage: wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            });
            let view = texture.create_view(&Default::default());
            let mut encoder = d.create_command_encoder(&Default::default());
            let plane = camera.far * (1. - camera.near / (z + offset)) / (camera.far - camera.near);
            {
                let _p = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("controlled opaque depth"),
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: &view,
                        depth_ops: Some(wgpu::Operations {
                            load: wgpu::LoadOp::Clear(plane as f32),
                            store: wgpu::StoreOp::Store,
                        }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
            }
            q.submit([encoder.finish()]);
            core.volumetric_mut()
                .unwrap()
                .render
                .set_scene_depth(
                    &d,
                    if label == "removed" {
                        None
                    } else {
                        Some(&view)
                    },
                )
                .unwrap();
            if live {
                let [x, y, z] = position.map(|v| v as f32);
                q.write_buffer(
                    core.render.ember_state().unwrap(),
                    7 * 32,
                    bytemuck::cast_slice(&[x, y, z, 0.2, 0., 0., 0., 1700.]),
                );
            }
            let copy = core.export_visual_rgba(side).unwrap();
            let bytes = copy.unpad(&map(&d, &copy.buffer));
            let max_alpha = bytes.as_chunks::<4>().0.iter().map(|p| p[3]).max().unwrap();
            let lit = bytes.as_chunks::<4>().0.iter().filter(|p| p[3] > 0).count();
            if live && label != "behind" {
                assert!(lit > 0, "{label}/{side}");
                for (i, pixel) in bytes
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .enumerate()
                    .filter(|(_, p)| p[3] == max_alpha)
                {
                    let centre = side / 2;
                    assert!(
                        (i as u32 % side).abs_diff(centre) < 2
                            && (i as u32 / side).abs_diff(centre) < 2,
                        "export framing {i} {pixel:?}"
                    );
                }
            } else {
                assert!(bytes.iter().all(|v| *v == 0), "{label}/{side}");
            }
            results.push(json!({"side":side,"case":label,"pixels":lit,"maxAlpha":max_alpha}));
            assert_eq!(core.render.size(), [320, 224]);
            assert_eq!(core.render.camera().framing_offset, 0.12);
            assert_eq!(core.step_count, 0);
        }
    }
    save("export.json", json!(results));
}

use flame_core::{
    cpu::embers::{self as model, Ember, Fields},
    grid::Grid,
    render::camera::V3,
    render_cpu::sample,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Vector {
    name: String,
    slot: u32,
    step: u32,
    start: u32,
    count: u32,
    spawn: bool,
    reaction: f64,
    input: Ember,
    output: Ember,
    radiance: f64,
}
#[derive(Deserialize)]
struct Smoke {
    position: V3,
    t: f64,
}
#[derive(Deserialize)]
struct CabinSlot {
    birth: Ember,
    next: Ember,
    radiance: f64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Vectors {
    cabin_slots: Vec<CabinSlot>,
    cabin_capacity: u32,
    height: f64,
    capacity: u32,
    rate: f64,
    cases: Vec<Vector>,
    smoke: Vec<Smoke>,
}
fn vectors() -> Vectors {
    let result = std::process::Command::new("node")
        .current_dir(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .arg("scripts/refonte/c137-oracle.mjs")
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    serde_json::from_slice(&result.stdout).unwrap()
}
struct TestFields {
    noise: Vec<[f64; 4]>,
    reaction: f64,
}
impl Fields for TestFields {
    fn wood_emission(&self, _: [u32; 3]) -> f64 {
        1.
    }
    fn velocity(&self, _: V3) -> V3 {
        [1., 2., -1.]
    }
    fn scalars(&self, _: V3) -> [f64; 4] {
        [0., 1., 0., self.reaction]
    }
    fn solid(&self, p: V3) -> f64 {
        f64::from(p[0] > 0.)
    }
    fn noise(&self, uv: V3) -> V3 {
        let n = sample(&self.noise, [64; 3], uv, true);
        std::array::from_fn(|i| n[i] - 0.5)
    }
}
fn pack(e: Ember) -> [f64; 8] {
    let [x, y, z] = e.position;
    let [a, b, c] = e.velocity;
    [x, y, z, e.age, a, b, c, e.temperature]
}
#[test]
fn live_ts_and_rust() {
    let v = vectors();
    let grid = Grid::with_dims(Tier::S, v.height, [16; 3]).unwrap();
    let brushes = model::sources(&recipe::get("bois").unwrap().brushes);
    let mut fields = TestFields {
        noise: flame_core::cpu::noise_volume()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|rgba| std::array::from_fn(|i| f64::from(rgba[i]) / 255.))
            .collect(),
        reaction: 0.,
    };
    assert_eq!(v.rate, model::BOIS_RATE);
    assert_eq!(v.capacity, model::capacity(v.rate).unwrap());
    assert_eq!(model::capacity(0.).unwrap(), 0);
    for rate in [-1., 1001., f64::NAN, f64::INFINITY] {
        assert!(model::capacity(rate).is_err());
    }
    for c in v.cases {
        fields.reaction = c.reaction;
        assert_eq!(
            model::window(c.step, v.rate, v.capacity),
            [c.start, c.count]
        );
        let actual = if c.spawn {
            model::birth(c.slot, c.step, &brushes, &grid, &fields)
        } else {
            model::step(c.input, c.slot, &grid, &fields)
        };
        for (x, y) in pack(actual).iter().zip(pack(c.output)) {
            assert!((x - y).abs() < 2e-8, "{}: {x} vs {y}", c.name);
        }
        assert!((model::radiance(actual, c.slot) - c.radiance).abs() < 1e-8);
    }
    let cabin = recipe::native("cabane").unwrap();
    let sources = model::sources(&cabin.brushes);
    let wood = model::WoodBox {
        offset: [2, 3, 4],
        dims: [4, 5, 6],
    };
    fields.reaction = 3.;
    assert_eq!(
        model::profile_capacity(420., model::CABANE).unwrap(),
        v.cabin_capacity
    );
    for (slot, reference) in v.cabin_slots.into_iter().enumerate() {
        let slot = slot as u32;
        let birth =
            model::profile_birth(slot, 3, &sources, &grid, &fields, model::CABANE, Some(wood));
        let next = model::profile_step(birth, slot, &grid, &fields, model::CABANE);
        for (result, expected) in [(birth, reference.birth), (next, reference.next)] {
            for (x, y) in pack(result).iter().zip(pack(expected)) {
                assert!((x - y).abs() < 2e-8, "Cabane slot {slot}: {x} vs {y}");
            }
        }
        assert!(
            (model::profile_radiance(next, slot, model::CABANE) - reference.radiance).abs() < 1e-8
        );
    }
    for s in v.smoke {
        let t = model::transmission(
            [-0.2, 0.5, -2.],
            s.position,
            &grid,
            |p| if p[2] > 0. && p[2] < 0.6 { 1. } else { 0. },
            3.,
        );
        assert!((t - s.t).abs() < 1e-12);
    }
}
#[test]
fn step_layout() {
    let m = naga::front::wgsl::parse_str(flame_core::render::embers::SHADER).unwrap();
    let info = naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    )
    .validate(&m)
    .unwrap();
    let index = m
        .entry_points
        .iter()
        .position(|e| e.name == "ember_step")
        .unwrap();
    let used = info.get_entry_point(index);
    let mut bindings = vec![];
    let mut storage_buffers = 0;
    let mut storage_textures = 0;
    for (h, v) in m
        .global_variables
        .iter()
        .filter(|(h, _)| !used[*h].is_empty())
    {
        bindings.push(v.binding.as_ref().unwrap().binding);
        if matches!(v.space, naga::AddressSpace::Storage { .. }) {
            storage_buffers += 1;
        }
        if matches!(
            m.types[m.global_variables[h].ty].inner,
            naga::TypeInner::Image {
                class: naga::ImageClass::Storage { .. },
                ..
            }
        ) {
            storage_textures += 1;
        }
    }
    assert_eq!(bindings, (0..=8).collect::<Vec<_>>());
    assert_eq!((storage_buffers, storage_textures), (1, 0));
}

#[test]
#[ignore = "Vrais slots Metal contre les vecteurs C77 vivants, verrou GPU partagé"]
fn metal_vectors() {
    let _lock = campaign_lock().unwrap();
    let (d, q) = device();
    let v = vectors();
    let mut r = recipe::native("bois").unwrap();
    r.solids.clear();
    let grid = Grid::with_dims(Tier::S, v.height, [16; 3]).unwrap();
    let mut core = Core::with_native_grid(
        d.clone(),
        q.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        grid.clone(),
    )
    .unwrap();
    core.set_obstacle_mask(
        &(0..grid.cell_count)
            .map(|i| if i % 16 >= 8 { 255 } else { 0 })
            .collect::<Vec<_>>(),
    )
    .unwrap();
    let repeat_half =
        |rgba: [f32; 4]| vec![rgba.map(|v| half::f16::from_f32(v).to_bits()); grid.cell_count];
    core.velocity
        .upload(&q, bytemuck::cast_slice(&repeat_half([1., 2., -1., 0.])), 8);
    let mut worst = [0f64; 8];
    let staging = d.create_buffer(&wgpu::BufferDescriptor {
        label: Some("one slot after compute"),
        size: 32,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    for c in &v.cases {
        core.upload_scalars(bytemuck::cast_slice(&repeat_half([
            0.,
            1.,
            0.,
            c.reaction as f32,
        ])))
        .unwrap();
        let state = core.render.ember_state().unwrap();
        let at = u64::from(c.slot) * 32;
        q.write_buffer(
            state,
            at,
            bytemuck::cast_slice(&pack(c.input).map(|n| n as f32)),
        );
        let mut encoder = d.create_command_encoder(&Default::default());
        core.render.step_embers(&q, &mut encoder, c.step);
        encoder.copy_buffer_to_buffer(state, at, &staging, 0, 32);
        q.submit([encoder.finish()]);
        let bytes = map(&d, &staging);
        let got: Vec<_> = bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|b| f64::from(f32::from_le_bytes(*b)))
            .collect();
        let expected = pack(c.output);
        assert_eq!(got[3] >= 0., expected[3] >= 0., "{}", c.name);
        for i in 0..8 {
            let error = (expected[i] - got[i]).abs();
            let limit = match i {
                0..=2 => 0.0001,
                3 => 0.000001,
                4..=6 => 0.003,
                _ => 0.05,
            };
            assert!(
                error <= limit,
                "{}[{i}]: {} vs {}, error {error}, limit {limit}",
                c.name,
                got[i],
                expected[i]
            );
            worst[i] = worst[i].max(error);
        }
    }
    save(
        "vectors.json",
        json!({"cases":v.cases.iter().map(|c|&c.name).collect::<Vec<_>>(),"maxErrors":worst}),
    );
    core.set_ember_rate(0.).unwrap();
    assert!(core.render.ember_state().is_none());
    assert_eq!(core.dispatches_per_step(), grid.dispatches_per_step());
    assert!(core.set_ember_rate(f64::NAN).is_err());
    core.dispose();
    core.dispose();
}

#[test]
#[ignore = "Radiance avant halo sur GPU Metal, avec et sans suie"]
fn smoke_and_streak() {
    let _lock = campaign_lock().unwrap();
    let (d, q) = device();
    let mut core = core(&d, &q, Tier::S);
    core.resize(320, 224).unwrap();
    core.set_framing_offset(0.12);
    core.reset();
    let e = Ember {
        position: core.get_camera_pose().target,
        age: 0.23,
        temperature: 1700.,
        velocity: [1.4, 0.2, 0.3],
    };
    let mut results = vec![];
    for soot in [0., 0.4] {
        core.upload_scalars(bytemuck::cast_slice(&vec![
            [
                0,
                0,
                half::f16::from_f64(soot).to_bits(),
                0
            ];
            core.grid.cell_count
        ]))
        .unwrap();
        let mut frames = vec![];
        for state in [model::DEAD, e] {
            q.write_buffer(
                core.render.ember_state().unwrap(),
                7 * 32,
                bytemuck::cast_slice(&pack(state).map(|x| x as f32)),
            );
            core.frame(None, false, true, None);
            let copy = core.render.hdr_before_halo().copy_to_buffer(&d, &q, 8);
            let bytes = copy.unpad(&map(&d, &copy.buffer));
            frames.push(
                bytes
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|b| half::f16::from_bits(u16::from_le_bytes(*b)).to_f64())
                    .collect::<Vec<_>>(),
            );
        }
        let camera = core.render.camera();
        let t = model::transmission(
            camera.pose.position,
            e.position,
            &core.grid,
            |_| soot,
            core.render.params().soot_extinction,
        );
        let mut worst = 0f64;
        let mut sum = 0.;
        for (i, (live, base)) in frames[1]
            .as_chunks::<4>()
            .0
            .iter()
            .zip(frames[0].as_chunks::<4>().0)
            .enumerate()
        {
            let actual = [live[0] - base[0], live[1] - base[1], live[2] - base[2]];
            let pixel = [i as u32 % 320, i as u32 / 320];
            let expected = model::streak_radiance(e, 7, camera, [320, 224], pixel, camera.far, t);
            assert_eq!(live[3], base[3], "coverage {pixel:?}");
            for (x, y) in actual.into_iter().zip(expected) {
                let error = (x - y).abs();
                assert!(error < 0.005 + 0.02 * y, "{pixel:?}: {x} GPU vs {y} CPU");
                sum += x;
                worst = worst.max(error);
            }
        }
        assert!(sum > 0.);
        results.push(json!({"soot":soot,"sum":sum,"transmission":t,"maxAbsoluteError":worst}));
    }
    assert!(results[1]["sum"].as_f64().unwrap() < results[0]["sum"].as_f64().unwrap());
    save("smoke-streak.json", json!(results));
}

#[test]
#[ignore = "Le premier plan masque les particules seules dans un export de gaz vivant"]
fn export_volume_and_lifecycle() {
    let _lock = campaign_lock().unwrap();
    let (d, q) = device();
    let mut core = core(&d, &q, Tier::S);
    core.resize(256, 256).unwrap();
    for _ in 0..30 {
        core.step();
    }
    // Hold the populated fluid and clear only the particle slots.
    let dead = vec![[0f32, 0., 0., -1., 0., 0., 0., 0.]; 128];
    q.write_buffer(
        core.render.ember_state().unwrap(),
        0,
        bytemuck::cast_slice(&dead),
    );
    let export = |core: &mut Core| {
        let copy = core.export_visual_rgba(256).unwrap();
        copy.unpad(&map(&d, &copy.buffer))
    };
    let clear = export(&mut core);
    assert!(clear.as_chunks::<4>().0.iter().any(|p| p[3] > 0));
    // A freshly zero-initialized WebGPU depth texture is an opaque near plane.
    let plane = d.create_texture(&wgpu::TextureDescriptor {
        label: Some("near plane"),
        size: wgpu::Extent3d {
            width: 256,
            height: 256,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth32Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    core.volumetric_mut()
        .unwrap()
        .render
        .set_scene_depth(&d, Some(&plane.create_view(&Default::default())))
        .unwrap();
    assert!(clear == export(&mut core));
    assert_eq!(core.step_count, 30);
    core.reconfigure("bougie", Tier::S).unwrap();
    assert!(core.render.ember_state().is_none());
    assert_eq!(core.dispatches_per_step(), core.grid.dispatches_per_step());
    core.reconfigure("bois", Tier::S).unwrap();
    assert_eq!(core.render.ember_capacity(), 128);
    core.dispose();
    core.dispose();
    assert!(core.set_ember_rate(36.).is_err());
}
