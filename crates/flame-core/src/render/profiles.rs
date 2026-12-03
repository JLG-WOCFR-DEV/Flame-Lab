//! Native render profiles and recipe-relative patches.
use super::DetailNoise;
use crate::{
    grid::Tier,
    quality::{Bounds, Decision, Direction, Governor, Policy, Settings},
    sim::VolumetricCore as Core,
};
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

fn governor_ceiling(id: &str) -> Result<&'static Profile, String> {
    if id == "basic" {
        return Err("Le profil Basique requiert un choix explicite".into());
    }
    profile(id)
}

pub(crate) fn manages_document_value(key: &str) -> bool {
    matches!(
        key,
        "raySteps"
            | "lightSteps"
            | "renderScale"
            | "bloomStrength"
            | "fireGlow"
            | "sharpen"
            | "multiScatter"
    )
}

/// Effective grid and capability fallbacks for the selected profile.
#[must_use]
pub struct ProfileApplication {
    pub recommended_tier: Tier,
    pub active_tier: Tier,
    pub fallbacks: Vec<&'static str>,
}

impl DetailNoise {
    fn for_profile(spec: &Profile, octaves: u8) -> Self {
        match (spec.detail_lattice, octaves) {
            (_, 0) => Self::Disabled,
            (0, _) => Self::Volume,
            (_, 1) => Self::OneLatticeOctave,
            _ => Self::TwoLatticeOctaves,
        }
    }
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
            "multiScatter": if id == "detailed" { self.multi_scatter } else { 0. },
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
    /// Select volume detail (0), or one/two lattice octaves on a native recipe.
    pub fn set_lattice_octaves(&mut self, octaves: u8) -> Result<(), String> {
        if self.disposed || self.render.native_look().is_none() || octaves > 2 {
            return Err("Octaves de treillis invalides".into());
        }
        let noise = match octaves {
            0 => DetailNoise::Volume,
            1 => DetailNoise::OneLatticeOctave,
            _ => DetailNoise::TwoLatticeOctaves,
        };
        if self.render.detail_noise != noise {
            self.render.detail_noise = noise;
            self.render.reset();
        }
        Ok(())
    }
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
    /// Select a fixed profile. This takes precedence over adaptive quality.
    pub fn set_render_profile(&mut self, id: &str) -> Result<ProfileApplication, String> {
        self.set_render_profile_with_grid(id, true)
    }

    pub(crate) fn set_render_profile_with_grid(
        &mut self,
        id: &str,
        recommended_grid: bool,
    ) -> Result<ProfileApplication, String> {
        let application = self.apply_render_profile(id, recommended_grid)?;
        self.quality = None;
        Ok(application)
    }

    fn apply_render_profile(
        &mut self,
        id: &str,
        recommended_grid: bool,
    ) -> Result<ProfileApplication, String> {
        use super::{NativeLook, decor_light::DecorLightMode};
        let spec = profile(id)?;
        if self.disposed || self.scene.is_none() || self.render.native_look().is_none() {
            return Err("Le profil requiert une scène native active".into());
        }
        let (base, look) = NativeLook::split(self.recipe.render.clone())?;
        let look = look.ok_or("Réglages de recette natifs requis")?;
        let request = self.heat_haze_request();
        let patch = spec.render_patch(self.recipe_id(), &base, look, &self.render_overrides);
        if recommended_grid {
            self.reconfigure_profile_grid(spec.recommended_tier)?;
        }
        self.render.set_render_params(&self.device, &patch)?;
        self.render.detail_noise = DetailNoise::for_profile(spec, spec.detail_octaves);
        self.render.reset();
        self.set_profile_sampling(spec.bloom_scale, spec.light_update_stride)?;
        self.set_pressure_cycles(spec.pressure_cycles)?;
        self.apply_decor_light(self.decor_override.unwrap_or(if spec.decor_light == 0. {
            DecorLightMode::Point
        } else {
            DecorLightMode::Field
        }))?;
        self.set_decor_light_stride(spec.decor_light_stride)?;
        self.render
            .set_smoke_irradiance(&self.device, matches!(id, "detailed" | "ultra"));
        let (_, mode, reduced) = request.unwrap_or_default();
        self.set_heat_haze_profile(id, mode.as_deref(), reduced)?;
        Ok(ProfileApplication {
            active_tier: self.grid.tier,
            recommended_tier: spec.recommended_tier,
            fallbacks: [
                Some("maxPixelRatio: dimensions physiques fournies par le shell"),
                (id != "detailed" && spec.multi_scatter > 0.).then_some("multiScatter: gain nul"),
                (spec.floor_shadow > 0.).then_some("floorShadow: gain nul"),
                (!spec.maccormack).then_some("maccormack: correction active"),
            ]
            .into_iter()
            .flatten()
            .collect(),
        })
    }
}

