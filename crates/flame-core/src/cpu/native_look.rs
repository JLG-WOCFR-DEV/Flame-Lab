//! CPU mirror of the C75/C76 look, in fine-cell coordinates.
use crate::{
    cpu::smoothstep,
    recipe::Boundary,
    render::{FlameRenderParams, NativeLook, camera::V3},
    render_cpu::V4,
};

pub fn sharpen(fine: f64, low: f64, gain: f64) -> f64 {
    if gain <= 0. {
        return fine;
    }
    let x = fine.max(0.);
    x + (gain * (x - low.max(0.))).clamp(-x, 0.5 * x)
}

pub fn fade(pos: V3, dims: V3, boundary: Boundary, width: f64, solid: impl Fn(V3) -> f64) -> f64 {
    let mut factor = 1.;
    for (axis, upper) in [(1, true), (0, false), (0, true), (2, false), (2, true)] {
        let open = if axis == 1 {
            boundary.top_open
        } else {
            boundary.sides_open
        };
        let reach = if axis == 1 { width * 2. } else { width };
        let distance = if upper {
            dims[axis] - pos[axis]
        } else {
            pos[axis]
        };
        if open != 0 && distance < reach && reach > 0. {
            let mut projected = pos;
            projected[axis] = if upper { dims[axis] - 0.5 } else { 0.5 };
            let ramp = smoothstep(0., reach, distance);
            factor *= ramp + (1. - ramp) * solid(projected).clamp(0., 1.);
        }
    }
    factor
}

pub fn glow(
    pos: V3,
    dims: V3,
    cell_size: f64,
    params: &FlameRenderParams,
    look: NativeLook,
    field: impl Fn(V3) -> V4,
    solid: impl Fn(V3) -> f64,
) -> f64 {
    if look.fire_glow <= 0. {
        return 0.;
    }
    let near = (0..8)
        .map(|i| {
            field(std::array::from_fn(|a| {
                pos[a] + if i & (1 << a) != 0 { 1. } else { -1. }
            }))[2]
        })
        .fold(0., f64::max);
    if near * cell_size * params.soot_extinction <= 0.001 {
        return 0.;
    }
    let centre = |v: V3| v.map(|c| (c / 2.).floor() * 2. + 1.);
    let own = centre(pos);
    let mut sum = 0.;
    for z in -1_i32..=1 {
        for y in -1_i32..=1 {
            for x in -1_i32..=1 {
                let order = x.abs() + y.abs() + z.abs();
                let (fractions, weight) = match order {
                    1 => ([0.5, 1.], 1. / 30.),
                    3 => ([0.25, 0.75], 3. / 80.),
                    _ => continue,
                };
                let offset = [x, y, z]
                    .map(|d| f64::from(d) * look.fire_glow_radius / f64::from(order).sqrt());
                let at = |f: f64| std::array::from_fn(|a| pos[a] + offset[a] * f);
                let mut visibility = 1.;
                let mut previous = 0.;
                for f in fractions {
                    let span = f - previous;
                    let reads = (span * look.fire_glow_radius / 2.).floor() as u32 + 1;
                    for k in 1..=reads {
                        let block = centre(at(previous + span * f64::from(k) / f64::from(reads)));
                        if block != own {
                            visibility *= 1. - (solid(block) * 8.).clamp(0., 1.);
                        }
                    }
                    let p = at(f);
                    if (0..3).all(|a| (0. ..=dims[a]).contains(&p[a])) {
                        let [_, heat, soot, _] = field(p);
                        let emission = params.exposure
                            * (heat - params.heat_floor)
                                .max(0.)
                                .powf(params.emission_gamma)
                            * (params.soot_extinction * soot.max(0.) * (1. - params.smoke_albedo)
                                + params.gas_glow);
                        sum += weight * visibility * emission;
                    }
                    previous = f;
                }
            }
        }
    }
    sum.min(60000.)
}

pub fn source_scale(glow: f64, heat: f64, soot: f64, p: &FlameRenderParams, gain: f64) -> f64 {
    gain * glow
        * p.soot_extinction
        * soot.max(0.)
        * p.smoke_albedo
        * (1. - smoothstep(p.heat_floor, p.heat_floor + 0.5, heat))
}

/// Native C153 source in linear RGB before palettes, attenuation and scattering.
/// Inputs are heat, soot, reaction rate and oxygen deficit in the same fine cell.
#[cfg(not(target_arch = "wasm32"))]
pub fn regime_emission(
    [heat, soot, reaction, deficit]: [f64; 4],
    p: &FlameRenderParams,
    strength: f64,
) -> [f64; 3] {
    use crate::{cpu::blackbody_lut, render_cpu::sample};
    use std::sync::LazyLock;
    static LUT: LazyLock<Vec<[f64; 4]>> = LazyLock::new(|| {
        blackbody_lut()
            .as_chunks::<4>()
            .0
            .iter()
            .map(|rgba| std::array::from_fn(|i| f64::from(rgba[i])))
            .collect()
    });
    let uv = ((p.kelvin_base + heat.max(0.) * p.kelvin_per_heat - 800.) / 5700.).clamp(0., 1.);
    let chroma = sample(&LUT, [256, 1, 1], [uv, 0.5, 0.5], false);
    let incandescent = p.exposure
        * (heat - p.heat_floor).max(0.).powf(p.emission_gamma)
        * (p.soot_extinction * soot.max(0.) * (1. - p.smoke_albedo) + p.gas_glow);
    let clear = 1. - smoothstep(0., p.blue_soot_cut, soot);
    let gas = p.blue_strength * reaction.max(0.) * clear;
    let reference: [f64; 3] =
        std::array::from_fn(|k| chroma[k] * incandescent + p.blue_color[k] * gas);
    let peak = reference.into_iter().fold(0., f64::max);
    let lean = (1. - smoothstep(0., 1., deficit)) * clear * smoothstep(0., 0.5, reaction);
    let cyan = 0.22 * clear;
    let bands = [0.07 - 0.05 * cyan, 0.09 + 0.71 * cyan, 1. - 0.52 * cyan];
    std::array::from_fn(|k| {
        reference[k] * (1. - strength)
            + strength * ((1. - lean) * incandescent * chroma[k] + lean * bands[k] * peak)
    })
}
