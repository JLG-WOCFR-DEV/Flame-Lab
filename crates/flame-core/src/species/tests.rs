//! CPU oracle, independent of the WGSL transport. The fixture moves the
//! emitters at sub-cell offsets and reads the actual production field on Metal.
use super::*;
use crate::grid::Grid;
use crate::render_cpu::sample;
use crate::{
    context,
    cpu::{
        brushes,
        solver::{V4, half_store},
    },
    grid::Tier,
    recipe,
    render::decor_light::DecorLightMode,
    sim::SIMULATION_DT,
};
use half::f16;

pub(crate) fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    println!("adapter {}", adapter.get_info().name);
    pollster::block_on(context::request_device(&adapter)).unwrap()
}
pub(crate) fn bytes(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Vec<u8> {
    let (send, recv) = std::sync::mpsc::channel();
    buffer.map_async(wgpu::MapMode::Read, .., move |r| send.send(r).unwrap());
    wait(device);
    recv.recv().unwrap().unwrap();
    let data = buffer.get_mapped_range(..).unwrap().to_vec();
    buffer.unmap();
    data
}
pub(crate) fn wait(device: &wgpu::Device) {
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
}
pub(crate) fn read(core: &VolumetricCore, field: &Field) -> Vec<V4> {
    let copy = field.copy_to_buffer(&core.device, &core.queue, 8);
    copy.unpad(&bytes(&core.device, &copy.buffer))
        .as_chunks::<8>()
        .0
        .iter()
        .map(|p| std::array::from_fn(|c| f16::from_le_bytes([p[2 * c], p[2 * c + 1]]).to_f64()))
        .collect()
}
fn fixture() -> (recipe::Recipe, Grid, [Brush; 2]) {
    let mut r = recipe::native("bois").unwrap();
    r.select_native(&serde_json::Value::Null).unwrap();
    let mut b = r.brushes[0].clone();
    r.brushes.clear();
    r.solids.clear();
    let g = Grid::with_dims(Tier::M, r.world_height, [20, 16, 8]).unwrap();
    b.shape = recipe::Shape::Sphere;
    b.radius = 1.6 * g.cell_size;
    b.softness = g.cell_size;
    let sources = ["left", "right"].map(|id| {
        let mut b = b.clone();
        b.id = id.into();
        b
    });
    (r, g, sources)
}
fn move_sources(sources: &mut [Brush; 2], g: &Grid, step: usize) {
    for (i, b) in sources.iter_mut().enumerate() {
        let offset = if i == 0 { -1.0 } else { 1.0 };
        b.a = [
            (-3.0 + step as f64 * 0.18) * g.cell_size,
            (4.0 + offset * (2.0 - step as f64 * 0.18)) * g.cell_size,
            0.0,
        ];
        b.enabled = step < 10;
    }
}
fn index(d: [usize; 3], p: [usize; 3]) -> usize {
    p[0] + d[0] * (p[1] + d[1] * p[2])
}
fn event_weight(source: &Brush, palette: Palette, point: [f64; 3], step: usize, h: f64) -> f64 {
    if !matches!(palette, Palette::Magnesium | Palette::Lycopodium) {
        return brushes::weight(source, point);
    }
    if step >= 30 {
        return 0.;
    }
    let age = step as f64 * SIMULATION_DT;
    let center = if source.shape == recipe::Shape::Capsule {
        std::array::from_fn(|i| (source.a[i] + source.b[i]) * 0.5)
    } else {
        source.a
    };
    let r = source.radius.max(1.25 * h);
    let mark = |delta: [f64; 3], radius: f64| {
        let dist = (0..3)
            .map(|i| (point[i] - center[i] - r * delta[i]).powi(2))
            .sum::<f64>()
            .sqrt();
        1. - crate::cpu::smoothstep(radius - h * 0.5, radius + h * 0.5, dist)
    };
    let t = age * 2.;
    if palette == Palette::Lycopodium {
        return (1. - crate::cpu::smoothstep(0.65, 1., t))
            * mark([0., 0.5 + 3. * t, 0.], r * (0.55 + 1.35 * t));
    }
    let flash = if step < 8 {
        brushes::weight(source, point)
    } else {
        0.
    };
    let fade = 1. - crate::cpu::smoothstep(0.45, 1., t);
    [
        [-1., 1.8, 0.2],
        [0.9, 1.5, -0.4],
        [0.35, 2.4, 0.7],
        [-0.45, 2., -0.8],
    ]
    .into_iter()
    .map(|[x, y, z]| {
        fade * mark(
            [2.2 * t * x, 2.2 * t * y + 0.5 - t * t, 2.2 * t * z],
            (0.85 * h).max(0.14 * r),
        )
    })
    .fold(flash, f64::max)
}
fn mirror(
    grid: &Grid,
    old: &[V4],
    velocity: &[V4],
    sources: &[Brush; 2],
    palettes: [Palette; 2],
    step: usize,
) -> Vec<V4> {
    let d = grid.dims.map(|n| n as usize);
    let voxel = |i: usize| [i % d[0], i / d[0] % d[1], i / (d[0] * d[1])];
    let uv = |i| std::array::from_fn::<_, 3, _>(|a| (voxel(i)[a] as f64 + 0.5) / d[a] as f64);
    let travel = |uv: [f64; 3], v: V4, dt: f64| {
        std::array::from_fn(|a| uv[a] + dt * v[a] / grid.world_size[a])
    };
    let back = |i| {
        let v = uv(i);
        let mid = travel(v, sample(velocity, d, v, false), -0.5 * SIMULATION_DT);
        travel(v, sample(velocity, d, mid, false), -SIMULATION_DT)
    };
    // Empty obstacle mask and open sides for this probe.
    let margin = 0.5 / (*d.iter().max().unwrap() as f64);
    let inside = |q: [f64; 3]| {
        q[1] <= 1. + margin
            && [0, 2]
                .into_iter()
                .all(|a| q[a] >= -margin && q[a] <= 1. + margin)
    };
    let forward: Vec<_> = (0..old.len())
        .map(|i| {
            if inside(back(i)) {
                half_store(sample(old, d, back(i), false))
            } else {
                [0.; 4]
            }
        })
        .collect();
    (0..old.len())
        .map(|i| {
            let uv = uv(i);
            let q = back(i);
            let base =
                std::array::from_fn::<_, 3, _>(|a| (q[a] * d[a] as f64 - 0.5).floor() as i32);
            let reversed = sample(&forward, d, travel(uv, velocity[i], SIMULATION_DT), false);
            let mut lo = [1.; 4];
            let mut hi = [0.; 4];
            for corner in 0..8 {
                let at = std::array::from_fn(|a| {
                    (base[a] + ((corner >> a) & 1)).clamp(0, d[a] as i32 - 1) as usize
                });
                let tap = old[index(d, at)];
                for k in 0..4 {
                    lo[k] = tap[k].min(lo[k]);
                    hi[k] = tap[k].max(hi[k]);
                }
            }
            let mut w = half_store(std::array::from_fn(|k| {
                if inside(q) {
                    (forward[i][k] + 0.5 * (old[i][k] - reversed[k])).clamp(lo[k], hi[k])
                } else {
                    0.
                }
            }));
            let world = std::array::from_fn(|a| grid.origin()[a] + uv[a] * grid.world_size[a]);
            for (c, x) in w.iter_mut().enumerate() {
                *x *= (-SIMULATION_DT * if c == 3 { 18. } else { 0.65 }).exp();
                for (p, s) in palettes.iter().zip(sources) {
                    if s.enabled && s.fuel_rate > 0. {
                        *x += f64::from(p.weights()[c])
                            * 12.
                            * SIMULATION_DT
                            * event_weight(s, *p, world, step, grid.cell_size);
                    }
                }
            }
            let scale = (0.9995 / w.iter().sum::<f64>().max(1e-8)).min(1.);
            let mut bounded = w.map(|v| v * scale);
            if bounded[3] < 1. / 65536. {
                bounded[3] = 0.;
            }
            half_store(bounded)
        })
        .collect()
}
fn wind(g: &Grid) -> Vec<V4> {
    // Exact binary16 uniform displacement with a non-integer Courant number.
    vec![half_store([g.cell_size * 0.58 / SIMULATION_DT, 0., 0., 0.]); g.cell_count]
}
fn downstream(g: &Grid, w: &[V4]) -> f64 {
    w.iter()
        .enumerate()
        .filter(|(i, _)| i % g.dims[0] as usize >= 14)
        .map(|(_, w)| {
            // Undo the two authored RGB mixtures before counting their overlap.
            let det = 0.96 * 0.92 - 0.015 * 0.025;
            let red = (0.92 * w[0] - 0.015 * w[1]) / det;
            let green = (0.96 * w[1] - 0.025 * w[0]) / det;
            red.min(green).max(0.)
        })
        .sum()
}
#[test]
fn transport_and_counterexample() {
    let (_, g, mut sources) = fixture();
    for advect in [true, false] {
        let v = if advect {
            wind(&g)
        } else {
            vec![[0.; 4]; g.cell_count]
        };
        let mut state = vec![[0.; 4]; g.cell_count];
        for i in 0..18 {
            move_sources(&mut sources, &g, i);
            state = mirror(
                &g,
                &state,
                &v,
                &sources,
                [Palette::Copper, Palette::Strontium],
                i,
            );
            assert!(
                state
                    .iter()
                    .all(|w| w.iter().all(|x| *x >= 0.) && w.iter().sum::<f64>() <= 1.)
            );
        }
        let score = downstream(&g, &state);
        println!("transport={advect} downstream mixed weight={score}");
        assert_eq!(score > 0.1, advect);
    }
}
#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on"]
fn gpu_matches_transport_and_flash() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let (r, g, mut sources) = fixture();
    let mut neutral = VolumetricCore::native_grid_options(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r.clone(),
        g.clone(),
        false,
    )
    .unwrap();
    assert!(neutral.species().is_none());
    assert!(neutral.set_source_palette("left", Palette::Copper).is_err());
    let mut core = VolumetricCore::native_grid_options(
        device,
        queue,
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        g.clone(),
        true,
    )
    .unwrap();
    let v = wind(&g);
    let packed: Vec<_> = v
        .iter()
        .flat_map(|w| w.map(|a| f16::from_f64(a).to_bits()))
        .collect();
    let mut state = vec![[0.; 4]; g.cell_count];
    let mut error = 0f64;
    let mut previous = state.clone();
    let mut one_step_error = 0f64;
    let mut squared_error = 0.;
    for step in 0..18 {
        move_sources(&mut sources, &g, step);
        core.set_tool_brushes(&sources).unwrap();
        neutral.set_tool_brushes(&sources).unwrap();
        neutral
            .velocity
            .upload(&neutral.queue, bytemuck::cast_slice(&packed), 8);
        neutral.step();
        if step == 0 {
            core.set_source_palette("left", Palette::Copper).unwrap();
            core.set_source_palette("right", Palette::Strontium)
                .unwrap();
        }
        core.velocity
            .upload(&core.queue, bytemuck::cast_slice(&packed), 8);
        core.step();
        state = mirror(
            &g,
            &state,
            &v,
            &sources,
            [Palette::Copper, Palette::Strontium],
            step,
        );
        let observed = read(&core, &core.species().unwrap().field);
        let local = mirror(
            &g,
            &previous,
            &v,
            &sources,
            [Palette::Copper, Palette::Strontium],
            step,
        );
        for ((actual, expected), single) in observed.iter().zip(&state).zip(local) {
            assert!(actual.iter().all(|&a| a >= 0.) && actual.iter().sum::<f64>() <= 1.);
            for k in 0..4 {
                one_step_error = one_step_error.max((actual[k] - single[k]).abs());
                squared_error += (actual[k] - expected[k]).powi(2);
                error = error.max((actual[k] - expected[k]).abs());
            }
        }
        previous.clone_from(&observed);
        if step == 17 {
            assert!(downstream(&g, &observed) > 0.1);
        }
    }
    assert_eq!(read(&core, &core.scalars), read(&neutral, &neutral.scalars));
    assert_eq!(
        read(&core, &core.velocity),
        read(&neutral, &neutral.velocity)
    );
    let rms = (squared_error / (g.cell_count * 4 * 18) as f64).sqrt();
    println!("absolute error one step={one_step_error}, free trajectory={error}, RMS={rms}");
    assert!(one_step_error < 0.004 && error < 0.016 && rms < 0.001);
    core.reset();
    move_sources(&mut sources, &g, 0);
    core.set_tool_brushes(&sources).unwrap();
    core.set_source_palette("left", Palette::Magnesium).unwrap();
    core.set_source_palette("right", Palette::Lycopodium)
        .unwrap();
    let mut peaks = vec![];
    let still = vec![[0.; 4]; g.cell_count];
    let still_bytes = vec![0u8; g.cell_count * 8];
    let mut event_state = still.clone();
    let mut max_event_error = 0f64;
    for step in 0..75 {
        core.velocity.upload(&core.queue, &still_bytes, 8);
        core.step();
        event_state = mirror(
            &g,
            &event_state,
            &still,
            &sources,
            [Palette::Magnesium, Palette::Lycopodium],
            step,
        );
        if [7, 20, 74].contains(&step) {
            let actual = read(&core, &core.species().unwrap().field);
            for (cpu, gpu) in event_state.iter().zip(&actual) {
                for k in 0..4 {
                    max_event_error = max_event_error.max((gpu[k] - cpu[k]).abs());
                }
            }
            if step == 20 {
                let mut sparks = 0;
                let mut ball = 0;
                for (i, w) in actual.iter().enumerate() {
                    let [nx, ny, _] = g.dims.map(|n| n as usize);
                    let coords = [i % nx, i / nx % ny, i / (nx * ny)];
                    let point = std::array::from_fn(|c| {
                        g.origin()[c] + (coords[c] as f64 + 0.5) * g.cell_size
                    });
                    if brushes::weight(&sources[0], point) == 0. && w[3] > 0.04 {
                        sparks += 1;
                    }
                    if brushes::weight(&sources[1], point) == 0. && w[0] > 0.2 {
                        ball += 1;
                    }
                }
                println!(
                    "outside source at step 21: white spark cells={sparks}, orange puff cells={ball}"
                );
                assert!(sparks > 0 && ball > 0);
            }
            peaks.push(actual.iter().map(|w| w[3]).fold(0., f64::max));
        }
    }
    println!("flash peaks {peaks:?}; event field max absolute error {max_event_error}");
    assert!(max_event_error < 0.015);
    assert!(peaks[0] > 0.1 && peaks[0] <= 1. && peaks[1] < peaks[0] && peaks[2] == 0.);
    let r = recipe::native("brasier").unwrap();
    let mut brazier = VolumetricCore::with_native_grid(
        core.device.clone(),
        core.queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r.clone(),
        r.grid(Tier::S),
    )
    .unwrap();
    brazier
        .set_source_palette("nappe", Palette::Sodium)
        .unwrap();
    brazier
        .place_paddle(crate::bar::PaddleShape::Paddle, [0., 0.35, 0.], 0.)
        .unwrap();
    brazier.step();
    brazier.move_paddle([0.03, 0.38, 0.], 0.2).unwrap();
    brazier.step();
    brazier.remove_paddle().unwrap();
    brazier.step();
    wait(&brazier.device);
}