#[derive(Clone)]
pub(crate) struct AdaptiveProfile {
    ceiling: &'static Profile,
    active: &'static str,
    pub(crate) governor: Governor,
    detail_amplitude: f64,
}

impl Core {
    /// Enable adaptive quality with an explicit upper profile. Fixed selection
    /// via set_render_profile disables adaptation until it is enabled again.
    pub fn enable_quality_governor(&mut self, id: &str) -> Result<ProfileApplication, String> {
        let ceiling = governor_ceiling(id)?;
        let application = self.set_render_profile(id)?;
        let params = self.render.params();
        let (min_ray_steps, min_render_scale) = if id == "balanced" {
            (48, 0.5)
        } else {
            (32, 0.35)
        };
        let governor = Governor::new(
            self.grid.tier,
            Settings {
                ray_steps: params.ray_steps(),
                render_scale: params.render_scale,
                pressure_cycles: self.pressure_cycles,
                max_substeps: 2,
                detail_octaves: ceiling.detail_octaves,
            },
            Bounds {
                min_ray_steps,
                min_render_scale,
            },
        );
        self.quality = Some(AdaptiveProfile {
            ceiling,
            active: ceiling.id.as_str(),
            governor,
            detail_amplitude: params.detail_amplitude,
        });
        Ok(application)
    }

    /// Drop presentation timing history when the caller pauses or suspends.
    pub fn reset_quality_timing(&mut self) {
        self.render.reset();
        if let Some(quality) = &mut self.quality {
            quality.governor.reset_timing();
        }
    }

    /// Apply one CPU/presentation interval in milliseconds.
    pub fn govern(&mut self, frame_ms: f64) -> Result<Option<Decision>, String> {
        let Some(mut quality) = self.quality.clone().filter(|_| !self.disposed) else {
            return Ok(None);
        };
        let policy = if self.recipe_id() == "brasier"
            && matches!(quality.ceiling.id.as_str(), "detailed" | "ultra")
        {
            Policy::BRASIER
        } else {
            Policy::DEFAULT
        };
        let decision = quality.governor.advance(frame_ms, policy);
        let Some(mut decision) = decision else {
            self.quality = Some(quality);
            return Ok(None);
        };
        let next_profile = match (decision.suggested_tier, decision.direction) {
            (Some(tier), Direction::Lower) => match tier {
                Tier::S => "fluid",
                Tier::M => "balanced",
                Tier::L => "detailed",
                Tier::XL => unreachable!("the governor only suggests a lower tier"),
            },
            (_, Direction::Raise | Direction::Probe) => quality.ceiling.id.as_str(),
            _ => quality.active,
        };
        if next_profile != quality.active {
            let _ = self.apply_render_profile(next_profile, true)?;
            quality.active = next_profile;
            decision.profile = Some(next_profile);
        }
        if quality.active == quality.ceiling.id {
            let settings = decision.settings;
            let mut patch = json!({
                "raySteps": settings.ray_steps,
                "renderScale": settings.render_scale,
                "detailAmplitude": if settings.detail_octaves == 0 { 0. } else { quality.detail_amplitude },
            });
            patch
                .as_object_mut()
                .unwrap()
                .extend(self.render_overrides.clone());
            self.render.set_render_params(&self.device, &patch)?;
            self.set_pressure_cycles(settings.pressure_cycles)?;
        }
        let active = profile(next_profile)?;
        self.render.detail_noise = DetailNoise::for_profile(
            active,
            decision.settings.detail_octaves.min(active.detail_octaves),
        );
        self.render.reset();
        self.quality = Some(quality);
        Ok(Some(decision))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn le_gouverneur_exclut_basique() {
        assert_eq!(
            governor_ceiling("basic").unwrap_err(),
            "Le profil Basique requiert un choix explicite"
        );
        for id in ["fluid", "balanced", "detailed", "ultra"] {
            assert_eq!(governor_ceiling(id).unwrap().id, id);
        }
    }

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
