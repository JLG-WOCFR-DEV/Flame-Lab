use flame_core::{
    cpu::{self, brushes},
    grid::{Grid, Tier},
    recipe::{self, Brush},
};
use serde_json::Value;
fn cases() -> Value {
    serde_json::from_str(include_str!("../assets/sim-cases.json")).unwrap()
}
fn close(a: f64, b: f64, e: f64) {
    assert!(
        a.is_finite() && (a - b).abs() <= e * (1.0 + b.abs()),
        "{a} != {b}"
    );
}
fn array(v: &Value) -> [f64; 3] {
    std::array::from_fn(|i| v[i].as_f64().unwrap())
}
#[test]
fn committed_exports_match_ts() {
    let status = std::process::Command::new("node")
        .args(["scripts/rust/export.mjs", "--check"])
        .current_dir(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .status()
        .unwrap();
    assert!(
        status.success(),
        "TS fixtures have drifted; npm run rust:export"
    );
}
#[test]
fn all_recipe_grids_and_actual_ts_dispatch_counts() {
    for c in cases()["grids"].as_array().unwrap() {
        let tier: Tier = serde_json::from_value(c["tier"].clone()).unwrap();
        let p = recipe::get(c["recipe"].as_str().unwrap()).unwrap();
        let g = p.grid(tier);
        assert_eq!(serde_json::json!(g.dims), c["dims"]);
        close(g.cell_size, cpu::number(c, "cellSize"), 1e-14);
        assert_eq!(
            g.dispatches_per_step() as u64,
            c["dispatches"].as_u64().unwrap()
        );
        assert!(g.levels().len() >= 4);
    }
    assert!(Grid::new(Tier::M, 0.0, [1.0; 3]).is_err());
    assert!(Grid::new(Tier::M, 1.0, [f64::NAN, 1.0, 1.0]).is_err());
    assert!(recipe::get("absent").is_err());
    for d in [[1, 2, 1], [3, 6, 3], [8, 5, 4], [2, 4, 2]] {
        assert_eq!(flame_core::grid::coarse_sweeps(d) % 2, 0);
    }
}
#[test]
fn reaction_abuse_cooling_and_parcel() {
    let cases = cases();
    for c in cases["reactions"].as_array().unwrap() {
        let cell = std::array::from_fn(|i| c["cell"][i].as_f64().unwrap());
        let got = cpu::react(cell, &c["params"], cpu::number(c, "dt"));
        for (i, v) in got.iter().enumerate() {
            assert!(*v >= 0.0);
            close(*v, c["expected"][i].as_f64().unwrap(), 1e-11);
            if i < 3 {
                assert!(*v <= 4.0);
            }
        }
    }
    for c in cases["cooling"].as_array().unwrap() {
        let heat = cpu::number(c, "heat");
        let got = heat / (1.0 + 3.0 * heat.powi(3) * cpu::number(c, "dt")).cbrt();
        close(got, cpu::number(c, "expected"), 1e-12);
    }
    let default = &cases["reactions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["recipe"] == "default")
        .unwrap()["params"];
    let mut cell = [1.0, 0.6, 0.0, 0.0];
    for expected in cases["parcel"].as_array().unwrap() {
        cell = cpu::react(cell, default, 1.0 / 60.0);
        for (i, key) in ["fuel", "heat", "soot", "reaction"].iter().enumerate() {
            close(cell[i], cpu::number(expected, key), 1e-11);
        }
    }
    let mut isolated = default.clone();
    for k in [
        "radiativeCooling",
        "linearCooling",
        "fuelDissipation",
        "sootDissipation",
        "sootOxidation",
    ] {
        isolated[k] = Value::from(0);
    }
    let out = cpu::react([1.0, 1.5, 0.0, 0.0], &isolated, 1.0 / 60.0);
    let burned = 1.0 - out[0];
    assert!(burned > 0.0);
    close(
        out[1],
        1.5 + cpu::number(default, "heatRelease") * burned,
        1e-12,
    );
    close(out[2], cpu::number(default, "sootYield") * burned, 1e-12);
    close(out[3], burned * 60.0, 1e-12);
}
#[test]
fn emitters_pack_shapes_and_solid_masks() {
    let cases = cases();
    for c in cases["brushes"].as_array().unwrap() {
        let b: Brush = serde_json::from_value(c["brush"].clone()).unwrap();
        let p = array(&c["point"]);
        close(
            brushes::distance(b.shape, b.a, b.b, b.radius, p),
            cpu::number(c, "distance"),
            1e-12,
        );
        close(brushes::weight(&b, p), cpu::number(c, "weight"), 1e-12);
        close(brushes::power(&b), cpu::number(c, "power"), 1e-12);
        let packed = brushes::pack(std::slice::from_ref(&b), 1.0 / 60.0).unwrap();
        for (i, v) in packed.iter().enumerate() {
            close(f64::from(*v), c["packed"][i].as_f64().unwrap(), 0.0);
        }
        assert!(brushes::pack(&vec![b; 9], 1.0 / 60.0).is_err());
    }
    for c in cases["solids"].as_array().unwrap() {
        let grid: Grid = serde_json::from_value(c["grid"].clone()).unwrap();
        let recipe = recipe::get(c["recipe"].as_str().unwrap()).unwrap();
        assert_eq!(
            serde_json::json!(brushes::rasterize(&grid, &recipe.solids)),
            c["mask"]
        );
    }
    let sphere = flame_core::recipe::Solid {
        shape: flame_core::recipe::Shape::Sphere,
        a: [0.0, 0.25, 0.0],
        b: [0.0; 3],
        radius: 0.1,
    };
    let grid = Grid::new(Tier::S, 1.0, [1.0, 2.0, 1.0]).unwrap();
    let mask = brushes::rasterize(&grid, &[sphere]);
    let count = mask.iter().filter(|v| **v >= 128).count();
    let expected = 4.0 / 3.0 * std::f64::consts::PI * 0.1_f64.powi(3) / grid.cell_size.powi(3);
    assert!((count as f64 / expected - 1.0).abs() < 0.15);
}
#[test]
fn boundary_ghosts_and_six_cycle_convergence() {
    let cases = cases();
    for c in cases["ghosts"].as_array().unwrap() {
        let point = std::array::from_fn(|i| c["point"][i].as_u64().unwrap() as usize);
        let flags = [
            cpu::number(&c["flags"], "topOpen"),
            cpu::number(&c["flags"], "sidesOpen"),
        ];
        close(
            cpu::prolong(&[1., 2., 3., 4., 5., 6., 7., 8.], [2; 3], point, flags),
            cpu::number(c, "expected"),
            1e-12,
        );
    }
    for c in cases["convergence"].as_array().unwrap() {
        let d = std::array::from_fn(|i| c["dims"][i].as_u64().unwrap() as usize);
        let n = d.iter().product();
        let mut solid = vec![0.0; n];
        if c["obstacle"] == true {
            for z in 0..d[2] {
                for y in 0..d[1] {
                    for x in 0..d[0] {
                        if y < d[1] / 8
                            && (x as f64 - d[0] as f64 / 2.0).abs() < d[0] as f64 / 5.0
                            && (z as f64 - d[2] as f64 / 2.0).abs() < d[2] as f64 / 10.0
                        {
                            solid[x + d[0] * (y + d[1] * z)] = 1.0;
                        }
                    }
                }
            }
        }
        let mut states = cpu::hierarchy(d, &solid);
        let mut seed = 7_u32;
        for (i, v) in states[0].rhs.iter_mut().enumerate() {
            if solid[i] > 0.0 {
                continue;
            }
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            *v = (f64::from(seed) / 4294967296.0 * 2.0 - 1.0) as f32;
        }
        let flags = [
            cpu::number(&c["flags"], "topOpen"),
            cpu::number(&c["flags"], "sidesOpen"),
        ];
        let h = 1.0 / d[1] as f64;
        let mut previous = 0.0;
        let mut first = 0.0;
        for cycle in 0..=6 {
            if cycle > 0 {
                cpu::v_cycle(&mut states, h, flags);
            }
            let r = cpu::residual(&states[0], h, flags);
            let values = r
                .iter()
                .zip(&solid)
                .filter(|(_, s)| **s < 0.999)
                .map(|(v, _)| f64::from(*v).powi(2))
                .collect::<Vec<_>>();
            let rms = (values.iter().sum::<f64>() / values.len() as f64).sqrt();
            close(rms, c["residuals"][cycle].as_f64().unwrap(), 1e-6);
            if cycle == 0 {
                first = rms;
            }
            if cycle > 1 {
                assert!(rms / previous < 0.35);
            }
            if cycle == 6 {
                assert!(rms < first * 1e-2);
            }
            previous = rms;
        }
    }
}

#[test]
fn catalog_corruption_is_rejected() {
    let source = include_str!("../assets/recipes.json");
    let value: Value = serde_json::from_str(source).unwrap();
    assert!(recipe::decode_catalog("{").is_err());
    for key in ["schema", "recipes"] {
        let mut broken = value.clone();
        broken.as_object_mut().unwrap().remove(key);
        assert!(recipe::decode_catalog(&broken.to_string()).is_err());
    }
    let mut future = value.clone();
    future["schema"] = Value::from(2);
    assert!(recipe::decode_catalog(&future.to_string()).is_err());
    for (key, bad) in [
        ("worldHeight", Value::from(0)),
        ("worldHeight", Value::from("NaN")),
    ] {
        let mut broken = value.clone();
        broken["recipes"][0][key] = bad;
        assert!(recipe::decode_catalog(&broken.to_string()).is_err());
    }
    let mut duplicate = value.clone();
    duplicate["recipes"][1]["id"] = duplicate["recipes"][0]["id"].clone();
    assert!(recipe::decode_catalog(&duplicate.to_string()).is_err());
    for (group, key, bad) in [
        ("flow", "wind", serde_json::json!([0, 1])),
        ("combustion", "burnRate", Value::Null),
        ("combustion", "ignitionWidth", Value::from(0)),
        ("render", "exposure", Value::from(1e300)),
        ("render", "lightDirection", serde_json::json!([0, 0, 0])),
        ("camera", "fov", Value::from(180)),
    ] {
        let mut broken = value.clone();
        broken["recipes"][0][group][key] = bad;
        assert!(
            recipe::decode_catalog(&broken.to_string()).is_err(),
            "{group}.{key}"
        );
    }
    let mut kind = value;
    kind["recipes"][0]["brushes"][0]["kind"] = Value::from("missing");
    assert!(recipe::decode_catalog(&kind.to_string()).is_err());
}
#[test]
fn stabilizer_formulas_match_ts() {
    use cpu::stabilizers::{Stabilizers, side_distance, sponge_factor, sponge_ramp, top_distance};
    let c = cases();
    let rows = c["stabilizers"].as_array().unwrap();
    assert!(rows.len() >= 60);
    for row in rows {
        let st = Stabilizers::from_flow(&row["params"]);
        let f = |k: &str| row[k].as_f64().unwrap();
        assert_eq!(st.gate_active(), row["active"].as_bool().unwrap());
        close(
            st.gate(f("heat"), f("source"), f("height")),
            f("gate"),
            1e-6,
        );
        close(
            st.viscosity_weight(f("heat"), f("dt"), f("h")),
            f("viscosity"),
            1e-6,
        );
    }
    // Neutral defaults: no gate, no viscosity, no sponge, except the C49 Bois gate.
    for id in ["bougie", "torche", "brasier", "lance", "fumee"] {
        let neutral = Stabilizers::from_flow(&recipe::get(id).unwrap().flow);
        assert!(!neutral.gate_active(), "{id}");
        assert_eq!(neutral.viscosity_weight(2.0, 1.0 / 60.0, 0.01), 0.0);
        assert_eq!(neutral.sponge_side, 0.0);
        assert_eq!(neutral.sponge_top, 0.0);
    }
    let bois = Stabilizers::from_flow(&recipe::get("bois").unwrap().flow);
    assert!(bois.gate_active());
    assert_eq!(bois.viscosity_weight(2.0, 1.0 / 60.0, 0.01), 0.0);
    assert_eq!((bois.sponge_side, bois.sponge_top), (0.0, 0.0));
    for row in c["sponges"].as_array().unwrap() {
        let to3 =
            |v: &Value| -> [usize; 3] { std::array::from_fn(|i| v[i].as_u64().unwrap() as usize) };
        let (d, cell) = (to3(&row["dims"]), to3(&row["cell"]));
        let f = |k: &str| row[k].as_f64().unwrap();
        close(side_distance(cell, d), f("side"), 0.0);
        close(top_distance(cell, d), f("top"), 0.0);
        let dt = 1.0 / 60.0;
        close(
            sponge_factor(f("rate"), sponge_ramp(f("side"), f("width")), dt),
            f("sideFactor"),
            1e-12,
        );
        close(
            sponge_factor(f("rate"), sponge_ramp(f("top"), 2.0 * f("width")), dt),
            f("topFactor"),
            1e-12,
        );
    }
}
