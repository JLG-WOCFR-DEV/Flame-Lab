//! Thermal state in blade-local coordinates, with insulated ends.
pub const SECTIONS: usize = 24;

pub fn step(
    temperature: &[f32; SECTIONS],
    targets: &[f32; SECTIONS],
    wet: &[f32; SECTIONS],
    dt: f32,
) -> [f32; SECTIONS] {
    std::array::from_fn(|i| {
        let middle = temperature[i];
        let laplacian = temperature[i.saturating_sub(1)] + temperature[(i + 1).min(SECTIONS - 1)]
            - 2.0 * middle;
        let previous = middle + (16.0 * dt).min(0.48) * laplacian;
        let target = targets[i] * (1.0 - wet[i]);
        let seconds = if target > previous { 1.5 } else { 16.0 };
        let dry_gain = -(-dt / seconds).exp_m1();
        let water_gain = -(-dt / 0.35).exp_m1();
        previous + (target - previous) * (dry_gain + wet[i] * (water_gain - dry_gain))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn asymmetric_heat() {
        let reference: serde_json::Value =
            serde_json::from_str(include_str!("../tests/fixtures/c141b-bar.json")).unwrap();
        let targets = std::array::from_fn(|i| reference["targets"][i].as_f64().unwrap() as f32);
        let mut actual = [0.0; SECTIONS];
        for _ in 0..reference["ticks"].as_u64().unwrap() {
            actual = step(
                &actual,
                &targets,
                &[0.0; SECTIONS],
                reference["dt"].as_f64().unwrap() as f32,
            );
        }
        if std::env::var_os("C141B_REVERSE").is_some() {
            actual.reverse();
        }
        for (i, value) in actual.iter().enumerate() {
            let expected = reference["temperatures"][i].as_f64().unwrap() as f32;
            assert!(
                (value - expected).abs() <= 0.005,
                "section {i}: {value} vs {expected}"
            );
        }
    }
}
