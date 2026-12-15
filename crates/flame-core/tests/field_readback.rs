//! C57 bench field exchange: a restored field reads back bit for bit, frames without a step
//! leave it unchanged, and the same field gives the same occupancy; under 47391.
use flame_core::{context::*, grid::Tier, sim::Core};

fn device() -> (wgpu::Device, wgpu::Queue) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    println!("Adapter: {:?}", adapter.get_info());
    pollster::block_on(request_device(&adapter)).unwrap()
}
fn read(core: &Core, field: &flame_core::field::Field, bytes: u32) -> Vec<u8> {
    let copy = field.copy_to_buffer(&core.device, &core.queue, bytes);
    let (tx, rx) = std::sync::mpsc::channel();
    copy.buffer
        .map_async(wgpu::MapMode::Read, .., move |v| tx.send(v).unwrap());
    core.device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    rx.recv().unwrap().unwrap();
    let padded = copy.buffer.get_mapped_range(..).unwrap().to_vec();
    copy.buffer.unmap();
    copy.buffer.destroy();
    copy.unpad(&padded)
}
fn core(device: &wgpu::Device, queue: &wgpu::Queue) -> Core {
    Core::for_recipe(
        device.clone(),
        queue.clone(),
        wgpu::TextureFormat::Rgba8Unorm,
        "bois",
        Tier::M,
    )
    .unwrap()
}

#[test]
#[ignore = "C57 GPU field readback, under 47391"]
fn restored_field_reads_back_and_holds() {
    let (device, queue) = device();
    let mut source = core(&device, &queue);
    source.reset();
    for _ in 0..240 {
        source.frame(None, true, false, None);
    }
    let field = read(&source, &source.scalars, 8);
    assert_eq!(field.len(), source.grid.cell_count * 8);
    assert!(field.iter().any(|&b| b != 0), "Champ vide après 240 pas");
    source.frame(None, false, false, None);
    let occupancy = read(&source, source.render.occupancy_field(), 4);
    assert_eq!(
        read(&source, &source.scalars, 8),
        field,
        "Une image sans pas a changé le champ"
    );

    let mut restored = core(&device, &queue);
    restored.reset();
    restored.upload_scalars(&field).unwrap();
    restored.volumetric_mut().unwrap().step_count = source.step_count;
    assert_eq!(
        read(&restored, &restored.scalars, 8),
        field,
        "Relecture du champ restauré"
    );
    for _ in 0..8 {
        restored.frame(None, false, false, None);
    }
    assert_eq!(
        read(&restored, &restored.scalars, 8),
        field,
        "Champ restauré modifié sans pas"
    );
    assert_eq!(
        read(&restored, restored.render.occupancy_field(), 4),
        occupancy,
        "Occupation du champ restauré"
    );
    let occupied = occupancy
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|c| f32::from_le_bytes(**c) > 0.5)
        .count();
    println!(
        "field identical; occupancy {occupied}/{} cells",
        occupancy.len() / 4
    );
    source.dispose();
    restored.dispose();
}
