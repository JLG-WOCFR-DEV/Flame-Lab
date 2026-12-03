//! CPU camera: Three PerspectiveCamera/WebGPU, view offset and Raycaster plane.
use crate::grid::Grid;
use serde::{Deserialize, Serialize};
pub type V3 = [f64; 3];
pub fn dot(a: V3, b: V3) -> f64 {
    a.into_iter().zip(b).map(|(a, b)| a * b).sum()
}
pub fn sub(a: V3, b: V3) -> V3 {
    std::array::from_fn(|i| a[i] - b[i])
}
pub fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn normalize(a: V3) -> V3 {
    let len = dot(a, a).sqrt();
    a.map(|x| x / len)
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CameraPose {
    pub position: V3,
    pub target: V3,
    pub fov: f64,
}
#[derive(Clone, Debug)]
pub struct Camera {
    pub pose: CameraPose,
    pub near: f64,
    pub far: f64,
    pub aspect: f64,
    pub framing_offset: f64,
}
impl Camera {
    pub fn new(pose: CameraPose, height: f64, size: [u32; 2]) -> Result<Self, String> {
        pose.validate()?;
        Ok(Self {
            pose,
            near: height / 200.,
            far: height * 60.,
            aspect: f64::from(size[0]) / f64::from(size[1]),
            framing_offset: 0.,
        })
    }
    pub fn basis(&self) -> [V3; 3] {
        let f = normalize(sub(self.pose.target, self.pose.position));
        let mut z = f.map(|v| -v);
        let mut r = cross([0., 1., 0.], z);
        // Three Matrix4.lookAt handles a camera exactly above/below its target.
        if dot(r, r) == 0. {
            z[2] += 0.0001;
            z = normalize(z);
            r = cross([0., 1., 0.], z);
        }
        let r = normalize(r);
        let u = cross(z, r);
        [z.map(|x| -x), r, u]
    }
    pub fn ray(&self, ndc: [f64; 2]) -> V3 {
        let [f, r, u] = self.basis();
        let t = (self.pose.fov.to_radians() / 2.).tan();
        normalize(std::array::from_fn(|i| {
            f[i] + ndc[0] * t * self.aspect * r[i] + (ndc[1] - 2. * self.framing_offset) * t * u[i]
        }))
    }
    pub fn view_projection(&self) -> [f64; 16] {
        let [f, r, u] = self.basis();
        let t = (self.pose.fov.to_radians() / 2.).tan();
        let e = self.pose.position;
        let z = self.far / (self.far - self.near);
        let mut m = [0.; 16];
        for i in 0..3 {
            m[i * 4] = r[i] / (t * self.aspect);
            m[i * 4 + 1] = u[i] / t + 2. * self.framing_offset * f[i];
            m[i * 4 + 2] = z * f[i];
            m[i * 4 + 3] = f[i];
        }
        m[12] = -dot(r, e) / (t * self.aspect);
        m[13] = -dot(u, e) / t - 2. * self.framing_offset * dot(f, e);
        m[14] = -z * dot(f, e) - z * self.near;
        m[15] = -dot(f, e);
        m
    }
    /// Analytic inverse of the unjittered WebGPU view-projection matrix.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn inverse_view_projection(&self) -> [f64; 16] {
        let [forward, right, up] = self.basis();
        let tan = (self.pose.fov.to_radians() / 2.).tan();
        let inv_near = 1. / self.near;
        let depth_scale = 1. / self.far - inv_near;
        let mut matrix = [0.; 16];
        for i in 0..3 {
            matrix[i] = right[i] * tan * self.aspect;
            matrix[4 + i] = up[i] * tan;
            matrix[8 + i] = self.pose.position[i] * depth_scale;
            matrix[12 + i] = self.pose.position[i] * inv_near + forward[i]
                - up[i] * tan * 2. * self.framing_offset;
        }
        matrix[11] = depth_scale;
        matrix[15] = inv_near;
        matrix
    }
    /// C51: pixel rectangle [x, y, width, height] of a `target` image holding
    /// every pixel centre whose raymarch ray (same mapping as `ray`) can hit
    /// the box, one pixel of margin. `None` when a corner is not in front of
    /// the near plane: the whole target must then be marched.
    pub fn box_scissor(&self, origin: V3, size: V3, target: [u32; 2]) -> Option<[u32; 4]> {
        let [f, r, u] = self.basis();
        let t = (self.pose.fov.to_radians() / 2.).tan();
        let (mut lo, mut hi) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for corner in 0..8 {
            let p: V3 = std::array::from_fn(|a| {
                origin[a] + if (corner >> a) & 1 == 1 { size[a] } else { 0. }
            });
            let d = sub(p, self.pose.position);
            let z = dot(d, f);
            if z.is_nan() || z <= self.near {
                return None;
            }
            let ndc = [
                dot(d, r) / (z * t * self.aspect),
                dot(d, u) / (z * t) + 2. * self.framing_offset,
            ];
            let pixel = [
                (ndc[0] + 1.) / 2. * f64::from(target[0]),
                (1. - ndc[1]) / 2. * f64::from(target[1]),
            ];
            for a in 0..2 {
                lo[a] = lo[a].min(pixel[a]);
                hi[a] = hi[a].max(pixel[a]);
            }
        }
        let span = |a: usize| {
            let max = f64::from(target[a]);
            let start = (lo[a].floor() - 1.).clamp(0., max);
            let end = (hi[a].ceil() + 1.).clamp(start, max);
            (start as u32, (end - start) as u32)
        };
        let ((x, width), (y, height)) = (span(0), span(1));
        Some([x, y, width, height])
    }
    pub fn set_framing_offset(&mut self, value: f64) {
        self.framing_offset = if value.is_finite() {
            value.clamp(0., 0.4)
        } else {
            0.
        };
    }
    pub fn pick_world(&self, ndc: [f64; 2], grid: &Grid) -> Option<V3> {
        if ndc.iter().any(|v| !v.is_finite()) {
            return None;
        }
        let dir = self.ray(ndc);
        let mut normal = self.basis()[0];
        normal[1] = 0.;
        normal = if dot(normal, normal) < 1e-8 {
            [0., 0., -1.]
        } else {
            normalize(normal)
        };
        let denominator = dot(normal, dir);
        let distance = dot(normal, sub(self.pose.target, self.pose.position));
        let t = if denominator == 0. {
            if distance == 0. {
                0.
            } else {
                return None;
            }
        } else {
            distance / denominator
        };
        if t < 0. {
            return None;
        }
        let origin = grid.origin();
        Some(std::array::from_fn(|i| {
            (self.pose.position[i] + t * dir[i]).clamp(origin[i], origin[i] + grid.world_size[i])
        }))
    }
}
impl CameraPose {
    pub fn validate(&self) -> Result<(), String> {
        if self
            .position
            .iter()
            .chain(&self.target)
            .any(|v| !v.is_finite() || v.abs() > 1000.)
            || !self.fov.is_finite()
            || !(1.0..179.).contains(&self.fov)
            || dot(
                sub(self.position, self.target),
                sub(self.position, self.target),
            ) < 1e-16
        {
            return Err("Caméra invalide".into());
        }
        Ok(())
    }
}
