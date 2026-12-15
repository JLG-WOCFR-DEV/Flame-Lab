use super::*;
use crate::{
    context, cpu::decor_light::emission_with_chroma, grid::Grid, recipe, render::FlameRenderParams,
    sim::Core,
};
use half::f16;

type Voxel = [f64; 4];

// Scalar oracle in double precision. Inputs are fine-grid heat, soot and coverage.
fn inject(cells: &[[f64; 3]], width: f64, params: &FlameRenderParams) -> Voxel {
    static LUT: std::sync::LazyLock<Vec<Voxel>> = std::sync::LazyLock::new(|| {
        crate::cpu::blackbody_lut()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| std::array::from_fn(|c| f64::from(p[c])))
            .collect()
    });
    let [r, g, b, coverage] = emission_with_chroma(cells, width, params, |u| {
        let [r, g, b, _] = crate::render_cpu::sample(&LUT, [256, 1, 1], [u, 0.5, 0.5], false);
        [r, g, b]
    });
    let tau = width * params.soot_extinction * cells.iter().map(|s| s[1].max(0.)).sum::<f64>()
        / cells.len() as f64;
    let open = 1. - (coverage * f64::from(BLOCK)).clamp(0., 1.);
    [r, g, b, open.sqrt() * (-tau / 2.).exp()]
}

fn index([x, y, z]: [usize; 3], dims: [usize; 3]) -> usize {
    x + dims[0] * (y + dims[1] * z)
}
fn coord(i: usize, dims: [usize; 3]) -> [usize; 3] {
    [i % dims[0], i / dims[0] % dims[1], i / (dims[0] * dims[1])]
}

fn gather(field: &[Voxel], dims: [usize; 3], i: usize) -> [f64; 3] {
    let centre = coord(i, dims);
    let local = field[i];
    let mut result = std::array::from_fn(|c| local[c] * local[3] / 4.);
    for axis in 0..3 {
        for sign in [-1, 1] {
            let mut through = local[3];
            for distance in 1..=4 {
                let mut pos = centre;
                let x = centre[axis] as i32 + sign * distance;
                if !(0..dims[axis] as i32).contains(&x) {
                    break;
                }
                pos[axis] = x as usize;
                let sample = field[index(pos, dims)];
                let weight = 0.4 * 0.5_f64.powi(distance - 1) / 6.;
                for c in 0..3 {
                    result[c] += through * sample[3] * weight * sample[c];
                }
                through *= sample[3].powi(2);
            }
        }
    }
    result
}

#[test]
fn inject_partial_block_and_extinction() {
    let recipe = recipe::native("bois").unwrap();
    let (params, _) = crate::render::NativeLook::split(recipe.render).unwrap();
    let dark = inject(&[[0., 0., 0.]], 0.4, &params);
    assert_eq!(dark, [0., 0., 0., 1.]);
    let cells = [[2., 0.25, 0.], [0., 0.5, 0.]];
    let block = inject(&cells, 0.4, &params);
    assert!(block[0] > block[1] && block[1] > 0.);
    let transmission = (-0.4 * params.soot_extinction * 0.375).exp();
    assert!((block[3].powi(2) - transmission).abs() < 1e-12);
    assert_eq!(inject(&[[2., 0.25, 1.]], 0.4, &params), [0.; 4]);
}

#[test]
fn extinction_and_energy() {
    let dims = [11; 3];
    let centre = [5; 3];
    let at = index(centre, dims);
    let mut source = vec![[0., 0., 0., 1.]; dims.iter().product()];
    assert!((0..source.len()).all(|i| gather(&source, dims, i) == [0.; 3]));
    source[at] = [4., 2., 1., 1.];
    // All four shells of the emitter fit. The sum per channel equals emitted energy.
    for c in 0..3 {
        let total: f64 = (0..source.len()).map(|i| gather(&source, dims, i)[c]).sum();
        assert!((total - source[at][c]).abs() < 1e-12);
    }
    let receiver = index([7, 5, 5], dims);
    let clear = gather(&source, dims, receiver)[0];
    source[index([6, 5, 5], dims)][3] = (-5.0_f64).exp();
    let shadow = gather(&source, dims, receiver)[0];
    assert!(clear > 0. && (shadow / clear - (-10.0_f64).exp()).abs() < 1e-12);
    // Closed shell and internal smoke. No energy escapes the absorbing enclosure.
    for (i, s) in source.iter_mut().enumerate() {
        let radius = coord(i, dims)
            .map(|p| p.abs_diff(5))
            .into_iter()
            .max()
            .unwrap();
        s[3] = if radius == 2 { 0. } else { 0.9 };
    }
    assert!(gather(&source, dims, index([6, 5, 5], dims))[0] > 0.);
    assert!(
        (0..source.len())
            .filter(|&i| coord(i, dims).iter().any(|&v| v.abs_diff(5) >= 2))
            .all(|i| gather(&source, dims, i) == [0.; 3])
    );
}

