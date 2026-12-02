//! emitters.ts and solids.ts mirrors. CPU work only on structural changes.
use crate::{
    grid::Grid,
    recipe::{Brush, Kind, Shape, Solid},
};
pub const MAX_BRUSHES: usize = 8;
pub fn distance(shape: Shape, a: [f64; 3], b: [f64; 3], radius: f64, p: [f64; 3]) -> f64 {
    let pa = std::array::from_fn::<_, 3, _>(|i| p[i] - a[i]);
    let length = |v: [f64; 3]| v.iter().map(|x| x * x).sum::<f64>().sqrt();
    match shape {
        Shape::Sphere => length(pa) - radius,
        Shape::Capsule => {
            let ba = std::array::from_fn::<_, 3, _>(|i| b[i] - a[i]);
            let t = (pa.iter().zip(ba).map(|(x, y)| x * y).sum::<f64>()
                / ba.iter().map(|x| x * x).sum::<f64>().max(1e-12))
            .clamp(0.0, 1.0);
            length(std::array::from_fn(|i| pa[i] - ba[i] * t)) - radius
        }
        Shape::Box => {
            let q = std::array::from_fn::<_, 3, _>(|i| pa[i].abs() - b[i]);
            length(q.map(|x| x.max(0.0))) + q[0].max(q[1].max(q[2])).min(0.0) - radius
        }
    }
}
pub fn weight(b: &Brush, p: [f64; 3]) -> f64 {
    let s = b.softness.max(1e-4);
    1.0 - super::smoothstep(-s / 2.0, s / 2.0, distance(b.shape, b.a, b.b, b.radius, p))
}
pub fn power(b: &Brush) -> f64 {
    if !b.enabled || b.kind != Kind::Fuel {
        return 0.0;
    }
    let sphere = 4.0 / 3.0 * std::f64::consts::PI * b.radius.powi(3);
    b.fuel_rate
        * match b.shape {
            Shape::Sphere => sphere,
            Shape::Capsule => {
                sphere
                    + std::f64::consts::PI
                        * b.radius.powi(2)
                        * (0..3)
                            .map(|i| (b.b[i] - b.a[i]).powi(2))
                            .sum::<f64>()
                            .sqrt()
            }
            Shape::Box => 8.0 * b.b.iter().map(|v| v.max(0.0)).product::<f64>(),
        }
}
pub fn pack(brushes: &[Brush], dt: f64) -> Result<[f32; 160], String> {
    if brushes.len() > MAX_BRUSHES {
        return Err("Au plus huit brosses".into());
    }
    if !dt.is_finite() || dt < 0.0 {
        return Err("Pas invalide".into());
    }
    let mut out = [0.0; 160];
    let finite = |v: f64, fallback: f64| if v.is_finite() { v } else { fallback };
    for (i, b) in brushes.iter().enumerate() {
        let len = b.direction.iter().map(|v| v * v).sum::<f64>().sqrt();
        let dir = if len > 1e-9 {
            b.direction.map(|v| v / len)
        } else {
            [0.0, 1.0, 0.0]
        };
        let values = [
            b.kind as u8 as f64,
            b.shape as u8 as f64,
            if b.enabled { 1.0 } else { 0.0 },
            finite(b.flicker, 0.0).clamp(0.0, 1.0),
            finite(b.a[0], 0.0),
            finite(b.a[1], 0.0),
            finite(b.a[2], 0.0),
            finite(b.radius, 0.0).max(0.0),
            finite(b.b[0], 0.0),
            finite(b.b[1], 0.0),
            finite(b.b[2], 0.0),
            finite(b.softness, 1e-4).max(1e-4),
            dir[0],
            dir[1],
            dir[2],
            finite(b.speed, 0.0).max(0.0),
            finite(b.fuel_rate, 0.0).max(0.0),
            finite(b.heat, 0.0).max(0.0),
            finite(b.strength, 0.0).max(0.0),
            1.0 - (-finite(b.velocity_response, 0.0).max(0.0) * dt).exp(),
        ];
        for (k, v) in values.iter().enumerate() {
            out[i * 20 + k] = *v as f32;
        }
    }
    if out.iter().any(|v| !v.is_finite()) {
        return Err("Brosse non représentable".into());
    }
    Ok(out)
}
pub fn rasterize(grid: &Grid, solids: &[Solid]) -> Vec<u8> {
    let origin = grid.origin();
    let d = grid.dims.map(|v| v as usize);
    (0..grid.cell_count)
        .map(|i| {
            let c = super::coord(d, i);
            let p = std::array::from_fn(|a| origin[a] + (c[a] as f64 + 0.5) * grid.cell_size);
            let distance = solids
                .iter()
                .map(|s| distance(s.shape, s.a, s.b, s.radius, p))
                .fold(f64::INFINITY, f64::min);
            ((0.5 - distance / grid.cell_size).clamp(0.0, 1.0) * 255.0).round() as u8
        })
        .collect()
}

/// Only the fuel injection uses this shape. Pilot heat and velocity use the original weight.
pub fn fuel_weight(b: &Brush, profile: [f32; 4], p: [f64; 3], noise: f64, weight: f64) -> f64 {
    let [edge, falloff, gain, _] = profile.map(f64::from);
    if edge == 0. && falloff == 0. {
        return weight;
    }
    let (d, extent) = if b.shape == Shape::Box {
        let x = (p[0] - b.a[0]).abs() - b.b[0];
        let z = (p[2] - b.a[2]).abs() - b.b[2];
        (
            x.max(0.).hypot(z.max(0.)) + x.max(z).min(0.) - b.radius,
            b.radius + b.b[0].min(b.b[2]),
        )
    } else {
        (distance(b.shape, b.a, b.b, b.radius, p), b.radius)
    };
    let soft = b.softness.max(1e-4);
    let retreat = edge * super::smoothstep(0.45, 0.75, noise);
    let mask = 1. - super::smoothstep(-soft / 2., soft / 2., d + retreat);
    gain * weight.min(mask) * (1. - falloff * super::smoothstep(0., 1., 1. + d / extent.max(1e-4)))
}
