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

/// Native recipe projection. The frozen serde contract above still rejects these keys.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NativeLook {
    #[cfg(not(target_arch = "wasm32"))]
    #[serde(default, skip_serializing_if = "is_zero")]
    pub multi_scatter: f64,
    pub fire_glow: f64,
    pub fire_glow_radius: f64,
    pub edge_fade: f64,
    pub edge_fade_cells: f64,
    pub sharpen: f64,
}
#[cfg(not(target_arch = "wasm32"))]
fn is_zero(value: &f64) -> bool {
    *value == 0.
}

impl NativeLook {
    #[cfg(not(target_arch = "wasm32"))]
    pub fn reference(id: &str) -> Result<Self, String> {
        let catalog: std::collections::BTreeMap<String, Self> =
            serde_json::from_str(include_str!("../../assets/native-look.json"))
                .map_err(|e| e.to_string())?;
        catalog
            .get(id)
            .copied()
            .ok_or_else(|| format!("Recette native inconnue : {id}"))
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn extract(value: &mut Value) -> Result<Option<Self>, String> {
        let Some(map) = value.as_object_mut() else {
            return Err("Objet de rendu requis".into());
        };
        let mut native = serde_json::Map::new();
        for key in [
            "multiScatter",
            "fireGlow",
            "fireGlowRadius",
            "edgeFade",
            "edgeFadeCells",
            "sharpen",
        ] {
            if let Some(v) = map.remove(key) {
                native.insert(key.into(), v);
            }
        }
        if native.is_empty() {
            return Ok(None);
        }
        let p: Self = serde_json::from_value(Value::Object(native)).map_err(|e| e.to_string())?;
        if !(0. ..=1.).contains(&p.multi_scatter)
            || !(0. ..=4.).contains(&p.fire_glow)
            || !(1. ..=24.).contains(&p.fire_glow_radius)
            || !matches!(p.edge_fade, 0. | 1.)
            || !(1. ..=32.).contains(&p.edge_fade_cells)
            || !(0. ..=2.).contains(&p.sharpen)
        {
            return Err("Paramètre de rendu natif hors bornes".into());
        }
        Ok(Some(p))
    }

    pub(crate) fn split(value: Value) -> Result<(FlameRenderParams, Option<Self>), String> {
        #[cfg(not(target_arch = "wasm32"))]
        let (value, native) = {
            let mut value = value;
            let native = Self::extract(&mut value)?;
            (value, native)
        };
        #[cfg(target_arch = "wasm32")]
        let native = None;
        Ok((FlameRenderParams::from_value(value)?, native))
    }
}
