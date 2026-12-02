//! C142c offline image campaign, including deliberately incorrect noise.
use crate::{context, field::Field, grid::Tier, recipe, sim::Core};
use std::{fs, path::Path};

#[test]
#[ignore = "Metal sous verrou 47391, export C142c"]
fn images_detaillees_et_contre_temoins() {
    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(context::request_device(&adapter)).unwrap();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/refonte/C142/stepc");
    let cameras: serde_json::Value = serde_json::from_slice(
        &fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../scripts/fixtures/c140-images-b32fd1c.json"),
        )
        .unwrap(),
    )
    .unwrap();
    for variant in ["normal", "octave-coupee", "treillis-decale", "avant"] {
        let out = root.join(variant);
        fs::create_dir_all(&out).unwrap();
        for id in ["bois", "torche", "brasier"] {
            let mut r = recipe::native(id).unwrap();
            r.select_native(&serde_json::Value::Null).unwrap();
            let grid = r.grid(Tier::L);
            let mut core = Core::with_native_grid(
                device.clone(),
                queue.clone(),
                wgpu::TextureFormat::Rgba8Unorm,
                r,
                grid,
            )
            .unwrap();
            core.scene =
                Some(crate::scene::CoreScene::new(&device, &queue, id, [1280, 900]).unwrap());
            core.bind_scene().unwrap();
            core.resize(1280, 900).unwrap();
            core.set_framing_offset(0.);
            let _ = core.set_render_profile("detailed").unwrap();
            core.set_camera_pose(
                serde_json::from_value(cameras["recipes"][id]["camera"].clone()).unwrap(),
            )
            .unwrap();
            match variant {
                "avant" => core.set_lattice_octaves(0).unwrap(),
                "octave-coupee" => core.set_lattice_octaves(1).unwrap(),
                "treillis-decale" => {
                    for (mut bytes, view) in crate::cpu::detail_lattice::bands()
                        .into_iter()
                        .zip(&core.render.ray_views[6..])
                    {
                        bytes.rotate_left(4);
                        Field {
                            texture: view.texture().clone(),
                            view: view.clone(),
                        }
                        .upload(&queue, &bytes, 4);
                    }
                }
                _ => {}
            }
            core.reset();
            for step in 0..=120 {
                core.frame(None, step > 0, false, None);
                if [0, 30, 120].contains(&step) {
                    let buffer = core.copy_image();
                    let (tx, rx) = std::sync::mpsc::channel();
                    buffer
                        .slice(..)
                        .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
                    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
                    rx.recv().unwrap().unwrap();
                    fs::write(
                        out.join(format!("{id}-{step}.rgba")),
                        &*buffer.slice(..).get_mapped_range().unwrap(),
                    )
                    .unwrap();
                    buffer.unmap();
                }
            }
        }
    }
}