fn root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C152/a")
}
pub(crate) fn scene(core: &mut VolumetricCore, profile: &str) {
    core.scene = Some(
        crate::scene::CoreScene::new(
            &core.device,
            &core.queue,
            core.recipe_id(),
            core.render.size(),
        )
        .unwrap(),
    );
    core.bind_scene().unwrap();
    core.resize(640, 448).unwrap();
    let _ = core.set_render_profile_with_grid(profile, false).unwrap();
    core.set_decor_light(DecorLightMode::Field).unwrap();
}
#[test]
#[ignore = "Metal, TCP 47391, paired cost on M4, FLAME_NATIVE_SPECIES=on"]
fn paired_frames() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let mut rows = vec![];
    for id in ["bois", "brasier"] {
        for profile in ["balanced", "detailed"] {
            for tier in [Tier::M, Tier::L] {
                let mut pair = [false, true].map(|enabled| {
                    let mut r = recipe::native(id).unwrap();
                    r.select_native(&serde_json::Value::Null).unwrap();
                    let source = r.brushes[0].id.clone();
                    let g = r.grid(tier);
                    let mut c = VolumetricCore::native_grid_options(
                        device.clone(),
                        queue.clone(),
                        wgpu::TextureFormat::Rgba8Unorm,
                        r,
                        g,
                        enabled,
                    )
                    .unwrap();
                    scene(&mut c, profile);
                    if enabled {
                        c.set_source_palette(&source, Palette::Copper).unwrap();
                    }
                    for _ in 0..30 {
                        c.frame(None, true, false, None);
                    }
                    wait(&device);
                    c
                });
                for tour in 0..4 {
                    let mut ms = [0.; 2];
                    let mut spans = [vec![], vec![]];
                    for j in if tour % 2 == 0 { [0, 1] } else { [1, 0] } {
                        let core = &mut pair[j];
                        let start = std::time::Instant::now();
                        for i in 0..12 {
                            core.frame(Some(i), true, false, None);
                        }
                        wait(&device);
                        ms[j] = start.elapsed().as_secs_f64() * 1000. / 12.;
                        core.resolve_timestamps(12);
                        let data = bytes(&device, &core.timestamps.query_read);
                        for row in data
                            .as_chunks::<{ context::TIMESTAMP_STRIDE as usize * 8 }>()
                            .0
                            .iter()
                            .take(12)
                        {
                            let tick =
                                |at: usize| u64::from_le_bytes(row[at..at + 8].try_into().unwrap());
                            let start = tick(0);
                            let end = tick(8 * (context::QUERIES_PER_FRAME as usize - 1));
                            assert!(end > start && start > 0);
                            spans[j].push(
                                (end - start) as f64 * f64::from(queue.get_timestamp_period())
                                    / 1e6,
                            );
                        }
                    }
                    rows.push(serde_json::json!({"recipe":id,"profile":profile,"tier":tier,"round":tour,"batchMs":ms,"gpuMs":spans}));
                    println!("{id} {profile} {tier:?} tour {tour} {ms:?}");
                }
                std::fs::write(
                    root().join("paired.json"),
                    serde_json::to_vec_pretty(&rows).unwrap(),
                )
                .unwrap();
            }
        }
    }
}

