//! Full look contract from flameShading.ts. Patches validate atomically on CPU.
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FlameRenderParams {
    pub exposure: f64,
    pub kelvin_base: f64,
    pub kelvin_per_heat: f64,
    pub heat_floor: f64,
    pub emission_gamma: f64,
    pub gas_glow: f64,
    pub blue_strength: f64,
    pub blue_color: [f64; 3],
    pub blue_soot_cut: f64,
    pub soot_extinction: f64,
    pub smoke_albedo: f64,
    pub anisotropy: f64,
    pub ray_steps: f64,
    pub empty_space_skip: u8,
    pub light_steps: f64,
    pub detail_amplitude: f64,
    pub detail_scale: f64,
    pub detail_rise: f64,
    pub light_direction: [f64; 3],
    pub light_color: [f64; 3],
    pub ambient_color: [f64; 3],
    pub render_scale: f64,
    pub temporal_blend: f64,
    pub bloom_strength: f64,
    pub bloom_radius: f64,
    pub bloom_threshold: f64,
}
impl FlameRenderParams {
    pub fn from_value(value: Value) -> Result<Self, String> {
        let p: Self = serde_json::from_value(value).map_err(|e| e.to_string())?;
        p.validate()?;
        Ok(p)
    }
    pub fn patched(&self, patch: &Value) -> Result<Self, String> {
        let patch = patch.as_object().ok_or("Objet de paramètres requis")?;
        let mut value = serde_json::to_value(self).map_err(|e| e.to_string())?;
        for (k, v) in patch {
            if value.get(k).is_none() {
                return Err(format!("Paramètre inconnu : {k}"));
            }
            value[k] = v.clone();
        }
        Self::from_value(value)
    }
    pub fn validate(&self) -> Result<(), String> {
        for (v, lo, hi) in [
            (self.exposure, 0., 20.),
            (self.kelvin_base, 0., 20000.),
            (self.kelvin_per_heat, 0., 10000.),
            (self.heat_floor, 0., 4.),
            (self.emission_gamma, 0.1, 8.),
            (self.gas_glow, 0., 100.),
            (self.blue_strength, 0., 50.),
            (self.blue_soot_cut, 0.001, 4.),
            (self.soot_extinction, 0., 200.),
            (self.smoke_albedo, 0., 1.),
            (self.anisotropy, -0.95, 0.95),
            (self.ray_steps, 1., 1024.),
            (self.light_steps, 1., 64.),
            (self.detail_amplitude, -8., 8.),
            (self.detail_scale, 0.01, 200.),
            (self.detail_rise, -20., 20.),
            (self.render_scale, 0.01, 1.),
            (self.temporal_blend, 0., 0.95),
            (self.bloom_strength, 0., 5.),
            (self.bloom_radius, 0., 1.),
            (self.bloom_threshold, 0., 10.),
        ] {
            if !v.is_finite() || !(lo..=hi).contains(&v) {
                return Err("Paramètre de rendu hors bornes".into());
            }
        }
        for (v, lo, hi) in [
            (&self.blue_color, 0., 1.),
            (&self.light_color, 0., 10.),
            (&self.ambient_color, 0., 10.),
            (&self.light_direction, -1., 1.),
        ] {
            if v.iter().any(|x| !x.is_finite() || !(lo..=hi).contains(x)) {
                return Err("Vecteur de rendu invalide".into());
            }
        }
        if self.empty_space_skip > 1
            || self.light_direction.iter().map(|x| x * x).sum::<f64>() < 1e-12
        {
            return Err("Direction ou occupation invalide".into());
        }
        Ok(())
    }
    pub fn skip(&self) -> bool {
        self.empty_space_skip == 1 && self.detail_amplitude.abs() <= 7.
    }
    pub fn ray_steps(&self) -> u32 {
        self.ray_steps.round().max(8.) as u32
    }
    pub fn light_steps(&self) -> u32 {
        self.light_steps.round().max(1.) as u32
    }
}
