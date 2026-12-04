// C79 operates on straight sRGB only after the linear HDR crossfade.
fn pixel(v: [f64; 4]) -> [u8; 4] {
    let [r, g, b, coverage] = v;
    let [x, y, z] = [
        0.59719 * r + 0.35458 * g + 0.04823 * b,
        0.076 * r + 0.90834 * g + 0.01566 * b,
        0.0284 * r + 0.13383 * g + 0.83777 * b,
    ]
    .map(|v| {
        let v = v / 0.6;
        (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081)
    });
    let display = [
        1.60475 * x - 0.53108 * y - 0.07367 * z,
        -0.10208 * x + 1.10813 * y - 0.00605 * z,
        -0.00327 * x - 0.07276 * y + 1.07602 * z,
    ]
    .map(|v| v.clamp(0., 1.));
    let a = display.into_iter().fold(coverage.clamp(0., 1.), f64::max);
    if a < 1. / 8192. {
        return [0; 4];
    }
    let alpha = (a * 255. - 1e-9).ceil() as u8;
    let [r, g, b] = display.map(|v| {
        (255. * flame_core::render_cpu::srgb((v * 255. / f64::from(alpha)).min(1.))).round() as u8
    });
    [r, g, b, alpha]
}

pub(super) fn tile(
    sheet: &mut [u8],
    columns: usize,
    side: usize,
    index: usize,
    frame: &[u8],
    begin: Option<(&[u8], f64)>,
) -> Result<(), String> {
    let hdr = |p: &[u8]| {
        std::array::from_fn::<_, 4, _>(|i| {
            f64::from(f32::from_le_bytes(p[4 * i..4 * i + 4].try_into().unwrap()))
        })
    };
    for (i, p) in frame.chunks_exact(16).enumerate() {
        let mut v = hdr(p);
        if let Some((head, w)) = begin {
            let other = hdr(&head[i * 16..]);
            v = std::array::from_fn(|c| v[c] + (other[c] - v[c]) * w);
        }
        if !v.iter().all(|v| v.is_finite()) {
            return Err("Valeur HDR non finie".into());
        }
        let at = 4
            * ((index / columns * side + i / side) * columns * side
                + index % columns * side
                + i % side);
        sheet[at..at + 4].copy_from_slice(&pixel(v));
    }
    Ok(())
}