fn wall() -> crate::scene::PropMesh {
    use crate::scene::{PropMesh, StandardMaterial};
    PropMesh {
        name: "Paroi".into(),
        positions: vec![
            [-1., 0., -0.50],
            [1., 0., -0.50],
            [1., 1.4, -0.50],
            [-1., 1.4, -0.50],
        ],
        normals: vec![[0., 0., 1.]; 4],
        colors: vec![],
        indices: vec![0, 1, 2, 0, 2, 3],
        world: crate::scene::IDENTITY,
        material: StandardMaterial {
            color: [0.006; 3],
            roughness: 1.,
            metalness: 0.,
            emissive: [0.; 3],
            double_sided: true,
        },
    }
}
#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on, FLAME_NATIVE_SMOKE_IRRADIANCE=on"]
fn wall_sequence() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let root = root().join("frames");
    std::fs::create_dir_all(&root).unwrap();
    let mut r = recipe::native("bois").unwrap();
    r.select_native(&serde_json::Value::Null).unwrap();
    let mut brush = r.brushes[0].clone();
    brush.shape = recipe::Shape::Sphere;
    brush.radius = 0.11;
    brush.fuel_rate = 12.;
    brush.heat = 1.3;
    r.brushes.clear();
    r.solids.clear();
    let g = r.grid(Tier::M);
    let mut c = VolumetricCore::native_grid_options(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        g,
        true,
    )
    .unwrap();
    scene(&mut c, "detailed");
    assert!(c.render.has_smoke_irradiance());
    c.set_ember_rate(0.).unwrap();
    c.set_props(&[wall()]).unwrap();
    c.set_decor_light_stride(1).unwrap();
    c.set_camera_pose(crate::render::CameraPose {
        position: [0., 0.66, 2.52],
        target: [0., 0.53, 0.],
        fov: 36.,
    })
    .unwrap();
    let mut brushes = ["gauche", "droite"].map(|id| {
        let mut b = brush.clone();
        b.id = id.into();
        b
    });
    for frame in 0..150 {
        let d = 0.35 - 0.32 * ((frame as f64 - 38.) / 78.).clamp(0., 1.);
        for (i, b) in brushes.iter_mut().enumerate() {
            b.a = [if i == 0 { -d } else { d }, 0.20, 0.];
        }
        c.set_tool_brushes(&brushes).unwrap();
        if frame == 0 {
            c.set_source_palette("gauche", Palette::Copper).unwrap();
            c.set_source_palette("droite", Palette::Potassium).unwrap();
        }
        c.frame(None, true, false, None);
        if frame % 3 == 2 {
            std::fs::write(
                root.join(format!("{:03}.rgba", frame / 3)),
                bytes(&device, &c.copy_image()),
            )
            .unwrap();
        }
        if frame == 50 {
            // The scene texture contains only the neutral wall, before volume compositing.
            let wall = c.scene.as_ref().unwrap().pass.color_texture();
            let field = Field {
                texture: wall.clone(),
                view: wall.create_view(&Default::default()),
            };
            let pixels = read(&c, &field);
            let sum = |x: usize| {
                let mut rgb = [0.; 3];
                for y in 210..315 {
                    for x in x..x + 110 {
                        for (k, ch) in rgb.iter_mut().enumerate() {
                            *ch += pixels[y * 640 + x][k];
                        }
                    }
                }
                rgb
            };
            let left = sum(174);
            let right = sum(356);
            println!("wall left {left:?} right {right:?}");
            assert!(
                left[1] / left[2] > right[1] / right[2] * 1.05,
                "wall chromaticity"
            );
            std::fs::write(
                root.parent().unwrap().join("wall.json"),
                serde_json::to_vec(&[left, right]).unwrap(),
            )
            .unwrap();
        }
    }
}

