//! Static studio decor exported from the same assembly and voxeliser as TSL.
use crate::{grid::Tier, recipe, sim::Core};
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

impl StudioDecor {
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
        let plan = recipe::DocumentRecipe {
            recipe,
            grid,
            retained: Vec::new(),
        };
        let mut core = self.open_prepared(device, queue, format, plan)?;
        core.set_camera_pose(self.camera.clone())?;
        Ok(core)
    }

    pub(crate) fn open_prepared(
        &self,
        device: wgpu::Device,
        queue: wgpu::Queue,
        format: wgpu::TextureFormat,
        plan: recipe::DocumentRecipe,
    ) -> Result<Core, String> {
        let recipe::DocumentRecipe { recipe, grid, .. } = plan;
        if recipe.id != self.preset
            || grid.cell_size != recipe::native(&self.preset)?.grid(grid.tier).cell_size
        {
            return Err("Le décor requiert sa recette et ses dimensions d’origine".into());
        }
        super::validate_props(&self.props)?;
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
        let mut core = Core::with_native_grid(device, queue, format, recipe, grid)?;
        core.volumetric_mut()?.set_catalogue_obstacle_mask(&mask)?;
        // Keep the recipe's props and replace only the studio floor.
        let mut props = super::reference()
            .recipes
            .into_iter()
            .find(|r| r.id == self.preset)
            .ok_or("Accessoires de recette absents")?
            .props;
        props.extend_from_slice(&self.props);
        core.set_props(&props)?;
        Ok(core)
    }
}
