#![cfg(not(target_arch = "wasm32"))]
use flame_core::{
    cpu::decor_light::*,
    recipe,
    render::{
        FlameRenderParams,
        decor_light::{SHADER, reference_gain},
    },
};
use serde_json::{Value, json};
use std::process::Command;

fn close(actual: Value, expected: &Value) {
    match actual {
        Value::Array(values) => {
            assert_eq!(values.len(), expected.as_array().unwrap().len());
            for (v, e) in values.into_iter().zip(expected.as_array().unwrap()) {
                close(v, e);
            }
        }
        Value::Object(map) => {
            assert_eq!(map.len(), expected.as_object().unwrap().len());
            for (k, v) in map {
                close(v, &expected[&k]);
            }
        }
        Value::Number(v) => {
            let a = v.as_f64().unwrap();
            let e = expected.as_f64().unwrap();
            assert!((a - e).abs() <= 1e-8 * (1. + e.abs()), "{a} versus {e}");
        }
        other => assert_eq!(&other, expected),
    }
}
#[test]
fn live_c125_mirrors() {
    let output = Command::new("node")
        .current_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."))
        .arg("scripts/refonte/c138-oracle.mjs")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let oracle: Value = serde_json::from_slice(&output.stdout).unwrap();
    let p: FlameRenderParams =
        FlameRenderParams::from_value(recipe::get("bois").unwrap().render).unwrap();
    for test in oracle["emissions"].as_array().unwrap() {
        let cells: Vec<V3> = serde_json::from_value(test["cells"].clone()).unwrap();
        let [r, g, b, s] = emission(&cells, 0.08, &p);
        close(json!({"rgb":[r,g,b],"solid":s}), &test["value"]);
    }
    let c = cluster(|p| {
        std::array::from_fn(|a| {
            if p[a] == a + 1 {
                0.25 * (a + 1) as f64
            } else {
                0.
            }
        })
    });
    close(json!(c), &oracle["cluster"]);
    let clusters: Vec<_> = (0..128)
        .map(|i| Cluster {
            rgb: c.rgb.map(|v| v * f64::from(i % 5)),
            luma: f64::from(i % 5),
            ..c
        })
        .collect();
    let list = light_list(&clusters);
    assert_eq!(json!(list), oracle["list"]);
    let dims = [16, 32, 16];
    let wall = |p: [usize; 3]| if p[0] == 8 { 0.25 } else { 0. };
    for test in oracle["paths"].as_array().unwrap() {
        let v = visibility(
            wall,
            serde_json::from_value(test["from"].clone()).unwrap(),
            serde_json::from_value(test["to"].clone()).unwrap(),
            dims,
            4,
        );
        close(json!(v), &test["value"]);
    }
    for test in oracle["gathers"].as_array().unwrap() {
        let cell = serde_json::from_value(test["cell"].clone()).unwrap();
        close(
            json!(gather(cell, dims, 4, 0.08, &clusters, &list, wall)),
            &test["value"],
        );
    }
    for test in oracle["surfaces"].as_array().unwrap() {
        let pos = serde_json::from_value(test["position"].clone()).unwrap();
        let s = surface(pos, [0., 1., 0.], [0.; 3], dims, 0.08, 2., |p| Receiver {
            fluence: p.map(|x| 1. + x),
            direction: [0.6, 0.2, -0.1],
            distance: 0.7,
        });
        close(json!(s), &test["value"]);
    }
    for (id, gain) in oracle["gains"].as_object().unwrap() {
        assert_eq!(f64::from(reference_gain(id)), gain.as_f64().unwrap());
    }
}

#[test]
fn storage_bindings_of_each_entry() {
    let m = naga::front::wgsl::parse_str(SHADER)
        .unwrap_or_else(|e| panic!("{}", e.emit_to_string(SHADER)));
    let info = naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    )
    .validate(&m)
    .unwrap();
    let counts: Vec<_> = m
        .entry_points
        .iter()
        .enumerate()
        .map(|(i, entry)| {
            let f = info.get_entry_point(i);
            (
                entry.name.as_str(),
                m.global_variables
                    .iter()
                    .filter(|(h, v)| {
                        !f[*h].is_empty()
                            && matches!(
                                m.types[v.ty].inner,
                                naga::TypeInner::Image {
                                    class: naga::ImageClass::Storage { .. },
                                    ..
                                }
                            )
                    })
                    .count(),
            )
        })
        .collect();
    assert_eq!(
        counts,
        [
            ("blocks", 1),
            ("clusters", 2),
            ("rank_lights", 1),
            ("receivers", 2)
        ]
    );
}
