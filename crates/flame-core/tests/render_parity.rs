use flame_core::{
    grid::{Grid, Tier},
    render::*,
    render_cpu::*,
};
use serde_json::Value;
fn cases() -> Value {
    // Exported tooling fixture, not an embedded runtime resource. The export's
    // --check below detects any drift against the untouched TS source.
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../scripts/rust/render-cases.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}
fn decode<T: serde::de::DeserializeOwned>(v: &Value) -> T {
    serde_json::from_value(v.clone()).unwrap()
}
fn n(v: &Value, k: &str) -> f64 {
    v[k].as_f64().unwrap()
}
fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-9 * (1. + b.abs()), "{a} != {b}");
}
#[test]
fn ts_exports_are_current() {
    let status = std::process::Command::new("node")
        .current_dir(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .args(["scripts/rust/render-export.mjs", "--check"])
        .status()
        .unwrap();
    assert!(status.success());
}
#[test]
fn shading_lut_and_temporal_match_ts() {
    let c = cases();
    for v in c["emission"].as_array().unwrap() {
        let a =
            flame_core::cpu::emission(n(v, "heat"), n(v, "soot"), n(v, "reaction"), &v["params"]);
        let b: [f64; 3] = decode(&v["expected"]);
        for i in 0..3 {
            close(a[i], b[i]);
        }
    }
    for v in c["phases"].as_array().unwrap() {
        close(
            flame_core::cpu::phase(n(v, "c"), n(v, "g")),
            n(v, "expected"),
        );
    }
    for v in c["temporal"].as_array().unwrap() {
        let a = temporal(
            decode(&v["current"]),
            decode(&v["previous"]),
            &decode::<Vec<[f64; 4]>>(&v["taps"]),
            n(v, "blend"),
        );
        let b: [f64; 4] = decode(&v["expected"]);
        for i in 0..4 {
            close(a[i], b[i]);
        }
    }
    let current = [5., 3., 1., 0.1];
    assert_eq!(temporal(current, [f64::NAN; 4], &[], 0.), current);
    for b in [f64::NAN, f64::INFINITY, -1.] {
        assert_eq!(bounded_blend(b), 0.);
    }
    let mut previous = [1., 1., 1., 0.5];
    let mut raw = 0.;
    let mut filtered = 0.;
    let mut taps = [[0.; 4]; 9];
    taps[0] = [2., 2., 2., 1.];
    for f in 0..100 {
        let v = if f % 2 == 0 { 0.8 } else { 1.2 };
        previous = temporal([v, v, v, 0.5], previous, &taps, 0.8);
        if f >= 20 {
            raw += (v - 1.).powi(2);
            filtered += (previous[0] - 1.).powi(2);
        }
    }
    assert!(filtered < raw * 0.02);
    previous = [0.; 4];
    for frame in 1..=8 {
        previous = temporal([1., 1., 1., 0.5], previous, &taps, 0.8);
        close(previous[0], 1. - 0.8_f64.powi(frame));
    }
}
#[test]
fn history_admission_matches_ts() {
    let grid = Grid::with_dims(Tier::S, 2., [16, 32, 16]).unwrap();
    let mut h = TemporalHistory::default();
    for v in cases()["histories"].as_array().unwrap() {
        close(
            h.update(
                decode(&v["matrix"]),
                [
                    v["width"].as_u64().unwrap() as u32,
                    v["height"].as_u64().unwrap() as u32,
                ],
                n(v, "time"),
                n(v, "blend"),
                v["reduced"].as_bool().unwrap(),
                &grid,
            ),
            n(v, "expected"),
        );
    }
    h.reset();
    assert_eq!(h.update([0.; 16], [640, 450], 1., 0.8, false, &grid), 0.);
}
#[test]
fn occupancy_and_traversal_match_ts() {
    let c = cases();
    let p: FlameRenderParams = decode(&c["defaults"]);
    let d = [17, 13, 9];
    let count = d.iter().product();
    let mut s = vec![[0.; 4]; count];
    let mut solid = vec![0; count];
    s[count - 1][1] = 1.;
    solid[0] = 255;
    let raw = occupancy(&s, &solid, d, 0.1, &p);
    assert_eq!(raw, decode::<Vec<f64>>(&c["occupancy"]["raw"]));
    assert_eq!(
        dilate(&raw, [5, 4, 3]),
        decode::<Vec<f64>>(&c["occupancy"]["dilated"])
    );
    assert_eq!(raw.iter().sum::<f64>(), 2.);
    for (index, sum) in [(62, 27.), (0, 8.)] {
        let mut input = vec![0.; 125];
        input[index] = 1.;
        assert_eq!(dilate(&input, [5; 3]).iter().sum::<f64>(), sum);
    }
    for v in c["exits"].as_array().unwrap() {
        close(
            cell_exit(decode(&v["p"]), decode(&v["d"])),
            n(v, "expected"),
        );
    }
    for v in c["skips"].as_array().unwrap() {
        assert_eq!(
            skipped_samples(n(v, "distance"), 0.13, 1.),
            v["expected"].as_u64().unwrap() as u32
        );
    }
    for v in c["visibility"].as_array().unwrap() {
        assert_eq!(
            visible(n(v, "h"), n(v, "s"), n(v, "r"), 0.02, &p),
            v["expected"].as_bool().unwrap()
        );
    }
    for a in [7., -7.] {
        assert!(
            p.patched(&serde_json::json!({"detailAmplitude":a}))
                .unwrap()
                .skip()
        );
    }
    assert!(
        !p.patched(&serde_json::json!({"detailAmplitude":7.01}))
            .unwrap()
            .skip()
    );
    let dark = p
        .patched(&serde_json::json!({"sootExtinction":0,"blueStrength":0}))
        .unwrap();
    assert!(!visible(0., 4., 4., 0.02, &dark));
    for direction in [[1., 0., 0.], [-1., 0., 0.], [1., 0.7, -0.4]] {
        let mut sample = 0;
        let mut iterations = 0;
        while sample < 96 {
            let t = (f64::from(sample) + 0.37) * 0.13;
            let position = std::array::from_fn(|i| [0.2, 1.2, 2.2][i] + direction[i] * t);
            if position.iter().any(|v| !(0.0..10.).contains(v)) {
                break;
            }
            let distance = cell_exit(position, direction);
            let count = skipped_samples(distance, 0.13, 1.);
            assert!(count >= 1 && f64::from(count) * 0.13 > distance);
            sample += count;
            iterations += 1;
            assert!(iterations <= 96 + 10 * 3);
        }
    }
}
#[test]
fn camera_projection_rays_and_picking_match_three() {
    for v in cases()["cameras"].as_array().unwrap() {
        let mut camera = Camera::new(decode(&v["pose"]), n(v, "height"), [1280, 900]).unwrap();
        camera.set_framing_offset(n(v, "offset"));
        let actual = camera.view_projection();
        let expected: [f64; 16] = decode(&v["matrix"]);
        for i in 0..16 {
            close(actual[i], expected[i]);
        }
        let grid = flame_core::recipe::get(v["recipe"].as_str().unwrap())
            .unwrap()
            .grid(Tier::M);
        for pick in v["picks"].as_array().unwrap() {
            let ndc = decode(&pick["ndc"]);
            let a = camera.ray(ndc);
            let b: [f64; 3] = decode(&pick["direction"]);
            for i in 0..3 {
                close(a[i], b[i]);
            }
            let hit = camera.pick_world(ndc, &grid).unwrap();
            let expected: [f64; 3] = decode(&pick["point"]);
            for i in 0..3 {
                close(
                    hit[i],
                    expected[i].clamp(grid.origin()[i], grid.origin()[i] + grid.world_size[i]),
                );
            }
        }
    }
}
#[test]
fn bloom_and_kirchhoff_are_unclipped_and_use_reference_weights() {
    for v in cases()["gaussian"].as_array().unwrap() {
        for (a, b) in gaussian(v["radius"].as_u64().unwrap() as usize)
            .into_iter()
            .zip(decode::<Vec<f64>>(&v["weights"]))
        {
            close(a, b);
        }
    }
    assert_eq!(high_pass([0.5, 0.5, 0.5, 0.5], 0.6), [0.; 4]);
    assert_eq!(high_pass([2., 2., 2., 0.5], 0.6), [2., 2., 2., 0.5]);
    close(bloom_sum([[1.; 4]; 5], 0.45, 0.6)[0], 1.8);
    let (radiance, t) = integrate([0.; 3], 1., [20., 10., 5.], 4., 0.25);
    close(t, (-1f64).exp());
    close(radiance[0], 5. * (1. - t));
    assert!(radiance[0] > 1.);
    let (_, t) = integrate([0.; 3], 1., [1.; 3], 0., 1.);
    assert_eq!(t, 1.);
}
#[test]
fn partial_params_are_atomic_and_complete() {
    let p: FlameRenderParams = decode(&cases()["defaults"]);
    for patch in [
        serde_json::json!({"unknown":1}),
        serde_json::json!({"lightDirection":[0,0,0]}),
        serde_json::json!({"renderScale":0}),
        serde_json::json!({"lightSteps":65}),
        serde_json::json!({"exposure":null}),
    ] {
        assert!(p.patched(&patch).is_err());
    }
    let q = p
        .patched(&serde_json::json!({"raySteps":64,"lightSteps":7,"temporalBlend":0}))
        .unwrap();
    assert_eq!(q.ray_steps(), 64);
    assert_eq!(q.light_steps(), 7);
    assert_eq!(q.blue_color, p.blue_color);
    assert_eq!(p.light_steps(), 16);
}
#[test]
fn all_post_shaders_validate() {
    let source = include_str!("../shaders/render_post.wgsl");
    for radius in [6, 10, 14, 18, 22] {
        let s = source.replace(
            "override RADIUS:u32=6u;",
            &format!("const RADIUS:u32={radius}u;"),
        );
        let module =
            naga::front::wgsl::parse_str(&s).unwrap_or_else(|e| panic!("{}", e.emit_to_string(&s)));
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .unwrap();
    }
    let motion = concat!(
        include_str!("../shaders/render_post.wgsl"),
        include_str!("../shaders/temporal_motion.wgsl")
    );
    let module = naga::front::wgsl::parse_str(motion)
        .unwrap_or_else(|e| panic!("{}", e.emit_to_string(motion)));
    naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    )
    .validate(&module)
    .unwrap();
}

