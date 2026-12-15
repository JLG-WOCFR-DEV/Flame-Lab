//! Double-precision oracle. The measurement reads completed frames only.
use crate::{
    context,
    cpu::native_look::regime_emission as source,
    field::Field,
    grid::{Grid, Tier},
    recipe,
    render::{CameraPose, NativeLook},
    sim::VolumetricCore,
    species::tests::{bytes, device, read, scene, wait},
};
use half::f16;
use std::path::Path;

type Cell = [f64; 4]; // heat, soot, reaction, oxygen deficit

const CELLS: [Cell; 4] = [
    [1.5, 0.015625, 1., 0.],
    [1.5, 0.015625, 1., 1.],
    [1.5, 0.25, 1., 0.],
    [0., 0.125, 0., 0.],
];

#[test]
fn continuous_emission_and_neutral_reference() {
    let (p, _) = NativeLook::split(recipe::native("bois").unwrap().render).unwrap();
    let [blue, depleted, rich, dark] = CELLS.map(|cell| source(cell, &p, 1.));
    assert!(
        blue[2] > blue[0] && depleted[0] > depleted[2] && rich[0] > rich[1] && rich[1] > rich[2]
    );
    assert_eq!(dark, [0.; 3]);
    // Compare to the existing C40 CPU reference at the first LUT texel.
    let mut neutral = p.clone();
    neutral.kelvin_base = 800.;
    neutral.kelvin_per_heat = 0.;
    let params = serde_json::to_value(&neutral).unwrap();
    for cell in CELLS {
        let expected = crate::cpu::emission(cell[0], cell[1], cell[2], &params);
        let got = source(cell, &neutral, 0.);
        for k in 0..3 {
            assert!((got[k] - expected[k]).abs() < 1e-5);
        }
    }
    let mut max_jump = 0f64;
    let mut previous = source(CELLS[0], &p, 1.);
    for i in 1..=4096 {
        let t = f64::from(i) / 4096.;
        let c = [1.5, 0.015625 + 0.25 * t, 1. - t, t];
        let next = source(c, &p, 1.);
        for k in 0..3 {
            max_jump = max_jump.max((next[k] - previous[k]).abs());
        }
        previous = next;
    }
    println!("maximum RGB increment {max_jump}");
    assert!(max_jump < 0.02);
}

