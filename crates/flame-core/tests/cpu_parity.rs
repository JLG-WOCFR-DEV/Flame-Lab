use flame_core::cpu::*;
use serde_json::Value;
fn cases() -> Value {
    serde_json::from_str(include_str!("../assets/cpu-cases.json")).unwrap()
}
fn scene() -> Value {
    serde_json::from_str(include_str!("../assets/scene.json")).unwrap()
}
fn close(actual: f64, expected: f64, epsilon: f64) {
    assert!(
        actual.is_finite() && (actual - expected).abs() <= epsilon * (1.0 + expected.abs()),
        "{actual} != {expected}"
    );
}
#[test]
fn reaction_matches_ts() {
    for c in cases()["reactions"].as_array().unwrap() {
        let cell = &c["cell"];
        let got = react(
            [
                number(cell, "fuel"),
                number(cell, "heat"),
                number(cell, "soot"),
                number(cell, "reaction"),
            ],
            &scene()["combustion"],
            number(c, "dt"),
        );
        for (i, k) in ["fuel", "heat", "soot", "reaction"].iter().enumerate() {
            close(got[i], number(&c["expected"], k), 1e-11);
        }
    }
}
#[test]
fn shading_matches_ts() {
    let cases = cases();
    for c in cases["shading"].as_array().unwrap() {
        let got = emission(
            number(c, "heat"),
            number(c, "soot"),
            number(c, "reaction"),
            &scene()["render"],
        );
        for (i, v) in got.iter().enumerate() {
            close(*v, c["expected"][i].as_f64().unwrap(), 1e-10);
        }
    }
    for c in cases["phase"].as_array().unwrap() {
        close(
            phase(number(c, "cosTheta"), number(c, "g")),
            number(c, "expected"),
            1e-12,
        );
    }
}
#[test]
fn v_cycle_matches_ts_open_closed_and_obstacles() {
    for c in cases()["pressure"].as_array().unwrap() {
        let dims = std::array::from_fn(|i| c["dims"][i].as_u64().unwrap() as usize);
        let floats = |k: &str| {
            c[k].as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_f64().unwrap() as f32)
                .collect::<Vec<_>>()
        };
        let mut states = hierarchy(dims, &floats("solid"));
        states[0].rhs = floats("rhs");
        let flags = [
            number(&c["flags"], "topOpen"),
            number(&c["flags"], "sidesOpen"),
        ];
        let h = number(c, "h");
        for _ in 0..c["cycles"].as_u64().unwrap() {
            v_cycle(&mut states, h, flags);
        }
        for (i, v) in states[0].a.iter().enumerate() {
            close(f64::from(*v), c["expected"][i].as_f64().unwrap(), 1e-7);
        }
        let r = residual(&states[0], h, flags);
        let mut sum = 0.0;
        let mut n = 0;
        for (i, v) in r.iter().enumerate() {
            if states[0].solid[i] < 0.999 {
                sum += f64::from(*v).powi(2);
                n += 1;
            }
        }
        close((sum / f64::from(n)).sqrt(), number(c, "residual"), 1e-6);
    }
}
#[test]
fn startup_inputs_match_ts_bytes() {
    assert_eq!(noise_volume(), include_bytes!("../assets/noise.rgba8"));
    assert_eq!(solid_volume(), include_bytes!("../assets/solid.r8"));
    let lut = blackbody_lut();
    let expected = include_bytes!("../assets/blackbody.rgba32");
    assert_eq!(bytemuck::cast_slice::<f32, u8>(&lut), expected);
}
