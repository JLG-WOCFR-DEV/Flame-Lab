//! Mirrors of Three r185's standard direct lighting and FlameCore.updateFireLight.
//! No fields are sampled: the visual point light follows emitted brush power.
use crate::recipe::{Brush, Shape};
pub type V3 = [f64; 3];
pub fn dot(a: V3, b: V3) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
pub fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn normalize(v: V3) -> V3 {
    let len = dot(v, v).sqrt();
    if len > 0. {
        v.map(|x| x / len)
    } else {
        [0.; 3]
    }
}
pub fn linear(v: f64) -> f64 {
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}
pub fn color(hex: u32) -> V3 {
    [16, 8, 0].map(|s| linear(f64::from((hex >> s) & 255) / 255.))
}
#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
pub struct FireLight {
    pub position: V3,
    pub intensity: f64,
}
impl FireLight {
    /// Keeps position when power vanishes, exactly like TS; intensity is always cleared.
    pub fn update(
        &mut self,
        brushes: &[Brush],
        height: f64,
        gain: f64,
        time: f64,
    ) -> Result<(), String> {
        if brushes.len() > 8
            || ![height, gain, time].iter().all(|v| v.is_finite())
            || height <= 0.
            || gain < 0.
            || time < 0.
        {
            return Err("Paramètres de lumière invalides".into());
        }
        let mut power = 0.;
        let mut center = [0.; 3];
        for b in brushes {
            if b.a
                .iter()
                .chain(&b.b)
                .chain([&b.radius, &b.fuel_rate])
                .any(|v| !v.is_finite())
                || b.radius < 0.
                || b.fuel_rate < 0.
            {
                return Err("Brosse de lumière invalide".into());
            }
            let p = crate::cpu::brushes::power(b);
            if p <= 0. {
                continue;
            }
            let end = if b.shape == Shape::Capsule { b.b } else { b.a };
            power += p;
            for a in 0..3 {
                center[a] += p * (b.a[a] + end[a]) / 2.;
            }
        }
        if power <= 0. {
            self.intensity = 0.;
            return Ok(());
        }
        let flicker = 0.82
            + 0.1 * (time * 11.3).sin()
            + 0.06 * (time * 23.7 + 1.3).sin()
            + 0.04 * (time * 5.1 + 0.4).sin();
        let mut position = center.map(|v| v / power);
        position[1] += height * 0.12;
        let intensity = power * gain * flicker;
        if position
            .iter()
            .chain([&intensity])
            .any(|v| !(*v as f32).is_finite())
        {
            return Err("Lumière non représentable".into());
        }
        *self = Self {
            position,
            intensity,
        };
        Ok(())
    }
}
/// Bilinear clamp sampling of the exact half-float DFG LUT supplied by Three.
pub fn dfg(lut: &[u16], roughness: f64, cosine: f64) -> [f64; 2] {
    let p = [roughness * 16. - 0.5, cosine * 16. - 0.5];
    let base = p.map(|v| v.floor() as i32);
    let t = p.map(|v| v - v.floor());
    std::array::from_fn(|ch| {
        let mut v = 0.;
        for y in 0..2 {
            for x in 0..2 {
                let i =
                    (base[0] + x).clamp(0, 15) as usize + 16 * (base[1] + y).clamp(0, 15) as usize;
                v += half::f16::from_bits(lut[i * 2 + ch]).to_f64()
                    * if x == 0 { 1. - t[0] } else { t[0] }
                    * if y == 0 { 1. - t[1] } else { t[1] };
            }
        }
        v
    })
}
/// Irradiance times Lambert + GGX with correlated visibility and multiscatter.
/// Inputs use unit vectors; roughness already includes the screen derivative term.
pub struct Surface {
    pub base: V3,
    pub metalness: f64,
    pub roughness: f64,
    pub normal: V3,
    pub view: V3,
}
pub fn direct(surface: Surface, l: V3, irradiance: V3, lut: &[u16]) -> V3 {
    let Surface {
        base,
        metalness,
        roughness,
        normal: n,
        view: v,
    } = surface;
    let h = normalize(std::array::from_fn(|i| v[i] + l[i]));
    let nl = dot(n, l).clamp(0., 1.);
    let nv = dot(n, v).clamp(0., 1.);
    let nh = dot(n, h).clamp(0., 1.);
    let vh = dot(v, h).clamp(0., 1.);
    let a2 = roughness.powi(4);
    let denom = 1. - nh * nh * (1. - a2);
    let d = a2 / (std::f64::consts::PI * denom * denom);
    let visibility = 0.5
        / (nl * (a2 + (1. - a2) * nv * nv).sqrt() + nv * (a2 + (1. - a2) * nl * nl).sqrt())
            .max(1e-6);
    let fresnel = 2f64.powf((-5.55473 * vh - 6.98316) * vh);
    let dv = dfg(lut, roughness, nv);
    let dl = dfg(lut, roughness, nl);
    let ev = 1. - dv[0] - dv[1];
    let el = 1. - dl[0] - dl[1];
    std::array::from_fn(|i| {
        let f0 = 0.04 * (1. - metalness) + base[i] * metalness;
        let f = f0 * (1. - fresnel) + fresnel;
        let avg = f0 + (1. - f0) * 0.047619;
        let ms = (f0 * dv[0] + dv[1]) * (f0 * dl[0] + dl[1]) * avg
            / (1. - ev * el * avg * avg + 1e-6)
            * ev
            * el;
        irradiance[i]
            * nl
            * (base[i] * (1. - metalness) / std::f64::consts::PI + f * visibility * d + ms)
    })
}
pub fn aces(color: V3) -> V3 {
    let input = [
        [0.59719, 0.35458, 0.04823],
        [0.07600, 0.90834, 0.01566],
        [0.02840, 0.13383, 0.83777],
    ];
    let output = [
        [1.60475, -0.53108, -0.07367],
        [-0.10208, 1.10813, -0.00605],
        [-0.00327, -0.07276, 1.07602],
    ];
    let v = input
        .map(|r| dot(r, color) / 0.6)
        .map(|v| (v * (v + 0.0245786) - 0.000090537) / (0.983729 * v * (v + 0.4329510) + 0.238081));
    output.map(|r| dot(r, v).clamp(0., 1.))
}
