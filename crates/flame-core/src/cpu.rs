//! Independent CPU mirrors of combustion.ts, multigrid.ts and flameShading.ts.
//! f64 arithmetic + f32 field stores match JS Number + Float32Array semantics.
use serde_json::Value;

pub fn number(p: &Value, key: &str) -> f64 {
    p[key].as_f64().expect("numeric reference parameter")
}
pub fn smoothstep(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
pub fn react(cell: [f64; 4], p: &Value, dt: f64) -> [f64; 4] {
    let mut f = cell[0].max(0.0);
    let mut h = cell[1].max(0.0);
    let mut s = cell[2].max(0.0);
    let k = |key| number(p, key);
    let burn = f
        * (1.0
            - (-k("burnRate")
                * smoothstep(k("ignitionHeat"), k("ignitionHeat") + k("ignitionWidth"), h)
                * dt)
                .exp());
    f -= burn;
    h += k("heatRelease") * burn;
    s += k("sootYield") * burn;
    h = h / (1.0 + 3.0 * k("radiativeCooling") * h * h * h * dt).cbrt()
        * (-k("linearCooling") * dt).exp();
    let oxidation = k("sootOxidation")
        * smoothstep(k("sootOxidationHeat"), k("sootOxidationHeat") + 0.4, h)
        * (1.0 - smoothstep(0.0, k("sootOxidationFuelCut"), f));
    s *= (-(k("sootDissipation") + oxidation) * dt).exp();
    f *= (-k("fuelDissipation") * dt).exp();
    [
        f.min(4.0),
        h.min(4.0),
        s.min(4.0),
        if dt > 0.0 { burn / dt } else { 0.0 },
    ]
}
pub fn chromaticity(temperature: f64) -> [f64; 3] {
    let gaussian = |x: f64, mu: f64, lo: f64, hi: f64| {
        let t = (x - mu) / if x < mu { lo } else { hi };
        (-0.5 * t * t).exp()
    };
    let mut xyz = [0.0; 3];
    for wavelength in (380..=780).step_by(5) {
        let w = f64::from(wavelength);
        let r = 1.0 / (w.powi(5) * ((1.438776877e7 / (w * temperature)).exp() - 1.0));
        xyz[0] += r
            * (1.056 * gaussian(w, 599.8, 37.9, 31.0) + 0.362 * gaussian(w, 442.0, 16.0, 26.7)
                - 0.065 * gaussian(w, 501.1, 20.4, 26.2));
        xyz[1] +=
            r * (0.821 * gaussian(w, 568.8, 46.9, 40.5) + 0.286 * gaussian(w, 530.9, 16.3, 31.1));
        xyz[2] +=
            r * (1.217 * gaussian(w, 437.0, 11.8, 36.0) + 0.681 * gaussian(w, 459.0, 26.0, 13.8));
    }
    let [x, y, z] = xyz;
    let rgb = [
        (3.2404542 * x - 1.5371385 * y - 0.4985314 * z).max(0.0),
        (-0.9692660 * x + 1.8760108 * y + 0.0415560 * z).max(0.0),
        (0.0556434 * x - 0.2040259 * y + 1.0572252 * z).max(0.0),
    ];
    let luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    if luminance > 0.0 {
        rgb.map(|v| v / luminance)
    } else {
        [1.0, 0.0, 0.0]
    }
}
pub fn emission(heat: f64, soot: f64, reaction: f64, p: &Value) -> [f64; 3] {
    let k = |key| number(p, key);
    let kelvin = (k("kelvinBase") + heat.max(0.0) * k("kelvinPerHeat")).clamp(800.0, 6500.0);
    let intensity = k("exposure")
        * (heat - k("heatFloor")).max(0.0).powf(k("emissionGamma"))
        * ((1.0 - k("smokeAlbedo")) * k("sootExtinction") * soot.max(0.0) + k("gasGlow"));
    let blue =
        k("blueStrength") * reaction.max(0.0) * (1.0 - smoothstep(0.0, k("blueSootCut"), soot));
    let chroma = chromaticity(kelvin);
    std::array::from_fn(|i| chroma[i] * intensity + p["blueColor"][i].as_f64().unwrap() * blue)
}
pub fn phase(cos_theta: f64, g: f64) -> f64 {
    (1.0 - g * g) / (4.0 * std::f64::consts::PI * (1.0 + g * g - 2.0 * g * cos_theta).powf(1.5))
}

#[derive(Clone)]
pub struct Level {
    pub dims: [usize; 3],
    pub a: Vec<f32>,
    pub b: Vec<f32>,
    pub rhs: Vec<f32>,
    pub solid: Vec<f32>,
    pub(crate) paddle_weights: Option<Vec<f32>>,
}
pub fn levels(dims: [usize; 3]) -> Vec<[usize; 3]> {
    let mut out = vec![dims];
    let mut d = dims;
    while out.len() < 8 && d.iter().all(|v| v % 2 == 0 && *v >= 2) {
        d = d.map(|v| v / 2);
        out.push(d);
    }
    out
}
fn ix(d: [usize; 3], c: [usize; 3]) -> usize {
    c[0] + d[0] * (c[1] + d[1] * c[2])
}
fn coord(d: [usize; 3], i: usize) -> [usize; 3] {
    [i % d[0], (i / d[0]) % d[1], i / (d[0] * d[1])]
}
pub fn hierarchy(dims: [usize; 3], solid: &[f32]) -> Vec<Level> {
    let mut out: Vec<Level> = Vec::new();
    for d in levels(dims) {
        let n = d.iter().product();
        let mut l = Level {
            dims: d,
            a: vec![0.0; n],
            b: vec![0.0; n],
            rhs: vec![0.0; n],
            solid: vec![0.0; n],
            paddle_weights: None,
        };
        if let Some(fine) = out.last() {
            l.solid = restrict(&fine.solid, fine.dims, d);
        } else {
            l.solid.copy_from_slice(solid);
        }
        out.push(l);
    }
    out
}
fn stencil(l: &Level, q: &[f32], c: [usize; 3], flags: [f64; 2]) -> (f64, f64) {
    let mut sum = 0.0;
    let mut diag = 0.0;
    let sc = f64::from(l.solid[ix(l.dims, c)]);
    for axis in 0..3 {
        for dir in [1_i32, -1] {
            let moved = c[axis] as i32 + dir;
            if moved < 0 || moved >= l.dims[axis] as i32 {
                diag += if axis == 1 && dir < 0 {
                    0.0
                } else {
                    2.0 * flags[usize::from(axis != 1)]
                };
            } else {
                let mut nc = c;
                nc[axis] = moved as usize;
                let n = ix(l.dims, nc);
                let beta = 1.0 - sc.max(f64::from(l.solid[n]));
                diag += beta;
                sum += beta * f64::from(q[n]);
            }
        }
    }
    (sum, diag)
}
// The paddle pipeline publishes the standalone cell coverage and the diagonal coverage
// separately. Keep every face product and each addition at storage precision.
fn paddle_stencil(
    l: &Level,
    q: &[f32],
    c: [usize; 3],
    flags: [f64; 2],
    weighted: &[f32],
) -> (f32, f32) {
    let i = ix(l.dims, c);
    let mut sum = 0.0;
    let mut diagonal = 0.0;
    for axis in 0..3 {
        for dir in [1, -1] {
            let moved = c[axis] as i32 + dir;
            if moved < 0 || moved >= l.dims[axis] as i32 {
                if axis != 1 || dir > 0 {
                    diagonal += 2. * flags[usize::from(axis != 1)] as f32;
                }
            } else {
                let mut n = c;
                n[axis] = moved as usize;
                let j = ix(l.dims, n);
                diagonal += 1. - l.solid[i].max(l.solid[j]);
                sum += (1. - weighted[i].max(weighted[j])) * q[j];
            }
        }
    }
    (sum, diagonal)
}
fn sweep(l: &mut Level, h: f64, flags: [f64; 2], in_a: bool) {
    let src = if in_a { &l.a } else { &l.b };
    let mut dst = vec![0.0; src.len()];
    for (i, out) in dst.iter_mut().enumerate() {
        if let Some(weighted) = &l.paddle_weights {
            let (sum, d) = paddle_stencil(l, src, coord(l.dims, i), flags, weighted);
            if l.solid[i] < 0.999 && d >= 1e-6 {
                let v = (-l.rhs[i]).mul_add((h * h) as f32, sum) * d.recip();
                let omega = 6f32 / 7.;
                *out = v.mul_add(omega, src[i] * (1. - omega));
            }
            continue;
        }
        let (sum, d) = stencil(l, src, coord(l.dims, i), flags);
        if f64::from(l.solid[i]) < 0.999 && d >= 1e-6 {
            *out = ((1.0 - 6.0 / 7.0) * f64::from(src[i])
                + (6.0 / 7.0) * (sum - h * h * f64::from(l.rhs[i])) / d) as f32;
        }
    }
    if in_a {
        l.b = dst;
    } else {
        l.a = dst;
    }
}
pub fn residual(l: &Level, h: f64, flags: [f64; 2]) -> Vec<f32> {
    (0..l.a.len())
        .map(|i| {
            if l.paddle_weights.is_some() {
                let (sum, d) = paddle_stencil(l, &l.a, coord(l.dims, i), flags, &l.solid);
                return if l.solid[i] >= 0.999 {
                    0.
                } else {
                    l.rhs[i] - (-d).mul_add(l.a[i], sum) / (h * h) as f32
                };
            }
            let (sum, d) = stencil(l, &l.a, coord(l.dims, i), flags);
            if f64::from(l.solid[i]) >= 0.999 {
                0.0
            } else {
                (f64::from(l.rhs[i]) - (sum - d * f64::from(l.a[i])) / (h * h)) as f32
            }
        })
        .collect()
}
fn restrict(src: &[f32], fd: [usize; 3], cd: [usize; 3]) -> Vec<f32> {
    (0..cd.iter().product())
        .map(|i| {
            let c = coord(cd, i);
            let mut sum = 0.0;
            for o in 0..8 {
                sum += f64::from(
                    src[ix(
                        fd,
                        [
                            2 * c[0] + (o & 1),
                            2 * c[1] + ((o >> 1) & 1),
                            2 * c[2] + ((o >> 2) & 1),
                        ],
                    )],
                );
            }
            (sum / 8.0) as f32
        })
        .collect()
}
pub fn prolong(q: &[f32], d: [usize; 3], c: [usize; 3], flags: [f64; 2]) -> f64 {
    let p = c.map(|v| (v as f64 + 0.5) / 2.0 - 0.5);
    let base = p.map(|v| v.floor() as i32);
    let f = p.map(|v| v - v.floor());
    let mut taps = [0.0; 8];
    for (o, tap) in taps.iter_mut().enumerate() {
        let mut sign = 1.0;
        let mut at = [0; 3];
        for a in 0..3 {
            let raw = base[a] + ((o >> a) & 1) as i32;
            if (raw < 0 || raw >= d[a] as i32) && (a != 1 || raw >= d[a] as i32) {
                sign *= 1.0 - 2.0 * flags[usize::from(a != 1)];
            }
            at[a] = raw.clamp(0, d[a] as i32 - 1) as usize;
        }
        *tap = sign * f64::from(q[ix(d, at)]);
    }
    let mix = |a: f64, b: f64, t: f64| a + (b - a) * t;
    mix(
        mix(
            mix(taps[0], taps[1], f[0]),
            mix(taps[2], taps[3], f[0]),
            f[1],
        ),
        mix(
            mix(taps[4], taps[5], f[0]),
            mix(taps[6], taps[7], f[0]),
            f[1],
        ),
        f[2],
    )
}
pub fn v_cycle(states: &mut [Level], h0: f64, flags: [f64; 2]) {
    let last = states.len() - 1;
    for l in 0..last {
        let h = h0 * 2_f64.powi(l as i32);
        sweep(&mut states[l], h, flags, true);
        sweep(&mut states[l], h, flags, false);
        states[l].b = residual(&states[l], h, flags);
        states[l + 1].rhs = restrict(&states[l].b, states[l].dims, states[l + 1].dims);
        states[l + 1].a.fill(0.0);
    }
    let count = (3 * states[last].dims.iter().max().unwrap()).div_ceil(2) * 2;
    for i in 0..count.clamp(2, 16) {
        sweep(
            &mut states[last],
            h0 * 2_f64.powi(last as i32),
            flags,
            i % 2 == 0,
        );
    }
    for l in (0..last).rev() {
        for i in 0..states[l].a.len() {
            states[l].b[i] = if f64::from(states[l].solid[i]) >= 0.999 {
                0.0
            } else {
                (f64::from(states[l].a[i])
                    + prolong(
                        &states[l + 1].a,
                        states[l + 1].dims,
                        coord(states[l].dims, i),
                        flags,
                    )) as f32
            };
        }
        sweep(&mut states[l], h0 * 2_f64.powi(l as i32), flags, false);
    }
}

fn noise_random(state: &mut u32) -> f32 {
    *state = state.wrapping_add(0x6d2b79f5);
    let mut t = *state;
    t = (t ^ (t >> 15)).wrapping_mul(t | 1);
    t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
    (f64::from(t ^ (t >> 14)) / 4294967296.0) as f32
}

#[cfg(not(target_arch = "wasm32"))]
pub mod detail_lattice;

/// Same startup work as the reference: deterministic CPU value-noise, not a baked volume.
pub fn noise_volume() -> Vec<u8> {
    fn octave(period: usize, state: &mut u32) -> Vec<f32> {
        let lattice: Vec<f32> = (0..period.pow(3)).map(|_| noise_random(state)).collect();
        let at = |x: usize, y: usize, z: usize| {
            f64::from(lattice[x % period + period * (y % period + period * (z % period))])
        };
        let mix = |a: f64, b: f64, t: f64| a + (b - a) * t;
        let fade = |t: f64| t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
        (0..64_usize.pow(3))
            .map(|i| {
                let c = coord([64; 3], i);
                let p = c.map(|v| v as f64 * period as f64 / 64.0);
                let [x, y, z] = p.map(|v| v.floor() as usize);
                let [fx, fy, fz] = p.map(|v| fade(v - v.floor()));
                mix(
                    mix(
                        mix(at(x, y, z), at(x + 1, y, z), fx),
                        mix(at(x, y + 1, z), at(x + 1, y + 1, z), fx),
                        fy,
                    ),
                    mix(
                        mix(at(x, y, z + 1), at(x + 1, y, z + 1), fx),
                        mix(at(x, y + 1, z + 1), at(x + 1, y + 1, z + 1), fx),
                        fy,
                    ),
                    fz,
                ) as f32
            })
            .collect()
    }
    let mut state = 1337;
    let mut channels = Vec::new();
    for _ in 0..3 {
        let low = octave(8, &mut state);
        let high = octave(16, &mut state);
        channels.push(
            low.iter()
                .zip(high)
                .map(|(a, b)| (0.65 * f64::from(*a) + 0.35 * f64::from(b)) as f32)
                .collect::<Vec<_>>(),
        );
    }
    channels.push(octave(32, &mut state));
    (0..64_usize.pow(3) * 4)
        .map(|i| (f64::from(channels[i % 4][i / 4]).clamp(0.0, 1.0) * 255.0).round() as u8)
        .collect()
}
pub fn solid_volume() -> Vec<u8> {
    let p = crate::recipe::get("bois").unwrap();
    brushes::rasterize(&p.grid(crate::grid::Tier::M), &p.solids)
}
pub fn blackbody_lut() -> Vec<f32> {
    (0..256)
        .flat_map(|i| {
            let rgb = chromaticity(800.0 + 5700.0 * f64::from(i) / 255.0);
            [rgb[0] as f32, rgb[1] as f32, rgb[2] as f32, 1.0]
        })
        .collect()
}

#[cfg(not(target_arch = "wasm32"))]
pub mod bricks;
pub mod brushes;

pub mod solver;

pub mod stabilizers;

#[cfg(not(target_arch = "wasm32"))]
pub mod heat_haze;
pub mod native_look;

#[cfg(not(target_arch = "wasm32"))]
pub mod embers;

pub mod cabin;
#[cfg(not(target_arch = "wasm32"))]
pub mod decor_light;
