//! Opaque scene pass, independent of the volumetric renderer (C41).
//! The host lends its one device/queue and its camera matrices. No GPU readback.
mod types;
pub use types::*;
#[path = "cpu/scene.rs"]
pub mod cpu;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod paddle;
mod pass;
pub use pass::*;
#[cfg(not(target_arch = "wasm32"))]
mod gltf;
#[cfg(not(target_arch = "wasm32"))]
pub use gltf::load_gltf;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneRecipe {
    pub id: String,
    pub world_height: f64,
    pub light_gain: f64,
    pub brushes: Vec<crate::recipe::Brush>,
    pub camera: CameraPose,
    pub light_direction: [f32; 3],
    pub props: Vec<PropMesh>,
}
#[derive(Clone, Copy, serde::Deserialize)]
pub struct CameraPose {
    pub position: [f64; 3],
    pub target: [f64; 3],
    pub fov: f64,
}
#[derive(serde::Deserialize)]
pub struct Reference {
    pub schema: u32,
    pub floor: PropMesh,
    pub recipes: Vec<SceneRecipe>,
    pub dfg: Vec<u16>,
}
pub fn reference() -> Reference {
    let data: Reference =
        serde_json::from_str(include_str!("scene/reference.json")).expect("checked C42 TS export");
    assert_eq!(data.schema, 1);
    data
}
/// Neutral camera input. WebGPU right-handed projection: depth [0,1], near -> 0.
/// Pass the core's actual matrices here (including its framing offset).
#[derive(Clone, Copy)]
pub struct SceneCamera {
    pub view: Mat4,
    pub projection: Mat4,
    pub position: [f32; 3],
}
impl SceneCamera {
    /// Bench convenience; product integration passes C41's matrices directly.
    pub fn perspective(
        pose: CameraPose,
        aspect: f64,
        near: f64,
        far: f64,
        offset: f64,
    ) -> Result<Self, String> {
        use cpu::{cross, dot, normalize};
        if pose
            .position
            .iter()
            .chain(&pose.target)
            .chain([&pose.fov, &aspect, &near, &far, &offset])
            .any(|v| !v.is_finite())
            || !(0.0..179.0).contains(&pose.fov)
            || pose.fov == 0.
            || aspect <= 0.
            || near <= 0.
            || far <= near
            || !(0.0..=0.4).contains(&offset)
        {
            return Err("Caméra scène invalide".into());
        }
        let z = normalize(std::array::from_fn(|i| pose.position[i] - pose.target[i]));
        let x = normalize(cross([0., 1., 0.], z));
        let y = cross(z, x);
        if dot(x, x) < 0.5 {
            return Err("Caméra scène dégénérée".into());
        }
        let view = [
            [x[0], y[0], z[0], 0.],
            [x[1], y[1], z[1], 0.],
            [x[2], y[2], z[2], 0.],
            [
                -dot(x, pose.position),
                -dot(y, pose.position),
                -dot(z, pose.position),
                1.,
            ],
        ]
        .map(|v| v.map(|x| x as f32));
        let f = 1. / (pose.fov.to_radians() / 2.).tan();
        let projection = [
            [f / aspect, 0., 0., 0.],
            [0., f, 0., 0.],
            [0., -2. * offset, -far / (far - near), -1.],
            [0., 0., -far * near / (far - near), 0.],
        ]
        .map(|v| v.map(|x| x as f32));
        Ok(Self {
            view,
            projection,
            position: pose.position.map(|v| v as f32),
        })
    }
}

mod integration;
pub use integration::CoreScene;

#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod catalogue;
#[cfg(not(target_arch = "wasm32"))]
pub use catalogue::{StudioDecor, studio_decors};
#[cfg(not(target_arch = "wasm32"))]
mod voxelize;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) use integration::placed_recipe_props;
