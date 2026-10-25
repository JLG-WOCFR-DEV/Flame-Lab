//! Cubic-cell tier budgets, identical to gridSpec.ts. Validation precedes allocation.
use serde::{Deserialize, Serialize};
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub enum Tier {
    S,
    M,
    L,
    XL,
}
impl std::str::FromStr for Tier {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, String> {
        match s {
            "S" => Ok(Self::S),
            "M" => Ok(Self::M),
            "L" => Ok(Self::L),
            "XL" => Ok(Self::XL),
            _ => Err(format!("Tier inconnu : {s}")),
        }
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Grid {
    pub tier: Tier,
    pub dims: [u32; 3],
    pub cell_size: f64,
    pub world_size: [f64; 3],
    pub cell_count: usize,
}
impl Grid {
    pub fn new(tier: Tier, height: f64, aspect: [f64; 3]) -> Result<Self, String> {
        if !height.is_finite()
            || height <= 0.0
            || aspect.iter().any(|v| !v.is_finite() || *v <= 0.0)
        {
            return Err("Domaine fini positif requis".into());
        }
        let base: f64 = match tier {
            Tier::S => 48.0,
            Tier::M => 64.0,
            Tier::L => 96.0,
            Tier::XL => 128.0,
        };
        let scale = (2.0 * base.powi(3) / aspect.iter().product::<f64>()).cbrt();
        let dims = aspect.map(|a| ((scale * a / 16.0).round().max(1.0) * 16.0) as u32);
        Self::with_dims(tier, height, dims)
    }
    /// Explicit small domain for parity probes; preserves recipe height and cubic cells.
    pub fn with_dims(tier: Tier, height: f64, dims: [u32; 3]) -> Result<Self, String> {
        if dims.iter().any(|v| *v == 0 || *v > 512) {
            return Err("Dimensions hors bornes".into());
        }
        let cell_count = dims.iter().map(|v| *v as usize).product();
        if dims.iter().any(|v| *v == 0 || *v > 512)
            || cell_count > 8_388_608
            || !height.is_finite()
            || height <= 0.0
        {
            return Err("Grille hors bornes".into());
        }
        let cell_size = height / f64::from(dims[1]);
        if !(cell_size as f32).is_normal() {
            return Err("Cellule non représentable".into());
        }
        Ok(Self {
            tier,
            dims,
            cell_size,
            world_size: dims.map(|v| f64::from(v) * cell_size),
            cell_count,
        })
    }
    pub fn origin(&self) -> [f64; 3] {
        [-self.world_size[0] / 2.0, 0.0, -self.world_size[2] / 2.0]
    }
    pub fn levels(&self) -> Vec<[usize; 3]> {
        crate::cpu::levels(self.dims.map(|v| v as usize))
    }
    pub fn coarse_sweeps(&self) -> usize {
        coarse_sweeps(*self.levels().last().unwrap())
    }
    pub fn dispatches_per_step(&self) -> usize {
        7 + (self.levels().len() - 1) * 6 + self.coarse_sweeps()
    }
}
pub fn coarse_sweeps(dims: [usize; 3]) -> usize {
    ((3 * dims.iter().max().unwrap()).div_ceil(2) * 2).clamp(2, 16)
}
