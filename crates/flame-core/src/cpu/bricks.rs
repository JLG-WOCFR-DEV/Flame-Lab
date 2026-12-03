//! CPU reference for the two native brick compute passes.
use crate::{
    bricks::{HOLD, THRESHOLD},
    cpu::brushes::pack,
    grid::Grid,
    recipe::Brush,
    sim::SIMULATION_DT,
};

fn dot([x, y, z]: [f32; 3], [a, b, c]: [f32; 3]) -> f32 {
    x * a + y * b + z * c
}

fn length(v: [f32; 3]) -> f32 {
    dot(v, v).sqrt()
}

// common.wgsl reads the already packed f32 brush slot from the uniform.
fn brush_distance(slot: &[f32; 20], p: [f32; 3]) -> f32 {
    let [_, shape, _, _, ax, ay, az, radius, bx, by, bz, ..] = *slot;
    let a = [ax, ay, az];
    let b = [bx, by, bz];
    let pa = std::array::from_fn(|i| p[i] - a[i]);
    if shape > 0.5 && shape < 1.5 {
        let ba = std::array::from_fn(|i| b[i] - a[i]);
        let t = (dot(pa, ba) / dot(ba, ba).max(1e-12)).clamp(0.0, 1.0);
        length(std::array::from_fn(|i| pa[i] - ba[i] * t)) - radius
    } else if shape > 1.5 {
        let [x, y, z] = std::array::from_fn(|i| pa[i].abs() - b[i]);
        length([x.max(0.0), y.max(0.0), z.max(0.0)]) + x.max(y.max(z)).min(0.0) - radius
    } else {
        length(pa) - radius
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct BrickList {
    /// At most capacity entries. On Metal their order depends on scheduling.
    pub ids: Vec<u32>,
    pub total: usize,
    /// Consumers must process every brick if the compact list overflowed.
    pub dense: bool,
}

/// Classify scalar texels after the RGBA16F storage round trip.
pub fn classify(
    grid: &Grid,
    scalars: &[[f32; 4]],
    solids: &[u8],
    brushes: &[Brush],
    lifetime: &mut [u32],
    capacity: usize,
) -> BrickList {
    let dims = grid.dims.map(|n| n as usize);
    let bd = dims.map(|n| n.div_ceil(8));
    let count = bd.iter().product();
    assert_eq!(lifetime.len(), count);
    assert_eq!(scalars.len(), grid.cell_count);
    assert_eq!(solids.len(), grid.cell_count);
    let mut seeds = vec![false; count];
    for (i, (s, solid)) in scalars.iter().zip(solids).enumerate() {
        if *solid > 0
            || s.iter()
                .any(|&v| half::f16::from_f32(v).to_f32().abs() > THRESHOLD)
        {
            let b = super::coord(dims, i).map(|c| c / 8);
            seeds[super::ix(bd, b)] = true;
        }
    }
    let origin = grid.origin().map(|x| x as f32);
    let cell = grid.cell_size as f32;
    let packed = pack(brushes, SIMULATION_DT).expect("brick brushes must fit the solver uniform");
    let (slots, _) = packed.as_chunks::<20>();
    for (i, seed) in seeds.iter_mut().enumerate() {
        let start = super::coord(bd, i).map(|b| b * 8);
        let extent = std::array::from_fn(|a| (dims[a] - start[a]).min(8) as f32 * cell);
        let center = std::array::from_fn(|a| origin[a] + start[a] as f32 * cell + extent[a] * 0.5);
        let diameter = length(extent);
        *seed |= slots.iter().any(|slot| {
            slot[2] > 0.5 && brush_distance(slot, center) <= (diameter + slot[11]) * 0.5
        });
    }
    // Scatter each seed's halo independently of the GPU gather.
    let mut touched = vec![false; count];
    for (i, _) in seeds.iter().enumerate().filter(|(_, s)| **s) {
        let b = super::coord(bd, i);
        let range = |a: usize| b[a].saturating_sub(1)..=(b[a] + 1).min(bd[a] - 1);
        for z in range(2) {
            for y in range(1) {
                for x in range(0) {
                    touched[super::ix(bd, [x, y, z])] = true;
                }
            }
        }
    }
    let mut ids = Vec::new();
    let mut total = 0;
    for (id, age) in lifetime.iter_mut().enumerate() {
        *age = if touched[id] {
            HOLD
        } else {
            age.saturating_sub(1)
        };
        if *age > 0 {
            if total < capacity {
                ids.push(id as u32);
            }
            total += 1;
        }
    }
    BrickList {
        ids,
        total,
        dense: total > capacity,
    }
}