#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on, FLAME_NATIVE_SMOKE_IRRADIANCE=on"]
fn same_emission_on_both_light_grids() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let (recipe, g, _) = fixture();
    let mut c = VolumetricCore::with_native_grid(
        device,
        queue,
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        g.clone(),
    )
    .unwrap();
    scene(&mut c, "detailed");
    let voxel = half_store([0., 1.5, 0.125, 0.75]);
    let weights = half_store([0.125, 0.5, 0.125, 0.0625]);
    let fill = |field: &Field, cell: V4| {
        let data = vec![cell.map(|v| f16::from_f64(v).to_bits()); g.cell_count];
        field.upload(&c.queue, bytemuck::cast_slice(&data), 8);
    };
    fill(&c.scalars, voxel);
    fill(&c.species().unwrap().field, weights);
    c.frame(None, false, true, None);
    let params = c.render.params();
    let lut: Vec<V4> = crate::cpu::blackbody_lut()
        .as_chunks::<4>()
        .0
        .iter()
        .map(|p| std::array::from_fn(|i| f64::from(p[i])))
        .collect();
    let uv =
        ((params.kelvin_base + voxel[1] * params.kelvin_per_heat - 800.) / 5700.).clamp(0., 1.);
    let chroma = sample(&lut, [256, 1, 1], [uv, 0.5, 0.5], false);
    let sigma = voxel[2] * params.soot_extinction;
    let intensity = params.exposure
        * (voxel[1] - params.heat_floor)
            .max(0.)
            .powf(params.emission_gamma)
        * (sigma * (1. - params.smoke_albedo) + params.gas_glow);
    let t = (voxel[2] / params.blue_soot_cut).clamp(0., 1.);
    let blue = params.blue_strength * voxel[3] * (1. - t * t * (3. - 2. * t));
    let base: [f64; 3] =
        std::array::from_fn(|i| chroma[i] * intensity + params.blue_color[i] * blue);
    let peak = base.into_iter().fold(0., f64::max);
    let rgb: [f64; 3] = std::array::from_fn(|i| {
        base[i] * (1. - weights.iter().sum::<f64>()) + peak * (weights[i] + weights[3])
    });
    for (field, block) in [
        (&c.decor_light().unwrap().emission, 2.),
        (c.render.smoke_injection().unwrap(), 4.),
    ] {
        let depth = sigma * block * g.cell_size;
        let escape = -(-depth).exp_m1() / depth;
        let mut worst = 0f64;
        for v in read(&c, field) {
            for k in 0..3 {
                let expected = rgb[k] * escape;
                let rel = (v[k] / expected - 1.).abs();
                worst = worst.max(rel);
            }
        }
        println!("block {block} max relative RGB error {worst}");
        assert!(worst < 0.004);
    }
}

