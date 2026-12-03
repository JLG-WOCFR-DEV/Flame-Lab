use flame_core::{context, grid::Tier, recipe, sim::Core};
#[test]
#[ignore = "Metal sous verrou 47391"]
fn fields() {
    let _lock = context::campaign_lock().unwrap();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (d, q) = pollster::block_on(context::request_device(&adapter)).unwrap();
    for id in ["brasier", "bois", "cabane"] {
        let recipe = if id == "cabane" {
            recipe::native(id).unwrap()
        } else {
            recipe::get(id).unwrap()
        };
        let grid = recipe.grid(Tier::S);
        let mut core = Core::with_native_grid(
            d.clone(),
            q.clone(),
            wgpu::TextureFormat::Rgba8Unorm,
            recipe,
            grid,
        )
        .unwrap();
        core.reset();
        for n in 1..=12 {
            core.step();
            if [1, 4, 12].contains(&n) {
                for (name, f) in [("scalars", &core.scalars), ("velocity", &core.velocity)] {
                    let c = f.copy_to_buffer(&d, &q, 8);
                    let (tx, rx) = std::sync::mpsc::channel();
                    c.buffer
                        .slice(..)
                        .map_async(wgpu::MapMode::Read, move |r| tx.send(r).unwrap());
                    d.poll(wgpu::PollType::wait_indefinitely()).unwrap();
                    rx.recv().unwrap().unwrap();
                    std::fs::write(
                        format!("{}/{id}-{n}-{name}", std::env::var("FIELD_DIR").unwrap()),
                        c.unpad(&c.buffer.slice(..).get_mapped_range().unwrap()),
                    )
                    .unwrap();
                }
            }
        }
    }
}
