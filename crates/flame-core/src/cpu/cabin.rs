//! Native CPU mirror of the visual C52 wood-cell update.
use super::smoothstep;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Fuel {
    ignition_heat: f64,
    ignition_width: f64,
    heat_up_rate: f64,
    cool_down_rate: f64,
    conduction: f64,
    pyrolysis_onset: f64,
    pyrolysis_width: f64,
    pyrolysis_rate: f64,
    depletion: f64,
    char_rate: f64,
    fuel_yield: f64,
    ember_heat: f64,
    ember_rate: f64,
}

impl Fuel {
    pub fn heat(
        &self,
        theta: f64,
        neighbour: f64,
        laplacian: f64,
        quench: f64,
        dt: f64,
        h: f64,
    ) -> f64 {
        let drive = smoothstep(
            self.ignition_heat,
            self.ignition_heat + self.ignition_width,
            neighbour,
        );
        let rate =
            self.heat_up_rate * drive * (1. - theta) - self.cool_down_rate * (1. - drive) * theta;
        let conduction = (self.conduction.max(0.) * dt / (h * h)).min(0.15);
        ((theta + rate * dt + conduction * laplacian) * quench).clamp(0., 1.)
    }

    pub fn pyrolyse(&self, wood: f64, theta: f64, char: f64, faces: u32, dt: f64) -> [f64; 4] {
        let burning = smoothstep(
            self.pyrolysis_onset,
            self.pyrolysis_onset + self.pyrolysis_width,
            theta,
        );
        let taper = (wood / self.depletion.max(1e-6)).min(1.);
        let released = if faces > 0 {
            wood.min(self.pyrolysis_rate * burning * taper * dt)
        } else {
            0.
        };
        [
            wood - released,
            theta,
            released / dt.max(1e-6) / f64::from(faces.max(1)),
            (char + self.char_rate * burning * dt).min(1.),
        ]
    }

    pub fn inject(&self, emission: f64, dt: f64) -> [f64; 2] {
        [
            self.fuel_yield * emission * dt,
            self.ember_heat * smoothstep(0., self.ember_rate, emission),
        ]
    }
}

use crate::{
    cpu::brushes::distance,
    grid::Grid,
    recipe::{Shape, Solid},
};

#[derive(Deserialize)]
struct TaggedSolid {
    #[serde(flatten)]
    solid: Solid,
    #[serde(default)]
    tag: String,
    #[serde(default)]
    combustible: bool,
}
#[derive(Deserialize)]
struct Group {
    members: Vec<String>,
    supports: Vec<String>,
    debris: Vec<Solid>,
    threshold: f32,
}
#[derive(Deserialize)]
struct Cabin {
    solids: Vec<TaggedSolid>,
    collapse: Vec<Group>,
}

/// One initial visit to the clipped shape bounds. Keep the TS overlap priority.
fn visit(grid: &Grid, solid: &Solid, mut put: impl FnMut(usize, u8)) {
    let origin = grid.origin();
    let mut bounds = [0..0, 0..0, 0..0];
    for axis in 0..3 {
        let a = solid.a[axis];
        let b = solid.b[axis];
        let (lo, hi) = match solid.shape {
            Shape::Sphere => (a, a),
            Shape::Capsule => (a.min(b), a.max(b)),
            Shape::Box => (a - b, a + b),
        };
        let h = grid.cell_size;
        bounds[axis] = (((lo - solid.radius - origin[axis]) / h - 1.).floor() as u32)
            .min(grid.dims[axis])
            ..(((hi + solid.radius - origin[axis]) / h + 2.).ceil() as u32).min(grid.dims[axis]);
    }
    let [nx, ny, _] = grid.dims;
    for z in bounds[2].clone() {
        for y in bounds[1].clone() {
            for x in bounds[0].clone() {
                let pos = [x, y, z];
                let p = std::array::from_fn(|axis| {
                    origin[axis] + (f64::from(pos[axis]) + 0.5) * grid.cell_size
                });
                let d = distance(solid.shape, solid.a, solid.b, solid.radius, p);
                let coverage = ((0.5 - d / grid.cell_size).clamp(0., 1.) * 255.).round() as u8;
                if coverage > 0 {
                    put((x + nx * (y + ny * z)) as usize, coverage);
                }
            }
        }
    }
}

