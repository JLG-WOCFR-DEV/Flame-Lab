//! C48 stabilizer formulas, mirror of src/core/sim/stabilizers.ts (checked
//! against the TS export in sim-cases.json). Neutral parameters leave the
//! solver unchanged; visual effects only.
use super::{number, smoothstep};
use serde_json::Value;

pub const VISCOSITY_DIFFUSION_CAP: f64 = 0.15;
pub const SPONGE_TOP_SCALE: f64 = 2.0;

/// Stabilizer keys of a resolved flow object, as f32 uniforms see them.
#[derive(Clone, Copy, Debug)]
pub struct Stabilizers {
    pub heat_min: f64,
    pub heat_max: f64,
    pub source_cut: f64,
    pub floor: f64,
    pub viscosity: f64,
    pub viscosity_heat: f64,
    pub sponge_side: f64,
    pub sponge_top: f64,
    pub sponge_cells: f64,
}

impl Stabilizers {
    pub fn from_flow(flow: &Value) -> Self {
        let f = |key| number(flow, key) as f32 as f64;
        Self {
            heat_min: f("confinementHeatMin"),
            heat_max: f("confinementHeatMax"),
            source_cut: f("confinementSourceCut"),
            floor: f("confinementFloor"),
            viscosity: f("viscosity"),
            viscosity_heat: f("viscosityHeat"),
            sponge_side: f("spongeSide"),
            sponge_top: f("spongeTop"),
            sponge_cells: f("spongeCells"),
        }
    }
    pub fn gate_active(&self) -> bool {
        self.heat_max > self.heat_min || self.source_cut > 0.0 || self.floor > 0.0
    }
    /// Confinement multiplier: heat band, cut near fuel sources, ramp above the floor (m).
    pub fn gate(&self, heat: f64, source: f64, height: f64) -> f64 {
        let band = if self.heat_max > self.heat_min {
            smoothstep(self.heat_min, self.heat_max, heat)
        } else {
            1.0
        };
        let ramp = if self.floor > 0.0 {
            smoothstep(0.0, self.floor, height)
        } else {
            1.0
        };
        band * (1.0 - self.source_cut * source.clamp(0.0, 1.0)) * ramp
    }
    /// Weight of the 7-point velocity Laplacian, capped for stability.
    pub fn viscosity_weight(&self, heat: f64, dt: f64, h: f64) -> f64 {
        let nu = self.viscosity * (1.0 + self.viscosity_heat * heat.max(0.0));
        (nu * dt / (h * h)).min(VISCOSITY_DIFFUSION_CAP)
    }
}

/// 1 at the boundary face, 0 beyond `width` cells; 0 everywhere when width ≤ 0.
pub fn sponge_ramp(distance: f64, width: f64) -> f64 {
    if width > 0.0 {
        1.0 - smoothstep(0.0, width, distance)
    } else {
        0.0
    }
}

/// Per-second relaxation, independent of the time step.
pub fn sponge_factor(rate: f64, ramp: f64, dt: f64) -> f64 {
    (-rate * ramp * dt).exp()
}

/// Distance (cells) to the nearest x/z face.
pub fn side_distance(c: [usize; 3], d: [usize; 3]) -> f64 {
    let x = c[0] as f64;
    let z = c[2] as f64;
    (x + 0.5)
        .min(d[0] as f64 - 0.5 - x)
        .min((z + 0.5).min(d[2] as f64 - 0.5 - z))
}

/// Distance (cells) to the top face.
pub fn top_distance(c: [usize; 3], d: [usize; 3]) -> f64 {
    d[1] as f64 - 0.5 - c[1] as f64
}