#[test]
fn temporal_reprojection_matches_tsl() {
    let grid = Grid::with_dims(Tier::S, 2., [16, 32, 16]).unwrap();
    let size = [640, 450];
    let mut camera = Camera::new(
        CameraPose {
            position: [1.7, 1.3, 3.8],
            target: [0., 1., 0.],
            fov: 42.,
        },
        2.,
        size,
    )
    .unwrap();
    let mut history = TemporalHistory::default();
    let mut previous = camera.view_projection();
    // Values from temporalBlend.ts and Three r185, with an unjittered WebGPU camera.
    for (offset, width, time, blend, reduced, expected_weight, reproject) in [
        (0., 640, 0., 0.8, false, 0., false),
        (0.001, 640, 1., 0.8, false, 0.8, false),
        (0.002, 640, 2., 0.8, false, 0.8, true),
        (0.026, 640, 3., 0.8, false, 0.7394321521953867, true),
        (0.25, 640, 4., 0.8, false, 0., false),
        (0.25, 640, 5., 0.8, false, 0.8, false),
        (0.25, 320, 6., 0.8, false, 0., false),
        (0.25, 320, 7., 0.8, true, 0., false),
        (0.25, 320, 8., 0.8, false, 0., false),
        (0.25, 320, 7., 0.8, false, 0., false),
        (0.25, 320, 8., 0., false, 0., false),
        (0.25, 320, 9., 0.8, false, 0., false),
    ] {
        camera.set_framing_offset(offset);
        let current = camera.view_projection();
        let (weight, sampled_matrix) =
            history.update_with_reprojection(current, [width, 450], time, blend, reduced, &grid);
        close(weight, expected_weight);
        assert_eq!(sampled_matrix, reproject.then_some(previous));
        previous = current;
    }
    let mut behind = previous;
    behind[15] = -behind[15];
    assert_eq!(
        history.update_with_reprojection(behind, [320, 450], 10., 0.8, false, &grid),
        (0., None)
    );

    camera.set_framing_offset(0.002);
    let previous = camera.view_projection();
    camera.pose.position = [1.62, 1.35, 3.8];
    camera.pose.target = [0.08, 1.02, 0.];
    camera.set_framing_offset(0.026);
    let inverse = camera.inverse_view_projection();
    for (uv, expected) in [
        ([0.5, 0.5], [0.5161327467517614, 0.518326302816543]),
        ([0.02, 0.1], [0.045382504115511535, 0.12231905899529782]),
    ] {
        let actual = reproject_volume_uv(uv, &inverse, &previous, &grid).unwrap();
        for i in 0..2 {
            close(actual[i], expected[i]);
        }
    }
    assert_eq!(
        reproject_volume_uv([0.5, 0.99], &inverse, &previous, &grid),
        None
    );
    assert_eq!(
        reproject_volume_uv([0.5, 0.5], &inverse, &behind, &grid),
        None
    );
}

