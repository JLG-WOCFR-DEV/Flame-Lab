//! Static studio decor exported from the same assembly and voxeliser as TSL.
use crate::{
    grid::{Grid, Tier},
    recipe,
    sim::Core,
};
use serde::Deserialize;

#[derive(Deserialize)]
pub(crate) struct Catalogue {
    pub recipes: Vec<RecipeEntry>,
    pub decors: Vec<StudioDecor>,
    pub corridor: CorridorData,
}

#[derive(Deserialize)]
pub(crate) struct CorridorData {
    pub scene: serde_json::Value,
    pub nozzle: Vec<super::PropMesh>,
    pub lighting: CorridorLighting,
    pub session: crate::session::CorridorSettings,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CorridorLighting {
    pub gain: f32,
    pub stride: u32,
    pub hemisphere: f64,
    pub key: f64,
    pub pilot_power: f64,
}

#[derive(Deserialize)]
pub struct RecipeEntry {
    pub id: String,
    pub label: String,
    pub unavailable: Option<String>,
    #[serde(rename = "flameRegime")]
    pub flame_regime: f32,
    pub(crate) expected: serde_json::Value,
}

#[derive(Deserialize)]
pub struct StudioDecor {
    pub id: String,
    pub label: String,
    pub preset: String,
    pub camera: crate::render::CameraPose,
    props: Vec<super::PropMesh>,
    masks: Vec<Mask>,
    collision: Vec<super::voxelize::Mesh>,
}

#[derive(Debug)]
pub(crate) struct PreparedDecor {
    pub id: String,
    pub props: Vec<super::PropMesh>,
    pub mask: Vec<u8>,
}

pub(super) fn translate_prop(prop: &mut super::PropMesh, delta: [f64; 3]) {
    for (coordinate, delta) in prop.world[3].iter_mut().zip(delta) {
        *coordinate = (f64::from(*coordinate) + delta) as f32;
    }
}

#[derive(Deserialize)]
struct Mask {
    tier: Tier,
    dims: [u32; 3],
    runs: Vec<[usize; 2]>,
}

pub(crate) fn catalogue() -> &'static Catalogue {
    static CATALOGUE: std::sync::OnceLock<Catalogue> = std::sync::OnceLock::new();
    CATALOGUE.get_or_init(|| {
        serde_json::from_str(include_str!("../../assets/native-recipes.json"))
            .expect("catalogue TS versionné")
    })
}

pub fn studio_decors() -> &'static [StudioDecor] {
    &catalogue().decors
}

#[cfg(feature = "test-scene-preparation")]
thread_local! {
    static DECOR_PREPARATIONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

impl StudioDecor {
    #[cfg(feature = "test-scene-preparation")]
    pub fn preparation_count() -> usize {
        DECOR_PREPARATIONS.get()
    }

    /// Open with the existing device. Decor selection stays outside document v1.
    pub fn open(
        &self,
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        tier: Tier,
    ) -> Result<Core, String> {
        let recipe = recipe::native(&self.preset)?;
        let grid = recipe.grid(tier);
        let decor = self.prepare(&grid, None, None)?;
        let mut core = Core::with_native_grid(device, queue, format, recipe, grid)?;
        core.apply_prepared_decor(decor)?;
        core.set_camera_pose(self.camera.clone())?;
        Ok(core)
    }

    pub(crate) fn prepare(
        &self,
        grid: &Grid,
        position: Option<[f64; 3]>,
        recipe_props: Option<&[super::PropMesh]>,
    ) -> Result<PreparedDecor, String> {
        #[cfg(feature = "test-scene-preparation")]
        DECOR_PREPARATIONS.set(DECOR_PREPARATIONS.get() + 1);
        if position.is_none()
            && grid.cell_size != recipe::native(&self.preset)?.grid(grid.tier).cell_size
        {
            return Err("Le décor requiert sa recette et ses dimensions d’origine".into());
        }
        let mask = if let Some(position) = position {
            super::voxelize::mask(grid, &self.collision, position)?
        } else {
            let layout = self
                .masks
                .iter()
                .find(|m| m.tier == grid.tier && m.dims == grid.dims)
                .ok_or("Masque du décor absent pour cette grille")?;
            let mut mask = vec![0; grid.cell_count];
            let mut end = 0;
            for &[start, stop] in &layout.runs {
                if start < end || start >= stop || stop > mask.len() {
                    return Err("Masque du décor invalide".into());
                }
                mask[start..stop].fill(255);
                end = stop;
            }
            mask
        };
        // Keep the recipe's props and replace only the studio floor.
        let mut props = if let Some(props) = recipe_props {
            props[1..].to_vec()
        } else {
            super::reference()
                .recipes
                .into_iter()
                .find(|r| r.id == self.preset)
                .ok_or("Accessoires de recette absents")?
                .props
        };
        let first = props.len();
        props.extend_from_slice(&self.props);
        if let Some(position) = position {
            for prop in &mut props[first..] {
                translate_prop(prop, position);
            }
        }
        super::validate_props(&props)?;
        Ok(PreparedDecor {
            id: self.id.clone(),
            props,
            mask,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placed_decors_match_the_tsl_collision_masks() {
        // FNV-1a and occupied cells from the C5 TS voxelizer on the same poses.
        for (id, tier, pose, expected) in [
            ("piece", Tier::M, [0.1, 0.12, -0.2], (90_970, 0xf1644dc1)),
            (
                "bougie",
                Tier::S,
                [0.021, 0.036, -0.014],
                (40_225, 0xef9b1950),
            ),
        ] {
            let decor = studio_decors().iter().find(|decor| decor.id == id).unwrap();
            let recipe = recipe::native(&decor.preset).unwrap();
            let mut document = serde_json::json!({"version":2,"preset":decor.preset,"tier":tier,"camera":recipe.camera,
                "combustion":{},"flow":{},"render":{},"obstacles":{(format!("decor-{id}")):pose}});
            let plan = |value: &serde_json::Value| {
                let doc = crate::document::parse(&value.to_string()).unwrap();
                recipe::DocumentRecipe::prepare(&doc).unwrap()
            };
            let placed = plan(&document).decor.unwrap();
            document.as_object_mut().unwrap().remove("obstacles");
            let stationary = decor.prepare(&plan(&document).grid, None, None).unwrap();
            let hash = placed.mask.iter().fold(0x811c9dc5u32, |hash, cell| {
                (hash ^ u32::from(*cell)).wrapping_mul(0x01000193)
            });
            assert_eq!(
                (placed.mask.iter().filter(|&&cell| cell != 0).count(), hash),
                expected,
                "{id}"
            );
            assert_ne!(placed.mask, stationary.mask, "{id}");
            let old = stationary.props.last().unwrap().world[3];
            let new = placed.props.last().unwrap().world[3];
            for i in 0..3 {
                assert!((f64::from(new[i]) - f64::from(old[i]) - pose[i]).abs() < 1e-6);
            }
        }
    }
}