pub struct Layout {
    pub occupancy: Vec<u8>,
    pub combustible: Vec<u8>,
    /// Member id, support bits, debris id, debris coverage.
    pub groups: Vec<[u8; 4]>,
    pub thresholds: [f32; 8],
    pub initial: [f32; 8],
    slice: usize,
}

impl Layout {
    pub fn new(grid: &Grid) -> Self {
        let cabin = serde_json::from_str(include_str!("../../assets/native-cabin.json")).unwrap();
        Self::from_cabin(grid, cabin)
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn with_solids(grid: &Grid, solids: &[Solid]) -> Self {
        let mut cabin: Cabin =
            serde_json::from_str(include_str!("../../assets/native-cabin.json")).unwrap();
        assert_eq!(solids.len(), cabin.solids.len());
        for (entry, solid) in cabin.solids.iter_mut().zip(solids) {
            entry.solid = solid.clone();
        }
        Self::from_cabin(grid, cabin)
    }

    fn from_cabin(grid: &Grid, cabin: Cabin) -> Self {
        let n = grid.cell_count;
        let mut layout = Self {
            occupancy: vec![0; n],
            combustible: vec![0; n],
            groups: vec![[0; 4]; n],
            thresholds: [0.; 8],
            initial: [0.; 8],
            slice: (grid.dims[0] * grid.dims[1]) as usize,
        };
        for s in &cabin.solids {
            visit(grid, &s.solid, |i, c| {
                layout.occupancy[i] = layout.occupancy[i].max(c);
                if s.combustible {
                    layout.combustible[i] = layout.combustible[i].max(c);
                }
                if c > 127 {
                    for (g, group) in cabin.collapse.iter().enumerate() {
                        let id = (g + 1) as u8;
                        let data = &mut layout.groups[i];
                        if group.members.contains(&s.tag) && (data[0] == 0 || id < data[0]) {
                            data[0] = id;
                        }
                        if group.supports.contains(&s.tag) {
                            data[1] |= 1 << g;
                        }
                    }
                }
            });
        }
        for (g, group) in cabin.collapse.iter().enumerate() {
            layout.thresholds[g] = group.threshold;
            for s in &group.debris {
                visit(grid, s, |i, c| {
                    layout.combustible[i] = layout.combustible[i].max(c);
                    let data = &mut layout.groups[i];
                    let id = (g + 1) as u8;
                    if c > 127 && (data[2] == 0 || data[2] == id) {
                        data[2] = id;
                        data[3] = data[3].max(c);
                    }
                });
            }
        }
        layout.initial = layout.sums(&layout.reset(), &vec![255; n]);
        layout
    }
    pub fn reset(&self) -> Vec<f32> {
        self.combustible
            .iter()
            .map(|&c| if c > 127 { f32::from(c) / 255. } else { 0. })
            .collect()
    }
    pub fn sums(&self, wood: &[f32], mask: &[u8]) -> [f32; 8] {
        let mut total = [0.; 8];
        for (z, cells) in self.groups.chunks(self.slice).enumerate() {
            let mut plane = [0f32; 8];
            for (j, data) in cells.iter().enumerate() {
                let i = z * self.slice + j;
                if mask[i] > 127 {
                    for (g, sum) in plane.iter_mut().enumerate() {
                        if data[1] & (1 << g) != 0 {
                            *sum += wood[i];
                        }
                    }
                }
            }
            for g in 0..8 {
                total[g] += plane[g];
            }
        }
        total
    }
    pub fn collapse(&self, states: &mut [Option<u32>; 8], sums: [f32; 8], tick: u32) {
        for g in 0..8 {
            if states[g].is_none()
                && self.initial[g] > 0.
                && sums[g] < self.thresholds[g] * self.initial[g]
            {
                states[g] = Some(tick);
            }
        }
    }
    pub fn mask(&self, wood: &[f32], states: &[Option<u32>; 8], erosion: f32) -> Vec<u8> {
        let fallen = |id: u8| id > 0 && states[id as usize - 1].is_some();
        self.groups
            .iter()
            .enumerate()
            .map(|(i, data)| {
                if fallen(data[0]) || (self.combustible[i] > 127 && wood[i] <= erosion) {
                    0
                } else if fallen(data[2]) {
                    self.occupancy[i].max(data[3])
                } else {
                    self.occupancy[i]
                }
            })
            .collect()
    }
}