#[test]
#[ignore = "Metal sous verrou TCP 47391"]
fn smooth_native_camera_reprojects_history() {
    use flame_core::{context, recipe, sim::Core};
    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let recipe = recipe::native("bougie").unwrap();
    let grid = recipe.grid(Tier::S);
    let mut core = Core::with_native_grid(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        recipe,
        grid,
    )
    .unwrap();
    core.resize(320, 240).unwrap();
    core.set_render_params(&serde_json::json!({"renderScale":1, "temporalBlend":0.8}))
        .unwrap();

    let read = |field: &flame_core::field::Field| {
        let copy = field.copy_to_buffer(&device, &queue, 8);
        let (send, receive) = std::sync::mpsc::channel();
        copy.buffer
            .map_async(wgpu::MapMode::Read, .., move |result| {
                send.send(result).unwrap()
            });
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        receive.recv().unwrap().unwrap();
        let data = copy.unpad(&copy.buffer.get_mapped_range(..).unwrap());
        copy.buffer.unmap();
        data
    };
    let differences = |core: &mut Core| {
        let render = &core.volumetric_mut().unwrap().render;
        let raw = read(render.volume_field());
        assert!(raw.iter().any(|&byte| byte != 0), "Volume témoin vide");
        raw.as_chunks::<8>()
            .0
            .iter()
            .zip(read(render.resolved_field()).as_chunks::<8>().0)
            .filter(|(a, b)| a != b)
            .count()
    };
    for _ in 0..12 {
        core.step();
    }
    core.frame(None, false, false, None);
    assert_eq!(differences(&mut core), 0);
    // Le cadrage translate les coins de 7,2 px, puis de 88,8 px.
    core.set_framing_offset(0.03);
    core.frame(None, false, false, None);
    let smooth = differences(&mut core);
    println!("Translation 7,2 px : {smooth} texels résolus différents de la marche brute");
    assert!(
        smooth > 0,
        "Le mouvement continu doit conserver l’historique"
    );
    core.set_framing_offset(0.4);
    core.frame(None, false, false, None);
    assert_eq!(
        differences(&mut core),
        0,
        "Le saut doit remettre l’historique à zéro"
    );
}
