//! C127 RGB noise bands in RGBA8, x fastest.
pub fn bands() -> [Vec<u8>; 2] {
    let mut state = 1337;
    let mut bands = [
        vec![255; 4 * 8_usize.pow(3)],
        vec![255; 4 * 16_usize.pow(3)],
    ];
    for channel in 0..3 {
        for band in &mut bands {
            for texel in band.as_chunks_mut::<4>().0 {
                texel[channel] = (f64::from(super::noise_random(&mut state)) * 255.).round() as u8;
            }
        }
    }
    bands
}

fn lookup(c: f32, period: f32) -> f64 {
    let shifted = (c - c.floor()) - 0.5 / 64.;
    let x = (shifted - shifted.floor()) * period;
    let n = 64. / period;
    let a = x.fract() * n;
    let fade = |t: f32| t * t * t * (t * (t * 6. - 15.) + 10.);
    let from = fade(a.floor() / n);
    let to = fade((a.floor() + 1.) / n);
    let f = from + (to - from) * a.fract();
    f64::from(((f64::from(x.floor()) + f64::from(f) + 0.5) as f32) / period)
}

/// CPU mirror of f32 shader coordinates and the repeat trilinear sampler.
pub fn sample(bands: &[Vec<u8>; 2], coord: [f32; 3]) -> [f64; 3] {
    let mut rgb = [0.; 3];
    for ((bytes, size), weight) in bands.iter().zip([8, 16]).zip([0.65, 0.35]) {
        let uv = coord.map(|c| lookup(c, size as f32));
        let texels = bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| std::array::from_fn(|i| f64::from(p[i]) / 255.))
            .collect::<Vec<_>>();
        let value = crate::render_cpu::sample(&texels, [size; 3], uv, true);
        for i in 0..3 {
            rgb[i] += value[i] * weight;
        }
    }
    rgb
}

#[test]
fn matches_typescript_at_wrapped_and_long_session_coordinates() {
    let output = std::process::Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/export-detail-noise.mjs"
        ))
        .output()
        .unwrap();
    assert!(output.status.success());
    let cases: Vec<([f32; 3], [f64; 3])> = serde_json::from_slice(&output.stdout).unwrap();
    let bands = bands();
    for (coord, reference) in cases {
        for (v, w) in sample(&bands, coord).into_iter().zip(reference) {
            assert!((v - w).abs() < 1e-12, "{coord:?}: {v} vs {w}");
        }
    }
}

#[test]
fn seuil_de_precision_du_deplacement_natif() {
    // At 2^17 periods, one representable coordinate step spans one 64³ texel.
    // Probe the native unwrapped translation, without advancing the simulation.
    let bands = bands();
    for (id, frequency) in [("torche", 2.13), ("bois", 1.), ("brasier", 1.)] {
        let recipe = crate::recipe::native(id).unwrap();
        let scale = recipe.render["detailScale"].as_f64().unwrap() as f32;
        let rise = recipe.render["detailRise"].as_f64().unwrap() as f32;
        let seconds = (131072. / (scale * rise * frequency)).ceil();
        let coord = -seconds * rise * scale * frequency;
        let adjacent = f32::from_bits(coord.to_bits() + 1);
        assert_eq!((coord - adjacent).abs(), 1. / 64.);
        let offset = 1. / 256.;
        assert_eq!(coord + offset, coord);
        let native = sample(&bands, [0.37, coord + offset, 0.73]);
        let wrapped = coord - coord.floor();
        let reference = sample(&bands, [0.37, wrapped + offset, 0.73]);
        let error = (native[1] - reference[1]).abs();
        assert!(error > 0.);
        println!(
            "{id}: t={seconds} s, coord={coord}, ULP={}, delta vert={error}",
            (coord - adjacent).abs()
        );
    }
}
