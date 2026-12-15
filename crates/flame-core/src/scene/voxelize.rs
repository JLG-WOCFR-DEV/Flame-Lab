//! Native mirror of the bounded C5 voxelizer, used during document preparation.
use crate::grid::Grid;
use std::collections::BTreeMap;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Mesh {
    matrix_world: [f64; 16],
    triangles: Vec<f64>,
}

type Vec3 = [f64; 3];
type Triangle = [Vec3; 3];

#[derive(Default)]
struct Budget {
    candidates: usize,
    hits: usize,
    writes: usize,
}

fn spend(counter: &mut usize, amount: usize, limit: usize) -> Result<(), String> {
    *counter += amount;
    if *counter > limit {
        return Err("Budget de voxelisation du décor dépassé".into());
    }
    Ok(())
}

fn sub(a: Vec3, b: Vec3) -> Vec3 {
    std::array::from_fn(|i| a[i] - b[i])
}

fn normal([a, b, c]: Triangle) -> Vec3 {
    super::cpu::cross(sub(b, a), sub(c, a))
}

fn topology(mesh: &Mesh, grid: &Grid, position: Vec3) -> Result<(Vec<Triangle>, bool), String> {
    let m = &mesh.matrix_world;
    let origin = grid.origin();
    let mut triangles = Vec::new();
    let mut vertices = BTreeMap::new();
    let mut edges = BTreeMap::<_, (usize, i32)>::new();
    for t in mesh.triangles.as_chunks::<9>().0 {
        let triangle = std::array::from_fn(|v| {
            let [x, y, z] = [t[3 * v], t[3 * v + 1], t[3 * v + 2]];
            std::array::from_fn(|i| {
                (m[i] * x + m[4 + i] * y + m[8 + i] * z + (m[12 + i] + position[i]) - origin[i])
                    / grid.cell_size
            })
        });
        if triangle
            .iter()
            .flatten()
            .any(|c| !c.is_finite() || c.abs() > 10_000_000.)
        {
            return Err("Coordonnées du décor hors bornes".into());
        }
        if crate::document::js_hypot3(normal(triangle)) <= 1e-12 {
            continue;
        }
        let [a, b, c] = triangle.map(|p| {
            let key = p.map(|x| {
                let scaled = x * 1e6;
                let floor = scaled.floor();
                floor as i64 + i64::from(scaled - floor >= 0.5)
            });
            let id = vertices.len();
            *vertices.entry(key).or_insert(id)
        });
        if a == b || b == c || c == a {
            continue;
        }
        triangles.push(triangle);
        for (u, v) in [(a, b), (b, c), (c, a)] {
            let (count, winding) = edges.entry((u.min(v), u.max(v))).or_default();
            *count += 1;
            *winding += if u < v { 1 } else { -1 };
        }
    }
    Ok((
        triangles,
        !edges.is_empty() && edges.values().all(|edge| *edge == (2, 0)),
    ))
}

fn edge(a: Vec3, b: Vec3, y: f64, z: f64) -> f64 {
    (b[1] - a[1]) * (z - a[2]) - (b[2] - a[2]) * (y - a[1])
}

fn top_left(a: Vec3, b: Vec3) -> bool {
    b[2] > a[2] || (b[2] == a[2] && b[1] < a[1])
}

