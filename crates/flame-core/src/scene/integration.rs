//! C43 wires the existing scene and volume passes; no shader or kernel changes.
use super::*;

#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy, serde::Deserialize)]
pub(super) struct SceneLight {
    pub hemisphere: f64,
    pub key: f64,
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(serde::Deserialize)]
struct ArenaScene {
    #[serde(flatten)]
    recipe: SceneRecipe,
    #[serde(rename = "sceneLight")]
    light: SceneLight,
}

pub struct CoreScene {
    pub pass: ScenePass,
    pub external_light: Option<cpu::FireLight>,
    /// Optional explicit bench timestamps; never allocated/read by the studio.
    pub queries: Option<wgpu::QuerySet>,
    light: cpu::FireLight,
    height: f64,
    gain: f64,
}
impl CoreScene {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        id: &str,
        size: [u32; 2],
    ) -> Result<Self, String> {
        let reference = reference();
        let recipe = reference.recipes.into_iter().find(|r| r.id == id);
        #[cfg(not(target_arch = "wasm32"))]
        let mut scene_light = None;
        #[cfg(not(target_arch = "wasm32"))]
        let recipe = match id {
            "cabane" => Some(
                serde_json::from_str(include_str!("../../assets/native-cabin-scene.json"))
                    .map_err(|e| e.to_string())?,
            ),
            "couloir" => Some(
                serde_json::from_value(super::catalogue::catalogue().corridor.scene.clone())
                    .map_err(|e| e.to_string())?,
            ),
            "festival" => Some(
                serde_json::from_str(include_str!("../../assets/native-festival-scene.json"))
                    .map_err(|e| e.to_string())?,
            ),
            "arene" => {
                let arena: ArenaScene =
                    serde_json::from_str(include_str!("../../assets/native-arene-scene.json"))
                        .map_err(|e| e.to_string())?;
                scene_light = Some(arena.light);
                Some(arena.recipe)
            }
            _ => recipe,
        };
        let recipe = recipe.ok_or("Recette scène inconnue")?;
        let mut pass = ScenePass::new(device, queue, size[0], size[1])?;
        #[cfg(not(target_arch = "wasm32"))]
        {
            pass.scene_light = scene_light;
        }
        let mut props = vec![reference.floor];
        props.extend(recipe.props);
        #[cfg(not(target_arch = "wasm32"))]
        if id == "couloir" {
            let corridor = &super::catalogue::catalogue().corridor;
            pass.corridor_lighting = Some(corridor.lighting);
            pass.scene_light = Some(SceneLight {
                hemisphere: corridor.lighting.hemisphere,
                key: corridor.lighting.key,
            });
            props.extend(corridor.nozzle.iter().cloned());
        }
        pass.set_props(&props)?;
        Ok(Self {
            pass,
            external_light: None,
            queries: None,
            light: cpu::FireLight::default(),
            height: recipe.world_height,
            gain: recipe.light_gain,
        })
    }
    #[allow(clippy::too_many_arguments)]
    pub fn encode(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        camera: &crate::render::Camera,
        key: [f64; 3],
        brushes: &[crate::recipe::Brush],
        tools: &[crate::recipe::Brush],
        time: f64,
        sample: Option<u32>,
    ) -> Result<(), String> {
        // The exact C41 basis includes its pole handling; both passes use one projection.
        let [f, r, u] = camera.basis();
        let z = f.map(|v| -v);
        let e = camera.pose.position;
        let view = [
            [r[0], u[0], z[0], 0.],
            [r[1], u[1], z[1], 0.],
            [r[2], u[2], z[2], 0.],
            [-cpu::dot(r, e), -cpu::dot(u, e), -cpu::dot(z, e), 1.],
        ]
        .map(|v| v.map(|x| x as f32));
        let t = (camera.pose.fov.to_radians() / 2.).tan();
        let depth = camera.far / (camera.far - camera.near);
        let projection = [
            [1. / (t * camera.aspect), 0., 0., 0.],
            [0., 1. / t, 0., 0.],
            [0., -2. * camera.framing_offset, -depth, -1.],
            [0., 0., -depth * camera.near, 0.],
        ]
        .map(|v| v.map(|x| x as f32));
        let point_light = self.external_light;
        #[cfg(not(target_arch = "wasm32"))]
        let point_light = if let Some(settings) = self.pass.corridor_lighting {
            let pilot = tools
                .iter()
                .find(|brush| brush.id == "porte-veilleuse" && brush.enabled);
            self.pass.update_nozzle(
                crate::session::corridor_nozzle_matrix(camera),
                pilot.is_some(),
            );
            if self.pass.decor.is_some() {
                Some(point_light.unwrap_or_else(|| {
                    pilot.map_or_else(cpu::FireLight::default, |brush| {
                        let mut position = brush.a;
                        position[1] += self.height * 0.12;
                        let flicker = 0.82
                            + 0.1 * (time * 11.3).sin()
                            + 0.06 * (time * 23.7 + 1.3).sin()
                            + 0.04 * (time * 5.1 + 0.4).sin();
                        cpu::FireLight {
                            position,
                            intensity: settings.pilot_power * self.gain * flicker,
                        }
                    })
                }))
            } else {
                point_light
            }
        } else {
            point_light
        };
        let light = if let Some(light) = point_light {
            light
        } else {
            let combined = brushes.iter().chain(tools).cloned().collect::<Vec<_>>();
            self.light.update(&combined, self.height, self.gain, time)?;
            self.light
        };
        self.pass.update(
            SceneCamera {
                view,
                projection,
                position: e.map(|v| v as f32),
            },
            key.map(|v| v as f32),
            light,
        )?;
        self.pass.encode(
            encoder,
            self.queries
                .as_ref()
                .zip(sample)
                .map(|(q, i)| wgpu::RenderPassTimestampWrites {
                    query_set: q,
                    beginning_of_pass_write_index: Some(i * 2),
                    end_of_pass_write_index: Some(i * 2 + 1),
                }),
        )
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn placed_recipe_props(
    id: &str,
    offsets: &[Option<[f64; 3]>],
) -> Result<Vec<PropMesh>, String> {
    let catalogue = reference();
    let mut recipe: SceneRecipe = match id {
        "cabane" => serde_json::from_str(include_str!("../../assets/native-cabin-scene.json")),
        "couloir" => serde_json::from_value(super::catalogue::catalogue().corridor.scene.clone()),
        "arene" => serde_json::from_str(include_str!("../../assets/native-arene-scene.json")),
        _ => Ok(catalogue
            .recipes
            .into_iter()
            .find(|r| r.id == id)
            .ok_or("Recette scène inconnue")?),
    }
    .map_err(|error| error.to_string())?;
    for (prop, offset) in recipe.props.iter_mut().zip(offsets) {
        if let Some(offset) = offset {
            super::catalogue::translate_prop(prop, *offset);
        }
    }
    let mut props = vec![catalogue.floor];
    props.extend(recipe.props);
    if id == "couloir" {
        props.extend(
            super::catalogue::catalogue()
                .corridor
                .nozzle
                .iter()
                .cloned(),
        );
    }
    validate_props(&props)?;
    Ok(props)
}