#[test]
#[ignore = "Metal TCP 47391, regimes, species and smoke irradiance on"]
fn two_zones_match_mirror() {
    let _lock = context::campaign_lock().unwrap();
    let (d, q) = device();
    let mut r = recipe::native("bois").unwrap();
    r.select_native(&serde_json::Value::Null).unwrap();
    r.solids.clear();
    r.brushes.clear();
    let strength = f64::from(
        recipe::native_catalogue()
            .iter()
            .find(|r| r.id == "bois")
            .unwrap()
            .flame_regime,
    );
    let g = Grid::with_dims(Tier::M, r.world_height, [32, 16, 8]).unwrap();
    let mut core = VolumetricCore::with_native_grid(
        d.clone(),
        q,
        wgpu::TextureFormat::Rgba8Unorm,
        r,
        g.clone(),
    )
    .unwrap();
    scene(&mut core, "detailed");
    core.set_ember_rate(0.).unwrap();
    core.set_camera_pose(CameraPose {
        position: [0., g.world_size[1] * 0.5, g.world_size[0] * 1.2],
        target: [0., g.world_size[1] * 0.5, 0.],
        fov: 38.,
    })
    .unwrap();
    core.set_render_params(&serde_json::json!({"fireGlow":0,"edgeFade":0,"sharpen":0,
        "detailAmplitude":0,"lightColor":[0,0,0],"ambientColor":[0,0,0]}))
        .unwrap();
    let upload = |field: &Field, value: fn(usize, Cell) -> [f64; 4]| {
        let data: Vec<_> = (0..g.cell_count)
            .map(|i| {
                let zone = (i % 32) / 8;
                value(zone, CELLS[zone]).map(|v| f16::from_f64(v).to_bits())
            })
            .collect();
        field.upload(&core.queue, bytemuck::cast_slice(&data), 8);
    };
    upload(&core.scalars, |_, [h, s, r, _]| [0., h, s, r]);
    upload(&core.velocity, |_, c| [0., 0., 0., c[3]]);
    upload(&core.species().unwrap().field, |zone, _| {
        [0., if zone == 2 { 0.25 } else { 0. }, 0., 0.]
    });
    core.frame(None, false, true, None);
    let p = core.render.params();
    let mut rgb = CELLS.map(|c| source(c, p, strength));
    let peak = rgb[2].into_iter().fold(0., f64::max);
    rgb[2] = rgb[2].map(|v| v * 0.75);
    rgb[2][1] += peak * 0.25;
    for (field, block) in [
        (&core.decor_light().unwrap().emission, 2usize),
        (core.render.smoke_injection().unwrap(), 4),
    ] {
        let mut worst = 0f64;
        for (i, pixel) in read(&core, field).iter().enumerate() {
            let zone = (i % (32 / block)) * block / 8;
            let tau = CELLS[zone][1] * p.soot_extinction * block as f64 * g.cell_size;
            for (v, base) in pixel.iter().zip(rgb[zone]) {
                let expected = base * (-(-tau).exp_m1()) / tau;
                worst = worst.max((v - expected).abs() / expected.max(0.01));
            }
        }
        println!("light block {block} max relative error {worst}");
        assert!(worst < 0.005, "local source diverged from CPU mirror");
    }
    // For a homogeneous ray with no scatter, radiance = source * alpha / sigma.
    let image = core.render.volume_field();
    let width = image.texture.width() as usize;
    let height = image.texture.height() as usize;
    let pixels = read(&core, image);
    let mut matches = [0usize; 4];
    for pixel in &pixels[(height / 2) * width..(height / 2 + 1) * width] {
        if pixel[3] < 0.008 {
            continue;
        }
        for zone in 0..4 {
            let sigma = CELLS[zone][1] * p.soot_extinction;
            if (0..3).all(|k| {
                (pixel[k] * sigma / pixel[3] - rgb[zone][k]).abs() < 0.015 * rgb[zone][k].max(0.1)
            }) {
                matches[zone] += 1;
            }
        }
    }
    println!("homogeneous pixels matching RGB/opacity across the central ray row {matches:?}");
    assert!(matches.iter().all(|n| *n > 4));
    // Counterfactual: restore air only. The first two zones have identical scalars.
    let decor = |c: &VolumetricCore| read(c, &c.decor_light().unwrap().emission);
    let before = decor(&core);
    let gap = (before[0][2] - before[4][2]).abs();
    let air = vec![[0u16; 4]; g.cell_count];
    core.velocity
        .upload(&core.queue, bytemuck::cast_slice(&air), 8);
    core.frame(None, false, true, None);
    let after = decor(&core);
    println!(
        "equal-soot zones, blue-channel gap {gap} -> {}",
        (after[0][2] - after[4][2]).abs()
    );
    assert!(gap > 0.1);
    assert_eq!(after[0], after[4]);
    assert_eq!(before[0], after[0]);
    let lit_volume = read(&core, core.render.volume_field());
    assert_eq!(core.render.ray.glow_gains(0.5), [0., 0.5]);
    core.render.set_smoke_irradiance(&d, false);
    assert_eq!(core.render.ray.glow_gains(0.5), [0.5, 0.]);
    core.frame(None, false, true, None);
    // With zero scattering gain, changing collectors keeps the emitted image.
    let plain_volume = read(&core, core.render.volume_field());
    let worst = lit_volume
        .iter()
        .zip(plain_volume)
        .flat_map(|(a, b)| a.iter().zip(b).map(|(x, y)| (x - y).abs()))
        .fold(0., f64::max);
    println!("zero scattering gain, max HDR change across collectors {worst}");
    assert!(worst < 0.005);
}

