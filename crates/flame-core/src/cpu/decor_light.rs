//! Scalar C125 oracle, independent of GPU storage and dispatch layout.
use crate::render::FlameRenderParams;
pub type V3 = [f64; 3];
pub fn luma(v: V3) -> f64 {
    v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722
}
fn length(v: V3) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}
fn sub(a: V3, b: V3) -> V3 {
    std::array::from_fn(|i| a[i] - b[i])
}
pub fn emission(cells: &[[f64; 3]], cell: f64, p: &FlameRenderParams) -> [f64; 4] {
    emission_with_chroma(cells, cell, p, |u| super::chromaticity(800. + 5700. * u))
}

pub(crate) fn emission_with_chroma(
    cells: &[[f64; 3]],
    cell: f64,
    p: &FlameRenderParams,
    chroma: impl FnOnce(f64) -> V3,
) -> [f64; 4] {
    if cells.is_empty() {
        return [0.; 4];
    }
    let (mut total, mut weighted, mut sigma, mut coverage) = (0., 0., 0., 0.);
    for &[heat, soot, solid] in cells {
        let cover = solid.clamp(0., 1.);
        let extinction = p.soot_extinction * soot.max(0.);
        let e = p.exposure
            * (heat - p.heat_floor).max(0.).powf(p.emission_gamma)
            * (extinction * (1. - p.smoke_albedo) + p.gas_glow)
            * (1. - cover);
        total += e;
        weighted +=
            e * ((p.kelvin_base + heat.max(0.) * p.kelvin_per_heat - 800.) / 5700.).clamp(0., 1.);
        sigma += extinction;
        coverage += cover;
    }
    let n = cells.len() as f64;
    let tau = sigma / n * cell;
    let escape = if tau > 1e-3 {
        -(-tau).exp_m1() / tau
    } else {
        1. - tau * 0.5
    };
    let rgb = if total > 0. {
        chroma(weighted / total).map(|v| (v * total / n * escape).min(60000.))
    } else {
        [0.; 3]
    };
    [rgb[0], rgb[1], rgb[2], coverage / n]
}
#[derive(Clone, Copy, Debug, serde::Serialize)]
pub struct Cluster {
    pub rgb: V3,
    pub luma: f64,
    pub centre: V3,
}
pub fn cluster(sample: impl Fn([usize; 3]) -> V3) -> Cluster {
    let (mut sum, mut centre, mut brightness) = ([0.; 3], [0.; 3], 0.);
    for i in 0..64 {
        let local = [i % 4, i / 4 % 4, i / 16];
        let rgb = sample(local);
        let l = luma(rgb);
        brightness += l;
        for a in 0..3 {
            sum[a] += rgb[a];
            centre[a] += (local[a] as f64 + 0.5) * 0.25 * l;
        }
    }
    Cluster {
        rgb: sum.map(|v| v / 64.),
        luma: brightness / 64.,
        centre: if brightness > 0. {
            centre.map(|v| v / brightness)
        } else {
            [0.5; 3]
        },
    }
}
pub fn light_list(clusters: &[Cluster]) -> Vec<usize> {
    let brightest = clusters.iter().map(|c| c.luma).fold(0., f64::max);
    let mut list: Vec<_> = (0..clusters.len())
        .filter(|&i| clusters[i].luma > (0.01 * brightest).max(1e-4))
        .collect();
    list.sort_by(|&a, &b| {
        clusters[b]
            .luma
            .total_cmp(&clusters[a].luma)
            .then(a.cmp(&b))
    });
    list.truncate(24);
    list
}
pub fn visibility(
    solid: impl Fn([usize; 3]) -> f64,
    from: V3,
    to: V3,
    dims: [usize; 3],
    block: usize,
) -> f64 {
    let locate = |p: V3| -> [i32; 3] {
        std::array::from_fn(|a| (p[a].floor() as i32).clamp(0, dims[a] as i32 - 1))
    };
    let mut cell = locate(from);
    let source = locate(to);
    let delta = sub(to, from);
    let mut next = [1e30; 3];
    let mut span = [1e30; 3];
    for a in 0..3 {
        if delta[a].abs() > 1e-6 {
            next[a] = (f64::from(cell[a]) + f64::from(delta[a] > 0.) - from[a]) / delta[a];
            span[a] = 1. / delta[a].abs();
        }
    }
    let limit = (0..3).map(|a| cell[a].abs_diff(source[a])).sum::<u32>() + 2;
    let mut v = 1.;
    for _ in 0..limit {
        if cell == source {
            break;
        }
        v *= 1. - (solid(cell.map(|x| x as usize)) * block as f64).clamp(0., 1.);
        if v < 0.004 {
            return 0.;
        }
        let a = if next[0] <= next[1] && next[0] <= next[2] {
            0
        } else if next[1] <= next[2] {
            1
        } else {
            2
        };
        if next[a] > 1. {
            break;
        }
        cell[a] += delta[a].signum() as i32;
        next[a] += span[a];
    }
    v
}
#[derive(Clone, Copy, Default, Debug, serde::Serialize)]
pub struct Receiver {
    pub fluence: V3,
    pub direction: V3,
    pub distance: f64,
}
pub fn gather(
    cell: [usize; 3],
    dims: [usize; 3],
    block: usize,
    world: f64,
    clusters: &[Cluster],
    list: &[usize],
    solid: impl Fn([usize; 3]) -> f64,
) -> Receiver {
    let mut r = Receiver::default();
    let mut brightness = 0.;
    let cd = dims.map(|d| d.div_ceil(4));
    let from = cell.map(|v| v as f64 + 0.5);
    for &id in list {
        let c = &clusters[id];
        let origin = [id % cd[0], id / cd[0] % cd[1], id / (cd[0] * cd[1])];
        let to = std::array::from_fn(|a| (origin[a] as f64 + c.centre[a]) * 4.);
        let delta = sub(to, from);
        let len = length(delta);
        let reach = len.max(1.);
        let v = visibility(&solid, from, to, dims, block);
        let seen = 64. * world * v / reach.powi(2);
        let w = c
            .rgb
            .map(|x| x * (seen + 64. * world * 0.2 * (1. - v) / reach.max(12.).powi(2)));
        let l = luma(w);
        brightness += l;
        r.distance += l * reach * world;
        for a in 0..3 {
            r.fluence[a] += w[a];
            if len > 1e-6 {
                r.direction[a] += luma(c.rgb) * seen * delta[a] / len;
            }
        }
    }
    if brightness > 0. {
        r.direction = r.direction.map(|x| x / brightness);
        r.distance /= brightness;
    }
    r.fluence = r.fluence.map(|x| x.min(60000.));
    r
}
#[derive(Debug, serde::Serialize)]
pub struct Surface {
    pub direct: V3,
    pub ambient: V3,
    #[serde(rename = "toLight")]
    pub to_light: V3,
}
/// World coordinates. The caller supplies the interpolated field at the requested point.
pub fn surface(
    position: V3,
    normal: V3,
    origin: V3,
    dims: [usize; 3],
    cell: f64,
    gain: f64,
    read: impl Fn(V3) -> Receiver,
) -> Surface {
    let p: V3 = std::array::from_fn(|a| position[a] + 1.5 * cell * normal[a]);
    let low = origin.map(|x| x + cell * 0.5);
    let high: V3 = std::array::from_fn(|a| origin[a] + cell * (dims[a] as f64 - 0.5));
    let mut at: V3 = std::array::from_fn(|a| p[a].clamp(low[a], high[a]));
    let outside = p != at;
    let mut r = read(at);
    let m = length(r.direction);
    if outside && r.distance > 0. && m > 1e-4 {
        let ray: V3 = std::array::from_fn(|a| at[a] + r.direction[a] / m * r.distance - p[a]);
        let (mut enter, mut exit) = (f64::NEG_INFINITY, f64::INFINITY);
        for a in 0..3 {
            let d = if ray[a].abs() < 1e-6 { 1e-6 } else { ray[a] };
            let t0 = (low[a] - p[a]) / d;
            let t1 = (high[a] - p[a]) / d;
            enter = enter.max(t0.min(t1));
            exit = exit.min(t0.max(t1));
        }
        if enter <= exit && (0.0..=1.0).contains(&enter) {
            at = std::array::from_fn(|a| (p[a] + ray[a] * enter).clamp(low[a], high[a]));
            r = read(at);
        }
    }
    let m = length(r.direction);
    let k = m.min(1.);
    let mut dir = if m > 1e-4 {
        r.direction.map(|x| x / m)
    } else {
        [0., 1., 0.]
    };
    let mut falloff = 1.;
    if outside {
        let v = std::array::from_fn(|a| at[a] + dir[a] * r.distance - p[a]);
        let r2 = length(v).powi(2).max(1e-8);
        dir = v.map(|x| x / r2.sqrt());
        falloff = (r.distance.powi(2) / r2).min(1.);
    }
    let f = r.fluence.map(|v| v * falloff * gain.max(0.));
    Surface {
        direct: f.map(|v| v * k),
        ambient: f.map(|v| v * (1. - k) * 0.25),
        to_light: dir,
    }
}
