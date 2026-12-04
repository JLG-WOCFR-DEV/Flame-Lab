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
    #[serde(skip)]
    pub(crate) native: Option<NativeSimulation>,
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
/// Selected only by the native document client. The frozen catalogue never opts in.
#[derive(Clone, Debug, Default)]
pub(crate) struct NativeSimulation {
    gust: Option<WindGust>,
    orientation: Option<WindOrientation>,
    pub profiles: [[f32; 4]; 8], // edge retreat, radial falloff, fuel gain
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct WindOrientation {
    pub bearing: f64,
    pub elevation: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WindGust {
    frequency: f64,
    peak: [f64; 3],
    #[serde(default)]
    spread: f64,
    #[serde(default)]
    variation: f64,
    #[serde(default)]
    duration_variation: f64,
    #[serde(default)]
    gap_variation: f64,
}

impl WindGust {
    fn sample(index: u32, salt: u32) -> f64 {
        let v = (index ^ salt).wrapping_mul(0x21f0aaad);
        let v = (v ^ (v >> 15)).wrapping_mul(0x735a2d97);
        f64::from(v ^ (v >> 15)) / 4294967296.
    }

    fn at(&self, base: [f64; 3], seconds: f64) -> [f64; 3] {
        let mut phase = seconds * self.frequency / 60.;
        let mut index = phase.floor() as u32;
        if self.duration_variation != 0. || self.gap_variation != 0. {
            let pair = (phase / 2.).floor() as u32;
            let mut elapsed = phase - 2. * f64::from(pair);
            let mut duration =
                0.5 + (Self::sample(pair, 56911) - 0.5) * self.duration_variation / 100.;
            let gap = 0.5 + (Self::sample(pair, 39119) - 0.5) * self.gap_variation / 100.;
            index = pair * 2;
            if elapsed >= duration + gap {
                elapsed -= duration + gap;
                duration = 1. - duration;
                index += 1;
            }
            if elapsed >= duration {
                return base;
            }
            phase = elapsed / duration;
        }
        let pulse = (0.5 - 0.5 * (std::f64::consts::TAU * phase).cos()).powi(3);
        let scale = 1. - self.variation / 100. * Self::sample(index, 17939);
        let [x, y, z] = self.peak;
        let mut peak = self.peak;
        if self.spread != 0. {
            let horizontal = x.hypot(z);
            let (ux, uz) = if horizontal > 0. {
                (-z / horizontal, x / horizontal)
            } else {
                (1., 0.)
            };
            let cos = 1. - Self::sample(index, 42131) * (1. - self.spread.to_radians().cos());
            let (az_sin, az_cos) = (Self::sample(index, 87121) * std::f64::consts::TAU).sin_cos();
            let sin = (1. - cos * cos).max(0.).sqrt();
            let u = sin * az_cos * horizontal.hypot(y);
            let v = sin * az_sin;
            peak = [
                x * cos + ux * u + y * uz * v,
                y * cos + (z * ux - x * uz) * v,
                z * cos + uz * u - y * ux * v,
            ];
        }
        std::array::from_fn(|i| base[i] + peak[i] * scale * pulse)
    }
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
#[cfg(not(target_arch = "wasm32"))]
pub use crate::scene::catalogue::RecipeEntry;

#[cfg(not(target_arch = "wasm32"))]
pub fn native_catalogue() -> &'static [RecipeEntry] {
    &crate::scene::catalogue::catalogue().recipes
}

/// Opt-in to C75/C76. Shared and wasm callers of get() retain their frozen projection.
#[cfg(not(target_arch = "wasm32"))]
pub fn native(id: &str) -> Result<Recipe, String> {
    if let Some(reason) = native_catalogue()
        .iter()
        .find(|entry| entry.id == id)
        .and_then(|entry| entry.unavailable.as_deref())
    {
        return Err(format!("Recette {id} non disponible en natif. {reason}"));
    }
    if id == "couloir" {
        let entry = native_catalogue()
            .iter()
            .find(|entry| entry.id == id)
            .ok_or("Couloir absent du catalogue")?;
        let recipe: Recipe =
            serde_json::from_value(entry.expected.clone()).map_err(|error| error.to_string())?;
        recipe.validate()?;
        return Ok(recipe);
    }
    let native_export = match id {
        "cabane" => Some(include_str!("../assets/native-cabin.json")),
        "festival" => Some(include_str!("../assets/native-festival.json")),
        "arene" => Some(include_str!("../assets/native-arene.json")),
        _ => None,
    };
    if let Some(source) = native_export {
        let recipe: Recipe = serde_json::from_str(source).map_err(|error| error.to_string())?;
        recipe.validate()?;
        return Ok(recipe);
    }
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
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn select_native(&mut self, doc: &Value) -> Result<(), String> {
        let optional = |key: &str| doc.get(key).cloned().unwrap_or(Value::Null);
        let mut native = NativeSimulation {
            gust: serde_json::from_value(optional("gust")).map_err(|e| e.to_string())?,
            orientation: serde_json::from_value(optional("windOrientation"))
                .map_err(|e| e.to_string())?,
            ..Default::default()
        };
        // C80 profiles exported independently of the frozen recipe catalogue.
        let profiles: std::collections::BTreeMap<
            String,
            std::collections::BTreeMap<String, [f32; 3]>,
        > = serde_json::from_str(include_str!("../assets/native-fuel-profiles.json"))
            .map_err(|e| e.to_string())?;
        if let Some(brushes) = profiles.get(&self.id) {
            for (i, b) in self.brushes.iter().enumerate() {
                if let Some(&[edge, falloff, gain]) = brushes.get(&b.id) {
                    native.profiles[i] = [edge, falloff, gain, 0.];
                }
            }
        }
        self.native = Some(native);
        for key in ["oxygenDemand", "sootFormation", "oxygenMix"] {
            self.combustion[key] = 0.into();
        }
        Ok(())
    }
    fn base_wind(&self) -> [f64; 3] {
        std::array::from_fn(|i| self.flow["wind"][i].as_f64().expect("validated wind"))
    }
    pub fn wind_at(&self, seconds: f64) -> [f64; 3] {
        let base = self.base_wind();
        self.native
            .as_ref()
            .and_then(|n| n.gust.as_ref())
            .map_or(base, |gust| gust.at(base, seconds))
    }
    /// The same direction as the studio wind controls: flow, remembered calm angles,
    /// or the gust peak when a calm scene has no saved angles.
    pub fn wind_orientation(&self) -> Option<WindOrientation> {
        let native = self.native.as_ref()?;
        let mut direction = self.base_wind();
        if direction == [0.; 3] {
            if let Some(angles) = native.orientation {
                return Some(angles);
            }
            if let Some(gust) = &native.gust {
                direction = gust.peak;
            }
        }
        let [x, y, z] = direction;
        Some(WindOrientation {
            bearing: (z.atan2(x).to_degrees() + 360.) % 360.,
            elevation: y.atan2(x.hypot(z)).to_degrees(),
        })
    }
    pub(crate) fn uses_native_reaction(&self) -> bool {
        self.native.as_ref().is_some_and(|options| {
            self.oxygen()[0] > 0. || options.profiles.iter().any(|profile| profile[2] != 0.)
        })
    }
    pub(crate) fn has_gust(&self) -> bool {
        self.native.as_ref().is_some_and(|n| n.gust.is_some())
    }
    pub(crate) fn oxygen(&self) -> [f32; 3] {
        if self.native.is_none() {
            return [0.; 3];
        }
        ["oxygenDemand", "sootFormation", "oxygenMix"].map(|k| number(&self.combustion, k) as f32)
    }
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
        if self.native.is_some() {
            for (key, max) in [
                ("oxygenDemand", 8.),
                ("sootFormation", 50.),
                ("oxygenMix", 20.),
            ] {
                if !(0. ..=max).contains(&scalar(&self.combustion, key)?) {
                    return Err(format!("Combustion hors bornes : {key}"));
                }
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
        f64::from(recipe.native.is_some()),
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
        recipe.oxygen()[0],
        recipe.oxygen()[1],
        recipe.oxygen()[2],
    ]
}

/// A validated native scene plan. The caller retains the canonical
/// SceneDocument, including every field absent from this projection.
#[cfg(not(target_arch = "wasm32"))]
#[derive(Debug)]
pub struct DocumentRecipe {
    pub recipe: Recipe,
    pub grid: Grid,
    pub retained: Vec<String>,
    pub(crate) prop_positions: Option<Vec<crate::scene::PropMesh>>,
    pub(crate) decor: Option<crate::scene::catalogue::PreparedDecor>,
}

#[cfg(not(target_arch = "wasm32"))]
impl DocumentRecipe {
    /// Scene v1 materializes recipe defaults. A profile owns those defaults,
    /// while a deliberate document edit overrides it (studioRenderOverrides).
    pub fn render_overrides(
        &self,
        document: &crate::document::SceneDocument,
    ) -> Result<Value, String> {
        let defaults = native(document.preset())?.render;
        Ok(Value::Object(
            document.value()["render"]
                .as_object()
                .expect("document validé")
                .iter()
                .filter_map(|(key, authored)| {
                    if crate::render::profiles::manages_document_value(key) {
                        let default = if key == "multiScatter" {
                            Some(defaults[key].as_f64().unwrap_or(0.))
                        } else {
                            defaults[key].as_f64()
                        };
                        if authored.as_f64() == default {
                            return None;
                        }
                    }
                    self.recipe
                        .render
                        .get(key)
                        .map(|projected| (key.clone(), projected.clone()))
                })
                .collect(),
        ))
    }

    /// Validate the combined settings edit without rebuilding the scene geometry.
    pub fn validate_settings(document: &crate::document::SceneDocument) -> Result<(), String> {
        let plan = Self::project_settings(document)?;
        plan.recipe.validate()?;
        crate::render::Render::validate_recipe(&plan.recipe)
    }

    fn project_settings(document: &crate::document::SceneDocument) -> Result<Self, String> {
        let doc = document.value();
        let mut recipe = native(document.preset())?;
        recipe.select_native(doc)?;
        recipe.camera = doc["camera"].clone();
        let mut retained = Vec::new();
        for (group, target) in [
            ("combustion", &mut recipe.combustion),
            ("flow", &mut recipe.flow),
            ("render", &mut recipe.render),
        ] {
            for (key, value) in doc[group].as_object().unwrap() {
                if group == "render" && key == "multiScatter" {
                    // The native recipe omits the zero default when serialized.
                    target[key] = value.clone();
                } else if let Some(slot) = target.get_mut(key) {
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
                    | "gust"
                    | "windOrientation"
                    | "domainScale"
                    | "domainSteps"
                    | "emitters"
                    | "obstacles"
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
        Ok(Self {
            recipe,
            grid,
            retained,
            prop_positions: None,
            decor: None,
        })
    }

    pub fn prepare(document: &crate::document::SceneDocument) -> Result<Self, String> {
        let mut plan = Self::project_settings(document)?;
        let doc = document.value();
        let recipe = &mut plan.recipe;
        if let Some(emitters) = doc["emitters"].as_object() {
            for brush in &mut recipe.brushes {
                if let Some(position) = emitters.get(&brush.id) {
                    let position = xyz(position);
                    move_capsule(&brush.shape, &mut brush.a, &mut brush.b, position);
                }
            }
        }
        let mut offsets = Vec::new();
        if let Some(obstacles) = doc["obstacles"].as_object() {
            offsets.resize(recipe.solids.len(), None);
            for (index, solid) in recipe.solids.iter_mut().enumerate() {
                if let Some(position) = obstacles.get(&format!("solide-{index}")) {
                    let position = xyz(position);
                    offsets[index] =
                        Some(std::array::from_fn(|axis| position[axis] - solid.a[axis]));
                    move_capsule(&solid.shape, &mut solid.a, &mut solid.b, position);
                }
            }
        }
        plan.prop_positions = if offsets.iter().any(Option::is_some) {
            Some(crate::scene::placed_recipe_props(&recipe.id, &offsets)?)
        } else {
            None
        };
        plan.decor = document
            .moved_decor()
            .map(|decor| {
                let position = xyz(&doc["obstacles"][format!("decor-{}", decor.id)]);
                decor.prepare(&plan.grid, Some(position), plan.prop_positions.as_deref())
            })
            .transpose()?;
        recipe.validate()?;
        crate::render::Render::validate_recipe(recipe)?;
        Ok(plan)
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn xyz(value: &Value) -> [f64; 3] {
    std::array::from_fn(|axis| value[axis].as_f64().expect("position validée"))
}

#[cfg(not(target_arch = "wasm32"))]
fn move_capsule(shape: &Shape, a: &mut [f64; 3], b: &mut [f64; 3], position: [f64; 3]) {
    if *shape == Shape::Capsule {
        *b = std::array::from_fn(|axis| b[axis] - a[axis] + position[axis]);
    }
    *a = position;
}

#[cfg(not(target_arch = "wasm32"))]
impl Recipe {
    pub(crate) fn apply_studio_wind(
        &mut self,
        document: &crate::document::SceneDocument,
    ) -> Result<(), String> {
        if self.id != document.preset() {
            return Err("Le vent doit conserver la recette active".into());
        }
        let doc = document.value();
        let gust = serde_json::from_value(doc["gust"].clone()).map_err(|e| e.to_string())?;
        let orientation =
            serde_json::from_value(doc["windOrientation"].clone()).map_err(|e| e.to_string())?;
        let wind = if let Some(wind) = doc["flow"].get("wind") {
            wind.clone()
        } else {
            native(&self.id)?.flow["wind"].clone()
        };
        if self.native.is_none() {
            return Err("Recette préparée pour le studio natif requise".into());
        }
        let options = self.native.as_mut().expect("recette native");
        options.gust = gust;
        options.orientation = orientation;
        self.flow["wind"] = wind;
        Ok(())
    }
}

/// Sample the shared gust model for the native studio's temporary wind levels.
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone)]
pub struct PlaybackGust(WindGust);

#[cfg(not(target_arch = "wasm32"))]
impl PlaybackGust {
    pub fn new(
        peak: [f64; 3],
        [
            frequency,
            spread,
            variation,
            duration_variation,
            gap_variation,
        ]: [f64; 5],
    ) -> Self {
        Self(WindGust {
            frequency,
            peak,
            spread,
            variation,
            duration_variation,
            gap_variation,
        })
    }

    pub fn at(&self, base: [f64; 3], seconds: f64) -> [f64; 3] {
        self.0.at(base, seconds)
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone)]
pub(crate) struct PlaybackWind {
    pub effective: [f64; 3],
    gust: Option<WindGust>,
}

#[cfg(not(target_arch = "wasm32"))]
impl Recipe {
    pub(crate) fn override_studio_wind(
        &mut self,
        previous: &mut Option<PlaybackWind>,
        wind: Option<[f64; 3]>,
    ) {
        if let Some(effective) = wind {
            let override_state = previous.get_or_insert_with(|| PlaybackWind {
                effective,
                gust: self.native.as_mut().and_then(|native| native.gust.take()),
            });
            override_state.effective = effective;
        } else if let Some(previous) = previous.take()
            && let Some(native) = &mut self.native
        {
            native.gust = previous.gust;
        }
    }
}

/// Native-only colour mixture. A neutral recipe uses the original pipelines.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn flame_regime(id: &str) -> f32 {
    if std::env::var("FLAME_NATIVE_FLAME_REGIMES").as_deref() != Ok("on") {
        return 0.;
    }
    native_catalogue()
        .iter()
        .find(|r| r.id == id)
        .map_or(0., |r| r.flame_regime)
}
