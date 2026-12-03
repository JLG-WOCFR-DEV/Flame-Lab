//! CPU reference for the two native brick compute passes. Source distance uses
//! the same sphere, capsule and rounded-box definitions as the solver.
use crate::{
    bricks::{HOLD, THRESHOLD},
    cpu::brushes::{MAX_BRUSHES, distance},
    grid::Grid,
    recipe::Brush,
};

#[derive(Debug, PartialEq, Eq)]
pub struct BrickList {
    /// At most capacity entries. On Metal their order depends on scheduling.
    pub ids: Vec<u32>,
    pub total: usize,
    /// Consumers must process every brick if the compact list overflowed.
    pub dense: bool,
}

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
    assert!(brushes.len() <= MAX_BRUSHES);
    let mut seeds = vec![false; count];
    for (i, (s, solid)) in scalars.iter().zip(solids).enumerate() {
        if *solid > 0 || s.iter().any(|v| v.abs() > THRESHOLD) {
            let b = super::coord(dims, i).map(|c| c / 8);
            seeds[super::ix(bd, b)] = true;
        }
    }
    let origin = grid.origin();
    for (i, seed) in seeds.iter_mut().enumerate() {
        let start = super::coord(bd, i).map(|b| b * 8);
        let extent: [f64; 3] =
            std::array::from_fn(|a| (dims[a] - start[a]).min(8) as f64 * grid.cell_size);
        let center =
            std::array::from_fn(|a| origin[a] + start[a] as f64 * grid.cell_size + extent[a] * 0.5);
        let diameter = extent.iter().map(|x| x * x).sum::<f64>().sqrt();
        *seed |= brushes.iter().any(|b| {
            b.enabled
                && distance(b.shape, b.a, b.b, b.radius, center)
                    <= (diameter + b.softness.max(1e-4)) * 0.5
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