#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on"]
fn session_command_survives_grid_and_basic() {
    use crate::{session::Command, sim::Core};
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let r = recipe::native("bois").unwrap();
    let g = r.grid(Tier::S);
    let mut c = Core::with_native_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        g,
    )
    .unwrap();
    c.volumetric_mut().unwrap().scene =
        Some(crate::scene::CoreScene::new(&device, &queue, "bois", c.render.size()).unwrap());
    c.bind_scene().unwrap();
    let command: Command =
        serde_json::from_str(r#"{"type":"sourcePalette","id":"buche-0","palette":"sodium"}"#)
            .unwrap();
    c.apply_commands(&[command]).unwrap();
    let selected = |c: &Core| {
        c.volumetric()
            .unwrap()
            .source_palettes()
            .any(|(id, p)| id == "buche-0" && p == Palette::Sodium)
    };
    assert!(selected(&c));
    c.reset();
    assert!(selected(&c));
    c.reconfigure_profile_grid(Tier::M).unwrap();
    assert!(selected(&c));
    let _ = c.set_render_profile("basic").unwrap();
    assert!(c.is_basic());
    let _ = c.set_render_profile("balanced").unwrap();
    assert!(selected(&c));
}

fn tool_palette_fixture() -> (crate::sim::Core, Brush) {
    let (device, queue) = device();
    let r = recipe::native("bois").unwrap();
    let mut tool = r.brushes[0].clone();
    tool.id = "outil-lance".into();
    tool.shape = recipe::Shape::Sphere;
    tool.a = [0., 0.4, 0.];
    tool.radius = 0.15;
    tool.softness = 0.03;
    let grid = r.grid(Tier::S);
    let mut core = crate::sim::Core::with_native_grid(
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
    (core, tool)
}

fn apply_palette(core: &mut crate::sim::Core, id: &str, palette: Palette) -> Result<(), String> {
    core.apply_commands(&[crate::session::Command::SourcePalette {
        id: id.into(),
        palette,
    }])
}

fn tool_palette(core: &crate::sim::Core, tool: &Brush) -> Option<Palette> {
    core.volumetric()
        .unwrap()
        .source_palettes()
        .find_map(|(id, palette)| (id == tool.id).then_some(palette))
}

#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on"]
fn tool_palette_survives_document_grid() {
    use crate::session::Command;
    let _lock = context::campaign_lock().unwrap();
    let (mut core, tool) = tool_palette_fixture();
    core.set_tool_brushes(std::slice::from_ref(&tool)).unwrap();
    apply_palette(&mut core, &tool.id, Palette::Copper).unwrap();
    let camera = recipe::native("bois").unwrap().camera;
    core.apply_commands(&[Command::Grid {
        document: serde_json::json!({
            "version": 1, "preset": "bois", "tier": "M", "camera": camera,
            "combustion": {}, "flow": {}, "render": {}
        }),
        profile: "balanced".into(),
    }])
    .unwrap();
    assert_eq!(core.active_grid().unwrap().tier, Tier::M);
    assert_eq!(tool_palette(&core, &tool), None);
    core.apply_commands(&[Command::StudioBrushes {
        brushes: vec![tool.clone()],
    }])
    .unwrap();
    assert_eq!(
        tool_palette(&core, &tool),
        Some(Palette::Copper),
        "palette après réapparition de l’outil via la grille du studio"
    );
    let volume = core.volumetric_mut().unwrap();
    volume.step();
    assert!(
        read(volume, &volume.species().unwrap().field)
            .iter()
            .any(|w| w[1] > 0.)
    );
}

#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on"]
fn tool_palette_survives_profile_grid_and_basic() {
    let _lock = context::campaign_lock().unwrap();
    let (mut core, tool) = tool_palette_fixture();
    core.set_tool_brushes(std::slice::from_ref(&tool)).unwrap();
    apply_palette(&mut core, &tool.id, Palette::Copper).unwrap();
    core.reconfigure_profile_grid(Tier::M).unwrap();
    assert_eq!(core.active_grid().unwrap().tier, Tier::M);
    assert_eq!(tool_palette(&core, &tool), Some(Palette::Copper));

    core.set_tool_brushes(&[]).unwrap();
    core.reconfigure_profile_grid(Tier::S).unwrap();
    core.set_tool_brushes(std::slice::from_ref(&tool)).unwrap();
    assert_eq!(
        tool_palette(&core, &tool),
        Some(Palette::Copper),
        "palette après changement de grille du profil avec l’outil absent"
    );

    core.set_tool_brushes(&[]).unwrap();
    apply_palette(&mut core, "buche-0", Palette::Sodium).unwrap();
    let _ = core.set_render_profile("basic").unwrap();
    let _ = core.set_render_profile("balanced").unwrap();
    core.set_tool_brushes(std::slice::from_ref(&tool)).unwrap();
    assert_eq!(tool_palette(&core, &tool), Some(Palette::Copper));
    apply_palette(&mut core, &tool.id, Palette::Neutral).unwrap();
    core.set_tool_brushes(&[]).unwrap();
    core.set_tool_brushes(std::slice::from_ref(&tool)).unwrap();
    assert_eq!(tool_palette(&core, &tool), Some(Palette::Neutral));
}

#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on"]
fn source_palette_rejects_ambiguous_fuel_id() {
    let _lock = context::campaign_lock().unwrap();
    let (mut core, mut tool) = tool_palette_fixture();
    tool.id = "buche-0".into();
    core.set_tool_brushes(std::slice::from_ref(&tool)).unwrap();
    let error = apply_palette(&mut core, &tool.id, Palette::Copper)
        .expect_err("un identifiant partagé entre deux foyers doit être refusé");
    println!("{error}");
    assert!(
        error.contains("ambigu") && error.contains(&tool.id),
        "{error}"
    );

    core.set_tool_brushes(&[]).unwrap();
    apply_palette(&mut core, &tool.id, Palette::Sodium).unwrap();
    core.set_tool_brushes(std::slice::from_ref(&tool)).unwrap();
    assert_eq!(tool_palette(&core, &tool), None);
    let volume = core.volumetric_mut().unwrap();
    volume.step();
    assert!(
        read(volume, &volume.species().unwrap().field)
            .iter()
            .all(|w| *w == [0.; 4])
    );

    core.set_tool_brushes(&[]).unwrap();
    assert_eq!(tool_palette(&core, &tool), Some(Palette::Sodium));
}

#[test]
#[ignore = "Metal, TCP 47391, FLAME_NATIVE_SPECIES=on"]
fn magnesium_flash_ends_after_eight_steps_at_any_start() {
    let _lock = context::campaign_lock().unwrap();
    let (device, queue) = device();
    let (recipe, grid, mut sources) = fixture();
    move_sources(&mut sources, &grid, 0);
    sources[1].enabled = false;
    let mut core = VolumetricCore::with_native_grid(
        device,
        queue,
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        grid.clone(),
    )
    .unwrap();
    core.set_tool_brushes(&sources).unwrap();
    let empty = vec![[0.; 4]; grid.cell_count];
    let zeros = vec![0; grid.cell_count * 8];
    let mut worst = 0_f64;
    for start in [0, 3, 100_003, (1 << 24) + 3] {
        core.reset();
        core.step_count = start;
        core.set_source_palette(&sources[0].id, Palette::Magnesium)
            .unwrap();
        for age in [0, 7, 8, 29, 30] {
            // Isolate fresh injection from the white already advected from earlier steps.
            core.step_count = start + age;
            core.species().unwrap().field.upload(&core.queue, &zeros, 8);
            core.velocity.upload(&core.queue, &zeros, 8);
            core.step();
            let expected = mirror(
                &grid,
                &empty,
                &empty,
                &sources,
                [Palette::Magnesium, Palette::Neutral],
                age as usize,
            );
            let actual = read(&core, &core.species().unwrap().field);
            let error = actual
                .iter()
                .zip(&expected)
                .map(|(gpu, cpu)| (gpu[3] - cpu[3]).abs())
                .fold(0., f64::max);
            println!("start={start} age={age} max white error={error:.6}");
            worst = worst.max(error);
        }
    }
    assert!(
        worst < 0.002,
        "écart maximal du flash avec le miroir : {worst}"
    );
}
