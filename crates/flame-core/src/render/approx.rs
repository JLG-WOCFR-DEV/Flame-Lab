//! Native CPU mirror of the Basic Canvas particle simulation.
#[derive(Clone, Copy, Default)]
pub struct Ember {
    pub position: [f32; 3],
    pub velocity: [f32; 3],
    pub age: f32,
    pub lifetime: f32,
}

pub fn spawn_ember(seed: &mut u32, a: [f64; 3], end: [f64; 3], radius: f64, height: f64) -> Ember {
    let mut random = || random(seed);
    let u = random();
    let center = |i: usize| a[i] + (end[i] - a[i]) * u;
    Ember {
        position: [
            (center(0) + (random() - 0.5) * radius) as f32,
            center(1).max(0.01) as f32,
            (center(2) + (random() - 0.5) * radius) as f32,
        ],
        velocity: [
            ((random() - 0.5) * height * 0.35) as f32,
            (height * (0.45 + random() * 0.6)) as f32,
            ((random() - 0.5) * height * 0.35) as f32,
        ],
        age: 0.,
        lifetime: (0.9 + random() * 1.5) as f32,
    }
}

mod state;
pub use state::*;

fn random(seed: &mut u32) -> f64 {
    *seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
    f64::from(*seed) / 4294967296.0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn canvas_capsule_fixture() {
        let ember = spawn_ember(&mut 0x5eed1234, [0.; 3], [1., 2., 3.], 0.25, 2.);
        let [x, y, z] = ember.position;
        let [vx, vy, vz] = ember.velocity;
        // Captured from ApproxFlameEngine.spawnEmber, C142 step d.
        assert_eq!(
            [x, y, z, vx, vy, vz, ember.age, ember.lifetime].map(f32::to_bits),
            [
                1052473631, 1058380592, 1061469550, 1045241334, 1069626491, 1051895500, 0,
                1064701372
            ]
        );
    }
}

mod pass;
pub use pass::ApproxPass;