#[test]
fn one_storage_output_per_transport_pass() {
    let source = transport_shader();
    let module = naga::front::wgsl::parse_str(&source)
        .unwrap_or_else(|e| panic!("{}", e.emit_to_string(&source)));
    let info = naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    )
    .validate(&module)
    .unwrap();
    for name in ["inject_smoke", "propagate_smoke"] {
        let id = module
            .entry_points
            .iter()
            .position(|entry| entry.name == name)
            .unwrap();
        let entry = info.get_entry_point(id);
        let count = module
            .global_variables
            .iter()
            .filter(|(index, var)| {
                !entry[*index].is_empty()
                    && matches!(
                        module.types[var.ty].inner,
                        naga::TypeInner::Image {
                            class: naga::ImageClass::Storage { .. },
                            ..
                        }
                    )
            })
            .count();
        assert_eq!(count, 1, "{name}");
    }
}

fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    println!("adapter {}", adapter.get_info().name);
    pollster::block_on(context::request_device(&adapter)).unwrap()
}

fn bytes(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Vec<u8> {
    let (send, recv) = std::sync::mpsc::channel();
    buffer.map_async(wgpu::MapMode::Read, .., move |r| send.send(r).unwrap());
    wait(device);
    recv.recv().unwrap().unwrap();
    let data = buffer.get_mapped_range(..).unwrap().to_vec();
    buffer.unmap();
    data
}
fn wait(device: &wgpu::Device) {
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
}
fn read(core: &Core, field: &Field) -> Vec<Voxel> {
    let copy = field.copy_to_buffer(&core.device, &core.queue, 8);
    let data = copy.unpad(&bytes(&core.device, &copy.buffer));
    data.as_chunks::<8>()
        .0
        .iter()
        .map(|v| std::array::from_fn(|c| f16::from_le_bytes([v[2 * c], v[2 * c + 1]]).to_f64()))
        .collect()
}

#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SMOKE_IRRADIANCE=on"]
fn gpu_matches_injection_and_shadow() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let recipe = recipe::native("bois").unwrap();
    let fine = [29, 20, 19]; // partial last blocks on two axes
    let grid = Grid::with_dims(Tier::M, recipe.world_height, fine).unwrap();
    let width = grid.cell_size * f64::from(BLOCK);
    let mut core = Core::with_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        grid,
    )
    .unwrap();
    core.resize(64, 64).unwrap();
    core.volumetric_mut()
        .unwrap()
        .render
        .set_smoke_irradiance(&device, true);
    let dims = fine.map(|x| x.div_ceil(BLOCK) as usize);
    let fine = fine.map(|x| x as usize);
    for scenario in ["screen", "lit", "closed", "off"] {
        let mut blocks = vec![vec![]; dims.iter().product()];
        let mut scalar = vec![];
        let mut mask = vec![];
        for i in 0..fine.iter().product() {
            let p = coord(i, fine);
            let c = p.map(|x| x / BLOCK as usize);
            let d = std::array::from_fn::<_, 3, _>(|k| c[k].abs_diff(2));
            let closed = scenario == "closed" && d.into_iter().max() == Some(2);
            let screen = scenario == "screen" && c[0] == 3;
            let soot = if screen { 32. } else { 0.125 };
            let heat = if scenario != "off" && c == [2, 2, 2] && p[1].is_multiple_of(2) {
                2.
            } else {
                0.
            };
            mask.push(if closed { 255 } else { 0 });
            scalar.extend([0., heat, soot, 0.].map(|v| f16::from_f64(v).to_bits()));
            blocks[index(c, dims)].push([heat, soot, f64::from(closed)]);
        }
        core.scalars
            .upload(&queue, bytemuck::cast_slice(&scalar), 8);
        core.mask.upload(&queue, &mask, 1);
        core.frame(None, false, true, None);
        let smoke = core.render.ray.smoke.as_ref().unwrap();
        let injection = read(&core, &smoke.injected);
        let actual = read(&core, &smoke.received);
        let reference: Vec<_> = blocks
            .iter()
            .map(|cells| inject(cells, width, core.render.params()))
            .collect();
        let behind = actual[index([4, 2, 2], dims)][0];
        println!("{scenario} receiver_red={behind:.7}");
        match scenario {
            "lit" => assert!(behind > 1e-4),
            "screen" | "closed" => {
                assert!(behind < 1e-6, "opaque screen or enclosure leaked {behind}")
            }
            _ => assert!(actual.iter().all(|v| v[..3] == [0.; 3])),
        }
        let mut max_error = 0.0_f64;
        let mut expected_energy = [0.; 3];
        let mut observed_energy = [0.; 3];
        for i in 0..reference.len() {
            let received = gather(&reference, dims, i);
            for channel in 0..3 {
                expected_energy[channel] += received[channel];
                observed_energy[channel] += actual[i][channel];
            }
            for (observed, expected) in injection[i]
                .into_iter()
                .zip(reference[i])
                .chain(actual[i].into_iter().zip(received))
            {
                let error = (observed - expected).abs();
                max_error = max_error.max(error);
                assert!(
                    error <= 1e-5 + 0.003 * expected,
                    "{scenario} cell {i}: observed {observed}, expected {expected}"
                );
                if expected == 0. {
                    assert_eq!(observed, 0.);
                }
            }
        }
        for c in 0..3 {
            assert!(
                (observed_energy[c] - expected_energy[c]).abs()
                    <= 1e-5 + 0.003 * expected_energy[c]
            );
        }
        println!(
            "{scenario} max_abs={max_error:.7} GPU={observed_energy:?} mirror={expected_energy:?}"
        );
    }
}

