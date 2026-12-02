use flame_core::cpu::heat_haze::{HazeRay, lookup, march};
use std::path::Path;

#[test]
fn live_c126_vectors() {
    let oracle = std::process::Command::new("node")
        .current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .arg("scripts/refonte/c139-oracle.mjs")
        .output()
        .unwrap();
    assert!(
        oracle.status.success(),
        "{}",
        String::from_utf8_lossy(&oracle.stderr)
    );
    let corpus: serde_json::Value = serde_json::from_slice(&oracle.stdout).unwrap();
    let check = |values: &[f64], expected: &serde_json::Value| {
        let expected = expected.as_array().unwrap();
        assert_eq!(values.len(), expected.len());
        for (a, b) in values.iter().zip(expected) {
            assert!((a - b.as_f64().unwrap()).abs() < 1e-9);
        }
    };
    for v in corpus["rays"].as_array().unwrap() {
        let ray = HazeRay {
            origin: [v["x"].as_f64().unwrap(), 0.3, 3.],
            direction: [0., 0., -1.],
            forward: [0., 0., -1.],
            right: [1., 0., 0.],
            up: [0., 1., 0.],
            box_min: [0.; 3],
            box_size: [1.; 3],
            cell_size: 1. / 32.,
            scene_t: v["sceneT"].as_f64().unwrap(),
        };
        let output = march(&ray, |[u, vv, w]| {
            v["temp"].as_f64().unwrap() * (0.1 + u * u + w * vv)
        });
        check(&output, &v["field"]);
    }
    for v in corpus["lookups"].as_array().unwrap() {
        let uv = serde_json::from_value(v["uv"].clone()).unwrap();
        let result = lookup(
            [24., -12., 6., 3.],
            v["gain"].as_f64().unwrap(),
            [1., 2.],
            uv,
            0.1,
            |[x, _]| match v["mode"].as_str().unwrap() {
                "clear" => 8.,
                "own" => 1.,
                "ramp" => 1.95,
                "land" if x < 0.502 => 1.,
                "land" => 8.,
                _ => unreachable!(),
            },
        );
        check(&result, &v["lookup"]);
    }
}

#[test]
fn deviation_and_lookup_bind_no_storage_texture() {
    use flame_core::{grid::Tier, pipeline::shader_sources, recipe};
    let mut source = shader_sources(&recipe::get("bois").unwrap().grid(Tier::M))[2].clone();
    source.push_str(include_str!("../shaders/heat_haze.wgsl"));
    let shader = naga::front::wgsl::parse_str(&source).unwrap();
    let info = naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    )
    .validate(&shader)
    .unwrap();
    for name in ["heat_deviation", "hazed_composite"] {
        let index = shader
            .entry_points
            .iter()
            .position(|p| p.name == name)
            .unwrap();
        assert_eq!(
            shader.entry_points[index].stage,
            naga::ShaderStage::Fragment
        );
        let used = info.get_entry_point(index);
        assert!(
            shader
                .global_variables
                .iter()
                .all(|(h, v)| used[h].is_empty()
                    || !matches!(
                        shader.types[v.ty].inner,
                        naga::TypeInner::Image {
                            class: naga::ImageClass::Storage { .. },
                            ..
                        }
                    ))
        );
    }
}
