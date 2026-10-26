use serde::{Deserialize, Serialize};
pub type Vec3 = [f32; 3];
/// Column major, identical to Three Matrix4.elements / glTF.
pub type Mat4 = [[f32; 4]; 4];
pub const IDENTITY: Mat4 = [
    [1., 0., 0., 0.],
    [0., 1., 0., 0.],
    [0., 0., 1., 0.],
    [0., 0., 0., 1.],
];
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StandardMaterial {
    /// Linear Rec.709, not sRGB-encoded. Vertex colours multiply this value.
    pub color: Vec3,
    pub roughness: f32,
    pub metalness: f32,
    pub emissive: Vec3,
    pub double_sided: bool,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PropMesh {
    pub name: String,
    pub positions: Vec<Vec3>,
    pub normals: Vec<Vec3>,
    /// Linear RGBA; empty means white. C42 accepts opaque materials only.
    pub colors: Vec<[f32; 4]>,
    pub indices: Vec<u32>,
    pub world: Mat4,
    pub material: StandardMaterial,
}
pub const MAX_MESHES: usize = 1024;
pub const MAX_VERTICES: usize = 1_000_000;
pub const MAX_INDICES: usize = 3_000_000;
pub fn validate_props(props: &[PropMesh]) -> Result<(), String> {
    if props.len() > MAX_MESHES {
        return Err("Limite de meshes scène".into());
    }
    let (mut vertices, mut indices) = (0usize, 0usize);
    for p in props {
        vertices += p.positions.len();
        indices += p.indices.len();
        if vertices > MAX_VERTICES
            || indices > MAX_INDICES
            || p.positions.is_empty()
            || p.normals.len() != p.positions.len()
            || p.indices.is_empty()
            || !p.indices.len().is_multiple_of(3)
            || (!p.colors.is_empty() && p.colors.len() != p.positions.len())
            || p.indices.iter().any(|i| *i as usize >= p.positions.len())
        {
            return Err("Géométrie scène invalide ou hors budget".into());
        }
        if p.positions
            .iter()
            .flatten()
            .chain(p.normals.iter().flatten())
            .chain(p.world.iter().flatten())
            .any(|v| !v.is_finite() || v.abs() > 1e6)
            || p.normals
                .iter()
                .any(|n| super::cpu::dot(n.map(f64::from), n.map(f64::from)) < 1e-20)
            || p.colors
                .iter()
                .flatten()
                .any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
        {
            // C55: colour alpha weights the emission (ember mask), never opacity.
            return Err("Attributs scène non finis ou hors [0, 1]".into());
        }
        let m = &p.material;
        if m.color
            .iter()
            .chain(&m.emissive)
            .any(|v| !v.is_finite() || !(0.0..=100.0).contains(v))
            || !m.roughness.is_finite()
            || !(0.0..=1.0).contains(&m.roughness)
            || !m.metalness.is_finite()
            || !(0.0..=1.0).contains(&m.metalness)
        {
            return Err("Matériau standard invalide".into());
        }
        normal_matrix(p.world)?;
    }
    Ok(())
}
pub fn multiply(a: Mat4, b: Mat4) -> Mat4 {
    std::array::from_fn(|c| std::array::from_fn(|r| (0..4).map(|k| a[k][r] * b[c][k]).sum()))
}
pub fn transform(m: Mat4, p: Vec3, w: f32) -> Vec3 {
    std::array::from_fn(|r| m[0][r] * p[0] + m[1][r] * p[1] + m[2][r] * p[2] + m[3][r] * w)
}
pub fn determinant(m: Mat4) -> f64 {
    use super::cpu::{cross, dot};
    dot(
        [m[0][0] as f64, m[0][1] as f64, m[0][2] as f64],
        cross(
            [m[1][0] as f64, m[1][1] as f64, m[1][2] as f64],
            [m[2][0] as f64, m[2][1] as f64, m[2][2] as f64],
        ),
    )
}
pub fn normal_matrix(m: Mat4) -> Result<Mat4, String> {
    use super::cpu::cross;
    if m.iter().flatten().any(|v| !v.is_finite())
        || m[0][3] != 0.
        || m[1][3] != 0.
        || m[2][3] != 0.
        || m[3][3] != 1.
    {
        return Err("Matrice affine finie requise".into());
    }
    let det = determinant(m);
    if !det.is_finite() || det.abs() < 1e-18 {
        return Err("Matrice scène singulière".into());
    }
    let cols: [[f64; 3]; 3] = std::array::from_fn(|c| std::array::from_fn(|r| f64::from(m[c][r])));
    let mut out = IDENTITY;
    for c in 0..3 {
        let v = cross(cols[(c + 1) % 3], cols[(c + 2) % 3]);
        for (r, x) in v.iter().enumerate() {
            out[c][r] = (x / det) as f32;
        }
    }
    if out.iter().flatten().any(|v| !v.is_finite()) {
        return Err("Normales non représentables".into());
    }
    Ok(out)
}
