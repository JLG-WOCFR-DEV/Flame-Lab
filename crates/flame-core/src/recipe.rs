//! TS is the sole recipe source; rust:export resolves defaults and checks drift.
use crate::grid::{Grid, Tier};
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Shape {
    Sphere,
    Capsule,
    Box,
}
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Fuel,
    Force,
    Quench,
    Heat,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Brush {
    pub id: String,
    pub kind: Kind,
    pub shape: Shape,
    pub enabled: bool,
    pub a: [f64; 3],
    pub b: [f64; 3],
    pub radius: f64,
    pub softness: f64,
    pub direction: [f64; 3],
    pub speed: f64,
    pub velocity_response: f64,
    pub fuel_rate: f64,
    pub heat: f64,
    pub strength: f64,
    pub flicker: f64,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Solid {
    pub shape: Shape,
    pub a: [f64; 3],
    pub b: [f64; 3],
    pub radius: f64,
}
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Boundary {
    pub top_open: u8,
    pub sides_open: u8,
}
impl Boundary {
    pub fn flags(self) -> [f64; 2] {
        [f64::from(self.top_open), f64::from(self.sides_open)]
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
    pub id: String,
    pub world_height: f64,
    pub aspect: [f64; 3],
    pub boundary: Boundary,
    pub combustion: Value,
    pub flow: Value,
    pub render: Value,
    pub camera: Value,
    pub brushes: Vec<Brush>,
    pub solids: Vec<Solid>,
}
#[derive(Deserialize)]
struct Catalog {
    schema: u32,
    recipes: Vec<Recipe>,
}
pub fn decode_catalog(source: &str) -> Result<Vec<Recipe>, String> {
    let c: Catalog = serde_json::from_str(source).map_err(|e| e.to_string())?;
    if c.schema != 1 {
        return Err("Version de catalogue inconnue".into());
    }
    if c.recipes.len() != 6 {
        return Err("Six recettes requises".into());
    }
    let mut ids = std::collections::HashSet::new();
    for p in &c.recipes {
        if !ids.insert(&p.id) {
            return Err("Identifiant de recette dupliqué".into());
        }
        p.validate()?;
    }
    Ok(c.recipes)
}
pub fn recipes() -> Vec<Recipe> {
    decode_catalog(include_str!("../assets/recipes.json")).expect("export TS versionné")
}
pub fn get(id: &str) -> Result<Recipe, String> {
    recipes()
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| format!("Recette inconnue : {id}"))
}
/// Opt-in to C75/C76. Shared and wasm callers of get() retain their frozen projection.
#[cfg(not(target_arch = "wasm32"))]
pub fn native(id: &str) -> Result<Recipe, String> {
    let mut recipe = get(id)?;
    let look = serde_json::to_value(crate::render::NativeLook::reference(id)?)
        .map_err(|e| e.to_string())?;
    recipe
        .render
        .as_object_mut()
        .unwrap()
        .extend(look.as_object().unwrap().clone());
    Ok(recipe)
}
impl Recipe {
    pub fn validate(&self) -> Result<(), String> {
        Grid::new(Tier::M, self.world_height, self.aspect)?;
        if self.boundary.top_open > 1 || self.boundary.sides_open > 1 {
            return Err("Conditions de bord invalides".into());
        }
        let scalar = |object: &Value, key: &str| -> Result<f64, String> {
            object[key]
                .as_f64()
                .filter(|v| (*v as f32).is_finite())
                .ok_or_else(|| format!("Paramètre numérique invalide : {key}"))
        };
        for (object, keys) in [
            (
                &self.combustion,
                "burnRate ignitionHeat ignitionWidth heatRelease sootYield radiativeCooling linearCooling sootOxidation sootOxidationHeat sootOxidationFuelCut sootDissipation fuelDissipation expansion",
            ),
            (
                &self.flow,
                "buoyancy sootWeight vorticity vorticityFlameBoost turbulence turbulenceScale turbulenceRise drag confinementHeatMin confinementHeatMax confinementSourceCut confinementFloor viscosity viscosityHeat spongeSide spongeTop spongeCells",
            ),
            (
                &self.render,
                "exposure kelvinBase kelvinPerHeat heatFloor emissionGamma gasGlow blueStrength blueSootCut sootExtinction smokeAlbedo anisotropy detailAmplitude detailScale detailRise raySteps lightSteps",
            ),
            (&self.camera, "fov"),
        ] {
            for key in keys.split_whitespace() {
                scalar(object, key)?;
            }
        }
        let vector = |object: &Value, key: &str| -> Result<[f64; 3], String> {
            let values = object[key]
                .as_array()
                .filter(|v| v.len() == 3)
                .ok_or_else(|| format!("Vecteur invalide : {key}"))?;
            let mut out = [0.0; 3];
            for i in 0..3 {
                out[i] = values[i]
                    .as_f64()
                    .filter(|v| (*v as f32).is_finite())
                    .ok_or_else(|| format!("Vecteur non représentable : {key}"))?;
            }
            Ok(out)
        };
        vector(&self.flow, "wind")?;
        for key in ["lightColor", "ambientColor", "blueColor"] {
            vector(&self.render, key)?;
        }
        let light = vector(&self.render, "lightDirection")?;
        let eye = vector(&self.camera, "position")?;
        let target = vector(&self.camera, "target")?;
        if light.iter().map(|v| v * v).sum::<f64>() < 1e-12
            || eye
                .iter()
                .zip(target)
                .map(|(a, b)| (a - b).powi(2))
                .sum::<f64>()
                <= 1e-12
            || !(0.0..179.0).contains(&scalar(&self.camera, "fov")?)
            || scalar(&self.combustion, "ignitionWidth")? <= 0.0
            || scalar(&self.combustion, "sootOxidationFuelCut")? <= 0.0
            || scalar(&self.render, "blueSootCut")? <= 0.0
        {
            return Err("Paramètres dégénérés".into());
        }
        if self.solids.iter().any(|s| {
            s.a.iter()
                .chain(&s.b)
                .chain([&s.radius])
                .any(|v| !(*v as f32).is_finite())
                || s.radius < 0.0
        }) {
            return Err("Solide invalide".into());
        }
        crate::cpu::brushes::pack(&self.brushes, SIMULATION_DT)?;
        Ok(())
    }
    pub fn grid(&self, tier: Tier) -> Grid {
        Grid::new(tier, self.world_height, self.aspect).expect("grille de recette exportée")
    }
}

use crate::{
    cpu::number,
    sim::{HEIGHT, SIMULATION_DT, WIDTH},
};
fn normalized(v: [f64; 3]) -> [f64; 3] {
    let len = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    v.map(|x| x / len)
}
pub(crate) fn uniforms(recipe: &Recipe, grid: &Grid) -> Vec<f32> {
    let s = serde_json::to_value(recipe).expect("recipe parameters");
    let k = &s["combustion"];
    let f = &s["flow"];
    let r = &s["render"];
    let mut out = vec![0.0, SIMULATION_DT as f32, grid.cell_size as f32, 0.0];
    let mut push = |values: [f64; 4]| out.extend(values.map(|v| v as f32));
    push([
        number(k, "burnRate"),
        number(k, "ignitionHeat"),
        number(k, "ignitionWidth"),
        number(k, "heatRelease"),
    ]);
    push([
        number(k, "sootYield"),
        number(k, "radiativeCooling"),
        number(k, "linearCooling"),
        number(k, "sootOxidation"),
    ]);
    push([
        number(k, "sootOxidationHeat"),
        number(k, "sootOxidationFuelCut"),
        number(k, "sootDissipation"),
        number(k, "fuelDissipation"),
    ]);
    push([
        number(k, "expansion"),
        number(f, "buoyancy"),
        number(f, "sootWeight"),
        number(f, "vorticity"),
    ]);
    push([
        number(f, "vorticityFlameBoost"),
        number(f, "turbulence"),
        number(f, "turbulenceScale"),
        number(f, "turbulenceRise"),
    ]);
    push([
        f["wind"][0].as_f64().unwrap(),
        f["wind"][1].as_f64().unwrap(),
        f["wind"][2].as_f64().unwrap(),
        number(f, "drag"),
    ]);
    push([
        number(r, "exposure"),
        number(r, "kelvinBase"),
        number(r, "kelvinPerHeat"),
        number(r, "heatFloor"),
    ]);
    push([
        number(r, "emissionGamma"),
        number(r, "gasGlow"),
        number(r, "blueStrength"),
        number(r, "blueSootCut"),
    ]);
    push([
        number(r, "sootExtinction"),
        number(r, "smokeAlbedo"),
        number(r, "anisotropy"),
        number(r, "detailAmplitude"),
    ]);
    push([
        number(r, "detailScale"),
        number(r, "detailRise"),
        number(r, "raySteps"),
        number(r, "lightSteps"),
    ]);
    let vector = |p: &Value, k: &str| std::array::from_fn(|i| p[k][i].as_f64().unwrap());
    for v in [
        normalized(vector(r, "lightDirection")),
        vector(r, "lightColor"),
        vector(r, "ambientColor"),
        vector(r, "blueColor"),
    ] {
        push([v[0], v[1], v[2], 0.0]);
    }
    let eye = vector(&s["camera"], "position");
    // Use the renderer's lookAt basis, including its finite fallback at the poles.
    let camera = crate::render::Camera::new(
        serde_json::from_value(recipe.camera.clone()).expect("validated pose"),
        recipe.world_height,
        [WIDTH, HEIGHT],
    )
    .expect("validated camera");
    let [forward, right, up] = camera.basis();
    let tangent = (number(&s["camera"], "fov").to_radians() / 2.0).tan();
    for v in [
        eye,
        forward,
        right.map(|v| v * tangent * f64::from(WIDTH) / f64::from(HEIGHT)),
        up.map(|v| v * tangent),
    ] {
        push([v[0], v[1], v[2], 0.0]);
    }
    push([
        f64::from(WIDTH / 2),
        f64::from(HEIGHT / 2),
        f64::from(WIDTH),
        f64::from(HEIGHT),
    ]);
    let linear = |v: f64| {
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    push([
        linear(11.0 / 255.0),
        linear(11.0 / 255.0),
        linear(14.0 / 255.0),
        0.0,
    ]);
    push([
        f64::from(recipe.boundary.top_open),
        f64::from(recipe.boundary.sides_open),
        0.0,
        0.0,
    ]);
    out.extend(crate::cpu::brushes::pack(&recipe.brushes, SIMULATION_DT).expect("recipe brushes"));
    // C48 stabilizers after the brush array, so earlier offsets stay fixed.
    out.extend(stabilizer_uniforms(recipe));
    out
}
/// Vec4 index of the first stabilizer uniform (after 22 vec4s and 40 brush vec4s).
pub(crate) const STABILIZER_VEC4: usize = 62;
pub(crate) fn stabilizer_uniforms(recipe: &Recipe) -> [f32; 12] {
    let f = |key| number(&recipe.flow, key) as f32;
    [
        f("confinementHeatMin"),
        f("confinementHeatMax"),
        f("confinementSourceCut"),
        f("confinementFloor"),
        f("viscosity"),
        f("viscosityHeat"),
        f("spongeSide"),
        f("spongeTop"),
        f("spongeCells"),
        0.0,
        0.0,
        0.0,
    ]
}

/// A CPU-only plan for the frozen renderer. The caller retains the canonical
/// SceneDocument, including every field absent from this projection.
#[cfg(not(target_arch = "wasm32"))]
#[derive(Debug)]
pub struct DocumentRecipe {
    pub recipe: Recipe,
    pub grid: Grid,
    pub retained: Vec<String>,
}

#[cfg(not(target_arch = "wasm32"))]
impl DocumentRecipe {
    pub fn prepare(document: &crate::document::SceneDocument) -> Result<Self, String> {
        let doc = document.value();
        let mut recipe = native(document.preset())?;
        recipe.camera = doc["camera"].clone();
        let mut retained = Vec::new();
        for (group, target) in [
            ("combustion", &mut recipe.combustion),
            ("flow", &mut recipe.flow),
            ("render", &mut recipe.render),
        ] {
            for (key, value) in doc[group].as_object().unwrap() {
                if let Some(slot) = target.get_mut(key) {
                    *slot = value.clone();
                } else {
                    retained.push(format!("{group}.{key}"));
                }
            }
        }
        // The studio normalises the light direction before shading
        // (FlameVolumeRenderer). An admitted direction may be as short as
        // 1e-6 yet fall below the frozen squared-norm guards (< 1e-12) by
        // rounding: project the unit vector in that case only, so every
        // other projection stays identical to the document.
        if let Some(dir) = recipe.render.get_mut("lightDirection") {
            let v: [f64; 3] = std::array::from_fn(|i| dir[i].as_f64().unwrap_or(f64::NAN));
            let norm = crate::document::js_hypot3(v);
            let squared: f64 = v.iter().map(|x| x * x).sum();
            if squared < 1e-12 && norm.is_finite() && norm > 0. {
                *dir = serde_json::json!(v.map(|x| x / norm));
            }
        }
        for key in doc.as_object().unwrap().keys() {
            if !matches!(
                key.as_str(),
                "version"
                    | "preset"
                    | "tier"
                    | "camera"
                    | "flow"
                    | "render"
                    | "combustion"
                    | "domainScale"
                    | "domainSteps"
            ) {
                retained.push(key.clone());
            }
        }
        // Keep cell size fixed when extending an axis (gridSpec.ts). with_grid
        // takes the final physical height and enforces the frozen cell budget.
        let tier = document.tier();
        recipe.world_height *= doc["domainScale"].as_f64().unwrap_or(1.);
        let base = recipe.grid(tier);
        let grid = if let Some(steps) = doc["domainSteps"].as_array() {
            let dims = std::array::from_fn(|i| {
                (i64::from(base.dims[i]) + (steps[i].as_f64().unwrap() * 16.) as i64) as u32
            });
            recipe.world_height = base.cell_size * f64::from(dims[1]);
            Grid::with_dims(tier, recipe.world_height, dims)?
        } else {
            base
        };
        recipe.validate()?;
        crate::render::Render::validate_recipe(&recipe)?;
        Ok(Self {
            recipe,
            grid,
            retained,
        })
    }
}
