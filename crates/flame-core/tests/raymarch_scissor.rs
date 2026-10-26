//! C51: the raymarch scissor never drops a pixel whose ray can hit the box.
use flame_core::{
    grid::{Grid, Tier},
    recipe,
    render::camera::{Camera, CameraPose, V3},
};

fn hits(origin: V3, size: V3, eye: V3, d: V3) -> bool {
    let (mut near, mut far) = (0f64, f64::INFINITY);
    for a in 0..3 {
        let inv = 1. / if d[a].abs() < 1e-6 { 1e-6 } else { d[a] };
        let (t0, t1) = (
            (origin[a] - eye[a]) * inv,
            (origin[a] + size[a] - eye[a]) * inv,
        );
        near = near.max(t0.min(t1));
        far = far.min(t0.max(t1));
    }
    far > near
}

fn check(camera: &Camera, grid: &Grid, target: [u32; 2]) -> usize {
    let (origin, size) = (grid.origin(), grid.world_size);
    let [x, y, w, h] = camera
        .box_scissor(origin, size, target)
        .expect("box in front of the camera");
    assert!(x + w <= target[0] && y + h <= target[1]);
    let mut inside = 0;
    for py in 0..target[1] {
        for px in 0..target[0] {
            let ndc = [
                (f64::from(px) + 0.5) / f64::from(target[0]) * 2. - 1.,
                1. - (f64::from(py) + 0.5) / f64::from(target[1]) * 2.,
            ];
            if hits(origin, size, camera.pose.position, camera.ray(ndc)) {
                inside += 1;
                assert!(
                    px >= x && px < x + w && py >= y && py < y + h,
                    "pixel {px},{py} hits the box outside {x},{y},{w},{h}"
                );
            }
        }
    }
    inside
}

#[test]
fn scissor_contains_every_hit_pixel() {
    for id in ["bougie", "bois", "torche", "brasier", "lance", "fumee"] {
        let r = recipe::get(id).unwrap();
        let grid = Grid::new(Tier::M, r.world_height, r.aspect).unwrap();
        let pose: CameraPose = serde_json::from_value(r.camera.clone()).unwrap();
        for target in [[640, 450], [1280, 900], [333, 517]] {
            for offset in [0., 0.25] {
                let mut camera = Camera::new(pose.clone(), r.world_height, [1280, 900]).unwrap();
                camera.set_framing_offset(offset);
                let [_, _, w, h] = camera
                    .box_scissor(grid.origin(), grid.world_size, target)
                    .unwrap();
                let hit = check(&camera, &grid, target);
                assert!(hit > 0 && hit <= (w * h) as usize, "{id}");
            }
        }
    }
}

#[test]
fn camera_inside_or_behind_falls_back_to_full_target() {
    let r = recipe::get("bois").unwrap();
    let grid = Grid::new(Tier::M, r.world_height, r.aspect).unwrap();
    let inside = CameraPose {
        position: [0., 0.9, 0.],
        target: [0., 0.9, -1.],
        fov: 40.,
    };
    let camera = Camera::new(inside, r.world_height, [1280, 900]).unwrap();
    assert_eq!(
        camera.box_scissor(grid.origin(), grid.world_size, [640, 450]),
        None
    );
}