// Span the entire GPU frame, including scene and the two uninstrumented irradiance passes.
fn frame_spans(core: &Core, frames: u32) -> Vec<f64> {
    core.resolve_timestamps(frames);
    let data = bytes(&core.device, &core.timestamps.query_read);
    let period = f64::from(core.queue.get_timestamp_period()) / 1e6;
    data.as_chunks::<{ context::TIMESTAMP_STRIDE as usize * 8 }>()
        .0
        .iter()
        .take(frames as usize)
        .map(|row| {
            let tick = |index: usize| {
                u64::from_le_bytes(row[index * 8..(index + 1) * 8].try_into().unwrap())
            };
            let start = tick(0);
            let end = tick(context::QUERIES_PER_FRAME as usize - 1);
            assert!(
                end > start && start > 0,
                "invalid frame timestamps {start}, {end}"
            );
            (end - start) as f64 * period
        })
        .collect()
}

#[test]
#[ignore = "Metal, TCP 47391, paired cost and image campaign; FLAME_NATIVE_SMOKE_IRRADIANCE=on"]
fn paired_frames() {
    use std::{fs, path::Path, time::Instant};
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C151/a");
    fs::create_dir_all(&root).unwrap();
    let mut results = vec![];
    for id in ["bois", "brasier"] {
        for profile in ["detailed", "ultra"] {
            for tier in [Tier::M, Tier::L] {
                let mut pair = [false, true].map(|active| {
                    let mut r = recipe::native(id).unwrap();
                    r.select_native(&serde_json::Value::Null).unwrap();
                    let grid = r.grid(tier);
                    let mut core = Core::with_native_grid(
                        device.clone(),
                        queue.clone(),
                        wgpu::TextureFormat::Rgba8Unorm,
                        r,
                        grid,
                    )
                    .unwrap();
                    core.volumetric_mut().unwrap().scene = Some(
                        crate::scene::CoreScene::new(&device, &queue, id, [640, 448]).unwrap(),
                    );
                    core.bind_scene().unwrap();
                    core.resize(640, 448).unwrap();
                    let _ = core.set_render_profile_with_grid(profile, false).unwrap();
                    assert!(core.render.has_smoke_irradiance());
                    core.volumetric_mut()
                        .unwrap()
                        .render
                        .set_smoke_irradiance(&device, active);
                    for _ in 0..60 {
                        core.frame(None, true, false, None);
                    }
                    wait(&device);
                    core
                });
                for tour in 0..4 {
                    let mut ms = [0.; 2];
                    let mut gpu = [vec![], vec![]];
                    for j in if tour % 2 == 0 { [0, 1] } else { [1, 0] } {
                        let start = Instant::now();
                        for frame in 0..12 {
                            pair[j].frame(Some(frame), true, false, None);
                        }
                        wait(&device);
                        ms[j] = start.elapsed().as_secs_f64() * 1000. / 12.;
                        gpu[j] = frame_spans(&pair[j], 12);
                    }
                    println!("{id} {profile} {tier:?} tour {tour}: {ms:?}");
                    results.push(serde_json::json!({"recipe":id,"profile":profile,"tier":tier,"round":tour,"offMs":ms[0],"onMs":ms[1],"gpuOffMs":gpu[0],"gpuOnMs":gpu[1]}));
                }
                let images = pair
                    .each_ref()
                    .map(|core| bytes(&device, &core.copy_image()));
                assert!(
                    images[0] != images[1],
                    "unchanged image: {id}/{profile}/{tier:?}"
                );
                for (variant, image) in ["off", "on"].into_iter().zip(images) {
                    fs::write(
                        root.join(format!("{id}-{profile}-{tier:?}-{variant}.rgba")),
                        image,
                    )
                    .unwrap();
                }
                for core in &mut pair {
                    let _ = core
                        .set_render_profile_with_grid("balanced", false)
                        .unwrap();
                    assert!(!core.render.has_smoke_irradiance());
                    core.frame(None, false, true, None);
                }
                let fallback = pair
                    .each_ref()
                    .map(|core| bytes(&device, &core.copy_image()));
                assert!(
                    fallback[0] == fallback[1],
                    "C136 fallback differs for {id}/{tier:?}"
                );
                fs::write(
                    root.join("paired.json"),
                    serde_json::to_string_pretty(&results).unwrap(),
                )
                .unwrap();
            }
        }
    }
}
