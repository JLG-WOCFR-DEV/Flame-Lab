//! Native render profiles and recipe-relative patches.
use crate::{grid::Tier, sim::Core};
use serde::Deserialize;
use serde_json::json;
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Profile {
    pub id: String,
    pub label: String,
    pub short_label: String,
    pub description: String,
    pub approximated: bool,
    pub recommended_tier: Tier,
    pub render_scale: Option<f64>,
    pub ray_steps: Option<u32>,
    pub light_steps: Option<u32>,
    pub max_pixel_ratio: f64,
    pub bloom_scale: f64,
    pub bloom_factor: f64,
    pub fire_glow_factor: f64,
    pub sharpen_factor: f64,
    pub detail_octaves: u8,
    pub detail_lattice: u8,
    pub multi_scatter: f64,
    pub light_update_stride: u32,
    pub floor_shadow: f64,
    pub decor_light: f64,
    pub decor_light_stride: u32,
    pub heat_haze: f64,
    pub maccormack: bool,
    pub pressure_cycles: u32,
}
const SOURCE: &str = include_str!("../../assets/render-profiles.json");
static PROFILES: LazyLock<BTreeMap<String, Profile>> =
    LazyLock::new(|| serde_json::from_str(SOURCE).expect("validated TS profiles"));

pub fn profile(id: &str) -> Result<&'static Profile, String> {
    PROFILES
        .get(id)
        .ok_or_else(|| format!("Profil natif inconnu : {id}"))
}

/// Effective grid and capability fallbacks for the selected profile.
#[must_use]
pub struct ProfileApplication {
    pub recommended_tier: Tier,
    pub active_tier: Tier,
    pub fallbacks: Vec<&'static str>,
}

impl Profile {
    fn render_patch(
        &self,
        recipe_id: &str,
        base: &super::FlameRenderParams,
        look: super::NativeLook,
        overrides: &serde_json::Map<String, serde_json::Value>,
    ) -> serde_json::Value {
        let id = self.id.as_str();
        let steps = if recipe_id == "brasier" && matches!(id, "detailed" | "ultra") {
            96.
        } else {
            self.ray_steps.map(f64::from).unwrap_or(base.ray_steps)
        };
        let mut patch = json!({
            "raySteps": steps,
            "lightSteps": self.light_steps.map(f64::from).unwrap_or(base.light_steps),
            "renderScale": self.render_scale.unwrap_or(base.render_scale),
            "bloomStrength": (base.bloom_strength * self.bloom_factor).clamp(0.,5.),
            "fireGlow": (look.fire_glow * self.fire_glow_factor).clamp(0.,4.),
            "sharpen": (look.sharpen * self.sharpen_factor).clamp(0.,2.),
            "detailAmplitude": if self.detail_octaves == 0 {0.} else {base.detail_amplitude}
        });
        patch.as_object_mut().unwrap().extend(overrides.clone());
        patch
    }
}

impl Core {
    pub fn set_profile_sampling(
        &mut self,
        bloom_scale: f64,
        light_stride: u32,
    ) -> Result<(), String> {
        if self.disposed || !(0.01..=1.).contains(&bloom_scale) || !(1..=4).contains(&light_stride)
        {
            return Err("Échantillonnage invalide".into());
        }
        self.render.light_stride = light_stride;
        if bloom_scale != self.render.bloom_scale {
            self.render.bloom_scale = bloom_scale;
            self.render.resize_targets(&self.device);
        }
        Ok(())
    }
    pub fn set_render_profile(&mut self, id: &str) -> Result<ProfileApplication, String> {
        use super::{NativeLook, decor_light::DecorLightMode};
        let spec = profile(id)?;
        if self.disposed || self.scene.is_none() || self.render.native_look().is_none() {
            return Err("Le profil requiert une scène native active".into());
        }
        let (base, look) = NativeLook::split(self.recipe.render.clone())?;
        let look = look.ok_or("Réglages de recette natifs requis")?;
        let request = self.heat_haze_request();
        let patch = spec.render_patch(self.recipe_id(), &base, look, &self.render_overrides);
        self.reconfigure_profile_grid(spec.recommended_tier)?;
        self.render.set_render_params(&self.device, &patch)?;
        self.set_profile_sampling(spec.bloom_scale, spec.light_update_stride)?;
        self.set_pressure_cycles(spec.pressure_cycles)?;
        self.apply_decor_light(self.decor_override.unwrap_or(if spec.decor_light == 0. {
            DecorLightMode::Point
        } else {
            DecorLightMode::Field
        }))?;
        self.set_decor_light_stride(spec.decor_light_stride)?;
        let (_, mode, reduced) = request.unwrap_or_default();
        self.set_heat_haze_profile(id, mode.as_deref(), reduced)?;
        Ok(ProfileApplication {
            active_tier: self.grid.tier,
            recommended_tier: spec.recommended_tier,
            fallbacks: [
                Some("maxPixelRatio: dimensions physiques fournies par le shell"),
                (spec.detail_lattice != 0).then_some("detailLattice: volume de bruit 3D"),
                (spec.detail_octaves > 1).then_some("detailOctaves: une octave"),
                (spec.multi_scatter > 0.).then_some("multiScatter: gain nul"),
                (spec.floor_shadow > 0.).then_some("floorShadow: gain nul"),
                (!spec.maccormack).then_some("maccormack: correction active"),
            ]
            .into_iter()
            .flatten()
            .collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn choix_explicite_preserve_la_recette() {
        let recipe = crate::recipe::native("brasier").unwrap();
        let original = recipe.render.clone();
        let (base, look) = super::super::NativeLook::split(original.clone()).unwrap();
        let overrides = json!({"fireGlow":0.25});
        for id in ["fluid", "ultra", "balanced"] {
            let patch = profile(id).unwrap().render_patch(
                "brasier",
                &base,
                look.unwrap(),
                overrides.as_object().unwrap(),
            );
            assert_eq!(patch["fireGlow"], 0.25);
            if id == "ultra" {
                assert_eq!(patch["raySteps"], 96.);
            }
        }
        assert_eq!(recipe.render, original);
    }
    #[test]
    fn typescript_table_and_negative_control() {
        let run = std::process::Command::new("node")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/tests/export-render-profiles.mjs"
            ))
            .output()
            .unwrap();
        assert!(run.status.success());
        let reference: serde_json::Value = serde_json::from_slice(&run.stdout).unwrap();
        let mut mirror: serde_json::Value = serde_json::from_str(SOURCE).unwrap();
        assert_eq!(reference, mirror);
        mirror["fluid"]["raySteps"] = json!(49);
        assert_ne!(reference, mirror);
        assert!(profile("unknown").is_err());
        assert_eq!(profile("fluid").unwrap().ray_steps, Some(48));
    }
}