fn scanlines(
    triangles: &[Triangle],
    dims: [usize; 3],
    mask: &mut [u8],
    budget: &mut Budget,
) -> Result<(), String> {
    let [nx, ny, nz] = dims;
    let mut rows = BTreeMap::<usize, Vec<(f64, i32)>>::new();
    for &[a, mut b, mut c] in triangles {
        let signed_area = edge(a, b, c[1], c[2]);
        let area = signed_area.abs();
        if area <= 1e-12 {
            continue;
        }
        if signed_area < 0. {
            std::mem::swap(&mut b, &mut c);
        }
        let range = |i: usize, dim: usize| {
            let start = (a[i].min(b[i]).min(c[i]) - 0.5).ceil() as usize;
            let stop = ((a[i].max(b[i]).max(c[i]) - 0.5).floor() + 1.) as usize;
            start..dim.min(stop)
        };
        let y_range = range(1, ny);
        let z_range = range(2, nz);
        if y_range.is_empty() || z_range.is_empty() {
            continue;
        }
        spend(
            &mut budget.candidates,
            y_range.len() * z_range.len(),
            80_000_000,
        )?;
        let edges = [(b, c), (c, a), (a, b)];
        let inclusive = edges.map(|(u, v)| top_left(u, v));
        for z in z_range {
            for y in y_range.clone() {
                let weights = edges.map(|(u, v)| edge(u, v, y as f64 + 0.5, z as f64 + 0.5));
                if weights
                    .iter()
                    .zip(inclusive)
                    .all(|(&w, inc)| w > 1e-9 || (w >= -1e-9 && inc))
                {
                    spend(&mut budget.hits, 1, 2_000_000)?;
                    let x = (weights[0] * a[0] + weights[1] * b[0] + weights[2] * c[0]) / area;
                    rows.entry(y + ny * z)
                        .or_default()
                        .push((x, signed_area.signum() as i32));
                }
            }
        }
    }
    for (row, mut hits) in rows {
        hits.sort_by(|a, b| a.0.partial_cmp(&b.0).expect("intersections finies"));
        let mut previous = 0;
        let mut winding = 0;
        for (x, direction) in hits {
            let end = nx.min((x - 0.5).ceil() as usize);
            if winding != 0 {
                spend(&mut budget.writes, end - previous, 80_000_000)?;
                mask[nx * row + previous..nx * row + end].fill(255);
            }
            winding += direction;
            previous = end;
        }
        if winding != 0 {
            return Err("Scanline du décor incohérente".into());
        }
    }
    Ok(())
}

fn overlaps(triangle: Triangle, center: Vec3) -> bool {
    let [a, b, c] = triangle.map(|v| sub(v, center));
    let overlap = |axis: Vec3| {
        let [p, q, r] = [a, b, c].map(|v| super::cpu::dot(v, axis));
        let radius = 0.500001 * axis.into_iter().map(f64::abs).sum::<f64>();
        p.min(q).min(r) <= radius && p.max(q).max(r) >= -radius
    };
    if !overlap([1., 0., 0.]) || !overlap([0., 1., 0.]) || !overlap([0., 0., 1.]) {
        return false;
    }
    for (u, v) in [(a, b), (b, c), (c, a)] {
        let [x, y, z] = sub(v, u);
        if !overlap([0., z, -y]) || !overlap([-z, 0., x]) || !overlap([y, -x, 0.]) {
            return false;
        }
    }
    overlap(normal(triangle))
}

fn shell(
    triangles: &[Triangle],
    dims: [usize; 3],
    mask: &mut [u8],
    budget: &mut Budget,
) -> Result<(), String> {
    let [nx, ny, _] = dims;
    let mut boxes = Vec::new();
    for &[a, b, c] in triangles {
        let ranges = std::array::from_fn::<_, 3, _>(|i| {
            let start = (a[i].min(b[i]).min(c[i]) - 1e-7).floor() as usize;
            let end = ((a[i].max(b[i]).max(c[i]) + 1e-7).floor() + 1.) as usize;
            start..dims[i].min(end)
        });
        if ranges.iter().any(|r| r.is_empty()) {
            continue;
        }
        spend(
            &mut budget.candidates,
            ranges.iter().map(|r| r.len()).product(),
            80_000_000,
        )?;
        boxes.push(([a, b, c], ranges));
    }
    for (t, [xs, ys, zs]) in boxes {
        for z in zs {
            for y in ys.clone() {
                for x in xs.clone() {
                    if overlaps(t, [x, y, z].map(|i| i as f64 + 0.5)) {
                        spend(&mut budget.writes, 1, 80_000_000)?;
                        mask[x + nx * (y + ny * z)] = 255;
                    }
                }
            }
        }
    }
    Ok(())
}

pub(super) fn mask(grid: &Grid, meshes: &[Mesh], position: Vec3) -> Result<Vec<u8>, String> {
    if meshes.len() > 1024
        || meshes.iter().map(|m| m.triangles.len()).sum::<usize>() > 250_000 * 9
        || meshes.iter().any(|m| !m.triangles.len().is_multiple_of(9))
    {
        return Err("Géométrie du décor hors bornes".into());
    }
    let mut mask = vec![0; grid.cell_count];
    let mut budget = Budget::default();
    let dims = grid.dims.map(|v| v as usize);
    for mesh in meshes {
        let (triangles, closed) = topology(mesh, grid, position)?;
        if closed {
            scanlines(&triangles, dims, &mut mask, &mut budget)?;
        } else {
            shell(&triangles, dims, &mut mask, &mut budget)?;
        }
    }
    Ok(mask)
}
