use super::Pose;
use crate::recipe::{Brush, Kind, Shape};

#[derive(Clone, Default)]
pub(super) struct Runoff {
    pub(super) drops: Vec<Drop>,
    accumulated: f64,
    sequence: u64,
}
#[derive(Clone)]
pub(crate) struct Drop {
    local_x: f64,
    local_z: f64,
    pub(crate) falling: bool,
    pub(crate) point: [f64; 3],
    pub(crate) velocity: [f64; 2],
    dose: f64,
}
impl Runoff {
    pub(super) fn step(
        &mut self,
        pose: Pose,
        jet: Option<&Brush>,
        source: &Brush,
        h: f64,
        dt: f64,
        impacts: &mut Vec<Brush>,
    ) -> bool {
        let [cx, cy, cz] = pose.center;
        let [hx, hy, hz] = pose.half;
        let (s, c) = pose.angle.sin_cos();
        let mut intercepted = false;
        if let Some(j) = jet {
            let dx = j.a[0] - cx;
            let dy = j.a[1] - cy;
            let z = j.a[2] - cz;
            let x = c * dx + s * dy;
            let margin = h * 0.004;
            intercepted = x.abs() <= hx + margin
                && (-s * dx + c * dy).abs() <= hy + margin
                && z.abs() <= hz + margin;
            if intercepted {
                self.accumulated += (j.strength / 7.).min(1.) * dt;
                if self.accumulated >= 0.05 && self.drops.len() < 96 {
                    self.sequence += 1;
                    self.drops.push(Drop {
                        local_x: x,
                        local_z: (z + (self.sequence as f64 * 2.4).sin() * hz * 0.06)
                            .clamp(-hz, hz),
                        falling: false,
                        point: [0.; 3],
                        velocity: [0.; 2],
                        dose: self.accumulated,
                    });
                    self.accumulated = 0.;
                }
            }
        }
        if !intercepted {
            self.accumulated = 0.;
        }
        for i in (0..self.drops.len()).rev() {
            let d = &mut self.drops[i];
            if !d.falling {
                let side = if s.abs() > 0.025 {
                    -s.signum()
                } else if d.local_x < 0. {
                    -1.
                } else {
                    1.
                };
                let speed = side * hx * (1.3 + 3. * s.abs());
                d.local_x += speed * dt;
                d.falling = d.local_x.abs() >= hx;
                d.local_x = d.local_x.clamp(-hx, hx);
                d.point = [
                    cx + c * d.local_x - s * (hy + h * 0.002),
                    cy + s * d.local_x + c * (hy + h * 0.002),
                    cz + d.local_z,
                ];
                d.velocity = [speed * c * 0.18, speed * s * 0.18];
            } else {
                d.velocity[1] -= h * 3. * dt;
                d.point[0] += d.velocity[0] * dt;
                d.point[1] += d.velocity[1] * dt;
                if d.point[1] <= 0. {
                    let mut b = source.clone();
                    b.id = "ruissellement".into();
                    b.kind = Kind::Quench;
                    b.shape = Shape::Sphere;
                    b.a = [d.point[0], 0., d.point[2]];
                    b.b = b.a;
                    b.radius = h * 0.036;
                    b.softness = h * 0.021;
                    b.strength = 7. * d.dose / dt;
                    impacts.push(b);
                    self.drops.remove(i);
                }
            }
        }
        intercepted
    }
}
