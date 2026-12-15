//! Native static glTF adapter. No image codecs, HTTP, animation or GPU allocation.
//! The web host supplies the same neutral PropMesh data from its Three loader.
use super::*;
use base64::Engine;
use std::path::Path;
const MAX_BYTES: u64 = 64 * 1024 * 1024;
fn read_bounded(path: &Path) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    if file.metadata().map_err(|e| e.to_string())?.len() > MAX_BYTES {
        return Err("glTF trop volumineux".into());
    }
    let mut out = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut out)
        .map_err(|e| e.to_string())?;
    if out.len() as u64 > MAX_BYTES {
        return Err("glTF trop volumineux".into());
    }
    Ok(out)
}
/// Load the default scene, preserving hierarchy, linear vertex colors and material.
/// Non-opaque/texture/skin/morph/sparse/extension features fail explicitly. Fully invisible
/// BLEND primitives are omitted like the studio cutaway facade.
pub fn load_gltf(path: impl AsRef<Path>, root: Mat4) -> Result<Vec<PropMesh>, String> {
    normal_matrix(root)?;
    let path = path.as_ref();
    let bytes = read_bounded(path)?;
    let gltf = ::gltf::Gltf::from_slice(&bytes).map_err(|e| e.to_string())?;
    if gltf.extensions_used().next().is_some()
        || gltf.animations().next().is_some()
        || gltf.skins().next().is_some()
        || gltf.textures().next().is_some()
    {
        return Err("glTF statique sans textures, extensions, skin ou animation requis".into());
    }
    let base = path
        .parent()
        .unwrap_or(Path::new("."))
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let mut buffers = Vec::new();
    let mut total = 0u64;
    for b in gltf.buffers() {
        if b.length() as u64 > MAX_BYTES {
            return Err("Buffer glTF hors budget".into());
        }
        let data = match b.source() {
            ::gltf::buffer::Source::Bin => gltf.blob.clone().ok_or("Payload GLB absent")?,
            ::gltf::buffer::Source::Uri(uri) => {
                if uri.starts_with("data:") {
                    let (header, body) = uri.split_once(',').ok_or("URI glTF invalide")?;
                    if ![
                        "data:application/octet-stream;base64",
                        "data:application/gltf-buffer;base64",
                    ]
                    .contains(&header)
                    {
                        return Err("URI glTF non supportée".into());
                    }
                    base64::engine::general_purpose::STANDARD
                        .decode(body)
                        .map_err(|e| e.to_string())?
                } else {
                    if uri.contains(':') || uri.contains('%') {
                        return Err("Buffer local relatif requis".into());
                    }
                    let file = base.join(uri).canonicalize().map_err(|e| e.to_string())?;
                    if !file.starts_with(&base) {
                        return Err("Buffer hors dossier glTF".into());
                    }
                    read_bounded(&file)?
                }
            }
        };
        total += data.len() as u64;
        if data.len() < b.length() || total > MAX_BYTES {
            return Err("Buffer glTF tronqué ou hors budget".into());
        }
        buffers.push(data);
    }
    // gltf's structural JSON validation does not validate binary byte ranges.
    // Check before constructing its readers (which assume valid slices/counts).
    for view in gltf.views() {
        if view.offset().checked_add(view.length()).is_none_or(|end| {
            end > view.buffer().length() || end > buffers[view.buffer().index()].len()
        }) {
            return Err("Vue de buffer glTF tronquée".into());
        }
    }
    for a in gltf.accessors() {
        if a.sparse().is_some() || a.count() == 0 || a.count() > MAX_INDICES {
            return Err("Accessor glTF sparse, vide ou hors budget".into());
        }
        let view = a.view().ok_or("Vue accessor glTF absente")?;
        let stride = view.stride().unwrap_or(a.size());
        if stride < a.size()
            || (a.count() - 1)
                .checked_mul(stride)
                .and_then(|n| n.checked_add(a.size()))
                .and_then(|n| n.checked_add(a.offset()))
                .is_none_or(|end| end > view.length())
        {
            return Err("Accessor glTF tronqué ou stride invalide".into());
        }
    }
    let scene = gltf
        .default_scene()
        .or_else(|| gltf.scenes().next())
        .ok_or("Scène glTF absente")?;
    let mut out = vec![];
    let mut stack = vec![];
    let mut count = 0;
    for node in scene.nodes() {
        visit(node, root, &buffers, &mut out, &mut stack, &mut count)?;
    }
    validate_props(&out)?;
    Ok(out)
}
fn visit(
    node: ::gltf::Node<'_>,
    parent: Mat4,
    buffers: &[Vec<u8>],
    out: &mut Vec<PropMesh>,
    stack: &mut Vec<usize>,
    count: &mut usize,
) -> Result<(), String> {
    *count += 1;
    if *count > 4096 || stack.len() >= 64 || stack.contains(&node.index()) {
        return Err("Hiérarchie glTF cyclique ou hors budget".into());
    }
    stack.push(node.index());
    let world = multiply(parent, node.transform().matrix());
    normal_matrix(world)?;
    if let Some(mesh) = node.mesh() {
        for p in mesh.primitives() {
            if p.mode() != ::gltf::mesh::Mode::Triangles || p.morph_targets().next().is_some() {
                return Err("Triangles glTF statiques requis".into());
            }
            let m = p.material();
            let pbr = m.pbr_metallic_roughness();
            let color = pbr.base_color_factor();
            if m.alpha_mode() == ::gltf::material::AlphaMode::Blend && color[3] == 0. {
                continue;
            }
            if m.alpha_mode() != ::gltf::material::AlphaMode::Opaque {
                return Err("Matériau glTF opaque requis".into());
            }
            let vertex_count = p
                .get(&::gltf::Semantic::Positions)
                .ok_or("Positions glTF absentes")?
                .count();
            if vertex_count > MAX_VERTICES || p.attributes().any(|(_, a)| a.count() != vertex_count)
            {
                return Err("Nombre d'attributs glTF incohérent ou hors budget".into());
            }
            let reader = p.reader(|b| buffers.get(b.index()).map(Vec::as_slice));
            let positions = reader.read_positions().ok_or("Positions glTF absentes")?;
            if positions.len() > MAX_VERTICES || out.len() >= MAX_MESHES {
                return Err("Géométrie glTF hors budget".into());
            }
            let mut positions: Vec<_> = positions.collect();
            let mut indices: Vec<u32> = if let Some(i) = reader.read_indices() {
                if i.clone().into_u32().len() > MAX_INDICES {
                    return Err("Indices glTF hors budget".into());
                }
                i.into_u32().collect()
            } else {
                (0..positions.len() as u32).collect()
            };
            if !indices.len().is_multiple_of(3)
                || indices.iter().any(|i| *i as usize >= positions.len())
            {
                return Err("Indices glTF invalides".into());
            }
            let mut colors: Vec<_> = reader
                .read_colors(0)
                .map(|c| c.into_rgba_f32().collect())
                .unwrap_or_default();
            let normals = if let Some(n) = reader.read_normals() {
                n.collect()
            } else {
                // glTF without normals is flat shaded; do not average indexed edges.
                let mut flat = Vec::with_capacity(indices.len());
                let mut tint = vec![];
                let mut normals = vec![];
                for t in indices.as_chunks::<3>().0 {
                    let a = positions[t[0] as usize];
                    let b = positions[t[1] as usize];
                    let c = positions[t[2] as usize];
                    let n = cpu::normalize(cpu::cross(
                        std::array::from_fn(|i| f64::from(b[i] - a[i])),
                        std::array::from_fn(|i| f64::from(c[i] - a[i])),
                    ))
                    .map(|v| v as f32);
                    for i in t {
                        flat.push(positions[*i as usize]);
                        normals.push(n);
                        if !colors.is_empty() {
                            tint.push(colors[*i as usize]);
                        }
                    }
                }
                positions = flat;
                colors = tint;
                indices = (0..positions.len() as u32).collect();
                normals
            };
            out.push(PropMesh {
                name: node.name().or(mesh.name()).unwrap_or("glTF").into(),
                positions,
                normals,
                colors,
                indices,
                world,
                material: StandardMaterial {
                    color: [color[0], color[1], color[2]],
                    roughness: pbr.roughness_factor(),
                    metalness: pbr.metallic_factor(),
                    emissive: m.emissive_factor(),
                    double_sided: m.double_sided(),
                },
            });
            // Aggregate limits are checked during traversal, before GPU allocation.
            validate_props(out)?;
        }
    }
    for child in node.children() {
        visit(child, world, buffers, out, stack, count)?;
    }
    stack.pop();
    Ok(())
}
