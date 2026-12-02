use flame_core::{cpu::cabin::Fuel, recipe};
use serde_json::Value;

#[test]
fn ts_vectors_are_current() {
    let source = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../scripts/refonte/c141-cabin.mjs");
    assert!(
        std::process::Command::new("node")
            .arg(source)
            .arg("--check")
            .status()
            .unwrap()
            .success()
    );
}

#[test]
fn native_catalogue_and_wood_match_ts() {
    assert!(recipe::get("cabane").is_err());
    let recipe = recipe::native("cabane").unwrap();
    assert!(!recipe.solids.is_empty());
    let source: Value = serde_json::from_str(include_str!("../assets/native-cabin.json")).unwrap();
    let fuel: Fuel = serde_json::from_value(source["solidFuel"].clone()).unwrap();
    let vectors: Vec<Value> =
        serde_json::from_str(include_str!("../assets/cabin-vectors.json")).unwrap();
    for v in vectors {
        let dt = 1. / 60.;
        let theta = fuel.heat(0.65, v["heat"].as_f64().unwrap(), -0.5, 0.99, dt, 0.02);
        let cell = fuel.pyrolyse(
            v["wood"].as_f64().unwrap(),
            theta,
            0.2,
            v["faces"].as_u64().unwrap() as u32,
            dt,
        );
        for (value, key) in cell.into_iter().zip(["wood", "theta", "emission", "char"]) {
            assert!((value - v["cell"][key].as_f64().unwrap()).abs() < 1e-12);
        }
        let [gas, heat] = fuel.inject(cell[2], dt);
        assert!((gas - v["injection"]["fuel"].as_f64().unwrap()).abs() < 1e-12);
        assert!((heat - v["injection"]["emberHeat"].as_f64().unwrap()).abs() < 1e-12);
    }
}

#[test]
fn collapse_matches_ts() {
    use flame_core::{cpu::cabin::Layout, grid::Tier};
    let grid = recipe::native("cabane").unwrap().grid(Tier::S);
    let layout = Layout::new(&grid);
    let mut wood = layout.reset();
    let mut states = [None; 8];
    let mut mask = layout.occupancy.clone();
    let frames: Vec<Value> =
        serde_json::from_str(include_str!("../assets/cabin-collapse.json")).unwrap();
    let mut history = Vec::new();
    let delayed = std::env::var_os("C141_DELAY_COLLAPSE").is_some();
    let mut previous_sums = layout.initial;
    for (tick, frame) in frames.iter().enumerate() {
        for (i, data) in layout.groups.iter().enumerate() {
            if (tick == 1 && data[1] & 8 != 0)
                || (tick == 2 && data[1] != 0)
                || (tick == 3 && data[2] != 0)
            {
                wood[i] = 0.;
            }
        }
        let sums = layout.sums(&wood, &mask);
        let decision_sums = if delayed { previous_sums } else { sums };
        layout.collapse(&mut states, decision_sums, tick as u32);
        previous_sums = sums;
        for (g, state) in states.iter().enumerate() {
            let expected = frame["sums"][g].as_f64().unwrap();
            assert!((f64::from(sums[g]) - expected).abs() <= 0.001 * expected.max(1.));
            let expected = &frame["states"][g];
            let fall =
                (expected["collapsed"] == 1).then(|| expected["time"].as_u64().unwrap() as u32);
            assert_eq!(*state, fall, "groupe {g}, tick {tick}");
        }
        mask = layout.mask(&wood, &states, 0.02);
        let edges: Vec<_> = (0..mask.len())
            .filter(|&i| (mask[i] > 127) != (i > 0 && mask[i - 1] > 127))
            .collect();
        assert_eq!(serde_json::json!(edges), frame["edges"]);
        history.push(mask[frame["door"].as_u64().unwrap() as usize] > 127);
    }
    assert_eq!(history, [false, true, true, false]);
}