#[test]
#[ignore = "Apple M4, Metal TCP 47391, paired by FLAME_C153_ROUND across on/off invocations"]
fn measure_catalogue_frames() {
    assert_eq!(
        std::process::Command::new("sysctl")
            .args(["-n", "machdep.cpu.brand_string"])
            .output()
            .unwrap()
            .stdout,
        b"Apple M4\n"
    );
    let _lock = context::campaign_lock().unwrap();
    let (d, q) = device();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C153/a");
    std::fs::create_dir_all(&root).unwrap();
    let round = std::env::var("FLAME_C153_ROUND").unwrap_or_else(|_| "0".into());
    let mode = if recipe::flame_regime("bois") > 0. {
        "on"
    } else {
        "off"
    };
    for id in ["bois", "brasier", "bougie", "fumee"] {
        let mut r = recipe::native(id).unwrap();
        r.select_native(&serde_json::Value::Null).unwrap();
        if id == "bougie" {
            r.combustion["oxygenDemand"] = 0.005.into();
            r.combustion["oxygenMix"] = 1.into();
        }
        let grid = r.grid(Tier::M);
        let mut c = VolumetricCore::with_native_grid(
            d.clone(),
            q.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            r,
            grid,
        )
        .unwrap();
        scene(&mut c, "detailed");
        for _ in 0..60 {
            c.frame(None, true, false, None);
        }
        wait(&d);
        let start = std::time::Instant::now();
        for i in 0..24 {
            c.frame(Some(i), true, false, None);
        }
        wait(&d);
        let ms = start.elapsed().as_secs_f64() * 1000. / 24.;
        c.resolve_timestamps(24);
        let data = bytes(&d, &c.timestamps.query_read);
        let gpu: Vec<_> = data
            .as_chunks::<{ context::TIMESTAMP_STRIDE as usize * 8 }>()
            .0
            .iter()
            .take(24)
            .map(|row| {
                let tick =
                    |i: usize| u64::from_le_bytes(row[i * 8..(i + 1) * 8].try_into().unwrap());
                let end = tick(context::QUERIES_PER_FRAME as usize - 1);
                assert!(end > tick(0) && tick(0) > 0);
                (end - tick(0)) as f64 * f64::from(q.get_timestamp_period()) / 1e6
            })
            .collect();
        let image = bytes(&d, &c.copy_image());
        let file = root.join(format!("{id}-{mode}.rgba"));
        if round == "0" {
            std::fs::write(file, &image).unwrap();
            let scalars = read(&c, &c.scalars);
            let velocity = read(&c, &c.velocity);
            let mut reaction = 0.;
            let mut available = 0.;
            for (s, v) in scalars.iter().zip(&velocity) {
                reaction += s[3];
                available += s[3] * (1. - v[3]);
            }
            if id == "bougie" {
                println!(
                    "Bougie: reaction-weighted available oxygen {}",
                    available / reaction
                );
                assert!(reaction > 0. && available / reaction > 0.8);
            }
            for (name, data) in [("scalars", scalars), ("velocity", velocity)] {
                let packed: Vec<_> = data
                    .iter()
                    .map(|p| p.map(|v| f16::from_f64(v).to_bits()))
                    .collect();
                std::fs::write(
                    root.join(format!("{id}-{mode}-{name}.rgba16f")),
                    bytemuck::cast_slice(&packed),
                )
                .unwrap();
            }
        } else {
            assert!(
                std::fs::read(file).unwrap() == image,
                "fixed-step replay {id} {mode}"
            );
        }
        let row = serde_json::json!({"id":id,"mode":mode,"round":round,"hostMs":ms,"gpuMs":gpu});
        std::fs::write(
            root.join(format!("{id}-{mode}-{round}.json")),
            row.to_string(),
        )
        .unwrap();
    }
}

#[test]
fn specialized_shaders_validate() {
    let grid = recipe::native("bois").unwrap().grid(Tier::M);
    let ray = &crate::pipeline::shader_sources(&grid)[2];
    let lighting = format!(
        "{}\n{}",
        crate::render::decor_light::SHADER,
        include_str!("../../../shaders/irradiance.wgsl")
    );
    for species in [false, true] {
        for code in [
            super::ray_shader(ray.clone(), species, 0.88),
            super::light_shader(&lighting, species, 0.88),
        ] {
            let module = naga::front::wgsl::parse_str(&code)
                .unwrap_or_else(|e| panic!("{}", e.emit_to_string(&code)));
            naga::valid::Validator::new(
                naga::valid::ValidationFlags::all(),
                naga::valid::Capabilities::all(),
            )
            .validate(&module)
            .unwrap_or_else(|e| panic!("{}", e.emit_to_string(&code)));
        }
    }
}
